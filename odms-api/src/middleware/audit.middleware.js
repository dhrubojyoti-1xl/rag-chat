import prisma from '../config/database.js';

// Paths to never audit (noise / internal / token refresh)
// '/impersonate' covers both starting and ending a "view as" session — those
// endpoints write their own explicit impersonate_start / impersonate_end
// events, so the generic auto-logged CREATE would just be duplicate noise.
const SKIP_PATHS = ['/api/auth/refresh', '/api/auth/token', '/impersonate'];

// Normalize IP — convert IPv6 loopback to readable form
const normalizeIp = (ip) => {
  if (!ip) return null;
  if (ip === '::1' || ip === '::ffff:127.0.0.1') return '127.0.0.1 (localhost)';
  if (ip.startsWith('::ffff:')) return ip.replace('::ffff:', '');
  return ip;
};

/**
 * Robustly extract the real client IP across proxy hops.
 *
 * X-Forwarded-For header format: "client, proxy1, proxy2, ..."
 * The FIRST entry is always the original client. Express's `req.ip` can return
 * the wrong hop when the `trust proxy` setting doesn't match the actual proxy
 * chain (Cloudflare → EasyPanel → app, for example), which makes every user
 * appear to share the same IP. Reading X-Forwarded-For directly avoids that.
 */
export const getClientIp = (req) => {
  // Cloudflare sets the true client IP here and strips any client-supplied copy,
  // so it's the most trustworthy source when the app sits behind Cloudflare.
  const cfIp = req.headers['cf-connecting-ip'];
  if (cfIp) return normalizeIp(cfIp.trim());

  // Cloudflare Enterprise / Akamai equivalent.
  const trueClientIp = req.headers['true-client-ip'];
  if (trueClientIp) return normalizeIp(trueClientIp.trim());

  // Generic proxy header: "client, proxy1, proxy2". The FIRST entry is the
  // original client. (Spoofable if not behind a trusted proxy, but the CF
  // headers above take precedence when present.)
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const firstHop = forwarded.split(',')[0].trim();
    if (firstHop) return normalizeIp(firstHop);
  }

  // nginx-style single real-IP header.
  const realIp = req.headers['x-real-ip'];
  if (realIp) return normalizeIp(realIp.trim());

  return normalizeIp(req.ip || req.connection?.remoteAddress);
};

/**
 * Route-specific audit middleware (manual usage on individual routes).
 * Usage: router.post('/', auditLog('create', 'Document'), createDocument);
 */
export const auditLog = (action, entityType) => {
  return async (req, res, next) => {
    const originalJson = res.json.bind(res);

    res.json = function (data) {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        const logEntry = {
          orgId: req.user?.orgId || null,
          userId: req.user?.id || null,
          action,
          entityType,
          entityId: req.params?.id || req.params?.requestId || data?.data?.id || null,
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'],
          details: {
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
          },
        };

        prisma.auditLog.create({ data: logEntry }).catch((err) => {
          console.error('Audit log error:', err.message);
        });
      }

      return originalJson(data);
    };

    next();
  };
};

/**
 * Map URL path segments to entity type names.
 */
const PATH_TO_ENTITY = {
  documents: 'Document',
  users: 'User',
  organizations: 'Organisation',
  folders: 'Folder',
  categories: 'Category',
  departments: 'Department',
  tags: 'Tag',
  roles: 'Role',
  signatures: 'Signature',
  workflows: 'Workflow',
  comments: 'Comment',
  shares: 'Share',
  versions: 'Version',
  notifications: 'Notification',
  auth: 'Auth',
  settings: 'Settings',
};

/**
 * Map super-admin sub-route segments (the part after /superadmin/) to a readable
 * entity type. Without this, every /superadmin/* mutation is auto-labelled with
 * the generic 'superadmin' entity, which the audit log then renders as a "super
 * admin account" action — e.g. sending a Broadcast showed up as "created a new
 * super admin account". Keyed by pathParts[1].
 */
const SUPERADMIN_SUBPATH_TO_ENTITY = {
  broadcast: 'Broadcast',
  settings: 'System Settings',
  orgs: 'Organisation',
  users: 'User',
  plans: 'Plan',
  subscriptions: 'Subscription',
  trials: 'Trial',
  smtp: 'SMTP Settings',
  'usage-report': 'Usage Report',
  'activity-reminders': 'Activity Reminder',
  'inactivity-reminders': 'Inactivity Reminder',
  'country-packages': 'Country Package',
  coupons: 'Coupon',
  'contact-messages': 'Contact Message',
  tickets: 'Support Ticket',
};

/**
 * Map HTTP method to action verb.
 */
const METHOD_TO_ACTION = {
  POST: 'create',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
};

/**
 * Detect a more specific action from the URL path.
 * e.g., /api/signatures/requests/:id/sign → "sign"
 *       /api/auth/login → "login"
 *       /api/organizations/:id/suspend → "suspend"
 */
const SPECIAL_ACTIONS = {
  login: 'login',
  logout: 'logout',
  'verify-2fa': 'verify_2fa',
  'setup-2fa': 'setup_2fa',
  'confirm-2fa-setup': 'confirm_2fa',
  refresh: 'refresh_token',
  sign: 'sign',
  decline: 'decline',
  upload: 'upload',
  download: 'download',
  approve: 'approve',
  reject: 'reject',
  cancel: 'cancel',
  // Permanent delete (from archive) → shown as "Purge" in the audit UI; restore
  // → "Restore". Covers /documents/:id/permanent, /org-policies/:id/permanent,
  // /policy-templates/:id/permanent and the /restore routes.
  permanent: 'permanent_delete',
  restore: 'restore',
  suspend: 'suspend',
  activate: 'activate',
  renew: 'renew',
  share: 'share',
  'resend-credentials': 'resend_credentials',
  'profile': 'update',
  'change-password': 'update',
};

/**
 * Global audit middleware — automatically logs all successful mutations (POST/PUT/DELETE).
 * Apply once in app.js: app.use('/api', globalAuditLog);
 */
export const globalAuditLog = (req, res, next) => {
  // Only audit mutations, skip GET/HEAD/OPTIONS
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return next();
  }

  // Skip noisy internal paths (token refresh, etc.)
  const cleanPath = req.originalUrl.split('?')[0];
  if (SKIP_PATHS.some((p) => cleanPath.endsWith(p) || cleanPath.includes(p))) {
    return next();
  }

  // Skip notification mutations (mark-read / mark-all-read / dismiss). These are
  // system-generated, high-volume, and carry no audit value — they were
  // cluttering the trail with "Updated Notification" rows every time a user read
  // an alert.
  if (/^\/api\/notifications(\/|$)/.test(cleanPath)) {
    return next();
  }

  const originalJson = res.json.bind(res);

  res.json = function (data) {
    // Only log successful responses
    if (res.statusCode >= 200 && res.statusCode < 400) {
      // Parse the URL path to determine entity type and action
      const pathParts = req.originalUrl
        .replace(/^\/api\//, '')
        .split('?')[0]
        .split('/')
        .filter(Boolean);

      // First meaningful segment = entity type
      const entitySegment = pathParts[0] || 'unknown';
      let entityType = PATH_TO_ENTITY[entitySegment] || entitySegment;

      // Override entity type for auth sub-routes
      if (entitySegment === 'auth') {
        const subPath = pathParts[1] || '';
        if (subPath === 'profile' || subPath === 'change-password') {
          entityType = 'Profile';
        } else if (subPath === 'logout') {
          entityType = 'Session';
        } else if (subPath === 'login') {
          entityType = 'Session';
        } else if (subPath === 'setup-2fa' || subPath === 'confirm-2fa-setup' || subPath === 'verify-2fa') {
          entityType = 'Two-Factor Auth';
        } else if (subPath === 'forgot-password' || subPath === 'reset-password') {
          entityType = 'Password Reset';
        }
      }

      // Super-admin (platform) sub-routes. Like `auth` above, the first segment
      // ('superadmin') is too generic — leaving it would log every platform
      // mutation as a "super admin account" action (e.g. a Broadcast showed up
      // as "created a new super admin account"). Derive the real entity from the
      // sub-path instead, falling back to a title-cased version of it so a new
      // route is never mislabelled as a super-admin-account action.
      if (entitySegment === 'superadmin') {
        const subPath = pathParts[1] || '';
        entityType =
          SUPERADMIN_SUBPATH_TO_ENTITY[subPath] ||
          (subPath
            ? subPath.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
            : 'Platform Admin');
      }

      // Detect action: check for special action keywords in the path, else use HTTP method
      let action = METHOD_TO_ACTION[req.method] || req.method.toLowerCase();
      for (const part of pathParts) {
        if (SPECIAL_ACTIONS[part]) {
          action = SPECIAL_ACTIONS[part];
          break;
        }
      }

      // Extract entity ID from route params or response data
      const entityId =
        req.params?.id ||
        req.params?.requestId ||
        data?.data?.id ||
        data?.data?.document?.id ||
        data?.data?.signatureRequest?.id ||
        null;

      // Login is unauthenticated (no req.user yet), so the entry would otherwise
      // log as "System" with no organisation. Fall back to the user returned in
      // the response so the login event is attributed to the right user/org.
      const respUser = data?.data?.user || null;

      const logEntry = {
        orgId: req.user?.orgId || respUser?.orgId || null,
        userId: req.user?.id || respUser?.id || null,
        action,
        entityType,
        entityId: entityId || null,
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
        details: {
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
        },
      };

      // Fire and forget
      prisma.auditLog.create({ data: logEntry }).catch((err) => {
        console.error('Audit log error:', err.message);
      });
    }

    return originalJson(data);
  };

  next();
};
