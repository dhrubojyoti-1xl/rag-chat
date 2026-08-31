import { Router } from 'express';
import { getDocumentUsageReport, getExpiryReport, getStorageUsageReport } from '../controllers/report.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';

const router = Router();
router.use(authenticate);

router.get('/document-usage', hasPermission('reports:read'), getDocumentUsageReport);
router.get('/expiry', hasPermission('reports:read'), getExpiryReport);
router.get('/storage', hasPermission('reports:read'), getStorageUsageReport);

export default router;
