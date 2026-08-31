import prisma from "../config/database.js";
import { buildVisibilityFilter } from "../utils/visibilityFilter.js";
import { PLAN_LIMITS } from "../utils/constants.js";
import planService from "./plan.service.js";
import { withEffectiveStatus } from "./document.service.js";

class DashboardService {
  /**
   * Get organization-scoped dashboard stats
   * Used by org admins and regular users
   */
  async getOrgDashboard(
    orgId,
    { userId, userDepartmentId, roleName, activityDays = 7 } = {},
  ) {
    const now = new Date();
    const thirtyDaysFromNow = new Date();
    thirtyDaysFromNow.setDate(thirtyDaysFromNow.getDate() + 30);
    // A document is EXPIRED only once it's past its whole expiry day. Expiry
    // dates are stored as the user's local midnight, so the doc expires 24h
    // later. Counting by this rule (instead of stored status / "< today")
    // keeps the Dashboard "Total Expired" card identical to the Expiry Report
    // and the document status badges. (now - 24h => expiryDate at/<= this = expired)
    const expiredCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalDocuments,
      activeDocuments,
      archivedDocuments,
      expiredDocuments,
      expiredByDate,
      expiringDocuments,
      totalUsers,
      activeUsers,
      pendingSignatures,
      recentDocuments,
      recentActivity,
    ] = await Promise.all([
      // Total documents the USER can see — EXCLUDE archived (soft-deleted) docs
      // AND apply the visibility filter so the card matches the All Documents
      // list exactly. All Documents is both visibility-scoped and hides archived;
      // counting org-wide here made an employee's card show 5 while their All
      // Documents list showed only the 4 docs they're allowed to see. (The other
      // per-status/expiry counts below already apply this filter for the same
      // reason.)
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          status: { not: "archived" },
        },
      }),

      // Documents by status — same visibility scoping so the status breakdown
      // (and the "N deleted" sub-count) reflects only what the user can see.
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          status: "active",
        },
      }),
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          status: "archived",
        },
      }),
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          status: "expired",
        },
      }),

      // Truly-expired documents (date-based, matches the Expiry Report card):
      // not archived, has an expiry date, and past its full expiry day.
      // Visibility filter applied so an employee's count only reflects
      // docs THEY can see — the Expiry Report page already respects
      // visibility, so the two numbers now stay in sync.
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          status: { not: "archived" },
          expiryDate: { not: null, lte: expiredCutoff },
        },
      }),

      // Documents approaching OR past expiry (within 30 days), excluding
      // archived. Mirrors documentService.getExpiringDocuments exactly so the
      // Dashboard badge, Expiry Alerts section, and Expiring Documents page all
      // show the SAME number. No lower bound → already-expired docs are counted.
      // Visibility filter applied for the same reason as expiredByDate above:
      // the count on the dashboard card must match what the user actually sees
      // on the Expiring Soon page. Previously the count was org-wide, so an
      // employee saw "3 expiring" on the dashboard but only 2 on the page
      // because the third was in a department/private doc they couldn't see.
      prisma.document.count({
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          expiryDate: { not: null, lte: thirtyDaysFromNow },
          status: { not: "archived" },
        },
      }),

      // Total users in the org
      prisma.user.count({ where: { orgId } }),

      // Active users in the org
      prisma.user.count({ where: { orgId, status: "active" } }),

      // Pending signature requests:
      //  • ORG-LEVEL dashboards (Org Admin + Master Admin viewing the org) show
      //    the ORG-WIDE pending total — like Total Documents / Active Users —
      //    so the SAME org reads identically to an org admin and to the Master
      //    Admin viewing it. (Bug 0013700 — the mismatch the tester reported.)
      //  • Regular users (employee/manager/hr) get a PERSONAL count — signatures
      //    waiting on THEM — matching their own "Pending Signature Requests"
      //    panel on the user dashboard (org-wide would wrongly show 6 vs 2).
      roleName === "super_admin" || roleName === "org_admin"
        ? prisma.signatureRequest.count({ where: { orgId, status: "pending" } })
        : prisma.signatureRequest.count({
            where: {
              orgId,
              status: "pending",
              ...(userId ? { signerUserId: userId } : {}),
            },
          }),

      // Recent documents (last 5) — filtered by visibility, exclude deleted.
      // expiryDate is selected so withEffectiveStatus() below can reconcile a
      // stale stored `status` against the real expiry date — otherwise a
      // document renewed after a past expiry would still show as "Expired"
      // on the dashboard while showing "Active" on the document detail page.
      prisma.document.findMany({
        where: {
          ...buildVisibilityFilter({
            orgId,
            userId,
            userDepartmentId,
            roleName,
          }),
          status: { notIn: ["deleted", "archived"] },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          title: true,
          status: true,
          fileType: true,
          visibility: true,
          createdAt: true,
          expiryDate: true,
          uploader: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      }),

      // Recent audit logs (last 10)
      prisma.auditLog.findMany({
        // Hide confidential platform-admin "view as" sessions from org users.
        where: { orgId, action: { notIn: ['impersonate_start', 'impersonate_end', 'impersonate_stop'] } },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          ipAddress: true,
          createdAt: true,
          details: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
    ]);

    // Storage usage - aggregate file sizes for this org (only documents with fileSize > 0)
    const [storageAgg, activeStorageAgg, archivedStorageAgg] = await Promise.all([
      prisma.document.aggregate({
        where: { orgId, fileSize: { gt: 0 } },
        _sum: { fileSize: true },
      }),
      prisma.document.aggregate({
        where: { orgId, status: 'active', fileSize: { gt: 0 } },
        _sum: { fileSize: true },
      }),
      prisma.document.aggregate({
        where: { orgId, status: 'archived', fileSize: { gt: 0 } },
        _sum: { fileSize: true },
      }),
    ]);

    // Get org storage limit
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { storageLimit: true, subscriptionPlan: true },
    });

    // Security alerts = GENUINE security audit events from the last 7 days.
    // New-user additions and document expiry are activity/lifecycle events, NOT
    // security, so they are intentionally excluded from this count.
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    // Security-relevant audit actions (case variants included). Some may not be
    // emitted yet — listed so the card auto-counts them once they are.
    const SECURITY_ACTIONS = [
      'login_failed', 'LOGIN_FAILED',
      'account_locked', 'ACCOUNT_LOCKED',
      'password_changed', 'password_reset',
      '2fa_disabled', '2fa_enabled',
      'impersonate_start',
      'suspend', 'user_suspended',
      'permission_changed', 'role_changed',
    ].filter((a) =>
      // Impersonation ("view as") is an admin action, not a genuine security
      // threat, so it is excluded from the Security Alerts count for EVERY
      // viewer. This keeps the count identical whether an org admin or a super
      // admin (viewing the org) opens the dashboard — previously the super
      // admin's count was inflated by their own view-as sessions. Bug 0013700.
      a !== 'impersonate_start',
    );
    const securityWhere = {
      orgId,
      action: { in: SECURITY_ACTIONS },
      createdAt: { gte: sevenDaysAgo },
    };

    const [failedLogins, failedLoginCount, expiringDocs, newUsers] = await Promise.all([
      prisma.auditLog.findMany({
        where: securityWhere,
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          action: true,
          ipAddress: true,
          createdAt: true,
          details: true,
        },
      }),
      // Accurate total (the findMany above is capped at 5 for the feed list).
      prisma.auditLog.count({ where: securityWhere }),
      prisma.document.findMany({
        // Same filter as the expiring-documents count/page (includes already
        // expired, excludes archived) so all expiry surfaces stay consistent.
        // Visibility filter applied to match the count above — the Expiry
        // Alerts panel must not list docs the user can't otherwise reach.
        where: {
          ...buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName }),
          expiryDate: { not: null, lte: thirtyDaysFromNow },
          status: { not: "archived" },
        },
        orderBy: { expiryDate: "asc" },
        take: 10,
        select: {
          id: true,
          title: true,
          expiryDate: true,
        },
      }),
      prisma.user.findMany({
        where: {
          orgId,
          createdAt: { gte: sevenDaysAgo },
        },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          department: { select: { name: true } },
          createdAt: true,
        },
      }),
    ]);

    // Human-readable titles for each security action.
    const SECURITY_TITLES = {
      login_failed: 'Failed Login', LOGIN_FAILED: 'Failed Login',
      account_locked: 'Account Locked', ACCOUNT_LOCKED: 'Account Locked',
      password_changed: 'Password Changed', password_reset: 'Password Reset',
      '2fa_disabled': '2FA Disabled', '2fa_enabled': '2FA Enabled',
      impersonate_start: 'Admin Impersonation', suspend: 'User Suspended',
      user_suspended: 'User Suspended', permission_changed: 'Permission Changed',
      role_changed: 'Role Changed',
    };

    // Build security alerts (genuine security events only).
    const securityAlerts = [
      ...failedLogins.map((l) => ({
        id: l.id,
        type: "security",
        title: SECURITY_TITLES[l.action] || 'Security Event',
        description: l.ipAddress ? `IP: ${l.ipAddress}` : (l.action || '').replace(/_/g, ' '),
        time: l.createdAt,
      })),
      ...expiringDocs.map((d) => {
        // Day count must match the Expiring page exactly: compare at start-of-day
        // (midnight) on both sides, otherwise time-of-day skews the number by ±1.
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const exp = new Date(d.expiryDate);
        const startOfExpiry = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate());
        const daysLeft = Math.round((startOfExpiry - startOfToday) / (1000 * 60 * 60 * 24));
        // Include the expiry DATE so same-named documents are distinguishable
        // (e.g. two "Vendor Contract" docs with different expiry dates).
        const dateStr = startOfExpiry.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const rel = daysLeft < 0
          ? `expired ${Math.abs(daysLeft)} day(s) ago`
          : daysLeft === 0
            ? 'expires today'
            : `expires in ${daysLeft} day(s)`;
        const desc = `${d.title} ${rel} (${dateStr})`;
        return {
          id: d.id,
          documentId: d.id, // for click-through to the document
          type: "doc_expiring",
          title: "Doc Expiring",
          // `description` is a server-rendered fallback; the dashboard rebuilds
          // it on the client from `docTitle` + `time` (the raw expiry date) using
          // the SAME helpers as the Expiring page, so the day count / date never
          // disagree across server vs browser timezones.
          docTitle: d.title,
          description: desc,
          time: d.expiryDate,
        };
      }),
      ...newUsers.map((u) => ({
        id: u.id,
        type: "new_user",
        title: "New User Added",
        description: `${u.firstName} ${u.lastName[0]}. joined ${u.department?.name || "the org"}`,
        time: u.createdAt,
      })),
    ]
      .sort((a, b) => new Date(b.time) - new Date(a.time))
      .slice(0, 5);

    // The "Security Alerts" card must count GENUINE security events only —
    // failed logins. Expiring documents and new-user additions are activity
    // items (shown in the side feed), not security alerts, so they must not
    // inflate the security count. (Bug: card said "3" = 2 expiring + 1 new user.)
    const securityAlertsCount = failedLoginCount;

    // Dedicated Expiry Alerts list for the dashboard panel. Built straight from
    // `expiringDocs` (not the mixed, top-5-sliced securityAlerts feed) so the
    // panel shows EVERY expiring document and never drops one because a login /
    // new-user event pushed it out of the shared 5-item cap. (Bug 0007198: a doc
    // showed twice / one was missing because the panel read the sliced feed.)
    const expiryAlerts = expiringDocs.map((d) => {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const exp = new Date(d.expiryDate);
      const startOfExpiry = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate());
      const daysLeft = Math.round((startOfExpiry - startOfToday) / (1000 * 60 * 60 * 24));
      const dateStr = startOfExpiry.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const rel = daysLeft < 0
        ? `expired ${Math.abs(daysLeft)} day(s) ago`
        : daysLeft === 0 ? 'expires today' : `expires in ${daysLeft} day(s)`;
      return {
        id: d.id,
        documentId: d.id,
        type: 'doc_expiring',
        title: 'Doc Expiring',
        description: `${d.title} ${rel} (${dateStr})`,
        time: d.expiryDate,
      };
    });

    const totalStorageUsed = storageAgg._sum.fileSize || 0;
    const activeStorageUsed = activeStorageAgg._sum.fileSize || 0;
    const archivedStorageUsed = archivedStorageAgg._sum.fileSize || 0;
    // "Other" = anything counted in the total but not in the active/archived
    // buckets (e.g. expired documents). Derived as a remainder so the
    // breakdown always reconciles exactly to `used`. Clamp at 0 to guard
    // against any rounding drift.
    const otherStorageUsed = Math.max(
      0,
      totalStorageUsed - activeStorageUsed - archivedStorageUsed
    );
    // null = unlimited (built-in enterprise OR any custom plan with unlimited
    // storage). Uses the shared resolver so all pages agree on "Unlimited".
    const storageLimit = await planService.resolveStorageLimitBytes(
      org?.subscriptionPlan,
      org?.storageLimit,
    );

    // ─── Activity Chart: aggregate audit logs by day ───
    const activityStart = new Date();
    activityStart.setDate(activityStart.getDate() - activityDays);
    activityStart.setHours(0, 0, 0, 0);

    const activityLogs = await prisma.auditLog.findMany({
      where: {
        orgId,
        createdAt: { gte: activityStart },
        entityType: 'Document',
        action: {
          in: [
            "CREATE",
            "create",
            "UPLOAD",
            "upload",
            "VIEW",
            "view",
            "DOWNLOAD",
            "download",
            "DOCUMENT_CREATED",
            "DOCUMENT_VIEWED",
            "DOCUMENT_DOWNLOADED",
          ],
        },
      },
      select: { action: true, createdAt: true },
    });

    // Helper: get local date string as YYYY-MM-DD (avoids UTC timezone shift)
    const toLocalDateKey = (date) => {
      const d = new Date(date);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    // Group by date label
    const activityMap = {};
    for (let i = 0; i < activityDays; i++) {
      const d = new Date();
      d.setDate(d.getDate() - (activityDays - 1 - i));
      const label =
        activityDays <= 7
          ? d.toLocaleDateString("en-US", { weekday: "short" })
          : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const dateKey = toLocalDateKey(d);
      activityMap[dateKey] = { name: label, Views: 0, Uploads: 0 };
    }

    for (const log of activityLogs) {
      const dateKey = toLocalDateKey(log.createdAt);
      if (!activityMap[dateKey]) continue;
      const a = log.action.toUpperCase();
      if (a.includes("VIEW") || a.includes("DOWNLOAD")) {
        activityMap[dateKey].Views++;
      }
      if (a.includes("CREATE") || a.includes("UPLOAD")) {
        activityMap[dateKey].Uploads++;
      }
    }

    const activityChart = Object.values(activityMap);

    // ─── Period-over-period stat changes (week over week) ───
    // DAY-ALIGNED windows so the figure is STABLE across reloads — the
    // boundaries only move once per day, not every second (which previously made
    // the "% vs last week" jump on every refresh). "This week" = the last 7 days
    // (from the start of 7 days ago to now); "last week" = the 7 days before that.
    const nowD = new Date();
    const DAY_MS = 24 * 60 * 60 * 1000;
    const startOfToday = new Date(
      Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), nowD.getUTCDate()),
    );
    const currStart = new Date(startOfToday.getTime() - 7 * DAY_MS);
    const prevStart = new Date(startOfToday.getTime() - 14 * DAY_MS);
    const prevEnd = currStart;

    const [prevDocs, currDocs, prevUsers, currUsers] = await Promise.all([
      prisma.document.count({
        where: { orgId, createdAt: { gte: prevStart, lt: prevEnd } },
      }),
      prisma.document.count({
        where: { orgId, createdAt: { gte: currStart } },
      }),
      prisma.user.count({
        where: {
          orgId,
          status: "active",
          createdAt: { gte: prevStart, lt: prevEnd },
        },
      }),
      prisma.user.count({
        where: { orgId, status: "active", createdAt: { gte: currStart } },
      }),
    ]);

    // Returns { change, curr, prev }. `change: null` signals "New" — nothing was
    // created last week but something was this week — so the UI shows
    // "New this week" instead of a misleading +100% / divide-by-zero.
    const calcChange = (curr, prev) => {
      if (prev === 0) return { change: curr > 0 ? null : 0, curr, prev };
      return { change: Math.round(((curr - prev) / prev) * 100), curr, prev };
    };

    const statChanges = {
      documents: calcChange(currDocs, prevDocs),
      users: calcChange(currUsers, prevUsers),
    };

    return {
      stats: {
        totalDocuments,
        documentsByStatus: {
          active: activeDocuments,
          archived: archivedDocuments,
          expired: expiredDocuments,
        },
        // Date-based count for the dashboard "Total Expired" card — consistent
        // with the Expiry Report and the document status badges.
        expiredDocuments: expiredByDate,
        expiringDocuments,
        totalUsers,
        activeUsers,
        pendingSignatures,
        securityAlerts: securityAlertsCount, // failed logins only (true security)
      },
      storageUsage: {
        used: totalStorageUsed,
        activeUsed: activeStorageUsed,
        archivedUsed: archivedStorageUsed,
        otherUsed: otherStorageUsed,
        limit: storageLimit,
      },
      // Reconcile stored status with the actual expiry date so a recently
      // renewed document doesn't keep showing "Expired" on the Dashboard
      // while showing "Active" on the document detail page.
      recentDocuments: recentDocuments.map(withEffectiveStatus),
      recentActivity,
      securityAlerts,
      expiryAlerts,
      activityChart,
      statChanges,
    };
  }

  /**
   * Get platform-wide dashboard stats
   * Used by super admins only
   */
  async getPlatformDashboard() {
    const [
      totalOrganizations,
      activeOrganizations,
      inactiveOrganizations,
      totalUsers,
      totalDocuments,
      recentOrganizations,
      storageStats,
    ] = await Promise.all([
      // Total organizations
      prisma.organization.count(),

      // Active organizations
      prisma.organization.count({ where: { isActive: true } }),

      // Inactive organizations
      prisma.organization.count({ where: { isActive: false } }),

      // Total users across all orgs
      prisma.user.count(),

      // Total documents across all orgs
      prisma.document.count(),

      // Recently created organizations (last 10)
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          name: true,
          slug: true,
          isActive: true,
          subscriptionPlan: true,
          createdAt: true,
          _count: {
            select: {
              users: true,
              documents: true,
            },
          },
        },
      }),

      // Storage usage - aggregate file sizes across all documents
      prisma.document.aggregate({
        _sum: {
          fileSize: true,
        },
      }),
    ]);

    return {
      stats: {
        totalOrganizations,
        activeOrganizations,
        inactiveOrganizations,
        totalUsers,
        totalDocuments,
        totalStorageUsed: storageStats._sum.fileSize || 0,
      },
      recentOrganizations,
    };
  }
}

export default new DashboardService();
