import api from './api.js';

const dashboardService = {
  getOrgDashboard: (params = {}) => api.get('/dashboard', { params }),
  getPlatformDashboard: () => api.get('/dashboard/platform'),
};

export default dashboardService;
