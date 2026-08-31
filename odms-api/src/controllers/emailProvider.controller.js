import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import auditService from '../services/audit.service.js';
import * as providerService from '../services/emailProvider.service.js';

const audit = (req, action, entityId, details) =>
  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action,
      entityType: 'EmailProvider',
      entityId,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details,
    })
    .catch(() => {
      // Never fail the admin's save because the audit write failed.
    });

export const listProviders = catchAsync(async (req, res) => {
  const providers = await providerService.listProviders();
  res.json(
    new ApiResponse(
      200,
      { providers, types: providerService.PROVIDER_TYPES, presets: providerService.PROVIDER_PRESETS },
      'Email providers retrieved',
    ),
  );
});

export const createProvider = catchAsync(async (req, res) => {
  const created = await providerService.createProvider(req.body);
  audit(req, 'email_provider.created', created.id, { type: created.type, name: created.name });
  res.status(201).json(new ApiResponse(201, created, 'Email provider added'));
});

export const updateProvider = catchAsync(async (req, res) => {
  const updated = await providerService.updateProvider(req.params.id, req.body);
  audit(req, 'email_provider.updated', updated.id, { enabled: updated.enabled, priority: updated.priority });
  res.json(new ApiResponse(200, updated, 'Email provider updated'));
});

export const deleteProvider = catchAsync(async (req, res) => {
  const result = await providerService.deleteProvider(req.params.id);
  audit(req, 'email_provider.deleted', req.params.id);
  res.json(new ApiResponse(200, result, 'Email provider deleted'));
});

/** Check credentials without sending mail — always 200; `ok` carries the verdict. */
export const verifyProvider = catchAsync(async (req, res) => {
  const result = await providerService.verifyProvider(req.params.id);
  res.json(new ApiResponse(200, result, result.message));
});
