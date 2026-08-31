import authService from '../services/auth.service.js';
import planService, { ALL_CAPABILITIES } from '../services/plan.service.js';
import { listMemberships } from '../utils/activeOrg.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

// Attach the gated capabilities granted by the user's org plan to a login/auth
// result (no-op for 2FA-pending responses that carry no user yet).
const attachCapabilities = async (result) => {
  if (!result?.user) return result;
  result.user.planCapabilities = result.user.role?.name === 'super_admin'
    ? ALL_CAPABILITIES
    : await planService.getCapabilities(result.user.organization?.subscriptionPlan);
  return result;
};

export const login = catchAsync(async (req, res) => {
  const result = await attachCapabilities(await authService.login(req.body));
  res.json(new ApiResponse(200, result, 'Login step completed'));
});

export const verify2FA = catchAsync(async (req, res) => {
  const result = await attachCapabilities(await authService.verify2FA(req.body));
  res.json(new ApiResponse(200, result, 'Login successful'));
});

export const setup2FA = catchAsync(async (req, res) => {
  const { tempToken } = req.body;
  const result = await authService.setup2FA({ tempToken });
  res.json(new ApiResponse(200, result, '2FA setup initiated'));
});

export const confirm2FASetup = catchAsync(async (req, res) => {
  const result = await attachCapabilities(await authService.confirm2FASetup(req.body));
  res.json(new ApiResponse(200, result, '2FA setup complete. Login successful.'));
});

export const refreshToken = catchAsync(async (req, res) => {
  const result = await attachCapabilities(await authService.refreshToken(req.body.refreshToken));
  res.json(new ApiResponse(200, result, 'Token refreshed'));
});

// Switch the logged-in user into another company they belong to. Re-issues
// tokens scoped to that org; the frontend swaps its tokens + user and reloads.
export const switchOrg = catchAsync(async (req, res) => {
  const result = await attachCapabilities(
    await authService.switchOrg({ userId: req.user.id, targetOrgId: req.body.orgId }),
  );
  res.json(new ApiResponse(200, result, 'Switched company successfully.'));
});

export const getMe = catchAsync(async (req, res) => {
  const { password, twofaSecret, twofaPendingSecret, ...user } = req.user;
  // Attach the gated capabilities granted by the org's plan (super admins get all).
  user.planCapabilities = user.role?.name === 'super_admin'
    ? ALL_CAPABILITIES
    : await planService.getCapabilities(user.organization?.subscriptionPlan);
  // Company list + which org is active, so a page reload keeps the switcher populated.
  const memberships = await listMemberships(user.id);
  res.json(new ApiResponse(200, { user, activeOrgId: user.orgId, memberships }, 'User profile retrieved'));
});

export const updateProfile = catchAsync(async (req, res) => {
  const result = await authService.updateProfile(req.user.id, req.body);
  res.json(new ApiResponse(200, result, 'Profile updated successfully'));
});

export const forgotPassword = catchAsync(async (req, res) => {
  const result = await authService.forgotPassword(req.body.email);
  res.json(new ApiResponse(200, result, result.message));
});

export const resetPassword = catchAsync(async (req, res) => {
  const result = await authService.resetPassword(req.body);
  res.json(new ApiResponse(200, result, result.message));
});

export const changePassword = catchAsync(async (req, res) => {
  const result = await authService.changePassword(req.user.id, req.body);
  res.json(new ApiResponse(200, result, 'Password changed successfully'));
});

export const verifyCurrentPassword = catchAsync(async (req, res) => {
  const result = await authService.verifyCurrentPassword(req.user.id, req.body.currentPassword);
  res.json(new ApiResponse(200, result, 'Current password verified'));
});

export const logout = catchAsync(async (req, res) => {
  // In a production app, you'd blacklist the token here
  res.json(new ApiResponse(200, null, 'Logged out successfully'));
});
