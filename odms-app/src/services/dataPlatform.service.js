import api from './api.js';

/**
 * Master-Admin management of SoftwareWatch data-platform consumers + API keys.
 * Backs the read-only cross-tenant gateway at /api/software-watch/v1.
 * All routes are platform-admin guarded on the server.
 */
const BASE = '/v1/platform/data-platforms';

const dataPlatformService = {
  // Domains + valid scope strings, for the scope picker.
  getCatalog: () => api.get(`${BASE}/catalog`),

  // Consumers (each with its sanitised keys — the key hash is never returned).
  listConsumers: () => api.get(BASE),

  // Create a consumer + its first key. Response includes raw_key (shown once).
  createConsumer: (payload) => api.post(BASE, payload),

  // Add another key to a consumer. Response includes raw_key (shown once).
  addKey: (consumerId, payload) => api.post(`${BASE}/${consumerId}/keys`, payload),

  // Rename / enable / disable a consumer.
  updateConsumer: (consumerId, payload) => api.patch(`${BASE}/${consumerId}`, payload),

  // Update a key's scopes / allowed IPs / enabled / expiry / label.
  updateKey: (consumerId, keyId, payload) => api.patch(`${BASE}/${consumerId}/keys/${keyId}`, payload),

  // Revoke a key (disabled + timestamped; row kept for audit).
  revokeKey: (consumerId, keyId) => api.delete(`${BASE}/${consumerId}/keys/${keyId}`),

  // Hard-delete a consumer and all its keys.
  deleteConsumer: (consumerId) => api.delete(`${BASE}/${consumerId}`),
};

export default dataPlatformService;
