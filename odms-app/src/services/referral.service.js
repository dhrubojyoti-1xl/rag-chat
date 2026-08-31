import api from './api.js';

// ─── Master Admin ───────────────────────────────────────────────────────────

export const getPlatformReferrals = (status) =>
  api.get('/superadmin/referrals', { params: status && status !== 'all' ? { status } : {} });

export const updateReferralConfig = (payload) =>
  api.put('/superadmin/referrals/config', payload);

export const voidReferral = (id, reason) =>
  api.patch(`/superadmin/referrals/${id}/void`, { reason });

// ─── Organisation ───────────────────────────────────────────────────────────

export const getMyReferrals = () => api.get('/referrals/me');
