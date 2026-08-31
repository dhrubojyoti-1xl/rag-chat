import jwt from 'jsonwebtoken';
import config from '../config/index.js';
import { getSystemSettings } from '../utils/systemSettings.js';

/**
 * Check the Authorization Bearer token (if present) and return true when it
 * decodes to a super-admin role. This middleware runs GLOBALLY in app.js,
 * BEFORE any per-route auth middleware has populated `req.user`, so we have
 * to inspect the JWT ourselves to know whether to bypass.
 */
const requesterIsSuperAdmin = (req) => {
  // Already authenticated by an earlier middleware? Use it.
  if (req.user?.role?.name === 'super_admin' || req.user?.isSuperAdmin) {
    return true;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;

  try {
    const token = authHeader.slice(7);
    const decoded = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
    // generateTokens() signs the access token with { userId, orgId, role: user.role.name }
    return decoded?.role === 'super_admin';
  } catch {
    // Invalid / expired token — let the auth middleware handle it later; for
    // the maintenance check we just treat them as not-super-admin.
    return false;
  }
};

/**
 * Decide whether maintenance is *currently* in effect, factoring in the
 * optional schedule window (maintenanceStartAt / maintenanceEndAt).
 *
 * Rules:
 *  - maintenanceMode === false → never active.
 *  - Both timestamps null → active immediately and indefinitely (legacy).
 *  - Only start set → active from start onward.
 *  - Only end set → active until end.
 *  - Both set → active inside the [start, end] window only.
 */
const isMaintenanceCurrentlyActive = (settings) => {
  if (!settings.maintenanceMode) return false;

  const now = Date.now();
  const startMs = settings.maintenanceStartAt
    ? new Date(settings.maintenanceStartAt).getTime()
    : null;
  const endMs = settings.maintenanceEndAt
    ? new Date(settings.maintenanceEndAt).getTime()
    : null;

  if (startMs && now < startMs) return false; // scheduled but not started yet
  if (endMs && now > endMs) return false; // scheduled window has passed
  return true;
};

/**
 * Maintenance Mode Middleware — INFORMATIONAL ONLY.
 *
 * Maintenance no longer blocks anyone. When a super admin turns it on, every
 * user stays logged in with full access and simply sees a banner (frontend
 * MaintenanceGate) plus receives a notification + email (superadmin service).
 * So this guard is now a pass-through: it never returns 503.
 *
 * The helpers above (requesterIsSuperAdmin, isMaintenanceCurrentlyActive) are
 * retained because the public /system-status endpoint and other callers still
 * reason about the schedule window; only the *blocking* behaviour was removed.
 *
 * Kept as a mounted no-op (rather than deleted from app.js) so re-enabling a
 * hard block later is a one-function change, not a routing change.
 */
export const maintenanceGuard = async (req, res, next) => next();

// Exported for potential reuse / tests; no longer used to block traffic.
export { isMaintenanceCurrentlyActive, requesterIsSuperAdmin };
