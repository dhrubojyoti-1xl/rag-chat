import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission, isOrgAdmin } from '../middleware/rbac.middleware.js';
import { uploadDocument, enforceUploadSizeByType } from '../middleware/upload.middleware.js';
import validate from '../middleware/validate.middleware.js';
import {
  createDocumentSchema,
  updateDocumentSchema,
} from '../validations/document.validation.js';
import {
  createDocument,
  getAllDocuments,
  getDocumentById,
  updateDocument,
  deleteDocument,
  restoreDocument,
  permanentlyDeleteDocument,
  bulkDeleteDocuments,
  bulkRestoreDocuments,
  bulkPermanentlyDeleteDocuments,
  downloadDocument,
  viewDocument,
  getDocumentUrl,
  getExpiringDocuments,
  getDocumentSecuritySettings,
  getDocumentByIdAdmin,
  updateDocumentByAdmin,
  getDocumentAccess,
  setDocumentAccess,
  getOfficeStatus,
  getOfficeConfig,
} from '../controllers/document.controller.js';

const router = Router();

// All routes require authentication
router.use(authenticate);

// Create a new document (with file upload)
router.post(
  '/',
  hasPermission('documents:create'),
  uploadDocument,
  enforceUploadSizeByType,
  validate(createDocumentSchema),
  createDocument
);

// Get all documents (paginated, filterable)
router.get(
  '/',
  hasPermission('documents:read'),
  getAllDocuments
);

// Get documents expiring soon (must be before /:id to avoid conflict)
router.get(
  '/expiring',
  hasPermission('documents:read'),
  getExpiringDocuments
);

// Get document security settings for current org (must be before /:id to avoid conflict)
router.get(
  '/security-settings',
  getDocumentSecuritySettings
);

// OnlyOffice: whether Office editing is configured on this server.
router.get('/office-status', getOfficeStatus);

// Bulk operations — declared BEFORE the /:id routes so "bulk" isn't captured as
// an :id (e.g. DELETE /:id/permanent would otherwise swallow /bulk/permanent).
// All use POST with a JSON body { ids: [...], reason }. Permission mirrors the
// single-item routes: archive/restore need documents:update (+ per-doc ownership
// re-checked in the service), permanent purge is org-admin only.
router.post('/bulk/delete', hasPermission('documents:update'), bulkDeleteDocuments);
router.post('/bulk/restore', hasPermission('documents:update'), bulkRestoreDocuments);
router.post('/bulk/permanent', isOrgAdmin, bulkPermanentlyDeleteDocuments);

// OnlyOffice: editor config for a document (any viewer; edit vs view mode is
// decided inside by the same access rules as the rest of the document API).
router.get('/:id/office-config', hasPermission('documents:read'), getOfficeConfig);

router.get('/:id/admin', isOrgAdmin, getDocumentByIdAdmin); 

// Secure Documents (Phase 2): read / replace a document's access list. Read is
// gated on documents:read (plus the controller's view-access check); write is
// gated on documents:update (plus the service's canEditDocument manage rule).
router.get('/:id/access', hasPermission('documents:read'), getDocumentAccess);
router.put('/:id/access', hasPermission('documents:update'), setDocumentAccess);

// Get a single document by ID
router.get(
  '/:id',
  hasPermission('documents:read'),
  getDocumentById
);

// Update a document
router.put(
  '/:id',
  hasPermission('documents:update'),
  validate(updateDocumentSchema),
  updateDocument
);

// Delete (archive) a document. Gated on `documents:update` — the SAME coarse
// permission as editing — then narrowed in the service by canEditDocument so a
// user may only delete a document they could also edit (their own upload, or an
// admin/HR acting on a non-private doc). This removes the old asymmetry where an
// uploader could edit but not delete their own document. Archiving is a soft,
// reversible delete; the hard delete below stays admin-only.
router.delete(
  '/:id',
  hasPermission('documents:update'),
  deleteDocument
);

// Restore an archived document (same permission + ownership rule as delete).
router.patch(
  '/:id/restore',
  hasPermission('documents:update'),
  restoreDocument
);

// Permanently delete an archived document — purges DB records + S3 object.
// Org admin / super admin only (destructive, irreversible).
router.delete(
  '/:id/permanent',
  isOrgAdmin,
  permanentlyDeleteDocument
);

// Download a document file (stream from S3)
router.get(
  '/:id/download',
  hasPermission('documents:download'),
  downloadDocument
);

// Stream a document inline (watermarked when enabled) — bytes go through the
// backend so security settings actually apply, unlike the raw pre-signed URL.
router.get(
  '/:id/view',
  hasPermission('documents:read'),
  viewDocument
);

// Get a pre-signed URL for a document (view/download via S3)
router.get(
  '/:id/url',
  hasPermission('documents:read'),
  getDocumentUrl
);

router.put('/:id/admin', isOrgAdmin, getDocumentByIdAdmin); // reuse or create new controller

router.put('/:id/admin', isOrgAdmin, updateDocumentByAdmin);

export default router;
