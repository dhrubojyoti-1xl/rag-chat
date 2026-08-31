import userService from '../services/user.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createUser = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const result = await userService.createUser({ orgId, ...req.body });
  res.status(201).json(new ApiResponse(201, { user: result }, 'User created successfully. Credentials sent to email.'));
});

// Bulk import — validate parsed rows (dry-run), no creation.
export const bulkPreviewUsers = catchAsync(async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const data = await userService.bulkPreviewUsers(req.user.orgId, rows);
  res.json(new ApiResponse(200, data, 'Bulk user preview'));
});

// Bulk import — create the (already-previewed) rows; failures are reported per row.
export const bulkCreateUsers = catchAsync(async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const data = await userService.bulkCreateUsers(req.user.orgId, req.user.id, rows);
  res.status(201).json(new ApiResponse(201, data, 'Bulk users processed'));
});

// Lightweight org directory for populating access-restriction pickers. Available
// to ANY authenticated user (no users:read) so an employee can restrict their own
// document/folder and share it with specific colleagues. Returns only names +
// roles (no phone/status/etc.), scoped to the caller's active org.
export const getOrgDirectory = catchAsync(async (req, res) => {
  const data = await userService.getOrgDirectory(req.user.orgId);
  res.json(new ApiResponse(200, data, 'Directory retrieved'));
});

export const getAllUsers = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { page, limit, search, status, roleName, departmentId } = req.query;
  const result = await userService.getAllUsers({
    orgId,
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    status,
    roleName,
    departmentId,
  });
  res.json(new ApiResponse(200, result, 'Users retrieved'));
});

export const getUserById = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const user = await userService.getUserById(req.params.id, orgId);
  res.json(new ApiResponse(200, { user }, 'User details retrieved'));
});

export const updateUser = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const user = await userService.updateUser(req.params.id, orgId, req.body, {
    actorUserId: req.user.id,
  });
  res.json(new ApiResponse(200, { user }, 'User updated successfully'));
});

export const deleteUser = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  await userService.deleteUser(req.params.id, orgId);
  res.json(new ApiResponse(200, null, 'User deactivated successfully'));
});

// Bulk activate / deactivate. Body: { ids: [...], status: 'active'|'inactive' }.
export const bulkSetUserStatus = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { ids, status } = req.body || {};
  const result = await userService.bulkSetStatus(ids, orgId, status, { actorUserId: req.user.id });
  const s = result.succeeded.length;
  const f = result.failed.length;
  const verb = status === 'active' ? 'activated' : 'deactivated';
  let message = `${s} user${s === 1 ? '' : 's'} ${verb}.`;
  if (f) message += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, message));
});

// Bulk hard-delete. Body: { ids: [...] }. Skips the actor + the org_admin.
export const bulkDeleteUsers = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const result = await userService.bulkDeleteUsers(req.body?.ids, orgId, { actorUserId: req.user.id });
  const s = result.succeeded.length;
  const f = result.failed.length;
  let message = `${s} user${s === 1 ? '' : 's'} deleted.`;
  if (f) message += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, message));
});

export const resendCredentials = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const result = await userService.resendCredentials(req.params.id, orgId);
  res.json(new ApiResponse(200, result, 'Credentials resent successfully'));
});

// Enable/disable 2FA for a specific user (Org Admin). Body: { enabled: boolean }
export const setUserTwoFactor = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const enabled = req.body?.enabled === true || req.body?.enabled === 'true';
  const user = await userService.setUserTwoFactor(req.params.id, orgId, enabled);
  res.json(new ApiResponse(
    200,
    { user },
    enabled
      ? 'Two-factor authentication is now required for this user on their next login.'
      : 'Two-factor authentication has been disabled for this user.',
  ));
});
