/**
 * Latest Updates — the platform changelog.
 *
 * Master Admin writes entries (draft first, publish when the release actually
 * goes out); every user reads the published feed.
 *
 * Draft/publish exists so release notes can be written BEFORE a deploy and
 * flipped live at the right moment — otherwise notes get written at 11pm during
 * the release, which is when they get written badly or not at all.
 *
 * "New" badge: one `lastSeenUpdatesAt` timestamp per user, compared against
 * `releasedAt`. A read-receipt row per user per update would grow
 * users × updates for a purely cosmetic badge.
 */

import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

export const CATEGORIES = ['Feature', 'Improvement', 'Fix', 'Security'];

const MAX = { version: 20, title: 120, summary: 300, description: 20000 };

/**
 * Server-side validation. The client validates too, but a client can be
 * bypassed — anything that reaches the database is checked here.
 * Messages are field-specific and end with a full stop.
 */
const validate = ({ version, title, summary, description, category, releasedAt }, { partial = false } = {}) => {
  const out = {};

  if (!partial || title !== undefined) {
    const t = String(title ?? '').trim();
    if (!t) throw new ApiError(400, 'Title is required.');
    if (t.length > MAX.title) throw new ApiError(400, `Title cannot exceed ${MAX.title} characters.`);
    out.title = t;
  }

  if (version !== undefined) {
    const v = String(version ?? '').trim();
    if (v.length > MAX.version) throw new ApiError(400, `Version cannot exceed ${MAX.version} characters.`);
    out.version = v || null;
  }

  if (summary !== undefined) {
    const s = String(summary ?? '').trim();
    if (s.length > MAX.summary) throw new ApiError(400, `Summary cannot exceed ${MAX.summary} characters.`);
    out.summary = s || null;
  }

  if (description !== undefined) {
    const d = String(description ?? '').trim();
    if (d.length > MAX.description) {
      throw new ApiError(400, `Description cannot exceed ${MAX.description} characters.`);
    }
    out.description = d || null;
  }

  if (!partial || category !== undefined) {
    const c = String(category ?? 'Feature').trim();
    if (!CATEGORIES.includes(c)) {
      throw new ApiError(400, `Category must be one of: ${CATEGORIES.join(', ')}.`);
    }
    out.category = c;
  }

  if (releasedAt !== undefined) {
    const d = new Date(releasedAt);
    if (Number.isNaN(d.getTime())) throw new ApiError(400, 'Release Date is not a valid date.');
    out.releasedAt = d;
  }

  return out;
};

// ─── Master Admin ───────────────────────────────────────────────────────────

/**
 * Admin list — drafts included. Record count and rows come from ONE call so the
 * table's count can never disagree with what's rendered.
 */
export const listForAdmin = async ({ search, category, status, page = 1, limit = 10 } = {}) => {
  const where = {};
  if (category && category !== 'all') where.category = category;
  if (status === 'published') where.isPublished = true;
  if (status === 'draft') where.isPublished = false;
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { title: { contains: q, mode: 'insensitive' } },
      { summary: { contains: q, mode: 'insensitive' } },
      { version: { contains: q, mode: 'insensitive' } },
    ];
  }

  const take = Math.min(Number(limit) || 10, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

  const [updates, total] = await Promise.all([
    prisma.productUpdate.findMany({ where, orderBy: { releasedAt: 'desc' }, skip, take }),
    prisma.productUpdate.count({ where }),
  ]);

  return { updates, total, page: Number(page) || 1, limit: take };
};

export const createUpdate = async (data, userId) => {
  const clean = validate(data);
  return prisma.productUpdate.create({
    data: {
      ...clean,
      releasedAt: clean.releasedAt || new Date(),
      isPublished: !!data.isPublished,
      createdById: userId || null,
    },
  });
};

export const updateUpdate = async (id, data) => {
  const existing = await prisma.productUpdate.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Update not found.');

  const clean = validate(data, { partial: true });
  if (data.isPublished !== undefined) clean.isPublished = !!data.isPublished;

  return prisma.productUpdate.update({ where: { id }, data: clean });
};

export const deleteUpdate = async (id) => {
  const existing = await prisma.productUpdate.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, 'Update not found.');
  await prisma.productUpdate.delete({ where: { id } });
  return { id, title: existing.title };
};

// ─── Everyone ───────────────────────────────────────────────────────────────

/**
 * The user-facing feed: published entries only, newest first.
 *
 * `isNew` is computed per viewer from their own lastSeenUpdatesAt, so the badge
 * is personal without storing anything per update.
 */
export const listForUser = async (userId, { page = 1, limit = 10 } = {}) => {
  const take = Math.min(Number(limit) || 10, 100);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;

  const [user, updates, total] = await Promise.all([
    userId
      ? prisma.user.findUnique({ where: { id: userId }, select: { lastSeenUpdatesAt: true } })
      : Promise.resolve(null),
    prisma.productUpdate.findMany({
      where: { isPublished: true },
      orderBy: { releasedAt: 'desc' },
      skip,
      take,
    }),
    prisma.productUpdate.count({ where: { isPublished: true } }),
  ]);

  const lastSeen = user?.lastSeenUpdatesAt || null;
  return {
    updates: updates.map((u) => ({
      ...u,
      isNew: !lastSeen || new Date(u.releasedAt) > new Date(lastSeen),
    })),
    total,
    page: Number(page) || 1,
    limit: take,
  };
};

/** Count of published updates the viewer hasn't seen — drives the "New" badge. */
export const getUnseenCount = async (userId) => {
  if (!userId) return 0;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { lastSeenUpdatesAt: true },
  });
  return prisma.productUpdate.count({
    where: {
      isPublished: true,
      ...(user?.lastSeenUpdatesAt ? { releasedAt: { gt: user.lastSeenUpdatesAt } } : {}),
    },
  });
};

/** Called when the user opens the page — clears their badge. */
export const markSeen = async (userId) => {
  if (!userId) return { ok: false };
  await prisma.user.update({
    where: { id: userId },
    data: { lastSeenUpdatesAt: new Date() },
  });
  return { ok: true };
};
