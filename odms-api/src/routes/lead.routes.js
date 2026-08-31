import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate } from '../middleware/auth.middleware.js';
import { isSuperAdmin } from '../middleware/rbac.middleware.js';
import {
  listConnectors, createConnector, updateConnector, deleteConnector,
  listLeads, getLeadStats, updateLead, deleteLead,
  ingest, verifyWebhook,
} from '../controllers/lead.controller.js';

/**
 * Lead + connector administration — Master Admin only. Leads are prospective
 * customers for the platform itself, so no organisation should see them.
 */
export const leadAdminRouter = Router();
leadAdminRouter.use(authenticate, isSuperAdmin);

leadAdminRouter.get('/', listLeads);
leadAdminRouter.get('/stats', getLeadStats);
leadAdminRouter.patch('/:id', updateLead);
leadAdminRouter.delete('/:id', deleteLead);

leadAdminRouter.get('/connectors/list', listConnectors);
leadAdminRouter.post('/connectors', createConnector);
leadAdminRouter.patch('/connectors/:id', updateConnector);
leadAdminRouter.delete('/connectors/:id', deleteConnector);

/**
 * Public ingestion. Unauthenticated by necessity — Meta, Google Lead Forms and
 * n8n have no session to present. The unguessable token plus the optional
 * X-Lead-Secret are the gate.
 *
 * Rate limited per IP: this URL is on the open internet, and without a cap a
 * single script could flood the leads table. The ceiling is generous enough for
 * a real ad campaign's burst but stops abuse.
 */
const ingestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many lead submissions. Please slow down.' },
});

export const leadIngestRouter = Router();
// GET on the same URL is Meta's subscription handshake (hub.challenge).
leadIngestRouter.get('/ingest/:token', verifyWebhook);
leadIngestRouter.post('/ingest/:token', ingestLimiter, ingest);
