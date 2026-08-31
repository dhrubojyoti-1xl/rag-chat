import config from '../config/index.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import auditService from '../services/audit.service.js';
import * as leadService from '../services/lead.service.js';

// Where external providers should POST. Derived from the API's own base URL so
// it can't drift from reality (same reasoning as the Google SSO redirect URI).
const ingestUrlFor = (req, token) => {
  const base =
    config.apiBaseUrl ||
    `${req.protocol}://${req.get('host')}` ||
    `http://localhost:${config.port}`;
  return `${base.replace(/\/$/, '')}/api/public/leads/ingest/${token}`;
};

// ─── Connectors (Master Admin) ──────────────────────────────────────────────

export const listConnectors = catchAsync(async (req, res) => {
  const rows = await leadService.listConnectors();
  const withUrls = rows.map((c) => ({ ...c, ingestUrl: ingestUrlFor(req, c.token) }));
  res.json(new ApiResponse(200, { connectors: withUrls, types: leadService.CONNECTOR_TYPES }, 'Connectors retrieved'));
});

export const createConnector = catchAsync(async (req, res) => {
  const { type, name, secret } = req.body;
  const created = await leadService.createConnector({ type, name, secret });

  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: 'lead_connector.created',
      entityType: 'LeadConnector',
      entityId: created.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { type: created.type, name: created.name },
    })
    .catch(() => {});

  res.status(201).json(
    new ApiResponse(201, { ...created, ingestUrl: ingestUrlFor(req, created.token) }, 'Connector created'),
  );
});

export const updateConnector = catchAsync(async (req, res) => {
  const { name, enabled, secret, rotateToken } = req.body;
  const updated = await leadService.updateConnector(req.params.id, { name, enabled, secret, rotateToken });

  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: rotateToken ? 'lead_connector.token_rotated' : 'lead_connector.updated',
      entityType: 'LeadConnector',
      entityId: req.params.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      details: { enabled: updated.enabled },
    })
    .catch(() => {});

  res.json(new ApiResponse(200, { ...updated, ingestUrl: ingestUrlFor(req, updated.token) }, 'Connector updated'));
});

export const deleteConnector = catchAsync(async (req, res) => {
  const result = await leadService.deleteConnector(req.params.id);
  auditService
    .createAuditLog({
      orgId: req.user.orgId,
      userId: req.user.id,
      action: 'lead_connector.deleted',
      entityType: 'LeadConnector',
      entityId: req.params.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    })
    .catch(() => {});
  res.json(new ApiResponse(200, result, 'Connector deleted — its leads were kept.'));
});

// ─── Leads (Master Admin) ───────────────────────────────────────────────────

export const listLeads = catchAsync(async (req, res) => {
  const { status, source, search, page, limit } = req.query;
  const data = await leadService.listLeads({ status, source, search, page, limit });
  res.json(new ApiResponse(200, data, 'Leads retrieved'));
});

export const getLeadStats = catchAsync(async (req, res) => {
  res.json(new ApiResponse(200, await leadService.getLeadStats(), 'Lead stats retrieved'));
});

export const updateLead = catchAsync(async (req, res) => {
  const updated = await leadService.updateLead(req.params.id, req.body);
  res.json(new ApiResponse(200, updated, 'Lead updated'));
});

export const deleteLead = catchAsync(async (req, res) => {
  res.json(new ApiResponse(200, await leadService.deleteLead(req.params.id), 'Lead deleted'));
});

// ─── Ingest (public) ────────────────────────────────────────────────────────

/**
 * The endpoint external providers post to. Unauthenticated by necessity — Meta,
 * Google and n8n have no session — so the token in the URL plus the optional
 * X-Lead-Secret header are the only gate, and the route is rate-limited.
 */
export const ingest = catchAsync(async (req, res) => {
  const { token } = req.params;

  const provided = req.get('x-lead-secret') || req.query.secret || req.body?.secret;
  const ok = await leadService.connectorSecretMatches(token, provided);
  if (!ok) throw new ApiError(401, 'Invalid or missing connector secret.');

  const lead = await leadService.ingestLead(token, req.body, {
    ipAddress: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip,
  });

  // Reply small and fast: providers retry on anything that isn't a quick 2xx,
  // and a retry storm would duplicate leads.
  res.status(201).json({ success: true, id: lead.id });
});

/**
 * Meta/Facebook webhook handshake. Meta GETs the URL with hub.challenge before
 * it will deliver anything, and expects the raw challenge echoed back as plain
 * text. Included now so the endpoint is ready when the Meta app is approved.
 */
export const verifyWebhook = catchAsync(async (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && challenge) {
    const ok = await leadService.connectorSecretMatches(req.params.token, token);
    if (ok) return res.status(200).send(String(challenge));
    return res.status(403).send('Verification failed');
  }
  res.status(400).send('Bad request');
});
