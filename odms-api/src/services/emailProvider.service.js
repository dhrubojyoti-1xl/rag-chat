/**
 * Email providers — an ordered list of ways to get mail out.
 *
 * Why this exists: the app previously had exactly one SMTP config. When that
 * provider had a bad night, outbound mail stopped and nobody found out until a
 * customer said they never received their invoice. Providers are now tried in
 * `priority` order and the sender falls through to the next on failure.
 *
 * Why every type is still SMTP: Brevo, Postmark, SES and SendGrid all expose an
 * SMTP endpoint, so one transport already reaches all of them. `type` selects a
 * host/port preset and labels the logs — it is NOT a separate code path. That
 * keeps this change small and reversible. Native API drivers (which would add
 * bounce/complaint webhooks) can slot in behind the same interface later.
 *
 * Fallback order: enabled providers by priority → legacy SmtpConfig → .env.
 * Nothing is migrated and there is no window where mail stops.
 */

import nodemailer from 'nodemailer';
import prisma from '../config/database.js';
import config from '../config/index.js';
import ApiError from '../utils/ApiError.js';
import { encrypt, decrypt } from '../utils/encryption.js';

/**
 * Sensible defaults per provider so an admin only needs credentials.
 * `userHint`/`passHint` say WHAT to paste — the commonest support question,
 * because every provider names these differently.
 */
export const PROVIDER_PRESETS = {
  smtp: {
    label: 'Custom SMTP', host: '', port: 587, secure: false,
    userHint: 'SMTP username', passHint: 'SMTP password',
  },
  brevo: {
    label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, secure: false,
    userHint: 'Your Brevo SMTP login (e.g. 1a2b3c@smtp-brevo.com)',
    passHint: 'Brevo SMTP key (not your account password)',
  },
  postmark: {
    label: 'Postmark', host: 'smtp.postmarkapp.com', port: 587, secure: false,
    userHint: 'Your Postmark Server API token',
    passHint: 'The same Server API token (Postmark uses it for both)',
  },
  ses: {
    label: 'Amazon SES', host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, secure: false,
    userHint: 'SES SMTP username (NOT your AWS access key id)',
    passHint: 'SES SMTP password (generated in the SES console)',
  },
  sendgrid: {
    label: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, secure: false,
    userHint: 'The literal string: apikey',
    passHint: 'Your SendGrid API key',
  },
};

export const PROVIDER_TYPES = Object.keys(PROVIDER_PRESETS);

// Never return the password; report only whether one is stored.
const toPublic = (p) => ({
  id: p.id,
  type: p.type,
  name: p.name,
  enabled: p.enabled,
  priority: p.priority,
  host: p.host,
  port: p.port,
  secure: p.secure,
  username: p.username,
  hasPassword: !!p.password,
  fromEmail: p.fromEmail,
  fromName: p.fromName,
  lastUsedAt: p.lastUsedAt,
  lastError: p.lastError,
  lastErrorAt: p.lastErrorAt,
  lastVerifiedAt: p.lastVerifiedAt,
  sentCount: p.sentCount,
  failCount: p.failCount,
});

// ─── CRUD ───────────────────────────────────────────────────────────────────

export const listProviders = async () => {
  const rows = await prisma.emailProvider.findMany({
    orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toPublic);
};

export const createProvider = async (data) => {
  const { type = 'smtp', name, host, port, secure, username, password, fromEmail, fromName, priority, enabled } = data;
  if (!PROVIDER_TYPES.includes(type)) {
    throw new ApiError(400, `Type must be one of: ${PROVIDER_TYPES.join(', ')}`);
  }
  if (!name?.trim()) throw new ApiError(400, 'A provider name is required.');

  const preset = PROVIDER_PRESETS[type];
  const finalHost = (host || preset.host || '').trim();
  if (!finalHost) throw new ApiError(400, 'An SMTP host is required.');

  const created = await prisma.emailProvider.create({
    data: {
      type,
      name: name.trim().slice(0, 80),
      host: finalHost,
      port: Number(port) || preset.port,
      secure: secure === undefined ? preset.secure : !!secure,
      username: username?.trim() || null,
      password: password?.trim() ? encrypt(password.trim()) : null,
      fromEmail: fromEmail?.trim() || null,
      fromName: fromName?.trim() || null,
      priority: Number.isFinite(Number(priority)) ? Number(priority) : 100,
      enabled: enabled === undefined ? true : !!enabled,
    },
  });
  return toPublic(created);
};

export const updateProvider = async (id, data) => {
  const existing = await prisma.emailProvider.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Email provider not found.');

  const patch = {};
  for (const k of ['name', 'host', 'username', 'fromEmail', 'fromName']) {
    if (data[k] !== undefined) patch[k] = data[k]?.trim() || null;
  }
  if (data.port !== undefined) patch.port = Number(data.port) || 587;
  if (data.secure !== undefined) patch.secure = !!data.secure;
  if (data.enabled !== undefined) patch.enabled = !!data.enabled;
  if (data.priority !== undefined) patch.priority = Number(data.priority) || 100;
  // undefined = leave the stored password alone (so saving the form without
  // retyping it doesn't wipe it); '' = explicitly clear it.
  if (data.password !== undefined) {
    patch.password = data.password?.trim() ? encrypt(data.password.trim()) : null;
  }
  if (patch.name === null) throw new ApiError(400, 'A provider name is required.');

  const updated = await prisma.emailProvider.update({ where: { id }, data: patch });
  return toPublic(updated);
};

export const deleteProvider = async (id) => {
  const existing = await prisma.emailProvider.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Email provider not found.');
  await prisma.emailProvider.delete({ where: { id } });
  return { id };
};

// ─── Transport ──────────────────────────────────────────────────────────────

const buildTransport = (p) =>
  nodemailer.createTransport({
    host: p.host,
    port: p.port,
    secure: !!p.secure,
    auth: p.username ? { user: p.username, pass: decrypt(p.password) || '' } : undefined,
    // Bound the wait: without these, a black-holed provider stalls the request
    // for minutes and failover never gets its turn.
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

/** Verify a provider's credentials without sending mail. */
export const verifyProvider = async (id) => {
  const p = await prisma.emailProvider.findUnique({ where: { id } });
  if (!p) throw new ApiError(404, 'Email provider not found.');
  try {
    await buildTransport(p).verify();
    await prisma.emailProvider.update({
      where: { id },
      data: { lastVerifiedAt: new Date(), lastError: null, lastErrorAt: null },
    });
    return { ok: true, message: 'Connection successful.' };
  } catch (err) {
    const msg = err?.message?.slice(0, 400) || 'Verification failed';
    await prisma.emailProvider.update({
      where: { id },
      data: { lastError: msg, lastErrorAt: new Date() },
    });
    return { ok: false, message: msg };
  }
};

/**
 * The send chain, highest priority first. Returns the providers to attempt.
 * Empty means "no providers configured" — the caller then uses the legacy
 * SmtpConfig/.env path, so this feature is purely additive.
 */
export const getSendChain = async () => {
  const rows = await prisma.emailProvider.findMany({
    where: { enabled: true },
    orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.filter((p) => !!p.host);
};

/**
 * Try each provider in order until one accepts the message.
 *
 * Returns { info, provider } on success, or null when there are no providers
 * configured (caller falls back to the legacy path). Throws only when providers
 * exist and ALL of them failed — the caller logs that as a real failure.
 */
export const sendWithFailover = async (mail) => {
  const chain = await getSendChain();
  if (chain.length === 0) return null;

  const errors = [];
  for (const p of chain) {
    try {
      const fromEmail = p.fromEmail || config.email.fromEmail || p.username;
      const fromName = p.fromName || config.email.fromName || 'Dizola';
      if (!fromEmail) throw new Error('No from-address configured for this provider');

      const info = await buildTransport(p).sendMail({
        ...mail,
        from: `"${fromName}" <${fromEmail}>`,
        // An explicit envelope guarantees a valid SMTP MAIL FROM — a blank one
        // makes providers like Brevo reject with a 501.
        envelope: { from: fromEmail, to: mail.to },
      });

      prisma.emailProvider
        .update({
          where: { id: p.id },
          data: { lastUsedAt: new Date(), sentCount: { increment: 1 }, lastError: null },
        })
        .catch(() => {});

      return { info, provider: p, from: `"${fromName}" <${fromEmail}>` };
    } catch (err) {
      const msg = err?.message?.slice(0, 400) || 'Send failed';
      errors.push(`${p.name}: ${msg}`);
      prisma.emailProvider
        .update({
          where: { id: p.id },
          data: { lastError: msg, lastErrorAt: new Date(), failCount: { increment: 1 } },
        })
        .catch(() => {});
      console.warn(`[email] provider "${p.name}" failed, trying next: ${msg}`);
      // continue → next provider in the chain
    }
  }

  throw new Error(`All ${chain.length} email provider(s) failed — ${errors.join(' | ')}`);
};
