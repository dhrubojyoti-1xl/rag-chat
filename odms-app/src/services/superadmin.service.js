import api from './api.js';

const superadminService = {
  // ─── Legacy / existing ────────────────────────────────────────────────
  getOrgList: () => api.get('/superadmin/org-list'),
  getRolesList: () => api.get('/superadmin/roles-list'),
  getAllUsers: (params) => api.get('/superadmin/users', { params }),
  getAllDocuments: (params) => api.get('/superadmin/documents', { params }),
  getAllAuditLogs: (params) => api.get('/superadmin/audit-logs', { params }),

  // ─── Revenue Dashboard ────────────────────────────────────────────────
  getRevenueDashboard: () => api.get('/superadmin/revenue'),

  // ─── Invoices (platform-wide) ─────────────────────────────────────────
  getInvoices: (params) => api.get('/superadmin/invoices', { params }),
  getInvoice: (id) => api.get(`/superadmin/invoices/${id}`),
  exportInvoices: (params) => api.get('/superadmin/invoices/export', { params, responseType: 'blob' }),

  // ─── All Users Across Orgs ────────────────────────────────────────────
  getAllUsersAcrossOrgs: (params) => api.get('/superadmin/users', { params }),
  setUserStatus: (userId, status) =>
    api.patch(`/superadmin/users/${userId}/status`, { status }),

  // ─── Subscriptions ────────────────────────────────────────────────────
  getAllSubscriptions: (params) => api.get('/superadmin/subscriptions', { params }),
  manuallyActivatePlan: (orgId, data) => api.post(`/superadmin/subscriptions/${orgId}/activate`, data),

  // ─── Trial Management ─────────────────────────────────────────────────
  getTrialOrgs: () => api.get('/superadmin/trials'),
  extendTrial: (orgId, days) => api.post(`/superadmin/trials/${orgId}/extend`, { days }),
  convertTrialToPaid: (orgId, data) => api.post(`/superadmin/trials/${orgId}/convert`, data),

  // ─── Broadcast ────────────────────────────────────────────────────────
  sendBroadcast: (data) => api.post('/superadmin/broadcast', data),

  // ─── Platform Audit Logs ──────────────────────────────────────────────
  getPlatformAuditLogs: (params) => api.get('/superadmin/audit-logs', { params }),

  // ─── System Settings ──────────────────────────────────────────────────
  getSystemSettings: () => api.get('/superadmin/settings'),
  updateSystemSettings: (data) => api.put('/superadmin/settings', data),

  // ─── SMTP (Email delivery) ────────────────────────────────────────────
  getSmtpSettings: () => api.get('/superadmin/smtp'),
  updateSmtpSettings: (data) => api.put('/superadmin/smtp', data),
  testSmtp: (to) => api.post('/superadmin/smtp/test', { to }),

  // ─── Usage Report (scheduled email) ───────────────────────────────────
  getUsageReportSettings: () => api.get('/superadmin/usage-report'),
  updateUsageReportSettings: (data) => api.put('/superadmin/usage-report', data),
  runUsageReport: () => api.post('/superadmin/usage-report/run'),

  // ─── Activity Reminders (nudge role-owners) ───────────────────────────
  getActivityReminderSettings: () => api.get('/superadmin/activity-reminders'),
  updateActivityReminderSettings: (data) => api.put('/superadmin/activity-reminders', data),
  runActivityReminders: () => api.post('/superadmin/activity-reminders/run'),

  // ─── Inactivity Reminders (nudge dormant users) ───────────────────────
  getInactivityReminderSettings: () => api.get('/superadmin/inactivity-reminders'),
  updateInactivityReminderSettings: (data) => api.put('/superadmin/inactivity-reminders', data),
  runInactivityReminders: () => api.post('/superadmin/inactivity-reminders/run'),

  // ─── Email Logs ───────────────────────────────────────────────────────
  getEmailLogs: (params) => api.get('/superadmin/email-logs', { params }),
  getEmailLogStats: () => api.get('/superadmin/email-logs/stats'),
  exportEmailLogs: (params) =>
    api.get('/superadmin/email-logs/export', { params, responseType: 'blob' }),

  // ─── Country-wise Packages ────────────────────────────────────────────
  getCountryPackages: () => api.get('/superadmin/country-packages'),
  upsertCountryPackage: (data) => api.put('/superadmin/country-packages', data),
  deleteCountryPackage: (code) => api.delete(`/superadmin/country-packages/${code}`),
  setOrgCountry: (orgId, country) => api.put(`/superadmin/orgs/${orgId}/country`, { country }),

  // ─── Org Management Enhancements ─────────────────────────────────────
  suspendOrg: (orgId) => api.post(`/superadmin/orgs/${orgId}/suspend`),
  reactivateOrg: (orgId) => api.post(`/superadmin/orgs/${orgId}/reactivate`),
  changeOrgPlan: (orgId, data) => api.post(`/superadmin/orgs/${orgId}/change-plan`, data),
  extendOrgTrial: (orgId, days) => api.post(`/superadmin/orgs/${orgId}/extend-trial`, { days }),

  // ─── Plan Management ──────────────────────────────────────────────────
  getAdminPlans: () => api.get('/superadmin/plans'),
  createPlan: (data) => api.post('/superadmin/plans', data),
  updatePlan: (key, data) => api.put(`/superadmin/plans/${key}`, data),
  deletePlan: (key) => api.delete(`/superadmin/plans/${key}`),

  // ─── Org Detail (source-aware) ────────────────────────────────────────
  getOrgDetail: (orgId) => api.get(`/superadmin/orgs/${orgId}`),
  getOrgUsers: (orgId, params) => api.get(`/superadmin/orgs/${orgId}/users`, { params }),
  getOrgDocuments: (orgId, params) => api.get(`/superadmin/orgs/${orgId}/documents`, { params }),

  // ─── Impersonation (read-only "view as user") ─────────────────────────
  impersonateUser: (userId) => api.post(`/superadmin/impersonate/${userId}`),
  endImpersonation: (userId) => api.post(`/superadmin/impersonate/${userId}/end`),

  // ─── Visitor Logs (page visits / navigation / sessions) ───────────────
  getVisitorLogs: (params) => api.get('/superadmin/visitor-logs', { params }),
  getVisitorLogStats: (params) => api.get('/superadmin/visitor-logs/stats', { params }),
  getVisitorPageAnalytics: (params) =>
    api.get('/superadmin/visitor-logs/page-analytics', { params }),
  getVisitorSession: (sessionId) =>
    api.get(`/superadmin/visitor-logs/sessions/${sessionId}`),
  exportVisitorLogs: (params) =>
    api.get('/superadmin/visitor-logs/export', { params, responseType: 'blob' }),

  // ─── Contact Messages ─────────────────────────────────────────────────
  getContactMessages: (params) => api.get('/superadmin/contact-messages', { params }),
  markContactRead: (id) => api.patch(`/superadmin/contact-messages/${id}/read`),
  deleteContactMessage: (id) => api.delete(`/superadmin/contact-messages/${id}`),
};

export default superadminService;
