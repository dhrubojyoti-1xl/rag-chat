import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useAuthStore } from './authStore.js';

// Set true the instant an impersonation hard-redirect begins. During the split
// second between swapping the auth identity (to the target user) and the full
// page reload, the super-admin-only route we're still mounted on would see a
// non-super-admin role and bounce to /403 — a brief flash. Route guards check
// this flag and render nothing instead. The hard reload re-initialises this
// module, so the flag resets to false automatically on the next page load.
let _redirecting = false;
export const isImpersonationRedirecting = () => _redirecting;

// Manages a super admin's read-only "view as user" session.
//
// On start we stash the real super-admin session (tokens + user) as `backup`
// and overwrite the auth store with the short-lived impersonation token and the
// target user, so the entire app renders exactly as that user sees it. On stop
// (manual exit or token expiry) we restore the backup. Persisted so a page
// reload mid-session keeps both identities.
export const useImpersonationStore = create(
  persist(
    (set, get) => ({
      active: false,
      impersonatedUser: null,
      backup: null, // { accessToken, refreshToken, user }

      start: ({ token, user }) => {
        // Flag the in-flight redirect so route guards don't flash /403 while the
        // auth identity changes under the still-mounted super-admin route.
        _redirecting = true;
        const auth = useAuthStore.getState();
        const backup = {
          accessToken: auth.accessToken,
          refreshToken: auth.refreshToken,
          user: auth.user,
        };
        set({ active: true, impersonatedUser: user, backup });
        // No refresh token while impersonating — when the 30m token expires the
        // api interceptor restores the super admin session instead of refreshing.
        useAuthStore.setState({
          accessToken: token,
          refreshToken: null,
          user,
          isAuthenticated: true,
        });
      },

      stop: () => {
        const { backup } = get();
        if (backup) {
          useAuthStore.setState({
            accessToken: backup.accessToken,
            refreshToken: backup.refreshToken,
            user: backup.user,
            isAuthenticated: true,
          });
        }
        set({ active: false, impersonatedUser: null, backup: null });
      },
    }),
    { name: 'odms-impersonation' }
  )
);
