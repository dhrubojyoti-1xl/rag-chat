import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import config from '../../src/config/index.js';
import { __setAnthropicClientForTests, describeProviderError } from '../../src/config/anthropic.js';
import { generateAnswer, summariseText, expandQuery } from '../../src/services/assistant/llm.service.js';
import { INSUFFICIENT_ANSWER } from '../../src/services/assistant/prompts.js';

/**
 * No test here reaches the real API. A stub client is injected through the
 * config module's test seam, so the suite runs offline, costs nothing, and
 * cannot be broken by a provider outage or a missing key.
 */

const originalKey = config.assistant.anthropic.apiKey;

/** A stub Claude client that records what it was sent. */
const stubClient = (reply) => {
  const calls = [];
  return {
    calls,
    messages: {
      create: async (request) => {
        calls.push(request);
        if (typeof reply === 'function') return reply(request, calls.length);
        return reply;
      },
    },
  };
};

const textReply = (text, extra = {}) => ({
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 5 },
  ...extra,
});

beforeEach(() => {
  // The service refuses to run without a configured key, so set one for the
  // duration of the test. It is never used — the client is stubbed.
  config.assistant.anthropic.apiKey = 'test-key-not-used';
});

afterEach(() => {
  config.assistant.anthropic.apiKey = originalKey;
  __setAnthropicClientForTests(null);
});

// ── Request shape ────────────────────────────────────────────────────────────

test('the answer request sends the configured Sonnet model with a cached system prompt', async () => {
  const client = stubClient(textReply('Ten days may be carried forward.'));
  __setAnthropicClientForTests(client);

  await generateAnswer({
    question: 'How much leave can I carry forward?',
    chunks: [{ sourceTitle: 'Leave Policy', page: 7, section: 'Annual Leave', text: 'Ten days may be carried forward.' }],
  });

  const [request] = client.calls;
  assert.equal(request.model, config.assistant.anthropic.model);
  assert.match(request.model, /sonnet/, 'management specified Claude/Sonnet as the reasoning layer');
  assert.ok(request.max_tokens > 0);
  // Prompt caching on the frozen system prompt is the cheapest available saving.
  assert.equal(request.system[0].cache_control.type, 'ephemeral');
  // Sonnet 5 rejects sampling parameters; sending one would 400 every request.
  assert.equal(request.temperature, undefined);
  assert.equal(request.top_p, undefined);
});

test('retrieved company text goes in the user turn, never the system prompt', async () => {
  const secret = 'CONFIDENTIAL-SALARY-BAND-XYZ';
  const client = stubClient(textReply('An answer.'));
  __setAnthropicClientForTests(client);

  await generateAnswer({
    question: 'What is the pay scale?',
    chunks: [{ sourceTitle: 'Pay Policy', page: null, section: null, text: secret }],
  });

  const [request] = client.calls;
  const systemText = request.system.map((block) => block.text).join('');
  assert.ok(!systemText.includes(secret), 'document text must never reach the system channel');
  assert.ok(JSON.stringify(request.messages).includes(secret));
});

test('conversation history is replayed before the current question', async () => {
  const client = stubClient(textReply('Yes.'));
  __setAnthropicClientForTests(client);

  await generateAnswer({
    question: 'And for part-time staff?',
    chunks: [{ sourceTitle: 'Leave Policy', page: null, section: null, text: 'Pro rata for part-time staff.' }],
    history: [
      { role: 'user', content: 'How much annual leave do I get?' },
      { role: 'assistant', content: '25 days.' },
    ],
  });

  const { messages } = client.calls[0];
  assert.equal(messages.length, 3);
  assert.equal(messages[0].role, 'user');
  assert.equal(messages[1].role, 'assistant');
  assert.equal(messages[2].role, 'user');
  assert.ok(messages[2].content.includes('And for part-time staff?'));
});

// ── Grounding ────────────────────────────────────────────────────────────────

test('an answer built on retrieved sources is reported as grounded', async () => {
  __setAnthropicClientForTests(stubClient(textReply('Employees may carry forward ten days.')));
  const result = await generateAnswer({
    question: 'Carry forward?',
    chunks: [{ sourceTitle: 'Leave Policy', page: 7, section: null, text: 'Ten days.' }],
  });
  assert.equal(result.grounded, true);
});

test('the insufficient-information reply is reported as ungrounded', async () => {
  // This is what stops the UI attaching source citations to a non-answer.
  __setAnthropicClientForTests(stubClient(textReply(INSUFFICIENT_ANSWER)));
  const result = await generateAnswer({
    question: 'Can I carry forward 15 days?',
    chunks: [{ sourceTitle: 'Leave Policy', page: null, section: null, text: 'Unrelated text.' }],
  });
  assert.equal(result.grounded, false);
});

test('an answer with no retrieved context is never marked grounded', async () => {
  __setAnthropicClientForTests(stubClient(textReply('Hello — how can I help?')));
  const result = await generateAnswer({ question: 'hello', chunks: [] });
  assert.equal(result.grounded, false);
});

// ── Failure handling ─────────────────────────────────────────────────────────

const providerError = (Cls, status, message) => {
  const error = Object.create(Cls.prototype);
  error.status = status;
  error.message = message;
  return error;
};

test('a rate-limited provider becomes a retryable 429 with a calm message', async () => {
  __setAnthropicClientForTests({
    messages: {
      create: async () => {
        throw providerError(Anthropic.RateLimitError, 429, 'rate_limit_error: too many requests');
      },
    },
  });

  await assert.rejects(
    () => generateAnswer({ question: 'q', chunks: [] }),
    (error) => {
      assert.equal(error.statusCode, 429);
      assert.equal(error.errors[0].code, 'ASSISTANT_RATE_LIMITED');
      assert.ok(!/rate_limit_error/.test(error.message), 'raw provider text must not reach the employee');
      return true;
    },
  );
});

test('an invalid API key is never disclosed to the employee', async () => {
  __setAnthropicClientForTests({
    messages: {
      create: async () => {
        throw providerError(Anthropic.AuthenticationError, 401, 'invalid x-api-key');
      },
    },
  });

  await assert.rejects(
    () => generateAnswer({ question: 'q', chunks: [] }),
    (error) => {
      assert.equal(error.statusCode, 503);
      assert.ok(!/api.key/i.test(error.message), `message leaked key state: ${error.message}`);
      assert.match(error.message, /contact your administrator/i);
      return true;
    },
  );
});

test('a connection timeout becomes a 504 the user can retry', async () => {
  __setAnthropicClientForTests({
    messages: {
      create: async () => {
        throw providerError(Anthropic.APIConnectionTimeoutError, undefined, 'Request timed out.');
      },
    },
  });

  await assert.rejects(
    () => generateAnswer({ question: 'q', chunks: [] }),
    (error) => {
      assert.equal(error.statusCode, 504);
      assert.equal(error.errors[0].code, 'ASSISTANT_TIMEOUT');
      return true;
    },
  );
});

test('a safety refusal (HTTP 200) is detected rather than shown as a blank answer', async () => {
  __setAnthropicClientForTests(
    stubClient({ content: [], stop_reason: 'refusal', stop_details: { category: 'cyber' }, usage: {} }),
  );

  await assert.rejects(
    () => generateAnswer({ question: 'q', chunks: [] }),
    (error) => {
      assert.equal(error.statusCode, 422);
      assert.equal(error.errors[0].code, 'ASSISTANT_REFUSED');
      return true;
    },
  );
});

test('an empty response is treated as a provider failure, not an empty answer', async () => {
  __setAnthropicClientForTests(stubClient({ content: [], stop_reason: 'end_turn', usage: {} }));
  await assert.rejects(
    () => generateAnswer({ question: 'q', chunks: [] }),
    (error) => {
      assert.equal(error.errors[0].code, 'ASSISTANT_EMPTY_RESPONSE');
      return true;
    },
  );
});

test('describeProviderError maps an unknown failure to a safe generic message', () => {
  const described = describeProviderError(new Error('ECONNRESET on socket 7 while sending prompt'));
  assert.equal(described.status, 503);
  assert.ok(!described.userMessage.includes('ECONNRESET'));
  assert.ok(described.logMessage.includes('ECONNRESET'), 'detail belongs in the server log');
});

// ── Query expansion ──────────────────────────────────────────────────────────

test('query expansion returns de-duplicated lower-case keywords', async () => {
  __setAnthropicClientForTests(stubClient(textReply('work from home, Remote Working, remote working, WFH, hybrid')));
  const terms = await expandQuery('what are the WFH rules?');
  assert.ok(terms.includes('work from home'));
  assert.ok(terms.includes('remote working'));
  assert.equal(new Set(terms).size, terms.length, 'keywords must be de-duplicated');
});

test('query expansion uses the cheaper model and never sees document text', async () => {
  const client = stubClient(textReply('leave, holiday'));
  __setAnthropicClientForTests(client);
  await expandQuery('leave policy?');
  assert.equal(client.calls[0].model, config.assistant.anthropic.fastModel);
  assert.equal(client.calls[0].messages.length, 1);
});

test('a query-expansion failure degrades to the raw question rather than erroring', async () => {
  __setAnthropicClientForTests({
    messages: {
      create: async () => {
        throw providerError(Anthropic.APIConnectionError, undefined, 'network down');
      },
    },
  });
  assert.deepEqual(await expandQuery('leave policy'), []);
});

// ── Summarisation ────────────────────────────────────────────────────────────

test('a short document is summarised in a single call', async () => {
  const client = stubClient(textReply('This policy covers annual leave.'));
  __setAnthropicClientForTests(client);

  const result = await summariseText({ title: 'Leave Policy', text: 'Short document body.' });
  assert.equal(result.strategy, 'direct');
  assert.equal(result.truncated, false);
  assert.equal(client.calls.length, 1);
});

test('a large document is summarised by map-reduce rather than being truncated', async () => {
  const client = stubClient((request, n) => textReply(`summary part ${n}`));
  __setAnthropicClientForTests(client);

  const big = 'Rule text. '.repeat(Math.ceil((config.assistant.limits.summaryDirectChars * 2.5) / 11));
  const result = await summariseText({ title: 'Handbook', text: big });

  assert.equal(result.strategy, 'map-reduce');
  assert.ok(result.partsSummarised >= 3, `only ${result.partsSummarised} parts`);
  // One call per part, plus the final reduce.
  assert.equal(client.calls.length, result.partsSummarised + 1);
});

test('an oversized document reports truncation instead of hiding it', async () => {
  __setAnthropicClientForTests(stubClient((request, n) => textReply(`part ${n}`)));
  const huge = 'x'.repeat(config.assistant.limits.summaryMaxChars + 5000);
  const result = await summariseText({ title: 'Huge', text: huge });
  assert.equal(result.truncated, true, 'a partial summary must announce itself');
});
