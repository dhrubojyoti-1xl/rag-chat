import api from './api.js';

const organizationService = {
  // Uses the shared axios instance whose global paramsSerializer percent-
  // encodes `+` as %2B (server decodes back to `+`). Same path as All Users
  // and Subscriptions search — one consistent mechanism.
  getAll: (params) => api.get('/organizations', { params }),
  getById: (id) => api.get(`/organizations/${id}`),
  create: (data) => api.post('/organizations', data),
  update: (id, data) => api.put(`/organizations/${id}`, data),
  suspend: (id) => api.post(`/organizations/${id}/suspend`),
  activate: (id) => api.post(`/organizations/${id}/activate`),
  delete: (id) => api.delete(`/organizations/${id}`),
  resetPassword: (id) => api.post(`/organizations/${id}/reset-password`),
  getSettings: () => api.get('/organizations/settings'),
  updateSettings: (data) => api.put('/organizations/settings', data),
  getStats: (id) => api.get(`/organizations/${id}/stats`),
};

export default organizationService;
