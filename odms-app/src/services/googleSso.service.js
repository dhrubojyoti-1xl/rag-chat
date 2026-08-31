import api from './api.js';

// ─── Super Admin: configuration ─────────────────────────────────────────────

export const getGoogleSsoSettings = () => api.get('/superadmin/google-sso');

export const updateGoogleSsoSettings = (payload) =>
  api.put('/superadmin/google-sso', payload);

// ─── Login flow ─────────────────────────────────────────────────────────────

// Full-page redirect to the API, which redirects on to Google. Not an axios
// call — the browser itself must navigate for the OAuth handshake.
export const beginGoogleSignIn = () => {
  window.location.href = `${api.defaults.baseURL}/auth/google`;
};

// Trade the one-time handoff token (from the callback URL fragment) for a real
// session. Returns the same shape as POST /auth/login.
export const exchangeGoogleToken = (token) =>
  api.post('/auth/google/exchange', { token });
