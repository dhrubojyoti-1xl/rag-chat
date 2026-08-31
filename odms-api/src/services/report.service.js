import prisma from '../config/database.js';
import { DOCUMENT_STATUS, PLAN_LIMITS } from '../utils/constants.js';
import planService from './plan.service.js';

class ReportService {
  async getDocumentUsageReport(orgId, opts = 6) {
    // Back-compat: callers used to pass a bare number (trailing-months window).
    // Now we accept either a number or an options object with optional
    // { trendMonths, year, month } so the upload-trend section can show a
    // specific year (Jan–Dec) or a specific month within a year.
    const { trendMonths = 6, year = null, month = null } =
      typeof opts === 'number' ? { trendMonths: opts } : (opts || {});

    // Exclude archived (soft-deleted) documents from the usage report entirely
    // — Total, the status breakdown, and department/category counts all reflect
    // the live library only. Deleting a document is a soft-delete (status set to
    // 'archived'); a "usage" report about the current library shouldn't count
    // documents the user has deleted. Consistent with the Storage Usage report,
    // which already omits soft-deleted docs.
    const [totalDocs, activeDocs, expiredDocs] = await Promise.all([
      prisma.document.count({ where: { orgId, status: { not: DOCUMENT_STATUS.ARCHIVED } } }),
      prisma.document.count({ where: { orgId, status: DOCUMENT_STATUS.ACTIVE } }),
      prisma.document.count({ where: { orgId, status: DOCUMENT_STATUS.EXPIRED } }),
    ]);

    const byStatus = [
      { status: 'active', count: activeDocs },
      { status: 'expired', count: expiredDocs },
    ];

    const departments = await prisma.department.findMany({
      where: { orgId },
      include: {
        _count: {
          select: {
            documents: { where: { status: DOCUMENT_STATUS.ACTIVE } },
          },
        },
      },
    });
    const byDepartment = departments.map(d => ({ name: d.name, count: d._count.documents }));

    const categories = await prisma.category.findMany({
      where: { orgId },
      include: {
        _count: {
          select: {
            documents: { where: { status: DOCUMENT_STATUS.ACTIVE } },
          },
        },
      },
    });
    const byCategory = categories.map(c => ({ name: c.name, count: c._count.documents }));

    const uploadTrend = [];
    if (year) {
      // Specific calendar year (and optional single month).
      const startM = Number.isInteger(month) ? month - 1 : 0;
      const endM = Number.isInteger(month) ? month - 1 : 11;
      for (let m = startM; m <= endM; m++) {
        const start = new Date(year, m, 1, 0, 0, 0, 0);
        const end = new Date(year, m + 1, 1, 0, 0, 0, 0);
        const count = await prisma.document.count({
          where: { orgId, createdAt: { gte: start, lt: end } },
        });
        uploadTrend.push({
          month: start.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
          count,
        });
      }
    } else {
      // Trailing N months ending in the current month.
      for (let i = trendMonths - 1; i >= 0; i--) {
        const start = new Date();
        start.setMonth(start.getMonth() - i, 1);
        start.setHours(0, 0, 0, 0);
        const end = new Date(start);
        end.setMonth(end.getMonth() + 1);
        const count = await prisma.document.count({
          where: { orgId, createdAt: { gte: start, lt: end } },
        });
        uploadTrend.push({
          month: start.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
          count,
        });
      }
    }

    return {
      totalDocuments: totalDocs,
      activeDocuments: activeDocs,
      expiredDocuments: expiredDocs,
      byStatus,
      byDepartment,
      byCategory,
      uploadTrend,
    };
  }

  async getExpiryReport(orgId) {
    const now = new Date();

    // Use calendar-based boundaries for clarity
    // Start of today (midnight)
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // End of this week (next 7 days from today)
    const endOfWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

    // End of this month (last day of current calendar month, 23:59:59)
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

    // A document is EXPIRED only after its FULL expiry day. Expiry dates are
    // stored as the user's local midnight, so the doc expires 24h later. Using
    // this grace cutoff (instead of "< today" in server time) stops "expires
    // today" docs being counted as expired and keeps this card consistent with
    // the status badges and the Dashboard "Total Expired" card.
    const expiredCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const baseWhere = { orgId, status: { not: DOCUMENT_STATUS.ARCHIVED } };

    const [expired, expiringThisWeek, expiringThisMonth, allWithExpiry] = await Promise.all([
      // Expired: past the full expiry day (at/before the grace cutoff)
      prisma.document.count({ where: { ...baseWhere, expiryDate: { not: null, lte: expiredCutoff } } }),
      // Expiring This Week: not yet expired (includes "expires today") through 7 days
      prisma.document.count({ where: { ...baseWhere, expiryDate: { gt: expiredCutoff, lt: endOfWeek } } }),
      // Expiring This Month: from 7 days to end of calendar month (mutually exclusive)
      prisma.document.count({ where: { ...baseWhere, expiryDate: { gte: endOfWeek, lte: endOfMonth } } }),
      // All documents with expiry date set
      prisma.document.count({ where: { ...baseWhere, expiryDate: { not: null } } }),
    ]);

    // Up to Date: documents with expiry date after end of current month
    const upToDate = Math.max(0, allWithExpiry - expired - expiringThisWeek - expiringThisMonth);

    const expiringDocuments = await prisma.document.findMany({
      where: { ...baseWhere, expiryDate: { not: null } },
      orderBy: { expiryDate: 'asc' },
      include: {
        uploader: { select: { id: true, firstName: true, lastName: true } },
        department: { select: { name: true } },
        category: { select: { name: true } },
      },
    });

    const documents = expiringDocuments.map(doc => {
      const daysUntilExpiry = doc.expiryDate
        ? Math.ceil((doc.expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      return {
        id: doc.id, title: doc.title,
        department: doc.department?.name || null,
        category: doc.category?.name || null,
        expiryDate: doc.expiryDate, daysUntilExpiry,
        isRenewable: doc.isRenewable || false,
        uploadedBy: doc.uploader ? `${doc.uploader.firstName} ${doc.uploader.lastName}` : 'Unknown',
      };
    });

    return {
      summary: { expired, expiringThisWeek, expiringThisMonth, upToDate },
      documents,
    };
  }

  async getStorageUsageReport(orgId) {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { storageLimit: true, subscriptionPlan: true } });
    // Exclude archived (soft-deleted) documents so the report reflects what
    // the user considers "still in the system". Without this, deleting a
    // folder's contents left the file counts and byte totals unchanged — the
    // archived rows kept counting. Expired docs still count (they're not
    // deleted, just past their expiry date).
    const allDocs = await prisma.document.findMany({
      where: { orgId, status: { not: 'archived' } },
      select: {
        fileSize: true, fileType: true, departmentId: true, uploadedBy: true,
        category: { select: { name: true } },
      },
    });

    // Defensive: Prisma's Float can come back as a string-encoded number in
    // some MongoDB driver edge cases. Explicit Number() ensures arithmetic
    // works (otherwise `0 + "1234"` silently concatenates to `"01234"` and
    // all downstream sums break).
    const fileSize = (d) => Number(d.fileSize) || 0;

    const totalUsed = allDocs.reduce((sum, d) => sum + fileSize(d), 0);

    const departments = await prisma.department.findMany({ where: { orgId }, select: { id: true, name: true } });
    const byDepartment = departments.map(dept => {
      const deptDocs = allDocs.filter(d => d.departmentId === dept.id);
      return { name: dept.name, used: deptDocs.reduce((s, d) => s + fileSize(d), 0), count: deptDocs.length };
    });
    // Include unassigned documents
    const unassignedDocs = allDocs.filter(d => !d.departmentId);
    if (unassignedDocs.length > 0) {
      byDepartment.push({ name: 'Unassigned', used: unassignedDocs.reduce((s, d) => s + fileSize(d), 0), count: unassignedDocs.length });
    }

    const fileTypeMap = {};
    allDocs.forEach(doc => {
      const type = doc.fileType || 'unknown';
      if (!fileTypeMap[type]) fileTypeMap[type] = { used: 0, count: 0 };
      fileTypeMap[type].used += fileSize(doc);
      fileTypeMap[type].count += 1;
    });
    const byFileType = Object.entries(fileTypeMap).map(([type, data]) => ({ type, used: data.used, count: data.count }));

    const userMap = {};
    allDocs.forEach(doc => {
      if (!doc.uploadedBy) return;
      if (!userMap[doc.uploadedBy]) userMap[doc.uploadedBy] = { used: 0, count: 0, categories: new Set() };
      userMap[doc.uploadedBy].used += fileSize(doc);
      userMap[doc.uploadedBy].count += 1;
      // Collect the distinct document categories this user has uploaded so the
      // report can show a per-user Category column.
      if (doc.category?.name) userMap[doc.uploadedBy].categories.add(doc.category.name);
    });

    const topUserIds = Object.entries(userMap).sort((a, b) => b[1].used - a[1].used).slice(0, 10).map(([id]) => id);
    const topUsersData = await prisma.user.findMany({
      where: { id: { in: topUserIds } },
      select: { id: true, firstName: true, lastName: true, email: true, role: { select: { name: true } }, department: { select: { name: true } } },
    });

    const topUsers = topUserIds.map(id => {
      const user = topUsersData.find(u => u.id === id);
      return {
        id,
        name: user ? `${user.firstName} ${user.lastName}` : 'Unknown',
        email: user?.email || '',
        roleName: user?.role?.name || '-',
        departmentName: user?.department?.name || '-',
        categoryName: (userMap[id].categories && userMap[id].categories.size)
          ? Array.from(userMap[id].categories).join(', ')
          : '-',
        used: userMap[id].used,
        count: userMap[id].count,
      };
    });

    // null = unlimited (built-in enterprise OR any custom plan with unlimited
    // storage). Shared resolver keeps this consistent with Dashboard & Billing.
    const storageLimit = await planService.resolveStorageLimitBytes(
      org?.subscriptionPlan,
      org?.storageLimit,
    );

    return { totalUsed, storageLimit, byDepartment, byFileType, topUsers };
  }
}

export default new ReportService();
