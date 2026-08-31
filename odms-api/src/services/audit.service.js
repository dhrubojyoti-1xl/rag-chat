import prisma from '../config/database.js';
import { paginate, formatPaginationResponse } from '../utils/helpers.js';

class AuditService {
  async createAuditLog({ orgId, userId, action, entityType, entityId, ipAddress, userAgent, details }) {
    const log = await prisma.auditLog.create({
      data: {
        orgId: orgId || null,
        userId: userId || null,
        action,
        entityType,
        entityId: entityId || null,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        details: details || null,
      },
    });
    return log;
  }

  async getAuditLogs({ orgId, page = 1, limit = 20, search, action, entityType, startDate, endDate, userId, sortBy, sortOrder }) {
    const { skip, take } = paginate(page, limit);
    const where = {};

    // Super Admin (no orgId) sees all logs; org users see only their org's logs
    if (orgId) {
      where.orgId = orgId;
    }

    if (search) {
      // MongoDB/Prisma does not support nested relation filters in OR,
      // so first find matching user IDs, then include them in the main query.
      try {
        // Match on the COMBINED display name (first + last) and email, so a
        // search like "Vitthal Biradar" works even though no single column
        // contains the whole string (bug 0013977). Prisma/Mongo can't concat
        // columns in a query, so filter the org's users in JS.
        const s = search.trim().toLowerCase();
        const orgUsers = await prisma.user.findMany({
          where: orgId ? { orgId } : {},
          select: { id: true, firstName: true, lastName: true, email: true },
        });
        const matchingUserIds = orgUsers
          .filter((u) => {
            const fullName = `${u.firstName || ''} ${u.lastName || ''}`.toLowerCase();
            return fullName.includes(s) || (u.email || '').toLowerCase().includes(s);
          })
          .map((u) => u.id);

        const orConditions = [
          { action: { contains: search, mode: 'insensitive' } },
          { entityType: { contains: search, mode: 'insensitive' } },
        ];

        // Include user ID matches if any users were found
        if (matchingUserIds.length > 0) {
          orConditions.push({ userId: { in: matchingUserIds } });
        }

        where.OR = orConditions;
      } catch (err) {
        // Fallback: search only on direct fields if user lookup fails
        where.OR = [
          { action: { contains: search, mode: 'insensitive' } },
          { entityType: { contains: search, mode: 'insensitive' } },
        ];
      }
    }

    // `action` accepts a single value OR a comma-separated list (e.g. the
    // dashboard's Security Alerts filter passes several security actions).
    if (action) {
      const actions = String(action).split(',').map((a) => a.trim()).filter(Boolean);
      where.action = actions.length > 1 ? { in: actions } : actions[0];
    }
    if (entityType) where.entityType = entityType;
    if (userId) where.userId = userId;

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    // Confidential: never expose a platform admin's read-only "view as" sessions
    // to organisation users. These events stay only in the platform-level audit
    // log (Super Admin → Audit Logs), never in the org's own Reports → Audit Logs.
    const HIDDEN_ACTIONS = ['impersonate_start', 'impersonate_end', 'impersonate_stop'];
    if (where.action && typeof where.action === 'string') {
      // Single explicit action — never surface a hidden one by name.
      if (HIDDEN_ACTIONS.includes(where.action)) {
        where.action = { in: ['__never__'] };
      }
    } else if (where.action && Array.isArray(where.action.in)) {
      // A list of actions (e.g. the Security filter) — strip any hidden ones so
      // impersonation can never leak into an org-facing audit log.
      const allowed = where.action.in.filter((a) => !HIDDEN_ACTIONS.includes(a));
      where.action = { in: allowed.length ? allowed : ['__never__'] };
    } else if (!where.action) {
      where.action = { notIn: HIDDEN_ACTIONS };
    }

    // Server-side sort so ordering spans the ENTIRE audit trail, not just the
    // current page. The Timestamp column sorts by the full createdAt datetime
    // (date AND time together); default is newest-first.
    // Only the Timestamp column is sortable — Action/Module/IP are categorical
    // (Action & Module are filtered via their own dropdowns), not sort dimensions.
    const allowedSortFields = ['createdAt'];
    const orderBy = sortBy && allowedSortFields.includes(sortBy)
      ? { [sortBy]: sortOrder === 'asc' ? 'asc' : 'desc' }
      : { createdAt: 'desc' };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          user: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return formatPaginationResponse(logs, total, page, limit);
  }
}

export default new AuditService();
