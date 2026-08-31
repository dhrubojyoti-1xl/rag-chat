import { Router } from 'express';
import {
  getOrgDashboard,
  getPlatformDashboard,
} from '../controllers/dashboard.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { tenantMiddleware } from '../middleware/tenant.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';

const router = Router();

// Org dashboard - requires authentication and tenant context
router.get('/', authenticate, tenantMiddleware, getOrgDashboard);

// Platform dashboard - requires super admin access
router.get('/platform', authenticate, isSuperAdmin, getPlatformDashboard);

export default router;
