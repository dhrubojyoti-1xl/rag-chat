/**
 * SoftwareWatch — the read-only, GET-only gateway router.
 * Mounted at /api/software-watch/v1. Every route is GET. Auth on every request;
 * discovery routes need a valid key but no scope; resource routes need scope.
 */
import { Router } from 'express';
import {
  ok, fail, guard, parseLimit, parseUpdatedSince, runList,
} from './contract.js';
import { authenticate, hasScope } from './auth.js';
import { findResource } from './resources.js';
import { DOMAIN_NAMES } from './registry.js';
import { buildCapabilities, buildHealth, buildSchema } from './discovery.js';

const router = Router();

// Reject any non-GET verb up front — the gateway is read-only, structurally.
router.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 'resource_not_supported', 'The gateway is read-only; only GET is supported.');
  }
  return next();
});

// Auth on everything.
router.use(authenticate);

// ---- discovery (valid key, NO scope) ----------------------------------------
router.get('/health', guard(async (req, res) => ok(res, {
  domain: 'watcher-meta', resource: 'health', data: [buildHealth()],
})));

router.get('/capabilities', guard(async (req, res) => {
  const caps = await buildCapabilities();
  return ok(res, { domain: 'watcher-meta', resource: 'capabilities', data: [caps] });
}));

router.get('/schema/:domain', guard(async (req, res) => {
  const schema = buildSchema(req.params.domain);
  if (!schema) return fail(res, 'domain_not_supported', `Unknown domain "${req.params.domain}".`);
  return ok(res, { domain: req.params.domain, resource: 'schema', data: [schema] });
}));

// ---- resources (valid key + scope) ------------------------------------------
router.get('/:domain/:resource', guard(async (req, res) => {
  const { domain, resource } = req.params;

  if (!DOMAIN_NAMES.includes(domain)) {
    return fail(res, 'domain_not_supported', `Unknown domain "${domain}".`);
  }
  const def = findResource(domain, resource);
  if (!def) {
    return fail(res, 'resource_not_supported', `Resource "${domain}/${resource}" is not served by this product.`);
  }
  if (!hasScope(req.sw.scopes, domain, resource)) {
    return fail(res, 'forbidden_scope', 'Your key does not have access to this resource.');
  }

  const limit = parseLimit(req.query.limit);
  const cursor = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : null;

  // ---- aggregate resource: exactly one summary row (still an array) ----
  if (def.aggregate) {
    const tenantId = typeof req.query.tenant_id === 'string' ? req.query.tenant_id : null;
    const rows = await def.aggregate({ tenantId });
    return ok(res, {
      domain, resource, data: rows,
      page: { limit: rows.length, next_cursor: null, has_more: false },
      computedAt: rows[0]?.computed_at || null,
    });
  }

  // ---- per-record resource: generic list runner ----
  const updatedSince = def.updatedSinceField ? parseUpdatedSince(req.query.updated_since) : null;

  // Build resource filter from the declared params (validates enums, applies maps).
  const resourceFilter = {};
  for (const p of def.params || []) {
    const val = req.query[p.name];
    if (val === undefined) continue;
    if (p.enum && !p.enum.includes(val)) {
      return fail(res, 'invalid_param', `${p.name} must be one of: ${p.enum.join(', ')}.`);
    }
    resourceFilter[p.field] = p.map?.[val] ?? val;
  }

  const result = await runList(def.model(), def.serialize, {
    baseFilter: def.baseFilter || {},
    updatedSinceField: def.updatedSinceField,
    updatedSince,
    resourceFilter,
    cursor,
    limit,
    include: def.include,
    enrich: def.enrich || null,
  });

  return ok(res, { domain, resource, data: result.data, page: result.page });
}));

// Anything else under the gateway → resource_not_supported (never a 200 error).
router.use((req, res) => fail(res, 'resource_not_supported', 'Unknown gateway path.'));

export default router;
