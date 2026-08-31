import api from './api.js';

/**
 * Company Assistant API client.
 *
 * Every call goes through the app's own authenticated backend — there is no
 * direct call to any AI provider from the browser, and no AI credential exists
 * in this bundle. The backend decides which company documents the signed-in
 * employee may search.
 */
const assistantService = {
  // Is the assistant configured on this deployment? Returns booleans only.
  getStatus: () => api.get('/assistant/status'),

  // Ask a question. `history` is the current chat session's prior turns; it is
  // bounded and sanitised again server-side and cannot widen what is searched.
  ask: (question, history = []) => api.post('/assistant/ask', { question, history }),

  // Summarise one document the user is authorised to open.
  summariseDocument: (documentId) => api.post(`/assistant/documents/${documentId}/summary`),

  // Org admin: index coverage and health.
  getIndexStatus: () => api.get('/assistant/index-status'),

  // Org admin: build or refresh the organisation's index (runs in background).
  reindex: (force = false) => api.post('/assistant/reindex', { force }),
};

export default assistantService;
