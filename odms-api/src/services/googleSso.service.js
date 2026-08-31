/**
 * Google SSO — platform-wide single sign-on, configured by the Super Admin.
 *
 * Storage: the config lives as `platform_*` rows on the platform-admin org,
 * the same pattern utils/systemSettings.js already uses. That keeps it out of
 * the Prisma schema (no migration) and lets both the authenticated admin path
 * and the unauthenticated login page read the same source of truth.
 *
 * The client secret is encrypted at rest and is never returned to any client —
 * the admin page only ever learns whether one is set.
 */

import prisma from '../config/database.js';
import config from '../config/index.js';
import ApiError from '../utils/ApiError.js';
import { encrypt, decrypt } from '../utils/encryption.js';

const PLATFORM_SLUG = 'platform-admin';
const KEY_ENABLED = 'platform_googleSsoEnabled';
const KEY_CLIENT_ID = 'platform_googleClientId';
const KEY_SECRET = 'platform_googleClientSecret';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

// ─── Storage helpers ────────────────────────────────────────────────────────

const getPlatformOrgId = async () => {
  const org = await prisma.organization.findFirst({
    where: { slug: PLATFORM_SLUG },
    select: { id: true },
  });
  if (!org) throw new ApiError(500, 'Platform organisation not found.');
  return org.id;
};

/** Raw config including the ENCRYPTED secret. Never hand this to a client. */
const readRaw = async () => {
  const orgId = await getPlatformOrgId();
  const rows = await prisma.orgSetting.findMany({
    where: { orgId, key: { in: [KEY_ENABLED, KEY_CLIENT_ID, KEY_SECRET] } },
  });
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    enabled: map[KEY_ENABLED] === true || map[KEY_ENABLED] === 'true',
    clientId: typeof map[KEY_CLIENT_ID] === 'string' ? map[KEY_CLIENT_ID] : '',
    secretEnc: typeof map[KEY_SECRET] === 'string' ? map[KEY_SECRET] : '',
  };
};

/**
 * The redirect URI Google must be told about. Derived rather than typed so it
 * can't drift from what the server actually serves. API_BASE_URL wins; behind a
 * proxy the request's own host is only a dev fallback.
 */
export const buildRedirectUri = (req) => {
  const base =
    config.apiBaseUrl ||
    (req ? `${req.protocol}://${req.get('host')}` : '') ||
    `http://localhost:${config.port}`;
  return `${base.replace(/\/$/, '')}/api/auth/google/callback`;
};

/** Usable = switched on AND actually configured. */
const isUsable = (raw) => raw.enabled && !!raw.clientId && !!raw.secretEnc;

// ─── Super Admin: read / write config ───────────────────────────────────────

export const getSettings = async (req) => {
  const raw = await readRaw();
  return {
    enabled: raw.enabled,
    clientId: raw.clientId,
    // Presence only — the secret itself never leaves the server.
    hasSecret: !!raw.secretEnc,
    redirectUri: buildRedirectUri(req),
    configured: isUsable(raw),
  };
};

/**
 * Save config. `clientSecret` is optional: omitting it (or sending the masked
 * placeholder the UI shows) keeps the stored secret, mirroring how SMTP
 * settings behave — so an admin can toggle SSO without retyping the secret.
 *
 * Returns a summary of what changed, for the audit log.
 */
export const updateSettings = async ({ enabled, clientId, clientSecret }) => {
  const orgId = await getPlatformOrgId();
  const before = await readRaw();

  const nextEnabled = enabled === undefined ? before.enabled : !!enabled;
  const nextClientId = clientId === undefined ? before.clientId : String(clientId).trim();
  const secretProvided = typeof clientSecret === 'string' && clientSecret.trim() !== '';

  // Refuse to advertise a broken button on every org's login page.
  if (nextEnabled) {
    if (!nextClientId) {
      throw new ApiError(400, 'A Google Client ID is required before enabling Google Sign-In.');
    }
    if (!secretProvided && !before.secretEnc) {
      throw new ApiError(400, 'A Google Client Secret is required before enabling Google Sign-In.');
    }
  }

  const ops = [
    prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key: KEY_ENABLED } },
      create: { orgId, key: KEY_ENABLED, value: nextEnabled },
      update: { value: nextEnabled },
    }),
    prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key: KEY_CLIENT_ID } },
      create: { orgId, key: KEY_CLIENT_ID, value: nextClientId },
      update: { value: nextClientId },
    }),
  ];
  if (secretProvided) {
    ops.push(
      prisma.orgSetting.upsert({
        where: { orgId_key: { orgId, key: KEY_SECRET } },
        create: { orgId, key: KEY_SECRET, value: encrypt(clientSecret.trim()) },
        update: { value: encrypt(clientSecret.trim()) },
      }),
    );
  }
  await Promise.all(ops);

  return {
    enabledChanged: before.enabled !== nextEnabled,
    clientIdChanged: before.clientId !== nextClientId,
    secretRotated: secretProvided,
    enabled: nextEnabled,
  };
};

/** Unauthenticated: does the login page show the Google button? */
export const getPublicStatus = async () => {
  try {
    return { enabled: isUsable(await readRaw()) };
  } catch {
    // Never break the login page over an SSO config read.
    return { enabled: false };
  }
};

// ─── OAuth flow ─────────────────────────────────────────────────────────────

export const buildAuthUrl = async (req, state) => {
  const raw = await readRaw();
  if (!isUsable(raw)) throw new ApiError(400, 'Google Sign-In is not enabled.');
  const params = new URLSearchParams({
    client_id: raw.clientId,
    redirect_uri: buildRedirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    // Always let the user pick — otherwise Google silently reuses whichever
    // account the browser is already signed into.
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
};

/**
 * Trade the one-time code for the user's VERIFIED Google email. All of this is
 * server-to-server, so the client secret never reaches the browser.
 */
export const exchangeCodeForProfile = async (req, code) => {
  const raw = await readRaw();
  if (!isUsable(raw)) throw new ApiError(400, 'Google Sign-In is not enabled.');

  const secret = decrypt(raw.secretEnc);
  if (!secret) {
    // Usually means ENCRYPTION_KEY changed since the secret was saved.
    throw new ApiError(500, 'Stored Google client secret could not be read. Please re-enter it.');
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: raw.clientId,
      client_secret: secret,
      redirect_uri: buildRedirectUri(req),
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) {
    throw new ApiError(401, 'Google sign-in failed. Please try again.');
  }
  const token = await tokenRes.json();

  const infoRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!infoRes.ok) {
    throw new ApiError(401, 'Could not read your Google profile. Please try again.');
  }
  const profile = await infoRes.json();

  // An unverified address proves nothing about who is signing in.
  if (!profile.email || profile.email_verified === false) {
    throw new ApiError(401, 'Your Google email address is not verified.');
  }
  return { email: String(profile.email).trim() };
};

/**
 * Map a Google identity onto a Dizola account.
 *
 * Deliberately does NOT create accounts: Google proves who someone is, not that
 * they belong here. Auto-provisioning would let anyone with a Google address in,
 * with no way to know which organisation to place them in. Users stay
 * admin-invited.
 */
export const resolveUserByEmail = async (email) => {
  // Exact match on the lowercased address — emails are normalised on write.
  // NOT `mode: 'insensitive'`: on MongoDB Prisma compiles that to an unescaped
  // regex, so a plus-addressed Google account ("name+tag@gmail.com") would
  // never resolve and the user would be told they have no Dizola account.
  const user = await prisma.user.findFirst({
    where: { email: String(email).trim().toLowerCase() },
    include: { role: true, organization: true },
  });
  if (!user) {
    throw new ApiError(403, 'No Dizola account matches this Google address. Ask your administrator for an invite.');
  }
  if (user.status !== 'active') {
    throw new ApiError(403, 'Your account is deactivated. Please contact your administrator.');
  }
  if (user.organization && !user.organization.isActive) {
    throw new ApiError(403, 'Your organisation is deactivated. Please contact support.');
  }
  return user;
};
