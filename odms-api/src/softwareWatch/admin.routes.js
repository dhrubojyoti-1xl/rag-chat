/**
 * SoftwareWatch — admin routes (Phase 4), behind the platform-admin guard.
 * Mounted at /api/v1/platform/data-platforms. Manages consumers + scoped keys.
 * The raw key is revealed exactly once, at creation. keyHash is never returned.
 */
import { Router } from 'express';
import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import { generateKey } from './auth.js';
import { buildDomains } from './registry.js';

const router = Router();
router.use(authenticate, isSuperAdmin);

// Never expose the hash; present a safe key view.
const safeKey = (k) => ({
  id: k.id, consumerId: k.consumerId, label: k.label, keyPrefix: k.keyPrefix, last4: k.last4,
  scopes: k.scopes, allowedIps: k.allowedIps, enabled: k.enabled, expiresAt: k.expiresAt,
  lastUsedAt: k.lastUsedAt, usageCount: k.usageCount, revokedAt: k.revokedAt, createdAt: k.createdAt,
});

const validScopes = (s) => Array.isArray(s) && s.every((x) => typeof x === 'string' && x.trim());
const validIps = (s) => s === undefined || (Array.isArray(s) && s.every((x) => typeof x === 'string'));
const parseExpiry = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new ApiError(422, 'expiresAt must be an ISO8601 date.');
  return d;
};

// GET /catalog — the domain/scope catalog so the admin UI can build scope pickers.
router.get('/catalog', catchAsync(async (req, res) => {
  const domains = buildDomains();
  const scopes = ['*', ...domains.filter((d) => d.status !== 'none').map((d) => d.name),
    ...domains.flatMap((d) => d.resources.map((r) => `${d.name}/${r}`))];
  res.json(new ApiResponse(200, { domains, scopes }, 'Catalog retrieved'));
}));

// GET / — list consumers with their (sanitised) keys.
router.get('/', catchAsync(async (req, res) => {
  const consumers = await prisma.swConsumer.findMany({ orderBy: { createdAt: 'desc' } });
  const keys = await prisma.swKey.findMany({ where: { consumerId: { in: consumers.map((c) => c.id) } } });
  const byConsumer = {};
  for (const k of keys) (byConsumer[k.consumerId] ||= []).push(safeKey(k));
  res.json(new ApiResponse(200, consumers.map((c) => ({ ...c, keys: byConsumer[c.id] || [] })), 'Consumers retrieved'));
}));

// POST / — create a consumer + its first key. Reveals the raw key ONCE.
router.post('/', catchAsync(async (req, res) => {
  const { name, key = {} } = req.body || {};
  if (!name || typeof name !== 'string' || !name.trim()) throw new ApiError(422, 'name is required.');
  const scopes = key.scopes ?? ['*'];
  if (!validScopes(scopes)) throw new ApiError(422, 'scopes must be a non-empty array of strings.');
  if (!validIps(key.allowedIps)) throw new ApiError(422, 'allowedIps must be an array of strings.');
  const expiresAt = parseExpiry(key.expiresAt);

  const consumer = await prisma.swConsumer.create({ data: { name: name.trim(), createdBy: req.user.id } });
  const raw = generateKey();
  const created = await prisma.swKey.create({
    data: {
      consumerId: consumer.id, label: key.label || 'default', keyHash: raw.keyHash,
      keyPrefix: raw.keyPrefix, last4: raw.last4, scopes, allowedIps: key.allowedIps || [], expiresAt,
    },
  });
  res.json(new ApiResponse(201, {
    consumer, key: safeKey(created),
    raw_key: raw.raw, // shown ONCE — not stored, not retrievable again
  }, 'Consumer created. Copy the key now — it will not be shown again.'));
}));

// POST /:id/keys — add another key to a consumer. Reveals raw ONCE.
router.post('/:id/keys', catchAsync(async (req, res) => {
  const consumer = await prisma.swConsumer.findUnique({ where: { id: req.params.id } });
  if (!consumer) throw new ApiError(404, 'Consumer not found.');
  const { label, scopes = ['*'], allowedIps } = req.body || {};
  if (!validScopes(scopes)) throw new ApiError(422, 'scopes must be a non-empty array of strings.');
  if (!validIps(allowedIps)) throw new ApiError(422, 'allowedIps must be an array of strings.');
  const expiresAt = parseExpiry(req.body?.expiresAt);

  const raw = generateKey();
  const created = await prisma.swKey.create({
    data: {
      consumerId: consumer.id, label: label || 'key', keyHash: raw.keyHash,
      keyPrefix: raw.keyPrefix, last4: raw.last4, scopes, allowedIps: allowedIps || [], expiresAt,
    },
  });
  res.json(new ApiResponse(201, { key: safeKey(created), raw_key: raw.raw }, 'Key created. Copy it now — it will not be shown again.'));
}));

// PATCH /:id — enable/disable/rename a consumer.
router.patch('/:id', catchAsync(async (req, res) => {
  const data = {};
  if (typeof req.body?.name === 'string' && req.body.name.trim()) data.name = req.body.name.trim();
  if (typeof req.body?.enabled === 'boolean') data.enabled = req.body.enabled;
  const updated = await prisma.swConsumer.update({ where: { id: req.params.id }, data });
  res.json(new ApiResponse(200, updated, 'Consumer updated'));
}));

// PATCH /:id/keys/:keyId — update a key's scopes / ips / enabled / expiry / label.
router.patch('/:id/keys/:keyId', catchAsync(async (req, res) => {
  const data = {};
  if (req.body?.label !== undefined) data.label = String(req.body.label);
  if (req.body?.scopes !== undefined) { if (!validScopes(req.body.scopes)) throw new ApiError(422, 'scopes must be a non-empty array of strings.'); data.scopes = req.body.scopes; }
  if (req.body?.allowedIps !== undefined) { if (!validIps(req.body.allowedIps)) throw new ApiError(422, 'allowedIps must be an array of strings.'); data.allowedIps = req.body.allowedIps; }
  if (typeof req.body?.enabled === 'boolean') data.enabled = req.body.enabled;
  if (req.body?.expiresAt !== undefined) data.expiresAt = parseExpiry(req.body.expiresAt);
  const updated = await prisma.swKey.update({ where: { id: req.params.keyId }, data });
  res.json(new ApiResponse(200, safeKey(updated), 'Key updated'));
}));

// DELETE /:id/keys/:keyId — revoke a key (disable + timestamp; row kept for audit).
router.delete('/:id/keys/:keyId', catchAsync(async (req, res) => {
  const updated = await prisma.swKey.update({
    where: { id: req.params.keyId }, data: { enabled: false, revokedAt: new Date() },
  });
  res.json(new ApiResponse(200, safeKey(updated), 'Key revoked'));
}));

// DELETE /:id — HARD-delete the consumer and all its keys (admin card disappears).
router.delete('/:id', catchAsync(async (req, res) => {
  await prisma.swKey.deleteMany({ where: { consumerId: req.params.id } });
  await prisma.swConsumer.delete({ where: { id: req.params.id } });
  res.json(new ApiResponse(200, { id: req.params.id }, 'Consumer and its keys deleted'));
}));

export default router;
