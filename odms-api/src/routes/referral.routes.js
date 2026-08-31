import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import {
  getPlatformReferrals,
  updateReferralConfig,
  voidReferral,
  getMyReferrals,
} from '../controllers/referral.controller.js';

/**
 * Programme administration — Master Admin only.
 *
 * This middleware pair is the real access control: it decides who can set the
 * bonus that hands out free subscription time. Hiding the menu item in the
 * frontend is cosmetic.
 */
export const referralAdminRouter = Router();
referralAdminRouter.use(authenticate, isSuperAdmin);
referralAdminRouter.get('/', getPlatformReferrals);
referralAdminRouter.put('/config', updateReferralConfig);
referralAdminRouter.patch('/:id/void', voidReferral);

/**
 * An organisation's own link + history. Any authenticated member of the org can
 * read it — the referral link isn't a secret, it's meant to be shared.
 * Scoped to req.user.orgId, so no org can read another's referrals.
 */
export const referralOrgRouter = Router();
referralOrgRouter.use(authenticate);
referralOrgRouter.get('/me', getMyReferrals);
