import roleService from '../services/role.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createRole = catchAsync(async (req, res) => {
  const role = await roleService.createRole({ orgId: req.user.orgId, name: req.body.name, permissions: req.body.permissions });
  res.status(201).json(new ApiResponse(201, { role }, 'Role created successfully'));
});

export const getAllRoles = catchAsync(async (req, res) => {
  const roles = await roleService.getAllRoles(req.user.orgId);
  res.json(new ApiResponse(200, { roles }, 'Roles retrieved'));
});

export const getRoleById = catchAsync(async (req, res) => {
  const role = await roleService.getRoleById(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, { role }, 'Role details retrieved'));
});

export const updateRole = catchAsync(async (req, res) => {
  const role = await roleService.updateRole(req.params.id, req.user.orgId, req.body);
  res.json(new ApiResponse(200, { role }, 'Role updated successfully'));
});

export const deleteRole = catchAsync(async (req, res) => {
  await roleService.deleteRole(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, null, 'Role deleted successfully'));
});
