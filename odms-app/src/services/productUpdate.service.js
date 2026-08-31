import api from './api.js';

// ─── Master Admin ───────────────────────────────────────────────────────────

export const listUpdatesForAdmin = (params) => api.get('/superadmin/updates', { params });
export const createUpdate = (payload) => api.post('/superadmin/updates', payload);
export const updateUpdate = (id, payload) => api.patch(`/superadmin/updates/${id}`, payload);
export const deleteUpdate = (id) => api.delete(`/superadmin/updates/${id}`);

// ─── Everyone ───────────────────────────────────────────────────────────────

export const listUpdates = (params) => api.get('/updates', { params });
export const getUnseenUpdateCount = () => api.get('/updates/unseen-count');
export const markUpdatesSeen = () => api.post('/updates/mark-seen');
