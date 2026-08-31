import api from './api.js';

const orgSettingsService = {
  getAll: () => api.get('/org-settings'),
  get: (key) => api.get(`/org-settings/${key}`),
  updateAll: (data) => api.put('/org-settings', data),
  update: (key, value) => api.put(`/org-settings/${key}`, { value }),
  generateSecureLink: (data) => api.post('/org-settings/secure-links', data),
  getSecureLinks: () => api.get('/org-settings/secure-links/list'),
  revokeSecureLink: (id) => api.delete(`/org-settings/secure-links/${id}`),
};

export default orgSettingsService;
