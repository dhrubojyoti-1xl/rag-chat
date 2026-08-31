import orgPolicyService from '../services/orgPolicy.service.js';
import * as officeEditor from '../services/officeEditor.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import { getClientIp } from '../middleware/audit.middleware.js';

// Client request metadata for audit logging (IP + user agent).
const auditMeta = (req) => ({ ipAddress: getClientIp(req), userAgent: req.headers['user-agent'] });

export const uploadPolicy = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'File is required.');
  const { name, description, category } = req.body;
  if (!name?.trim()) throw new ApiError(400, 'Policy name is required.');
  const policy = await orgPolicyService.uploadPolicy(req.orgId, req.user.id, req.file, name, description, category);
  res.status(201).json(new ApiResponse(201, policy, 'Policy uploaded successfully.'));
});

export const createFromEditor = catchAsync(async (req, res) => {
  const { name, description, htmlContent, category } = req.body;
  if (!name?.trim())        throw new ApiError(400, 'Policy name is required.');
  if (!htmlContent?.trim()) throw new ApiError(400, 'Policy content cannot be empty.');
  const policy = await orgPolicyService.createFromEditor(
    req.orgId, req.user.id, name, description, htmlContent, category
  );
  res.status(201).json(new ApiResponse(201, policy, 'Policy created successfully.'));
});

const isPolicyManager = (req) =>
  req.user.role?.name === 'org_admin' || req.user.role?.name === 'super_admin';

export const updateEditorPolicy = catchAsync(async (req, res) => {
  const { name, description, htmlContent, category } = req.body;
  const policy = await orgPolicyService.updateEditorPolicy(
    req.orgId,
    req.params.id,
    { name, description, htmlContent, category },
    { userId: req.user.id, canManage: isPolicyManager(req) },
  );
  res.json(new ApiResponse(200, policy, 'Policy updated.'));
});

export const updateUploadPolicy = catchAsync(async (req, res) => {
  const { name, description, category } = req.body;
  const policy = await orgPolicyService.updateUploadPolicy(
    req.orgId,
    req.params.id,
    { name, description, file: req.file, category },
    { userId: req.user.id, canManage: isPolicyManager(req) },
  );
  res.json(new ApiResponse(200, policy, 'Policy updated.'));
});

export const listPolicies = catchAsync(async (req, res) => {
  const { page, limit, search } = req.query;
  const role = req.user.role?.name;
  // Managers (org/super admin) see every policy incl. drafts/pending; everyone
  // else only sees published policies targeted to them (enforced in the service).
  const canManage = role === 'org_admin' || role === 'super_admin';
  const result = await orgPolicyService.listPolicies(req.orgId, {
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    archived: req.query.archived === 'true',
    viewer: { canManage, departmentId: req.user.departmentId, userId: req.user.id },
  });
  res.json(new ApiResponse(200, result, 'Policies retrieved.'));
});

export const restorePolicy = catchAsync(async (req, res) => {
  const policy = await orgPolicyService.restorePolicy(req.orgId, req.params.id);
  res.json(new ApiResponse(200, policy, 'Policy restored.'));
});

export const bulkRestorePolicies = catchAsync(async (req, res) => {
  const result = await orgPolicyService.bulkRestorePolicies(req.orgId, req.body?.ids);
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} polic${s === 1 ? 'y' : 'ies'} restored.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

export const bulkPermanentDeletePolicies = catchAsync(async (req, res) => {
  const result = await orgPolicyService.bulkPermanentDeletePolicies(
    req.orgId, req.body?.ids, req.user?.id, req.body?.reason, auditMeta(req),
  );
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} polic${s === 1 ? 'y' : 'ies'} permanently deleted.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

export const permanentDeletePolicy = catchAsync(async (req, res) => {
  await orgPolicyService.permanentDeletePolicy(req.orgId, req.params.id, req.user?.id, req.body?.reason, auditMeta(req));
  res.json(new ApiResponse(200, null, 'Policy permanently deleted.'));
});

// ── Approval workflow ──
export const submitPolicy = catchAsync(async (req, res) => {
  const policy = await orgPolicyService.submitForApproval(req.orgId, req.params.id, req.user.id, {
    canManage: isPolicyManager(req),
  });
  res.json(new ApiResponse(200, policy, 'Policy submitted for approval.'));
});

export const publishPolicy = catchAsync(async (req, res) => {
  const policy = await orgPolicyService.publishPolicy(req.orgId, req.params.id, req.user.id, {
    departmentIds: req.body?.departmentIds,
    ...auditMeta(req),
  });
  res.json(new ApiResponse(200, policy, 'Policy published.'));
});

export const rejectPolicy = catchAsync(async (req, res) => {
  const policy = await orgPolicyService.rejectPolicy(req.orgId, req.params.id, req.user.id, {
    note: req.body?.note,
    ...auditMeta(req),
  });
  res.json(new ApiResponse(200, policy, 'Policy rejected.'));
});

export const downloadPolicy = catchAsync(async (req, res) => {
  const result = await orgPolicyService.downloadPolicy(req.orgId, req.params.id);

  if (result.type === 'buffer') {
    res.set({
      'Content-Type': result.mimeType,
      'Content-Disposition': `attachment; filename="${encodeURIComponent(result.fileName)}"`,
      'Content-Length': result.buffer.length,
    });
    return res.send(result.buffer);
  }

  // S3 signed URL — redirect
  res.json(new ApiResponse(200, { url: result.url, fileName: result.fileName }, 'Download URL generated.'));
});

// Preview = the same bytes as download, but surfaced for in-app viewing rather
// than saving. Gated on `policies:view` (download is gated on `policies:download`)
// so an Org Admin can grant "read on screen" without "save a copy".
export const previewPolicy = catchAsync(async (req, res) => {
  const result = await orgPolicyService.downloadPolicy(req.orgId, req.params.id, { inline: true });

  if (result.type === 'buffer') {
    res.set({
      'Content-Type': result.mimeType,
      // inline → the browser renders it in the tab instead of downloading.
      'Content-Disposition': `inline; filename="${encodeURIComponent(result.fileName)}"`,
      'Content-Length': result.buffer.length,
    });
    return res.send(result.buffer);
  }

  // S3 signed URL — the frontend opens it in a new tab for viewing.
  res.json(new ApiResponse(200, { url: result.url, fileName: result.fileName }, 'Preview URL generated.'));
});

export const deletePolicy = catchAsync(async (req, res) => {
  await orgPolicyService.deletePolicy(req.orgId, req.params.id, req.user?.id, req.body?.reason, auditMeta(req));
  res.json(new ApiResponse(200, null, 'Policy deleted.'));
});

export const bulkDeletePolicies = catchAsync(async (req, res) => {
  const result = await orgPolicyService.bulkDeletePolicies(
    req.orgId, req.body?.ids, req.user?.id, req.body?.reason, auditMeta(req),
  );
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} polic${s === 1 ? 'y' : 'ies'} deleted.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

// ─── Edit in Office (upload-based DOCX/XLSX policies) ──────────────────────────

export const getPolicyOfficeConfig = catchAsync(async (req, res) => {
  const data = await officeEditor.buildPolicyEditorConfig(req.params.id, req.orgId, {
    userId: req.user.id,
    roleName: req.user.role?.name,
    canManage: isPolicyManager(req),
    name: `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || req.user.email,
    forceView: req.query.mode === 'view',
  });
  res.json(new ApiResponse(200, data, 'Office editor config'));
});

// Server-to-server save callback from the Document Server (no user session —
// authenticated by the token in the query string). Must always answer JSON.
export const policyOfficeCallback = catchAsync(async (req, res) => {
  const result = await officeEditor.handlePolicyCallback(req.params.id, req.query.token, req.body);
  res.json(result);
});

// Streams an upload-based policy's file to the OnlyOffice Document Server.
export const policyOfficeDownload = catchAsync(async (req, res) => {
  const { stream, contentType, contentLength, fileName } = await officeEditor.streamOfficePolicy(
    req.params.id, req.query.token,
  );
  res.setHeader('Content-Type', contentType);
  if (contentLength != null) res.setHeader('Content-Length', contentLength);
  if (fileName) res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(fileName)}"`);
  stream.on('error', () => { if (!res.headersSent) res.status(502); res.end(); });
  stream.pipe(res);
});
