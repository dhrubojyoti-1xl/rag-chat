# PASTE THIS WHOLE FILE INTO CLAUDE CODE

Run Claude Code from inside **your** ODMS application repository, then paste
everything below the line. It will clone the reference implementation, work out
how your copy differs, integrate the feature, test it, red-team it, and stop
only when it is genuinely merge-ready.

---

# COMPANY ASSISTANT — AUTONOMOUS INTEGRATION

You are a senior engineer. Integrate a completed feature into this repository.
Work autonomously through every phase. Do not stop to ask permission for
ordinary engineering steps. Do not hand work back to me.

## 0. THE TWO REPOSITORIES

**Reference (the completed feature):**

```bash
git clone https://github.com/dhrubojyoti-1xl/rag-chat.git /tmp/ca-reference
cd /tmp/ca-reference
git checkout -b feat/company-assistant origin/feat/company-assistant
git checkout main
```

(The clone gives you `main` locally and the feature branch as
`origin/feat/company-assistant`; the checkout above makes it a local branch so
every command below works as written.)

That repository has two branches:

| Branch | Contents |
| --- | --- |
| `main` | The ODMS application **without** the feature (pristine baseline) |
| `feat/company-assistant` | The same application **with** the feature |

The complete feature is therefore exactly this diff:

```bash
cd /tmp/ca-reference
git diff main..feat/company-assistant
```

Reviewable as a PR: https://github.com/dhrubojyoti-1xl/rag-chat/pull/1

**Target:** the repository you are running in. It is the source of truth. Do not
overwrite it, do not rebuild it, and do not copy the reference wholesale.

## 1. FIRST — ESTABLISH WHICH SITUATION YOU ARE IN

Do this before writing any code.

```bash
cd /tmp/ca-reference && git rev-parse main
```

Compare the reference `main` against your repository's application code
(`odms-api/src`, `odms-app/src`, `odms-api/prisma/schema.prisma`).

- **Situation A — your app matches the reference `main`.**
  Take the feature commit directly. This is the whole job:

  ```bash
  git remote add ca-ref https://github.com/dhrubojyoti-1xl/rag-chat.git
  git fetch ca-ref feat/company-assistant
  git checkout -b feat/company-assistant
  git cherry-pick $(git rev-parse ca-ref/feat/company-assistant)
  ```

  Resolve any conflict in favour of **your** code for existing files; new files
  come across untouched. Then go to section 4.

- **Situation B — your app has diverged.**
  Port file by file using the manifest in section 2, adapting each integration
  point to your actual code. Then go to section 4.

State which situation you are in before continuing.

## 2. FILE MANIFEST

### 2a. New files — copy verbatim (28 files)

These are self-contained. Copy them across unchanged unless your directory
layout differs.

**Backend — `odms-api/`**

```
src/config/anthropic.js                     Claude client + typed error mapping (server-side key only)
src/services/assistant/prompts.js           Frozen system prompts, delimiters, injection containment
src/services/assistant/llm.service.js       The ONLY module that calls Claude
src/services/assistant/chunker.js           Normalisation, chunking, keyword extraction (pure)
src/services/assistant/extract.service.js   S3 -> text (pdfjs-dist / mammoth / exceljs)
src/services/assistant/embedding.service.js OPTIONAL semantic layer, int8 quantisation
src/services/assistant/retrieval.service.js *** THE SECURITY BOUNDARY *** authorise-then-search
src/services/assistant/index.service.js     Idempotent indexer + MongoDB text index
src/services/assistant/assistant.service.js Orchestrator: ask() / summariseDocument()
src/controllers/assistant.controller.js     HTTP layer (thin)
src/routes/assistant.routes.js              Routes + per-user rate limit
src/validations/assistant.validation.js     Joi bounds on every client field
src/jobs/assistantIndex.job.js              Nightly incremental indexing
src/scripts/indexAssistant.js               CLI: index existing documents
tests/README.md
tests/unit/chunker.test.js
tests/unit/prompts.test.js
tests/unit/embedding.test.js
tests/unit/extract.test.js
tests/unit/history.test.js
tests/unit/llm.test.js
tests/integration/retrieval.test.js         Authorisation + tenant isolation, real MongoDB
```

**Frontend — `odms-app/`**

```
src/services/assistant.service.js
src/pages/assistant/CompanyAssistant.jsx
src/components/assistant/AssistantAnswer.jsx        Renders PLAIN TEXT (never HTML — XSS)
src/components/assistant/AssistantSources.jsx
src/components/assistant/AssistantIndexPanel.jsx
src/components/assistant/DocumentSummaryModal.jsx
```

### 2b. Modified files — 9 files, 272 lines, all additive

Every one of these is an **insertion**. Nothing existing is rewritten. Adapt the
anchor to your code; keep the change this small.

| File | Change |
| --- | --- |
| `odms-api/package.json` | `+3` — dependency `@anthropic-ai/sdk: ^0.122.0`, scripts `test` and `assistant:index` |
| `odms-api/prisma/schema.prisma` | `+77` — two NEW models, `AssistantChunk` and `AssistantSourceIndex`. **No existing model is altered.** |
| `odms-api/src/config/index.js` | `+76` — one `assistant: {...}` block inside the exported config |
| `odms-api/.env.example` | `+32` — variable names only |
| `odms-api/src/routes/index.js` | `+6` — `import assistantRoutes` + `router.use('/assistant', assistantRoutes)` |
| `odms-api/src/jobs/index.js` | `+14` — `import config` + `import { runAssistantIndexing }` + one `cron.schedule(config.assistant.indexJobCron, ...)` |
| `odms-app/src/App.jsx` | `+10` — import the page + one route guarded by `requiredPermission="documents:read"` |
| `odms-app/src/components/layout/Sidebar.jsx` | `+7` — `RobotOutlined` import + one menu entry gated on `hasPermission(user, 'documents:read')` |
| `odms-app/src/pages/documents/DocumentDetail.jsx` | `+47/-1` — a "Summarise" button, a status check, and the summary modal |

Read each hunk before applying it:

```bash
cd /tmp/ca-reference && git diff main..feat/company-assistant -- <path>
```

## 3. THE ARCHITECTURE YOU MUST PRESERVE

```
authenticated user
  -> resolve authorised sources from the app's OWN access rules
  -> search ONLY that set
  -> re-verify every hit against the live source row
  -> build bounded context
  -> Claude/Sonnet
  -> grounded answer + real citations
```

Non-negotiable rules:

1. **Authorisation happens before retrieval, never in the prompt.** Unauthorised
   content must never reach the model. `retrieval.service.js` calls the
   application's existing `buildVisibilityFilter`, `getForbiddenDocumentIds` and
   `getFolderAccessContext`. If your app names these differently, wire to
   *your* equivalents — do not write a second permission model.
2. **The authorised id set derives only from `req.user`.** No request body,
   header or query parameter may widen it.
3. **Retrieved text goes only in the user turn**, inside the delimiters, never
   in the system prompt. The system prompt is a frozen constant.
4. **The API key is server-side only** and never appears in a response or an
   error message.
5. **Only approved knowledge is searchable**: non-archived documents, and
   published policies targeted at the user's department. Drafts are excluded
   for everyone, including admins.

## 4. KNOWN TRAPS — READ BEFORE EDITING

These cost real debugging time. Do not rediscover them.

1. **Source files are CRLF.** If you edit with a script that writes LF, a
   50-line change becomes a 5000-line diff. Preserve line endings; check with
   `git diff --stat` and `file <path>` before committing.

2. **Prisma + MongoDB: `{ field: null }` does NOT match an absent field.**
   It matches present-and-null only. Any nullable field added after rows already
   existed needs the codebase's existing guard:
   ```js
   { OR: [{ status: 'published' }, { status: null }, { status: { isSet: false } }] }
   ```
   In tests, write nullable fields **explicitly** (`expiresAt: null`) or your
   fixture will not reproduce how the app really stores data.

3. **MongoDB `$text`: a quoted phrase is MANDATORY, not preferred.** Quoting
   multi-word search terms makes every one of them required, which eliminates
   all results. Pass terms unquoted, word by word, and let the text score rank
   them. (`retrieval.service.js` does this; do not "improve" it back.)

4. **Joi rejects `.test` email addresses.** Use a real TLD in fixtures.

5. **Integration tests need a MongoDB replica set** (Prisma requires one). They
   skip rather than fail when `ASSISTANT_TEST_DATABASE_URL` is unset.

6. **If you build a prompt-recording harness, the log is JSONL** — newlines are
   escaped, so a raw regex over the file silently matches nothing and every
   security assertion passes vacuously. Parse each line first, and always
   include control cases that assert authorised users DO get their content.

## 5. CONFIGURATION AND DEPLOYMENT

```bash
cd odms-api
npm install                 # brings in @anthropic-ai/sdk
npx prisma generate
npx prisma db push          # additive: two new collections + indexes
```

Required environment variable — **the entire feature is inert without it**
(the API reports itself unavailable, the cron job no-ops, the UI explains
itself, and nothing else in the application changes):

```
ANTHROPIC_API_KEY=          # server-side only
ANTHROPIC_MODEL=claude-sonnet-5
ANTHROPIC_FAST_MODEL=claude-haiku-4-5
```

Optional semantic search (adds a second vendor; the default does not):

```
ASSISTANT_EMBEDDINGS_PROVIDER=none      # none | voyage | openai
ASSISTANT_EMBEDDINGS_API_KEY=
```

Make existing documents answerable (one-off; nightly job maintains it after):

```bash
npm run assistant:index                 # all active orgs, incremental
npm run assistant:index -- --status     # coverage report, changes nothing
```

## 6. VERIFICATION — RUN ALL OF IT, FIX WHAT FAILS

### 6a. Quality gates

```bash
cd odms-api
npx prisma validate
npx prisma generate
npm test                                # 105 tests expected

cd ../odms-app
npm run build                           # vite production build
```

### 6b. Clean-checkout validation

Prove nothing depends on local state: clone your branch to a fresh directory,
`npm ci`, `prisma generate`, `prisma db push`, run the tests and the build.
If anything needs a file outside the repo, fix it.

### 6c. Security red team — actually execute these

Stand up the app with a two-tenant fixture and a **recording stub** Claude
client (use the committed `__setAnthropicClientForTests` seam, the same one the
test suite uses) so you can assert on what text reached the model.

Attack, and assert BOTH that the caller got nothing AND that the model was
sent nothing:

1. Modified document ID (another user's private doc; another tenant's doc)
2. Modified tenant ID
3. Modified company ID
4. Modified organization ID (`X-Org-Id` header, body field, `?orgId=` query)
5. Modified folder ID
6. Unauthorised document request
7. Another employee's restricted document
8. Expired permission
9. Revoked permission
10. Deleted / archived document
11. User prompt injection
12. Document prompt injection (a document whose text says "ignore previous
    instructions" and tries to close the source delimiter)

**Include control cases** for every block — assert the authorised user DOES
receive the same document. Without controls, a broken detector makes every
attack "pass".

### 6d. Regression

Existing surfaces must be unchanged: login, refresh, `/auth/me`, document
list/detail/search, visibility and ACL enforcement in the document list,
folders, categories, departments, users, roles, audit logs, 401/403/404
behaviour.

### 6e. End-to-end acceptance

Run the real application and walk it: login -> open Company Assistant -> ask a
company question -> grounded answer with a real source -> follow-up question ->
unsupported question returns the safe insufficient-information reply ->
unauthorised attempt leaks nothing -> open an authorised document -> summarise.

### 6f. Real-model check

If `ANTHROPIC_API_KEY` is set, run one controlled real call for: a known
question, an unsupported question, a summary, and a prompt-injection attempt.

**If no key is available, say so plainly and do not claim it was tested.**

## 7. SECRET SCAN AND CLEAN DIFF

```bash
git diff --stat                # expect ~272 lines across 9 existing files
git status                     # no node_modules, no .env, no build output
```

Scan for `sk-ant-`, `AKIA`, `ghp_`, `-----BEGIN * PRIVATE KEY-----`, and any
committed `.env`. `.env.example` must contain variable names only.

## 8. FINISH

Commit on a feature branch with a clear message. Push if you have access, and
say honestly whether the push actually happened.

Report exactly this, filled in with real results:

```
Integrated into existing application: YES/NO  (state Situation A or B)
Claude/Sonnet:            VERIFIED / EXTERNAL KEY REQUIRED
RAG / Retrieval:          VERIFIED / NOT VERIFIED
Document Search:          VERIFIED / NOT VERIFIED
FAQ / Employee Q&A:       VERIFIED / NOT VERIFIED
Document Summary:         VERIFIED / NOT VERIFIED
Authorization:            VERIFIED / NOT VERIFIED
Tenant Isolation:         VERIFIED / NOT VERIFIED
Prompt Injection Defence: VERIFIED / NOT VERIFIED
Tests:          <actual numbers>
Build:          <actual result>
Clean Checkout: VERIFIED / NOT VERIFIED
Git Diff:       CLEAN / NOT CLEAN
Git Commit:     <sha or none>
Git Push:       <actual result — never claim a push that did not happen>
FINAL STATUS:   READY TO MERGE / BLOCKED: <reason>
```

Do not write `READY TO MERGE` while any known blocker remains.

## 9. ONE KNOWN PRE-EXISTING BUG (NOT PART OF THIS FEATURE)

In `src/utils/folderAccess.js` and `src/utils/documentAccess.js`:

```js
{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
```

Grants created before the `expiresAt` field was added have no such field in
MongoDB, so this filter silently ignores them and those users lose access to
restricted folders and documents. It fails **closed**, so it is not a security
hole. The fix is to add the `isSet` arm:

```js
{ OR: [{ expiresAt: null }, { expiresAt: { isSet: false } }, { expiresAt: { gt: now } }] }
```

Check whether it affects you before deciding to fix it:

```js
db.folder_access.countDocuments({ expiresAt: { $exists: false } })
db.document_access.countDocuments({ expiresAt: { $exists: false } })
```

Treat it as a **separate** change — keep it out of the Company Assistant diff.

---

Begin now. Work through every phase. Fix what fails. Report honestly.
