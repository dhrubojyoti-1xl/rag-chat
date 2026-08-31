export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  ORG_ADMIN: 'org_admin',
  HR: 'hr',
  MANAGER: 'manager',
  EMPLOYEE: 'employee',
  // Platform-level helpdesk role (like a limited Master Admin). Lives in the
  // platform-admin org, assigned by a super admin only. ADDITIVE — it fails
  // every existing admin-only check (isSuperAdmin/isOrgAdmin/hasPermission);
  // its powers come only from the explicit support predicates below.
  SUPPORT: 'support',
};

// Roles that org admin (or super admin) can assign
export const CREATABLE_ROLES = ['org_admin', 'hr', 'manager', 'employee'];

// Roles that HR can create
export const HR_CREATABLE_ROLES = ['employee'];

export const DOCUMENT_STATUS = {
  ACTIVE: 'active',
  ARCHIVED: 'archived',
  EXPIRED: 'expired',
};

export const DOCUMENT_VISIBILITY = {
  PRIVATE: 'private',
  DEPARTMENT: 'department',
  ORGANIZATION: 'organization',
};

export const RENEWAL_STATUS = {
  PENDING: 'pending',
  RENEWED: 'renewed',
  OVERDUE: 'overdue',
};

export const SIGNATURE_STATUS = {
  PENDING: 'pending',
  SIGNED: 'signed',
  DECLINED: 'declined',
  EXPIRED: 'expired',
  FORWARDED: 'forwarded',
};

// Role hierarchy for e-signature requests: who can request signatures from whom
export const SIGNATURE_ROLE_HIERARCHY = {
  employee: ['manager', 'hr'],
  manager: ['hr', 'org_admin'],
  hr: ['org_admin'],
  org_admin: ['org_admin', 'hr', 'manager', 'employee'],
  super_admin: ['org_admin', 'hr', 'manager', 'employee'],
};

export const NOTIFICATION_TYPES = {
  COMMENT: 'comment',
  EXPIRY: 'expiry',
  SIGNATURE: 'signature',
  SHARE: 'share',
  SYSTEM: 'system',
};

export const AUDIT_ACTIONS = {
  CREATE: 'create',
  READ: 'read',
  UPDATE: 'update',
  DELETE: 'delete',
  LOGIN: 'login',
  LOGOUT: 'logout',
  DOWNLOAD: 'download',
  UPLOAD: 'upload',
  SIGN: 'sign',
  SHARE: 'share',
};

export const ALLOWED_FILE_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  // Archives + HTML. ZIP is often reported as one of these two MIME types; some
  // browsers send application/octet-stream, so the upload middleware also falls
  // back to the .zip extension. HTML is stored but only ever served as a download.
  'application/zip',
  'application/x-zip-compressed',
  'text/html',
];

// File extensions to reject even when their MIME type is otherwise allowed.
//   - .jfif → image/jpeg (passes MIME check)
//   - .csv  → text/csv (now removed from MIME list) or sometimes
//             application/vnd.ms-excel (would pass the Excel MIME check)
export const DISALLOWED_DOCUMENT_EXTENSIONS = ['.gif', '.jfif', '.csv'];

// Archive (ZIP) support. Archives get a larger size ceiling than ordinary
// documents (config.upload.maxFileSizeArchive), enforced per-type after multer.
export const ARCHIVE_MIME_TYPES = ['application/zip', 'application/x-zip-compressed'];
export const ARCHIVE_EXTENSIONS = ['.zip'];

// HTML upload extensions (text/html covers the MIME side).
export const HTML_EXTENSIONS = ['.html', '.htm'];

// Types that must NEVER be served inline in the app's origin. HTML can carry
// scripts (stored-XSS risk) and archives aren't renderable — both are always
// sent as a download (Content-Disposition: attachment); HTML is additionally
// served with a neutralised content-type so it can't execute.
export const ATTACHMENT_ONLY_MIME_TYPES = ['text/html', 'application/zip', 'application/x-zip-compressed'];

/** True if a file (by MIME or extension) is a ZIP archive. */
export const isArchiveFile = (file = {}) => {
  const mime = (file.mimetype || file.type || '').toLowerCase();
  const name = (file.originalname || file.name || '').toLowerCase();
  return ARCHIVE_MIME_TYPES.includes(mime) || ARCHIVE_EXTENSIONS.some((ext) => name.endsWith(ext));
};

export const SUBSCRIPTION_STATUS = {
  TRIAL: 'trial',
  ACTIVE: 'active',
  PAST_DUE: 'past_due',
  SUSPENDED: 'suspended',
  CANCELLED: 'cancelled',
  PENDING_PAYMENT: 'pending_payment',
};

// Per-plan user and storage limits
export const PLAN_LIMITS = {
  free:         { maxUsers: 5,   maxStorageBytes: 10 * 1024 ** 3  }, // 10 GB
  starter:      { maxUsers: 25,  maxStorageBytes: 50 * 1024 ** 3  }, // 50 GB
  professional: { maxUsers: 100, maxStorageBytes: 200 * 1024 ** 3 }, // 200 GB
  enterprise:   { maxUsers: null, maxStorageBytes: null          }, // unlimited
};

// Features gated per plan (feature keys)
export const PLAN_FEATURES = {
  free:         ['documents', 'folders', 'basic_notifications'],
  starter:      ['documents', 'folders', 'basic_notifications', 'esignature', 'expiry_tracking', 'email_support'],
  professional: ['documents', 'folders', 'basic_notifications', 'esignature', 'expiry_tracking', 'email_support', 'audit_logs', 'watermarking', 'advanced_roles', '2fa_enforce'],
  enterprise:   ['documents', 'folders', 'basic_notifications', 'esignature', 'expiry_tracking', 'email_support', 'audit_logs', 'watermarking', 'advanced_roles', '2fa_enforce', 'sso', 'api_access', 'on_premise'],
};

export const PLAN_PRICES = {
  free:         { INR: { monthly: 0,    yearly: 0    }, USD: { monthly: 0,  yearly: 0  } },
  starter:      { INR: { monthly: 999,  yearly: 799  }, USD: { monthly: 12, yearly: 10 } },
  professional: { INR: { monthly: 2999, yearly: 2399 }, USD: { monthly: 35, yearly: 28 } },
  enterprise:   null, // custom
};

export const DEFAULT_PERMISSIONS = {
  org_admin: [
    'users:read', 'users:create', 'users:update', 'users:delete',
    'roles:read', 'roles:create', 'roles:update', 'roles:delete',
    'departments:read', 'departments:create', 'departments:update', 'departments:delete',
    'documents:read', 'documents:create', 'documents:update', 'documents:delete', 'documents:download',
    'documents:sign',
    'folders:read', 'folders:create', 'folders:update', 'folders:delete',
    'policies:read', 'policies:view', 'policies:download', 'policies:create', 'policies:submit',
    'audit:read',
    'reports:read',
    'settings:read', 'settings:update',
  ],
  hr: [
    'users:read', 'users:create', 'users:update',
    'departments:read',
    'documents:read', 'documents:create', 'documents:update', 'documents:download', 'documents:sign',
    'folders:read', 'folders:create',
    'policies:read', 'policies:view', 'policies:download', 'policies:create', 'policies:submit',
    'comments:read', 'comments:create', 'comments:update', 'comments:delete',
    'reports:read',
  ],
  manager: [
    'documents:read', 'documents:create', 'documents:update', 'documents:download',
    'documents:sign',
    'folders:read', 'folders:create', 'folders:update',
    'policies:read', 'policies:view', 'policies:download',
    'comments:read', 'comments:create', 'comments:update', 'comments:delete',
    'reports:read',
  ],
  employee: [
    'documents:read', 'documents:create', 'documents:update', 'documents:download', 'documents:sign',
    'folders:read', 'folders:create',
    'policies:read', 'policies:view', 'policies:download',
    'comments:read', 'comments:create', 'comments:update', 'comments:delete',
  ],
};
