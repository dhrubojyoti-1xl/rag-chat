import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import {
  listForAdmin,
  createUpdate,
  updateUpdate,
  deleteUpdate,
  listForUser,
  getUnseenCount,
  markSeen,
} from '../controllers/productUpdate.controller.js';

/**
 * Managing the changelog — Master Admin only. This RBAC pair is the real gate;
 * hiding the menu entry in the frontend is cosmetic.
 */
export const productUpdateAdminRouter = Router();
productUpdateAdminRouter.use(authenticate, isSuperAdmin);
productUpdateAdminRouter.get('/', listForAdmin);
productUpdateAdminRouter.post('/', createUpdate);
productUpdateAdminRouter.patch('/:id', updateUpdate);
productUpdateAdminRouter.delete('/:id', deleteUpdate);

/**
 * Reading the changelog — any signed-in user. Published entries only; drafts
 * never leave the admin router.
 */
export const productUpdateUserRouter = Router();
productUpdateUserRouter.use(authenticate);
productUpdateUserRouter.get('/', listForUser);
productUpdateUserRouter.get('/unseen-count', getUnseenCount);
productUpdateUserRouter.post('/mark-seen', markSeen);
