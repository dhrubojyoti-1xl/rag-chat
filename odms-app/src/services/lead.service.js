import api from './api.js';

// ─── Leads ──────────────────────────────────────────────────────────────────

export const listLeads = (params) => api.get('/superadmin/leads', { params });
export const getLeadStats = () => api.get('/superadmin/leads/stats');
export const updateLead = (id, payload) => api.patch(`/superadmin/leads/${id}`, payload);
export const deleteLead = (id) => api.delete(`/superadmin/leads/${id}`);

// ─── Connectors ─────────────────────────────────────────────────────────────

export const listConnectors = () => api.get('/superadmin/leads/connectors/list');
export const createConnector = (payload) => api.post('/superadmin/leads/connectors', payload);
export const updateConnector = (id, payload) => api.patch(`/superadmin/leads/connectors/${id}`, payload);
export const deleteConnector = (id) => api.delete(`/superadmin/leads/connectors/${id}`);
