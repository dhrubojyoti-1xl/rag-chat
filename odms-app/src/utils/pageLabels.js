// Maps in-app route paths to the friendly labels shown in the sidebar and
// breadcrumbs, so analytics (e.g. Visitor Logs → Top Pages) read
// "Organisations" instead of the raw "/superadmin/organizations" folder path.
//
// Dynamic segments are written as ":id" — prettifyPath() collapses ObjectIds,
// numeric ids and tokens to ":id" before looking a path up here.
const PAGE_LABELS = {
  '/': 'Dashboard',
  '/dashboard': 'Dashboard',
  '/user-dashboard': 'Dashboard',

  '/documents': 'Documents',
  '/documents/upload': 'Upload Document',
  '/documents/expiring': 'Expiring Documents',
  '/documents/archived': 'Archived Documents',
  '/documents/:id': 'Document Details',

  '/signatures': 'Signatures',
  '/signatures/requests': 'Signature Requests',
  '/signatures/sign/:id': 'Sign Document',

  '/notifications': 'Notifications',
  '/settings/profile': 'Profile',
  '/billing': 'Billing',
  '/billing/refer': 'Refer & Earn',

  '/admin/users': 'User Management',
  '/admin/departments': 'Departments',
  '/admin/roles': 'Roles',
  '/admin/folders': 'Folders',
  '/admin/categories': 'Categories',
  '/admin/settings': 'Organisation Settings',
  '/admin/document/:id': 'Document View',
  '/admin/policy-documents': 'Policy Documents',
  '/admin/support-tickets': 'Support Tickets',

  '/reports/document-usage': 'Document Usage',
  '/reports/expiry': 'Expiry Report',
  '/reports/storage': 'Storage Usage',
  '/reports/audit-logs': 'Audit Logs',

  '/superadmin/organizations': 'Organisations',
  '/superadmin/analytics': 'Platform Analytics',
  '/superadmin/revenue': 'Revenue Dashboard',
  '/superadmin/all-users': 'All Users',
  '/superadmin/subscriptions': 'Subscriptions',
  '/superadmin/invoices': 'Invoices',
  '/superadmin/trials': 'Trial Management',
  '/superadmin/broadcast': 'Broadcast',
  '/superadmin/platform-audit-logs': 'Platform Audit Logs',
  '/superadmin/system-settings': 'System Settings',
  '/superadmin/google-sso': 'Google SSO',
  '/superadmin/referrals': 'Referrals',
  '/superadmin/plans': 'Plan Management',
  '/superadmin/coupons': 'Coupon Management',
  '/superadmin/policy-templates': 'Policy Templates',
  '/superadmin/contact-messages': 'Leads Management',
  '/superadmin/support-tickets': 'Support Tickets',
  '/superadmin/email-logs': 'Email Logs',
  '/superadmin/visitor-logs': 'Visitor Logs',

  '/login': 'Login',
  '/register': 'Register',
  '/forgot-password': 'Forgot Password',
  '/reset-password': 'Reset Password',
  '/verify-email': 'Verify Email',
  '/pending-verification': 'Pending Verification',
  '/payment': 'Payment',
  '/2fa/setup': 'Two-Factor Setup',
  '/2fa/verify': 'Two-Factor Verification',
};

// A path segment that is really a record id / token rather than a route name.
const looksLikeId = (seg) =>
  /^[a-f0-9]{16,}$/i.test(seg) || // Mongo ObjectId (24) or hex share token
  /^\d+$/.test(seg); // numeric id

/**
 * Turn a raw visitor-log path into a human-friendly page name.
 * Falls back to a Title-Cased last segment for any route not in the map, so a
 * new page still reads reasonably ("/foo/bar-baz" -> "Bar Baz").
 */
export const prettifyPath = (rawPath) => {
  if (!rawPath || typeof rawPath !== 'string') return '—';
  // Drop query string / hash and any trailing slash.
  const clean = rawPath.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (PAGE_LABELS[clean]) return PAGE_LABELS[clean];

  // Collapse dynamic segments to ":id" and retry, so e.g.
  // "/documents/66f0a1..." resolves to "Document Details".
  const normalised = clean
    .split('/')
    .map((seg) => (looksLikeId(seg) ? ':id' : seg))
    .join('/');
  if (PAGE_LABELS[normalised]) return PAGE_LABELS[normalised];

  // Fallback: the last meaningful segment, Title-Cased.
  const segments = normalised.split('/').filter((s) => s && s !== ':id');
  const last = segments[segments.length - 1] || 'Home';
  return last.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

export default prettifyPath;
