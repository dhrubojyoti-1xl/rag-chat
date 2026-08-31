import api from './api.js';

const auditService = {
  getLogs: (params) => api.get('/audit-logs', { params }),
};

export default auditService;
