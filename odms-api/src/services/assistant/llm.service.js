import config from '../../config/index.js';
import { getAnthropicClient, describeProviderError, isAssistantConfigured } from '../../config/anthropic.js';
import ApiError from '../../utils/ApiError.js';
import {
  ANSWER_SYSTEM_PROMPT,
  SUMMARY_SYSTEM_PROMPT,
  QUERY_EXPANSION_SYSTEM_PROMPT,
  INSUFFICIENT_ANSWER,
  buildAnswerUserTurn,
  buildEmptyContextUserTurn,
  buildSummaryUserTurn,
  buildContextBlock,
} from './prompts.js';

/**
 * Company Assistant — the ONLY module that calls Claude.
 *
 * Everything else in the feature (retrieval, authorisation, indexing) is
 * provider-agnostic and testable without a network. Keeping the provider behind
 * this seam is also what lets the test suite exercise the whole pipeline
 * against a stub client instead of billing real API calls.
 */

const { anthropic: anthropicCfg, limits } = config.assistant;

/** Convert a provider failure into the app's ApiError, without leaking detail. */
const toApiError = (error, context) => {
  const described = describeProviderError(error);
  // The prompt is deliberately NOT logged: it contains company document text.
  console.error(`[assistant] ${context} failed — ${described.logMessage}`);
  return new ApiError(described.status, described.userMessage, [{ code: described.code }]);
};

/** Concatenate the text blocks of a Claude response. */
const textOf = (message) =>
  (message?.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();

/**
 * Send one request to Claude.
 *
 * `system` is passed as a content block with `cache_control` so the (frozen)
 * system prompt is served from the prompt cache on every request after the
 * first — the single largest cost saving available here, and free.
 *
 * @param {{system: string, messages: Array, model?: string, maxTokens?: number, context: string}} params
 * @returns {Promise<{text: string, usage: object, stopReason: string}>}
 */
const callClaude = async ({ system, messages, model, maxTokens, context }) => {
  const client = getAnthropicClient();
  if (!client) {
    throw new ApiError(503, 'The Company Assistant is not enabled on this system.', [
      { code: 'ASSISTANT_DISABLED' },
    ]);
  }

  let message;
  try {
    message = await client.messages.create({
      model: model || anthropicCfg.model,
      max_tokens: maxTokens || anthropicCfg.maxTokens,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages,
    });
  } catch (error) {
    throw toApiError(error, context);
  }

  // A safety decline arrives as HTTP 200 with stop_reason "refusal", so it must
  // be checked before reading content — otherwise it surfaces as a blank answer.
  if (message.stop_reason === 'refusal') {
    console.warn(
      `[assistant] ${context}: model declined the request (category: ${message.stop_details?.category ?? 'unknown'})`,
    );
    throw new ApiError(
      422,
      'The Company Assistant was unable to answer that request. Please try rephrasing your question.',
      [{ code: 'ASSISTANT_REFUSED' }],
    );
  }

  const text = textOf(message);
  if (!text) {
    // Empty content with a normal stop reason means a malformed/degenerate
    // response — treated as a provider failure rather than shown as a blank.
    console.error(`[assistant] ${context}: model returned no text (stop_reason: ${message.stop_reason})`);
    throw new ApiError(503, 'Sorry, the Company Assistant is temporarily unavailable. Please try again in a moment.', [
      { code: 'ASSISTANT_EMPTY_RESPONSE' },
    ]);
  }

  return { text, usage: message.usage || {}, stopReason: message.stop_reason };
};

/**
 * Turn the employee's question into search keywords.
 *
 * This is what gives the lexical index semantic reach — "maternity leave" also
 * searches for "parental", "childbirth", "statutory leave" — without requiring
 * an embeddings vendor. It sees ONLY the question, never document text.
 *
 * Failure is non-fatal by design: retrieval falls back to the raw question, so
 * a query-expansion outage degrades result quality rather than breaking search.
 *
 * @param {string} question
 * @returns {Promise<string[]>} keywords (possibly empty)
 */
export const expandQuery = async (question) => {
  if (!config.assistant.retrieval.queryExpansion || !isAssistantConfigured()) return [];

  try {
    const { text } = await callClaude({
      system: QUERY_EXPANSION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: String(question).slice(0, limits.maxQuestionChars) }],
      model: anthropicCfg.fastModel,
      maxTokens: 200,
      context: 'query expansion',
    });

    return [
      ...new Set(
        text
          .split(',')
          .map((term) => term.trim().toLowerCase().replace(/^["'\-•\s]+|["'.\s]+$/g, ''))
          .filter((term) => term.length > 1 && term.length <= 60),
      ),
    ].slice(0, 20);
  } catch (error) {
    console.warn(`[assistant] query expansion unavailable, using the raw question: ${error.message}`);
    return [];
  }
};

/**
 * Generate a grounded answer from retrieved company sources.
 *
 * @param {{question: string, chunks: Array, history?: Array<{role: string, content: string}>}} params
 * @returns {Promise<{answer: string, grounded: boolean, usage: object}>}
 */
export const generateAnswer = async ({ question, chunks = [], history = [] }) => {
  const hasContext = chunks.length > 0;
  const userTurn = hasContext
    ? buildAnswerUserTurn({ question, contextBlock: buildContextBlock(chunks) })
    : buildEmptyContextUserTurn(question);

  const { text, usage } = await callClaude({
    system: ANSWER_SYSTEM_PROMPT,
    // History is already bounded and sanitised by the caller.
    messages: [...history, { role: 'user', content: userTurn }],
    context: 'answer generation',
  });

  // `grounded` drives the frontend's "no information found" state. A model that
  // answers without context (e.g. "hello") is also reported as ungrounded, so
  // the UI never attaches source citations to a non-document reply.
  const declined = text.trim().startsWith(INSUFFICIENT_ANSWER.slice(0, 60));
  return { answer: text, grounded: hasContext && !declined, usage };
};

/**
 * Summarise document text. Falls back to a map-reduce pass when the document is
 * too large for one prompt, rather than failing or silently truncating.
 *
 * @param {{title: string, text: string, instruction?: string}} params
 * @returns {Promise<{summary: string, strategy: 'direct'|'map-reduce', partsSummarised?: number, truncated: boolean}>}
 */
export const summariseText = async ({ title, text, instruction }) => {
  const full = String(text || '');
  const truncated = full.length > limits.summaryMaxChars;
  const body = truncated ? full.slice(0, limits.summaryMaxChars) : full;

  if (body.length <= limits.summaryDirectChars) {
    const { text: summary } = await callClaude({
      system: SUMMARY_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildSummaryUserTurn({ title, text: body, instruction }) }],
      maxTokens: anthropicCfg.maxTokens,
      context: 'document summary',
    });
    return { summary, strategy: 'direct', truncated };
  }

  // ── Map-reduce ────────────────────────────────────────────────────────────
  // Split on the direct-prompt size, summarise each part with the cheaper
  // model, then summarise the summaries. Parts are capped so a pathologically
  // large document cannot fan out into an unbounded number of API calls.
  const partSize = limits.summaryDirectChars;
  const maxParts = Math.ceil(limits.summaryMaxChars / partSize);
  const parts = [];
  for (let i = 0; i < body.length && parts.length < maxParts; i += partSize) {
    parts.push(body.slice(i, i + partSize));
  }

  const partSummaries = [];
  for (const [index, part] of parts.entries()) {
    const { text: partSummary } = await callClaude({
      system: SUMMARY_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: buildSummaryUserTurn({
            title,
            text: part,
            partial: true,
            instruction: `Summarise part ${index + 1} of ${parts.length} of this document. Capture every distinct rule, figure and requirement it states.`,
          }),
        },
      ],
      model: anthropicCfg.fastModel,
      maxTokens: anthropicCfg.maxTokens,
      context: `document summary (part ${index + 1}/${parts.length})`,
    });
    partSummaries.push(`Part ${index + 1} of ${parts.length}:\n${partSummary}`);
  }

  const { text: summary } = await callClaude({
    system: SUMMARY_SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: buildSummaryUserTurn({
          title,
          text: partSummaries.join('\n\n'),
          instruction:
            'These are section summaries of one document, in order. Merge them into a single coherent summary of the whole document. Use only what they state.',
        }),
      },
    ],
    maxTokens: anthropicCfg.maxTokens,
    context: 'document summary (reduce)',
  });

  return { summary, strategy: 'map-reduce', partsSummarised: parts.length, truncated };
};

export default { expandQuery, generateAnswer, summariseText };
