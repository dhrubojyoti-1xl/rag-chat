import ApiError from '../utils/ApiError.js';
import { ROLES } from '../utils/constants.js';

// Check if user has specific permission(s)
export const hasPermission = (...requiredPermissions) => {
  return (req, res, next) => {
    const user = req.user;

    if (!user) {
      return next(new ApiError(401, 'Authentication required'));
    }

    // Super admin bypasses all permission checks
    if (user.role?.name === ROLES.SUPER_ADMIN) {
      return next();
    }

    // Org admin has all org-level permissions
    if (user.role?.name === ROLES.ORG_ADMIN) {
      return next();
    }

    const userPermissions = user.role?.permissions || [];

    const hasAll = requiredPermissions.every(perm =>
      userPermissions.includes(perm)
    );

    if (!hasAll) {
      return next(new ApiError(403, 'Insufficient permissions'));
    }

    next();
  };
};

// Check if user has any of the specified roles
export const hasRole = (...roles) => {
  return (req, res, next) => {
    const user = req.user;

    if (!user) {
      return next(new ApiError(401, 'Authentication required'));
    }

    if (!roles.includes(user.role?.name)) {
      return next(new ApiError(403, 'Insufficient role level'));
    }

    next();
  };
};

// Only super admin
export const isSuperAdmin = (req, res, next) => {
  if (req.user?.role?.name !== ROLES.SUPER_ADMIN) {
    return next(new ApiError(403, 'Super admin access required'));
  }
  next();
};

// Only org admin or super admin
export const isOrgAdmin = (req, res, next) => {
  const roleName = req.user?.role?.name;
  if (roleName !== ROLES.ORG_ADMIN && roleName !== ROLES.SUPER_ADMIN) {
    return next(new ApiError(403, 'Organisation admin access required.'));
  }
  next();
};

// ─── Support role predicates (single source of truth) ───────────────────────
// The support role is a platform-level helpdesk. These are the ONLY places that
// grant it anything; it deliberately fails isSuperAdmin/isOrgAdmin/hasPermission.

/** True for the platform support role. */
export const isSupportUser = (user) => user?.role?.name === ROLES.SUPPORT;

/** Support OR super admin — may see the cross-org submissions queue + users list. */
export const canViewAllSubmissions = (user) =>
  user?.role?.name === ROLES.SUPPORT || user?.role?.name === ROLES.SUPER_ADMIN;

/** Route guard: support OR super admin. Used on the submissions queue + read-only users list. */
export const isSupportOrSuperAdmin = (req, res, next) => {
  if (!canViewAllSubmissions(req.user)) {
    return next(new ApiError(403, 'Support or super admin access required.'));
  }
  next();
};
