import { Router } from 'express';
import { createShareLink, getShareLinks, deactivateShareLink, accessSharedDocument, downloadSharedFile } from '../controllers/share.controller.js';
import { authenticate, optionalAuth } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createShareLinkSchema } from '../validations/share.validation.js';

const router = Router();

// Public routes — accessible via token (no authentication required)
router.get('/access/:token', optionalAuth, accessSharedDocument);
router.post('/access/:token', optionalAuth, accessSharedDocument);
router.get('/download/:token', optionalAuth, downloadSharedFile);

// Authenticated routes
router.post('/', authenticate, hasPermission('documents:read'), validate(createShareLinkSchema), createShareLink);
router.get('/document/:documentId', authenticate, hasPermission('documents:read'), getShareLinks);
router.put('/:id/deactivate', authenticate, hasPermission('documents:update'), deactivateShareLink);

export default router;
