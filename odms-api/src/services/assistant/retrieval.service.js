import prisma from '../../config/database.js';
import config from '../../config/index.js';
import { DOCUMENT_STATUS } from '../../utils/constants.js';
import { buildVisibilityFilter } from '../../utils/visibilityFilter.js';
import { getForbiddenDocumentIds } from '../../utils/documentAccess.js';
import { tokenise } from './chunker.js';
import { embedQuery, cosineQuantised, isEmbeddingEnabled } from './embedding.service.js';
import { expandQuery } from './llm.service.js';

/**
 * Company Assistant — retrieval.
 *
 * ═══ THE SECURITY BOUNDARY ═══════════════════════════════════════════════════
 *
 * Authorisation happens BEFORE the search runs, never after and never in the
 * prompt. The order is fixed:
 *
 *   1. resolveAuthorizedSources() asks the application's OWN access rules which
 *      documents and policies this employee may open — the same
 *      buildVisibilityFilter + getForbiddenDocumentIds pair the document list
 *      uses, and the same published/department-targeting rule the policy
 *      library uses. Nothing about that set comes from the request body; it is
 *      derived entirely from the authenticated `req.user`.
 *   2. Every index query is then constrained to `orgId` AND that id list. A
 *      chunk belonging to any other source cannot be returned, ranked, scored,
 *      or counted — it is outside the query.
 *   3. Selected chunks are re-verified against the live source rows before any
 *      text is assembled, so a document that was archived, deleted, or moved
 *      into a restricted folder after indexing drops out even if its chunks
 *      still exist.
 *
 * The model is never asked to respect permissions, because it is never given
 * anything it should not see.
 */

const { retrieval: retrievalCfg } = config.assistant;

/** MongoDB extended-JSON ObjectId, required by raw commands. */
const oid = (id) => ({ $oid: String(id) });

/**
 * The documents and policies this viewer is allowed to read, right now.
 *
 * @param {string} orgId
 * @param {{userId: string, roleId?: string, roleName: string, departmentId?: string|null}} viewer
 * @returns {Promise<{documentIds: string[], policyIds: string[], truncated: boolean}>}
 */
export const resolveAuthorizedSources = async (orgId, viewer) => {
  const { userId, roleId, roleName, departmentId } = viewer;
  const cap = retrievalCfg.maxAuthorizedSources;

  // ── Documents ────────────────────────────────────────────────────────────
  // buildVisibilityFilter enforces org + private/department/organization
  // visibility; getForbiddenDocumentIds enforces Secure Folders and Secure
  // Documents (including expired, time-limited grants). Both are the
  // application's existing helpers — this feature adds no parallel rule set,
  // so a change to document permissions automatically applies here too.
  const where = buildVisibilityFilter({
    orgId,
    userId,
    userDepartmentId: departmentId,
    roleName,
  });
  // Archived documents are not part of the approved knowledge base.
  where.status = { not: DOCUMENT_STATUS.ARCHIVED };

  const forbiddenIds = await getForbiddenDocumentIds(orgId, { userId, roleId, roleName });
  if (forbiddenIds.length) where.id = { notIn: forbiddenIds };

  const documents = await prisma.document.findMany({
    where,
    select: { id: true },
    take: cap + 1,
  });

  // ── Policies ─────────────────────────────────────────────────────────────
  // Only PUBLISHED policies are company-approved knowledge, so drafts, pending
  // and rejected policies are excluded for everyone — including admins, who can
  // still read them through the policy library itself. Department targeting
  // mirrors orgPolicy.service.listPolicies: an empty departmentIds means the
  // whole organisation, otherwise only the targeted departments.
  const policies = await prisma.orgPolicy.findMany({
    where: {
      orgId,
      AND: [
        // `status: null` alone misses rows where the field is absent entirely
        // (legacy policies predate it), hence the explicit isSet check — the
        // same MongoDB guard used across this codebase.
        { OR: [{ status: 'published' }, { status: null }, { status: { isSet: false } }] },
        departmentId
          ? { OR: [{ departmentIds: { isEmpty: true } }, { departmentIds: { has: departmentId } }] }
          : { departmentIds: { isEmpty: true } },
      ],
    },
    select: { id: true },
    take: cap + 1,
  });

  const truncated = documents.length > cap || policies.length > cap;
  if (truncated) {
    // Never truncate silently: a capped source list means retrieval is not
    // searching everything the employee could see.
    console.warn(
      `[assistant] authorised source list capped at ${cap} for org ${orgId} ` +
        `(documents: ${documents.length}, policies: ${policies.length}). ` +
        'Raise ASSISTANT_MAX_AUTHORIZED_SOURCES if this org has grown beyond it.',
    );
  }

  return {
    documentIds: documents.slice(0, cap).map((d) => d.id),
    policyIds: policies.slice(0, cap).map((p) => p.id),
    truncated,
  };
};

/**
 * The raw-MongoDB match constraining every search to the authorised set.
 * Built once and reused so no query path can accidentally omit it.
 */
const authorizedMatch = ({ orgId, documentIds, policyIds }) => {
  const clauses = [];
  if (documentIds.length) {
    clauses.push({ sourceType: 'document', sourceId: { $in: documentIds.map(oid) } });
  }
  if (policyIds.length) {
    clauses.push({ sourceType: 'policy', sourceId: { $in: policyIds.map(oid) } });
  }
  return { orgId: oid(orgId), $or: clauses };
};

/** The Prisma equivalent of `authorizedMatch`, for the typed query paths. */
const authorizedWhere = ({ orgId, documentIds, policyIds }) => ({
  orgId,
  OR: [
    ...(documentIds.length ? [{ sourceType: 'document', sourceId: { in: documentIds } }] : []),
    ...(policyIds.length ? [{ sourceType: 'policy', sourceId: { in: policyIds } }] : []),
  ],
});

/** Shape a raw MongoDB chunk document into the plain object the pipeline uses. */
const fromRaw = (doc) => ({
  id: doc._id?.$oid || String(doc._id),
  sourceType: doc.sourceType,
  sourceId: doc.sourceId?.$oid || String(doc.sourceId),
  sourceTitle: doc.sourceTitle,
  chunkIndex: doc.chunkIndex,
  page: doc.page ?? null,
  section: doc.section ?? null,
  text: doc.text,
});

/**
 * Lexical candidates from the MongoDB text index.
 *
 * Falls back to a keyword-array match when the text index is missing (for
 * example on a fresh database where `ensureTextIndex` has not yet run, or where
 * the DB user cannot create indexes) — degraded ranking rather than no search.
 */
const lexicalSearch = async (scope, terms, limit) => {
  if (!terms.length) return [];
  const match = authorizedMatch(scope);
  if (!match.$or.length) return [];

  // Terms are passed to $text UNQUOTED and word by word, so MongoDB ORs them
  // and ranks by text score.
  //
  // Quoting a multi-word expansion ("work from home") would be wrong: MongoDB
  // treats a quoted phrase as REQUIRED, so a single expansion phrase that does
  // not appear verbatim eliminates every result — including documents that
  // match all the other terms. Recall matters far more than phrase precision
  // here, because the fused ranking and the model's own grounding decide what
  // is actually relevant.
  const words = [...new Set(terms.flatMap((term) => tokenise(term)))].slice(0, 40);
  if (!words.length) return [];
  const search = words.join(' ');

  try {
    const result = await prisma.$runCommandRaw({
      aggregate: 'assistant_chunks',
      pipeline: [
        { $match: { ...match, $text: { $search: search } } },
        { $addFields: { _score: { $meta: 'textScore' } } },
        { $sort: { _score: -1 } },
        { $limit: limit },
        { $project: { text: 1, sourceType: 1, sourceId: 1, sourceTitle: 1, chunkIndex: 1, page: 1, section: 1, _score: 1 } },
      ],
      cursor: {},
    });
    return (result?.cursor?.firstBatch || []).map((doc) => ({ ...fromRaw(doc), lexicalScore: doc._score || 0 }));
  } catch (error) {
    console.warn(`[assistant] text-index search unavailable, using keyword fallback: ${error.message}`);
    return keywordFallbackSearch(scope, terms, limit);
  }
};

/**
 * Keyword fallback: match the indexed `keywords` array and rank by how many
 * distinct query terms a chunk contains. Cruder than the text index (no term
 * weighting) but it uses the same authorised scope and needs no index.
 */
const keywordFallbackSearch = async (scope, terms, limit) => {
  // Multi-word phrases were tokenised into the keywords array word by word, so
  // the fallback searches on single words.
  const words = [...new Set(terms.flatMap((term) => tokenise(term)))].slice(0, 30);
  if (!words.length) return [];

  const rows = await prisma.assistantChunk.findMany({
    where: { ...authorizedWhere(scope), keywords: { hasSome: words } },
    select: {
      id: true, sourceType: true, sourceId: true, sourceTitle: true,
      chunkIndex: true, page: true, section: true, text: true, keywords: true,
    },
    take: limit * 4,
  });

  const wordSet = new Set(words);
  return rows
    .map((row) => {
      const matched = row.keywords.filter((keyword) => wordSet.has(keyword)).length;
      const { keywords, ...rest } = row;
      return { ...rest, lexicalScore: matched };
    })
    .filter((row) => row.lexicalScore > 0)
    .sort((a, b) => b.lexicalScore - a.lexicalScore)
    .slice(0, limit);
};

/**
 * Semantic candidates: cosine similarity over the authorised set's quantised
 * vectors. Returns [] when embeddings are not configured.
 *
 * The sweep is bounded by `maxVectorScan`. For a typical organisation the whole
 * authorised index fits inside that bound and the search is exhaustive; when it
 * does not, the truncation is logged and reported rather than hidden.
 */
const semanticSearch = async (scope, queryVector, limit) => {
  if (!queryVector) return { hits: [], truncated: false };

  const rows = await prisma.assistantChunk.findMany({
    where: { ...authorizedWhere(scope), embedding: { not: null } },
    select: {
      id: true, sourceType: true, sourceId: true, sourceTitle: true,
      chunkIndex: true, page: true, section: true, text: true, embedding: true,
    },
    // Deterministic order so a capped sweep is at least reproducible.
    orderBy: [{ sourceId: 'asc' }, { chunkIndex: 'asc' }],
    take: retrievalCfg.maxVectorScan + 1,
  });

  const truncated = rows.length > retrievalCfg.maxVectorScan;
  if (truncated) {
    console.warn(
      `[assistant] semantic sweep capped at ${retrievalCfg.maxVectorScan} chunks; ` +
        'some authorised content was not scored semantically (lexical search still covered it). ' +
        'Raise ASSISTANT_MAX_VECTOR_SCAN or enable an Atlas vector index.',
    );
  }

  const hits = rows
    .slice(0, retrievalCfg.maxVectorScan)
    .map(({ embedding, ...rest }) => ({
      ...rest,
      semanticScore: cosineQuantised(queryVector, embedding ? Buffer.from(embedding) : null),
    }))
    // Below this the "match" is noise, and feeding noise to the model is how
    // ungrounded answers happen.
    .filter((row) => row.semanticScore > 0.25)
    .sort((a, b) => b.semanticScore - a.semanticScore)
    .slice(0, limit);

  return { hits, truncated };
};

/**
 * Reciprocal-rank fusion of the lexical and semantic result lists.
 *
 * RRF combines rankings without needing the two score scales to be comparable —
 * a text-index score and a cosine similarity are not, so simply adding them
 * would let one dominate arbitrarily.
 */
const fuse = (lists, k = 60) => {
  const scores = new Map();
  const byId = new Map();
  for (const list of lists) {
    list.forEach((item, rank) => {
      byId.set(item.id, { ...(byId.get(item.id) || {}), ...item });
      scores.set(item.id, (scores.get(item.id) || 0) + 1 / (k + rank + 1));
    });
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, score]) => ({ ...byId.get(id), score }));
};

/**
 * Re-verify selected chunks against the live source rows.
 *
 * Defence in depth and correctness in one step: it drops chunks whose document
 * or policy has since been archived or deleted, and it re-confirms the source
 * is still inside the authorised id list. It also supplies the CURRENT title
 * and expiry state, so a citation never shows a stale name.
 */
const verifyAndDecorate = async (chunks, scope) => {
  const documentIds = [...new Set(chunks.filter((c) => c.sourceType === 'document').map((c) => c.sourceId))];
  const policyIds = [...new Set(chunks.filter((c) => c.sourceType === 'policy').map((c) => c.sourceId))];

  const allowedDocs = new Set(scope.documentIds);
  const allowedPolicies = new Set(scope.policyIds);

  const [documents, policies] = await Promise.all([
    documentIds.length
      ? prisma.document.findMany({
          // orgId is re-asserted here so a chunk row with a mismatched orgId
          // (impossible via the indexer, but this is the last gate) is dropped.
          where: { id: { in: documentIds.filter((id) => allowedDocs.has(id)) }, orgId: scope.orgId },
          select: { id: true, title: true, status: true, expiryDate: true, fileType: true },
        })
      : [],
    policyIds.length
      ? prisma.orgPolicy.findMany({
          where: { id: { in: policyIds.filter((id) => allowedPolicies.has(id)) }, orgId: scope.orgId },
          select: { id: true, name: true, status: true, category: true },
        })
      : [],
  ]);

  const liveDocs = new Map(
    documents
      .filter((d) => d.status !== DOCUMENT_STATUS.ARCHIVED)
      .map((d) => [
        d.id,
        {
          title: d.title,
          expired: Boolean(d.expiryDate && Date.now() > new Date(d.expiryDate).getTime()),
        },
      ]),
  );
  const livePolicies = new Map(
    policies
      .filter((p) => p.status === 'published' || p.status == null)
      .map((p) => [p.id, { title: p.name, category: p.category || null }]),
  );

  return chunks
    .map((chunk) => {
      const live = chunk.sourceType === 'document' ? liveDocs.get(chunk.sourceId) : livePolicies.get(chunk.sourceId);
      if (!live) return null; // deleted, archived, unpublished, or no longer authorised
      return { ...chunk, sourceTitle: live.title, expired: live.expired || false, category: live.category || null };
    })
    .filter(Boolean);
};

/**
 * Retrieve grounding context for a question, within the viewer's permissions.
 *
 * @param {{orgId: string, viewer: object, question: string}} params
 * @returns {Promise<{chunks: Array, sources: Array, meta: object}>}
 */
export const retrieveContext = async ({ orgId, viewer, question }) => {
  const startedAt = Date.now();

  // (1) AUTHORISE FIRST. Everything below is scoped by this result.
  const { documentIds, policyIds, truncated: sourcesTruncated } = await resolveAuthorizedSources(orgId, viewer);
  const scope = { orgId, documentIds, policyIds };

  if (!documentIds.length && !policyIds.length) {
    return {
      chunks: [],
      sources: [],
      meta: { authorizedSources: 0, reason: 'no_authorized_sources', tookMs: Date.now() - startedAt },
    };
  }

  // (2) Build search terms. Claude's expansion is what gives a lexical index
  //     semantic reach; the raw question's own terms are always included so a
  //     failed expansion still searches sensibly.
  const baseTerms = tokenise(question);
  const [expanded, queryVector] = await Promise.all([
    expandQuery(question),
    isEmbeddingEnabled() ? embedQuery(question) : Promise.resolve(null),
  ]);
  const terms = [...new Set([...baseTerms, ...expanded])].slice(0, 40);

  // (3) Search — always inside the authorised scope.
  const [lexicalHits, semantic] = await Promise.all([
    lexicalSearch(scope, terms, retrievalCfg.lexicalCandidates),
    semanticSearch(scope, queryVector, retrievalCfg.lexicalCandidates),
  ]);

  const fused = fuse([lexicalHits, semantic.hits]);

  // (4) Re-verify against live sources, then take the top K.
  const verified = await verifyAndDecorate(fused.slice(0, retrievalCfg.topK * 3), scope);
  const selected = [];
  let contextChars = 0;
  for (const chunk of verified) {
    if (selected.length >= retrievalCfg.topK) break;
    if (contextChars + chunk.text.length > retrievalCfg.maxContextChars) continue;
    selected.push(chunk);
    contextChars += chunk.text.length;
  }

  // (5) One entry per distinct source, in the order the model sees them, so the
  //     UI can list "Sources" without repeating a document per chunk.
  const sources = [];
  const seen = new Map();
  selected.forEach((chunk, index) => {
    const key = `${chunk.sourceType}:${chunk.sourceId}`;
    if (seen.has(key)) {
      const existing = sources[seen.get(key)];
      if (Number.isInteger(chunk.page) && !existing.pages.includes(chunk.page)) existing.pages.push(chunk.page);
      if (chunk.section && !existing.sections.includes(chunk.section)) existing.sections.push(chunk.section);
      existing.references.push(index + 1);
      return;
    }
    seen.set(key, sources.length);
    sources.push({
      reference: index + 1,
      references: [index + 1],
      sourceType: chunk.sourceType,
      // The id the frontend uses to link straight to the document/policy.
      sourceId: chunk.sourceId,
      title: chunk.sourceTitle,
      // Only real metadata — an empty array means the source genuinely has none.
      pages: Number.isInteger(chunk.page) ? [chunk.page] : [],
      sections: chunk.section ? [chunk.section] : [],
      expired: chunk.expired || false,
      category: chunk.category || null,
    });
  });

  return {
    chunks: selected,
    sources,
    meta: {
      authorizedSources: documentIds.length + policyIds.length,
      authorizedDocuments: documentIds.length,
      authorizedPolicies: policyIds.length,
      lexicalCandidates: lexicalHits.length,
      semanticCandidates: semantic.hits.length,
      semanticEnabled: Boolean(queryVector),
      queryExpanded: expanded.length > 0,
      contextChars,
      // Surfaced so a capped search is visible to operators, never silent.
      sourcesTruncated,
      vectorScanTruncated: semantic.truncated,
      tookMs: Date.now() - startedAt,
    },
  };
};

export default { retrieveContext, resolveAuthorizedSources };
