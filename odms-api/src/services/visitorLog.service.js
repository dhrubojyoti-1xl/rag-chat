import prisma from '../config/database.js';
import { paginate, formatPaginationResponse, formatExportDate } from '../utils/helpers.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { parseUserAgent } from '../utils/uaParser.js';

// A session is considered "active" if it had activity within this window.
const ACTIVE_SESSION_WINDOW_MS = 15 * 60 * 1000;
const EXPORT_ROW_CAP = 10000;

class VisitorLogService {
  // ─── Write path (ingest) ────────────────────────────────────────────────
  /**
   * Record a single visitor event and keep its session row up to date.
   * Best-effort: callers swallow errors so tracking never breaks the app.
   */
  async recordEvent({
    user,
    ip,
    userAgent,
    sessionId,
    path,
    pageTitle,
    referrer,
    durationMs,
    eventType = 'page_view',
  }) {
    if (!sessionId || !path) return null;

    const { browser, os, device } = parseUserAgent(userAgent);
    const orgId = user?.orgId || null;
    const userId = user?.id || null;
    const now = new Date();

    // Upsert the session aggregate (start time on create, bump activity + page
    // count on every event). endedAt is set explicitly on a logout event.
    await prisma.visitorSession.upsert({
      where: { sessionId },
      create: {
        sessionId,
        orgId,
        userId,
        ipAddress: ip,
        userAgent,
        browser,
        os,
        device,
        pageCount: eventType === 'page_view' ? 1 : 0,
        startedAt: now,
        lastActivityAt: now,
      },
      update: {
        // Keep latest known identity/context on the session.
        orgId,
        userId,
        ipAddress: ip,
        userAgent,
        browser,
        os,
        device,
        lastActivityAt: now,
        ...(eventType === 'page_view' ? { pageCount: { increment: 1 } } : {}),
        ...(eventType === 'logout' ? { endedAt: now } : {}),
      },
    });

    return prisma.visitorLog.create({
      data: {
        orgId,
        userId,
        sessionId,
        eventType,
        path: String(path).slice(0, 1000),
        pageTitle: pageTitle ? String(pageTitle).slice(0, 300) : null,
        referrer: referrer ? String(referrer).slice(0, 1000) : null,
        durationMs: Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : null,
        ipAddress: ip,
        userAgent,
        browser,
        os,
        device,
      },
    });
  }

  // ─── Shared filter builders ─────────────────────────────────────────────
  _buildWhere({ orgId, userId, eventType, browser, device, path, ipAddress, startDate, endDate, search }) {
    const where = {};
    if (orgId) where.orgId = orgId;
    if (userId) where.userId = userId;
    if (eventType) where.eventType = eventType;
    if (browser) where.browser = { contains: browser, mode: 'insensitive' };
    if (device) where.device = device;
    if (path) where.path = { contains: path, mode: 'insensitive' };
    if (ipAddress) where.ipAddress = { contains: ipAddress, mode: 'insensitive' };
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }
    if (search) {
      const rx = escapeRegex(search);
      where.OR = [
        { path: { contains: rx, mode: 'insensitive' } },
        { pageTitle: { contains: rx, mode: 'insensitive' } },
        { ipAddress: { contains: rx, mode: 'insensitive' } },
        { browser: { contains: rx, mode: 'insensitive' } },
      ];
    }
    return where;
  }

  // ─── List (server-side pagination + filtering) ──────────────────────────
  async getVisitorLogs(params = {}) {
    const { page = 1, limit = 20 } = params;
    const where = this._buildWhere(params);
    const { skip, take } = paginate(parseInt(page, 10) || 1, parseInt(limit, 10) || 20);

    const [logs, total] = await Promise.all([
      prisma.visitorLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          organization: { select: { id: true, name: true, slug: true } },
        },
      }),
      prisma.visitorLog.count({ where }),
    ]);

    return formatPaginationResponse(logs, total, page, limit);
  }

  // ─── Dashboard statistics ───────────────────────────────────────────────
  async getStats(params = {}) {
    const where = this._buildWhere(params);
    const pageViewWhere = { ...where, eventType: 'page_view' };

    const [
      totalVisits,
      topPages,
      topBrowsers,
      deviceSplit,
      activeSessions,
      uniqueVisitors,
      uniqueSessions,
      uniqueIps,
      visitsOverTime,
    ] = await Promise.all([
      prisma.visitorLog.count({ where: pageViewWhere }),
      prisma.visitorLog.groupBy({
        by: ['path'],
        where: pageViewWhere,
        _count: { path: true },
        orderBy: { _count: { path: 'desc' } },
        take: 7,
      }),
      prisma.visitorLog.groupBy({
        by: ['browser'],
        where,
        _count: { browser: true },
        orderBy: { _count: { browser: 'desc' } },
        take: 6,
      }),
      this._deviceSplit(where),
      // "Active Now" = sessions with activity in the last 15 minutes. We do NOT
      // add `endedAt: null` here: sessions are created without that field (it's
      // only written on an explicit logout), and Prisma/MongoDB `{ endedAt: null }`
      // does not match documents where the field is absent — which made this count
      // always 0. The recent-activity window is the reliable "currently active"
      // signal (a just-logged-out session naturally drops off within the window).
      prisma.visitorSession.count({
        where: {
          ...(params.orgId ? { orgId: params.orgId } : {}),
          lastActivityAt: { gte: new Date(Date.now() - ACTIVE_SESSION_WINDOW_MS) },
        },
      }),
      this._countDistinct('userId', where),
      this._countDistinct('sessionId', where),
      this._countDistinct('ipAddress', where),
      this._visitsOverTime(pageViewWhere),
    ]);

    return {
      totalVisits,
      uniqueVisitors,
      uniqueSessions,
      uniqueIps,
      activeSessions,
      topPages: topPages.map((p) => ({ path: p.path, count: p._count.path })),
      topBrowsers: topBrowsers
        .filter((b) => b.browser)
        .map((b) => ({ browser: b.browser, count: b._count.browser })),
      deviceSplit,
      visitsOverTime,
    };
  }

  // Count distinct non-null values of a field via Mongo's `distinct` command.
  async _countDistinct(key, where) {
    try {
      const query = this._toMongoQuery(where);
      query[key] = { $ne: null };
      const res = await prisma.$runCommandRaw({
        distinct: 'visitor_logs',
        key,
        query,
      });
      return Array.isArray(res?.values) ? res.values.length : 0;
    } catch {
      return 0;
    }
  }

  // Daily page-view counts for the visits-over-time chart.
  async _visitsOverTime(pageViewWhere) {
    try {
      const match = this._toMongoQuery(pageViewWhere);
      const res = await prisma.$runCommandRaw({
        aggregate: 'visitor_logs',
        pipeline: [
          { $match: match },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ],
        cursor: {},
      });
      const batch = res?.cursor?.firstBatch || [];
      return batch.map((b) => ({ date: b._id, count: b.count }));
    } catch {
      return [];
    }
  }

  // Device breakdown counted by DISTINCT SESSION rather than raw event rows, so a
  // single mobile session that racked up several page views counts once
  // (mobile: 1), not once per event (mobile: 3). This mirrors the "Sessions"
  // metric, split by device — the intuitive meaning of a Devices pie.
  async _deviceSplit(where) {
    try {
      const match = this._toMongoQuery(where);
      const res = await prisma.$runCommandRaw({
        aggregate: 'visitor_logs',
        pipeline: [
          { $match: match },
          // Collapse to one row per (device, session)…
          { $group: { _id: { device: '$device', sessionId: '$sessionId' } } },
          // …then tally distinct sessions per device.
          { $group: { _id: '$_id.device', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ],
        cursor: {},
      });
      const batch = res?.cursor?.firstBatch || [];
      return batch.map((b) => ({ device: b._id || 'unknown', count: b.count }));
    } catch {
      return [];
    }
  }

  // Translate the Prisma `where` we build into a raw Mongo query for the raw
  // commands above. Only the subset of operators we actually use is mapped.
  _toMongoQuery(where) {
    // orgId/userId are stored as MongoDB ObjectId, so a raw query must compare
    // them as an ObjectId ({ $oid: ... } in extended JSON), not a plain string —
    // otherwise the match silently returns nothing. That's what made the stats
    // charts ("Visits over time", unique counts, device split) show "No data"
    // the moment an Organisation filter was applied, even though the table (which
    // goes through Prisma and gets the string→ObjectId conversion) had rows.
    const OBJECT_ID_FIELDS = new Set(['orgId', 'userId']);
    const q = {};
    for (const [field, val] of Object.entries(where)) {
      if (field === 'OR') continue; // search OR not needed for stat aggregations
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        if ('contains' in val) {
          q[field] = { $regex: val.contains, $options: 'i' };
        } else if ('gte' in val || 'lte' in val) {
          const range = {};
          if (val.gte) range.$gte = { $date: new Date(val.gte).toISOString() };
          if (val.lte) range.$lte = { $date: new Date(val.lte).toISOString() };
          q[field] = range;
        } else {
          q[field] = val;
        }
      } else if (OBJECT_ID_FIELDS.has(field) && typeof val === 'string') {
        q[field] = { $oid: val };
      } else {
        q[field] = val;
      }
    }
    return q;
  }

  // ─── Page analytics (per-path counts + avg duration) ────────────────────
  async getPageAnalytics(params = {}) {
    const where = this._buildWhere({ ...params, eventType: 'page_view' });
    const grouped = await prisma.visitorLog.groupBy({
      by: ['path'],
      where,
      _count: { path: true },
      _avg: { durationMs: true },
      orderBy: { _count: { path: 'desc' } },
      take: parseInt(params.limit, 10) || 50,
    });
    return grouped.map((g) => ({
      path: g.path,
      visits: g._count.path,
      avgDurationMs: g._avg.durationMs ? Math.round(g._avg.durationMs) : 0,
    }));
  }

  // ─── Session details + ordered journey/timeline ─────────────────────────
  async getSession(sessionId) {
    const session = await prisma.visitorSession.findUnique({
      where: { sessionId },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        organization: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!session) return null;

    const timeline = await prisma.visitorLog.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        eventType: true,
        path: true,
        pageTitle: true,
        referrer: true,
        durationMs: true,
        createdAt: true,
      },
    });

    return { session, timeline };
  }

  // ─── Export rows (flat, capped) — used by CSV/Excel/PDF exporters ────────
  async getExportRows(params = {}) {
    const where = this._buildWhere(params);
    const logs = await prisma.visitorLog.findMany({
      where,
      take: EXPORT_ROW_CAP,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { firstName: true, lastName: true, email: true } },
        organization: { select: { name: true } },
      },
    });
    return logs.map((l) => ({
      date: formatExportDate(l.createdAt, params.tz, { seconds: true }),
      user: l.user ? `${l.user.firstName} ${l.user.lastName}` : 'Anonymous',
      email: l.user?.email || '',
      organisation: l.organization?.name || '',
      eventType: l.eventType,
      path: l.path,
      pageTitle: l.pageTitle || '',
      browser: l.browser || '',
      os: l.os || '',
      device: l.device || '',
      ipAddress: l.ipAddress || '',
      sessionId: l.sessionId,
      durationMs: l.durationMs ?? '',
    }));
  }
}

export default new VisitorLogService();
