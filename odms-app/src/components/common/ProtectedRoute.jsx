import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { isImpersonationRedirecting } from '../../store/impersonationStore.js';
import { hasPermission, isSuperAdmin } from '../../utils/permissions.js';

const ProtectedRoute = ({ requiredRole, requiredRoles, requiredPermission, anyOf, orgScoped }) => {
  const { isAuthenticated, user } = useAuthStore();
  const { selectedOrgId } = useOrgContextStore();
  const location = useLocation();

  // An impersonation session is starting: the auth identity has just swapped to
  // the target user but a full page reload is imminent. Render nothing rather
  // than evaluating role guards against this still-mounted route (which would
  // briefly bounce to /403). The reload lands cleanly on the target dashboard.
  if (isImpersonationRedirecting()) {
    return null;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Org-scoped modules (Documents, E-Signatures) belong to org members. A super
  // admin in "Platform Overview" (no org selected) has no org context and no such
  // module in their sidebar — the sidebar only reveals these once an org IS
  // selected. Mirror that here so direct navigation (e.g. following a stale
  // expiry notification link) can't dead-end them on an org page they can't
  // meaningfully use; send them back to their platform dashboard instead.
  if (orgScoped && isSuperAdmin(user) && !selectedOrgId) {
    return <Navigate to="/dashboard" replace />;
  }

  // Support anyOf — access granted when the user matches ANY of the listed
  // roles OR holds ANY of the listed permissions. Used where a page is reachable
  // either by a legacy role (hr/manager) or by a granular permission, so the
  // guard stays in sync with permission-driven sidebar visibility.
  if (anyOf) {
    const { roles = [], permissions = [] } = anyOf;
    const roleMatch = roles.includes(user?.role?.name);
    const permMatch = permissions.some((p) => hasPermission(user, p));
    if (!roleMatch && !permMatch) {
      return <Navigate to="/403" replace />;
    }
  }

  // Support single requiredRole (string)
  if (requiredRole && user?.role?.name !== requiredRole) {
    return <Navigate to="/403" replace />;
  }

  // Support requiredRoles (array) — user must have one of the listed roles
  if (requiredRoles && Array.isArray(requiredRoles) && requiredRoles.length > 0) {
    if (!requiredRoles.includes(user?.role?.name)) {
      return <Navigate to="/403" replace />;
    }
  }

  // Support requiredPermission — granular permission gate (super_admin and
  // org_admin are auto-granted inside hasPermission).
  if (requiredPermission && !hasPermission(user, requiredPermission)) {
    return <Navigate to="/403" replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
