import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import {
  listProviders,
  createProvider,
  updateProvider,
  deleteProvider,
  verifyProvider,
} from '../controllers/emailProvider.controller.js';

/**
 * Outbound email providers — Master Admin only. These hold sending credentials
 * for the whole platform, so the RBAC pair here is the real gate.
 */
const router = Router();
router.use(authenticate, isSuperAdmin);

router.get('/', listProviders);
router.post('/', createProvider);
router.patch('/:id', updateProvider);
router.delete('/:id', deleteProvider);
router.post('/:id/verify', verifyProvider);

export default router;
