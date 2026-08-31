import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import emailService from './email.service.js';
import { createWebsiteLead } from './lead.service.js';

const VALID_SUBJECTS = ['general', 'demo', 'pricing', 'support', 'enterprise', 'partnership'];

// ─── Public: create a contact message ────────────────────────────────────────

const createMessage = async ({ name, email, phone, subject, message, ipAddress }) => {
  if (!name?.trim())    throw new ApiError(400, 'Name is required.');
  if (!email?.trim())   throw new ApiError(400, 'Email is required.');
  if (!message?.trim()) throw new ApiError(400, 'Message is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new ApiError(400, 'Please provide a valid email address.');
  }

  const record = await prisma.contactMessage.create({
    data: {
      name:    name.trim().slice(0, 100),
      email:   email.trim().toLowerCase().slice(0, 150),
      phone:   phone?.trim()?.slice(0, 20) || null,
      subject: VALID_SUBJECTS.includes(subject) ? subject : (subject?.trim()?.slice(0, 60) || null),
      message: message.trim().slice(0, 2000),
      ipAddress: ipAddress || null,
    },
  });

  // Fire-and-forget email alert (never block the user response)
  emailService
    .sendContactNotification({ name: record.name, email: record.email, phone: record.phone, subject: record.subject, message: record.message })
    .catch((e) => console.error('Contact notification email failed:', e.message));

  // Also record the enquiry as a first-party Lead (source: "website") so it lands
  // in the Leads pipeline, not just the Contact Messages inbox. Best-effort — a
  // lead-creation failure must never break the visitor's submission, which is
  // already saved above as the ContactMessage.
  createWebsiteLead({
    name: record.name,
    email: record.email,
    phone: record.phone,
    message: record.message,
    campaign: record.subject, // the enquiry subject doubles as the campaign label
    ipAddress: record.ipAddress,
  }).catch((e) => console.error('Website lead creation failed:', e.message));

  return record;
};

// ─── Super admin: list / manage ──────────────────────────────────────────────

const listMessages = async ({ page = 1, limit = 20, status, search } = {}) => {
  const skip = (page - 1) * limit;
  const where = {
    ...(status && status !== 'all' ? { status } : {}),
    ...(search
      ? {
          OR: [
            { name:    { contains: search, mode: 'insensitive' } },
            { email:   { contains: search, mode: 'insensitive' } },
            { message: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [data, total, unread] = await Promise.all([
    prisma.contactMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.contactMessage.count({ where }),
    prisma.contactMessage.count({ where: { status: 'new' } }),
  ]);

  return { data, total, page, limit, unread };
};

const markRead = async (id) => {
  const msg = await prisma.contactMessage.findUnique({ where: { id } });
  if (!msg) throw new ApiError(404, 'Message not found.');
  return prisma.contactMessage.update({ where: { id }, data: { status: 'read' } });
};

const deleteMessage = async (id) => {
  const msg = await prisma.contactMessage.findUnique({ where: { id } });
  if (!msg) throw new ApiError(404, 'Message not found.');
  await prisma.contactMessage.delete({ where: { id } });
};

const getUnreadCount = async () => prisma.contactMessage.count({ where: { status: 'new' } });

export default { createMessage, listMessages, markRead, deleteMessage, getUnreadCount };
