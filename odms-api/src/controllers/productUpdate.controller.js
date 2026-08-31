import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import auditService from '../services/audit.service.js';
import * as service from '../services/productUpdate.service.js';

// ─── Master Admin ───────────────────────────────────────────────────────────

export const listForAdmin = catchAsync(async (req, res) => {
  const { search, category, status, page, limit } = req.query;
  const data = await service.listForAdmin({ search, category, status, page, limit });
  res.json(new ApiResponse(200, { ...data, categories: service.CATEGORIES }, 'Updates retrieved'));
});

export const createUpdate = catchAsync(async (req, res) => {
  const created = await service.createUpdate(req.body, req.user.id);
  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: created.isPublished ? 'product_update.published' : 'product_update.created',
      entityType: 'ProductUpdate',
      entityId: created.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { title: created.title, version: created.version },
    })
    .catch(() => {});
  res.status(201).json(new ApiResponse(201, created, 'Update created successfully.'));
});

export const updateUpdate = catchAsync(async (req, res) => {
  const updated = await service.updateUpdate(req.params.id, req.body);
  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: 'product_update.updated',
      entityType: 'ProductUpdate',
      entityId: updated.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { title: updated.title, isPublished: updated.isPublished },
    })
    .catch(() => {});
  res.json(new ApiResponse(200, updated, 'Update saved successfully.'));
});

export const deleteUpdate = catchAsync(async (req, res) => {
  const result = await service.deleteUpdate(req.params.id);
  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: 'product_update.deleted',
      entityType: 'ProductUpdate',
      entityId: req.params.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { title: result.title },
    })
    .catch(() => {});
  res.json(new ApiResponse(200, result, 'Update deleted successfully.'));
});

// ─── Everyone ───────────────────────────────────────────────────────────────

export const listForUser = catchAsync(async (req, res) => {
  const data = await service.listForUser(req.user.id, req.query);
  res.json(new ApiResponse(200, data, 'Updates retrieved'));
});

export const getUnseenCount = catchAsync(async (req, res) => {
  const count = await service.getUnseenCount(req.user.id);
  res.json(new ApiResponse(200, { count }, 'Unseen update count retrieved'));
});

export const markSeen = catchAsync(async (req, res) => {
  res.json(new ApiResponse(200, await service.markSeen(req.user.id), 'Marked as seen'));
});
