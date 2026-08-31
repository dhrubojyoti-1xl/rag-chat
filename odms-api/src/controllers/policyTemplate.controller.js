import policyTemplateService from '../services/policyTemplate.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import { getClientIp } from '../middleware/audit.middleware.js';

const auditMeta = (req) => ({ ipAddress: getClientIp(req), userAgent: req.headers['user-agent'] });

// ─── Super Admin: Template Management ──────────────────────────────────────

export const uploadTemplate = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Template file (.docx or .pdf) is required.');
  const { name, description } = req.body;
  if (!name?.trim()) throw new ApiError(400, 'Template name is required.');

  const template = await policyTemplateService.uploadTemplate(
    req.file,
    name.trim(),
    description?.trim(),
    req.user.id
  );
  res.status(201).json(new ApiResponse(201, template, 'Policy template uploaded successfully.'));
});

export const listTemplates = catchAsync(async (req, res) => {
  const activeOnly = req.query.activeOnly === 'true';
  const archived = req.query.archived === 'true';
  const templates = await policyTemplateService.listTemplates(activeOnly, archived);
  res.json(new ApiResponse(200, templates, 'Policy templates retrieved.'));
});

// A ready-made blank PDF with the six named form fields — a working starting
// point for admins who want a PDF template.
export const downloadBlankPdf = catchAsync(async (req, res) => {
  const buffer = await policyTemplateService.generateBlankPdfTemplate();
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="policy-template-blank.pdf"');
  res.send(buffer);
});

export const deleteTemplate = catchAsync(async (req, res) => {
  await policyTemplateService.deleteTemplate(req.params.id, req.user?.id, req.body?.reason, auditMeta(req));
  res.json(new ApiResponse(200, null, 'Policy template moved to archive.'));
});

export const bulkDeleteTemplates = catchAsync(async (req, res) => {
  const result = await policyTemplateService.bulkDeleteTemplates(
    req.body?.ids, req.user?.id, req.body?.reason, auditMeta(req),
  );
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} template${s === 1 ? '' : 's'} moved to archive.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

export const restoreTemplate = catchAsync(async (req, res) => {
  const template = await policyTemplateService.restoreTemplate(req.params.id);
  res.json(new ApiResponse(200, template, 'Policy template restored.'));
});

export const bulkRestoreTemplates = catchAsync(async (req, res) => {
  const result = await policyTemplateService.bulkRestoreTemplates(req.body?.ids);
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} template${s === 1 ? '' : 's'} restored.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

export const bulkPermanentDeleteTemplates = catchAsync(async (req, res) => {
  const result = await policyTemplateService.bulkPermanentDeleteTemplates(
    req.body?.ids, req.user?.id, req.body?.reason, auditMeta(req),
  );
  const s = result.succeeded.length;
  const f = result.failed.length;
  let msg = `${s} template${s === 1 ? '' : 's'} permanently deleted.`;
  if (f) msg += ` ${f} skipped.`;
  res.json(new ApiResponse(200, result, msg));
});

export const permanentDeleteTemplate = catchAsync(async (req, res) => {
  await policyTemplateService.permanentDeleteTemplate(req.params.id, req.user?.id, req.body?.reason, auditMeta(req));
  res.json(new ApiResponse(200, null, 'Policy template permanently deleted.'));
});

export const toggleTemplate = catchAsync(async (req, res) => {
  const template = await policyTemplateService.toggleTemplate(req.params.id);
  res.json(new ApiResponse(200, template, 'Template status updated.'));
});

export const createFromEditor = catchAsync(async (req, res) => {
  const { name, description, htmlContent } = req.body;
  if (!name?.trim())        throw new ApiError(400, 'Template name is required.');
  if (!htmlContent?.trim()) throw new ApiError(400, 'Template content cannot be empty.');

  const template = await policyTemplateService.createFromEditor(
    name.trim(), description?.trim(), htmlContent, req.user.id
  );
  res.status(201).json(new ApiResponse(201, template, 'Template created successfully.'));
});

export const updateEditorTemplate = catchAsync(async (req, res) => {
  const { name, description, htmlContent } = req.body;
  const template = await policyTemplateService.updateEditorTemplate(req.params.id, {
    name, description, htmlContent,
  });
  res.json(new ApiResponse(200, template, 'Template updated.'));
});

// ─── Org: Policy Profile ────────────────────────────────────────────────────

export const getOrgPolicyProfile = catchAsync(async (req, res) => {
  const profile = await policyTemplateService.getOrgPolicyProfile(req.orgId);
  res.json(new ApiResponse(200, profile, 'Policy profile retrieved.'));
});

export const saveOrgPolicyProfile = catchAsync(async (req, res) => {
  const { companyName, mobileNumber, address, emailId } = req.body;
  await policyTemplateService.saveOrgPolicyProfile(req.orgId, {
    companyName,
    mobileNumber,
    address,
    emailId,
  });
  res.json(new ApiResponse(200, null, 'Policy profile saved.'));
});

export const uploadOrgLogo = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Logo image file is required.');
  const result = await policyTemplateService.uploadOrgLogo(req.orgId, req.file);
  res.json(new ApiResponse(200, result, 'Logo uploaded successfully.'));
});

export const removeOrgLogo = catchAsync(async (req, res) => {
  const result = await policyTemplateService.removeOrgLogo(req.orgId);
  res.json(new ApiResponse(200, result, 'Logo removed successfully.'));
});

// ─── Preview ────────────────────────────────────────────────────────────────

export const previewTemplate = catchAsync(async (req, res) => {
  const result = await policyTemplateService.previewTemplate(req.params.id);
  res.json(new ApiResponse(200, result, 'Template preview generated.'));
});

// ─── Generate & Download ────────────────────────────────────────────────────

export const generateDocument = catchAsync(async (req, res) => {
  const { id: templateId } = req.params;
  const { companyName, mobileNumber, address, emailId, logoS3Key } = req.body;

  const { buffer, fileName, mimeType } = await policyTemplateService.generateDocument(
    templateId,
    req.orgId,
    { companyName, mobileNumber, address, emailId, logoS3Key }
  );

  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"`,
    'Content-Length': buffer.length,
  });
  res.send(buffer);
});
