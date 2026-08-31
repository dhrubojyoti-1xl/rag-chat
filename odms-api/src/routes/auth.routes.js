import { Router } from 'express';
import {
  login,
  verify2FA,
  setup2FA,
  confirm2FASetup,
  refreshToken,
  switchOrg,
  getMe,
  updateProfile,
  forgotPassword,
  resetPassword,
  changePassword,
  verifyCurrentPassword,
  logout,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.middleware.js';
import {
  loginSchema,
  verify2faSchema,
  setup2faSchema,
  confirm2faSchema,
  refreshTokenSchema,
  switchOrgSchema,
  updateProfileSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from '../validations/auth.validation.js';

const router = Router();

router.post('/login', validate(loginSchema), login);
router.post('/verify-2fa', validate(verify2faSchema), verify2FA);
router.post('/setup-2fa', validate(setup2faSchema), setup2FA);
router.post('/confirm-2fa-setup', validate(confirm2faSchema), confirm2FASetup);
router.post('/refresh', validate(refreshTokenSchema), refreshToken);
router.post('/switch-org', authenticate, validate(switchOrgSchema), switchOrg);
router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);
router.get('/me', authenticate, getMe);
router.put('/profile', authenticate, validate(updateProfileSchema), updateProfile);
router.put('/change-password', authenticate, validate(changePasswordSchema), changePassword);
// Lightweight "is my current password correct?" endpoint — drives the inline
// validation on the Profile page so the user gets feedback BEFORE having to
// also fix the New Password to a policy-compliant value just to find out.
router.post('/verify-current-password', authenticate, verifyCurrentPassword);
router.post('/logout', authenticate, logout);

export default router;
