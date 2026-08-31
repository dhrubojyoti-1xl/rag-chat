import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { PLAN_LIMITS } from '../utils/constants.js';

/**
 * PlanService — uses MongoDB native commands via prisma.$runCommandRaw
 * to avoid Prisma client caching issues with the Plan model.
 */

// Reject negative or non-numeric plan prices (defense-in-depth — the Plan
// Management UI validates too). Only checks price fields actually present in
// the payload, so partial updates that omit a price are left untouched.
function validatePlanPrices(data) {
  const priceFields = ['monthlyPriceINR', 'yearlyPriceINR', 'monthlyPriceUSD', 'yearlyPriceUSD'];
  for (const f of priceFields) {
    const v = data?.[f];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'number' || Number.isNaN(v) || v < 0) {
      throw new ApiError(400, 'Plan prices must be valid, non-negative numbers.');
    }
  }
}

function normalizePlan(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return {
    id: _id?.$oid || _id,
    ...rest,
  };
}

// Maps the human-readable feature labels (ticked in Plan Management) to the
// canonical capability keys the app gates access on. Labels not listed here are
// plain marketing bullets with no gating effect (e.g. "Up to 25 Users").
export const FEATURE_LABEL_TO_CAPABILITY = {
  'E-Signatures': 'esignatures',
  'Expiry & Renewal Tracking': 'expiry_tracking',
  'Audit Logs': 'audit_logs',
  'Advanced Roles & Permissions': 'advanced_roles',
  'Document Watermarking': 'watermarking',
  'Reports & Analytics': 'reports',
  'Approval Workflows': 'workflows',
};

// Every capability the app knows about — used to grant "all" to enterprise/super.
export const ALL_CAPABILITIES = [
  ...new Set(Object.values(FEATURE_LABEL_TO_CAPABILITY)),
];

class PlanService {
  async getAllPlans() {
    const result = await prisma.$runCommandRaw({
      find: 'plans',
      filter: { isActive: true },
      sort: { sortOrder: 1 },
    });
    return (result.cursor?.firstBatch || []).map(normalizePlan);
  }

  async getAllPlansAdmin() {
    const result = await prisma.$runCommandRaw({
      find: 'plans',
      filter: {},
      sort: { sortOrder: 1 },
    });
    return (result.cursor?.firstBatch || []).map(normalizePlan);
  }

  // Resolve the gated capabilities a plan grants, derived from the feature
  // labels the super admin ticked on that plan. Also honours "Everything in
  // <PlanName>" bullets by inheriting that plan's capabilities (recursively).
  // Returns [] for unknown plans.
  async getCapabilities(planKey, _seen = new Set()) {
    if (!planKey || _seen.has(planKey)) return [];
    _seen.add(planKey);

    const result = await prisma.$runCommandRaw({
      find: 'plans', filter: { key: planKey }, limit: 1,
    });
    const doc = result.cursor?.firstBatch?.[0];
    if (!doc) return [];

    const features = Array.isArray(doc.features) ? doc.features : [];
    const caps = new Set(features.map((f) => FEATURE_LABEL_TO_CAPABILITY[f]).filter(Boolean));

    // "Everything in <PlanName>" → inherit that plan's capabilities.
    const inheritBullets = features.filter((f) => /^everything in /i.test(f));
    if (inheritBullets.length) {
      const all = await this.getAllPlansAdmin();
      for (const bullet of inheritBullets) {
        const targetName = bullet.replace(/^everything in /i, '').trim().toLowerCase();
        const target = all.find(
          (p) => (p.name || '').toLowerCase() === targetName || p.key === targetName,
        );
        if (target) {
          const inherited = await this.getCapabilities(target.key, _seen);
          inherited.forEach((c) => caps.add(c));
        }
      }
    }

    return [...caps];
  }

  async getPlanByKey(key) {
    const result = await prisma.$runCommandRaw({
      find: 'plans',
      filter: { key },
      limit: 1,
    });
    const doc = result.cursor?.firstBatch?.[0];
    if (!doc) throw new ApiError(404, `Plan "${key}" not found`);
    return normalizePlan(doc);
  }

  /**
   * Resolve the effective storage limit in BYTES for a plan key.
   * Returns null when storage is UNLIMITED — for the built-in enterprise plan
   * (maxStorageBytes: null in PLAN_LIMITS) AND for any custom plan from Plan
   * Management whose maxStorageGB is null/0. Otherwise returns the org's stored
   * limit, falling back to the plan's own maxStorageGB, then a 10 GB default.
   *
   * Single source of truth so the Dashboard, Billing and Storage Usage report
   * all agree on what "Unlimited" means. (The old code only checked the
   * hardcoded built-in PLAN_LIMITS, so custom unlimited plans like "sliver"
   * showed a huge sentinel — e.g. "1048576 GB" / "1 undefined" — not "Unlimited".)
   */
  async resolveStorageLimitBytes(planKey, orgStorageLimit) {
    const GB = 1024 * 1024 * 1024;
    const DEFAULT_LIMIT = 10 * GB;

    // Built-in plans: trust the hardcoded table (enterprise → null = unlimited).
    if (planKey && Object.prototype.hasOwnProperty.call(PLAN_LIMITS, planKey)) {
      return PLAN_LIMITS[planKey].maxStorageBytes; // null = unlimited
    }

    // Custom plans (from Plan Management): look up the actual stored storage.
    let plan = null;
    try {
      plan = await this.getPlanByKey(planKey);
    } catch {
      plan = null;
    }
    if (plan) {
      const gb = plan.maxStorageGB;
      // null / undefined / 0 means unlimited (createPlan stores blank as null).
      if (gb === null || gb === undefined || Number(gb) === 0) return null;
      if (Number(gb) > 0) return Number(gb) * GB;
    }

    return orgStorageLimit || DEFAULT_LIMIT;
  }

  async updatePlan(key, data) {
    validatePlanPrices(data);
    await this.getPlanByKey(key);
    const { id: _ignore, key: _ignoreKey, ...updateFields } = data;
    updateFields.updatedAt = new Date().toISOString();
    await prisma.$runCommandRaw({
      update: 'plans',
      updates: [{ q: { key }, u: { $set: updateFields } }],
    });
    return this.getPlanByKey(key);
  }

  async createPlan(data) {
    validatePlanPrices(data);
    const existing = await prisma.$runCommandRaw({
      find: 'plans',
      filter: { key: data.key },
      limit: 1,
    });
    if (existing.cursor?.firstBatch?.length > 0) {
      throw new ApiError(400, `A plan with key "${data.key}" already exists.`);
    }
    const maxOrder = await prisma.$runCommandRaw({
      find: 'plans',
      sort: { sortOrder: -1 },
      limit: 1,
    });
    const lastOrder = maxOrder.cursor?.firstBatch?.[0]?.sortOrder || 0;
    const now = new Date().toISOString();
    const doc = {
      key: data.key,
      name: data.name,
      description: data.description || '',
      monthlyPriceINR: data.monthlyPriceINR || 0,
      yearlyPriceINR: data.yearlyPriceINR || 0,
      monthlyPriceUSD: data.monthlyPriceUSD || 0,
      yearlyPriceUSD: data.yearlyPriceUSD || 0,
      features: data.features || [],
      maxUsers: data.maxUsers || null,
      maxStorageGB: data.maxStorageGB || null,
      isActive: data.isActive ?? true,
      isPopular: data.isPopular ?? false,
      ctaLabel: data.ctaLabel || 'Get Started',
      sortOrder: lastOrder + 1,
      createdAt: now,
      updatedAt: now,
    };
    await prisma.$runCommandRaw({ insert: 'plans', documents: [doc] });
    return this.getPlanByKey(data.key);
  }

  async deletePlan(key) {
    await this.getPlanByKey(key);
    await prisma.$runCommandRaw({
      delete: 'plans',
      deletes: [{ q: { key }, limit: 1 }],
    });
    return { key };
  }
}

export default new PlanService();
