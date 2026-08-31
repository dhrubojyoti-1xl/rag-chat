import prisma from '../config/database.js';
import emailService from './email.service.js';

// Sends recurring reminder emails to the ROLE OWNER (the specifically assigned
// user) for activities sitting unactioned in their queue. Unlike one-shot
// notifications, these keep firing once per period until the item is acted on,
// then auto-stop (no new reminder rows are created once it leaves "pending").

const periodKey = (frequency, now) => {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  if (frequency === 'weekly') {
    const oneJan = new Date(y, 0, 1);
    const week = Math.ceil(((now - oneJan) / 86400000 + oneJan.getDay() + 1) / 7);
    return `${y}-W${week}`;
  }
  return `${y}-${m}-${d}`;
};

const emailShell = (title, lines, ctaNote) => `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
    <div style="background:#1890ff;color:#fff;padding:18px;text-align:center;">
      <h2 style="margin:0;font-size:18px;">${title}</h2>
    </div>
    <div style="padding:24px;background:#f9f9f9;color:#595959;font-size:14px;">
      ${lines.map((l) => `<p style="margin:0 0 10px;">${l}</p>`).join('')}
      <p style="margin-top:16px;color:#8c8c8c;font-size:12px;">${ctaNote}</p>
    </div>
    <p style="color:#bfbfbf;font-size:11px;text-align:center;margin-top:12px;">
      Activity reminder · Dizola ODMS
    </p>
  </div>`;

class ActivityReminderService {
  // Has this exact item already been reminded this period? (de-dupe + auto-stop)
  async alreadyReminded(activityType, entityId, key) {
    const row = await prisma.activityReminderLog.findUnique({
      where: { activityType_entityId_periodKey: { activityType, entityId, periodKey: key } },
    });
    return !!row;
  }

  async markReminded(activityType, entityId, recipientId, key) {
    await prisma.activityReminderLog
      .create({ data: { activityType, entityId, recipientId, periodKey: key } })
      .catch(() => {}); // unique conflict = already logged this period
  }

  async send(to, subject, html) {
    if (!to) return false;
    await emailService.sendEmail({ to, subject, html });
    return true;
  }

  // ── Signature requests still pending past the inactivity threshold ──
  async remindSignatures(cutoff, key, force = false) {
    const items = await prisma.signatureRequest.findMany({
      where: { status: 'pending', createdAt: { lte: cutoff } },
      include: {
        signer: { select: { email: true, firstName: true } },
        document: { select: { title: true } },
      },
    });
    let sent = 0;
    for (const it of items) {
      if (!force && await this.alreadyReminded('signature', it.id, key)) continue;
      const ok = await this.send(
        it.signer?.email,
        `Reminder: signature requested on "${it.document?.title || 'a document'}"`,
        emailShell('Pending signature', [
          `Hi ${it.signer?.firstName || ''},`,
          `You have a pending signature request on <strong>${it.document?.title || 'a document'}</strong> that hasn't been actioned yet.`,
          `Please sign or decline it at your earliest convenience.`,
        ], 'You will keep receiving this reminder until you act on it.'),
      );
      if (ok) { await this.markReminded('signature', it.id, it.signerUserId, key); sent += 1; }
    }
    return sent;
  }

  // ── Approval steps still pending for the current step's approver ──
  async remindApprovals(cutoff, key, force = false) {
    // ApprovalWorkflow has no `initiatedAt`/`currentStep` — it uses `createdAt`,
    // and the "current" step is the lowest stepOrder still pending.
    const workflows = await prisma.approvalWorkflow.findMany({
      where: { status: 'pending', createdAt: { lte: cutoff } },
      include: {
        steps: { include: { approver: { select: { email: true, firstName: true } } } },
        document: { select: { title: true } },
      },
    });
    let sent = 0;
    for (const wf of workflows) {
      // Current step = earliest (lowest stepOrder) step still pending.
      const step = (wf.steps || [])
        .filter((s) => s.status === 'pending')
        .sort((a, b) => (a.stepOrder ?? 0) - (b.stepOrder ?? 0))[0];
      if (!step) continue;
      if (!force && await this.alreadyReminded('approval', step.id, key)) continue;
      const ok = await this.send(
        step.approver?.email,
        `Reminder: approval needed on "${wf.document?.title || 'a document'}"`,
        emailShell('Pending approval', [
          `Hi ${step.approver?.firstName || ''},`,
          `A document approval is waiting for you: <strong>${wf.document?.title || 'a document'}</strong> (step ${step.stepOrder ?? ''}).`,
          `Please review and approve or reject it.`,
        ], 'You will keep receiving this reminder until you act on it.'),
      );
      if (ok) { await this.markReminded('approval', step.id, step.approverId, key); sent += 1; }
    }
    return sent;
  }

  // ── Documents approaching expiry (owner = uploader) ──
  async remindExpiry(now, key, force = false) {
    const items = await prisma.document.findMany({
      where: {
        status: 'active',
        expiryDate: { not: null, gte: now },
      },
      include: { uploader: { select: { email: true, firstName: true } } },
    });
    let sent = 0;
    for (const doc of items) {
      const daysLeft = Math.ceil((new Date(doc.expiryDate) - now) / 86400000);
      const threshold = doc.reminderDaysBefore || 30;
      if (daysLeft > threshold) continue; // not in the reminder window yet
      if (!force && await this.alreadyReminded('expiry', doc.id, key)) continue;
      const ok = await this.send(
        doc.uploader?.email,
        `Reminder: "${doc.title}" expires in ${daysLeft} day(s)`,
        emailShell('Document expiring soon', [
          `Hi ${doc.uploader?.firstName || ''},`,
          `Your document <strong>${doc.title}</strong> expires in <strong>${daysLeft} day(s)</strong> (on ${new Date(doc.expiryDate).toLocaleDateString()}).`,
          `Please renew or update it before it lapses.`,
        ], 'You will keep receiving this reminder until the document is renewed.'),
      );
      if (ok) { await this.markReminded('expiry', doc.id, doc.uploadedBy, key); sent += 1; }
    }
    return sent;
  }

  // Build + send all enabled reminder types. `force` (manual "Send now") ignores
  // the enabled flag, the inactivity threshold, and the once-per-period de-dupe,
  // so it reminds every currently-pending item immediately.
  async run({ force = false, now = new Date() } = {}) {
    const rec = await this.getRecord();
    if (!force && !rec.enabled) return { skipped: 'disabled' };

    const key = periodKey(rec.frequency || 'daily', now);
    // A manual "Send now" (force) reminds every currently-pending item right now,
    // ignoring BOTH the inactivity threshold (firstReminderAfterDays) and the
    // once-per-period de-dupe — that's the whole point of the button. The
    // scheduled run keeps both guards: it only nudges items idle past the
    // threshold, and only once per period.
    const cutoff = force
      ? now
      : new Date(now.getTime() - (rec.firstReminderAfterDays || 2) * 86400000);

    const result = { signatures: 0, approvals: 0, expiry: 0 };
    if (rec.remindSignatures) result.signatures = await this.remindSignatures(cutoff, key, force);
    if (rec.remindApprovals) result.approvals = await this.remindApprovals(cutoff, key, force);
    if (rec.remindExpiry) result.expiry = await this.remindExpiry(now, key, force);

    await prisma.activityReminderConfig.update({
      where: { id: rec.id },
      data: { lastRunKey: key },
    });
    return result;
  }

  // ── Config CRUD ──
  async getRecord() {
    let rec = await prisma.activityReminderConfig.findFirst();
    if (!rec) rec = await prisma.activityReminderConfig.create({ data: {} });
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
      firstReminderAfterDays: rec.firstReminderAfterDays,
      remindSignatures: rec.remindSignatures,
      remindApprovals: rec.remindApprovals,
      remindExpiry: rec.remindExpiry,
      lastRunKey: rec.lastRunKey,
    };
  }

  async updateSettings(data = {}, userId) {
    const rec = await this.getRecord();
    await prisma.activityReminderConfig.update({
      where: { id: rec.id },
      data: {
        enabled: data.enabled ?? rec.enabled,
        frequency: data.frequency ?? rec.frequency,
        sendHour: data.sendHour != null ? parseInt(data.sendHour, 10) : rec.sendHour,
        sendMinute: data.sendMinute != null ? parseInt(data.sendMinute, 10) : rec.sendMinute,
        timezone: data.timezone ?? rec.timezone,
        firstReminderAfterDays:
          data.firstReminderAfterDays != null
            ? parseInt(data.firstReminderAfterDays, 10)
            : rec.firstReminderAfterDays,
        remindSignatures: data.remindSignatures ?? rec.remindSignatures,
        remindApprovals: data.remindApprovals ?? rec.remindApprovals,
        remindExpiry: data.remindExpiry ?? rec.remindExpiry,
        updatedBy: userId || null,
      },
    });
    return this.getSettings();
  }

  // Should the per-minute cron fire now? (matches send time + frequency + tz, once per period)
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
    if (rec.frequency === 'weekly') {
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: tz }).format(now);
      if (weekday !== 'Mon') return false;
    }
    if (rec.lastRunKey === periodKey(rec.frequency, now)) return false;
    return true;
  }
}

export default new ActivityReminderService();
