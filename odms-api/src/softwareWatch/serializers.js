/**
 * SoftwareWatch — Phase 2: whitelist serializers (the core secret defense).
 *
 * Each serialize(doc, ctx) returns ONLY the named fields it intends to ship. A
 * field ships ONLY if named here, so a secret column added to a model later can
 * never leak through the gateway. Every per-record row carries `tenant_id`
 * (owning org, or explicit null for genuinely platform-global rows).
 *
 * Conventions: dates→ISO strings, ids→strings, money→{amount,currency},
 * enums translated to contract names, `deleted_at` always present (null when the
 * product hard-deletes). ctx (from the list runner's enrich hook) supplies
 * batched lookups so there is no N+1.
 *
 * Calling serialize({}) must not throw — the schema endpoint derives the field
 * list from Object.keys(serialize({})), so every serializer is null-safe.
 */
import { iso, idStr, money, toMonthly } from './contract.js';

const FREE_EMAIL = new Set([
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com',
  'proton.me', 'protonmail.com', 'live.com', 'msn.com', 'yandex.com', 'gmx.com',
]);
export const isFreeEmailDomain = (d) => !d || FREE_EMAIL.has(String(d).toLowerCase());

// Subscription status enum → contract enum.
const SUB_STATUS = { cancelled: 'churned', suspended: 'suspended', past_due: 'past_due', active: 'active', trial: 'trial' };

// ---- tenants (Organization) — the company directory --------------------------
// Strong identity keys that DON'T exist in the schema ship as explicit null
// (declared gap in /capabilities) — never fabricated. primary_email_domain is
// derived via the enrich hook (ctx.emailDomainByOrg), null if only free providers.
export const tenant = (o = {}, ctx = {}) => ({
  tenant_id: idStr(o.id),
  name: o.name ?? null,
  slug: o.slug ?? null,
  website: null,                 // not captured
  legal_name: null,              // not captured
  registration_no: null,         // not captured
  tax_id: null,                  // not captured
  primary_email_domain: (ctx.emailDomainByOrg && ctx.emailDomainByOrg[o.id]) || null,
  email: o.email ?? null,
  country: o.country ?? null,
  currency: o.currency ?? null,
  phone: o.phone ?? null,
  company_ref: null,             // reserved, read-only, never written through the gateway
  status: SUB_STATUS[o.subscriptionStatus] || o.subscriptionStatus || null,
  is_active: o.isActive ?? null,
  source: o.source ?? null,      // admin | self_registered
  plan_id: o.subscriptionPlan ?? null,
  created_at: iso(o.createdAt),
  updated_at: iso(o.updatedAt),
  deleted_at: null,              // orgs hard-delete
});

// ---- users -------------------------------------------------------------------
export const user = (u = {}, _ctx) => ({
  id: idStr(u.id),
  tenant_id: idStr(u.orgId),
  email: u.email ?? null,        // pii
  first_name: u.firstName ?? null, // pii
  last_name: u.lastName ?? null,   // pii
  role: u.role?.name ?? null,
  department_id: idStr(u.departmentId),
  status: u.status ?? null,
  is_2fa_enabled: u.is2faEnabled ?? null,
  last_login_at: iso(u.lastLogin),
  created_at: iso(u.createdAt),
  updated_at: iso(u.updatedAt),
  deleted_at: null,              // users hard-delete
});

// ---- plans (platform catalog) — id is the SLUG, byte-identical to subscriptions[].plan_id
export const plan = (p = {}, _ctx) => ({
  id: p.key ?? null,             // slug — join key
  tenant_id: null,               // platform-global row
  name: p.name ?? null,
  description: p.description ?? null,
  price_monthly: money(p.monthlyPriceUSD || 0, 'USD'),
  price_yearly: money(p.yearlyPriceUSD || 0, 'USD'),
  price_monthly_normalized: money(toMonthly(p.monthlyPriceUSD || 0, 'monthly'), 'USD'),
  max_users: p.maxUsers ?? null,       // null = unlimited (honest)
  max_storage_gb: p.maxStorageGB ?? null,
  is_active: p.isActive ?? null,
  created_at: iso(p.createdAt),
  updated_at: iso(p.updatedAt),
  deleted_at: null,
});

// ---- subscriptions (derived from Organization columns) -----------------------
// One row per org. plan_id = plan slug (byte-identical to plans[].id). MRR is
// normalised to USD from the plan's USD price; 0 unless actively paying.
export const subscription = (o = {}, ctx = {}) => {
  const planRow = (ctx.plansByKey && ctx.plansByKey[o.subscriptionPlan]) || null;
  const paying = o.subscriptionStatus === 'active' && o.subscriptionPlan && o.subscriptionPlan !== 'free';
  let mrr = 0;
  if (paying && planRow) {
    mrr = (o.billingCycle === 'yearly')
      ? toMonthly(planRow.yearlyPriceUSD || 0, 'yearly')
      : (planRow.monthlyPriceUSD || 0);
  }
  return {
    id: idStr(o.id),               // one subscription per org → org id
    tenant_id: idStr(o.id),
    plan_id: o.subscriptionPlan ?? null,   // slug — joins to plans[].id
    status: SUB_STATUS[o.subscriptionStatus] || o.subscriptionStatus || null,
    billing_cycle: o.billingCycle ?? null,
    seats: (ctx.seatsByOrg && ctx.seatsByOrg[o.id]) ?? null,
    mrr: money(mrr, 'USD'),
    is_active: o.subscriptionStatus === 'active',
    trial_ends_at: iso(o.trialEndsAt),
    current_period_start: iso(o.currentPeriodStart),
    current_period_end: iso(o.currentPeriodEnd),
    started_at: iso(o.createdAt),
    churned_at: o.subscriptionStatus === 'cancelled' ? iso(o.updatedAt) : null,
    deleted_at: null,
  };
};

// ---- payments (Invoice) ------------------------------------------------------
export const payment = (i = {}, _ctx) => ({
  id: idStr(i.id),
  tenant_id: idStr(i.orgId),
  invoice_number: i.invoiceNumber ?? null,
  plan_id: i.plan ?? null,               // plan slug
  amount: money(i.amount || 0, i.currency || 'USD'),
  original_amount: i.originalAmount != null ? money(i.originalAmount, i.currency || 'USD') : null,
  discount: money(i.discount || 0, i.currency || 'USD'),
  coupon_code: i.couponCode ?? null,
  status: i.status ?? null,              // paid | refunded | failed
  provider: i.provider ?? null,          // razorpay | stripe | manual | demo
  billing_cycle: i.billingCycle ?? null,
  period_start: iso(i.periodStart),
  period_end: iso(i.periodEnd),
  occurred_at: iso(i.createdAt),
  deleted_at: null,
});

// ---- documents (core business object) ----------------------------------------
export const document = (d = {}, _ctx) => ({
  id: idStr(d.id),
  tenant_id: idStr(d.orgId),
  title: d.title ?? null,
  file_type: d.fileType ?? null,
  file_size_bytes: d.fileSize ?? null,
  status: d.status ?? null,
  visibility: d.visibility ?? null,
  uploaded_by: idStr(d.uploadedBy),
  department_id: idStr(d.departmentId),
  is_renewable: d.isRenewable ?? null,
  expiry_date: iso(d.expiryDate),
  is_archived: d.status === 'archived',
  created_at: iso(d.createdAt),
  updated_at: iso(d.updatedAt),
  deleted_at: null,
});

// ---- signature-requests ------------------------------------------------------
export const signatureRequest = (s = {}, _ctx) => ({
  id: idStr(s.id),
  tenant_id: idStr(s.orgId),
  document_id: idStr(s.documentId),
  requested_by: idStr(s.requestedBy),
  signer_user_id: idStr(s.signerUserId),
  status: s.status ?? null,              // pending | signed | declined | ...
  signed_at: iso(s.signedAt),
  created_at: iso(s.createdAt),
  deleted_at: null,
});

// ---- incidents (SupportTicket) ----------------------------------------------
export const incident = (tk = {}, _ctx) => ({
  id: idStr(tk.id),
  tenant_id: idStr(tk.orgId),
  subject: tk.subject ?? null,
  category: tk.category ?? null,
  priority: tk.priority ?? null,
  status: tk.status ?? null,             // open | in_progress | resolved | closed
  opened_by: idStr(tk.userId),
  occurred_at: iso(tk.createdAt),
  resolved_at: iso(tk.resolvedAt),
  updated_at: iso(tk.updatedAt),
  deleted_at: null,
});

// ---- referrals ---------------------------------------------------------------
export const referral = (r = {}, _ctx) => ({
  id: idStr(r.id),
  tenant_id: idStr(r.referrerOrgId),     // the referrer earns the reward
  referred_tenant_id: idStr(r.referredOrgId),
  code: r.code ?? null,
  status: r.status ?? null,              // pending | rewarded | void
  bonus_days_granted: r.bonusDaysGranted ?? null,
  signed_up_at: iso(r.signedUpAt),
  rewarded_at: iso(r.rewardedAt),
  created_at: iso(r.createdAt),
  deleted_at: null,
});

// ---- audit-events (AuditLog) — no IP/userAgent (privacy) ---------------------
export const auditEvent = (a = {}, _ctx) => ({
  id: idStr(a.id),
  tenant_id: idStr(a.orgId),             // nullable — platform-level events have none
  actor_user_id: idStr(a.userId),
  action: a.action ?? null,
  entity_type: a.entityType ?? null,
  entity_id: idStr(a.entityId),
  occurred_at: iso(a.createdAt),
  deleted_at: null,
});

// ---- customers (customer-org-master) — tenants + per-tenant MRR + seats -------
export const customer = (o = {}, ctx = {}) => {
  const sub = subscription(o, ctx);
  return {
    id: idStr(o.id),
    tenant_id: idStr(o.id),
    name: o.name ?? null,
    slug: o.slug ?? null,
    country: o.country ?? null,
    primary_email_domain: (ctx.emailDomainByOrg && ctx.emailDomainByOrg[o.id]) || null,
    status: sub.status,
    plan_id: sub.plan_id,
    mrr: sub.mrr,
    seats: sub.seats,
    is_active: sub.is_active,
    signed_up_at: iso(o.createdAt),
    trial_ends_at: iso(o.trialEndsAt),
    company_ref: null,
    created_at: iso(o.createdAt),
    updated_at: iso(o.updatedAt),
    deleted_at: null,
  };
};

// ---- trials (acquisition-funnel) — orgs that have/had a trial ----------------
export const trial = (o = {}, _ctx) => ({
  id: idStr(o.id),
  tenant_id: idStr(o.id),
  plan_id: o.subscriptionPlan ?? null,
  trial_started_at: iso(o.createdAt),
  trial_ends_at: iso(o.trialEndsAt),
  status: SUB_STATUS[o.subscriptionStatus] || o.subscriptionStatus || null,
  converted: o.subscriptionStatus === 'active',
  is_active_trial: o.subscriptionStatus === 'trial',
  source: o.source ?? null,
  deleted_at: null,
});

// ---- rollups (durable history) ----------------------------------------------
export const rollup = (r = {}, _ctx) => ({
  id: idStr(r.id),
  metric: r.metric ?? null,
  tenant_id: r.dimension && r.dimension !== 'platform' ? idStr(r.dimension) : null,
  dimension: r.dimension ?? null,        // tenant id or 'platform'
  period: r.period ?? null,
  granularity: r.granularity ?? null,
  value: r.value ?? null,
  computed_at: iso(r.computedAt),
  deleted_at: null,
});
