import api from './api.js';

// Employee-facing.
export const getHandbook = () => api.get('/handbook');
export const acknowledgeItem = (policyId) => api.post(`/handbook/${policyId}/acknowledge`);

// HR/admin management.
export const setHandbookPlacement = (policyId, { section, order }) =>
  api.put(`/handbook/${policyId}/placement`, { section, order });
export const getHandbookReport = () => api.get('/handbook/report');

export default { getHandbook, acknowledgeItem, setHandbookPlacement, getHandbookReport };
