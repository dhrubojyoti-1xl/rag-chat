import api from './api.js';

const documentService = {
  getAll: (params) => api.get('/documents', { params }),
  getById: (id, options) => api.get(`/documents/${id}`, options),
  upload: (formData) =>
    api.post('/documents', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id, data) => api.put(`/documents/${id}`, data),
  // Secure Documents (Phase 2): read / replace a document's access list.
  getAccess: (id) => api.get(`/documents/${id}/access`),
  setAccess: (id, data) => api.put(`/documents/${id}/access`, data),
  // OnlyOffice: is Office editing configured? + the editor config for a document.
  getOfficeStatus: () => api.get('/documents/office-status'),
  getOfficeConfig: (id, opts = {}) =>
    api.get(`/documents/${id}/office-config`, {
      params: {
        ...(opts.view ? { mode: 'view' } : {}),
        ...(opts.version ? { version: opts.version } : {}),
      },
    }),
  // Controlled Delete: a reason is required and recorded in the audit log.
  delete: (id, reason) => api.delete(`/documents/${id}`, { data: { reason } }),
  restore: (id) => api.patch(`/documents/${id}/restore`),
  // Controlled Delete: permanent deletion also requires a reason (audit + admin alert).
  permanentDelete: (id, reason) => api.delete(`/documents/${id}/permanent`, { data: { reason } }),
  // Bulk operations — one shared reason, one summary admin alert. Returns
  // { succeeded, failed, total } so the UI can report partial results.
  bulkDelete: (ids, reason) => api.post('/documents/bulk/delete', { ids, reason }),
  bulkRestore: (ids) => api.post('/documents/bulk/restore', { ids }),
  bulkPermanentDelete: (ids, reason) => api.post('/documents/bulk/permanent', { ids, reason }),
  download: (id) => api.get(`/documents/${id}/download`, { responseType: 'blob' }),
  // Inline stream through the backend (watermarked when enabled) — use this for
  // previewing so security settings actually apply, unlike the raw S3 URL.
  view: (id) => api.get(`/documents/${id}/view`, { responseType: 'blob' }),
  getUrl: (id) => api.get(`/documents/${id}/url`),
  getVersions: (id) => api.get(`/versions/document/${id}`),
  downloadVersion: (versionId) => api.get(`/versions/${versionId}/download`, { responseType: 'blob' }),
  getVersionUrl: (versionId) => api.get(`/versions/${versionId}/url`),
  deleteVersion: (versionId) => api.delete(`/versions/${versionId}`),
  uploadVersion: (id, formData) =>
    api.post(`/versions/document/${id}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getExpiring: (params) => api.get('/documents/expiring', { params }),
  renew: (id, data) => api.post(`/documents/${id}/renew`, data),
  share: (id, data) => api.post(`/documents/${id}/share`, data),
  getShared: () => api.get('/documents/shared'),
  addComment: (id, data) => api.post(`/comments/document/${id}`, data),
  getComments: (id) => api.get(`/comments/document/${id}`),
  getSecuritySettings: () => api.get('/documents/security-settings'),
  // TODO: Implement remaining endpoints
  getByIdAdmin: (id) => api.get(`/documents/${id}/admin`),
};

export default documentService;
