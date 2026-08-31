/**
 * Referral programme — organisation-to-organisation.
 *
 * An org shares /register?ref=<code>. When a company that signed up through
 * that link ACTIVATES BY PAYING, the referrer earns bonus days on their trial
 * (if still trialling) or on their next renewal.
 *
 * Design decisions worth knowing:
 *
 *  • Only a VERIFIED PAYMENT rewards a referral. A Master Admin manually
 *    flipping an org to "active" must never mint free days — otherwise routine
 *    admin work silently hands out bonuses nobody can trace.
 *
 *  • The bonus is LOCKED AT ACTIVATION, not read live at display time. Raising
 *    the platform bonus from 30 to 90 days must not retroactively re-price
 *    referrals that already converted.
 *
 *  • A stacked cap bounds total days per referrer. Without it, one org
 *    referring 20 companies at 60 days each walks away with 3+ years free.
 *
 *  • Self-referral is rejected, and an org can only be referred once (enforced
 *    by a unique index on referredOrgId) — the two cheapest abuse vectors.
 *
 * Config lives as platform_* OrgSetting rows (same pattern as system settings
 * and Google SSO), so there's no separate config model to migrate.
 */

import { randomBytes } from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';

const PLATFORM_SLUG = 'platform-admin';
const KEY_ENABLED = 'platform_referralEnabled';
const KEY_BONUS_DAYS = 'platform_referralBonusDays';
const KEY_MAX_STACKED = 'platform_referralMaxStackedDays';

const DEFAULTS = {
  enabled: false,
  bonusDays: 30, // "1 month extra"
  maxStackedDays: 365,
};

// Crockford-style base32 (no I/L/O/U) — a referral code gets read aloud and
// retyped from emails, so letters that look like digits are excluded.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

const generateCode = () => {
  const bytes = randomBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
};

// ─── Config ─────────────────────────────────────────────────────────────────

const getPlatformOrgId = async () => {
  const org = await prisma.organization.findFirst({
    where: { slug: PLATFORM_SLUG },
    select: { id: true },
  });
  if (!org) throw new ApiError(500, 'Platform organisation not found.');
  return org.id;
};

export const getConfig = async () => {
  try {
    const orgId = await getPlatformOrgId();
    const rows = await prisma.orgSetting.findMany({
      where: { orgId, key: { in: [KEY_ENABLED, KEY_BONUS_DAYS, KEY_MAX_STACKED] } },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    return {
      enabled: map[KEY_ENABLED] === true || map[KEY_ENABLED] === 'true',
      bonusDays: num(map[KEY_BONUS_DAYS], DEFAULTS.bonusDays),
      maxStackedDays: num(map[KEY_MAX_STACKED], DEFAULTS.maxStackedDays),
    };
  } catch {
    return { ...DEFAULTS };
  }
};

export const updateConfig = async ({ enabled, bonusDays, maxStackedDays }) => {
  const orgId = await getPlatformOrgId();
  const before = await getConfig();

  const nextEnabled = enabled === undefined ? before.enabled : !!enabled;
  const nextBonus = bonusDays === undefined ? before.bonusDays : Math.trunc(Number(bonusDays));
  const nextMax = maxStackedDays === undefined ? before.maxStackedDays : Math.trunc(Number(maxStackedDays));

  if (!Number.isFinite(nextBonus) || nextBonus < 1 || nextBonus > 365) {
    throw new ApiError(400, 'Bonus days must be a whole number between 1 and 365.');
  }
  if (!Number.isFinite(nextMax) || nextMax < 0 || nextMax > 3650) {
    throw new ApiError(400, 'Maximum stacked bonus days must be between 0 and 3650.');
  }

  await Promise.all([
    prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key: KEY_ENABLED } },
      create: { orgId, key: KEY_ENABLED, value: nextEnabled },
      update: { value: nextEnabled },
    }),
    prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key: KEY_BONUS_DAYS } },
      create: { orgId, key: KEY_BONUS_DAYS, value: nextBonus },
      update: { value: nextBonus },
    }),
    prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key: KEY_MAX_STACKED } },
      create: { orgId, key: KEY_MAX_STACKED, value: nextMax },
      update: { value: nextMax },
    }),
  ]);

  return {
    config: { enabled: nextEnabled, bonusDays: nextBonus, maxStackedDays: nextMax },
    changes: {
      enabledChanged: before.enabled !== nextEnabled,
      bonusChanged: before.bonusDays !== nextBonus,
      capChanged: before.maxStackedDays !== nextMax,
      enabled: nextEnabled,
    },
  };
};

// ─── Referral code ──────────────────────────────────────────────────────────

/**
 * Return this org's code, generating one on first use. Lazy so existing orgs
 * need no backfill migration.
 *
 * Uniqueness is enforced HERE rather than by a DB constraint: MongoDB can't
 * hold a unique index on a nullable column that most rows leave empty (every
 * null counts as the same key), so we check-then-assign and retry on collision.
 * With 32^8 (~1.1 trillion) possible codes a collision is vanishingly rare, but
 * checking costs one indexed lookup and removes the guesswork.
 */
export const ensureReferralCode = async (orgId) => {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { referralCode: true },
  });
  if (!org) throw new ApiError(404, 'Organisation not found.');
  if (org.referralCode) return org.referralCode;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const taken = await prisma.organization.findFirst({
      where: { referralCode: code },
      select: { id: true },
    });
    if (taken) continue; // astronomically unlikely — draw another

    const updated = await prisma.organization.update({
      where: { id: orgId },
      data: { referralCode: code },
      select: { referralCode: true },
    });
    return updated.referralCode;
  }
  throw new ApiError(500, 'Could not generate a referral code. Please try again.');
};

// ─── Signup attribution ─────────────────────────────────────────────────────

/**
 * Record that `referredOrgId` signed up via `code`. Best-effort by design: a
 * referral problem must never block a registration that already succeeded.
 * Returns the row, or null when nothing was attributed.
 */
export const attachReferral = async (referredOrgId, code) => {
  try {
    if (!code || typeof code !== 'string') return null;
    const clean = code.trim().toUpperCase();
    if (!clean) return null;

    const referrer = await prisma.organization.findFirst({
      where: { referralCode: clean },
      select: { id: true, isActive: true },
    });
    if (!referrer || !referrer.isActive) return null;

    // Referring yourself is the most obvious abuse there is.
    if (referrer.id === referredOrgId) return null;

    // referredOrgId is unique — an org can only be referred once, so a retried
    // signup can't create a second creditable row.
    return await prisma.referral.create({
      data: { referrerOrgId: referrer.id, referredOrgId, code: clean, status: 'pending' },
    });
  } catch (err) {
    console.error('[attachReferral]', err?.message || err);
    return null;
  }
};

// ─── Reward ─────────────────────────────────────────────────────────────────

/**
 * Called ONLY after a verified payment activates `referredOrgId`.
 *
 * Grants the referrer bonus days and flips the row to 'rewarded'. Idempotent:
 * a row already rewarded/void is left alone, so a duplicate webhook or a retried
 * payment confirmation can't pay out twice.
 *
 * Best-effort: never throws into the payment flow. A referral bonus failing
 * must not fail a payment the customer already made.
 */
export const rewardReferralOnActivation = async (referredOrgId) => {
  try {
    const referral = await prisma.referral.findUnique({ where: { referredOrgId } });
    if (!referral || referral.status !== 'pending') return null;

    const cfg = await getConfig();
    if (!cfg.enabled) return null; // links still track; no bonus while disabled

    let award = cfg.bonusDays;
    if (award <= 0) return null;

    // Stacked cap — how much has this referrer already banked?
    if (cfg.maxStackedDays > 0) {
      const agg = await prisma.referral.aggregate({
        where: { referrerOrgId: referral.referrerOrgId, status: 'rewarded' },
        _sum: { bonusDaysGranted: true },
      });
      const already = agg._sum.bonusDaysGranted || 0;
      const remaining = Math.max(0, cfg.maxStackedDays - already);
      if (remaining <= 0) return null;
      if (award > remaining) award = remaining;
    }

    const referrer = await prisma.organization.findUnique({
      where: { id: referral.referrerOrgId },
      select: { id: true, subscriptionStatus: true, trialEndsAt: true, currentPeriodEnd: true },
    });
    if (!referrer) return null;

    // "Bonus days on their trial / next renewal": extend the trial while they're
    // still trialling, otherwise the paid period. Extend from the existing end
    // date when it's in the future so days ADD rather than reset; from now when
    // it's already lapsed.
    const now = new Date();
    const onTrial = referrer.subscriptionStatus === 'trial';
    const anchorRaw = onTrial ? referrer.trialEndsAt : referrer.currentPeriodEnd;
    const anchor = anchorRaw && new Date(anchorRaw) > now ? new Date(anchorRaw) : new Date(now);
    anchor.setDate(anchor.getDate() + award);

    await prisma.$transaction([
      prisma.referral.update({
        where: { id: referral.id },
        data: { status: 'rewarded', bonusDaysGranted: award, rewardedAt: now },
      }),
      prisma.organization.update({
        where: { id: referrer.id },
        data: onTrial ? { trialEndsAt: anchor } : { currentPeriodEnd: anchor },
      }),
    ]);

    return { award, referrerOrgId: referrer.id, extendedTo: anchor, field: onTrial ? 'trialEndsAt' : 'currentPeriodEnd' };
  } catch (err) {
    console.error('[rewardReferralOnActivation]', err?.message || err);
    return null;
  }
};

/**
 * Void a referral and claw back any days already granted — for refunds, fake
 * signups, or a deleted referred org. Without this, a refunded referral leaves
 * the referrer holding free time forever.
 */
export const voidReferral = async (referralId, reason = '') => {
  const referral = await prisma.referral.findUnique({ where: { id: referralId } });
  if (!referral) throw new ApiError(404, 'Referral not found.');
  if (referral.status === 'void') return referral;

  const clawback = referral.status === 'rewarded' ? referral.bonusDaysGranted : 0;
  const ops = [
    prisma.referral.update({
      where: { id: referral.id },
      data: { status: 'void', voidedAt: new Date(), voidReason: reason || '', bonusDaysGranted: 0 },
    }),
  ];

  if (clawback > 0) {
    const referrer = await prisma.organization.findUnique({
      where: { id: referral.referrerOrgId },
      select: { subscriptionStatus: true, trialEndsAt: true, currentPeriodEnd: true },
    });
    if (referrer) {
      const onTrial = referrer.subscriptionStatus === 'trial';
      const anchorRaw = onTrial ? referrer.trialEndsAt : referrer.currentPeriodEnd;
      if (anchorRaw) {
        const anchor = new Date(anchorRaw);
        anchor.setDate(anchor.getDate() - clawback);
        ops.push(
          prisma.organization.update({
            where: { id: referral.referrerOrgId },
            data: onTrial ? { trialEndsAt: anchor } : { currentPeriodEnd: anchor },
          }),
        );
      }
    }
  }

  const [updated] = await prisma.$transaction(ops);
  return updated;
};

// ─── Reads ──────────────────────────────────────────────────────────────────

/** Master Admin: stats + full referral list. */
export const getPlatformReferrals = async ({ status } = {}) => {
  const where = status && status !== 'all' ? { status } : {};
  const [rows, pending, rewarded, voided, agg, config] = await Promise.all([
    prisma.referral.findMany({
      where,
      orderBy: { signedUpAt: 'desc' },
      include: {
        referrer: { select: { id: true, name: true, slug: true } },
        referred: { select: { id: true, name: true, slug: true, subscriptionStatus: true } },
      },
    }),
    prisma.referral.count({ where: { status: 'pending' } }),
    prisma.referral.count({ where: { status: 'rewarded' } }),
    prisma.referral.count({ where: { status: 'void' } }),
    prisma.referral.aggregate({ where: { status: 'rewarded' }, _sum: { bonusDaysGranted: true } }),
    getConfig(),
  ]);

  return {
    config,
    stats: {
      pending,
      rewarded,
      void: voided,
      bonusDaysGranted: agg._sum.bonusDaysGranted || 0,
    },
    referrals: rows,
  };
};

/** Org Admin: this org's own link + history. */
export const getMyReferrals = async (orgId) => {
  const config = await getConfig();
  const code = await ensureReferralCode(orgId);
  const [rows, agg] = await Promise.all([
    prisma.referral.findMany({
      where: { referrerOrgId: orgId },
      orderBy: { signedUpAt: 'desc' },
      include: { referred: { select: { name: true, subscriptionStatus: true } } },
    }),
    prisma.referral.aggregate({
      where: { referrerOrgId: orgId, status: 'rewarded' },
      _sum: { bonusDaysGranted: true },
    }),
  ]);

  return {
    config,
    code,
    stats: {
      pending: rows.filter((r) => r.status === 'pending').length,
      rewarded: rows.filter((r) => r.status === 'rewarded').length,
      bonusDaysEarned: agg._sum.bonusDaysGranted || 0,
    },
    referrals: rows,
  };
};
