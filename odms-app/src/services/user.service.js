import api from './api.js';

const userService = {
  getAll: (params) => api.get('/users', { params }),
  // Minimal org directory (names + roles) for access-restriction pickers — usable
  // by any authenticated user, unlike getAll which needs users:read.
  getDirectory: () => api.get('/users/directory'),
  getById: (id) => api.get(`/users/${id}`),
  create: (data) => api.post('/users', data),
  // Bulk import: validate parsed rows (dry-run), then create them.
  bulkPreview: (rows) => api.post('/users/bulk/preview', { rows }),
  bulkCreate: (rows) => api.post('/users/bulk', { rows }),
  // Bulk activate / deactivate — status is 'active' | 'inactive'.
  bulkSetStatus: (ids, status) => api.post('/users/bulk/status', { ids, status }),
  // Bulk hard-delete (irreversible). Actor + org_admin are skipped server-side.
  bulkDelete: (ids) => api.post('/users/bulk/delete', { ids }),
  update: (id, data) => api.put(`/users/${id}`, data),
  delete: (id) => api.delete(`/users/${id}`),
  resendCredentials: (id) => api.post(`/users/${id}/resend-credentials`),
  // Enable/disable 2FA for a specific user (Org Admin).
  set2fa: (id, enabled) => api.patch(`/users/${id}/2fa`, { enabled }),
  updateProfile: (data) => api.put('/users/profile', data),
  changePassword: (data) => api.put('/users/change-password', data),
  updateAvatar: (formData) =>
    api.put('/users/avatar', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getRoles: () => api.get('/roles'),
  getDepartments: () => api.get('/departments'),
};

export default userService;
