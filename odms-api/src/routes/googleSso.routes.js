import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import {
  getSettings,
  updateSettings,
  startAuth,
  callback,
  exchange,
} from '../controllers/googleSso.controller.js';

/**
 * Configuration — Super Admin only.
 *
 * This middleware pair is the ACTUAL access control for Google SSO. Hiding the
 * menu entry in the frontend is cosmetic; this is what stops an org admin who
 * types the URL or curls the endpoint.
 */
export const googleSsoAdminRouter = Router();
googleSsoAdminRouter.use(authenticate, isSuperAdmin);
googleSsoAdminRouter.get('/', getSettings);
googleSsoAdminRouter.put('/', updateSettings);

/**
 * The OAuth flow itself — necessarily unauthenticated: the whole point is that
 * the user has no session yet. `exchange` is what mints one, and it only
 * accepts a 60-second token this server signed moments earlier.
 */
export const googleAuthRouter = Router();
googleAuthRouter.get('/', startAuth);
googleAuthRouter.get('/callback', callback);
googleAuthRouter.post('/exchange', exchange);
