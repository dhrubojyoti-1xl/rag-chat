import documentService from '../services/document.service.js';
import orgSettingsService from '../services/orgSettings.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import prisma from '../config/database.js';
import { getClientIp } from '../middleware/audit.middleware.js';
import { applyWatermark, buildWatermarkText, streamToBuffer } from '../utils/watermark.js';
import * as officeEditor from '../services/officeEditor.service.js';
import { ATTACHMENT_ONLY_MIME_TYPES } from '../utils/constants.js';

/**
 * Enforce the org-level download restriction. Returns the resolved security
 * settings so callers can reuse them (e.g. for watermarking).
 */
const enforceDownloadRestriction = (securitySettings, user) => {
  if (securitySettings?.downloadRestriction) {
    // Restriction applies to EMPLOYEES only — org/super admins can always download.
    const userRole = user.role?.name;
    if (userRole !== 'org_admin' && userRole !== 'super_admin') {
      throw new ApiError(403, 'Downloads are restricted to administrators only');
    }
  }
};

/**
 * Stream a document to the response, applying a watermark first when the org
 * has `fileWatermark` enabled and the file type supports it (PDF / images).
 *
 * @param disposition 'attachment' (download) or 'inline' (view)
 */
const streamWithSecurity = async (res, req, securitySettings, { stream, fileName, mimeType, fileSize }, disposition) => {
  // HTML and archives are NEVER rendered inline in our origin: HTML can carry
  // scripts (stored-XSS), archives aren't renderable. Force an attachment, serve
  // HTML with a neutralised content-type, and disable MIME sniffing.
  const lowerMime = (mimeType || '').toLowerCase();
  const attachmentOnly = ATTACHMENT_ONLY_MIME_TYPES.includes(lowerMime);
  const effectiveDisposition = attachmentOnly ? 'attachment' : disposition;
  const effectiveType = lowerMime === 'text/html' ? 'text/plain; charset=utf-8' : mimeType;

  res.setHeader('Content-Type', effectiveType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${effectiveDisposition}; filename="${encodeURIComponent(fileName)}"`
  );

  if (securitySettings?.fileWatermark) {
    const buffer = await streamToBuffer(stream);
    const text = buildWatermarkText({
      orgName: req.user.organization?.name,
      userEmail: req.user.email,
    });
    const { buffer: out } = await applyWatermark(buffer, mimeType, text);
    res.setHeader('Content-Length', out.length);
    res.end(out);
    return;
  }

  // No watermark: pipe original stream straight through.
  if (fileSize) res.setHeader('Content-Length', fileSize);
  stream.on('error', (err) => {
    console.error('Stream error during transfer:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Failed to stream file.' });
    } else {
      res.end();
    }
  });
  stream.pipe(res);
};

/**
 * Create a new document (with file upload to S3)
 * POST /api/v1/documents
 */
// ─── OnlyOffice: in-browser Office editing ────────────────────────────────────

// Whether Office editing is configured (frontend uses this to show/hide the
// "Edit in Office" button without triggering a failed request).
export const getOfficeStatus = catchAsync(async (req, res) => {
  res.json(new ApiResponse(200, { enabled: officeEditor.isEnabled() }, 'OK'));
});

// Build the OnlyOffice editor config for the current user.
export const getOfficeConfig = catchAsync(async (req, res) => {
  const viewer = {
    userId: req.user.id,
    roleId: req.user.role?.id,
    roleName: req.user.role?.name,
    name: `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || req.user.email,
    // `?mode=view` opens the file read-only in the Office viewer even for users
    // who could edit it — used by the "View" action so any viewer can read
    // Word/Excel/PowerPoint in the browser without downloading.
    forceView: req.query.mode === 'view',
    // `?version=N` views a SPECIFIC past version (always read-only).
    version: req.query.version,
  };
  const data = await officeEditor.buildEditorConfig(req.params.id, req.user.orgId, viewer);
  res.json(new ApiResponse(200, data, 'Editor config'));
});

// Save callback hit by the Document Server (server-to-server, no user session).
// Authenticity = the JWT in the query token + the OnlyOffice body signature.
// MUST always answer { error: 0 } on success or the server keeps retrying.
export const officeCallback = catchAsync(async (req, res) => {
  const result = await officeEditor.handleCallback(req.params.id, req.query.token, req.body);
  res.json(result);
});

// Streams the document's current file to the OnlyOffice Document Server. Token in
// the query (not a session) authenticates the server-to-server fetch.
export const officeDownload = catchAsync(async (req, res) => {
  const { stream, contentType, contentLength, fileName } = await officeEditor.streamOfficeDocument(
    req.params.id, req.query.token,
  );
  res.setHeader('Content-Type', contentType);
  // OnlyOffice's downloader is happier with an explicit length than chunked.
  if (contentLength != null) res.setHeader('Content-Length', contentLength);
  if (fileName) res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(fileName)}"`);
  stream.on('error', () => { if (!res.headersSent) res.status(502); res.end(); });
  stream.pipe(res);
});

export const createDocument = catchAsync(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'File is required');
  }

  const {
    title,
    description,
    categoryId,
    folderId,
    departmentId,
    expiryDate,
    renewalDate,
    reminderDaysBefore,
    isRenewable,
    tagIds,
    metadata,
    visibility,
    notes,
    access,
    isTemplate,
  } = req.body;

  // Parse the optional upload-time access list (sent as a JSON string in the
  // multipart form). Malformed JSON → no restriction, rather than a failed upload.
  let parsedAccess = null;
  if (typeof access === 'string' && access.trim()) {
    try {
      parsedAccess = JSON.parse(access);
    } catch {
      parsedAccess = null;
    }
  } else if (access && typeof access === 'object') {
    parsedAccess = access;
  }

  // Parse tagIds if provided as JSON string
  let parsedTagIds = tagIds;
  if (typeof tagIds === 'string') {
    try {
      parsedTagIds = JSON.parse(tagIds);
    } catch {
      parsedTagIds = tagIds.split(',').map((t) => t.trim()).filter(Boolean);
    }
  }

  // Parse metadata if provided as JSON string
  let parsedMetadata = metadata;
  if (typeof metadata === 'string') {
    try {
      parsedMetadata = JSON.parse(metadata);
    } catch {
      parsedMetadata = null;
    }
  }

  const document = await documentService.createDocument({
    orgId: req.user.orgId,
    userId: req.user.id,
    title,
    description,
    file: req.file,
    categoryId: categoryId || null,
    folderId: folderId || null,
    departmentId: departmentId || null,
    expiryDate: expiryDate || null,
    renewalDate: renewalDate || null,
    reminderDaysBefore: reminderDaysBefore ? parseInt(reminderDaysBefore, 10) : 30,
    isRenewable: isRenewable === 'true' || isRenewable === true,
    tagIds: parsedTagIds || [],
    metadata: parsedMetadata,
    visibility: visibility || 'organization',
    notes: notes || null,
    access: parsedAccess,
    isTemplate: isTemplate === 'true' || isTemplate === true,
  });

  res.status(201).json(new ApiResponse(201, document, 'Document created successfully'));
});

/**
 * Get all documents with pagination and filters
 * GET /api/v1/documents
 */
export const getAllDocuments = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    search,
    status,
    categoryId,
    folderId,
    departmentId,
    expiryBefore,
    expiryAfter,
    visibility,
    isTemplate,
    sortBy,
    sortOrder,
  } = req.query;

  const result = await documentService.getAllDocuments({
    orgId: req.user.orgId,
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search,
    status,
    categoryId,
    folderId,
    departmentId,
    expiryBefore,
    expiryAfter,
    isTemplate,
    sortBy,
    sortOrder,
    // Visibility context
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
    visibility,
  });

  res.json(new ApiResponse(200, result, 'Documents retrieved successfully'));
});

/**
 * Get a single document by ID
 * GET /api/v1/documents/:id
 */
export const getDocumentById = catchAsync(async (req, res) => {
  const document = await documentService.getDocumentById(req.params.id, req.user.orgId, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });
  // Fire-and-forget: log document view for activity chart
  prisma.auditLog.create({
    data: {
      orgId: req.user.orgId, userId: req.user.id, action: 'view',
      entityType: 'Document', entityId: req.params.id,
      ipAddress: getClientIp(req), userAgent: req.headers['user-agent'],
      details: { method: 'GET', path: req.originalUrl, documentTitle: document.title },
    },
  }).catch(() => {});
  res.json(new ApiResponse(200, document, 'Document retrieved successfully'));
});

/**
 * Update a document
 * PUT /api/v1/documents/:id
 */
export const updateDocument = catchAsync(async (req, res) => {
  const document = await documentService.updateDocument(
    req.params.id,
    req.user.orgId,
    req.body,
    {
      userId: req.user.id,
      roleName: req.user.role?.name,
      roleId: req.user.role?.id,
    }
  );

  res.json(new ApiResponse(200, document, 'Document updated successfully'));
});

/**
 * Soft delete (archive) a document
 * DELETE /api/v1/documents/:id
 */
export const deleteDocument = catchAsync(async (req, res) => {
  await documentService.deleteDocument(
    req.params.id,
    req.user.orgId,
    {
      userId: req.user.id,
      userDepartmentId: req.user.departmentId,
      roleName: req.user.role?.name,
      roleId: req.user.role?.id,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    },
    req.body?.reason,
  );
  res.json(new ApiResponse(200, null, 'Document deleted successfully'));
});

export const restoreDocument = catchAsync(async (req, res) => {
  const document = await documentService.restoreDocument(req.params.id, req.user.orgId, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
  });
  res.json(new ApiResponse(200, { document }, 'Document restored successfully'));
});

export const permanentlyDeleteDocument = catchAsync(async (req, res) => {
  const result = await documentService.permanentlyDeleteDocument(
    req.params.id,
    req.user.orgId,
    { userId: req.user.id, ipAddress: getClientIp(req), userAgent: req.headers['user-agent'] },
    req.body?.reason,
  );
  res.json(new ApiResponse(200, null, result.message));
});

// ─── Bulk operations ──────────────────────────────────────────────────────────

const summarize = (result, verb) => {
  const s = result.succeeded.length;
  const f = result.failed.length;
  let message = `${s} document${s === 1 ? '' : 's'} ${verb}.`;
  if (f) message += ` ${f} skipped (no permission or not found).`;
  return message;
};

export const bulkDeleteDocuments = catchAsync(async (req, res) => {
  const result = await documentService.bulkDeleteDocuments(
    req.body?.ids,
    req.user.orgId,
    {
      userId: req.user.id,
      userDepartmentId: req.user.departmentId,
      roleName: req.user.role?.name,
      roleId: req.user.role?.id,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    },
    req.body?.reason,
  );
  res.json(new ApiResponse(200, result, summarize(result, 'deleted')));
});

export const bulkRestoreDocuments = catchAsync(async (req, res) => {
  const result = await documentService.bulkRestoreDocuments(req.body?.ids, req.user.orgId, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
  });
  res.json(new ApiResponse(200, result, summarize(result, 'restored')));
});

export const bulkPermanentlyDeleteDocuments = catchAsync(async (req, res) => {
  const result = await documentService.bulkPermanentlyDeleteDocuments(
    req.body?.ids,
    req.user.orgId,
    { userId: req.user.id, ipAddress: getClientIp(req), userAgent: req.headers['user-agent'] },
    req.body?.reason,
  );
  res.json(new ApiResponse(200, result, summarize(result, 'permanently deleted')));
});

/**
 * Download a document file (stream from S3)
 * GET /api/v1/documents/:id/download
 */
export const downloadDocument = catchAsync(async (req, res) => {
  const securitySettings = await orgSettingsService.getSetting(req.user.orgId, 'documentSecurity');
  enforceDownloadRestriction(securitySettings, req.user);

  const file = await documentService.downloadDocument(
    req.params.id,
    req.user.orgId,
    {
      userId: req.user.id,
      userDepartmentId: req.user.departmentId,
      roleName: req.user.role?.name,
      roleId: req.user.role?.id,
    }
  );

  // Fire-and-forget: log download for activity chart
  prisma.auditLog.create({
    data: {
      orgId: req.user.orgId, userId: req.user.id, action: 'download',
      entityType: 'Document', entityId: req.params.id,
      ipAddress: getClientIp(req), userAgent: req.headers['user-agent'],
      details: { method: 'GET', path: req.originalUrl, fileName: file.fileName },
    },
  }).catch(() => {});

  // Watermark (PDF + images) is applied inside the shared streamer when enabled.
  await streamWithSecurity(res, req, securitySettings, file, 'attachment');
});

/**
 * Stream a document for INLINE viewing (so watermarks render in-tab/in-viewer
 * instead of only on download). Bytes flow through the backend — no raw S3 URL
 * is exposed — which is what lets the watermark and access checks apply.
 * GET /api/v1/documents/:id/view
 */
export const viewDocument = catchAsync(async (req, res) => {
  const securitySettings = await orgSettingsService.getSetting(req.user.orgId, 'documentSecurity');

  const file = await documentService.downloadDocument(
    req.params.id,
    req.user.orgId,
    {
      userId: req.user.id,
      userDepartmentId: req.user.departmentId,
      roleName: req.user.role?.name,
      roleId: req.user.role?.id,
      mode: 'view',
    }
  );

  await streamWithSecurity(res, req, securitySettings, file, 'inline');
});

/**
 * Get a pre-signed URL for viewing/downloading a document
 * GET /api/v1/documents/:id/url
 */
export const getDocumentUrl = catchAsync(async (req, res) => {
  const securitySettings = await orgSettingsService.getSetting(req.user.orgId, 'documentSecurity');
  enforceDownloadRestriction(securitySettings, req.user);

  const expiresIn = req.query.expiresIn ? parseInt(req.query.expiresIn, 10) : 3600;
  const result = await documentService.getDocumentUrl(req.params.id, req.user.orgId, expiresIn, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });
  res.json(new ApiResponse(200, result, 'Document URL generated'));
});

/**
 * Get documents expiring within N days
 * GET /api/v1/documents/expiring
 */
export const getExpiringDocuments = catchAsync(async (req, res) => {
  const daysAhead = req.query.days ? parseInt(req.query.days, 10) : 30;

  const documents = await documentService.getExpiringDocuments(req.user.orgId, daysAhead, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });

  res.json(new ApiResponse(200, documents, 'Expiring documents retrieved successfully'));
});

// ─── Secure Documents (Phase 2): per-document access lists ─────────────────────

export const getDocumentAccess = catchAsync(async (req, res) => {
  // Gate on the caller actually being able to see this document (enforces any
  // folder/document restriction) before returning its access list.
  await documentService.getDocumentById(req.params.id, req.user.orgId, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    roleId: req.user.role?.id,
  });
  const data = await documentService.getDocumentAccess(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, data, 'Document access retrieved'));
});

export const setDocumentAccess = catchAsync(async (req, res) => {
  const data = await documentService.setDocumentAccess(req.params.id, req.user.orgId, req.body, {
    userId: req.user.id,
    roleName: req.user.role?.name,
  });
  res.json(new ApiResponse(200, data, 'Document access updated'));
});

/**
 * Get document security settings for the current org
 * GET /api/v1/documents/security-settings
 */
export const getDocumentSecuritySettings = catchAsync(async (req, res) => {
  const settings = await orgSettingsService.getSetting(req.user.orgId, 'documentSecurity');
  res.json(new ApiResponse(200, settings || { fileWatermark: false, downloadRestriction: false, printRestriction: false, copyProtection: false }, 'Document security settings retrieved'));
});

/**
 * Get a single document by ID (super admin, no org filter)
 * GET /api/v1/documents/:id/admin
 */
export const getDocumentByIdAdmin = catchAsync(async (req, res) => {
  const isSuperAdmin = req.user.role?.name === 'super_admin';

  const document = await prisma.document.findUnique({
    where: {
      id: req.params.id,
      // super_admin sees all, org_admin only sees their org
      ...(!isSuperAdmin && { orgId: req.user.orgId }),
    },
  });

  if (!document) throw new ApiError(404, 'Document not found');
  res.json(new ApiResponse(200, document, 'Document retrieved successfully'));
});

export const updateDocumentByAdmin = catchAsync(async (req, res) => {
  const isSuperAdmin = req.user.role?.name === 'super_admin';
  const document = await prisma.document.update({
    where: {
      id: req.params.id,
      ...(!isSuperAdmin && { orgId: req.user.orgId }),
    },
    data: {
      title: req.body.title,
      description: req.body.description,
    },
  });
  res.json(new ApiResponse(200, document, 'Document updated successfully'));
});