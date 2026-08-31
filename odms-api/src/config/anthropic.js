import Anthropic from '@anthropic-ai/sdk';
import config from './index.js';

/**
 * Anthropic (Claude) client — SERVER SIDE ONLY.
 *
 * The API key lives in the backend environment and never leaves it: the browser
 * talks to /api/assistant/*, which is authenticated, authorised, and does the
 * retrieval itself. No frontend bundle, response body, or error message ever
 * carries the key (see `describeProviderError`, which deliberately discards the
 * provider's own text).
 *
 * The client is created lazily and memoised, so importing this module on a
 * deployment that has no key configured is harmless — the feature simply
 * reports itself as unavailable.
 */

let cachedClient = null;

/** True when the Company Assistant has been provisioned on this deployment. */
export const isAssistantConfigured = () => Boolean(config.assistant.anthropic.apiKey);

/**
 * The shared Anthropic client, or null when no key is configured.
 * Callers must handle null rather than assume the feature is on.
 */
export const getAnthropicClient = () => {
  if (!isAssistantConfigured()) return null;
  if (cachedClient) return cachedClient;

  cachedClient = new Anthropic({
    apiKey: config.assistant.anthropic.apiKey,
    timeout: config.assistant.anthropic.timeoutMs,
    maxRetries: config.assistant.anthropic.maxRetries,
  });
  return cachedClient;
};

/** Test seam: swap in a stub client (and reset with `null`). */
export const __setAnthropicClientForTests = (client) => {
  cachedClient = client;
};

/**
 * Map a provider failure onto a stable, non-leaking shape.
 *
 * Two rules, both deliberate:
 *   1. `userMessage` never contains the provider's own error text. A raw
 *      Anthropic message can echo prompt fragments (which contain company
 *      document text) and identifies the vendor and key state to an employee.
 *   2. `logMessage` is what goes to the server log — provider text is fine
 *      there, but the prompt is never logged (see llm.service).
 *
 * @param {unknown} error
 * @returns {{code: string, status: number, userMessage: string, logMessage: string, retryable: boolean}}
 */
export const describeProviderError = (error) => {
  const generic = 'Sorry, the Company Assistant is temporarily unavailable. Please try again in a moment.';

  // Typed SDK errors, checked most specific first.
  if (error instanceof Anthropic.AuthenticationError) {
    return {
      code: 'ASSISTANT_AUTH',
      status: 503,
      // An employee must not learn that the deployment's key is wrong.
      userMessage: 'The Company Assistant is not available right now. Please contact your administrator.',
      logMessage: `Anthropic authentication failed (${error.status}): ${error.message}`,
      retryable: false,
    };
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return {
      code: 'ASSISTANT_FORBIDDEN',
      status: 503,
      userMessage: 'The Company Assistant is not available right now. Please contact your administrator.',
      logMessage: `Anthropic permission denied (${error.status}): ${error.message}`,
      retryable: false,
    };
  }
  if (error instanceof Anthropic.RateLimitError) {
    return {
      code: 'ASSISTANT_RATE_LIMITED',
      status: 429,
      userMessage: 'The Company Assistant is busy at the moment. Please try again in a few seconds.',
      logMessage: `Anthropic rate limited: ${error.message}`,
      retryable: true,
    };
  }
  if (error instanceof Anthropic.BadRequestError) {
    // Usually "prompt is too long" — the caller already bounds context, so this
    // means a document chunk was unexpectedly large. Retrying won't help.
    return {
      code: 'ASSISTANT_BAD_REQUEST',
      status: 503,
      userMessage: 'The Company Assistant could not process that request. Please try rephrasing your question.',
      logMessage: `Anthropic rejected the request (${error.status}): ${error.message}`,
      retryable: false,
    };
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return {
      code: 'ASSISTANT_TIMEOUT',
      status: 504,
      userMessage: 'The Company Assistant took too long to respond. Please try again.',
      logMessage: `Anthropic request timed out: ${error.message}`,
      retryable: true,
    };
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return {
      code: 'ASSISTANT_UNREACHABLE',
      status: 503,
      userMessage: generic,
      logMessage: `Could not reach Anthropic: ${error.message}`,
      retryable: true,
    };
  }
  if (error instanceof Anthropic.APIError) {
    return {
      code: 'ASSISTANT_PROVIDER_ERROR',
      status: 503,
      userMessage: generic,
      logMessage: `Anthropic API error (${error.status}): ${error.message}`,
      retryable: (error.status || 0) >= 500,
    };
  }

  return {
    code: 'ASSISTANT_ERROR',
    status: 503,
    userMessage: generic,
    logMessage: `Unexpected assistant failure: ${error?.message || error}`,
    retryable: false,
  };
};

export default { getAnthropicClient, isAssistantConfigured, describeProviderError };
