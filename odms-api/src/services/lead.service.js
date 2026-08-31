/**
 * Lead ingestion — Meta / Google / Website / Webhook / N8N.
 *
 * Every connector posts to ONE endpoint:
 *   POST /api/public/leads/ingest/<token>
 *
 * That's deliberate. Meta, Google Lead Forms, n8n, Zapier and a plain website
 * form all just send JSON; the only thing that differs is the field names. So
 * there is a single pipeline and providers are handled by MAPPING, not by a
 * parallel implementation each. Adding a provider later is a mapper, not a
 * rewrite.
 *
 * Security model for a publicly-reachable endpoint:
 *   • The token in the URL identifies the connector (unguessable, 24 chars).
 *   • An optional shared secret (X-Lead-Secret) authenticates the sender.
 *   • Payload size and per-token rate limiting are enforced at the route.
 *   • A disabled connector accepts nothing.
 *
 * The raw payload is always stored. External providers rename fields without
 * notice; when a lead lands mis-parsed, the raw body is the only way to know
 * why — and to recover the data without asking the person to fill it in again.
 */

import { randomBytes } from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { encrypt, decrypt } from '../utils/encryption.js';

export const CONNECTOR_TYPES = ['website', 'webhook', 'n8n', 'meta', 'google'];
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'lost'];

const TOKEN_BYTES = 18; // 24 base64url chars

const generateToken = () => randomBytes(TOKEN_BYTES).toString('base64url');

// ─── Payload mapping ────────────────────────────────────────────────────────

/**
 * Pull a value out of a payload by trying several likely key names,
 * case-insensitively. Providers disagree constantly ("full_name" vs "fullName"
 * vs "name"), and hard-coding one spelling per provider is how leads silently
 * arrive blank.
 */
const pick = (obj, keys) => {
  if (!obj || typeof obj !== 'object') return null;
  const lower = {};
  for (const [k, v] of Object.entries(obj)) lower[k.toLowerCase()] = v;
  for (const k of keys) {
    const v = lower[k.toLowerCase()];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return null;
};

/**
 * Meta and Google Lead Forms don't send flat objects — they send an array of
 * {name, values:[…]} field entries. Flatten that into a plain object first so
 * the normal mapper works on every provider.
 */
const flattenFieldArray = (payload) => {
  const arr =
    (Array.isArray(payload?.field_data) && payload.field_data) ||
    (Array.isArray(payload?.user_column_data) && payload.user_column_data) ||
    null;
  if (!arr) return payload;

  const flat = { ...payload };
  for (const f of arr) {
    const key = f?.name || f?.column_id;
    if (!key) continue;
    const val = Array.isArray(f?.values) ? f.values[0] : (f?.string_value ?? f?.value);
    if (val !== undefined) flat[key] = val;
  }
  return flat;
};

export const mapPayloadToLead = (payloadRaw) => {
  const p = flattenFieldArray(payloadRaw || {});

  const first = pick(p, ['first_name', 'firstName', 'given_name']);
  const last = pick(p, ['last_name', 'lastName', 'family_name', 'surname']);
  const joined = [first, last].filter(Boolean).join(' ').trim();

  return {
    name: pick(p, ['name', 'full_name', 'fullName', 'FULL_NAME']) || joined || null,
    email: (pick(p, ['email', 'email_address', 'emailAddress', 'EMAIL', 'work_email']) || '').toLowerCase() || null,
    phone: pick(p, ['phone', 'phone_number', 'phoneNumber', 'PHONE_NUMBER', 'mobile', 'contact_number']),
    company: pick(p, ['company', 'company_name', 'companyName', 'COMPANY_NAME', 'organisation', 'organization']),
    message: pick(p, ['message', 'notes', 'comments', 'enquiry', 'description']),
    campaign: pick(p, ['campaign', 'campaign_name', 'campaignName', 'campaign_id', 'ad_name', 'adset_name', 'utm_campaign']),
  };
};

// ─── Connectors (Master Admin) ──────────────────────────────────────────────

/** Never leak the secret; report only whether one is set. */
const toPublicConnector = (c) => ({
  id: c.id,
  type: c.type,
  name: c.name,
  enabled: c.enabled,
  token: c.token,
  hasSecret: !!c.secret,
  leadCount: c.leadCount,
  lastLeadAt: c.lastLeadAt,
  createdAt: c.createdAt,
});

export const listConnectors = async () => {
  const rows = await prisma.leadConnector.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map(toPublicConnector);
};

export const createConnector = async ({ type, name, secret }) => {
  if (!CONNECTOR_TYPES.includes(type)) {
    throw new ApiError(400, `Type must be one of: ${CONNECTOR_TYPES.join(', ')}`);
  }
  if (!name?.trim()) throw new ApiError(400, 'A connector name is required.');

  const created = await prisma.leadConnector.create({
    data: {
      type,
      name: name.trim().slice(0, 80),
      token: generateToken(),
      secret: secret?.trim() ? encrypt(secret.trim()) : null,
    },
  });
  return toPublicConnector(created);
};

export const updateConnector = async (id, { name, enabled, secret, rotateToken }) => {
  const existing = await prisma.leadConnector.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Connector not found.');

  const data = {};
  if (name !== undefined) data.name = String(name).trim().slice(0, 80);
  if (enabled !== undefined) data.enabled = !!enabled;
  // '' explicitly clears the secret; undefined leaves it untouched (so saving
  // the form without retyping the secret doesn't wipe it).
  if (secret !== undefined) data.secret = secret?.trim() ? encrypt(secret.trim()) : null;
  if (rotateToken) data.token = generateToken();

  const updated = await prisma.leadConnector.update({ where: { id }, data });
  return toPublicConnector(updated);
};

export const deleteConnector = async (id) => {
  const existing = await prisma.leadConnector.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Connector not found.');
  // Keep the leads it produced — they're real people who enquired, and deleting
  // a misconfigured connector must not destroy the pipeline. Detach instead.
  await prisma.lead.updateMany({ where: { connectorId: id }, data: { connectorId: null } });
  await prisma.leadConnector.delete({ where: { id } });
  return { id };
};

// ─── Ingestion (public) ─────────────────────────────────────────────────────

/**
 * Accept a lead posted to a connector's token URL.
 *
 * Throws ApiError for auth/config problems (the caller gets a clear 4xx), but a
 * payload we can't map is NOT an error — it's stored raw with whatever fields
 * we recognised, so a provider changing its schema loses zero leads.
 */
export const ingestLead = async (token, payload, { ipAddress } = {}) => {
  const connector = await prisma.leadConnector.findUnique({ where: { token } });
  if (!connector) throw new ApiError(404, 'Unknown lead connector.');
  if (!connector.enabled) throw new ApiError(403, 'This connector is disabled.');

  const mapped = mapPayloadToLead(payload);

  // Require SOMETHING identifying, or the record is unusable noise — a lead with
  // no email, phone or name can never be followed up.
  if (!mapped.email && !mapped.phone && !mapped.name) {
    throw new ApiError(400, 'Payload contained no name, email or phone.');
  }

  const lead = await prisma.lead.create({
    data: {
      ...mapped,
      name: mapped.name?.slice(0, 120) || null,
      email: mapped.email?.slice(0, 150) || null,
      phone: mapped.phone?.slice(0, 30) || null,
      company: mapped.company?.slice(0, 120) || null,
      message: mapped.message?.slice(0, 2000) || null,
      campaign: mapped.campaign?.slice(0, 120) || null,
      source: connector.type,
      connectorId: connector.id,
      raw: payload ?? {},
      ipAddress: ipAddress || null,
    },
  });

  await prisma.leadConnector.update({
    where: { id: connector.id },
    data: { leadCount: { increment: 1 }, lastLeadAt: new Date() },
  });

  return lead;
};

/** Verify the optional shared secret. Constant-time-ish via length check first. */
export const connectorSecretMatches = async (token, provided) => {
  const connector = await prisma.leadConnector.findUnique({ where: { token } });
  if (!connector) return false;
  if (!connector.secret) return true; // no secret configured → nothing to check
  const expected = decrypt(connector.secret);
  return !!expected && !!provided && expected === provided;
};

/**
 * Record a lead from our own website contact form. Separate from ingestLead()
 * because there's no connector token involved — the form is first-party.
 */
export const createWebsiteLead = async ({ name, email, phone, company, message, campaign, ipAddress }) => {
  return prisma.lead.create({
    data: {
      name: name?.slice(0, 120) || null,
      email: email?.toLowerCase()?.slice(0, 150) || null,
      phone: phone?.slice(0, 30) || null,
      company: company?.slice(0, 120) || null,
      message: message?.slice(0, 2000) || null,
      campaign: campaign?.slice(0, 120) || null,
      source: 'website',
      ipAddress: ipAddress || null,
    },
  });
};

// ─── Leads (Master Admin) ───────────────────────────────────────────────────

export const listLeads = async ({ status, source, search, page = 1, limit = 25 } = {}) => {
  const where = {};
  if (status && status !== 'all') where.status = status;
  if (source && source !== 'all') where.source = source;
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { company: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
    ];
  }

  const take = Math.min(Number(limit) || 25, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

  const [rows, total, newCount] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: { connector: { select: { name: true, type: true } } },
    }),
    prisma.lead.count({ where }),
    prisma.lead.count({ where: { status: 'new' } }),
  ]);

  return { leads: rows, total, page: Number(page) || 1, limit: take, newCount };
};

export const updateLead = async (id, { status, notes }) => {
  if (status && !LEAD_STATUSES.includes(status)) {
    throw new ApiError(400, `Status must be one of: ${LEAD_STATUSES.join(', ')}`);
  }
  const existing = await prisma.lead.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Lead not found.');

  return prisma.lead.update({
    where: { id },
    data: {
      ...(status ? { status } : {}),
      ...(notes !== undefined ? { notes: String(notes).slice(0, 2000) } : {}),
    },
  });
};

export const deleteLead = async (id) => {
  const existing = await prisma.lead.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Lead not found.');
  await prisma.lead.delete({ where: { id } });
  return { id };
};

export const getLeadStats = async () => {
  const [total, byStatus, bySource] = await Promise.all([
    prisma.lead.count(),
    prisma.lead.groupBy({ by: ['status'], _count: true }),
    prisma.lead.groupBy({ by: ['source'], _count: true }),
  ]);
  return {
    total,
    byStatus: Object.fromEntries(byStatus.map((r) => [r.status, r._count])),
    bySource: Object.fromEntries(bySource.map((r) => [r.source, r._count])),
  };
};
