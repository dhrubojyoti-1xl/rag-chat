import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import config from '../config/index.js';
import { isAssistantConfigured } from '../config/anthropic.js';
import assistantService from '../services/assistant/assistant.service.js';
import indexService from '../services/assistant/index.service.js';
import { isEmbeddingEnabled } from '../services/assistant/embedding.service.js';

/**
 * Company Assistant — HTTP layer.
 *
 * Deliberately thin: authentication is middleware, authorisation and retrieval
 * live in the services, and this file only marshals request → service →
 * ApiResponse. It never puts internal retrieval detail (chunk ids, embeddings,
 * scores, prompts, or the API key) into a response body.
 */

/**
 * Whether the assistant is usable, so the UI can hide or explain itself rather
 * than letting an employee ask a question that will certainly fail.
 * Exposes booleans and a model name only — never a credential.
 */
export const getStatus = catchAsync(async (req, res) => {
  const enabled = isAssistantConfigured();
  res.json(
    new ApiResponse(
      200,
      {
        enabled,
        // Useful for support ("which model answered?"), harmless to reveal.
        model: enabled ? config.assistant.anthropic.model : null,
        semanticSearch: isEmbeddingEnabled(),
        maxQuestionChars: config.assistant.limits.maxQuestionChars,
      },
      'Company Assistant status',
    ),
  );
});

/** Ask a question, answered from the approved company documents this user may read. */
export const ask = catchAsync(async (req, res) => {
  const result = await assistantService.ask({
    orgId: req.user.orgId,
    user: req.user,
    question: req.body.question,
    history: req.body.history,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.json(new ApiResponse(200, result, 'Company Assistant answer'));
});

/** Summarise a single document the user is authorised to open. */
export const summariseDocument = catchAsync(async (req, res) => {
  const result = await assistantService.summariseDocument({
    orgId: req.user.orgId,
    user: req.user,
    documentId: req.params.id,
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  res.json(new ApiResponse(200, result, 'Document summary'));
});

/** Index coverage for the current organisation (admin view). */
export const getIndexStatus = catchAsync(async (req, res) => {
  const status = await indexService.getIndexStatus(req.user.orgId);
  res.json(new ApiResponse(200, status, 'Company Assistant index status'));
});

/**
 * Build or refresh this organisation's index.
 *
 * Indexing downloads and parses every changed file, so it runs in the
 * BACKGROUND and the request returns immediately — holding the connection open
 * would time out behind a proxy on any real corpus. Progress is read back from
 * GET /index-status.
 */
export const reindex = catchAsync(async (req, res) => {
  const { orgId } = req.user;
  const force = req.body?.force === true;

  indexService
    .indexOrganization(orgId, { force })
    .then((summary) =>
      console.info(
        `[assistant] reindex complete org=${orgId} indexed=${summary.indexed} skipped=${summary.skipped} ` +
          `empty=${summary.empty} unsupported=${summary.unsupported} failed=${summary.failed} ` +
          `chunks=${summary.chunks} purged=${summary.purged} tookMs=${summary.tookMs}`,
      ),
    )
    .catch((error) => console.error(`[assistant] reindex failed org=${orgId}: ${error.message}`));

  res.status(202).json(
    new ApiResponse(
      202,
      { started: true, force },
      'Indexing has started. It runs in the background — refresh the status in a moment to see progress.',
    ),
  );
});

export default { getStatus, ask, summariseDocument, getIndexStatus, reindex };
