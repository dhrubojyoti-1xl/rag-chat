import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import { uploadTicketAttachments } from '../middleware/upload.middleware.js';
import {
  getAllUsers,
  getAllDocuments,
  getAllAuditLogs,
  getOrgList,
  getRolesList,
  getRevenueDashboard,
  getInvoices,
  getInvoiceById,
  exportInvoices,
  getAllUsersAcrossOrgs,
  setUserStatus,
  getAllSubscriptions,
  manuallyActivatePlan,
  getTrialOrgs,
  extendTrial,
  convertTrialToPaid,
  sendBroadcast,
  getPlatformAuditLogs,
  getSystemSettings,
  updateSystemSettings,
  suspendOrg,
  reactivateOrg,
  changeOrgPlan,
  extendOrgTrial,
  getAdminPlans,
  updatePlan,
  createPlan,
  deletePlan,
  getOrgDetail,
  getOrgUsers,
  getOrgDocuments,
  impersonateUser,
  endImpersonation,
  getSmtpSettings,
  updateSmtpSettings,
  testSmtp,
  getUsageReportSettings,
  updateUsageReportSettings,
  runUsageReport,
  getActivityReminderSettings,
  updateActivityReminderSettings,
  runActivityReminders,
  getInactivityReminderSettings,
  updateInactivityReminderSettings,
  runInactivityReminders,
  getCountryPackages,
  upsertCountryPackage,
  deleteCountryPackage,
  setOrgCountry,
  getEmailLogs,
  getEmailLogStats,
  exportEmailLogs,
} from '../controllers/superadmin.controller.js';
import {
  getVisitorLogs,
  getVisitorLogStats,
  getVisitorPageAnalytics,
  getVisitorSession,
  exportVisitorLogs,
} from '../controllers/visitorLog.controller.js';
import {
  getAllCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
} from '../controllers/coupon.controller.js';
import {
  listContactMessages,
  markContactRead,
  deleteContactMessage,
} from '../controllers/contact.controller.js';
import {
  listAllTickets,
  getTicket,
  addMasterReply,
  updateTicketStatus,
  deleteTicket,
} from '../controllers/supportTicket.controller.js';

const router = Router();

// All super admin routes require super admin access
router.use(authenticate, isSuperAdmin);

// ─── Legacy endpoints (kept for backward compat) ──────────────────────────
router.get('/org-list', getOrgList);
router.get('/roles-list', getRolesList);
router.get('/documents', getAllDocuments);

// ─── All Users (also replaces legacy /users) ──────────────────────────────
router.get('/users', getAllUsersAcrossOrgs);
router.patch('/users/:userId/status', setUserStatus);

// ─── Revenue Dashboard ─────────────────────────────────────────────────────
router.get('/revenue', getRevenueDashboard);

// Invoices (platform-wide). `/export` MUST be declared before `/:id`.
router.get('/invoices/export', exportInvoices);
router.get('/invoices', getInvoices);
router.get('/invoices/:id', getInvoiceById);

// ─── Subscriptions ─────────────────────────────────────────────────────────
router.get('/subscriptions', getAllSubscriptions);
router.post('/subscriptions/:orgId/activate', manuallyActivatePlan);

// ─── Trial Management ──────────────────────────────────────────────────────
router.get('/trials', getTrialOrgs);
router.post('/trials/:orgId/extend', extendTrial);
router.post('/trials/:orgId/convert', convertTrialToPaid);

// ─── Broadcast ─────────────────────────────────────────────────────────────
router.post('/broadcast', sendBroadcast);

// ─── Platform Audit Logs ───────────────────────────────────────────────────
router.get('/audit-logs', getPlatformAuditLogs);

// ─── System Settings ───────────────────────────────────────────────────────
router.get('/settings', getSystemSettings);
router.put('/settings', updateSystemSettings);

// ─── Org Management Enhancements ──────────────────────────────────────────
router.get('/orgs/:orgId', getOrgDetail);
router.get('/orgs/:orgId/users', getOrgUsers);
router.get('/orgs/:orgId/documents', getOrgDocuments);
router.post('/orgs/:orgId/suspend', suspendOrg);
router.post('/orgs/:orgId/reactivate', reactivateOrg);
router.post('/orgs/:orgId/change-plan', changeOrgPlan);
router.post('/orgs/:orgId/extend-trial', extendOrgTrial);

// ─── Impersonation (read-only "view as user") ─────────────────────────────
router.post('/impersonate/:userId', impersonateUser);
router.post('/impersonate/:userId/end', endImpersonation);

// ─── SMTP (Email delivery) ─────────────────────────────────────────────────
router.get('/smtp', getSmtpSettings);
router.put('/smtp', updateSmtpSettings);
router.post('/smtp/test', testSmtp);

// ─── Usage Report (scheduled email) ────────────────────────────────────────
router.get('/usage-report', getUsageReportSettings);
router.put('/usage-report', updateUsageReportSettings);
router.post('/usage-report/run', runUsageReport);

// ─── Activity Reminders (nudge role-owners) ────────────────────────────────
router.get('/activity-reminders', getActivityReminderSettings);
router.put('/activity-reminders', updateActivityReminderSettings);
router.post('/activity-reminders/run', runActivityReminders);

// ─── Inactivity Reminders (nudge dormant users + alert admin) ──────────────
router.get('/inactivity-reminders', getInactivityReminderSettings);
router.put('/inactivity-reminders', updateInactivityReminderSettings);
router.post('/inactivity-reminders/run', runInactivityReminders);

// ─── Country-wise Packages ─────────────────────────────────────────────────
// ─── Email Logs ────────────────────────────────────────────────────────────
router.get('/email-logs', getEmailLogs);
router.get('/email-logs/stats', getEmailLogStats);
router.get('/email-logs/export', exportEmailLogs);

router.get('/country-packages', getCountryPackages);
router.put('/country-packages', upsertCountryPackage);
router.delete('/country-packages/:code', deleteCountryPackage);
router.put('/orgs/:orgId/country', setOrgCountry);

// ─── Plan Management ───────────────────────────────────────────────────────
router.get('/plans', getAdminPlans);
router.post('/plans', createPlan);
router.put('/plans/:key', updatePlan);
router.delete('/plans/:key', deletePlan);

// ─── Visitor Logs (page visits / navigation / sessions — super admin only) ──
// Export route is declared before the parameterised session route so '/export'
// is never swallowed as a :sessionId.
router.get('/visitor-logs', getVisitorLogs);
router.get('/visitor-logs/stats', getVisitorLogStats);
router.get('/visitor-logs/page-analytics', getVisitorPageAnalytics);
router.get('/visitor-logs/export', exportVisitorLogs);
router.get('/visitor-logs/sessions/:sessionId', getVisitorSession);

// ─── Contact Messages ──────────────────────────────────────────────────────
router.get('/contact-messages', listContactMessages);
router.patch('/contact-messages/:id/read', markContactRead);
router.delete('/contact-messages/:id', deleteContactMessage);

// ─── Support Tickets (cross-org — master admin responds) ───────────────────
router.get('/support-tickets', listAllTickets);
router.get('/support-tickets/:id', getTicket);
router.post('/support-tickets/:id/replies', uploadTicketAttachments, addMasterReply);
router.patch('/support-tickets/:id/status', updateTicketStatus);
router.delete('/support-tickets/:id', deleteTicket);

// ─── Coupon Management ─────────────────────────────────────────────────────
router.get('/coupons', getAllCoupons);
router.post('/coupons', createCoupon);
router.put('/coupons/:code', updateCoupon);
router.delete('/coupons/:code', deleteCoupon);

export default router;
