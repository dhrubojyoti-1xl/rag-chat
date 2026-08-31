import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isOrgAdmin, hasPermission } from '../middleware/rbac.middleware.js';
import { uploadDocument, enforceUploadSizeByType } from '../middleware/upload.middleware.js';
import * as ctrl from '../controllers/orgPolicy.controller.js';

const router = Router();

router.use(authenticate);

// List / view / download company policies are gated on separate permissions so
// an Org Admin can control each per role from Role Management:
//   • policies:read     → see the policy list
//   • policies:view     → open/preview a policy on screen
//   • policies:download → download (save) a policy file
// (super_admin & org_admin auto-pass hasPermission.)
//   • policies:create → author a policy (upload or editor) + edit your OWN draft
//   • policies:submit → send your own draft/rejected policy for admin approval
// Authoring/submitting is now permission-based so an Org Admin can grant it to
// e.g. HR. APPROVAL (publish/reject) and DELETE stay Org-Admin-only, and the
// service further restricts a non-admin author to their own, not-yet-published
// policies (so a policies:create grant can't edit someone else's/published one).
router.get('/',              hasPermission('policies:read'),     ctrl.listPolicies);
// Bulk operations — declared before /:id so "bulk" isn't captured as an id.
router.post('/bulk/delete',    isOrgAdmin,                       ctrl.bulkDeletePolicies);    // archive
router.post('/bulk/restore',   isOrgAdmin,                       ctrl.bulkRestorePolicies);
router.post('/bulk/permanent', isOrgAdmin,                       ctrl.bulkPermanentDeletePolicies); // purge
router.post('/',     hasPermission('policies:create'),  uploadDocument, enforceUploadSizeByType, ctrl.uploadPolicy);
router.post('/from-editor', hasPermission('policies:create'),     ctrl.createFromEditor);
router.put('/:id/editor',   hasPermission('policies:create'),     ctrl.updateEditorPolicy);
// Upload-based policies use the same multipart middleware so the admin can
// optionally replace the file; leaving the file blank updates metadata only.
router.put('/:id',          hasPermission('policies:create'),  uploadDocument, enforceUploadSizeByType, ctrl.updateUploadPolicy);
router.get('/:id/preview',   hasPermission('policies:view'),     ctrl.previewPolicy);
router.get('/:id/download',  hasPermission('policies:download'), ctrl.downloadPolicy);
// Edit in Office (upload DOCX/XLSX). Gated on policies:create (HR + admins);
// the service further restricts a non-admin to their own, not-yet-published one.
router.get('/:id/office-config', hasPermission('policies:create'), ctrl.getPolicyOfficeConfig);
// Approval workflow — draft → submit → publish/reject.
router.post('/:id/submit',   hasPermission('policies:submit'),   ctrl.submitPolicy);
// Approval (publish/reject) stays Org-Admin-only — the reviewer signs off.
router.post('/:id/publish',  isOrgAdmin,           ctrl.publishPolicy);
router.post('/:id/reject',   isOrgAdmin,           ctrl.rejectPolicy);
// Archive lifecycle: DELETE archives (soft); restore brings it back; /permanent
// purges an archived policy (like documents).
router.post('/:id/restore',      isOrgAdmin,       ctrl.restorePolicy);
router.delete('/:id/permanent',  isOrgAdmin,       ctrl.permanentDeletePolicy);
router.delete('/:id',        isOrgAdmin,           ctrl.deletePolicy);

export default router;
