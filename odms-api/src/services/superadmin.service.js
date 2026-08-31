import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { paginate, formatPaginationResponse } from '../utils/helpers.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import { PLAN_LIMITS, PLAN_PRICES, ROLES } from '../utils/constants.js';
import { invalidateSettingsCache, autoExpireIfWindowEnded } from '../utils/systemSettings.js';
import { getIO } from '../config/socket.js';
import notificationService from './notification.service.js';
import emailService from './email.service.js';
import planService from './plan.service.js';
import countryPackageService from './countryPackage.service.js';
import invoiceService from './invoice.service.js';

const GB_IN_BYTES = 1024 * 1024 * 1024;
// org.storageLimit is a NON-nullable Float in the schema. "Unlimited" plans
// can't be stored as null, so use a very large sentinel (1 PB) — effectively
// unlimited for a document app while satisfying the DB constraint. (Display
// of "Unlimited" is handled separately via PLAN_LIMITS in billing/dashboard.)
const UNLIMITED_STORAGE_BYTES = 1024 ** 5;

// Pretty-print a plan key for user-facing messages: 'starter' → 'Starter'.
const planLabel = (p) => (p ? p.charAt(0).toUpperCase() + p.slice(1) : p);

/**
 * Broadcast to every connected client (logged-in or not) that the maintenance
 * state may have changed, so MaintenanceGate re-checks immediately instead of
 * waiting for its next poll. Best-effort: never let a socket hiccup break the
 * save itself.
 */
const broadcastMaintenanceChanged = () => {
  try {
    getIO().emit("maintenance:changed");
  } catch {
    // Socket not initialised (e.g. running a script) — polling will catch up.
  }
};

class SuperAdminService {
  /**
   * Get all users across all organizations (paginated)
   */
  async getAllUsers({
    page = 1,
    limit = 20,
    search,
    name,
    email,
    orgId,
    status,
    role,
  }) {
    const { skip, take } = paginate(page, limit);

    const where = {};
    const andConditions = [];

    // Trim all text filters (consistent with Organisations/Subscriptions) so
    // a pasted value with stray whitespace still matches.
    // Escape regex metacharacters — Prisma MongoDB `contains` is regex-based,
    // so `+` in an email would otherwise act as a quantifier and never match.
    const rawSearch = typeof search === "string" ? search.trim() : "";
    const rawName = typeof name === "string" ? name.trim() : "";
    const qEmail = escapeRegex(typeof email === "string" ? email.trim() : "");

    // Tokenise multi-word queries: each whitespace-separated token must appear
    // in one of the searched fields. Names are stored split across firstName /
    // lastName, so a full-name query like "First Second" never matches a single
    // field — matching each token independently makes it work (bug 0008184).
    if (rawSearch) {
      rawSearch.split(/\s+/).filter(Boolean).forEach((tok) => {
        const t = escapeRegex(tok);
        andConditions.push({
          OR: [
            { firstName: { contains: t, mode: "insensitive" } },
            { lastName: { contains: t, mode: "insensitive" } },
            { email: { contains: t, mode: "insensitive" } },
          ],
        });
      });
    }

    if (rawName) {
      rawName.split(/\s+/).filter(Boolean).forEach((tok) => {
        const t = escapeRegex(tok);
        andConditions.push({
          OR: [
            { firstName: { contains: t, mode: "insensitive" } },
            { lastName: { contains: t, mode: "insensitive" } },
          ],
        });
      });
    }

    if (qEmail) {
      andConditions.push({ email: { contains: qEmail, mode: "insensitive" } });
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    if (orgId) {
      where.orgId = orgId;
    }

    if (status) {
      if (status === "suspended") {
        // "Suspended" is synthetic: it means the user's ORGANISATION is
        // suspended (organization.isActive === false), not a user.status
        // value. Matches how the table renders/filters this status.
        where.organization = { isActive: false };
      } else {
        where.status = status;
        // Users in a suspended org are shown as "Suspended" regardless of
        // their stored status, so keep them out of the other buckets.
        where.organization = { isActive: true };
      }
    }

    if (role) {
      // Case-insensitive so a single "Manager" dropdown entry matches users
      // whose role is stored as "manager" (built-in) or "Manager" (custom)
      // across different orgs (bug 0013660).
      where.role = { is: { name: { equals: role, mode: "insensitive" } } };
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          status: true,
          lastLogin: true,
          createdAt: true,
          organization: {
            select: { id: true, name: true, slug: true, isActive: true },
          },
          role: {
            select: { id: true, name: true },
          },
          department: {
            select: { id: true, name: true },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return formatPaginationResponse(users, total, page, limit);
  }

  /**
   * Get all documents across all organizations (paginated)
   */
  async getAllDocuments({ page = 1, limit = 20, search, orgId, status }) {
    const { skip, take } = paginate(page, limit);

    const where = {};

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ];
    }

    if (orgId) {
      where.orgId = orgId;
    }

    if (status) {
      where.status = status;
    }

    const [documents, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          description: true,
          fileType: true,
          fileSize: true,
          status: true,
          expiryDate: true,
          createdAt: true,
          organization: {
            select: { id: true, name: true, slug: true },
          },
          uploader: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          category: {
            select: { id: true, name: true },
          },
          folder: {
            select: { id: true, name: true },
          },
        },
      }),
      prisma.document.count({ where }),
    ]);

    return formatPaginationResponse(documents, total, page, limit);
  }

  /**
   * Get audit logs across all organizations (paginated)
   */
  async getAllAuditLogs({ page = 1, limit = 30, search, orgId, action }) {
    const { skip, take } = paginate(page, limit);

    const where = {};

    if (search) {
      // Match action, entityType, OR entityId.
      // For entityId, use EXACT match when the input looks like a full
      // MongoDB ObjectId (24 hex chars) — pasting an ID from the details
      // popup should find only that specific entity's events, not any other
      // entity whose ID happens to contain that substring. For shorter
      // fragments, fall back to a `contains` match.
      const looksLikeObjectId = /^[a-f0-9]{24}$/i.test(search.trim());
      where.OR = [
        { action: { contains: search, mode: "insensitive" } },
        { entityType: { contains: search, mode: "insensitive" } },
        looksLikeObjectId
          ? { entityId: search.trim() }
          : { entityId: { contains: search, mode: "insensitive" } },
      ];
    }

    if (orgId) {
      where.orgId = orgId;
    }

    if (action) {
      where.action = action;
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          ipAddress: true,
          details: true,
          createdAt: true,
          organization: {
            select: { id: true, name: true, slug: true },
          },
          user: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return formatPaginationResponse(logs, total, page, limit);
  }

  /**
   * Get list of all organizations for filter dropdowns
   */
  async getOrgList() {
    // Return ALL organisations (admin-created AND self-registered). This list
    // feeds the Super Admin org filters (All Users, Audit Logs) and the org
    // switcher — those views show data for every org, so the filter dropdowns
    // must list every org too. Previously self-registered orgs were excluded,
    // which made it impossible to filter by them even though their users
    // appeared in the tables.
    return prisma.organization.findMany({
      select: { id: true, name: true, slug: true, source: true },
      orderBy: { name: "asc" },
    });
  }

  async getRolesList() {
    // Distinct role names across ALL organisations (roles are per-org, so the
    // same name can exist in many orgs — e.g. built-in org_admin/hr/manager/
    // employee plus custom roles like "SDET Lead"). Feeds the Super Admin
    // "filter by role" dropdown on All Users so every configured role is
    // selectable, not just the four hardcoded built-ins.
    const roles = await prisma.role.findMany({
      select: { name: true },
      orderBy: { name: "asc" },
    });
    // Dedupe case-insensitively: the built-in role "manager" and a custom role
    // "Manager" both render as "Manager" in the dropdown, so a case-sensitive
    // dedupe left a visible duplicate (bug 0013660). The user role-filter is
    // matched case-insensitively (see getAllUsers) so one entry still catches
    // every casing variant across orgs.
    const seen = new Set();
    const unique = [];
    roles.forEach((r) => {
      const key = r.name?.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        unique.push(r.name);
      }
    });
    return unique;
  }

  // ─── Revenue Dashboard ────────────────────────────────────────────────────

  async getRevenueDashboard() {
    // Exclude the platform operator's own internal org from all customer metrics.
    const notPlatform = { slug: { not: "platform-admin" } };
    const [allOrgs, paidOrgs, trialOrgs, freeOrgs, suspendedOrgs, pastDueOrgs] =
      await Promise.all([
        prisma.organization.count({ where: notPlatform }),
        // Paid (Active): an active subscription on a paid (non-free) plan. A
        // free-plan org is active but not "paid", so it belongs under Free Plan.
        prisma.organization.count({ where: { ...notPlatform, subscriptionStatus: "active", subscriptionPlan: { not: "free" } } }),
        // On Trial: a PAID plan being trialled. The free plan has no trial (see
        // organization.service — free orgs are created "active"), so free-plan
        // orgs are excluded here and shown under Free Plan instead. This also
        // prevents a free org from being counted in both Trial and Free.
        prisma.organization.count({ where: { ...notPlatform, subscriptionStatus: "trial", subscriptionPlan: { not: "free" } } }),
        // Free Plan: every org on the free plan (excluding suspended ones, which
        // are shown under Suspended). This mirrors the Plan Distribution "Free"
        // count so the two sections agree. Previously this excluded free orgs
        // whose status was "trial", so a free-plan org on trial appeared as 1
        // under Plan Distribution but 0 here — the reported inconsistency.
        prisma.organization.count({
          where: {
            ...notPlatform,
            subscriptionPlan: "free",
            subscriptionStatus: { not: "suspended" },
          },
        }),
        prisma.organization.count({
          where: { ...notPlatform, subscriptionStatus: "suspended" },
        }),
        // Past Due / Cancelled: paid-plan orgs whose subscription lapsed. These
        // previously matched none of the buckets above, so the breakdown summed
        // to less than the total (bug 0013676).
        prisma.organization.count({
          where: {
            ...notPlatform,
            subscriptionPlan: { not: "free" },
            subscriptionStatus: { in: ["past_due", "cancelled"] },
          },
        }),
      ]);

    // Plan distribution. Resolve each plan KEY to its display NAME so the UI
    // shows "Silver" rather than a capitalised key like "Sl" (custom plans can
    // have a short key that differs from their name).
    const planCounts = await prisma.organization.groupBy({
      by: ["subscriptionPlan"],
      where: notPlatform,
      _count: { subscriptionPlan: true },
    });
    const allPlans = await planService.getAllPlans().catch(() => []);
    const planNameByKey = Object.fromEntries(
      (allPlans || []).map((p) => [p.key, p.name]),
    );

    // Monthly signups for last 6 months
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const recentOrgs = await prisma.organization.findMany({
      where: { ...notPlatform, createdAt: { gte: sixMonthsAgo } },
      select: { createdAt: true, subscriptionPlan: true },
      orderBy: { createdAt: "asc" },
    });

    // Group by month
    const monthlySignups = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      monthlySignups[key] = { month: key, count: 0 };
    }
    recentOrgs.forEach((org) => {
      const d = new Date(org.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (monthlySignups[key]) monthlySignups[key].count += 1;
    });

    // Revenue by currency. Each active paid org is valued at the CURRENT price
    // for its plan in its country's package (falling back to the default
    // package, then to the base plan's INR/USD price, then to the legacy
    // hardcoded table). Orgs pay in different currencies (₹, $, S$, £ …), so we
    // bucket per currency instead of forcing one meaningless mixed total
    // (bug 0013679 follow-up).
    const activeOrgsWithPlan = await prisma.organization.findMany({
      where: { ...notPlatform, subscriptionStatus: "active" },
      select: { subscriptionPlan: true, billingCycle: true, country: true, currency: true },
    });

    const [basePlans, allPackages] = await Promise.all([
      planService.getAllPlans(),
      countryPackageService.getAll(),
    ]);
    const basePlanByKey = new Map(basePlans.map((p) => [p.key, p]));
    const pkgByCountry = new Map(
      (allPackages || [])
        .filter((p) => p.isActive !== false)
        .map((p) => [p.countryCode, p]),
    );
    const defaultPkg = (allPackages || []).find((p) => p.isDefault) || null;

    // currency → { mrr, arr } (accumulated in that currency's own units)
    const revenueMap = {};
    activeOrgsWithPlan.forEach((org) => {
      const plan = org.subscriptionPlan;
      const pkg =
        (org.country && pkgByCountry.get(org.country.toUpperCase())) || defaultPkg;
      const base = basePlanByKey.get(plan);

      let currency;
      let monthly;
      let yearly;
      const override = pkg?.prices?.[plan];
      if (override && (override.monthly != null || override.yearly != null)) {
        // Per-country configured price (e.g. SG S$120 / GB £599).
        currency = pkg.currency || org.currency || "USD";
        monthly = Number(override.monthly) || 0;
        yearly = Number(override.yearly) || 0;
      } else if (org.currency === "INR" && base) {
        currency = "INR";
        monthly = Number(base.monthlyPriceINR) || 0;
        yearly = Number(base.yearlyPriceINR) || 0;
      } else if (base) {
        currency = pkg?.currency || org.currency || "USD";
        monthly = Number(base.monthlyPriceUSD) || 0;
        yearly = Number(base.yearlyPriceUSD) || 0;
      } else {
        // Plan not in the DB — legacy hardcoded INR table.
        const legacy = PLAN_PRICES[plan]?.INR;
        if (!legacy) return;
        currency = "INR";
        monthly = legacy.monthly || 0;
        yearly = legacy.yearly || 0;
      }

      // `yearly` is the full annual total (charged once per year), so the
      // monthly-equivalent for a yearly-billed org is yearly / 12.
      const annual = org.billingCycle === "yearly" ? yearly : monthly * 12;
      if (annual <= 0) return;
      if (!revenueMap[currency]) revenueMap[currency] = { mrr: 0, arr: 0 };
      revenueMap[currency].arr += annual;
      revenueMap[currency].mrr += annual / 12;
    });

    const revenueByCurrency = Object.entries(revenueMap)
      .map(([currency, v]) => ({
        currency,
        mrr: Math.round(v.mrr),
        arr: Math.round(v.arr),
      }))
      .sort((a, b) => b.arr - a.arr);

    return {
      totalOrgs: allOrgs,
      paidOrgs,
      trialOrgs,
      freeOrgs,
      suspendedOrgs,
      pastDueOrgs,
      revenueByCurrency,
      planDistribution: planCounts.map((p) => ({
        plan: p.subscriptionPlan,
        name: planNameByKey[p.subscriptionPlan] || null,
        count: p._count.subscriptionPlan,
      })),
      monthlySignups: Object.values(monthlySignups),
    };
  }

  // ─── Subscriptions ────────────────────────────────────────────────────────

  async getAllSubscriptions({ page = 1, limit = 20, plan, status, search }) {
    const { skip, take } = paginate(page, limit);
    // Exclude the platform operator's own internal org — it is not a customer subscription.
    const where = { slug: { not: "platform-admin" } };
    if (plan) where.subscriptionPlan = plan;
    if (status) where.subscriptionStatus = status;
    // Search by organisation name, slug, or contact email (case-insensitive).
    // Escape regex metacharacters — Prisma MongoDB `contains` is regex-based.
    if (search && search.trim()) {
      const q = escapeRegex(search.trim());
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { slug: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ];
    }

    const [orgs, total, realPaymentCount] = await Promise.all([
      prisma.organization.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          slug: true,
          email: true,
          subscriptionPlan: true,
          subscriptionStatus: true,
          billingCycle: true,
          trialEndsAt: true,
          currentPeriodStart: true,
          currentPeriodEnd: true,
          razorpayPaymentId: true,
          isActive: true,
          createdAt: true,
          _count: { select: { users: true } },
        },
      }),
      prisma.organization.count({ where }),
      // Does ANY customer org have a REAL gateway payment id? (Ignore the current
      // plan/status/search filters so the column doesn't flicker as you filter,
      // and exclude the demo-checkout marker — it isn't a real payment.) The
      // frontend uses this to hide the Payment ID column until real payments
      // exist, so it isn't a column full of dashes.
      prisma.organization.count({
        where: {
          slug: { not: "platform-admin" },
          AND: [
            { razorpayPaymentId: { not: null } },
            { razorpayPaymentId: { not: "DEMO_CHECKOUT" } },
          ],
        },
      }),
    ]);

    const result = formatPaginationResponse(orgs, total, page, limit);
    return { ...result, hasPayments: realPaymentCount > 0 };
  }

  async manuallyActivatePlan(orgId, { plan, billingCycle, notes }) {
    const now = new Date();
    const periodEnd =
      billingCycle === "yearly"
        ? new Date(now.getFullYear() + 1, now.getMonth(), now.getDate())
        : new Date(now.getFullYear(), now.getMonth() + 1, now.getDate());

    // Resolve the storage limit. Built-in tiers use the PLAN_LIMITS constant;
    // plans created in Plan Management carry their own maxStorageGB on the
    // plan record (null = unlimited), so derive bytes from there. Falls back
    // to the Free tier only if nothing else is resolvable.
    let storageLimit;
    if (PLAN_LIMITS[plan]) {
      storageLimit =
        PLAN_LIMITS[plan].maxStorageBytes ?? UNLIMITED_STORAGE_BYTES;
    } else {
      try {
        const planDoc = await planService.getPlanByKey(plan);
        storageLimit =
          planDoc?.maxStorageGB != null
            ? Math.round(planDoc.maxStorageGB * GB_IN_BYTES)
            : UNLIMITED_STORAGE_BYTES;
      } catch {
        storageLimit = PLAN_LIMITS.free.maxStorageBytes;
      }
    }

    // Capture the previous plan so the notification/email can show the change.
    const existing = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { subscriptionPlan: true, name: true, isActive: true },
    });
    if (!existing) {
      throw new ApiError(404, "Organisation not found");
    }
    // Block plan changes for suspended organisations. Without this, changing
    // the plan would silently set isActive:true below and bypass the
    // suspension entirely. The org must be reactivated first.
    if (existing.isActive === false) {
      throw new ApiError(
        400,
        "This organisation is suspended. Reactivate it before changing its plan.",
      );
    }
    const oldPlan = existing?.subscriptionPlan || null;
    const cycle = billingCycle || "monthly";

    const organization = await prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionPlan: plan,
        subscriptionStatus: "active",
        billingCycle: cycle,
        isActive: true,
        trialEndsAt: null,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        storageLimit,
      },
    });

    // Record an invoice for this manual activation (best-effort — never block
    // the plan change). Manual grants collect no charge, so amount is 0 —
    // matching how the platform reports "Direct (Manual)" invoices.
    await invoiceService.createInvoice({
      orgId,
      orgName: organization.name,
      plan,
      billingCycle: cycle,
      amount: 0,
      currency: organization.currency || "USD",
      provider: "manual",
      status: "paid",
      periodStart: now,
      periodEnd,
      notes: notes || "Manual activation by platform administration",
    });

    // Notify the organisation's admins about the plan change. The tester
    // reported Org Admins were never informed when the Super Admin changed a
    // plan. Be robust about *who* the admin is: some orgs (e.g. created by a
    // Super Admin) may not have a perfectly 'active' org_admin row, so we
    // match any org_admin (preferring active), and we ALWAYS fall back to the
    // organisation's primary contact email so the email never silently
    // disappears.
    const admins = await prisma.user.findMany({
      where: { orgId, role: { name: "org_admin" } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        orgId: true,
        status: true,
      },
    });
    const activeAdmins = admins.filter((a) => a.status === "active");
    const notifyUsers = activeAdmins.length ? activeAdmins : admins;

    const planChanged = oldPlan !== plan;
    const title = "Subscription plan updated";
    const message = planChanged
      ? `Your organisation's subscription plan has been changed from ${planLabel(oldPlan)} to ${planLabel(plan)} (${cycle} billing) by the platform administrator.`
      : `Your organisation's ${planLabel(plan)} subscription (${cycle} billing) has been updated by the platform administrator.`;

    // In-app notifications (real-time via Socket.io, handled inside
    // notificationService) to each org_admin user record.
    await Promise.all(
      notifyUsers.map(
        (u) =>
          notificationService
            .createNotification({
              orgId: u.orgId,
              userId: u.id,
              type: "system",
              title,
              message,
              link: "/billing",
            })
            .catch(() => {}), // never let a notification failure block the plan change
      ),
    );

    // Email recipients: the admin users, or — if no admin user record exists —
    // the organisation's own contact email so the notice still goes out.
    let recipients = notifyUsers.map((u) => ({
      email: u.email,
      firstName: u.firstName || "there",
    }));
    if (recipients.length === 0 && organization.email) {
      recipients = [
        { email: organization.email, firstName: organization.name || "there" },
      ];
    }

    return {
      organization,
      recipients,
      oldPlan,
      newPlan: plan,
      billingCycle: cycle,
      planChanged,
    };
  }

  // ─── Trial Management ─────────────────────────────────────────────────────

  async getTrialOrgs() {
    const orgs = await prisma.organization.findMany({
      where: { slug: { not: "platform-admin" }, subscriptionStatus: "trial" },
      orderBy: { trialEndsAt: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        email: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        createdAt: true,
        isActive: true,
        _count: { select: { users: true } },
      },
    });

    const now = new Date();
    return orgs.map((org) => {
      const daysLeft = org.trialEndsAt
        ? Math.ceil((new Date(org.trialEndsAt) - now) / (1000 * 60 * 60 * 24))
        : null;
      return { ...org, daysLeft };
    });
  }

  async extendTrial(orgId, days) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new Error("Organisation not found");

    const currentEnd = org.trialEndsAt ? new Date(org.trialEndsAt) : new Date();
    const newEnd = new Date(currentEnd.getTime() + days * 24 * 60 * 60 * 1000);

    return prisma.organization.update({
      where: { id: orgId },
      data: {
        trialEndsAt: newEnd,
        subscriptionStatus: "trial",
        isActive: true,
      },
    });
  }

  async convertTrialToPaid(orgId, { plan, billingCycle }) {
    return this.manuallyActivatePlan(orgId, { plan, billingCycle });
  }

  // ─── Broadcast ────────────────────────────────────────────────────────────

  async sendBroadcast({ subject, message, target, sentBy }) {
    // Determine which org admins to target
    const orgWhere = { isActive: true };
    if (target === "trial") {
      orgWhere.subscriptionStatus = "trial";
    } else if (target === "active" || target === "paid") {
      // "Active (Paid)": an active subscription on a paid (non-free) plan.
      // Trials (status "trial") and free-plan orgs are excluded. Previously the
      // "active" target had no handler and fell through to "all", so trial /
      // free orgs wrongly received paid-only broadcasts (bug 0013917).
      orgWhere.subscriptionStatus = "active";
      orgWhere.subscriptionPlan = { not: "free" };
    } else if (target === "free") {
      orgWhere.subscriptionPlan = "free";
      orgWhere.subscriptionStatus = { not: "trial" };
    }
    // 'all' — no extra filter (already isActive: true)

    // Find org admins: users whose role name is 'org_admin'
    const adminUsers = await prisma.user.findMany({
      where: {
        status: "active",
        organization: orgWhere,
        role: { name: "org_admin" },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        orgId: true,
        organization: { select: { id: true, name: true } },
      },
    });

    // Create in-app notifications for each org admin
    if (adminUsers.length > 0) {
      await prisma.notification.createMany({
        data: adminUsers.map((u) => ({
          orgId: u.orgId,
          userId: u.id,
          type: "system",
          title: subject,
          message: message,
          isRead: false,
        })),
      });
    }

    // Return recipients so the controller can trigger emails
    return {
      recipientCount: adminUsers.length,
      recipients: adminUsers,
    };
  }

  // ─── System Settings (stored as OrgSetting on a dedicated "platform" org) ─
  // Since there's no PlatformSetting model, we store settings in a JS object
  // backed by a JSON store using OrgSetting with a sentinel orgId approach,
  // or simply return/store a hardcoded config from env + a simple JSON collection.
  // We'll use the org_settings collection with a special orgId marker derived from
  // the super admin's org.

  async getSystemSettings(superAdminOrgId) {
    const settings = await prisma.orgSetting.findMany({
      where: { orgId: superAdminOrgId, key: { startsWith: "platform_" } },
    });

    const defaults = {
      trialDays: 14,
      maxFileSizeMb: 50,
      maintenanceMode: false,
      ipBlockerEnabled: false,
      // Include the schedule fields so the System Settings page always gets a
      // defined null (not undefined) when no window is configured.
      maintenanceStartAt: null,
      maintenanceEndAt: null,
      // Server-recorded timestamp of the last AUTO-expiry (set by
      // autoExpireIfWindowEnded). The admin page uses it to show the green
      // "maintenance has ended" notice reliably, independent of client timing.
      maintenanceEndedAt: null,
      platformName: "Dizola",
      supportEmail: "support@odms.io",
      visitorLogRetentionDays: 90,
    };

    const result = { ...defaults };
    settings.forEach((s) => {
      const key = s.key.replace("platform_", "");
      let value = s.value;
      if (key === "maintenanceMode") value = value === true || value === "true";
      if (key === "visitorLogRetentionDays") value = Number(value);
      if (key === "ipBlockerEnabled") value = value === true || value === "true";
      if (
        key === "maintenanceStartAt" ||
        key === "maintenanceEndAt" ||
        key === "maintenanceEndedAt"
      ) {
        value = value && typeof value === "string" ? value : null;
      }
      result[key] = value;
    });

    // Same auto-expiry the middleware/public-status path uses: if the
    // scheduled window has already ended, this turns maintenance OFF, clears
    // the schedule, and stamps maintenanceEndedAt — so the admin page never
    // shows a stale "Maintenance ON" banner and reliably shows the green
    // "ended" notice afterwards.
    const resolved = await autoExpireIfWindowEnded(superAdminOrgId, result);
    if (resolved.maintenanceMode !== result.maintenanceMode) {
      invalidateSettingsCache();
    }

    // Let the "recently ended" flag age out on its own so it can't linger
    // forever if the admin never saves: 30 minutes after the auto-expiry,
    // treat it as gone (and tidy the row).
    if (resolved.maintenanceEndedAt) {
      const ageMs =
        Date.now() - new Date(resolved.maintenanceEndedAt).getTime();
      if (ageMs > 30 * 60 * 1000) {
        resolved.maintenanceEndedAt = null;
        prisma.orgSetting
          .deleteMany({
            where: {
              orgId: superAdminOrgId,
              key: "platform_maintenanceEndedAt",
            },
          })
          .catch(() => {});
      }
    }
    return resolved;
  }

  /**
   * Maintenance is now informational (no blocking) — when a super admin turns
   * it ON we let every active user keep working but give them a heads-up:
   * an in-app notification (so the bell + banner-adjacent UI updates in
   * real-time via socket) plus a best-effort email. Runs only on the OFF→ON
   * transition so re-saving settings while maintenance is already on doesn't
   * spam everyone again.
   *
   * Fire-and-forget by design: notifying users must never block or fail the
   * settings save itself.
   */
  async notifyAllUsersOfMaintenance(settings) {
    // Every active user across every org, excluding super admins (they run the
    // maintenance and are exempt from the notice).
    const users = await prisma.user.findMany({
      where: {
        status: "active",
        role: { name: { not: ROLES.SUPER_ADMIN } },
      },
      select: { id: true, firstName: true, email: true, orgId: true },
    });
    if (users.length === 0) return { recipientCount: 0 };

    const platformName = settings.platformName || "Dizola";
    const endsAt = settings.maintenanceEndAt
      ? new Date(settings.maintenanceEndAt).toLocaleString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
    const title = "Scheduled maintenance in progress";
    const message = endsAt
      ? `${platformName} is undergoing maintenance until ${endsAt}. You can keep working — you will not be logged out.`
      : `${platformName} is undergoing maintenance. You can keep working — you will not be logged out.`;

    // In-app notifications (real-time socket emit is per-user, so create rows
    // in bulk then let the socket layer pick them up on next fetch; createMany
    // is one round-trip for potentially thousands of users).
    try {
      await prisma.notification.createMany({
        data: users.map((u) => ({
          orgId: u.orgId,
          userId: u.id,
          type: "system",
          title,
          message,
          isRead: false,
        })),
      });
      // Best-effort real-time nudge so open clients see it without a refresh.
      try {
        const io = getIO();
        users.forEach((u) =>
          io.to(`user:${u.id}`).emit("notification", { type: "system", title, message }),
        );
      } catch {
        // Socket not initialised — the bell will catch up on next poll/fetch.
      }
    } catch {
      // Notification write failed — still attempt emails below.
    }

    // Best-effort emails, fired without awaiting so the save returns fast.
    const emailPromises = users
      .filter((u) => u.email)
      .map((u) =>
        emailService.sendMaintenanceNotice({
          to: u.email,
          firstName: u.firstName,
          platformName,
          endsAt,
        }),
      );
    Promise.allSettled(emailPromises).catch(() => {});

    return { recipientCount: users.length };
  }

  async updateSystemSettings(superAdminOrgId, settings) {
    // Snapshot the previous maintenance state BEFORE writing so we can detect
    // an OFF→ON transition and notify users exactly once (see below).
    let wasMaintenanceOn = false;
    try {
      const prev = await this.getSystemSettings(superAdminOrgId);
      wasMaintenanceOn = !!prev.maintenanceMode;
    } catch {
      // If we can't read the prior state, err toward NOT notifying to avoid
      // accidentally spamming everyone on an unrelated save.
      wasMaintenanceOn = true;
    }

    // Prisma's OrgSetting.value column is `Json` (non-nullable), so we can't
    // upsert a literal `null` — it throws "Error converting field 'value' of
    // expected non-nullable type 'Json', found incompatible value of 'null'".
    // When the caller passes null/undefined (e.g. clearing a scheduled window
    // or wiping a value when maintenance is turned off), delete the row
    // instead. The read side defaults missing rows to null in DEFAULTS, so
    // this round-trips cleanly without a schema migration.
    const ops = Object.entries(settings).map(([key, value]) => {
      const dbKey = `platform_${key}`;
      if (value === null || value === undefined) {
        return prisma.orgSetting.deleteMany({
          where: { orgId: superAdminOrgId, key: dbKey },
        });
      }
      return prisma.orgSetting.upsert({
        where: { orgId_key: { orgId: superAdminOrgId, key: dbKey } },
        create: { orgId: superAdminOrgId, key: dbKey, value },
        update: { value },
      });
    });

    await Promise.all(ops);
    // Any explicit save supersedes/acknowledges a prior auto-expiry, so clear
    // the "recently ended" flag — otherwise the green notice could re-appear
    // after the admin has already moved on.
    await prisma.orgSetting
      .deleteMany({
        where: { orgId: superAdminOrgId, key: "platform_maintenanceEndedAt" },
      })
      .catch(() => {});
    invalidateSettingsCache(); // clear cache so next request picks up new values
    broadcastMaintenanceChanged(); // push instant update to all open clients

    const fresh = await this.getSystemSettings(superAdminOrgId);

    // OFF→ON transition: maintenance was just turned on. Notify every active
    // user (in-app + email). Fire-and-forget so a slow fan-out never delays or
    // fails the settings response.
    if (!wasMaintenanceOn && fresh.maintenanceMode) {
      this.notifyAllUsersOfMaintenance(fresh).catch(() => {});
    }

    return fresh;
  }

  // ─── Org Management Enhancements ──────────────────────────────────────────

  async suspendOrg(orgId) {
    return prisma.organization.update({
      where: { id: orgId },
      data: {
        isActive: false,
        subscriptionStatus: "suspended",
      },
    });
  }

  async reactivateOrg(orgId) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new Error("Organisation not found");

    // If was trial, restore to trial; if was active, restore to active
    const newStatus = org.subscriptionPlan === "free" ? "active" : "active";

    return prisma.organization.update({
      where: { id: orgId },
      data: {
        isActive: true,
        subscriptionStatus: newStatus,
      },
    });
  }

  /**
   * Super-admin override to activate / deactivate any user across any org.
   * Mirrors the org-admin guards so a super admin cannot accidentally strand
   * an organisation without an administrator.
   *
   * @param {string} userId - target user id
   * @param {'active'|'inactive'} status - new status
   * @param {string} actorUserId - id of the super admin performing the action
   */
  async setUserStatus(userId, status, actorUserId) {
    if (!["active", "inactive"].includes(status)) {
      throw new ApiError(400, 'Status must be either "active" or "inactive".');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: { select: { name: true } } },
    });
    if (!user) {
      throw new ApiError(404, "User not found");
    }

    const isDeactivating = status === "inactive" && user.status !== "inactive";

    if (isDeactivating) {
      // Guard 1: a super admin cannot deactivate their own account.
      if (actorUserId && actorUserId === userId) {
        throw new ApiError(400, "You cannot deactivate your own account.");
      }

      // Guard 2: never leave an organisation without an active administrator.
      const targetRole = user.role?.name;
      if (targetRole === "admin" || targetRole === "org_admin") {
        const activeAdminCount = await prisma.user.count({
          where: {
            orgId: user.orgId,
            status: "active",
            role: { name: { in: ["admin", "org_admin"] } },
          },
        });
        if (activeAdminCount <= 1) {
          throw new ApiError(
            400,
            "Cannot deactivate the last active administrator of this organisation. Activate or promote another administrator first.",
          );
        }
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { status },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        status: true,
        role: { select: { id: true, name: true } },
      },
    });

    // Auto-logout the user if they were just deactivated.
    if (isDeactivating) {
      try {
        getIO().to(`user:${userId}`).emit("account-deactivated", {
          message: "Your account has been deactivated by an administrator.",
        });
      } catch {
        // Socket not initialised — skip
      }
    }

    // Notify by email when the account is suspended/reactivated by a platform
    // admin — the affected user, plus the org admin (best-effort; a mail failure
    // must not block the status change). Mirrors the org-admin path in
    // user.service so a status change made from the Super Admin panel sends the
    // same notification the org-admin one already does. (Previously the super
    // admin path sent no email at all — the reported gap.)
    if (user.status !== status) {
      try {
        const org = await prisma.organization.findUnique({
          where: { id: user.orgId },
          select: { name: true },
        });
        const orgName = org?.name || "";
        const active = status === "active";

        // 1) The affected user.
        await emailService.sendAccountStatusChanged({
          to: updatedUser.email,
          firstName: updatedUser.firstName,
          orgName,
          active,
          scope: "account",
        });

        // 2) The org admin — informed about this user (skip if they ARE the user).
        const admin = await prisma.user.findFirst({
          where: { orgId: user.orgId, role: { name: "org_admin" } },
          select: { email: true, firstName: true },
        });
        if (admin && admin.email !== updatedUser.email) {
          const aboutUserName =
            `${updatedUser.firstName || ""} ${updatedUser.lastName || ""}`.trim() ||
            updatedUser.email;
          await emailService.sendAccountStatusChanged({
            to: admin.email,
            firstName: admin.firstName,
            orgName,
            active,
            scope: "account",
            aboutUserName,
          });
        }
      } catch {
        // Email may fail — the status change still stands.
      }
    }

    return updatedUser;
  }

  async changeOrgPlan(orgId, { plan, billingCycle }) {
    // Same storage-limit resolution as manuallyActivatePlan: built-in tiers
    // from PLAN_LIMITS, Plan-Management plans from their own maxStorageGB.
    let storageLimit;
    if (PLAN_LIMITS[plan]) {
      storageLimit =
        PLAN_LIMITS[plan].maxStorageBytes ?? UNLIMITED_STORAGE_BYTES;
    } else {
      try {
        const planDoc = await planService.getPlanByKey(plan);
        storageLimit =
          planDoc?.maxStorageGB != null
            ? Math.round(planDoc.maxStorageGB * GB_IN_BYTES)
            : UNLIMITED_STORAGE_BYTES;
      } catch {
        storageLimit = PLAN_LIMITS.free.maxStorageBytes;
      }
    }
    return prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionPlan: plan,
        storageLimit,
        ...(billingCycle ? { billingCycle } : {}),
      },
    });
  }

  async extendOrgTrial(orgId, days) {
    return this.extendTrial(orgId, days);
  }

  // ─── Org Detail (source-aware) ────────────────────────────────────────────

  async getOrgDetail(orgId) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        _count: {
          select: {
            users: true,
            documents: true,
            departments: true,
            folders: true,
          },
        },
      },
    });
    if (!org) throw new Error("Organisation not found");

    // Calculate storage used
    const storageDocs = await prisma.document.aggregate({
      where: { orgId },
      _sum: { fileSize: true },
    });
    const storageUsedBytes = storageDocs._sum.fileSize || 0;

    return { ...org, storageUsedBytes };
  }

  async getOrgUsers(orgId, { page = 1, limit = 20, search } = {}) {
    const { skip, take } = paginate(page, limit);
    const where = { orgId };

    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: "insensitive" } },
        { lastName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          status: true,
          lastLogin: true,
          createdAt: true,
          role: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return formatPaginationResponse(users, total, page, limit);
  }

  async getOrgDocuments(orgId, { page = 1, limit = 20, search, status } = {}) {
    const { skip, take } = paginate(page, limit);
    const where = { orgId };

    // Status filter applied server-side so the paginated total matches the
    // filtered rows — a client-side filter would hide rows while the footer
    // count still reflected ALL documents.
    if (status) where.status = status;

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ];
    }

    const [documents, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          fileType: true,
          fileSize: true,
          status: true,
          expiryDate: true,
          createdAt: true,
          uploader: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
          category: { select: { id: true, name: true } },
          folder: { select: { id: true, name: true } },
        },
      }),
      prisma.document.count({ where }),
    ]);

    return formatPaginationResponse(documents, total, page, limit);
  }

  // Resolve a target user for a read-only "view as" session. Silent by design:
  // does NOT update lastLogin and never notifies the user. Works for any
  // organisation (admin-created or self-registered) — the platform owner can
  // view-as any non-super-admin user. The session itself is read-only and
  // invisible to the user (enforced in auth.middleware + the impersonation
  // token's `act: 'impersonate'` claim).
  async impersonateUser(targetUserId) {
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { role: true, organization: true, department: true },
    });
    if (!target) throw new ApiError(404, 'User not found');
    if (target.role?.name === ROLES.SUPER_ADMIN) {
      throw new ApiError(403, 'Cannot view as a super admin');
    }
    if (!target.organization?.isActive) {
      throw new ApiError(403, 'Organisation is deactivated');
    }
    // An inactive/suspended user is rejected by the auth middleware on the very
    // next request, which would break the impersonation session and log the
    // super admin out (bug 0013894). Refuse up front so no token is issued and
    // the super admin's own session is never touched.
    if (target.status !== 'active') {
      throw new ApiError(403, 'Cannot view as an inactive or suspended user. Activate the account first.');
    }

    return target;
  }
}

export default new SuperAdminService();
