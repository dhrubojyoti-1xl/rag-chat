import { Router } from 'express';
import authRoutes from './auth.routes.js';
import publicRoutes from './public.routes.js';
import organizationRoutes from './organization.routes.js';
import userRoutes from './user.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import documentRoutes from './document.routes.js';
import folderRoutes from './folder.routes.js';
import categoryRoutes from './category.routes.js';
import departmentRoutes from './department.routes.js';
import orgSettingsRoutes from './orgSettings.routes.js';
import superadminRoutes from './superadmin.routes.js';
import { googleSsoAdminRouter, googleAuthRouter } from './googleSso.routes.js';
import { referralAdminRouter, referralOrgRouter } from './referral.routes.js';
import { adminRouter as softwareWatchAdminRouter } from '../softwareWatch/index.js';

import roleRoutes from './role.routes.js';
import auditRoutes from './audit.routes.js';
import commentRoutes from './comment.routes.js';
import shareRoutes from './share.routes.js';
import versionRoutes from './version.routes.js';
import notificationRoutes from './notification.routes.js';
import signatureRoutes from './signature.routes.js';
import reportRoutes from './report.routes.js';
import workflowRoutes from './workflow.routes.js';
import billingRoutes from './billing.routes.js';
import policyTemplateRoutes from './policyTemplate.routes.js';
import orgPolicyRoutes from './orgPolicy.routes.js';
import handbookRoutes from './handbook.routes.js';
import trackRoutes from './track.routes.js';
import supportTicketRoutes from './supportTicket.routes.js';
import assistantRoutes from './assistant.routes.js';
import { productUpdateAdminRouter, productUpdateUserRouter } from './productUpdate.routes.js';
import { leadAdminRouter, leadIngestRouter } from './lead.routes.js';
import emailProviderRoutes from './emailProvider.routes.js';
import { officeCallback, officeDownload } from '../controllers/document.controller.js';
import { policyOfficeCallback, policyOfficeDownload } from '../controllers/orgPolicy.controller.js';

const router = Router();

// Health check
router.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Public lead ingestion (no auth — Meta/Google/n8n/webhooks post here with an
// unguessable token). Mounted before /public so this specific prefix wins.
// URL shape matches ingestUrlFor(): /api/public/leads/ingest/:token
router.use('/public/leads', leadIngestRouter);

// Public routes (no auth required — for marketing website)
router.use('/public', publicRoutes);

// Google SSO OAuth flow (public — the user has no session yet by definition).
// Mounted before /auth so the more specific prefix wins.
router.use('/auth/google', googleAuthRouter);

// Auth routes (public + protected)
router.use('/auth', authRoutes);

// Google SSO configuration (super admin only — RBAC enforced inside the
// router). Mounted before /superadmin so the more specific prefix wins.
router.use('/superadmin/google-sso', googleSsoAdminRouter);

// Referral programme administration (super admin only — RBAC enforced inside
// the router). Mounted before /superadmin so the more specific prefix wins.
router.use('/superadmin/referrals', referralAdminRouter);

// An organisation's own referral link + history.
router.use('/referrals', referralOrgRouter);

// Product updates / changelog. Admin (create/edit/delete drafts) is super-admin
// only and mounted before /superadmin so the specific prefix wins; the user
// router (read published + unseen count) is available to any signed-in user.
router.use('/superadmin/updates', productUpdateAdminRouter);
router.use('/updates', productUpdateUserRouter);

// Lead + connector administration (super admin only — RBAC enforced inside the
// router). Mounted before /superadmin so the more specific prefix wins.
router.use('/superadmin/leads', leadAdminRouter);

// Outbound email providers (super admin only — RBAC enforced inside the
// router). Mounted before /superadmin so the more specific prefix wins.
router.use('/superadmin/email-providers', emailProviderRoutes);

// Organization routes (super admin only)
router.use('/organizations', organizationRoutes);

// User management routes (org admin only)
router.use('/users', userRoutes);

// Dashboard routes
router.use('/dashboard', dashboardRoutes);

// OnlyOffice save callback — the Document Server posts here server-to-server, so
// it must NOT pass through `authenticate`. Declared BEFORE the /documents mount
// so this specific route wins; authenticity is enforced by the JWT query token
// + the OnlyOffice body signature inside the handler.
router.post('/documents/:id/office-callback', officeCallback);
// The Document Server also DOWNLOADS the file from here (server-to-server, token
// in the query) instead of from a presigned S3 URL — presigned links break the
// Doc Server fetch ("Download failed"). Declared BEFORE the /documents mount so
// it bypasses `authenticate`.
router.get('/documents/:id/office-download', officeDownload);
// Same for policy files edited in Office — server-to-server, declared BEFORE the
// /org-policies mount so it bypasses `authenticate` (token-authenticated).
router.post('/org-policies/:id/office-callback', policyOfficeCallback);
router.get('/org-policies/:id/office-download', policyOfficeDownload);

// Document management routes
router.use('/documents', documentRoutes);

// Folder management routes
router.use('/folders', folderRoutes);

// Category management routes
router.use('/categories', categoryRoutes);

// Department management routes
router.use('/departments', departmentRoutes);

// Role management routes
router.use('/roles', roleRoutes);

// Organization settings routes (org admin only)
router.use('/org-settings', orgSettingsRoutes);

// SoftwareWatch data-platform administration (platform-admin guard enforced
// inside the router). This manages consumers + scoped keys for the read-only
// cross-tenant gateway mounted separately at /api/software-watch/v1.
router.use('/v1/platform/data-platforms', softwareWatchAdminRouter);

// Super admin cross-org routes
router.use('/superadmin', superadminRoutes);

// Audit log routes
router.use('/audit-logs', auditRoutes);

// Comment routes
router.use('/comments', commentRoutes);

// Share link routes
router.use('/share', shareRoutes);

// Document version routes
router.use('/versions', versionRoutes);

// Notification routes
router.use('/notifications', notificationRoutes);

// E-Signature routes
router.use('/signatures', signatureRoutes);

// Report routes
router.use('/reports', reportRoutes);

// Approval workflow routes
router.use('/workflows', workflowRoutes);

// Billing routes
router.use('/billing', billingRoutes);

// Policy template routes (super admin manages templates; orgs generate from them)
router.use('/policy-templates', policyTemplateRoutes);

// Org policy routes (orgs upload & manage their own policy documents)
router.use('/org-policies', orgPolicyRoutes);

// Employee Handbook — curated view of published policies + read-acknowledgement.
router.use('/handbook', handbookRoutes);

// Company Assistant — answers employee questions from the approved company
// documents each user is already allowed to read. Authentication, permission
// filtering and tenant scoping are all enforced inside the router/service.
router.use('/assistant', assistantRoutes);

// Visitor tracking ingest (any authenticated user emits their own events)
router.use('/track', trackRoutes);

// Support ticket routes (org admins raise & reply on their own org's tickets)
router.use('/support-tickets', supportTicketRoutes);

export default router;
