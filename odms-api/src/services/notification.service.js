import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { paginate, formatPaginationResponse } from '../utils/helpers.js';
import { getIO } from '../config/socket.js';
import { ROLES } from '../utils/constants.js';

// Matches a document-detail deep link like "/documents/69ba57aa7454996c29693ba7".
// These are the notifications that 404 for a super admin: getDocument is
// org-scoped, so a super admin (platform-admin org) can never open another
// org's document, and clicking the notification only surfaces "Document not
// found" (bug 0005801).
//
// Only a 24-char hex ObjectId segment counts — LIST pages such as
// "/documents/archived", "/documents/upload", "/documents/expiring" are NOT deep
// links and must NOT be suppressed (they're valid for every role, and the
// deletion alert links here).
const DOCUMENT_DEEP_LINK = /^\/documents\/[a-f0-9]{24}$/i;

class NotificationService {
  async createNotification({ orgId, userId, type, title, message, link }) {
    // Guard (bug 0005801): never create a document-deep-link notification for a
    // super-admin recipient. Super admins are platform-scoped and cannot view
    // an organisation's document, so such a notification is unreachable — it
    // only leads to a "Document not found" error when clicked. This is the
    // single chokepoint every caller (signature, comment, etc.) flows through,
    // so the rule holds for current and future notification sources alike.
    // Notifications that don't point at a document detail page (system/billing,
    // signature-request lists, …) are unaffected.
    if (link && DOCUMENT_DEEP_LINK.test(link)) {
      const recipient = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: { select: { name: true } } },
      });
      if (recipient?.role?.name === ROLES.SUPER_ADMIN) {
        // Callers treat notifications as best-effort (fire-and-forget /
        // wrapped in try-catch) and never depend on the return value.
        return null;
      }
    }

    const notification = await prisma.notification.create({
      data: {
        orgId,
        userId,
        type,
        title,
        message,
        link: link || null,
        isRead: false,
      },
    });

    // Emit real-time notification via Socket.io
    try {
      const io = getIO();
      io.to(`user:${userId}`).emit('notification', notification);
    } catch {
      // Socket not initialized yet — skip real-time emit
    }

    return notification;
  }

  /**
   * Notify every active Org Admin of an organisation (optionally excluding the
   * actor, so an admin who performs an action isn't pinged about their own).
   * Best-effort per recipient. Used for deletion alerts (visibility over
   * important removals).
   */
  async notifyOrgAdmins({ orgId, excludeUserId, type, title, message, link }) {
    // Recipients = the org's admins. In a normal organisation these are its
    // org_admins; the Platform Administration org has super_admins (Master
    // Admins) instead, so include BOTH roles scoped to this orgId — that way a
    // Master Admin org isn't left without any deletion/alert recipients.
    const admins = await prisma.user.findMany({
      where: { orgId, status: 'active', role: { name: { in: [ROLES.ORG_ADMIN, ROLES.SUPER_ADMIN] } } },
      select: { id: true, email: true, firstName: true, lastName: true },
    });
    const recipients = admins.filter((a) => a.id !== excludeUserId);
    await Promise.all(
      recipients.map((a) =>
        this.createNotification({ orgId, userId: a.id, type, title, message, link }).catch(() => {}),
      ),
    );
    // Return the recipient list so callers can also email them without a 2nd query.
    return recipients;
  }

  /**
   * Notify every active platform admin (super_admin) — used for platform-level
   * events that have no single organisation, e.g. Standard Policy Template
   * archive/delete. Returns the recipient list for optional emailing.
   */
  async notifyPlatformAdmins({ excludeUserId, type, title, message, link }) {
    const admins = await prisma.user.findMany({
      where: { status: 'active', role: { name: ROLES.SUPER_ADMIN } },
      select: { id: true, email: true, firstName: true, lastName: true, orgId: true },
    });
    const recipients = admins.filter((a) => a.id !== excludeUserId);
    await Promise.all(
      recipients.map((a) =>
        this.createNotification({ orgId: a.orgId, userId: a.id, type, title, message, link }).catch(() => {}),
      ),
    );
    return recipients;
  }

  async getUserNotifications({ orgId, userId, page = 1, limit = 20, unreadOnly = false, search }) {
    const { skip, take } = paginate(page, limit);
    const where = { orgId, userId };
    if (unreadOnly) where.isRead = false;

    // Optional substring search across title, message, and type (case-insensitive).
    // Matches the placeholder hint on the Notifications page.
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { title: { contains: q, mode: 'insensitive' } },
        { message: { contains: q, mode: 'insensitive' } },
        { type: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [notifications, total] = await Promise.all([
      prisma.notification.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.notification.count({ where }),
    ]);

    return formatPaginationResponse(notifications, total, page, limit);
  }

  async markAsRead(id, orgId, userId) {
    const notification = await prisma.notification.findFirst({ where: { id, orgId, userId } });
    if (!notification) throw new ApiError(404, 'Notification not found');

    const updated = await prisma.notification.update({
      where: { id },
      data: { isRead: true },
    });
    return updated;
  }

  async markAllAsRead(orgId, userId) {
    const result = await prisma.notification.updateMany({
      where: { orgId, userId, isRead: false },
      data: { isRead: true },
    });
    return { count: result.count };
  }

  async getUnreadCount(orgId, userId) {
    const count = await prisma.notification.count({
      where: { orgId, userId, isRead: false },
    });
    return count;
  }

  async deleteNotification(id, orgId, userId) {
    const notification = await prisma.notification.findFirst({ where: { id, orgId, userId } });
    if (!notification) throw new ApiError(404, 'Notification not found');

    await prisma.notification.delete({ where: { id } });
    return { message: 'Notification deleted' };
  }
}

export default new NotificationService();
