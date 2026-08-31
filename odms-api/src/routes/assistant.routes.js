import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission, isOrgAdmin } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import config from '../config/index.js';
import {
  askSchema,
  summariseDocumentSchema,
  reindexSchema,
} from '../validations/assistant.validation.js';
import {
  getStatus,
  ask,
  summariseDocument,
  getIndexStatus,
  reindex,
} from '../controllers/assistant.controller.js';

const router = Router();

// Every route is authenticated. There is no public or token-only entry point to
// the assistant — it can only ever answer as a signed-in employee, because that
// identity is what determines which documents are searched.
router.use(authenticate);

/**
 * Per-user throttle on the AI-calling routes.
 *
 * Keyed on the user id rather than the IP, so a whole office behind one NAT
 * address is not throttled as a single client — and so a user cannot dodge the
 * limit by changing networks. Matches the app's existing express-rate-limit
 * usage in app.js.
 */
const assistantLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: config.assistant.limits.rateLimitPerHour,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: {
    success: false,
    message: 'You have reached the Company Assistant usage limit for this hour. Please try again later.',
  },
});

// Whether the feature is configured. Cheap, no AI call, so it is not throttled —
// the UI calls it on page load to decide what to render.
router.get('/status', getStatus);

// ── Administration ─────────────────────────────────────────────────────────
// Declared before the employee routes so "index-status" and "reindex" are not
// captured by a later parameterised path.
router.get('/index-status', isOrgAdmin, getIndexStatus);
router.post('/reindex', isOrgAdmin, validate(reindexSchema), reindex);

// ── Employee-facing ────────────────────────────────────────────────────────
// Gated on `documents:read`, the same permission the document list uses: a role
// that cannot read documents at all has nothing for the assistant to search.
// The permission is only an entry gate — WHICH documents are searched is
// decided per user inside the retrieval service.
router.post('/ask', hasPermission('documents:read'), assistantLimiter, validate(askSchema), ask);

// Summarise one document. `documents:read` plus the per-document access checks
// the service performs against the live row.
router.post(
  '/documents/:id/summary',
  hasPermission('documents:read'),
  assistantLimiter,
  validate(summariseDocumentSchema),
  summariseDocument,
);

export default router;
