import { Router } from 'express';
import { createRole, getAllRoles, getRoleById, updateRole, deleteRole } from '../controllers/role.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createRoleSchema, updateRoleSchema } from '../validations/role.validation.js';

const router = Router();
router.use(authenticate);

router.get('/', hasPermission('roles:read'), getAllRoles);
router.get('/:id', hasPermission('roles:read'), getRoleById);
router.post('/', hasPermission('roles:create'), validate(createRoleSchema), createRole);
router.put('/:id', hasPermission('roles:update'), validate(updateRoleSchema), updateRole);
router.delete('/:id', hasPermission('roles:delete'), deleteRole);

export default router;
