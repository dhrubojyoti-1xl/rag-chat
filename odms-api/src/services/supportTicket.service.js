import { randomBytes } from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import emailService from './email.service.js';
import notificationService from './notification.service.js';
import { sanitizeRichText, isEffectivelyEmpty, exceedsMaxBytes } from '../utils/sanitizeHtml.js';
import { uploadToS3, getSignedDownloadUrl } from '../config/s3.js';

// ─── Allowed values ──────────────────────────────────────────────────────────
const CATEGORIES = ['general', 'technical', 'billing', 'feature_request', 'other'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];

const fullName = (u) =>
  u ? `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email : 'Unknown';

// Flatten a ticket record (with includes) into the shape the UI expects.
const shapeTicket = (t) => ({
  id: t.id,
  // Human-readable, unique reference derived from the (unique) ObjectId, e.g.
  // "TKT-6A5B0177". Stable per ticket, works for existing + new tickets with no
  // schema change, and is shown across the list/detail for tracking & reference.
  ticketNumber: `TKT-${String(t.id).slice(-8).toUpperCase()}`,
  orgId: t.orgId,
  organizationName: t.organization?.name || '-',
  userId: t.userId,
  createdByName: fullName(t.creator),
  createdByEmail: t.creator?.email || null,
  createdByRole: t.creator?.role?.name || null,
  subject: t.subject,
  description: t.description,
  category: t.category,
  priority: t.priority,
  status: t.status,
  attachments: Array.isArray(t.attachments) ? t.attachments : [],
  attachmentCount: Array.isArray(t.attachments) ? t.attachments.length : 0,
  replyCount: t._count?.replies ?? undefined,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
  resolvedAt: t.resolvedAt,
  replies: t.replies
    ? t.replies.map((r) => ({
        id: r.id,
        authorId: r.authorId,
        authorRole: r.authorRole,
        authorName: fullName(r.author),
        message: r.message,
        attachments: Array.isArray(r.attachments) ? r.attachments : [],
        createdAt: r.createdAt,
      }))
    : undefined,
});

class SupportTicketService {
  // Upload ticket/reply attachment files to S3, returning stored metadata.
  // Each entry: { name, key, size, type }. Files are validated by the multer
  // middleware (type + ≤10MB each, ≤5 files).
  async _uploadAttachments(orgId, files) {
    if (!files || !files.length) return [];
    const out = [];
    for (const f of files) {
      const safe = (f.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
      const key = `${orgId}/support/${randomBytes(8).toString('hex')}-${safe}`;
      await uploadToS3(f.buffer, key, f.mimetype);
      out.push({ name: f.originalname, key, size: f.size, type: f.mimetype });
    }
    return out;
  }

  // Add a short-lived presigned download URL to every attachment on a shaped
  // ticket (and its replies) so the UI can preview/download them.
  async _addAttachmentUrls(ticket) {
    if (!ticket) return ticket;
    const withUrls = async (arr) =>
      Promise.all(
        (arr || []).map(async (a) => ({
          ...a,
          url: a?.key ? await getSignedDownloadUrl(a.key, 3600).catch(() => null) : null,
        })),
      );
    ticket.attachments = await withUrls(ticket.attachments);
    if (Array.isArray(ticket.replies)) {
      ticket.replies = await Promise.all(
        ticket.replies.map(async (r) => ({ ...r, attachments: await withUrls(r.attachments) })),
      );
    }
    return ticket;
  }

  // Active master (super) admins — they receive new-ticket / org-reply alerts.
  async _getMasterAdmins() {
    return prisma.user.findMany({
      where: { role: { is: { name: 'super_admin' } }, status: 'active' },
      select: { id: true, email: true, orgId: true, firstName: true, lastName: true },
    });
  }

  // Fire-and-forget: in-app notification + email. Never blocks / throws.
  _notify({ userId, orgId, orgName, type, title, message, link, email, emailSubject, emailHtml }) {
    if (userId) {
      notificationService
        .createNotification({ orgId, userId, type, title, message, link })
        .catch((e) => console.error('Support ticket notification failed:', e.message));
    }
    if (email) {
      emailService
        .sendEmail({
          to: email,
          subject: emailSubject,
          html: emailHtml,
          category: 'Support Ticket',
          orgId,
          orgName,
        })
        .catch((e) => console.error('Support ticket email failed:', e.message));
    }
  }

  // ─── ORG SIDE ──────────────────────────────────────────────────────────────

  async createTicket({ orgId, userId, subject, description, category, priority, files }) {
    if (!subject?.trim()) throw new ApiError(400, 'Subject is required.');
    // Reject oversize BEFORE sanitising, then sanitise the rich-text body on the
    // server (the authority — client sanitisation is decoration). Emptiness is
    // checked against the STRIPPED plaintext so "<p><br></p>" is rejected.
    if (exceedsMaxBytes(description)) throw new ApiError(400, 'Description is too large.');
    const bodyHtml = sanitizeRichText(description);
    if (isEffectivelyEmpty(bodyHtml)) throw new ApiError(400, 'Description is required.');

    const cat = CATEGORIES.includes(category) ? category : 'general';
    const pri = PRIORITIES.includes(priority) ? priority : 'medium';
    const attachments = await this._uploadAttachments(orgId, files);

    const ticket = await prisma.supportTicket.create({
      data: {
        orgId,
        userId,
        subject: subject.trim().slice(0, 150),
        description: bodyHtml, // sanitized HTML
        category: cat,
        priority: pri,
        status: 'open',
        attachments,
      },
      include: {
        organization: { select: { name: true } },
        creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
      },
    });

    // Alert all master admins (in-app + email).
    const orgName = ticket.organization?.name || 'An organisation';
    const masters = await this._getMasterAdmins();
    masters.forEach((m) => {
      this._notify({
        userId: m.id,
        orgId: m.orgId,
        orgName,
        type: 'support_ticket',
        title: 'New Support Ticket',
        message: `${orgName} raised a ticket: "${ticket.subject}"`,
        link: '/superadmin/support-tickets',
        email: m.email,
        emailSubject: `[${pri.toUpperCase()}] New Support Ticket from ${orgName}`,
        emailHtml: `
          <p>A new support ticket has been raised.</p>
          <p><strong>Organisation:</strong> ${orgName}<br/>
          <strong>Raised by:</strong> ${fullName(ticket.creator)}<br/>
          <strong>Priority:</strong> ${pri}<br/>
          <strong>Subject:</strong> ${ticket.subject}</p>
          <div>${ticket.description}</div>`,
      });
    });

    return this._addAttachmentUrls(shapeTicket(ticket));
  }

  // `scopeUserId`, when set, restricts the list to that user's own submissions
  // (a normal employee/manager). Org admins & super admins pass it undefined and
  // see the whole org. Scoping is applied IN THE QUERY, never after fetch.
  async listOrgTickets({ orgId, page = 1, limit = 20, status, search, scopeUserId }) {
    const skip = (page - 1) * limit;
    const where = {
      orgId,
      ...(scopeUserId ? { userId: scopeUserId } : {}),
      ...(status && status !== 'all' ? { status } : {}),
      ...(search
        ? {
            OR: [
              { subject: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: {
          organization: { select: { name: true } },
          creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
          _count: { select: { replies: true } },
        },
      }),
      prisma.supportTicket.count({ where }),
    ]);

    return { data: rows.map(shapeTicket), total, page, limit };
  }

  async getOrgTicket({ orgId, ticketId, scopeUserId }) {
    const ticket = await prisma.supportTicket.findFirst({
      // scopeUserId (a normal user) can only open their OWN submission — the
      // ownership predicate is in the query, so a guessed id 404s (no IDOR).
      where: { id: ticketId, orgId, ...(scopeUserId ? { userId: scopeUserId } : {}) },
      include: {
        organization: { select: { name: true } },
        creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { firstName: true, lastName: true, email: true } } },
        },
      },
    });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');
    return this._addAttachmentUrls(shapeTicket(ticket));
  }

  async addOrgReply({ orgId, ticketId, userId, message, scopeUserId, files }) {
    if (exceedsMaxBytes(message)) throw new ApiError(400, 'Reply is too large.');
    const msgHtml = sanitizeRichText(message);
    const attachments = await this._uploadAttachments(orgId, files);
    // A reply may be JUST an attachment (e.g. a screenshot), so allow an empty
    // message when at least one file is attached.
    if (isEffectivelyEmpty(msgHtml) && attachments.length === 0) {
      throw new ApiError(400, 'Reply message or an attachment is required.');
    }

    const ticket = await prisma.supportTicket.findFirst({
      // Ownership scoping: a normal user can only reply on their own ticket.
      where: { id: ticketId, orgId, ...(scopeUserId ? { userId: scopeUserId } : {}) },
      include: { organization: { select: { name: true } } },
    });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');
    if (ticket.status === 'closed') throw new ApiError(400, 'This ticket is closed.');

    await prisma.supportTicketReply.create({
      data: { ticketId, authorId: userId, authorRole: 'org', message: msgHtml, attachments },
    });
    // A customer reply re-opens a resolved ticket and bumps updatedAt.
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status: ticket.status === 'resolved' ? 'open' : ticket.status, updatedAt: new Date() },
    });

    // Alert master admins of the customer reply.
    const orgName = ticket.organization?.name || 'An organisation';
    const masters = await this._getMasterAdmins();
    masters.forEach((m) => {
      this._notify({
        userId: m.id,
        orgId: m.orgId,
        orgName,
        type: 'support_ticket',
        title: 'New Reply on Support Ticket',
        message: `${orgName} replied on "${ticket.subject}"`,
        link: '/superadmin/support-tickets',
        email: m.email,
        emailSubject: `New reply on support ticket: ${ticket.subject}`,
        emailHtml: `<p>${orgName} replied on the ticket "<strong>${ticket.subject}</strong>":</p>
          <div>${msgHtml}</div>`,
      });
    });

    return this.getOrgTicket({ orgId, ticketId });
  }

  // ─── MASTER ADMIN SIDE ──────────────────────────────────────────────────────

  async listAllTickets({ page = 1, limit = 20, status, priority, search }) {
    const skip = (page - 1) * limit;
    const where = {
      ...(status && status !== 'all' ? { status } : {}),
      ...(priority && priority !== 'all' ? { priority } : {}),
      ...(search
        ? {
            OR: [
              { subject: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total, grouped] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: limit,
        include: {
          organization: { select: { name: true } },
          creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
          _count: { select: { replies: true } },
        },
      }),
      prisma.supportTicket.count({ where }),
      // Platform-wide status breakdown (independent of the current filters).
      prisma.supportTicket.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const stats = { total: 0, open: 0, in_progress: 0, resolved: 0, closed: 0 };
    grouped.forEach((g) => {
      if (stats[g.status] !== undefined) stats[g.status] = g._count._all;
      stats.total += g._count._all;
    });

    return { data: rows.map(shapeTicket), total, page, limit, stats };
  }

  async getTicket({ ticketId }) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        organization: { select: { name: true } },
        creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
        replies: {
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { firstName: true, lastName: true, email: true } } },
        },
      },
    });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');
    return this._addAttachmentUrls(shapeTicket(ticket));
  }

  async addMasterReply({ ticketId, userId, message, files }) {
    if (exceedsMaxBytes(message)) throw new ApiError(400, 'Reply is too large.');
    const msgHtml = sanitizeRichText(message);

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        organization: { select: { name: true } },
        creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
      },
    });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');
    const attachments = await this._uploadAttachments(ticket.orgId, files);
    if (isEffectivelyEmpty(msgHtml) && attachments.length === 0) {
      throw new ApiError(400, 'Reply message or an attachment is required.');
    }
    // Closed is terminal — no further replies from support either (mirrors the
    // customer-reply guard so a closed ticket can't be revived from either side).
    if (ticket.status === 'closed') throw new ApiError(400, 'This ticket is closed.');

    await prisma.supportTicketReply.create({
      data: { ticketId, authorId: userId, authorRole: 'master', message: msgHtml, attachments },
    });
    // First master response moves an open ticket to in-progress.
    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: { status: ticket.status === 'open' ? 'in_progress' : ticket.status, updatedAt: new Date() },
    });

    // Alert the org admin who raised the ticket.
    this._notify({
      userId: ticket.userId,
      orgId: ticket.orgId,
      orgName: ticket.organization?.name,
      type: 'support_ticket',
      title: 'Support Team Replied',
      message: `Support replied on your ticket "${ticket.subject}"`,
      link: '/admin/support-tickets',
      email: ticket.creator?.email,
      emailSubject: `Support replied on your ticket: ${ticket.subject}`,
      emailHtml: `<p>The support team replied on your ticket "<strong>${ticket.subject}</strong>":</p>
        <div>${msgHtml}</div>`,
    });

    return this.getTicket({ ticketId });
  }

  async updateStatus({ ticketId, status }) {
    if (!STATUSES.includes(status)) throw new ApiError(400, 'Invalid status.');

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        organization: { select: { name: true } },
        creator: { select: { firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
      },
    });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');

    // "Closed" is a terminal state — once a ticket is closed it cannot be
    // reopened or moved to any other status. (Re-selecting "closed" is a no-op.)
    if (ticket.status === 'closed' && status !== 'closed') {
      throw new ApiError(400, 'This ticket is closed and cannot be reopened.');
    }

    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        status,
        resolvedAt: status === 'resolved' || status === 'closed' ? new Date() : null,
        updatedAt: new Date(),
      },
    });

    const labels = { open: 'Open', in_progress: 'In Progress', resolved: 'Resolved', closed: 'Closed' };
    this._notify({
      userId: ticket.userId,
      orgId: ticket.orgId,
      orgName: ticket.organization?.name,
      type: 'support_ticket',
      title: 'Support Ticket Updated',
      message: `Your ticket "${ticket.subject}" is now ${labels[status]}`,
      link: '/admin/support-tickets',
      email: ticket.creator?.email,
      emailSubject: `Your support ticket is now ${labels[status]}: ${ticket.subject}`,
      emailHtml: `<p>Your support ticket "<strong>${ticket.subject}</strong>" status changed to <strong>${labels[status]}</strong>.</p>`,
    });

    return this.getTicket({ ticketId });
  }

  async deleteTicket({ ticketId }) {
    const ticket = await prisma.supportTicket.findUnique({ where: { id: ticketId } });
    if (!ticket) throw new ApiError(404, 'Support ticket not found.');
    await prisma.supportTicket.delete({ where: { id: ticketId } });
    return { message: 'Support ticket deleted.' };
  }
}

export default new SupportTicketService();
