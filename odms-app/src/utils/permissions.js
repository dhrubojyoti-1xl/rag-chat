import { ROLES } from './constants.js';

export const hasPermission = (user, permission) => {
  if (!user || !user.role) return false;
  if (user.role.name === ROLES.SUPER_ADMIN) return true;
  if (user.role.name === ROLES.ORG_ADMIN) return true;
  const permissions = user.role.permissions || [];
  return permissions.includes(permission);
};

export const hasRole = (user, ...roles) => {
  if (!user || !user.role) return false;
  return roles.includes(user.role.name);
};

export const isSuperAdmin = (user) => hasRole(user, ROLES.SUPER_ADMIN);
export const isOrgAdmin = (user) => hasRole(user, ROLES.ORG_ADMIN, ROLES.SUPER_ADMIN);
// Platform support role. Additive — never grants org/super admin capabilities.
export const isSupport = (user) => hasRole(user, ROLES.SUPPORT);
// May view the cross-org submissions queue + read-only users list.
export const canViewAllSubmissions = (user) => hasRole(user, ROLES.SUPPORT, ROLES.SUPER_ADMIN);
export const isHR = (user) => hasRole(user, ROLES.HR);
export const isManager = (user) => hasRole(user, ROLES.MANAGER);
export const isEmployee = (user) => hasRole(user, ROLES.EMPLOYEE);
export const isHROrAdmin = (user) => hasRole(user, ROLES.HR, ROLES.ORG_ADMIN, ROLES.SUPER_ADMIN);

/**
 * Check if user can manage users (org admin or HR)
 */
export const canManageUsers = (user) => isHROrAdmin(user);
