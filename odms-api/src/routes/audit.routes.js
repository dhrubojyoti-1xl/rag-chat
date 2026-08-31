import { Router } from 'express';
import { getAuditLogs } from '../controllers/audit.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';

const router = Router();
router.use(authenticate);

router.get('/', hasPermission('audit:read'), getAuditLogs);

export default router;
