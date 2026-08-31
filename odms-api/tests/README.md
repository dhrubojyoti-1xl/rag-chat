# Company Assistant test suite

The repository had no test framework, so these tests use Node's built-in
runner (`node:test`) — **no new dependency**. Run them with:

```bash
npm test
```

## Layout

| File | Needs a database | Covers |
| --- | --- | --- |
| `unit/chunker.test.js` | no | normalisation, chunking, page/section metadata, keywords |
| `unit/prompts.test.js` | no | grounding contract, prompt-injection containment, delimiter escaping |
| `unit/embedding.test.js` | no | int8 quantisation, cosine similarity, degenerate vectors |
| `unit/extract.test.js` | no | HTML→text, unsupported-type detection |
| `unit/history.test.js` | no | conversation-history bounding and sanitisation |
| `unit/llm.test.js` | no | Claude call shape, grounding flag, provider-failure mapping (stubbed client) |
| `integration/retrieval.test.js` | **yes** | authorisation, tenant isolation, Secure Folders/Documents, policy targeting, live re-verification |

## Running the integration tests

They need a MongoDB **replica set** (Prisma's MongoDB connector requires one).
Point `ASSISTANT_TEST_DATABASE_URL` at a throwaway database:

```bash
export ASSISTANT_TEST_DATABASE_URL="mongodb://127.0.0.1:27018/odms_assistant_test?replicaSet=rstest&directConnection=true"
npm test
```

Without that variable the integration file **skips** rather than fails, so the
unit tests still run on a machine with no database.

To start a throwaway replica set locally:

```bash
mongod --dbpath /tmp/odms-test/data --logpath /tmp/odms-test/mongod.log \
  --bind_ip 127.0.0.1 --port 27018 --replSet rstest --fork
mongosh --port 27018 --eval 'rs.initiate({_id:"rstest",members:[{_id:0,host:"127.0.0.1:27018"}]})'
```

## What is never tested against the real API

No test calls Anthropic. `llm.test.js` injects a stub client through
`__setAnthropicClientForTests`, so the suite is free to run and cannot be broken
by a provider outage, a missing key, or rate limits.
