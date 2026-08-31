import prisma from '../config/database.js';

// Builds software-usage reports (per-company and consolidated) and renders them
// as HTML email bodies. Metrics are derived from the AuditLog plus User/Document
// counts: total actions, logins, uploads, downloads, views, new users, and
// current storage used.

// ─── Period helpers ─────────────────────────────────────────────────────────

// Returns { start, end, label } for the given frequency relative to `now`.
export const getPeriod = (frequency, now = new Date()) => {
  const end = new Date(now);
  const start = new Date(now);
  if (frequency === 'daily') {
    start.setDate(start.getDate() - 1);
    return { start, end, label: 'last 24 hours' };
  }
  if (frequency === 'monthly') {
    start.setDate(start.getDate() - 30);
    return { start, end, label: 'last 30 days' };
  }
  // weekly (default)
  start.setDate(start.getDate() - 7);
  return { start, end, label: 'last 7 days' };
};

const bytesToReadable = (bytes) => {
  if (!bytes) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${u[i]}`;
};

// Count audit events for an org (or all orgs when orgId is null) in a window,
// grouped into the metrics we report on.
const collectMetrics = async ({ orgId, start, end }) => {
  const where = { createdAt: { gte: start, lte: end } };
  if (orgId) where.orgId = orgId;

  const [logs, newUsers, storageAgg] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      select: { action: true, userId: true },
    }),
    prisma.user.count({
      where: { createdAt: { gte: start, lte: end }, ...(orgId ? { orgId } : {}) },
    }),
    prisma.document.aggregate({
      where: { fileSize: { gt: 0 }, ...(orgId ? { orgId } : {}) },
      _sum: { fileSize: true },
    }),
  ]);

  const norm = (a) => (a || '').toLowerCase();
  const isAction = (a, ...names) => names.includes(norm(a));

  const activeUsers = new Set();
  let totalActions = 0;
  let logins = 0;
  let uploads = 0;
  let downloads = 0;
  let views = 0;

  for (const l of logs) {
    totalActions += 1;
    if (l.userId) activeUsers.add(l.userId);
    if (isAction(l.action, 'login')) logins += 1;
    else if (isAction(l.action, 'upload', 'create')) uploads += 1;
    else if (isAction(l.action, 'download')) downloads += 1;
    else if (isAction(l.action, 'view')) views += 1;
  }

  return {
    totalActions,
    activeUsers: activeUsers.size,
    logins,
    uploads,
    downloads,
    views,
    newUsers,
    storageUsed: storageAgg._sum.fileSize || 0,
  };
};

const hasActivity = (m) => m.totalActions > 0 || m.newUsers > 0;

// ─── HTML rendering ──────────────────────────────────────────────────────────

const metricRows = (m) => `
  ${row('Total actions', m.totalActions)}
  ${row('Active users', m.activeUsers)}
  ${row('Logins', m.logins)}
  ${row('Documents uploaded', m.uploads)}
  ${row('Documents downloaded', m.downloads)}
  ${row('Documents viewed', m.views)}
  ${row('New users', m.newUsers)}
  ${row('Storage used', bytesToReadable(m.storageUsed))}
`;

const row = (label, value) => `
  <tr>
    <td style="padding:8px 12px;border-bottom:1px solid #eee;color:#595959;">${label}</td>
    <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;font-weight:600;color:#262626;">${value}</td>
  </tr>`;

const shell = (title, subtitle, inner) => `
  <style>
    /* Mobile: tighten spacing + fonts, and let wide tables scroll rather than
       squish. Inline styles remain the fallback for clients that strip <style>. */
    @media only screen and (max-width:600px) {
      .report-header { padding:16px 12px !important; }
      .report-title  { font-size:17px !important; }
      .report-body   { padding:14px !important; }
      .report-table td, .report-table th { padding:7px 8px !important; font-size:12px !important; }
    }
    .report-scroll { overflow-x:auto; -webkit-overflow-scrolling:touch; }
  </style>
  <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;">
    <div class="report-header" style="background:#1890ff;color:#fff;padding:20px;text-align:center;">
      <h1 class="report-title" style="margin:0;font-size:20px;">${title}</h1>
      <p style="margin:6px 0 0;opacity:.9;font-size:13px;">${subtitle}</p>
    </div>
    <div class="report-body" style="padding:24px;background:#f9f9f9;">${inner}</div>
    <p style="color:#bfbfbf;font-size:11px;text-align:center;margin-top:16px;">
      Automated usage report · Dizola ODMS
    </p>
  </div>`;

const metricsTable = (m) =>
  `<table class="report-table" style="width:100%;border-collapse:collapse;background:#fff;border-radius:8px;overflow:hidden;">${metricRows(m)}</table>`;

class UsageReportService {
  // One company's own activity.
  async buildOrgReport(org, frequency, now = new Date()) {
    const { start, end, label } = getPeriod(frequency, now);
    const metrics = await collectMetrics({ orgId: org.id, start, end });
    if (!hasActivity(metrics)) return null; // "no activity, no email"
    const subtitle = `${org.name} · ${label} (${start.toLocaleDateString()} – ${end.toLocaleDateString()})`;
    return {
      subject: `Usage report — ${org.name} (${label})`,
      html: shell('Organisation Usage Report', subtitle, metricsTable(metrics)),
      metrics,
    };
  }

  // All companies combined, with a per-company breakdown table for the master.
  async buildConsolidatedReport(frequency, now = new Date()) {
    const { start, end, label } = getPeriod(frequency, now);
    const orgs = await prisma.organization.findMany({
      where: { isActive: true },
      select: { id: true, name: true, slug: true },
    });

    const totals = await collectMetrics({ orgId: null, start, end });
    if (!hasActivity(totals)) return null;

    const perOrg = [];
    for (const o of orgs) {
      const m = await collectMetrics({ orgId: o.id, start, end });
      if (hasActivity(m)) perOrg.push({ org: o, m });
    }
    perOrg.sort((a, b) => b.m.totalActions - a.m.totalActions);

    const breakdown = `
      <h3 style="color:#262626;margin:20px 0 8px;">Per-company breakdown</h3>
      <div class="report-scroll">
      <table class="report-table" style="width:100%;border-collapse:collapse;background:#fff;border-radius:8px;overflow:hidden;font-size:13px;min-width:460px;">
        <tr style="background:#f0f5ff;">
          <th style="padding:8px 12px;text-align:left;color:#1890ff;">Company</th>
          <th style="padding:8px 12px;text-align:right;color:#1890ff;white-space:nowrap;">Actions</th>
          <th style="padding:8px 12px;text-align:right;color:#1890ff;white-space:nowrap;">Active</th>
          <th style="padding:8px 12px;text-align:right;color:#1890ff;white-space:nowrap;">Uploads</th>
          <th style="padding:8px 12px;text-align:right;color:#1890ff;white-space:nowrap;">New</th>
        </tr>
        ${perOrg
          .map(
            ({ org, m }) => `
          <tr>
            <td style="padding:8px 12px;border-bottom:1px solid #eee;">${org.name}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${m.totalActions}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${m.activeUsers}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${m.uploads}</td>
            <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;white-space:nowrap;">${m.newUsers}</td>
          </tr>`,
          )
          .join('')}
      </table>
      </div>`;

    const subtitle = `All organisations · ${label} (${start.toLocaleDateString()} – ${end.toLocaleDateString()})`;
    const inner = `
      <h3 style="color:#262626;margin:0 0 8px;">Platform totals</h3>
      ${metricsTable(totals)}
      ${perOrg.length ? breakdown : ''}`;

    return {
      subject: `Consolidated usage report — all organisations (${label})`,
      html: shell('Consolidated Usage Report', subtitle, inner),
      totals,
    };
  }
}

export default new UsageReportService();
