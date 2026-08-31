import { Router } from 'express';
import {
  createOrganization,
  getAllOrganizations,
  getOrganizationById,
  updateOrganization,
  suspendOrganization,
  activateOrganization,
  deleteOrganization,
  resetOrgAdminPassword,
} from '../controllers/organization.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createOrgSchema, updateOrgSchema } from '../validations/organization.validation.js';

const router = Router();

// All organization routes require super admin access
router.use(authenticate, isSuperAdmin);

router.post('/', validate(createOrgSchema), createOrganization);
router.get('/', getAllOrganizations);
router.get('/:id', getOrganizationById);
router.put('/:id', validate(updateOrgSchema), updateOrganization);
router.post('/:id/suspend', suspendOrganization);
router.post('/:id/activate', activateOrganization);
router.post('/:id/reset-password', resetOrgAdminPassword);
router.delete('/:id', deleteOrganization);

export default router;
