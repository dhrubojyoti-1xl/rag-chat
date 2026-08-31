export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ORG_ADMIN: 'org_admin',
  HR: 'hr',
  MANAGER: 'manager',
  EMPLOYEE: 'employee',
  SUPPORT: 'support',
};

export const ROLE_LABELS = {
  // Displayed label only — the underlying role key stays 'super_admin' so all
  // permission/logic checks are unaffected.
  super_admin: 'Master Admin',
  org_admin: 'Org Admin',
  hr: 'HR',
  manager: 'Manager',
  employee: 'Employee',
  support: 'Support',
};

export const ROLE_COLORS = {
  super_admin: 'red',
  org_admin: 'purple',
  hr: 'blue',
  manager: 'orange',
  employee: 'green',
  support: 'cyan',
};

// Fallback palette for custom (org-defined) roles. Deliberately avoids the
// five primary colors above so a custom role isn't visually mistaken for a
// built-in one at a glance.
const CUSTOM_ROLE_COLORS = ['magenta', 'volcano', 'gold', 'lime', 'cyan', 'geekblue'];

// Deterministic role color: built-in roles keep their fixed color; custom
// roles get a stable color from the fallback pool based on a hash of the
// name — same role name always renders the same colour so the list stays
// visually consistent across sessions and pages, matching the filled-tag
// style of the built-in roles instead of the plain outlined 'default'.
// Full list of audit-log action verbs the backend can emit. Kept in one
// place so the Org Admin AuditLogs page and the Super Admin PlatformAuditLogs
// page use the same "Filter by Action" options — otherwise a verb the
// backend writes (view, share, resend_credentials, sign, etc.) becomes
// un-filterable simply because the dropdown never listed it. The verbs are
// derived from the audit middleware's SPECIAL_ACTIONS map plus the security
// events the dashboard tracks.
export const AUDIT_ACTION_OPTIONS = [
  // Content lifecycle
  { value: 'create', label: 'Create' },
  { value: 'update', label: 'Update' },
  { value: 'delete', label: 'Delete' },
  { value: 'view', label: 'View' },
  { value: 'download', label: 'Download' },
  { value: 'upload', label: 'Upload' },
  { value: 'share', label: 'Share' },
  { value: 'renew', label: 'Renew' },
  { value: 'archive', label: 'Archive' },
  { value: 'restore', label: 'Restore' },
  // Signature workflow
  { value: 'sign', label: 'Sign' },
  { value: 'decline', label: 'Decline' },
  { value: 'approve', label: 'Approve' },
  { value: 'reject', label: 'Reject' },
  { value: 'cancel', label: 'Cancel' },
  // User lifecycle
  { value: 'suspend', label: 'Suspend' },
  { value: 'activate', label: 'Activate' },
  { value: 'resend_credentials', label: 'Resend Credentials' },
  { value: 'role_changed', label: 'Role Changed' },
  { value: 'permission_changed', label: 'Permission Changed' },
  // Authentication & security
  { value: 'login', label: 'Login' },
  { value: 'logout', label: 'Logout' },
  { value: 'login_failed', label: 'Login Failed' },
  { value: 'account_locked', label: 'Account Locked' },
  { value: 'password_changed', label: 'Password Changed' },
  { value: 'password_reset', label: 'Password Reset' },
  // 2FA
  { value: '2fa_enabled', label: '2FA Enabled' },
  { value: '2fa_disabled', label: '2FA Disabled' },
  { value: 'setup_2fa', label: '2FA Setup' },
  { value: 'verify_2fa', label: '2FA Verified' },
  { value: 'confirm_2fa', label: '2FA Confirmed' },
];

export const getRoleColor = (roleName) => {
  if (!roleName) return 'default';
  if (ROLE_COLORS[roleName]) return ROLE_COLORS[roleName];
  let h = 0;
  for (let i = 0; i < roleName.length; i++) {
    h = (h * 31 + roleName.charCodeAt(i)) | 0;
  }
  return CUSTOM_ROLE_COLORS[Math.abs(h) % CUSTOM_ROLE_COLORS.length];
};

// Roles available when creating/editing users (org admin view)
export const CREATABLE_ROLES = [
  { value: 'org_admin', label: 'Org Admin' },
  { value: 'hr', label: 'HR' },
  { value: 'manager', label: 'Manager' },
  { value: 'employee', label: 'Employee' },
];

export const DOCUMENT_STATUS = {
  ACTIVE: 'active',
  ARCHIVED: 'archived',
  EXPIRED: 'expired',
};

export const DOCUMENT_STATUS_COLORS = {
  active: 'success',
  archived: 'warning',
  expired: 'error',
};

export const DOCUMENT_VISIBILITY = {
  PRIVATE: 'private',
  DEPARTMENT: 'department',
  ORGANIZATION: 'organization',
};

export const DOCUMENT_VISIBILITY_LABELS = {
  private: 'Private',
  department: 'Department',
  organization: 'Organisation',
};

export const DOCUMENT_VISIBILITY_COLORS = {
  private: 'red',
  department: 'blue',
  organization: 'green',
};

export const RENEWAL_STATUS = {
  PENDING: 'pending',
  RENEWED: 'renewed',
  OVERDUE: 'overdue',
};

export const RENEWAL_STATUS_COLORS = {
  pending: 'warning',
  renewed: 'success',
  overdue: 'error',
};

export const SIGNATURE_STATUS = {
  PENDING: 'pending',
  SIGNED: 'signed',
  DECLINED: 'declined',
};

export const NOTIFICATION_TYPES = {
  COMMENT: 'comment',
  EXPIRY: 'expiry',
  SIGNATURE: 'signature',
  SHARE: 'share',
  SYSTEM: 'system',
};

export const USER_STATUS_COLORS = {
  active: 'success',
  inactive: 'error',
};

// ─── Support Tickets ─────────────────────────────────────────────────────────
export const TICKET_STATUS_LABELS = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const TICKET_STATUS_COLORS = {
  open: 'blue',
  in_progress: 'orange',
  resolved: 'green',
  closed: 'default',
};

export const TICKET_PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const TICKET_PRIORITY_COLORS = {
  low: 'default',
  medium: 'blue',
  high: 'orange',
  urgent: 'red',
};

export const TICKET_CATEGORY_LABELS = {
  general: 'General',
  technical: 'Technical',
  billing: 'Billing',
  feature_request: 'Feature Request',
  other: 'Other',
};

export const TICKET_CATEGORY_OPTIONS = [
  { value: 'general', label: 'General' },
  { value: 'technical', label: 'Technical' },
  { value: 'billing', label: 'Billing' },
  { value: 'feature_request', label: 'Feature Request' },
  { value: 'other', label: 'Other' },
];

export const TICKET_PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];
