import prisma from '../config/database.js';
import emailService from './email.service.js';
import { ROLES } from '../utils/constants.js';

// Emails dormant users (and optionally escalates to the org's super admin) when
// they have login access but haven't logged in for a while. Both timers reset
// automatically the next time the user logs in (a fresh lastLogin pushes them
// back under the threshold, and any new dormancy spell uses a new spellKey).

const DAY = 86400000;

// A stable key for the current dormancy spell, derived from lastLogin so that
// logging in (new lastLogin) starts a brand-new spell and re-enables reminders.
const spellKeyFor = (user) => {
  const t = user.lastLogin ? new Date(user.lastLogin).getTime() : 0;
  return `since-${t}`;
};

const shell = (title, lines) => `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
    <div style="background:#1890ff;color:#fff;padding:18px;text-align:center;">
      <h2 style="margin:0;font-size:18px;">${title}</h2>
    </div>
    <div style="padding:24px;background:#f9f9f9;color:#595959;font-size:14px;">
      ${lines.map((l) => `<p style="margin:0 0 10px;">${l}</p>`).join('')}
    </div>
    <p style="color:#bfbfbf;font-size:11px;text-align:center;margin-top:12px;">Dizola ODMS</p>
  </div>`;

class InactivityReminderService {
  async getRecord() {
    let rec = await prisma.inactivityReminderConfig.findFirst();
    if (!rec) rec = await prisma.inactivityReminderConfig.create({ data: {} });
    return rec;
  }

  async getSettings() {
    const rec = await this.getRecord();
    return {
      enabled: rec.enabled,
      userAfterDays: rec.userAfterDays,
      notifyAdmin: rec.notifyAdmin,
      adminAfterDays: rec.adminAfterDays,
      sendHour: rec.sendHour,
      sendMinute: rec.sendMinute ?? 0,
      timezone: rec.timezone,
      lastRunKey: rec.lastRunKey,
    };
  }

  async updateSettings(data = {}, userId) {
    const rec = await this.getRecord();
    const userAfter =
      data.userAfterDays != null ? Math.max(1, parseInt(data.userAfterDays, 10)) : rec.userAfterDays;
    let adminAfter =
      data.adminAfterDays != null ? parseInt(data.adminAfterDays, 10) : rec.adminAfterDays;
    // Admin escalation must be >= the user-reminder threshold.
    if (adminAfter < userAfter) adminAfter = userAfter;

    await prisma.inactivityReminderConfig.update({
      where: { id: rec.id },
      data: {
        enabled: data.enabled ?? rec.enabled,
        userAfterDays: userAfter,
        notifyAdmin: data.notifyAdmin ?? rec.notifyAdmin,
        adminAfterDays: adminAfter,
        sendHour: data.sendHour != null ? parseInt(data.sendHour, 10) : rec.sendHour,
        sendMinute: data.sendMinute != null ? parseInt(data.sendMinute, 10) : rec.sendMinute,
        timezone: data.timezone ?? rec.timezone,
        updatedBy: userId || null,
      },
    });
    return this.getSettings();
  }

  async alreadySent(userId, stage, spellKey) {
    const row = await prisma.inactivityReminderLog.findUnique({
      where: { userId_stage_spellKey: { userId, stage, spellKey } },
    });
    return !!row;
  }

  async markSent(userId, stage, spellKey) {
    await prisma.inactivityReminderLog
      .create({ data: { userId, stage, spellKey } })
      .catch(() => {});
  }

  // Resolve the super admin(s) for a user's organisation (the "org's Super
  // Admin"). Falls back to org_admins if no super_admin is scoped to the org.
  async getOrgAdmins(orgId) {
    const admins = await prisma.user.findMany({
      where: {
        orgId,
        status: 'active',
        role: { name: { in: [ROLES.SUPER_ADMIN, ROLES.ORG_ADMIN] } },
      },
      select: { email: true },
    });
    return admins.map((a) => a.email).filter(Boolean);
  }

  // Main routine. `force` ignores the enabled flag (used by "Send now").
  async run({ force = false, now = new Date() } = {}) {
    const rec = await this.getRecord();
    if (!force && !rec.enabled) return { skipped: 'disabled' };

    const userCutoff = new Date(now.getTime() - rec.userAfterDays * DAY);
    const adminCutoff = new Date(now.getTime() - rec.adminAfterDays * DAY);

    // Candidates: active users who can log in but have been quiet past the user
    // threshold. Exclude super admins (we don't nag the platform owners).
    const users = await prisma.user.findMany({
      where: {
        status: 'active',
        lastLogin: { not: null, lte: userCutoff },
        role: { name: { not: ROLES.SUPER_ADMIN } },
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        orgId: true,
        lastLogin: true,
        organization: { select: { name: true, isActive: true } },
      },
    });

    let userEmails = 0;
    let adminEmails = 0;

    for (const u of users) {
      if (u.organization && u.organization.isActive === false) continue; // skip suspended orgs
      const spellKey = spellKeyFor(u);
      const daysInactive = Math.floor((now - new Date(u.lastLogin)) / DAY);

      // ── Stage 1: nudge the user (once per spell) ──
      if (!(await this.alreadySent(u.id, 'user', spellKey))) {
        const ok = await this.#send(
          u.email,
          'We miss you — log back in to Dizola',
          shell('Haven’t seen you in a while', [
            `Hi ${u.firstName || ''},`,
            `You haven't logged in to <strong>${u.organization?.name || 'your workspace'}</strong> for <strong>${daysInactive} days</strong>.`,
            `Log back in to stay on top of your documents, approvals, and signatures.`,
          ]),
        );
        if (ok) { await this.markSent(u.id, 'user', spellKey); userEmails += 1; }
      }

      // ── Stage 2: escalate to admin (once per spell), only past adminAfterDays ──
      if (rec.notifyAdmin && new Date(u.lastLogin) <= adminCutoff) {
        if (!(await this.alreadySent(u.id, 'admin', spellKey))) {
          const recipients = await this.getOrgAdmins(u.orgId);
          let anySent = false;
          for (const to of recipients) {
            const ok = await this.#send(
              to,
              `Inactive user alert: ${u.firstName || u.email}`,
              shell('A user has been inactive', [
                `<strong>${u.firstName || ''} (${u.email})</strong> in ${u.organization?.name || 'your organisation'} hasn't logged in for <strong>${daysInactive} days</strong>.`,
                `They were nudged after ${rec.userAfterDays} days and remain inactive.`,
                `You may want to follow up or review their access.`,
              ]),
            );
            anySent = anySent || ok;
          }
          if (anySent) { await this.markSent(u.id, 'admin', spellKey); adminEmails += 1; }
        }
      }
    }

    await prisma.inactivityReminderConfig.update({
      where: { id: rec.id },
      data: { lastRunKey: this.#dayKey(now) },
    });
    return { candidates: users.length, userEmails, adminEmails };
  }

  async #send(to, subject, html) {
    if (!to) return false;
    await emailService.sendEmail({ to, subject, html });
    return true;
  }

  #dayKey(now) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  // Daily cron gate: fire once per day at the configured time/timezone.
  async shouldRunNow(now = new Date()) {
    const rec = await this.getRecord();
    if (!rec.enabled) return false;
    const tz = rec.timezone || 'Asia/Kolkata';
    const localHour = Number(
      new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: tz }).format(now),
    );
    const localMinute = Number(
      new Intl.DateTimeFormat('en-US', { minute: 'numeric', timeZone: tz }).format(now),
    );
    if (localHour !== rec.sendHour) return false;
    if (localMinute !== (rec.sendMinute || 0)) return false;
    if (rec.lastRunKey === this.#dayKey(now)) return false;
    return true;
  }
}

export default new InactivityReminderService();
