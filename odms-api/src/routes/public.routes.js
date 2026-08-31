import { Router } from 'express';
import {
  registerOrganization,
  checkAvailability,
  verifyEmail,
  getPublicPlans,
  getSystemStatus,
} from '../controllers/public.controller.js';
import { validateCoupon } from '../controllers/coupon.controller.js';
import { submitContact } from '../controllers/contact.controller.js';
import validate from '../middleware/validate.middleware.js';
import { registerOrgSchema } from '../validations/organization.validation.js';

const router = Router();

router.post('/register', validate(registerOrgSchema), registerOrganization);
router.post('/check-availability', checkAvailability);
router.get('/verify-email', verifyEmail);
router.get('/plans', getPublicPlans);

// System status — used by the frontend MaintenanceGate. Whitelisted by the
// maintenance middleware via the /public/ path prefix, so it keeps returning
// 200 even while maintenance is active. Must stay cheap (it's polled).
router.get('/system-status', getSystemStatus);

// Coupon validation — no auth required (called during checkout)
router.post('/coupons/validate', validateCoupon);

// Contact form submission — from the marketing website (no auth)
router.post('/contact', submitContact);

export default router;
