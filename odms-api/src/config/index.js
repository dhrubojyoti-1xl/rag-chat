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

  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || "",
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  },
};

export default config;
