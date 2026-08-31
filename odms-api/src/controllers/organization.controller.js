import organizationService from '../services/organization.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import { getIO } from '../config/socket.js';

export const createOrganization = catchAsync(async (req, res) => {
  const result = await organizationService.createOrganization(req.body);
  res.status(201).json(new ApiResponse(201, result, 'Organisation created successfully. Credentials sent to admin email.'));
});

export const getAllOrganizations = catchAsync(async (req, res) => {
  const { page, limit, search, status } = req.query;
  const result = await organizationService.getAllOrganizations({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    status,
  });
  res.json(new ApiResponse(200, result, 'Organisations retrieved'));
});

export const getOrganizationById = catchAsync(async (req, res) => {
  const org = await organizationService.getOrganizationById(req.params.id);
  res.json(new ApiResponse(200, { organization: org }, 'Organisation details retrieved'));
});

export const updateOrganization = catchAsync(async (req, res) => {
  const org = await organizationService.updateOrganization(req.params.id, req.body);
  res.json(new ApiResponse(200, { organization: org }, 'Organisation updated successfully'));
});

export const suspendOrganization = catchAsync(async (req, res) => {
  const org = await organizationService.suspendOrganization(req.params.id);

  // Immediately force-logout every user of this org who is currently online
  // (Org Admin included). Without this they'd stay on the panel and only see
  // "Organization is deactivated" errors instead of being signed out. Mirrors
  // the existing `security-settings-changed` force-logout pattern. Best-effort.
  try {
    getIO().to(`org:${req.params.id}`).emit('org-suspended', {
      message: 'This organisation has been suspended by the administrator. You have been logged out.',
    });
  } catch {
    // Socket not initialised — skip real-time logout (API still blocks them).
  }

  res.json(new ApiResponse(200, { organization: org }, 'Organisation suspended successfully'));
});

export const activateOrganization = catchAsync(async (req, res) => {
  const org = await organizationService.activateOrganization(req.params.id);
  res.json(new ApiResponse(200, { organization: org }, 'Organisation activated successfully'));
});

export const deleteOrganization = catchAsync(async (req, res) => {
  const result = await organizationService.deleteOrganization(req.params.id);
  res.json(new ApiResponse(200, result, `Organisation "${result.name}" permanently deleted`));
});

export const resetOrgAdminPassword = catchAsync(async (req, res) => {
  const result = await organizationService.resetOrgAdminPassword(req.params.id);
  res.json(new ApiResponse(200, result, result.message));
});
