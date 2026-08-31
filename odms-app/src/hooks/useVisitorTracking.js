import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api.js';
import { useAuthStore } from '../store/authStore.js';
import { useImpersonationStore } from '../store/impersonationStore.js';
import { getSessionId } from '../utils/visitorTrack.js';

/**
 * Fire-and-forget page-view tracking. Mounted once in the authenticated shell.
 * Sends one event per route change with the time spent on the previous page.
 * Never throws and never blocks rendering. Skips tracking while a super admin
 * is impersonating a user, so those views aren't attributed to that user.
 */
export const useVisitorTracking = () => {
  const location = useLocation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const impersonating = useImpersonationStore((s) => s.active);
  const lastNavRef = useRef({ at: Date.now() });

  useEffect(() => {
    if (!isAuthenticated || impersonating) return;

    const sessionId = getSessionId();
    if (!sessionId) return;

    const now = Date.now();
    const durationMs = now - (lastNavRef.current.at || now);
    lastNavRef.current = { at: now };

    api
      .post('/track', {
        sessionId,
        path: location.pathname + (location.search || ''),
        pageTitle: typeof document !== 'undefined' ? document.title : undefined,
        referrer: typeof document !== 'undefined' ? document.referrer : undefined,
        durationMs,
        eventType: 'page_view',
      })
      .catch(() => {
        // Tracking is best-effort — ignore failures.
      });
    // Only re-run when the path/search changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, isAuthenticated, impersonating]);
};

export default useVisitorTracking;
