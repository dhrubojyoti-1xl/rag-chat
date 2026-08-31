import { useEffect, useRef, useCallback } from 'react';
import { message } from 'antd';
import { useAuthStore } from '../store/authStore.js';
import { useImpersonationStore } from '../store/impersonationStore.js';
import api from '../services/api.js';

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'scroll', 'touchstart'];
const CHECK_INTERVAL = 30 * 1000; // Check every 30 seconds
const DEFAULT_TIMEOUT = 60; // 1 hour default

export const useSessionTimeout = () => {
  const { user, logout, isAuthenticated } = useAuthStore();
  const lastActivityRef = useRef(Date.now());
  const timeoutMinutesRef = useRef(DEFAULT_TIMEOUT);
  const timerRef = useRef(null);

  // Fetch org session timeout setting
  useEffect(() => {
    if (!isAuthenticated || !user) return;

    const fetchTimeout = async () => {
      try {
        const res = await api.get('/org-settings/authentication');
        const val = res.data?.data?.value;
        if (val?.sessionTimeout) {
          timeoutMinutesRef.current = val.sessionTimeout;
        }
      } catch {
        // Use default timeout
      }
    };

    fetchTimeout();
  }, [isAuthenticated, user]);

  // Track user activity
  const handleActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !user) return;
    // While a Super Admin is in a read-only "view as" session, never auto-logout
    // on inactivity — the session must end ONLY via the "Exit view-as" button.
    if (useImpersonationStore.getState().active) return;

    // Listen for user activity
    ACTIVITY_EVENTS.forEach((event) => {
      document.addEventListener(event, handleActivity, { passive: true });
    });

    // Periodically check for inactivity
    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      const timeoutMs = timeoutMinutesRef.current * 60 * 1000;

      if (elapsed >= timeoutMs) {
        clearInterval(timerRef.current);
        message.warning('Your session has expired due to inactivity. Please sign in again.');
        setTimeout(() => {
          logout();
          window.location.href = '/login';
        }, 1500);
      }
    }, CHECK_INTERVAL);

    return () => {
      ACTIVITY_EVENTS.forEach((event) => {
        document.removeEventListener(event, handleActivity);
      });
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isAuthenticated, user, logout, handleActivity]);
};
