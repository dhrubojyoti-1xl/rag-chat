import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import {
  getSettings,
  getSetting,
  updateSettings,
  updateSetting,
  generateSecureLink,
  getSecureLinks,
  revokeSecureLink,
  updateSecureLink,
} from '../controllers/orgSettings.controller.js';

const router = Router();

// Gated by the granular settings:* permissions (hasPermission auto-grants
// org_admin & super_admin) so any role granted them can manage settings.
router.use(authenticate);

// Secure link management — MUST be before /:key to avoid catch-all conflict
router.post('/secure-links', hasPermission('settings:update'), generateSecureLink);
router.get('/secure-links/list', hasPermission('settings:read'), getSecureLinks);
router.delete('/secure-links/:id', hasPermission('settings:update'), revokeSecureLink);

// Get all settings
router.get('/', hasPermission('settings:read'), getSettings);

// Update multiple settings at once
router.put('/', hasPermission('settings:update'), updateSettings);

// Get a specific setting by key (catch-all — must be last)
router.get('/:key', hasPermission('settings:read'), getSetting);

router.put('/secure-links/:id', hasPermission('settings:update'), updateSecureLink);

router.put('/:key', hasPermission('settings:update'), updateSetting);

export default router;
