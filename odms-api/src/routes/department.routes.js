import { Router } from 'express';
import {
  createDepartment,
  getAllDepartments,
  getDepartmentById,
  updateDepartment,
  deleteDepartment,
} from '../controllers/department.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createDepartmentSchema, updateDepartmentSchema } from '../validations/department.validation.js';

const router = Router();

// All department routes require authentication
router.use(authenticate);

// Read access — every authenticated user in the org can list departments.
// Required so users (including Employees without `departments:read`) can pick
// a department when setting Visibility = Department on a document.
// The controller still scopes results to the user's orgId.
router.get('/', getAllDepartments);
router.get('/:id', getDepartmentById);

// Write access - org admin only (departments:create/update/delete permissions)
router.post('/', hasPermission('departments:create'), validate(createDepartmentSchema), createDepartment);
router.put('/:id', hasPermission('departments:update'), validate(updateDepartmentSchema), updateDepartment);
router.delete('/:id', hasPermission('departments:delete'), deleteDepartment);

export default router;
