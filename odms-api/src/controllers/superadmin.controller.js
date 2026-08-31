import superadminService from '../services/superadmin.service.js';
import emailService from '../services/email.service.js';
import planService from '../services/plan.service.js';
import authService from '../services/auth.service.js';
import smtpService from '../services/smtp.service.js';
import usageReportConfigService from '../services/usageReportConfig.service.js';
import activityReminderService from '../services/activityReminder.service.js';
import inactivityReminderService from '../services/inactivityReminder.service.js';
import countryPackageService from '../services/countryPackage.service.js';
import emailLogService from '../services/emailLog.service.js';
import invoiceService from '../services/invoice.service.js';
import prisma from '../config/database.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import { getClientIp } from '../middleware/audit.middleware.js';
import { formatExportDate } from '../utils/helpers.js';

// ─── Existing Endpoints ────────────────────────────────────────────────────

export const getAllUsers = catchAsync(async (req, res) => {
  const { page, limit, search, orgId, status, role } = req.query;
  const result = await superadminService.getAllUsers({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    orgId,
    status,
    role,
  });
  res.json(new ApiResponse(200, result, 'All users retrieved'));
});

export const getAllDocuments = catchAsync(async (req, res) => {
  const { page, limit, search, orgId, status } = req.query;
  const result = await superadminService.getAllDocuments({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    orgId,
    status,
  });
  res.json(new ApiResponse(200, result, 'All documents retrieved'));
});

export const getAllAuditLogs = catchAsync(async (req, res) => {
  const { page, limit, search, orgId, action } = req.query;
  const result = await superadminService.getAllAuditLogs({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 50,
    search,
    orgId,
    action,
  });
  res.json(new ApiResponse(200, result, 'All audit logs retrieved'));
});

export const getOrgList = catchAsync(async (req, res) => {
  const orgs = await superadminService.getOrgList();
  res.json(new ApiResponse(200, orgs, 'Organisation list retrieved'));
});

export const getRolesList = catchAsync(async (req, res) => {
  const roles = await superadminService.getRolesList();
  res.json(new ApiResponse(200, roles, 'Roles list retrieved'));
});

// ─── Revenue Dashboard ─────────────────────────────────────────────────────

export const getRevenueDashboard = catchAsync(async (req, res) => {
  const data = await superadminService.getRevenueDashboard();
  res.json(new ApiResponse(200, data, 'Revenue dashboard data retrieved'));
});

// ─── Invoices (platform-wide) ──────────────────────────────────────────────

export const getInvoices = catchAsync(async (req, res) => {
  const result = await invoiceService.getAllInvoices(req.query);
  res.json(new ApiResponse(200, result, 'Invoices retrieved'));
});

export const getInvoiceById = catchAsync(async (req, res) => {
  const invoice = await invoiceService.getInvoiceById(req.params.id);
  res.json(new ApiResponse(200, invoice, 'Invoice retrieved'));
});

// CSV export of the filtered invoice set.
export const exportInvoices = catchAsync(async (req, res) => {
  const rows = await invoiceService.getInvoicesForExport(req.query);
  // Format dates in the viewer's timezone with the SAME 12-hour "MMM DD, YYYY
  // hh:mm A" style the on-screen table uses (formatDateTime), so the exported
  // sheet matches the table instead of showing raw UTC ISO strings.
  const tz = req.query.tz;
  const fmtDate = (d) => (d ? formatExportDate(d, tz, { hour12: true }) : '');
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const headers = [
    'Invoice #', 'Date', 'Organisation', 'Plan', 'Billing Cycle',
    'Provider', 'Amount', 'Currency', 'Status', 'Period Start', 'Period End',
  ];
  const lines = [headers.join(',')];
  rows.forEach((r) => {
    lines.push([
      r.invoiceNumber,
      fmtDate(r.createdAt),
      r.orgName,
      r.planName || r.plan,
      r.billingCycle,
      r.provider,
      r.amount,
      r.currency,
      r.status,
      fmtDate(r.periodStart),
      fmtDate(r.periodEnd),
    ].map(esc).join(','));
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="invoices.csv"');
  res.send(lines.join('\n'));
});

// ─── All Users Across Orgs ─────────────────────────────────────────────────

export const getAllUsersAcrossOrgs = catchAsync(async (req, res) => {
  const { page, limit, search, name, email, orgId, status, role } = req.query;
  const result = await superadminService.getAllUsers({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    name,
    email,
    orgId,
    status,
    role,
  });
  res.json(new ApiResponse(200, result, 'All users retrieved'));
});

// ─── Subscriptions ─────────────────────────────────────────────────────────

export const getAllSubscriptions = catchAsync(async (req, res) => {
  const { page, limit, plan, status, search } = req.query;
  const result = await superadminService.getAllSubscriptions({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    plan,
    status,
    search,
  });
  res.json(new ApiResponse(200, result, 'Subscriptions retrieved'));
});

export const manuallyActivatePlan = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const { plan, billingCycle, notes } = req.body;

  if (!plan) {
    throw new ApiError(400, 'Plan is required');
  }

  // Accept any plan that actually exists in Plan Management (the `plans`
  // collection), plus the four built-in tiers as a safety net in case the
  // collection hasn't been seeded. Previously this was a hardcoded list of
  // four keys, so plans created in Plan Management could never be assigned.
  const CORE_TIERS = ['free', 'starter', 'professional', 'enterprise'];
  let allowedKeys = CORE_TIERS;
  try {
    const allPlans = await planService.getAllPlansAdmin();
    const keys = (allPlans || []).map((p) => p.key).filter(Boolean);
    if (keys.length) allowedKeys = Array.from(new Set([...CORE_TIERS, ...keys]));
  } catch {
    // Plan service unavailable — fall back to the core tiers only.
  }
  if (!allowedKeys.includes(plan)) {
    throw new ApiError(400, `Invalid plan "${plan}". It does not exist in Plan Management.`);
  }

  const result = await superadminService.manuallyActivatePlan(orgId, { plan, billingCycle, notes });

  // Email the organisation's admins about the plan change (in-app
  // notification is already created inside the service). Fire-and-forget so
  // a mail hiccup never blocks the API response.
  const label = (p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : p);
  const changeLine = result.planChanged
    ? `Your subscription plan has been changed from <strong>${label(result.oldPlan)}</strong> to <strong>${label(result.newPlan)}</strong>.`
    : `Your <strong>${label(result.newPlan)}</strong> subscription has been updated.`;

  const emailPromises = result.recipients.map((user) =>
    emailService.sendEmail({
      to: user.email,
      subject: 'Your subscription plan has been updated',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Subscription Updated</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${user.firstName},</h2>
            <p style="color: #595959; font-size: 15px;">${changeLine}</p>
            <p style="color: #595959; font-size: 15px;">Billing cycle: <strong>${result.billingCycle}</strong>.</p>
            <p style="color: #595959; font-size: 14px;">You can review your plan and billing details anytime from your dashboard under <strong>Billing</strong>.</p>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This change was made by the Dizola platform administrator.
            </p>
          </div>
        </div>
      `,
    })
  );
  Promise.allSettled(emailPromises).catch(() => {});

  res.json(new ApiResponse(200, result.organization, 'Plan activated successfully'));
});

// ─── Trial Management ──────────────────────────────────────────────────────

export const getTrialOrgs = catchAsync(async (req, res) => {
  const data = await superadminService.getTrialOrgs();
  res.json(new ApiResponse(200, data, 'Trial organisations retrieved'));
});

export const extendTrial = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const { days } = req.body;

  if (!days || days <= 0) {
    throw new ApiError(400, 'days must be a positive number');
  }

  const org = await superadminService.extendTrial(orgId, parseInt(days, 10));
  res.json(new ApiResponse(200, org, `Trial extended by ${days} days`));
});

export const convertTrialToPaid = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const { plan, billingCycle } = req.body;

  if (!plan) {
    throw new ApiError(400, 'Plan is required');
  }

  const org = await superadminService.convertTrialToPaid(orgId, { plan, billingCycle });
  res.json(new ApiResponse(200, org, 'Trial converted to paid successfully'));
});

// ─── Broadcast ─────────────────────────────────────────────────────────────

export const sendBroadcast = catchAsync(async (req, res) => {
  const { subject, message, target } = req.body;

  if (!subject || !message) {
    throw new ApiError(400, 'Subject and message are required');
  }

  // Trim whitespace so " " / "\n\n" / "\t" don't slip past the required
  // check, and enforce "at least one letter" server-side so a client that
  // skips the UI can't submit "12345", "@@@", or "....." as a broadcast.
  // \p{L} matches any Unicode letter in any script.
  const trimmedSubject = String(subject).trim();
  const trimmedMessage = String(message).trim();
  if (!trimmedSubject || !trimmedMessage) {
    throw new ApiError(400, 'Subject and message cannot be only whitespace.');
  }
  if (!/\p{L}/u.test(trimmedSubject)) {
    throw new ApiError(400, 'Subject must contain at least one letter.');
  }
  if (!/\p{L}/u.test(trimmedMessage)) {
    throw new ApiError(400, 'Message must contain at least one letter.');
  }
  if (trimmedSubject.length > 200) {
    throw new ApiError(400, 'Subject cannot exceed 200 characters.');
  }
  if (trimmedMessage.length > 2000) {
    throw new ApiError(400, 'Message cannot exceed 2000 characters.');
  }

  const validTargets = ['all', 'active', 'trial', 'paid', 'free'];
  const broadcastTarget = target || 'all';
  if (!validTargets.includes(broadcastTarget)) {
    throw new ApiError(400, `Invalid target. Must be one of: ${validTargets.join(', ')}`);
  }

  const result = await superadminService.sendBroadcast({
    subject: trimmedSubject,
    message: trimmedMessage,
    target: broadcastTarget,
    sentBy: req.user.id,
  });

  // Send emails to all org admins
  const emailPromises = result.recipients.map((user) =>
    emailService.sendEmail({
      to: user.email,
      subject: `[Platform Announcement] ${trimmedSubject}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Platform Announcement</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${user.firstName},</h2>
            <p style="color: #595959; font-size: 15px;">${trimmedMessage.replace(/\n/g, '<br/>')}</p>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an official announcement from the Dizola platform.
            </p>
          </div>
        </div>
      `,
    })
  );

  // Fire emails without blocking response
  Promise.allSettled(emailPromises).catch(() => {});

  res.json(
    new ApiResponse(200, { recipientCount: result.recipientCount }, `Broadcast sent to ${result.recipientCount} organisations`)
  );
});

// ─── Platform Audit Logs ───────────────────────────────────────────────────

export const getPlatformAuditLogs = catchAsync(async (req, res) => {
  const { page, limit, search, orgId, action, startDate, endDate } = req.query;

  const queryParams = {
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 50,
    search,
    orgId,
    action,
  };

  const result = await superadminService.getAllAuditLogs(queryParams);
  res.json(new ApiResponse(200, result, 'Platform audit logs retrieved'));
});

// ─── System Settings ───────────────────────────────────────────────────────

export const getSystemSettings = catchAsync(async (req, res) => {
  const superAdminOrgId = req.user.orgId;
  const settings = await superadminService.getSystemSettings(superAdminOrgId);
  res.json(new ApiResponse(200, settings, 'System settings retrieved'));
});

export const updateSystemSettings = catchAsync(async (req, res) => {
  const superAdminOrgId = req.user.orgId;
  const settings = req.body;

  if (!settings || Object.keys(settings).length === 0) {
    throw new ApiError(400, 'No settings provided');
  }

  const updated = await superadminService.updateSystemSettings(superAdminOrgId, settings);
  res.json(new ApiResponse(200, updated, 'System settings updated successfully'));
});

// ─── Org Management Enhancements ──────────────────────────────────────────

export const suspendOrg = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const org = await superadminService.suspendOrg(orgId);
  res.json(new ApiResponse(200, org, 'Organisation suspended'));
});

export const reactivateOrg = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const org = await superadminService.reactivateOrg(orgId);
  res.json(new ApiResponse(200, org, 'Organisation reactivated'));
});

export const setUserStatus = catchAsync(async (req, res) => {
  const { userId } = req.params;
  const { status } = req.body;
  const user = await superadminService.setUserStatus(userId, status, req.user.id);
  res.json(
    new ApiResponse(
      200,
      user,
      status === 'active' ? 'User activated' : 'User deactivated',
    ),
  );
});

export const changeOrgPlan = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const { plan, billingCycle } = req.body;

  if (!plan) {
    throw new ApiError(400, 'Plan is required');
  }

  const org = await superadminService.changeOrgPlan(orgId, { plan, billingCycle });
  res.json(new ApiResponse(200, org, 'Organisation plan updated'));
});

export const extendOrgTrial = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const { days } = req.body;

  if (!days || days <= 0) {
    throw new ApiError(400, 'days must be a positive number');
  }

  const org = await superadminService.extendOrgTrial(orgId, parseInt(days, 10));
  res.json(new ApiResponse(200, org, `Trial extended by ${days} days`));
});

// ─── Org Detail (source-aware) ────────────────────────────────────────────

export const getOrgDetail = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const org = await superadminService.getOrgDetail(orgId);
  res.json(new ApiResponse(200, { org }, 'Organisation detail retrieved'));
});

export const getOrgUsers = catchAsync(async (req, res) => {
  const { orgId } = req.params;

  // User-level access is allowed for every org so the platform owner can
  // start a read-only "view as" session for any user. (Document contents
  // remain private for self-registered orgs — see getOrgDocuments.)
  const { page, limit, search } = req.query;
  const result = await superadminService.getOrgUsers(orgId, {
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
  });
  res.json(new ApiResponse(200, result, 'Organisation users retrieved'));
});

export const getOrgDocuments = catchAsync(async (req, res) => {
  const { orgId } = req.params;

  // Enforce: only admin-created orgs allow document-level access
  const org = await superadminService.getOrgDetail(orgId);
  if (org.source === 'self_registered') {
    throw new ApiError(403, 'Document data access is restricted for self-registered organisations');
  }

  const { page, limit, search, status } = req.query;
  const result = await superadminService.getOrgDocuments(orgId, {
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search,
    status,
  });
  res.json(new ApiResponse(200, result, 'Organisation documents retrieved'));
});

// ─── Impersonation (read-only "view as user") ──────────────────────────────

export const impersonateUser = catchAsync(async (req, res) => {
  const { userId } = req.params;

  const target = await superadminService.impersonateUser(userId);
  const token = authService.generateImpersonationToken(target, req.user.id);

  // Internal audit trail — visible only to the platform, never to the user.
  // Fire-and-forget so a logging hiccup never blocks the response.
  prisma.auditLog
    .create({
      data: {
        orgId: target.orgId,
        userId: req.user.id,
        action: 'impersonate_start',
        entityType: 'User',
        entityId: target.id,
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: { impersonatedEmail: target.email, impersonatorId: req.user.id },
      },
    })
    .catch(() => {});

  // Strip sensitive fields before returning the target user.
  const { password, twofaSecret, twofaPendingSecret, ...safeUser } = target;
  res.json(new ApiResponse(200, { token, user: safeUser }, 'View-as session started'));
});

// Called when the Super Admin clicks "Exit view-as". Runs with the restored
// super-admin session (not the read-only impersonation token), so it records
// the matching impersonate_end event in the platform audit trail.
export const endImpersonation = catchAsync(async (req, res) => {
  const { userId } = req.params;

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, orgId: true, email: true },
  });

  prisma.auditLog
    .create({
      data: {
        orgId: target?.orgId || null,
        userId: req.user.id,
        action: 'impersonate_end',
        entityType: 'User',
        entityId: userId,
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: { impersonatedEmail: target?.email, impersonatorId: req.user.id },
      },
    })
    .catch(() => {});

  res.json(new ApiResponse(200, {}, 'View-as session ended'));
});

// ─── SMTP (Email delivery) ─────────────────────────────────────────────────

export const getSmtpSettings = catchAsync(async (req, res) => {
  const settings = await smtpService.getPublicSettings();
  res.json(new ApiResponse(200, settings, 'SMTP settings retrieved'));
});

export const updateSmtpSettings = catchAsync(async (req, res) => {
  const settings = await smtpService.updateSettings(req.body, req.user.id);
  res.json(new ApiResponse(200, settings, 'SMTP settings saved'));
});

export const testSmtp = catchAsync(async (req, res) => {
  const { to } = req.body;
  if (!to) throw new ApiError(400, 'A recipient email is required for the test');
  await smtpService.sendTest(to);
  res.json(new ApiResponse(200, {}, `Test email sent to ${to}`));
});

// ─── Usage Report (scheduled email) ────────────────────────────────────────

export const getUsageReportSettings = catchAsync(async (req, res) => {
  const settings = await usageReportConfigService.getSettings();
  res.json(new ApiResponse(200, settings, 'Usage report settings retrieved'));
});

export const updateUsageReportSettings = catchAsync(async (req, res) => {
  const settings = await usageReportConfigService.updateSettings(req.body, req.user.id);
  res.json(new ApiResponse(200, settings, 'Usage report settings saved'));
});

export const runUsageReport = catchAsync(async (req, res) => {
  const result = await usageReportConfigService.run({ force: true });
  res.json(new ApiResponse(200, result, 'Usage report generated and sent'));
});

// ─── Activity Reminders (nudge role-owners) ────────────────────────────────

export const getActivityReminderSettings = catchAsync(async (req, res) => {
  const settings = await activityReminderService.getSettings();
  res.json(new ApiResponse(200, settings, 'Activity reminder settings retrieved'));
});

export const updateActivityReminderSettings = catchAsync(async (req, res) => {
  const settings = await activityReminderService.updateSettings(req.body, req.user.id);
  res.json(new ApiResponse(200, settings, 'Activity reminder settings saved'));
});

export const runActivityReminders = catchAsync(async (req, res) => {
  const result = await activityReminderService.run({ force: true });
  res.json(new ApiResponse(200, result, 'Activity reminders sent'));
});

// ─── Inactivity Reminders (nudge dormant users + alert admin) ──────────────

export const getInactivityReminderSettings = catchAsync(async (req, res) => {
  const settings = await inactivityReminderService.getSettings();
  res.json(new ApiResponse(200, settings, 'Inactivity reminder settings retrieved'));
});

export const updateInactivityReminderSettings = catchAsync(async (req, res) => {
  const settings = await inactivityReminderService.updateSettings(req.body, req.user.id);
  res.json(new ApiResponse(200, settings, 'Inactivity reminder settings saved'));
});

export const runInactivityReminders = catchAsync(async (req, res) => {
  const result = await inactivityReminderService.run({ force: true });
  res.json(new ApiResponse(200, result, 'Inactivity reminders sent'));
});

// ─── Email Logs ────────────────────────────────────────────────────────────

export const getEmailLogs = catchAsync(async (req, res) => {
  const { page, limit, search, status, category, startDate, endDate } = req.query;
  const result = await emailLogService.list({
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    search, status, category, startDate, endDate,
  });
  res.json(new ApiResponse(200, result, 'Email logs retrieved'));
});

export const getEmailLogStats = catchAsync(async (req, res) => {
  const [stats, categories] = await Promise.all([
    emailLogService.stats(),
    emailLogService.categories(),
  ]);
  res.json(new ApiResponse(200, { stats, categories }, 'Email log stats retrieved'));
});

export const exportEmailLogs = catchAsync(async (req, res) => {
  const rows = await emailLogService.exportRows(req.query);
  const header = ['Date', 'To', 'Subject', 'Category', 'Status', 'Organisation', 'Error'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [
    header.join(','),
    ...rows.map((r) => [r.date, r.to, r.subject, r.category, r.status, r.organisation, r.error].map(esc).join(',')),
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="email-logs.csv"');
  res.send(csv);
});

// ─── Country-wise Packages ─────────────────────────────────────────────────

export const getCountryPackages = catchAsync(async (req, res) => {
  await countryPackageService.ensureDefault();
  const packages = await countryPackageService.getAll();
  res.json(new ApiResponse(200, packages, 'Country packages retrieved'));
});

export const upsertCountryPackage = catchAsync(async (req, res) => {
  const pkg = await countryPackageService.upsert(req.body);
  res.json(new ApiResponse(200, pkg, 'Country package saved'));
});

export const deleteCountryPackage = catchAsync(async (req, res) => {
  await countryPackageService.remove(req.params.code);
  res.json(new ApiResponse(200, {}, 'Country package deleted'));
});

export const setOrgCountry = catchAsync(async (req, res) => {
  const { orgId } = req.params;
  const country = String(req.body.country || '').trim().toUpperCase() || null;
  let currency = null;
  if (country) {
    const pkg = await countryPackageService.findByCode(country);
    currency = pkg?.currency || (await countryPackageService.getDefault())?.currency || 'USD';
  }
  const org = await prisma.organization.update({
    where: { id: orgId },
    data: { country, currency },
    select: { id: true, name: true, country: true, currency: true },
  });
  res.json(new ApiResponse(200, org, 'Organisation country updated'));
});

// ─── Plan Management ───────────────────────────────────────────────────────

export const getAdminPlans = catchAsync(async (req, res) => {
  const plans = await planService.getAllPlansAdmin();
  res.json(new ApiResponse(200, { plans }, 'Plans retrieved'));
});

export const updatePlan = catchAsync(async (req, res) => {
  const plan = await planService.updatePlan(req.params.key, req.body);
  res.json(new ApiResponse(200, { plan }, 'Plan updated'));
});

export const createPlan = catchAsync(async (req, res) => {
  const plan = await planService.createPlan(req.body);
  res.json(new ApiResponse(201, { plan }, 'Plan created'));
});

export const deletePlan = catchAsync(async (req, res) => {
  await planService.deletePlan(req.params.key);
  res.json(new ApiResponse(200, {}, 'Plan deleted'));
});
