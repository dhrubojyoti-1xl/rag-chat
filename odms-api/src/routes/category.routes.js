import { Router } from 'express';
import {
  createCategory,
  getAllCategories,
  getCategoryById,
  updateCategory,
  deleteCategory,
} from '../controllers/category.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createCategorySchema, updateCategorySchema } from '../validations/category.validation.js';

const router = Router();

// All category routes require authentication
router.use(authenticate);

// Read access - all authenticated org users can read categories
router.get('/', getAllCategories);
router.get('/:id', getCategoryById);

// Write access - requires specific permissions (reuse folders permissions for categories)
router.post('/', hasPermission('folders:create'), validate(createCategorySchema), createCategory);
router.put('/:id', hasPermission('folders:update'), validate(updateCategorySchema), updateCategory);
router.delete('/:id', hasPermission('folders:delete'), deleteCategory);

export default router;
