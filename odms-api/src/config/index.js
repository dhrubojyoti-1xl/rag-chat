import dotenv from "dotenv";
dotenv.config();

const isProduction = process.env.NODE_ENV === "production";

// Insecure fallbacks are only acceptable outside production. In production a
// missing JWT secret must crash on startup rather than silently signing tokens
// with a publicly-known key.
const requireSecret = (envVar, devFallback) => {
  const value = process.env[envVar];
  if (value) return value;
  if (isProduction) {
    throw new Error(
      `Missing required environment variable ${envVar}. Refusing to start with an insecure default JWT secret in production.`,
    );
  }
  return devFallback;
};

const config = {
  port: parseInt(process.env.PORT, 10) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",

  db: {
    url: process.env.DATABASE_URL,
  },

  jwt: {
    secret: requireSecret("JWT_SECRET", "default-secret-change-me"),
    refreshSecret: requireSecret("JWT_REFRESH_SECRET", "default-refresh-secret"),
    expiresIn: process.env.JWT_EXPIRES_IN || "15m",
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
  },

  twoFA: {
    appName: process.env.TWO_FA_APP_NAME || "Dizola",
  },

  // Key for encrypting secrets at rest (currently the Google OAuth client
  // secret). Treated like a JWT secret: a known default is fine for local dev
  // but must never reach production, or "encrypted at rest" means nothing.
  encryption: {
    key: requireSecret("ENCRYPTION_KEY", "dev-encryption-key-change-me"),
  },

  // Public base URL of THIS api, used to build the Google OAuth redirect URI.
  // Must be set in production: behind a proxy the request's own host/protocol
  // can't be trusted, and a wrong redirect_uri is rejected by Google.
  apiBaseUrl: process.env.API_BASE_URL || "",

  email: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    fromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
    fromName: process.env.SMTP_FROM_NAME || "Dizola",
  },

  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  // Extra allowed CORS origins beyond frontendUrl (comma-separated), e.g. a
  // www variant or the marketing site. frontendUrl stays the single canonical
  // URL used for building email links.
  corsOrigins: process.env.CORS_ORIGINS || "",

  upload: {
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 52428800, // 50MB
    // ZIP archives get a larger ceiling than ordinary documents.
    maxFileSizeArchive: parseInt(process.env.MAX_FILE_SIZE_ARCHIVE, 10) || 104857600, // 100MB
  },

  aws: {
    region: process.env.AWSREGION || "ap-south-1",
    accessKeyId: process.env.AWSACCESS,
    secretAccessKey: process.env.AWSSECRET,
    s3Bucket: process.env.AWSBUCKET,
  },

  // OnlyOffice Docs — in-browser editing of Word/Excel/PowerPoint. The whole
  // "Edit in Office" feature is DISABLED unless `url` is set (points at a running
  // OnlyOffice Document Server). `jwtSecret` must equal the Document Server's JWT
  // secret so config + callback payloads are signed/verified. `callbackBaseUrl`
  // is the URL the Document Server uses to reach THIS api for the save callback —
  // defaults to apiBaseUrl, override for Docker networking (host.docker.internal).
  onlyoffice: {
    url: process.env.ONLYOFFICE_URL || "",
    jwtSecret: process.env.ONLYOFFICE_JWT_SECRET || "",
    callbackBaseUrl:
      process.env.ONLYOFFICE_CALLBACK_BASE_URL || process.env.API_BASE_URL || "",
  },

  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || "",
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
  },

  // ── Company Assistant (secure company-document RAG) ──────────────────────
  // The whole feature is DISABLED unless `anthropic.apiKey` is set, so the
  // application behaves exactly as before on a deployment that hasn't
  // provisioned a key. The key is read server-side only and is never sent to
  // the browser (see assistant.controller.getStatus, which exposes only a
  // boolean).
  assistant: {
    anthropic: {
      apiKey: process.env.ANTHROPIC_API_KEY || "",
      // Management specified Claude/Sonnet as the reasoning layer. Overridable
      // so the model can be changed without a code deploy.
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5",
      // A smaller, cheaper model for the two auxiliary calls (query expansion
      // and per-chunk map-reduce summarisation). Falls back to the main model.
      fastModel: process.env.ANTHROPIC_FAST_MODEL || "claude-haiku-4-5",
      maxTokens: parseInt(process.env.ANTHROPIC_MAX_TOKENS, 10) || 1600,
      // Client-side request timeout in ms. Kept below a typical proxy's 60s
      // gateway timeout so the user gets our controlled error, not a 504.
      timeoutMs: parseInt(process.env.ANTHROPIC_TIMEOUT_MS, 10) || 45000,
      maxRetries: parseInt(process.env.ANTHROPIC_MAX_RETRIES, 10) || 2,
    },

    // Optional semantic layer. Anthropic has no embeddings endpoint, so this is
    // a separate, OPTIONAL provider: leave it as "none" (the default) and the
    // assistant runs on lexical retrieval + Claude-driven query expansion,
    // adding no vendor beyond Anthropic. Set it to "voyage" or "openai" to
    // switch retrieval to hybrid (lexical + vector) mode.
    embeddings: {
      provider: (process.env.ASSISTANT_EMBEDDINGS_PROVIDER || "none").toLowerCase(),
      apiKey: process.env.ASSISTANT_EMBEDDINGS_API_KEY || "",
      model: process.env.ASSISTANT_EMBEDDINGS_MODEL || "",
      // Requests are batched; keep well under the provider's per-request cap.
      batchSize: parseInt(process.env.ASSISTANT_EMBEDDINGS_BATCH_SIZE, 10) || 64,
    },

    retrieval: {
      // Chunks handed to Claude as grounding context.
      topK: parseInt(process.env.ASSISTANT_TOP_K, 10) || 8,
      // Hard ceiling on the characters of company text sent to the model, so a
      // long document can never blow up the prompt (or the bill).
      maxContextChars: parseInt(process.env.ASSISTANT_MAX_CONTEXT_CHARS, 10) || 24000,
      // Lexical candidates pulled from the text index before ranking.
      lexicalCandidates: parseInt(process.env.ASSISTANT_LEXICAL_CANDIDATES, 10) || 150,
      // Upper bound on the embeddings loaded for the semantic sweep. At 1.5 KB
      // per int8 vector this is a few MB — bounded memory, no vector database.
      maxVectorScan: parseInt(process.env.ASSISTANT_MAX_VECTOR_SCAN, 10) || 1500,
      // Upper bound on the authorised-source id list. Exceeding it is logged
      // and reported in the response metadata — never silently truncated.
      maxAuthorizedSources: parseInt(process.env.ASSISTANT_MAX_AUTHORIZED_SOURCES, 10) || 5000,
      // Claude rewrites the question into search terms before retrieval. This
      // is what lets "maternity leave" find a file called
      // "Employee Benefits and Leave Policy 2026.pdf" without embeddings.
      queryExpansion: process.env.ASSISTANT_QUERY_EXPANSION !== "false",
    },

    limits: {
      maxQuestionChars: parseInt(process.env.ASSISTANT_MAX_QUESTION_CHARS, 10) || 1000,
      // Prior turns replayed to Claude. Bounded so history can neither grow
      // without limit nor become an unbounded cost.
      maxHistoryMessages: parseInt(process.env.ASSISTANT_MAX_HISTORY_MESSAGES, 10) || 6,
      maxHistoryChars: parseInt(process.env.ASSISTANT_MAX_HISTORY_CHARS, 10) || 4000,
      // Per-user request ceiling (see assistant.routes.js).
      rateLimitPerHour: parseInt(process.env.ASSISTANT_RATE_LIMIT_PER_HOUR, 10) || 60,
      // Characters of a single document fed to the summariser before it
      // switches to a chunked map-reduce pass.
      summaryDirectChars: parseInt(process.env.ASSISTANT_SUMMARY_DIRECT_CHARS, 10) || 40000,
      // Absolute ceiling on the text summarised for one document.
      summaryMaxChars: parseInt(process.env.ASSISTANT_SUMMARY_MAX_CHARS, 10) || 400000,
    },

    // Nightly incremental indexing of new/changed documents & policies. Set to
    // false to index only on demand (POST /api/assistant/reindex).
    indexJobEnabled: process.env.ASSISTANT_INDEX_JOB !== "false",
    indexJobCron: process.env.ASSISTANT_INDEX_CRON || "15 3 * * *",
  },

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || "",
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  },
};

export default config;
