import { Routes, Route, Navigate } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { Spin } from 'antd';
import AppLayout from './components/layout/AppLayout.jsx';
import AuthLayout from './components/layout/AuthLayout.jsx';
import ProtectedRoute from './components/common/ProtectedRoute.jsx';
import ErrorBoundary from './components/common/ErrorBoundary.jsx';
import MaintenanceGate from './components/common/MaintenanceGate.jsx';

// Auth Pages
import LoginPage from './pages/auth/LoginPage.jsx';
import TwoFactorSetup from './pages/auth/TwoFactorSetup.jsx';
import TwoFactorVerify from './pages/auth/TwoFactorVerify.jsx';
import SelectCompany from './pages/auth/SelectCompany.jsx';
import ForgotPassword from './pages/auth/ForgotPassword.jsx';
import ResetPassword from './pages/auth/ResetPassword.jsx';
import RegisterPage from './pages/auth/RegisterPage.jsx';
import PendingVerification from './pages/auth/PendingVerification.jsx';
import VerifyEmailPage from './pages/auth/VerifyEmailPage.jsx';
import PaymentPage from './pages/billing/PaymentPage.jsx';
import BillingPage from './pages/billing/BillingPage.jsx';

// Main Pages
import AdminDashboard from './pages/dashboard/AdminDashboard.jsx';
import UserDashboard from './pages/dashboard/UserDashboard.jsx';
import DocumentList from './pages/documents/DocumentList.jsx';
import DocumentDetail from './pages/documents/DocumentDetail.jsx';
import OfficeEditor from './pages/documents/OfficeEditor.jsx';
import DocumentUpload from './pages/documents/DocumentUpload.jsx';
import FormsTemplates from './pages/documents/FormsTemplates.jsx';
import ExpiringDocuments from './pages/documents/ExpiringDocuments.jsx';
import ArchivedDocuments from './pages/documents/ArchivedDocuments.jsx';

// Signature Pages
import SignDocument from './pages/signatures/SignDocument.jsx';
import SignatureManagement from './pages/signatures/SignatureManagement.jsx';
import SignatureRequests from './pages/signatures/SignatureRequests.jsx';

// Admin Pages
import UserManagement from './pages/admin/UserManagement.jsx';
import RoleManagement from './pages/admin/RoleManagement.jsx';
import DepartmentManagement from './pages/admin/DepartmentManagement.jsx';
import FolderManagement from './pages/admin/FolderManagement.jsx';
import CategoryManagement from './pages/admin/CategoryManagement.jsx';

import DocumentView from './pages/admin/DocumentView.jsx';
import PolicyDocuments from './pages/admin/PolicyDocuments.jsx';
import EmployeeHandbook from './pages/handbook/EmployeeHandbook.jsx';
import CompanyAssistant from './pages/assistant/CompanyAssistant.jsx';
import HandbookReport from './pages/handbook/HandbookReport.jsx';
import SupportTickets from './pages/admin/SupportTickets.jsx';

import OrgSettings from './pages/admin/OrgSettings.jsx';

// Super Admin Pages (kept: OrganizationList, PlatformAnalytics — used inside AppLayout)
import OrganizationList from './pages/superadmin/OrganizationList.jsx';
import PlatformAnalytics from './pages/superadmin/PlatformAnalytics.jsx';
import RevenueDashboard from './pages/superadmin/RevenueDashboard.jsx';
import AllUsers from './pages/superadmin/AllUsers.jsx';
import Subscriptions from './pages/superadmin/Subscriptions.jsx';
import Invoices from './pages/superadmin/Invoices.jsx';
import TrialManagement from './pages/superadmin/TrialManagement.jsx';
import Broadcast from './pages/superadmin/Broadcast.jsx';
import PlatformAuditLogs from './pages/superadmin/PlatformAuditLogs.jsx';
import SystemSettings from './pages/superadmin/SystemSettings.jsx';
import GoogleSso from './pages/superadmin/GoogleSso.jsx';
import SuperAdminReferrals from './pages/superadmin/Referrals.jsx';
import SuperAdminLeads from './pages/superadmin/Leads.jsx';
import EmailProviders from './pages/superadmin/EmailProviders.jsx';
import LatestUpdates from './pages/superadmin/LatestUpdates.jsx';
import WhatsNew from './pages/updates/WhatsNew.jsx';
import ReferAndEarn from './pages/billing/ReferAndEarn.jsx';
import GoogleCallback from './pages/auth/GoogleCallback.jsx';
import PlanManagement from './pages/superadmin/PlanManagement.jsx';
import DataPlatforms from './pages/superadmin/DataPlatforms.jsx';
import CouponManagement from './pages/superadmin/CouponManagement.jsx';
import PolicyTemplates from './pages/superadmin/PolicyTemplates.jsx';
import ContactMessages from './pages/superadmin/ContactMessages.jsx';
import SupportTicketsMasterAdmin from './pages/superadmin/SupportTickets.jsx';
import EmailLogs from './pages/superadmin/EmailLogs.jsx';
import VisitorLogs from './pages/superadmin/VisitorLogs.jsx';

// Reports
import DocumentUsageReport from './pages/reports/DocumentUsageReport.jsx';
import ExpiryReport from './pages/reports/ExpiryReport.jsx';
import StorageUsage from './pages/reports/StorageUsage.jsx';
import AuditLogs from './pages/reports/AuditLogs.jsx';

// Notifications
import NotificationsPage from './pages/notifications/NotificationsPage.jsx';

// Settings
import ProfileSettings from './pages/settings/ProfileSettings.jsx';

// Our Other Products — external products feed, visible to every role
import OurOtherProducts from './pages/OurOtherProducts.jsx';

// Public Pages
import SharedDocumentView from './pages/share/SharedDocumentView.jsx';

// Error Pages
import NotFound from './pages/errors/NotFound.jsx';
import Forbidden from './pages/errors/Forbidden.jsx';
import GeoBlocked from './pages/errors/GeoBlocked.jsx';

const FullPageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
    <Spin size="large" tip="Loading..." />
  </div>
);

function App() {
  return (
    <ErrorBoundary>
      <MaintenanceGate>
      <Routes>
        {/* Auth Routes */}
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
        </Route>

        {/* Public Registration — standalone page (no AuthLayout wrapper) */}
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/pending-verification" element={<PendingVerification />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/payment" element={<PaymentPage />} />

        {/* 2FA Routes — accessible for both login flow and authenticated users reconfiguring */}
        <Route path="/2fa/setup" element={<TwoFactorSetup />} />
        <Route path="/2fa/verify" element={<TwoFactorVerify />} />

        {/* Login-time company picker — shown when the account has 2+ companies */}
        <Route path="/select-company" element={<SelectCompany />} />

        {/* Google SSO callback — public; consumes the OAuth handoff token */}
        <Route path="/auth/google/callback" element={<GoogleCallback />} />

        {/* Protected App Routes — accessible to all authenticated users */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            {/* Dashboard */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<AdminDashboard />} />
            <Route path="/user-dashboard" element={<UserDashboard />} />

            {/* Documents & Signatures — org-member modules. `orgScoped` blocks a
                super admin in "Platform Overview" (no org selected) from reaching
                them directly (e.g. via a stale notification link), matching the
                sidebar which only shows these once an org is selected. */}
            <Route element={<ProtectedRoute orgScoped />}>
              {/* Documents */}
              <Route path="/documents" element={<DocumentList />} />
              <Route path="/documents/upload" element={<DocumentUpload />} />
              <Route path="/documents/expiring" element={<ExpiringDocuments />} />
              <Route path="/documents/forms-templates" element={<FormsTemplates />} />
              <Route path="/documents/archived" element={<ArchivedDocuments />} />
              <Route path="/documents/:id/office-edit" element={<OfficeEditor />} />
              <Route path="/admin/policy-documents/:id/office-edit" element={<OfficeEditor entity="policy" />} />
              <Route path="/documents/:id" element={<DocumentDetail />} />

              {/* Company Assistant — org-scoped, like the rest of the document
                  modules. Gated on `documents:read`, the same permission the
                  document list uses: a role that cannot read documents has
                  nothing for the assistant to search. WHICH documents are
                  searched is decided per user on the server. */}
              <Route element={<ProtectedRoute requiredPermission="documents:read" />}>
                <Route path="/assistant" element={<CompanyAssistant />} />
              </Route>

              {/* Signatures */}
              <Route path="/signatures" element={<SignatureManagement />} />
              <Route path="/signatures/sign/:id" element={<SignDocument />} />
              <Route path="/signatures/requests" element={<SignatureRequests />} />
            </Route>

            {/* Notifications */}
            <Route path="/notifications" element={<NotificationsPage />} />

            {/* Settings */}
            <Route path="/settings/profile" element={<ProfileSettings />} />

            {/* Employee Handbook — readable by every signed-in org member. */}
            <Route path="/handbook" element={<EmployeeHandbook />} />
            {/* Handbook compliance report — HR + admins (policies:create). */}
            <Route element={<ProtectedRoute requiredPermission="policies:create" />}>
              <Route path="/admin/handbook-report" element={<HandbookReport />} />
            </Route>

            {/* Latest Updates — readable by every signed-in user */}
            <Route path="/updates" element={<WhatsNew />} />

            {/* Our Other Products — external feed, every authenticated role */}
            <Route path="/our-other-products" element={<OurOtherProducts />} />

            {/* Billing */}
            <Route path="/billing" element={<BillingPage />} />
            <Route path="/billing/refer" element={<ReferAndEarn />} />
            
            {/* Admin modules — gated by GRANULAR PERMISSION so any custom role
                granted the permission can access the module. hasPermission()
                auto-grants super_admin & org_admin, so they keep full access. */}
            <Route element={<ProtectedRoute requiredPermission="users:read" />}>
              <Route path="/admin/users" element={<UserManagement />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="departments:read" />}>
              <Route path="/admin/departments" element={<DepartmentManagement />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="roles:read" />}>
              <Route path="/admin/roles" element={<RoleManagement />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="folders:read" />}>
              <Route path="/admin/folders" element={<FolderManagement />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="categories:read" />}>
              <Route path="/admin/categories" element={<CategoryManagement />} />
            </Route>
            <Route element={<ProtectedRoute requiredPermission="settings:read" />}>
              <Route path="/admin/settings" element={<OrgSettings />} />
            </Route>

            {/* Document view + Policy documents — kept role-based (no 1:1 permission key) */}
            <Route element={<ProtectedRoute requiredRoles={['super_admin', 'org_admin', 'hr']} />}>
              <Route path="/admin/document/:id" element={<DocumentView />} />
            </Route>
            {/* Support Tickets — ANY authenticated org user can raise & track their
                own tickets. Admins/HR see the whole org's tickets; other roles are
                scoped to their own (enforced in the API + controller). */}
            <Route element={<ProtectedRoute requiredRoles={['super_admin', 'org_admin', 'hr', 'manager', 'employee', 'support']} />}>
              <Route path="/admin/support-tickets" element={<SupportTickets />} />
            </Route>
            {/* Policy Documents — gated on the `policies:read` permission, which
                the Org Admin assigns per role (super/org admin auto-pass). Admins
                get full management; other roles get a read-only view (list +
                download), gated inside the page. */}
            <Route element={<ProtectedRoute requiredPermission="policies:read" />}>
              <Route path="/admin/policy-documents" element={<PolicyDocuments />} />
            </Route>

            {/* Reports — reachable by legacy roles OR the granular reports:read /
                audit:read permission, kept in sync with the sidebar visibility. */}
            <Route element={<ProtectedRoute anyOf={{ roles: ['super_admin', 'org_admin', 'hr', 'manager'], permissions: ['reports:read'] }} />}>
              <Route path="/reports/document-usage" element={<DocumentUsageReport />} />
              <Route path="/reports/expiry" element={<ExpiryReport />} />
              <Route path="/reports/storage" element={<StorageUsage />} />
            </Route>
            <Route element={<ProtectedRoute anyOf={{ roles: ['super_admin', 'org_admin'], permissions: ['audit:read'] }} />}>
              <Route path="/reports/audit-logs" element={<AuditLogs />} />
            </Route>

            {/* Super Admin — restricted to super_admin only */}
            <Route element={<ProtectedRoute requiredRole="super_admin" />}>
              <Route path="/superadmin/organizations" element={<OrganizationList />} />
              <Route path="/superadmin/analytics" element={<PlatformAnalytics />} />
              <Route path="/superadmin/revenue" element={<RevenueDashboard />} />
              <Route path="/superadmin/all-users" element={<AllUsers />} />
              <Route path="/superadmin/subscriptions" element={<Subscriptions />} />
              <Route path="/superadmin/invoices" element={<Invoices />} />
              <Route path="/superadmin/trials" element={<TrialManagement />} />
              <Route path="/superadmin/broadcast" element={<Broadcast />} />
              <Route path="/superadmin/platform-audit-logs" element={<PlatformAuditLogs />} />
              <Route path="/superadmin/system-settings" element={<SystemSettings />} />
              <Route path="/superadmin/google-sso" element={<GoogleSso />} />
              <Route path="/superadmin/referrals" element={<SuperAdminReferrals />} />
              <Route path="/superadmin/leads" element={<SuperAdminLeads />} />
              <Route path="/superadmin/email-providers" element={<EmailProviders />} />
              <Route path="/superadmin/updates" element={<LatestUpdates />} />
              <Route path="/superadmin/plans" element={<PlanManagement />} />
              <Route path="/superadmin/data-platforms" element={<DataPlatforms />} />
              <Route path="/superadmin/coupons" element={<CouponManagement />} />
              <Route path="/superadmin/policy-templates" element={<PolicyTemplates />} />
              <Route path="/superadmin/contact-messages" element={<ContactMessages />} />
              <Route path="/superadmin/support-tickets" element={<SupportTicketsMasterAdmin />} />
              <Route path="/superadmin/email-logs" element={<EmailLogs />} />
              <Route path="/superadmin/visitor-logs" element={<VisitorLogs />} />
            </Route>
          </Route>
        </Route>

        {/* Public Share Route — no auth required */}
        <Route path="/share/:token" element={<SharedDocumentView />} />

        {/* Error Routes */}
        <Route path="/403" element={<Forbidden />} />
        <Route path="/blocked" element={<GeoBlocked />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </MaintenanceGate>
    </ErrorBoundary>
  );
}

export default App;
