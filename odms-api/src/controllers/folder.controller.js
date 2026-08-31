import folderService from '../services/folder.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createFolder = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const createdBy = req.user.id;
  const { name, parentId, departmentId } = req.body;

  const folder = await folderService.createFolder({
    orgId,
    name,
    parentId,
    departmentId,
    createdBy,
  });

  res.status(201).json(new ApiResponse(201, { folder }, 'Folder created successfully'));
});

export const getAllFolders = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const { parentId } = req.query;

  const folders = await folderService.getAllFolders(orgId, parentId, {
    userId: req.user.id,
    departmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });

  res.json(new ApiResponse(200, { folders }, 'Folders retrieved'));
});

// ─── Secure Folders (Phase 1) ─────────────────────────────────────────────────

export const getFolderAccess = catchAsync(async (req, res) => {
  const data = await folderService.getFolderAccess(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, data, 'Folder access retrieved'));
});

export const setFolderAccess = catchAsync(async (req, res) => {
  const data = await folderService.setFolderAccess(req.params.id, req.user.orgId, req.body, {
    userId: req.user.id,
    roleName: req.user.role?.name,
    permissions: req.user.role?.permissions || [],
  });
  res.json(new ApiResponse(200, data, 'Folder access updated'));
});

export const getFolderById = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const folder = await folderService.getFolderById(req.params.id, orgId, {
    userId: req.user.id,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });

  res.json(new ApiResponse(200, { folder }, 'Folder details retrieved'));
});

export const updateFolder = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  const folder = await folderService.updateFolder(req.params.id, orgId, req.body, {
    userId: req.user.id,
    roleName: req.user.role?.name,
    permissions: req.user.role?.permissions || [],
  });

  res.json(new ApiResponse(200, { folder }, 'Folder updated successfully'));
});

export const deleteFolder = catchAsync(async (req, res) => {
  const orgId = req.user.orgId;
  await folderService.deleteFolder(req.params.id, orgId, {
    userId: req.user.id,
    roleName: req.user.role?.name,
    permissions: req.user.role?.permissions || [],
  });

  res.json(new ApiResponse(200, null, 'Folder deleted successfully'));
});
