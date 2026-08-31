import api from '../services/api.js';

const SESSION_KEY = 'odms-visitor-session';

// One stable session id per browser tab session (cleared when the tab closes).
// Shared by page-view tracking (useVisitorTracking) and auth-event tracking
// below, so a session's login → page views → logout all correlate.
export const getSessionId = () => {
  try {
    let id = sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `s_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
};

// Fire-and-forget auth-event tracking (login / logout) so those events show up
// in Visitor Logs (Event filter + session journey), alongside page views.
// The token is passed in explicitly and attached to the request, so a logout
// event is still authenticated even though the caller clears auth state
// immediately afterwards (the request interceptor would otherwise read the
// already-cleared token). Best-effort — never throws, never blocks auth.
export const trackAuthEvent = (eventType, token) => {
  try {
    const sessionId = getSessionId();
    if (!sessionId || !token) return;
    api
      .post(
        '/track',
        {
          sessionId,
          path: typeof window !== 'undefined' ? window.location.pathname : '/',
          pageTitle: typeof document !== 'undefined' ? document.title : undefined,
          eventType,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      )
      .catch(() => {
        // Tracking is best-effort — ignore failures.
      });
  } catch {
    // Never let tracking disrupt the auth flow.
  }
};
