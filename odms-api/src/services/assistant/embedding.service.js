import config from '../../config/index.js';

/**
 * Company Assistant — OPTIONAL semantic layer.
 *
 * ── Why this is optional ─────────────────────────────────────────────────────
 * Anthropic has no embeddings endpoint, so semantic search would mean adding a
 * second AI vendor. The assistant therefore ships with `provider: "none"`, in
 * which case retrieval runs lexically (the app's MongoDB text index) over query
 * terms that Claude itself expands — which handles the synonym case the brief
 * asks for ("maternity leave" finding "Employee Benefits and Leave Policy
 * 2026.pdf") without any second vendor.
 *
 * Setting ASSISTANT_EMBEDDINGS_PROVIDER to "voyage" or "openai" upgrades
 * retrieval to hybrid (lexical + vector) with no other change: the indexer
 * starts writing vectors and the retriever starts fusing them in.
 *
 * ── Why there is no vector database ──────────────────────────────────────────
 * This deployment runs a self-hosted MongoDB replica set, not Atlas, so
 * `$vectorSearch` is unavailable — and adding Pinecone or a second datastore
 * for one feature is not justified. Instead vectors are unit-normalised and
 * quantised to int8 (one byte per dimension), which puts a 1536-dimension
 * vector in 1.5 KB instead of 12 KB. That is what makes an in-process
 * similarity sweep over a bounded candidate set affordable: the retriever's
 * default 1500-vector ceiling is about 2 MB of memory, not 18 MB.
 *
 * Only `fetch` is used — no SDK, so enabling this adds no npm dependency.
 */

const { embeddings: embeddingCfg } = config.assistant;

const PROVIDERS = {
  voyage: {
    url: 'https://api.voyageai.com/v1/embeddings',
    defaultModel: 'voyage-3.5-lite',
    // Voyage distinguishes the document being stored from the query searching
    // for it, which measurably improves retrieval quality.
    body: (input, model, kind) => ({ input, model, input_type: kind === 'query' ? 'query' : 'document' }),
    headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  },
  openai: {
    url: 'https://api.openai.com/v1/embeddings',
    defaultModel: 'text-embedding-3-small',
    body: (input, model) => ({ input, model }),
    headers: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
  },
};

/** True when a usable embeddings provider is configured. */
export const isEmbeddingEnabled = () =>
  Boolean(PROVIDERS[embeddingCfg.provider] && embeddingCfg.apiKey);

/** The model identifier written onto each indexed chunk. */
export const embeddingModelName = () => {
  const provider = PROVIDERS[embeddingCfg.provider];
  if (!provider) return null;
  return `${embeddingCfg.provider}:${embeddingCfg.model || provider.defaultModel}`;
};

/**
 * Unit-normalise a vector, then quantise each dimension to a signed byte.
 *
 * After normalisation every component is in [-1, 1], so scaling by 127 and
 * rounding fits an Int8Array exactly. Cosine similarity between two such
 * vectors is their dot product divided by 127² — and because ranking only needs
 * the ORDER of the scores, the constant divisor can be applied once at the end.
 *
 * @param {number[]} vector
 * @returns {Buffer|null} one byte per dimension, or null for a degenerate vector
 */
export const quantise = (vector) => {
  if (!Array.isArray(vector) || vector.length === 0) return null;

  let sumSquares = 0;
  for (const value of vector) sumSquares += value * value;
  const magnitude = Math.sqrt(sumSquares);
  // An all-zero vector carries no direction and must not be stored: it would
  // score 0 against everything and pollute the index.
  if (!Number.isFinite(magnitude) || magnitude === 0) return null;

  const bytes = new Int8Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) {
    const scaled = Math.round((vector[i] / magnitude) * 127);
    // Clamp to the int8 range: rounding 1.0 * 127 can land on 127, but a
    // floating-point overshoot must never wrap to -128.
    bytes[i] = Math.max(-127, Math.min(127, scaled));
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};

/**
 * Cosine similarity between two quantised vectors, returned in [-1, 1].
 *
 * Mismatched dimensions score 0 rather than throwing — that happens when the
 * embedding model is changed and the index still holds vectors from the old
 * one, and a re-index (not a crash) is the right response.
 *
 * @param {Buffer} a
 * @param {Buffer} b
 * @returns {number}
 */
export const cosineQuantised = (a, b) => {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  const left = new Int8Array(a.buffer, a.byteOffset, a.length);
  const right = new Int8Array(b.buffer, b.byteOffset, b.length);
  let dot = 0;
  for (let i = 0; i < left.length; i += 1) dot += left[i] * right[i];
  // Both operands are unit vectors scaled by 127, so the product of the scales
  // is the normalising constant.
  return dot / (127 * 127);
};

/**
 * Embed a batch of texts.
 *
 * @param {string[]} texts
 * @param {'document'|'query'} [kind]
 * @returns {Promise<Array<Buffer|null>>} quantised vectors, positionally aligned with `texts`
 * @throws {Error} on provider failure — the caller decides whether that is fatal
 */
export const embedBatch = async (texts, kind = 'document') => {
  if (!isEmbeddingEnabled() || !texts?.length) return texts.map(() => null);

  const provider = PROVIDERS[embeddingCfg.provider];
  const model = embeddingCfg.model || provider.defaultModel;

  const response = await fetch(provider.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...provider.headers(embeddingCfg.apiKey) },
    body: JSON.stringify(provider.body(texts, model, kind)),
    // Without a timeout a hung provider would stall the indexing job forever.
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    // The provider's body can echo the submitted text (which is company
    // document content), so only the status is surfaced.
    throw new Error(`Embedding provider ${embeddingCfg.provider} returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const rows = payload?.data;
  if (!Array.isArray(rows) || rows.length !== texts.length) {
    throw new Error(
      `Embedding provider ${embeddingCfg.provider} returned ${rows?.length ?? 0} vectors for ${texts.length} inputs`,
    );
  }

  // Both providers return `index` on each row; sorting by it guarantees
  // alignment with the input even if the provider reorders.
  return [...rows]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((row) => quantise(row.embedding));
};

/**
 * Embed the texts in provider-sized batches.
 *
 * @param {string[]} texts
 * @param {'document'|'query'} [kind]
 * @returns {Promise<Array<Buffer|null>>}
 */
export const embedAll = async (texts, kind = 'document') => {
  if (!isEmbeddingEnabled() || !texts?.length) return (texts || []).map(() => null);

  const out = [];
  for (let i = 0; i < texts.length; i += embeddingCfg.batchSize) {
    out.push(...(await embedBatch(texts.slice(i, i + embeddingCfg.batchSize), kind)));
  }
  return out;
};

/**
 * Embed a single query string. Returns null when embeddings are disabled or the
 * provider fails — retrieval then runs lexically rather than erroring, so a
 * provider outage degrades result quality instead of breaking search.
 *
 * @param {string} text
 * @returns {Promise<Buffer|null>}
 */
export const embedQuery = async (text) => {
  if (!isEmbeddingEnabled()) return null;
  try {
    const [vector] = await embedBatch([String(text).slice(0, 8000)], 'query');
    return vector || null;
  } catch (error) {
    console.warn(`[assistant] query embedding unavailable, falling back to lexical search: ${error.message}`);
    return null;
  }
};

export default {
  isEmbeddingEnabled,
  embeddingModelName,
  embedAll,
  embedBatch,
  embedQuery,
  quantise,
  cosineQuantised,
};
