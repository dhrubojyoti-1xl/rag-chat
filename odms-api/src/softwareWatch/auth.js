/**
 * SoftwareWatch — Phase 4: DB-managed scoped-key auth (no env key).
 *
 * Fail closed: any missing / unknown / disabled / revoked / expired key — or a
 * disabled consumer — yields ONE generic 401 that never reveals which keys
 * exist. Per-key IP/CIDR allow-list (miss → 403 forbidden_ip). Scope check via
 * hasScope() (403 forbidden_scope). Every request is logged append-only.
 */
import crypto from 'node:crypto';
import prisma from '../config/database.js';
import { fail } from './contract.js';

export const KEY_PREFIX = 'sw_live_';
const KEY_BODY_LEN = 43;
const BASE62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** 43 chars of UNBIASED base62 via reject-sampling (drop raw bytes ≥ 248 = 62×4). */
function base62(n) {
  let out = '';
  while (out.length < n) {
    const buf = crypto.randomBytes(n - out.length + 8);
    for (const b of buf) {
      if (b >= 248) continue; // reject to remove modulo bias
      out += BASE62[b % 62];
      if (out.length === n) break;
    }
  }
  return out;
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Mint a raw key + its stored fields. Raw is revealed to the admin exactly once. */
export function generateKey() {
  const raw = KEY_PREFIX + base62(KEY_BODY_LEN);
  return { raw, keyHash: sha256(raw), keyPrefix: KEY_PREFIX, last4: raw.slice(-4) };
}

// ---- IP / CIDR allow-list ----------------------------------------------------
const normalizeIp = (ip) => (ip || '').replace(/^::ffff:/, '');

function ipv4ToInt(ip) {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const part of p) {
    const o = Number(part);
    if (!Number.isInteger(o) || o < 0 || o > 255) return null;
    n = (n << 8) + o;
  }
  return n >>> 0;
}

/** True if ip matches an allow-list entry (exact IP or IPv4 CIDR). Fail closed. */
function ipMatches(ip, entry) {
  const target = normalizeIp(ip);
  const e = entry.trim();
  if (!e) return false;
  if (!e.includes('/')) return target === normalizeIp(e);
  const [net, bitsRaw] = e.split('/');
  const bits = Number(bitsRaw);
  const a = ipv4ToInt(target);
  const b = ipv4ToInt(net);
  if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

/** Scope check: '*' = everything, 'domain' = whole domain, 'domain/resource' = one. */
export function hasScope(granted, domain, resource) {
  if (!Array.isArray(granted)) return false;
  if (granted.includes('*')) return true;
  if (granted.includes(domain)) return true;
  return granted.includes(`${domain}/${resource}`);
}

// ---- request logging (append-only) ------------------------------------------
function attachAccessLog(req, res, keyId, consumerId) {
  res.on('finish', () => {
    prisma.swAccessLog.create({
      data: {
        keyId: keyId || null,
        consumerId: consumerId || null,
        method: req.method,
        path: req.originalUrl?.split('?')[0] || req.path,
        status: res.statusCode,
        ip: normalizeIp(req.ip),
      },
    }).catch(() => { /* logging is best-effort, never blocks a response */ });
  });
}

/**
 * Gateway auth middleware. Populates req.sw = { keyId, consumerId, scopes } on
 * success. Discovery routes require a valid key but no scope (enforced by the
 * route not calling requireScope).
 */
export async function authenticate(req, res, next) {
  // Log the request outcome regardless of auth result.
  let keyIdForLog = null;
  let consumerIdForLog = null;

  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : null;
  const headerKey = req.headers['x-softwarewatch-key'];
  const raw = bearer || (typeof headerKey === 'string' ? headerKey.trim() : null);

  const deny = () => {
    attachAccessLog(req, res, keyIdForLog, consumerIdForLog);
    return fail(res, 'unauthorized', 'A valid API key is required.');
  };

  if (!raw) return deny();

  let key;
  try {
    key = await prisma.swKey.findUnique({ where: { keyHash: sha256(raw) } });
  } catch {
    return deny();
  }
  // Fail closed on every disqualifier — never reveal which condition failed.
  if (!key || !key.enabled || key.revokedAt) return deny();
  if (key.expiresAt && new Date(key.expiresAt) < new Date()) return deny();

  const consumer = await prisma.swConsumer.findUnique({ where: { id: key.consumerId } });
  if (!consumer || !consumer.enabled) return deny();

  keyIdForLog = key.id;
  consumerIdForLog = key.consumerId;

  // IP allow-list (empty = any).
  if (Array.isArray(key.allowedIps) && key.allowedIps.length > 0) {
    const okIp = key.allowedIps.some((e) => ipMatches(req.ip, e));
    if (!okIp) {
      attachAccessLog(req, res, keyIdForLog, consumerIdForLog);
      return fail(res, 'forbidden_ip', 'This key is not permitted from your IP address.');
    }
  }

  // Best-effort usage bookkeeping.
  prisma.swKey.update({
    where: { id: key.id },
    data: { lastUsedAt: new Date(), usageCount: { increment: 1 } },
  }).catch(() => {});

  attachAccessLog(req, res, keyIdForLog, consumerIdForLog);
  req.sw = { keyId: key.id, consumerId: key.consumerId, scopes: key.scopes || [] };
  return next();
}

/** Route guard requiring scope for (domain, resource). */
export function requireScope(domain, resource) {
  return (req, res, next) => {
    if (!req.sw) return fail(res, 'unauthorized', 'A valid API key is required.');
    if (!hasScope(req.sw.scopes, domain, resource)) {
      return fail(res, 'forbidden_scope', 'Your key does not have access to this resource.');
    }
    return next();
  };
}
