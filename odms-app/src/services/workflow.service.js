import api from './api.js';

const workflowService = {
  create: (data) => api.post('/workflows', data),
  getAll: (params) => api.get('/workflows', { params }),
  getById: (id) => api.get(`/workflows/${id}`),
  approve: (id, data) => api.put(`/workflows/${id}/approve`, data),
  reject: (id, data) => api.put(`/workflows/${id}/reject`, data),
  cancel: (id) => api.put(`/workflows/${id}/cancel`),
  getMyApprovals: (params) => api.get('/workflows/my-approvals', { params }),
};

export default workflowService;
