import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import {
  getHandbook,
  acknowledge,
  setPlacement,
  getReport,
} from '../controllers/handbook.controller.js';

const router = Router();
router.use(authenticate);

// HR/admin management — gated on policies:create (HR + admins). Declared before
// the /:policyId routes so "report" isn't captured as an id.
router.get('/report', hasPermission('policies:create'), getReport);
router.put('/:policyId/placement', hasPermission('policies:create'), setPlacement);

// Employee-facing — any authenticated org member.
router.get('/', getHandbook);
router.post('/:policyId/acknowledge', acknowledge);

export default router;
