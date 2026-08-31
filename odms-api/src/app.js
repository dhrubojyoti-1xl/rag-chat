import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import config from './config/index.js';
import routes from './routes/index.js';
import { gatewayRouter as softwareWatchGateway } from './softwareWatch/index.js';
import errorHandler from './middleware/errorHandler.middleware.js';
import { globalAuditLog } from './middleware/audit.middleware.js';
import { maintenanceGuard } from './middleware/maintenance.middleware.js';

// BigInt JSON serialization support (Prisma BigInt fields)
/* eslint-disable no-extend-native */
BigInt.prototype.toJSON = function () {
  return Number(this);
};

const app = express();

// Security
app.use(helmet());
// Build the allow-list once: the canonical frontend URL plus any extra origins
// from CORS_ORIGINS (comma-separated). Trailing slashes are stripped so
// "https://vega.1xl.com/" and "https://vega.1xl.com" both match.
const allowedOrigins = [
  config.frontendUrl,
  ...(config.corsOrigins ? config.corsOrigins.split(',') : []),
]
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin) return callback(null, true);
    const normalized = origin.replace(/\/$/, '');
    // In development, allow any localhost origin
    if (config.nodeEnv === 'development' && /^https?:\/\/localhost(:\d+)?$/.test(normalized)) {
      return callback(null, true);
    }
    // In production, check against the configured allow-list
    if (allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Org-Id', 'X-SoftwareWatch-Key'],
}));

// Trust proxy (required behind reverse proxy like Nginx/EasyPanel)
app.set('trust proxy', 1);

// Rate limiting — only apply strict limits on auth routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many auth attempts, please try again later.' },
});
app.use('/api/auth/', authLimiter);

// Tighter limiter for forgot-password — this endpoint now reveals whether an
// email is registered, so probing must be made impractical: 5 requests per
// 15 minutes per IP. Applied BEFORE the general auth limiter for this route.
const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many password reset requests from this network. Please try again after 15 minutes.',
  },
});
app.use('/api/auth/forgot-password', forgotPasswordLimiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Logging
if (config.nodeEnv === 'development') {
  app.use(morgan('dev'));
}

// Files are stored in S3 — no local static file serving needed

// SoftwareWatch read-only data gateway. Mounted with its OWN DB-key auth and
// deliberately BEFORE the /api audit + maintenance chain, so it neither touches
// the app's JWT auth path nor gets blocked when maintenance mode is on. It is
// GET-only and structurally read-only (see src/softwareWatch/).
app.use('/api/software-watch/v1', softwareWatchGateway);

// Global audit logging for all mutations (POST/PUT/DELETE)
app.use('/api', globalAuditLog);

// Maintenance mode guard — blocks non-super-admin traffic when enabled
app.use('/api', maintenanceGuard);

// API routes
app.use('/api', routes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'The requested resource was not found.' });
});

// Global error handler
app.use(errorHandler);

export default app;
