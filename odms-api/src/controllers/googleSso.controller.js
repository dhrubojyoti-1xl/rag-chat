import jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';
import prisma from '../config/database.js';
import config from '../config/index.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import auditService from '../services/audit.service.js';
import authService from '../services/auth.service.js';
import * as googleSso from '../services/googleSso.service.js';

// ─── Super Admin: configuration ─────────────────────────────────────────────

export const getSettings = catchAsync(async (req, res) => {
  const settings = await googleSso.getSettings(req);
  res.json(new ApiResponse(200, settings, 'Google SSO settings retrieved'));
});

export const updateSettings = catchAsync(async (req, res) => {
  const { enabled, clientId, clientSecret } = req.body;
  const result = await googleSso.updateSettings({ enabled, clientId, clientSecret });

  // Audit every change. Note what changed, never the secret itself — a log that
  // records the credential defeats the point of encrypting it.
  const changes = [];
  if (result.enabledChanged) changes.push(result.enabled ? 'enabled' : 'disabled');
  if (result.clientIdChanged) changes.push('client ID updated');
  if (result.secretRotated) changes.push('client secret rotated');

  if (changes.length) {
    auditService
      .createAuditLog({
        orgId: req.user.orgId,
        userId: req.user.id,
        action: result.enabledChanged
          ? `google_sso.${result.enabled ? 'enabled' : 'disabled'}`
          : 'google_sso.credentials_updated',
        entityType: 'GoogleSso',
        entityId: 'platform',
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        details: { changes },
      })
      .catch(() => {
        // A logging failure must not fail the save the admin just made.
      });
  }

  const settings = await googleSso.getSettings(req);
  res.json(new ApiResponse(200, settings, 'Google SSO settings updated successfully'));
});

// ─── OAuth flow ─────────────────────────────────────────────────────────────

const ssoErrorRedirect = (res, message) =>
  res.redirect(`${config.frontendUrl}/login?sso_error=${encodeURIComponent(message)}`);

/**
 * Kick off sign-in. The `state` is a short-lived signed token rather than a
 * random string in a session: it proves the callback we later receive was
 * started by us (CSRF), without needing server-side session storage.
 */
export const startAuth = catchAsync(async (req, res) => {
  const state = jwt.sign(
    { nonce: randomBytes(16).toString('hex'), act: 'google_state' },
    config.jwt.secret,
    { expiresIn: '10m' },
  );
  const url = await googleSso.buildAuthUrl(req, state);
  res.redirect(url);
});

/**
 * Google redirects the BROWSER here, so failures must land on a page rather
 * than return JSON, and success must not put real tokens in a URL. We hand back
 * a 60-second single-purpose handoff token in the fragment (fragments aren't
 * sent to servers or leaked in Referer); the SPA trades it for real tokens via
 * /auth/google/exchange.
 */
export const callback = catchAsync(async (req, res) => {
  const { code, state, error } = req.query;

  if (error) return ssoErrorRedirect(res, 'Google sign-in was cancelled.');
  if (!code || !state) return ssoErrorRedirect(res, 'Google sign-in failed. Please try again.');

  try {
    const decoded = jwt.verify(state, config.jwt.secret, { algorithms: ['HS256'] });
    if (decoded.act !== 'google_state') throw new Error('bad state');
  } catch {
    return ssoErrorRedirect(res, 'This sign-in link has expired. Please try again.');
  }

  let user;
  try {
    const { email } = await googleSso.exchangeCodeForProfile(req, code);
    user = await googleSso.resolveUserByEmail(email);
  } catch (err) {
    return ssoErrorRedirect(res, err instanceof ApiError ? err.message : 'Google sign-in failed.');
  }

  const handoff = jwt.sign(
    { userId: user.id, act: 'google_handoff' },
    config.jwt.secret,
    { expiresIn: '60s' },
  );
  res.redirect(`${config.frontendUrl}/auth/google/callback#t=${handoff}`);
});

/**
 * Trade the handoff token for a real session.
 *
 * Returns exactly what POST /auth/login returns — including the 2FA branches —
 * so the client reuses one code path and Google SSO can't become a way around
 * an organisation's 2FA policy.
 */
export const exchange = catchAsync(async (req, res) => {
  const { token } = req.body;
  if (!token) throw new ApiError(400, 'Missing sign-in token.');

  let decoded;
  try {
    decoded = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
  } catch {
    throw new ApiError(401, 'This sign-in has expired. Please try again.');
  }
  if (decoded.act !== 'google_handoff') throw new ApiError(401, 'Invalid sign-in token.');

  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
    include: { role: true, organization: true },
  });
  if (!user) throw new ApiError(404, 'User not found');
  if (user.status !== 'active') throw new ApiError(403, 'Account is deactivated');

  // Mirror auth.service.login(): does this user's org mandate 2FA?
  let is2faRequired = false;
  if (user.organization) {
    const authSetting = await prisma.orgSetting.findUnique({
      where: { orgId_key: { orgId: user.organization.id, key: 'authentication' } },
    });
    if (authSetting && authSetting.value && typeof authSetting.value === 'object') {
      is2faRequired = authSetting.value.require2fa !== false;
    }
  }

  if (is2faRequired) {
    if (user.is2faEnabled && user.twofaSecret) {
      const tempToken = jwt.sign(
        { userId: user.id, orgId: user.orgId, step: '2fa_pending' },
        config.jwt.secret,
        { expiresIn: '5m' },
      );
      return res.json(new ApiResponse(200, { requires2FA: true, tempToken }, '2FA required'));
    }
    const tempToken = jwt.sign(
      { userId: user.id, orgId: user.orgId, step: '2fa_setup' },
      config.jwt.secret,
      { expiresIn: '10m' },
    );
    return res.json(new ApiResponse(200, { requires2FASetup: true, tempToken }, '2FA setup required'));
  }

  await prisma.user.update({ where: { id: user.id }, data: { lastLogin: new Date() } });

  const tokens = authService.generateTokens(user);
  res.json(
    new ApiResponse(200, { ...tokens, user: authService.sanitizeUser(user) }, 'Login successful'),
  );
});
