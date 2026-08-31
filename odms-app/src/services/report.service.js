import api from './api.js';

const reportService = {
  getDocumentUsage: (params) => api.get('/reports/document-usage', { params }),
  getExpiryReport: (params) => api.get('/reports/expiry', { params }),
  getStorageUsage: (params) => api.get('/reports/storage', { params }),
  getAuditLogs: (params) => api.get('/reports/audit-logs', { params }),
  getDashboardStats: () => api.get('/reports/dashboard'),
  exportReport: (type, params) =>
    api.get(`/reports/export/${type}`, { params, responseType: 'blob' }),
};

export default reportService;
