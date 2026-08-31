import axios from 'axios';
import { useAuthStore } from '../store/authStore.js';
import { useOrgContextStore } from '../store/orgContextStore.js';
import { useImpersonationStore } from '../store/impersonationStore.js';

// In dev: Vite proxy handles /api → backend, so '/api' works
// In prod: VITE_API_URL must point to the backend (e.g. https://your-api.host)
const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : '/api';

// Serialize query params with strict RFC-3986 percent-encoding.
//
// axios's default serializer turns encoded spaces into `+` and leaves the
// `+`/space distinction ambiguous, so a search term containing `+` (e.g. an
// email like "name+2@gmail.com") arrives at the server with the `+` decoded
// to a SPACE — breaking searches. encodeURIComponent emits `%2B` for `+` and
// `%20` for space, both of which the server decodes back unambiguously.
// Function form is used so it works across axios major versions.
const paramsSerializer = (params) => {
  const parts = [];
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    const enc = (v) => `${encodeURIComponent(key)}=${encodeURIComponent(v)}`;
    if (Array.isArray(value)) value.forEach((v) => parts.push(enc(v)));
    else parts.push(enc(value));
  });
  return parts.join('&');
};

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
  // axios v1 expects the OBJECT form `{ serialize }`. A bare function is
  // ignored (which is why `+` in search terms was still being mangled).
  paramsSerializer: { serialize: paramsSerializer },
});

// Request interceptor - attach token
api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Super admin org context override — not while impersonating, where the
    // token is already scoped to the target user's org.
    if (!useImpersonationStore.getState().active) {
      const selectedOrgId = useOrgContextStore.getState().selectedOrgId;
      if (selectedOrgId) {
        config.headers['X-Org-Id'] = selectedOrgId;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor - handle token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Handle blob responses - parse error from blob if needed
    if (error.response && error.response.config?.responseType === 'blob' && error.response.data instanceof Blob) {
      try {
        const text = await error.response.data.text();
        const json = JSON.parse(text);
        error.response.data = json;
        if (json.statusCode) error.response.status = json.statusCode;
      } catch (e) {
        // Not JSON, keep as-is
      }
    }

    // IP Blocker — a 403 with a GEO_BLOCKED error means this account can't be
    // used from the current country. Log the user out and send them to a block
    // page carrying the reason, so they aren't stuck hammering protected routes.
    if (error.response?.status === 403) {
      const errs = error.response.data?.errors;
      const geo = Array.isArray(errs) ? errs.find((e) => e?.code === 'GEO_BLOCKED') : null;
      if (geo) {
        try { useAuthStore.getState().logout(); } catch { /* noop */ }
        const msg = encodeURIComponent(error.response.data?.message || 'Access restricted in your region.');
        window.location.href = `/blocked?reason=${msg}`;
        return Promise.reject(error);
      }
    }

    // Handle 402 Payment Required — redirect to payment page
    if (error.response?.status === 402) {
      try {
        const data = JSON.parse(error.response.data?.message || '{}');
        if (data.code === 'PAYMENT_REQUIRED' && data.orgSlug) {
          window.location.href = `/payment?org=${data.orgSlug}&plan=${data.plan}`;
          return Promise.reject(error);
        }
      } catch {
        // Not JSON, let it through as normal error
      }
    }

    // Impersonation token expired (no refresh token exists for it) — drop back
    // to the super admin session instead of refreshing or logging out.
    if (error.response?.status === 401 && useImpersonationStore.getState().active) {
      useImpersonationStore.getState().stop();
      window.location.href = '/superadmin/organizations';
      return Promise.reject(error);
    }

    // Only PRE-auth endpoints (no token or a temporary 2FA/reset token) should
    // skip the refresh flow. Authenticated endpoints like /auth/me,
    // /auth/profile, /auth/change-password and /auth/logout DO carry the real
    // access token, so a 401 there means it expired and must be refreshed —
    // otherwise the user sees a raw "Token has expired" error (e.g. on the
    // Change Password page) instead of a transparent token refresh.
    const NO_REFRESH_PATHS = [
      '/auth/login',
      '/auth/verify-2fa',
      '/auth/setup-2fa',
      '/auth/confirm-2fa-setup',
      '/auth/refresh',
      '/auth/forgot-password',
      '/auth/reset-password',
    ];
    const reqUrl = originalRequest.url || '';
    const isAuthEndpoint = NO_REFRESH_PATHS.some((p) => reqUrl.startsWith(p));
    if (error.response?.status === 401 && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;

      try {
        const refreshToken = useAuthStore.getState().refreshToken;
        if (!refreshToken) {
          useAuthStore.getState().logout();
          window.location.href = '/login';
          return Promise.reject(error);
        }

        const response = await axios.post(`${API_BASE}/auth/refresh`, { refreshToken });
        const { accessToken, refreshToken: newRefreshToken } = response.data.data;

        useAuthStore.getState().setTokens(accessToken, newRefreshToken);

        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        useAuthStore.getState().logout();
        window.location.href = '/login';
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
