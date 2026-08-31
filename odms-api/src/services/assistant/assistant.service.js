import prisma from '../../config/database.js';
import config from '../../config/index.js';
import ApiError from '../../utils/ApiError.js';
import { isAssistantConfigured } from '../../config/anthropic.js';
import { checkVisibilityAccess } from '../../utils/visibilityFilter.js';
import { resolveDocumentAccess } from '../../utils/documentAccess.js';
import { DOCUMENT_STATUS } from '../../utils/constants.js';
import { retrieveContext } from './retrieval.service.js';
import { generateAnswer, summariseText } from './llm.service.js';
import { extractFromS3, isExtractable, pagesToText } from './extract.service.js';
import { sanitiseForContext } from './prompts.js';
import auditService from '../audit.service.js';

/**
 * Company Assistant — orchestration.
 *
 * Sequences the pipeline and owns the response contract:
 *
 *   authenticated user → authorisation → retrieval → context → Claude → answer + sources
 *
 * It performs no access checks of its own beyond delegating to the app's
 * existing helpers, so there is exactly one implementation of "may this person
 * read this?" in the codebase.
 */

const { limits } = config.assistant;

/** Fail fast, and identically, everywhere the feature is used without a key. */
const assertEnabled = () => {
  if (!isAssistantConfigured()) {
    throw new ApiError(
      503,
      'The Company Assistant is not enabled on this system. Please contact your administrator.',
      [{ code: 'ASSISTANT_DISABLED' }],
    );
  }
};

/**
 * The viewer context every downstream call needs, derived only from the
 * authenticated session — never from the request body.
 *
 * @param {object} user - req.user
 */
export const viewerFromUser = (user) => ({
  userId: user.id,
  roleId: user.roleId || user.role?.id || null,
  roleName: user.role?.name || null,
  departmentId: user.departmentId || null,
});

/**
 * Bound and sanitise the conversation history the client sends.
 *
 * The history is client-supplied, so it is treated as untrusted input: only the
 * two valid roles survive, content is capped, and the whole thing is trimmed to
 * the configured message and character budgets (newest first, so a long
 * conversation keeps its most relevant turns). It never widens what can be
 * retrieved — retrieval is driven by the current question and the viewer's
 * permissions alone.
 *
 * @param {Array<{role: string, content: string}>} history
 * @returns {Array<{role: 'user'|'assistant', content: string}>}
 */
export const sanitiseHistory = (history) => {
  if (!Array.isArray(history)) return [];

  const cleaned = history
    .filter((turn) => turn && (turn.role === 'user' || turn.role === 'assistant'))
    .map((turn) => ({
      role: turn.role,
      content: sanitiseForContext(String(turn.content || '')).slice(0, limits.maxQuestionChars),
    }))
    .filter((turn) => turn.content.length > 0);

  // Keep the most recent turns within both budgets.
  const kept = [];
  let chars = 0;
  for (let i = cleaned.length - 1; i >= 0; i -= 1) {
    if (kept.length >= limits.maxHistoryMessages) break;
    if (chars + cleaned[i].content.length > limits.maxHistoryChars) break;
    kept.unshift(cleaned[i]);
    chars += cleaned[i].content.length;
  }

  // The Messages API requires the first message to be from the user; a history
  // that starts with an assistant turn (because the trim landed there) would be
  // rejected.
  while (kept.length && kept[0].role !== 'user') kept.shift();

  // Consecutive same-role turns are legal, but a trailing user turn would
  // duplicate the question we are about to append.
  while (kept.length && kept[kept.length - 1].role === 'user') kept.pop();

  return kept;
};

/**
 * Answer an employee's question from approved company information.
 *
 * @param {{orgId: string, user: object, question: string, history?: Array, ip?: string, userAgent?: string}} params
 * @returns {Promise<{answer: string, sources: Array, grounded: boolean, meta: object}>}
 */
export const ask = async ({ orgId, user, question, history = [], ip, userAgent }) => {
  assertEnabled();

  const trimmed = String(question || '').trim();
  if (!trimmed) throw new ApiError(400, 'Please enter a question.');

  const viewer = viewerFromUser(user);
  const startedAt = Date.now();

  const { chunks, sources, meta } = await retrieveContext({ orgId, viewer, question: trimmed });

  // Operational logging only: counts and timings, never the question text, the
  // retrieved passages, or the prompt.
  console.info(
    `[assistant] ask org=${orgId} user=${viewer.userId} ` +
      `authorised=${meta.authorizedSources} chunks=${chunks.length} sources=${sources.length} ` +
      `semantic=${meta.semanticEnabled} retrievalMs=${meta.tookMs}`,
  );

  const { answer, grounded } = await generateAnswer({
    question: trimmed,
    chunks,
    history: sanitiseHistory(history),
  });

  // Recorded through the app's existing audit trail, using the same shape as
  // every other action. The question itself is NOT stored — only that a query
  // happened and how much authorised material answered it.
  auditService
    .createAuditLog({
      orgId,
      userId: viewer.userId,
      action: 'read',
      entityType: 'assistant_query',
      entityId: null,
      ipAddress: ip || null,
      userAgent: userAgent || null,
      details: {
        sourcesUsed: sources.length,
        chunksUsed: chunks.length,
        grounded,
        authorizedSources: meta.authorizedSources,
      },
    })
    .catch((error) => console.warn(`[assistant] audit log failed: ${error.message}`));

  return {
    answer,
    // Citations are derived from what was actually retrieved, so the assistant
    // cannot name a document that did not contribute to the answer.
    sources: grounded ? sources : [],
    grounded,
    meta: {
      searchedSources: meta.authorizedSources,
      semanticSearch: meta.semanticEnabled,
      // Surfaced so operators can see when coverage was capped.
      coverageLimited: Boolean(meta.sourcesTruncated || meta.vectorScanTruncated),
      tookMs: Date.now() - startedAt,
    },
  };
};

/**
 * Summarise a document the employee is authorised to open.
 *
 * Access is re-checked here against the LIVE document — the same two checks the
 * download endpoint performs — rather than trusting the index.
 *
 * @param {{orgId: string, user: object, documentId: string, ip?: string, userAgent?: string}} params
 */
export const summariseDocument = async ({ orgId, user, documentId, ip, userAgent }) => {
  assertEnabled();

  const viewer = viewerFromUser(user);

  const document = await prisma.document.findFirst({
    where: { id: documentId, orgId },
    select: {
      id: true, orgId: true, title: true, filePath: true, fileType: true, status: true,
      visibility: true, uploadedBy: true, departmentId: true, folderId: true, isRestricted: true,
    },
  });
  // A document in another organisation is reported as not found, never as
  // forbidden — a 403 would confirm the id exists.
  if (!document) throw new ApiError(404, 'Document not found');

  // (1) Coarse visibility (private / department / organisation).
  if (!checkVisibilityAccess(document, {
    userId: viewer.userId,
    userDepartmentId: viewer.departmentId,
    roleName: viewer.roleName,
  })) {
    throw new ApiError(403, 'You do not have access to this document');
  }

  // (2) Secure Folders / Secure Documents ACL.
  const access = await resolveDocumentAccess(orgId, document, viewer);
  if (!access.canView) {
    throw new ApiError(403, 'You do not have access to this document');
  }

  if (document.status === DOCUMENT_STATUS.ARCHIVED) {
    throw new ApiError(400, 'This document has been archived and cannot be summarised.');
  }

  // Summarise the version that is actually current, matching what the user sees.
  const latestVersion = await prisma.documentVersion.findFirst({
    where: { documentId: document.id },
    orderBy: { versionNumber: 'desc' },
    select: { filePath: true },
  });
  const filePath = latestVersion?.filePath || document.filePath;

  if (!isExtractable(filePath)) {
    throw new ApiError(
      422,
      'This file type cannot be summarised. The Company Assistant can read PDF, Word, Excel, text and HTML documents.',
      [{ code: 'ASSISTANT_UNSUPPORTED_FILE' }],
    );
  }

  let pages;
  try {
    ({ pages } = await extractFromS3(filePath, document.title));
  } catch (error) {
    console.error(`[assistant] summary extraction failed for document ${document.id}: ${error.message}`);
    throw new ApiError(503, 'The document could not be read for summarising. Please try again.', [
      { code: 'ASSISTANT_EXTRACTION_FAILED' },
    ]);
  }

  const text = pagesToText(pages);
  if (!text) {
    // Almost always a scanned/image-only PDF. Say so plainly instead of
    // returning an invented summary.
    throw new ApiError(
      422,
      'No readable text could be found in this document, so it cannot be summarised. It may be a scanned image.',
      [{ code: 'ASSISTANT_NO_TEXT' }],
    );
  }

  const { summary, strategy, truncated } = await summariseText({ title: document.title, text });

  auditService
    .createAuditLog({
      orgId,
      userId: viewer.userId,
      action: 'read',
      entityType: 'assistant_summary',
      entityId: document.id,
      ipAddress: ip || null,
      userAgent: userAgent || null,
      details: { title: document.title, strategy, truncated },
    })
    .catch((error) => console.warn(`[assistant] audit log failed: ${error.message}`));

  return {
    summary,
    source: { sourceType: 'document', sourceId: document.id, title: document.title },
    meta: {
      strategy,
      // Told to the user rather than hidden, so a partial summary is never
      // mistaken for a complete one.
      truncated,
      pages: pages.filter((page) => Number.isInteger(page.page)).length || null,
    },
  };
};

export default { ask, summariseDocument, sanitiseHistory, viewerFromUser };
