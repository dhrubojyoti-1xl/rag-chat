import orgSettingsService from '../services/orgSettings.service.js';
import authService from '../services/auth.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import prisma from '../config/database.js';
import { getIO } from '../config/socket.js';

// Self-lockout guard: refuse to ENABLE the "require 2FA at login" policy unless
// the person enabling it already has an authenticator configured — otherwise
// they'd be forced into 2FA at their next login with no way to pass it.
const assertCanRequire2fa = async (userId) => {
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: { is2faEnabled: true },
  });
  if (!me?.is2faEnabled) {
    throw new ApiError(
      400,
      'Set up your authenticator under My Profile before requiring Two-Factor Authentication — otherwise you would be locked out at your next login.',
    );
  }
};

export const getSettings = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const settings = await orgSettingsService.getAllSettings(orgId);
  res.json(new ApiResponse(200, { settings }, 'Settings retrieved'));
});

export const getSetting = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { key } = req.params;
  const value = await orgSettingsService.getSetting(orgId, key);
  res.json(new ApiResponse(200, { key, value }, 'Setting retrieved'));
});

export const updateSettings = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;

  if (req.body?.authentication?.require2fa === true) {
    await assertCanRequire2fa(req.user.id);
  }

  const settings = await orgSettingsService.updateSettings(orgId, req.body);

  // If authentication settings changed (2FA toggle), force OTHER org users to
  // re-login — but keep the admin who made the change signed in.
  let tokens = null;
  if (req.body.authentication) {
    try {
      const io = getIO();
      io.to(`org:${orgId}`).emit('security-settings-changed', {
        message: 'Security settings have been updated by an administrator. Please log in again.',
        setting: 'authentication',
        // The client ignores the auto-logout when it was the one who made the
        // change, so the acting admin isn't bounced out of their own panel.
        actorUserId: req.user.id,
      });
    } catch {
      // Socket not initialized — skip
    }

    // updateSettings bumped authPolicyChangedAt, which invalidates every token
    // issued before now (incl. the actor's). Mint fresh tokens for the actor so
    // THEIR session survives — issued after the bump, they pass the iat check.
    try {
      const fullUser = await prisma.user.findUnique({
        where: { id: req.user.id },
        include: { role: true },
      });
      if (fullUser) tokens = authService.generateTokens(fullUser);
    } catch {
      // If token minting fails, the actor simply re-logs in like everyone else.
    }
  }

  res.json(new ApiResponse(200, { settings, tokens }, 'Settings updated successfully'));
});

export const updateSetting = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { key } = req.params;
  const { value } = req.body;

  if (key === 'authentication' && value?.require2fa === true) {
    await assertCanRequire2fa(req.user.id);
  }

  const setting = await orgSettingsService.updateSetting(orgId, key, value);
  res.json(new ApiResponse(200, { setting }, 'Setting updated successfully'));
});

export const generateSecureLink = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const createdBy = req.user.id;
  const { documentId, expiryHours, accessLevel, password } = req.body;

  const link = await orgSettingsService.generateSecureLink(orgId, {
    documentId,
    expiryHours,
    accessLevel,
    createdBy,
    password: password || null,
  });

  res.status(201).json(new ApiResponse(201, { link }, 'Secure link generated'));
});

export const getSecureLinks = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const links = await orgSettingsService.getSecureLinks(orgId);
  res.json(new ApiResponse(200, { links }, 'Secure links retrieved'));
});

export const revokeSecureLink = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  await orgSettingsService.revokeSecureLink(orgId, req.params.id);
  res.json(new ApiResponse(200, null, 'Secure link revoked'));
});

export const updateSecureLink = catchAsync(async (req, res) => {
  const link = await orgSettingsService.updateSecureLink(
    req.user.orgId,
    req.params.id,
    req.body
  );
  res.json(new ApiResponse(200, link, 'Link updated successfully'));
});