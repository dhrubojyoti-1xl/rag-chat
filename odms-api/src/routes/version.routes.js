import { Router } from 'express';
import { createVersion, getVersions, downloadVersion, getVersionUrl, deleteVersion } from '../controllers/version.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import { uploadDocument, enforceUploadSizeByType } from '../middleware/upload.middleware.js';

const router = Router();
router.use(authenticate);

router.get('/document/:documentId', hasPermission('documents:read'), getVersions);
router.post('/document/:documentId', hasPermission('documents:update'), uploadDocument, enforceUploadSizeByType, createVersion);
router.get('/:versionId/download', hasPermission('documents:download'), downloadVersion);
router.get('/:versionId/url', hasPermission('documents:read'), getVersionUrl);
// Gated on `documents:update` (same as document delete); the service further
// restricts version deletion to the document's uploader or an admin.
router.delete('/:versionId', hasPermission('documents:update'), deleteVersion);

export default router;
