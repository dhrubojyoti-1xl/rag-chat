import api from './api.js';

const folderService = {
  getAll: (params) => api.get('/folders', { params }),
  getById: (id) => api.get(`/folders/${id}`),
  create: (data) => api.post('/folders', data),
  update: (id, data) => api.put(`/folders/${id}`, data),
  delete: (id) => api.delete(`/folders/${id}`),
  getTree: () => api.get('/folders/tree'),
  // Secure Folders (Phase 1): read / replace a folder's access list.
  getAccess: (id) => api.get(`/folders/${id}/access`),
  setAccess: (id, data) => api.put(`/folders/${id}/access`, data),
  // TODO: Implement remaining endpoints
};

export default folderService;
