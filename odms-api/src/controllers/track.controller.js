import visitorLogService from '../services/visitorLog.service.js';
import { getClientIp } from '../middleware/audit.middleware.js';

/**
 * Ingest a single visitor-tracking event from the client.
 *
 * Fire-and-forget by design: tracking must never disrupt the user, so we always
 * respond 204 and swallow any persistence error. Identity (user + org) comes
 * from the authenticated request; IP and User-Agent are read server-side so the
 * client can't spoof them.
 */
export const track = async (req, res) => {
  try {
    const { sessionId, path, pageTitle, referrer, durationMs, eventType } = req.body || {};
    await visitorLogService.recordEvent({
      user: req.user,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'] || null,
      sessionId,
      path,
      pageTitle,
      referrer,
      durationMs,
      eventType,
    });
  } catch {
    // Never surface tracking failures to the client.
  }
  res.status(204).end();
};
