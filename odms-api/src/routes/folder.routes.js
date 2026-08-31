import { Router } from 'express';
import {
  createFolder,
  getAllFolders,
  getFolderById,
  updateFolder,
  deleteFolder,
  getFolderAccess,
  setFolderAccess,
} from '../controllers/folder.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createFolderSchema, updateFolderSchema } from '../validations/folder.validation.js';

const router = Router();

// All folder routes require authentication
router.use(authenticate);

// Read access - all org users with folders:read permission
router.get('/', hasPermission('folders:read'), getAllFolders);
router.get('/:id', hasPermission('folders:read'), getFolderById);

// Write access.
// Create still requires the dedicated folders:create permission.
// Edit / delete use folders:read as a coarse gate so a folder's CREATOR (who
// may only hold folders:read/create) can reach the handler; the folder service
// then enforces the real rule — creator, org/super admin, or a role explicitly
// granted folders:update / folders:delete. This fixes the reported issue where
// an employee could create a folder but not edit or delete the folder they made,
// while keeping the separate Edit/Delete Folder permissions meaningful.
router.post('/', hasPermission('folders:create'), validate(createFolderSchema), createFolder);
router.put('/:id', hasPermission('folders:read'), validate(updateFolderSchema), updateFolder);
router.delete('/:id', hasPermission('folders:read'), deleteFolder);

// Secure Folders (Phase 1): read / replace a folder's access list. Coarse
// folders:read gate to reach the handler; setFolderAccess then enforces the
// real manage rule (creator, org/super admin, or folders:update) in the service.
router.get('/:id/access', hasPermission('folders:read'), getFolderAccess);
router.put('/:id/access', hasPermission('folders:read'), setFolderAccess);

export default router;
