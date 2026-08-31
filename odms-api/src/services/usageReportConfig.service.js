import prisma from '../config/database.js';
import emailService from './email.service.js';
import usageReportService from './usageReport.service.js';
import { ROLES } from '../utils/constants.js';

// Master-admin managed config for the scheduled usage-report emails, plus the
// dispatch routine that actually builds and sends them.
class UsageReportConfigService {
  async getRecord() {
    let rec = await prisma.usageReportConfig.findFirst();
    if (!rec) rec = await prisma.usageReportConfig.create({ data: {} });
    return rec;
  }

  async getSettings() {
    const rec = await this.getRecord();
    return {
      enabled: rec.enabled,
      frequency: rec.frequency,
      sendHour: rec.sendHour,
      sendMinute: rec.sendMinute ?? 0,
      timezone: rec.timezone,
      sendPerCompany: rec.sendPerCompany,
      sendConsolidated: rec.sendConsolidated,
      extraRecipients: rec.extraRecipients || [],
      lastSentAt: rec.lastSentAt,
    };
  }

  async updateSettings(data = {}, userId) {
    const rec = await this.getRecord();
    const recipients = Array.isArray(data.extraRecipients)
      ? data.extraRecipients
          .map((e) => String(e || '').trim().toLowerCase())
          .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
      : rec.extraRecipients;

    await prisma.usageReportConfig.update({
      where: { id: rec.id },
      data: {
        enabled: data.enabled ?? rec.enabled,
        frequency: data.frequency ?? rec.frequency,
        sendHour: data.sendHour != null ? parseInt(data.sendHour, 10) : rec.sendHour,
        sendMinute: data.sendMinute != null ? parseInt(data.sendMinute, 10) : rec.sendMinute,
        timezone: data.timezone ?? rec.timezone,
        sendPerCompany: data.sendPerCompany ?? rec.sendPerCompany,
        sendConsolidated: data.sendConsolidated ?? rec.sendConsolidated,
        extraRecipients: recipients,
        updatedBy: userId || null,
      },
    });
    return this.getSettings();
  }

  // Resolve the admin recipients for one org (its admins' emails).
  async getOrgRecipients(orgId) {
    const admins = await prisma.user.findMany({
      where: { orgId, status: 'active', role: { name: { in: [ROLES.ORG_ADMIN] } } },
      select: { email: true },
    });
    return admins.map((a) => a.email).filter(Boolean);
  }

  // The consolidated recipients: every active super admin + configured extras.
  async getConsolidatedRecipients(rec) {
    const supers = await prisma.user.findMany({
      where: { status: 'active', role: { name: ROLES.SUPER_ADMIN } },
      select: { email: true },
    });
    const set = new Set(
      [...supers.map((s) => s.email), ...(rec.extraRecipients || [])]
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean),
    );
    return [...set];
  }

  // Build + send everything according to the current config. `force` ignores the
  // enabled flag and de-dupe guard (used by the "Send now" button).
  async run({ force = false, now = new Date() } = {}) {
    const rec = await this.getRecord();
    if (!force && !rec.enabled) return { skipped: 'disabled' };

    const frequency = rec.frequency || 'weekly';
    let perCompanySent = 0;
    let consolidatedSent = 0;

    // ── Per-company reports ──
    if (rec.sendPerCompany) {
      const orgs = await prisma.organization.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true },
      });
      for (const org of orgs) {
        const report = await usageReportService.buildOrgReport(org, frequency, now);
        if (!report) continue; // no activity → no email
        const recipients = await this.getOrgRecipients(org.id);
        if (!recipients.length) continue;
        for (const to of recipients) {
          await emailService.sendEmail({ to, subject: report.subject, html: report.html });
        }
        perCompanySent += 1;
      }
    }

    // ── Consolidated report (master admin + extra recipients) ──
    if (rec.sendConsolidated) {
      const report = await usageReportService.buildConsolidatedReport(frequency, now);
      if (report) {
        const recipients = await this.getConsolidatedRecipients(rec);
        for (const to of recipients) {
          await emailService.sendEmail({ to, subject: report.subject, html: report.html });
        }
        if (recipients.length) consolidatedSent += 1;
      }
    }

    await prisma.usageReportConfig.update({
      where: { id: rec.id },
      data: { lastSentAt: new Date(), lastRunKey: this.runKey(frequency, now) },
    });

    return { perCompanySent, consolidatedSent };
  }

  // Stable key per period so the scheduler never double-sends.
  runKey(frequency, now) {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    if (frequency === 'monthly') return `${y}-${m}`;
    if (frequency === 'weekly') {
      const oneJan = new Date(y, 0, 1);
      const week = Math.ceil(((now - oneJan) / 86400000 + oneJan.getDay() + 1) / 7);
      return `${y}-W${week}`;
    }
    return `${y}-${m}-${d}`;
  }

  // Decide whether the scheduler should fire right now (called every minute).
  async shouldRunNow(now = new Date()) {
    const rec = await this.getRecord();
    if (!rec.enabled) return false;

    // Compare against the configured timezone's local hour AND minute.
    const tz = rec.timezone || 'Asia/Kolkata';
    const localHour = Number(
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: tz }).format(now),
    );
    const localMinute = Number(
      new Intl.DateTimeFormat('en-US', { minute: 'numeric', timeZone: tz }).format(now),
    );
    if (localHour !== rec.sendHour) return false;
    if (localMinute !== (rec.sendMinute || 0)) return false;

    // Weekly → only Mondays; Monthly → only the 1st (in the configured tz).
    const parts = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      day: 'numeric',
      timeZone: rec.timezone || 'Asia/Kolkata',
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value;
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    if (rec.frequency === 'weekly' && weekday !== 'Mon') return false;
    if (rec.frequency === 'monthly' && day !== 1) return false;

    // De-dupe: already sent for this period?
    if (rec.lastRunKey === this.runKey(rec.frequency, now)) return false;
    return true;
  }
}

export default new UsageReportConfigService();
