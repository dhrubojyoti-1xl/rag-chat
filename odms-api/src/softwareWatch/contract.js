/**
 * SoftwareWatch — Phase 1: the shared contract.
 *
 * One success envelope, one error shape, field conventions, opaque cursor
 * pagination, and ONE generic list runner every per-record resource flows
 * through. Nothing here is product-specific.
 */

export const SCHEMA_VERSION = '2.0';
export const CONTRACT_VERSION = '2.0';

export const SOFTWARE = {
  key: 'dizola-odms',
  name: 'Dizola (ODMS)',
  category: 'document-management',
};

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;

// ---- error codes → HTTP status -------------------------------------------
export const ERRORS = {
  unauthorized: 401,
  forbidden_ip: 403,
  forbidden_scope: 403,
  domain_not_supported: 404,
  resource_not_supported: 404,
  invalid_param: 422,
  internal: 500,
};

/** Send a contract error. NEVER a 200-with-error-body. */
export function fail(res, code, message) {
  const status = ERRORS[code] || 500;
  return res.status(status).json({ error: { code, message: message || code } });
}

/** Send a success envelope. `data` is ALWAYS an array. */
export function ok(res, { domain, resource, data, page, totalEstimate = null, computedAt = null, warnings = [] }) {
  const list = Array.isArray(data) ? data : [data];
  return res.status(200).json({
    data: list,
    meta: {
      software: SOFTWARE.key,
      domain,
      resource,
      generated_at: new Date().toISOString(),
      schema_version: SCHEMA_VERSION,
      count: list.length,
      page: page || { limit: list.length, next_cursor: null, has_more: false },
      total_estimate: totalEstimate,
      computed_at: computedAt,
    },
    warnings,
  });
}

// ---- field conventions ----------------------------------------------------
export const iso = (d) => (d ? new Date(d).toISOString() : null);
export const idStr = (v) => (v === null || v === undefined ? null : String(v));

/** Money is ALWAYS { amount:"48200.00", currency }. currency required. */
export const money = (amount, currency) => ({
  amount: (Number.isFinite(amount) ? amount : 0).toFixed(2),
  currency: currency || 'USD',
});

/** Normalise any billing period's price to a monthly figure. */
export function toMonthly(amount, cycle) {
  const a = Number(amount) || 0;
  switch ((cycle || 'monthly').toLowerCase()) {
    case 'yearly': case 'annual': return a / 12;
    case 'weekly': return (a * 52) / 12;
    case 'one_time': case 'onetime': case 'lifetime': return 0;
    default: return a; // monthly
  }
}

// ---- params ---------------------------------------------------------------
/** Parse & clamp ?limit=; returns { limit } or throws invalid_param string. */
export function parseLimit(raw) {
  if (raw === undefined) return DEFAULT_LIMIT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw 'limit must be a positive integer';
  return Math.min(n, MAX_LIMIT);
}

/** Parse ?updated_since= (ISO8601) → Date or throws invalid_param string. */
export function parseUpdatedSince(raw) {
  if (raw === undefined) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw 'updated_since must be an ISO8601 date';
  return d;
}

/**
 * Generic list runner (Prisma/Mongo). Opaque _id cursor pagination:
 *   WHERE _id > cursor AND <baseFilter> AND <updated_since> AND <resource filters>
 *   ORDER BY _id ASC LIMIT n+1
 *
 * Stages, in order (a caller can never WIDEN baseFilter):
 *   baseFilter (server-pinned) → updated_since → resource filters → cursor → limit → serialize
 *
 * @param model        prisma delegate (e.g. prisma.document)
 * @param serialize    pure fn(doc) → whitelisted row
 * @param opts.baseFilter    server-pinned where (default {})
 * @param opts.updatedSinceField  column used by ?updated_since (default 'updatedAt', null = unsupported)
 * @param opts.updatedSince  Date | null
 * @param opts.resourceFilter object merged into where (already validated by caller)
 * @param opts.cursor  string _id or null
 * @param opts.limit   number
 * @param opts.enrich  async fn(pageDocs) → context passed as 2nd arg to serialize (ONE aggregate, no N+1)
 */
export async function runList(model, serialize, opts = {}) {
  const {
    baseFilter = {}, updatedSinceField = 'updatedAt', updatedSince = null,
    resourceFilter = {}, cursor = null, limit = DEFAULT_LIMIT, enrich = null,
    include = undefined,
  } = opts;

  const where = { ...baseFilter, ...resourceFilter };
  if (updatedSince && updatedSinceField) where[updatedSinceField] = { gte: updatedSince };
  if (cursor) where.id = { gt: cursor };

  const query = { where, orderBy: { id: 'asc' }, take: limit + 1 };
  if (include) query.include = include;
  const rows = await model.findMany(query);

  const hasMore = rows.length > limit;
  const pageDocs = hasMore ? rows.slice(0, limit) : rows;
  const ctx = enrich ? await enrich(pageDocs) : undefined;
  const data = pageDocs.map((d) => serialize(d, ctx));
  const nextCursor = hasMore ? String(pageDocs[pageDocs.length - 1].id) : null;

  return { data, page: { limit, next_cursor: nextCursor, has_more: hasMore } };
}

/** Wrap an async route so any throw becomes a contract 500, never a leak. */
export function guard(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      // Validation helpers throw a plain string message → 422.
      if (typeof err === 'string') return fail(res, 'invalid_param', err);
      // eslint-disable-next-line no-console
      console.error('[software-watch] internal error:', err?.message || err);
      return fail(res, 'internal', 'An internal error occurred.');
    }
  };
}
