import { Router } from 'express';
import {
  createUser,
  bulkPreviewUsers,
  bulkCreateUsers,
  getAllUsers,
  getOrgDirectory,
  getUserById,
  updateUser,
  deleteUser,
  bulkSetUserStatus,
  bulkDeleteUsers,
  resendCredentials,
  setUserTwoFactor,
} from '../controllers/user.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createUserSchema, updateUserSchema } from '../validations/user.validation.js';

const router = Router();

// Gated by the granular users:* permissions so any role granted them can manage
// users (hasPermission auto-grants org_admin & super_admin). Matches the
// permission-based pattern already used by roles/folders/departments.
router.use(authenticate);

router.post('/', hasPermission('users:create'), validate(createUserSchema), createUser);
// Bulk import (CSV/XLSX parsed on the client → JSON rows). Declared before '/:id'
// routes; both gated on users:create.
router.post('/bulk/preview', hasPermission('users:create'), bulkPreviewUsers);
router.post('/bulk', hasPermission('users:create'), bulkCreateUsers);
// Bulk activate / deactivate. Body: { ids, status }. Before '/:id'. Gated on
// users:update; per-user guards (self, last-admin) run inside the service.
router.post('/bulk/status', hasPermission('users:update'), bulkSetUserStatus);
// Bulk hard-delete. Body: { ids }. Gated on users:delete; actor + org_admin
// skipped inside the service.
router.post('/bulk/delete', hasPermission('users:delete'), bulkDeleteUsers);
router.get('/', hasPermission('users:read'), getAllUsers);
// Directory for access-restriction pickers — any authenticated user (see
// controller). Declared BEFORE '/:id' so "directory" isn't captured as an id.
router.get('/directory', getOrgDirectory);
router.get('/:id', hasPermission('users:read'), getUserById);
router.put('/:id', hasPermission('users:update'), validate(updateUserSchema), updateUser);
router.delete('/:id', hasPermission('users:delete'), deleteUser);
router.post('/:id/resend-credentials', hasPermission('users:update'), resendCredentials);
// Enable/disable 2FA for a specific user. Body: { enabled: boolean }.
router.patch('/:id/2fa', hasPermission('users:update'), setUserTwoFactor);

export default router;
