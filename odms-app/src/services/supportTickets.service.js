import api from './api.js';

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

// Build a multipart body carrying the given fields + attachment files (sent as
// the `attachments` field, matching the multer array on the backend).
const withFiles = (fields, files) => {
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v !== undefined && v !== null) fd.append(k, v);
  });
  (files || []).forEach((f) => fd.append('attachments', f));
  return fd;
};

const supportTicketsService = {
  // ─── ORG SIDE (org admin) ──────────────────────────────────────────────
  getOrgTickets: (params) => api.get('/support-tickets', { params }),
  // data: { subject, description, category, priority, files?: File[] }
  createTicket: ({ files, ...fields }) =>
    api.post('/support-tickets', withFiles(fields, files), MULTIPART),
  getOrgTicket: (id) => api.get(`/support-tickets/${id}`),
  replyOrgTicket: (id, message, files) =>
    api.post(`/support-tickets/${id}/replies`, withFiles({ message }, files), MULTIPART),

  // ─── MASTER ADMIN SIDE (super admin) ───────────────────────────────────
  getAllTickets: (params) => api.get('/superadmin/support-tickets', { params }),
  getTicket: (id) => api.get(`/superadmin/support-tickets/${id}`),
  replyTicket: (id, message, files) =>
    api.post(`/superadmin/support-tickets/${id}/replies`, withFiles({ message }, files), MULTIPART),
  updateStatus: (id, status) => api.patch(`/superadmin/support-tickets/${id}/status`, { status }),
  deleteTicket: (id) => api.delete(`/superadmin/support-tickets/${id}`),
};

export default supportTicketsService;
