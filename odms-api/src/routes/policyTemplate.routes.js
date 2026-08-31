import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin, isOrgAdmin } from '../middleware/rbac.middleware.js';
import { uploadDocument, uploadLogo, enforceUploadSizeByType } from '../middleware/upload.middleware.js';
import * as ctrl from '../controllers/policyTemplate.controller.js';

const router = Router();

router.use(authenticate);

// ── Super Admin: template CRUD ──────────────────────────────────────────────
// POST   /policy-templates              upload new .docx template
// GET    /policy-templates              list all templates
// DELETE /policy-templates/:id          delete template
// PATCH  /policy-templates/:id/toggle   activate / deactivate template
router.post('/',             isSuperAdmin, uploadDocument, enforceUploadSizeByType, ctrl.uploadTemplate);
router.post('/from-editor',  isSuperAdmin, ctrl.createFromEditor);
router.get('/blank-pdf',     isSuperAdmin, ctrl.downloadBlankPdf);
router.get('/',              ctrl.listTemplates);
// Bulk operations — before /:id so "bulk" isn't captured as an id.
router.post('/bulk/delete',    isSuperAdmin, ctrl.bulkDeleteTemplates);          // archive
router.post('/bulk/restore',   isSuperAdmin, ctrl.bulkRestoreTemplates);
router.post('/bulk/permanent', isSuperAdmin, ctrl.bulkPermanentDeleteTemplates); // purge
router.delete('/:id',        isSuperAdmin, ctrl.deleteTemplate);              // soft delete → archive
router.post('/:id/restore',  isSuperAdmin, ctrl.restoreTemplate);
router.delete('/:id/permanent', isSuperAdmin, ctrl.permanentDeleteTemplate); // purge from archive
router.patch('/:id/toggle',  isSuperAdmin, ctrl.toggleTemplate);
router.put('/:id/editor',    isSuperAdmin, ctrl.updateEditorTemplate);

// ── Org: policy profile ─────────────────────────────────────────────────────
// GET  /policy-templates/org/profile    get saved company details
// PUT  /policy-templates/org/profile    save company details
// POST /policy-templates/org/logo       upload company logo
router.get('/org/profile', ctrl.getOrgPolicyProfile);
router.put('/org/profile', isOrgAdmin, ctrl.saveOrgPolicyProfile);
router.post('/org/logo', isOrgAdmin, uploadLogo, ctrl.uploadOrgLogo);
// DELETE /policy-templates/org/logo     remove company logo
router.delete('/org/logo', isOrgAdmin, ctrl.removeOrgLogo);

// ── Preview ─────────────────────────────────────────────────────────────────
// GET /policy-templates/:id/preview  returns HTML or base64-PDF for display
router.get('/:id/preview', ctrl.previewTemplate);

// ── Generate & Download ─────────────────────────────────────────────────────
// POST /policy-templates/:id/generate   generate customised .docx
router.post('/:id/generate', ctrl.generateDocument);

export default router;
