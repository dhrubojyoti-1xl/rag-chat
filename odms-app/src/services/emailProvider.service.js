import api from './api.js';

export const listEmailProviders = () => api.get('/superadmin/email-providers');
export const createEmailProvider = (payload) => api.post('/superadmin/email-providers', payload);
export const updateEmailProvider = (id, payload) => api.patch(`/superadmin/email-providers/${id}`, payload);
export const deleteEmailProvider = (id) => api.delete(`/superadmin/email-providers/${id}`);
export const verifyEmailProvider = (id) => api.post(`/superadmin/email-providers/${id}/verify`);
