import prisma from '../config/database.js';
import { paginate, formatPaginationResponse, formatExportDate } from '../utils/helpers.js';

// Read-side service for the Email Logs module. Lists every outbound email
// attempt (sent / skipped / failed) with stats, filters, and CSV export.
class EmailLogService {
  buildWhere({ search, status, category, startDate, endDate }) {
    const where = {};
    if (search) {
      where.OR = [
        { to: { contains: search, mode: 'insensitive' } },
        { subject: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (status) where.status = status;
    if (category) where.category = category;
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    return where;
  }

  async list({ page = 1, limit = 20, search, status, category, startDate, endDate } = {}) {
    const { skip, take } = paginate(page, limit);
    const where = this.buildWhere({ search, status, category, startDate, endDate });
    const [logs, total] = await Promise.all([
      prisma.emailLog.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      prisma.emailLog.count({ where }),
    ]);
    return formatPaginationResponse(logs, total, page, limit);
  }

  // 24-hour summary cards: total / sent / skipped / failed.
  async stats() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const where = { createdAt: { gte: since } };
    const [total, sent, skipped, failed] = await Promise.all([
      prisma.emailLog.count({ where }),
      prisma.emailLog.count({ where: { ...where, status: 'sent' } }),
      prisma.emailLog.count({ where: { ...where, status: 'skipped' } }),
      prisma.emailLog.count({ where: { ...where, status: 'failed' } }),
    ]);
    return { total, sent, skipped, failed };
  }

  // Distinct categories for the filter dropdown.
  async categories() {
    const rows = await prisma.emailLog.findMany({
      distinct: ['category'],
      select: { category: true },
      orderBy: { category: 'asc' },
    });
    return rows.map((r) => r.category).filter(Boolean);
  }

  // Flat rows for CSV export (respects the same filters, no pagination).
  async exportRows(filters = {}) {
    const where = this.buildWhere(filters);
    const logs = await prisma.emailLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 10000 });
    return logs.map((l) => ({
      date: formatExportDate(l.createdAt, filters.tz),
      to: l.to,
      subject: l.subject,
      category: l.category,
      status: l.status,
      organisation: l.orgName || '',
      error: l.error || '',
    }));
  }
}

export default new EmailLogService();
