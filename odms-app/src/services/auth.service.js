import api from './api.js';

const authService = {
  login: (data) => api.post('/auth/login', data),
  verify2FA: (data) => api.post('/auth/verify-2fa', data),
  setup2FA: (data) => api.post('/auth/setup-2fa', data),
  confirm2FASetup: (data) => api.post('/auth/confirm-2fa-setup', data),
  refresh: (refreshToken) => api.post('/auth/refresh', { refreshToken }),
  // Company switcher — move the session into another company the user belongs to.
  switchOrg: (orgId) => api.post('/auth/switch-org', { orgId }),
  getMe: () => api.get('/auth/me'),
  logout: () => api.post('/auth/logout'),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (data) => api.post('/auth/reset-password', data),
};

export default authService;
