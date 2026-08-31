/**
 * SoftwareWatch — wired resource definitions (the real, backed resources).
 *
 * Each entry is data-driven: model, serializer, scope, params (which also drive
 * validation + the /schema field list), a server-pinned baseFilter a caller can
 * never widen, and an optional enrich() that runs ONE aggregate per page (no
 * N+1). The registry (registry.js) references these and marks every other domain
 * as gap/none with a reason.
 */
import prisma from '../config/database.js';
import * as S from './serializers.js';
import { isFreeEmailDomain } from './serializers.js';
import { money, toMonthly } from './contract.js';

// ---- enrich helpers (one query each, for the whole page) ---------------------

// Most-frequent CORPORATE (non-free) email domain per org → { orgId: domain|null }.
async function emailDomainByOrg(orgIds) {
  if (!orgIds.length) return {};
  const users = await prisma.user.findMany({
    where: { orgId: { in: orgIds } },
    select: { orgId: true, email: true },
  });
  const tally = {}; // orgId → { domain: count }
  for (const u of users) {
    const domain = (u.email || '').split('@')[1]?.toLowerCase();
    if (!domain || isFreeEmailDomain(domain)) continue;
    (tally[u.orgId] ||= {})[domain] = ((tally[u.orgId] || {})[domain] || 0) + 1;
  }
  const out = {};
  for (const id of orgIds) {
    const counts = tally[id];
    out[id] = counts ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : null;
  }
  return out;
}

async function plansByKey() {
  const plans = await prisma.plan.findMany();
  return Object.fromEntries(plans.map((p) => [p.key, p]));
}

async function seatsByOrg(orgIds) {
  if (!orgIds.length) return {};
  const grouped = await prisma.user.groupBy({
    by: ['orgId'],
    where: { orgId: { in: orgIds }, status: 'active' },
    _count: { _all: true },
  });
  return Object.fromEntries(grouped.map((g) => [g.orgId, g._count._all]));
}

// enrich for org-backed resources that need identity + subscription metrics.
const orgMetricsEnrich = async (docs) => {
  const ids = docs.map((d) => d.id);
  const [emailDomainByOrgMap, plansByKeyMap, seatsByOrgMap] = await Promise.all([
    emailDomainByOrg(ids), plansByKey(), seatsByOrg(ids),
  ]);
  return { emailDomainByOrg: emailDomainByOrgMap, plansByKey: plansByKeyMap, seatsByOrg: seatsByOrgMap };
};

// ---- resource definitions ----------------------------------------------------
// param: { name, field, enum?, map? } — drives BOTH validation and filtering.
//   field   = the DB column the filter applies to
//   enum    = allowed contract values (reject others → invalid_param)
//   map     = contract→DB value translation (e.g. churned→cancelled)
// tenantIdField = column that ?tenant_id= filters on (id for org-backed rows).

export const RESOURCES = {
  'identity-directory/tenants': {
    domain: 'identity-directory', resource: 'tenants', scope: 'platform', pii: false,
    model: () => prisma.organization, serialize: S.tenant, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'id',
    params: [{ name: 'tenant_id', field: 'id' }, { name: 'status', field: 'subscriptionStatus' }],
    enrich: async (docs) => ({ emailDomainByOrg: await emailDomainByOrg(docs.map((d) => d.id)) }),
  },
  'user-accounts/users': {
    domain: 'user-accounts', resource: 'users', scope: 'tenant', pii: true,
    model: () => prisma.user, serialize: S.user, updatedSinceField: 'updatedAt',
    include: { role: { select: { name: true } } }, baseFilter: {}, tenantIdField: 'orgId',
    params: [{ name: 'tenant_id', field: 'orgId' }, { name: 'status', field: 'status' }],
  },
  'plans-catalog/plans': {
    domain: 'plans-catalog', resource: 'plans', scope: 'platform', pii: false,
    model: () => prisma.plan, serialize: S.plan, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: null, params: [],
  },
  'subscription-lifecycle/subscriptions': {
    domain: 'subscription-lifecycle', resource: 'subscriptions', scope: 'tenant', pii: false,
    model: () => prisma.organization, serialize: S.subscription, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'id',
    params: [
      { name: 'tenant_id', field: 'id' },
      { name: 'status', field: 'subscriptionStatus', map: { churned: 'cancelled' } },
    ],
    enrich: orgMetricsEnrich,
  },
  'subscription-lifecycle/churn-events': {
    domain: 'subscription-lifecycle', resource: 'churn-events', scope: 'tenant', pii: false,
    model: () => prisma.organization, serialize: S.subscription, updatedSinceField: 'updatedAt',
    baseFilter: { subscriptionStatus: 'cancelled' }, tenantIdField: 'id',
    params: [{ name: 'tenant_id', field: 'id' }],
    enrich: orgMetricsEnrich,
  },
  'billing-revenue/payments': {
    domain: 'billing-revenue', resource: 'payments', scope: 'tenant', pii: false,
    model: () => prisma.invoice, serialize: S.payment, updatedSinceField: 'createdAt',
    baseFilter: {}, tenantIdField: 'orgId',
    params: [
      { name: 'tenant_id', field: 'orgId' },
      { name: 'status', field: 'status', enum: ['paid', 'refunded', 'failed'] },
      { name: 'provider', field: 'provider', enum: ['razorpay', 'stripe', 'manual', 'demo'] },
    ],
  },
  'customer-org-master/customers': {
    domain: 'customer-org-master', resource: 'customers', scope: 'tenant', pii: false,
    model: () => prisma.organization, serialize: S.customer, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'id',
    params: [{ name: 'tenant_id', field: 'id' }, { name: 'status', field: 'subscriptionStatus', map: { churned: 'cancelled' } }],
    enrich: orgMetricsEnrich,
  },
  'acquisition-funnel/trials': {
    domain: 'acquisition-funnel', resource: 'trials', scope: 'tenant', pii: false,
    model: () => prisma.organization, serialize: S.trial, updatedSinceField: 'updatedAt',
    baseFilter: { trialEndsAt: { not: null } }, tenantIdField: 'id',
    params: [{ name: 'tenant_id', field: 'id' }],
  },
  'content-documents/documents': {
    domain: 'content-documents', resource: 'documents', scope: 'tenant', pii: false,
    model: () => prisma.document, serialize: S.document, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'orgId',
    params: [
      { name: 'tenant_id', field: 'orgId' },
      { name: 'status', field: 'status', enum: ['active', 'expired', 'archived'] },
    ],
  },
  'esignature/signature-requests': {
    domain: 'esignature', resource: 'signature-requests', scope: 'tenant', pii: false,
    model: () => prisma.signatureRequest, serialize: S.signatureRequest, updatedSinceField: 'createdAt',
    baseFilter: {}, tenantIdField: 'orgId',
    params: [{ name: 'tenant_id', field: 'orgId' }, { name: 'status', field: 'status' }],
  },
  'issues-incidents/incidents': {
    domain: 'issues-incidents', resource: 'incidents', scope: 'tenant', pii: false,
    model: () => prisma.supportTicket, serialize: S.incident, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'orgId',
    params: [
      { name: 'tenant_id', field: 'orgId' },
      { name: 'status', field: 'status', enum: ['open', 'in_progress', 'resolved', 'closed'] },
      { name: 'priority', field: 'priority', enum: ['low', 'medium', 'high', 'urgent'] },
    ],
  },
  'growth-referrals/referrals': {
    domain: 'growth-referrals', resource: 'referrals', scope: 'tenant', pii: false,
    model: () => prisma.referral, serialize: S.referral, updatedSinceField: 'updatedAt',
    baseFilter: {}, tenantIdField: 'referrerOrgId',
    params: [
      { name: 'tenant_id', field: 'referrerOrgId' },
      { name: 'status', field: 'status', enum: ['pending', 'rewarded', 'void'] },
    ],
  },
  'activity-audit/audit-events': {
    domain: 'activity-audit', resource: 'audit-events', scope: 'tenant', pii: false,
    model: () => prisma.auditLog, serialize: S.auditEvent, updatedSinceField: 'createdAt',
    baseFilter: {}, tenantIdField: 'orgId',
    params: [{ name: 'tenant_id', field: 'orgId' }, { name: 'entity_type', field: 'entityType' }],
  },
  'watcher-meta/rollups': {
    domain: 'watcher-meta', resource: 'rollups', scope: 'platform', pii: false,
    model: () => prisma.swRollup, serialize: S.rollup, updatedSinceField: 'computedAt',
    baseFilter: {}, tenantIdField: 'dimension',
    params: [{ name: 'tenant_id', field: 'dimension' }, { name: 'metric', field: 'metric' }],
  },
};

// ---- aggregate resources (return exactly one summary row, still an array) -----
// Per-tenant variant via ?tenant_id=; platform-wide = sum of per-tenant parts.
export const AGGREGATES = {
  'billing-revenue/revenue-metrics': {
    domain: 'billing-revenue', resource: 'revenue-metrics', scope: 'tenant', pii: false,
    params: [{ name: 'tenant_id', field: 'id' }],
    fields: () => ['tenant_id', 'mrr', 'arr', 'active_paying_tenants', 'revenue_waterfall', 'computed_at'],
    aggregate: async ({ tenantId }) => {
      const where = { subscriptionStatus: 'active', subscriptionPlan: { notIn: ['free', null] } };
      if (tenantId) where.id = tenantId;
      const [orgs, plansMap] = await Promise.all([
        prisma.organization.findMany({ where, select: { id: true, subscriptionPlan: true, billingCycle: true } }),
        plansByKey(),
      ]);
      let mrrTotal = 0;
      let paying = 0;
      for (const o of orgs) {
        const p = plansMap[o.subscriptionPlan];
        if (!p) continue;
        const m = o.billingCycle === 'yearly' ? toMonthly(p.yearlyPriceUSD || 0, 'yearly') : (p.monthlyPriceUSD || 0);
        if (m > 0) { mrrTotal += m; paying += 1; }
      }
      const computedAt = new Date().toISOString();
      return [{
        tenant_id: tenantId || null,
        mrr: money(mrrTotal, 'USD'),
        arr: money(mrrTotal * 12, 'USD'),
        active_paying_tenants: paying,
        revenue_waterfall: null, // not tracked on-platform (declared gap)
        computed_at: computedAt,
      }];
    },
  },

  // Tier-1 engagement aggregate (contract §4.5). One summary row computed from
  // the user table — cheaper and more accurate than the watcher counting users.
  // Platform-wide by default; per-tenant via ?tenant_id= (filters on orgId).
  // "active" = logged in within 30 days; dormant = logged in once but not in 30
  // days; churned = deactivated (status) in the last 30 days — deletions are not
  // captured (users hard-delete) so they are honestly out of this count.
  'usage-activity/active-users': {
    domain: 'usage-activity', resource: 'active-users', scope: 'tenant', pii: false,
    params: [{ name: 'tenant_id', field: 'orgId' }],
    fields: () => ['tenant_id', 'total', 'active', 'inactive', 'new_30d', 'dormant_30d', 'churned_30d', 'dau', 'wau', 'mau', 'as_of'],
    aggregate: async ({ tenantId }) => {
      const now = new Date();
      const since = (days) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      const d1 = since(1), d7 = since(7), d30 = since(30);
      const base = tenantId ? { orgId: tenantId } : {};
      const [total, active, new30, dormant30, churned30, dau, wau] = await Promise.all([
        prisma.user.count({ where: base }),
        prisma.user.count({ where: { ...base, lastLogin: { gte: d30 } } }),
        prisma.user.count({ where: { ...base, createdAt: { gte: d30 } } }),
        // lastLogin < 30d ago excludes never-logged-in (null) automatically.
        prisma.user.count({ where: { ...base, lastLogin: { lt: d30 } } }),
        prisma.user.count({ where: { ...base, status: { in: ['inactive', 'suspended'] }, updatedAt: { gte: d30 } } }),
        prisma.user.count({ where: { ...base, lastLogin: { gte: d1 } } }),
        prisma.user.count({ where: { ...base, lastLogin: { gte: d7 } } }),
      ]);
      return [{
        tenant_id: tenantId || null,
        total,
        active,
        inactive: total - active,
        new_30d: new30,
        dormant_30d: dormant30,
        churned_30d: churned30,
        dau,
        wau,
        mau: active, // monthly-active == active-in-30d
        as_of: now.toISOString(),
      }];
    },
  },
};

export const findResource = (domain, resource) => {
  const key = `${domain}/${resource}`;
  return RESOURCES[key] || AGGREGATES[key] || null;
};
