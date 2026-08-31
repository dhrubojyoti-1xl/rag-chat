import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { trackAuthEvent } from '../utils/visitorTrack.js';

export const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      tempToken: null, // for 2FA flow
      requires2FA: false,
      requires2FASetup: false,
      // Company switcher: companies this identity belongs to + the active one.
      // Empty/one company => switcher hidden.
      memberships: [],
      activeOrgId: null,

      setUser: (user) => set({ user, isAuthenticated: true }),

      // /auth/me returns { user, activeOrgId, memberships } but no tokens — keep
      // the switcher populated across reloads without disturbing the session.
      setUserContext: ({ user, activeOrgId, memberships }) =>
        set((state) => ({
          user,
          isAuthenticated: true,
          activeOrgId: activeOrgId ?? state.activeOrgId,
          memberships: memberships ?? state.memberships,
        })),

      setTokens: (accessToken, refreshToken) =>
        set({ accessToken, refreshToken, isAuthenticated: true }),

      setLoginResponse: (data) => {
        // A 2FA step is NOT an authenticated session yet — only a tempToken. Clear
        // any lingering authenticated state (e.g. a stale persisted session from
        // before the org enabled 2FA) so the app doesn't treat the user as logged
        // in and skip the 2FA screen (which would then 401 and bounce to sign-in).
        if (data.requires2FA) {
          set({
            tempToken: data.tempToken, requires2FA: true, requires2FASetup: false,
            isAuthenticated: false, accessToken: null, refreshToken: null, user: null,
          });
        } else if (data.requires2FASetup) {
          set({
            tempToken: data.tempToken, requires2FASetup: true, requires2FA: false,
            isAuthenticated: false, accessToken: null, refreshToken: null, user: null,
          });
        } else if (data.accessToken) {
          set({
            accessToken: data.accessToken,
            refreshToken: data.refreshToken,
            user: data.user,
            isAuthenticated: true,
            requires2FA: false,
            requires2FASetup: false,
            tempToken: null,
            memberships: data.memberships ?? [],
            activeOrgId: data.activeOrgId ?? null,
          });
          // Record a "login" visitor event (best-effort) now that the token is
          // set, so it shows up in Visitor Logs' Event filter and journeys.
          trackAuthEvent('login', data.accessToken);
        }
      },

      logout: () => {
        // Emit a "logout" visitor event BEFORE clearing auth so the request is
        // still authenticated (the token is passed explicitly). Best-effort.
        trackAuthEvent('logout', get().accessToken);
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
          tempToken: null,
          requires2FA: false,
          requires2FASetup: false,
          memberships: [],
          activeOrgId: null,
        });
      },
    }),
    {
      name: 'odms-auth',
      partialize: (state) => ({
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
        tempToken: state.tempToken,
        requires2FA: state.requires2FA,
        requires2FASetup: state.requires2FASetup,
        memberships: state.memberships,
        activeOrgId: state.activeOrgId,
      }),
    }
  )
);
