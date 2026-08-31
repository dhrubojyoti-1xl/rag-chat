import nodemailer from "nodemailer";
import config from "../config/index.js";
import prisma from "../config/database.js";
import { getSystemSettings } from "../utils/systemSettings.js";
import smtpService from "./smtp.service.js";

// Timestamps in outbound emails are rendered in the platform's operating
// timezone (India / IST) rather than the server's UTC clock — otherwise an
// action performed at 12:32 PM IST would show as "7:02 AM" to the recipient.
// Matches the default timezone used across the reminder/usage schedulers.
const EMAIL_TIMEZONE = 'Asia/Kolkata';

// Record every outbound email attempt for the Email Logs module. Fire-and-forget
// so logging never blocks or breaks the send flow. Guarded with optional chaining
// so a stale/regenerating Prisma client (emailLog undefined) can never throw
// synchronously and break the calling flow (e.g. org registration).
const logEmail = (data) => {
  try {
    prisma.emailLog?.create?.({ data })?.catch?.(() => {});
  } catch {
    /* never let logging break the send flow */
  }
};

class EmailService {
  constructor() {
    this.transporter = null;
    this._activeCfg = null;
  }

  // Called by smtpService after the master admin saves new settings, so the
  // next email rebuilds the transporter from the updated config.
  resetTransporter() {
    this.transporter = null;
    this._activeCfg = null;
  }

  async getTransporter() {
    if (!this.transporter) {
      const cfg = await smtpService.getActiveConfig();
      this._activeCfg = cfg;
      this.transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: !!cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
      });
    }
    return this.transporter;
  }

  async getPlatformInfo() {
    const settings = await getSystemSettings();
    // console.log(settings, ">>>>>>>>>>>>>>settings");
    return {
      platformName: settings.platformName || config.email.fromName || "Dizola",
      supportEmail:
        settings.supportEmail || config.email.fromEmail || "support@odms.io",
    };
  }

  /**
   * Wrap an email HTML fragment in a full document that LOCKS the colour scheme
   * to light, so every client (Apple Mail, Outlook, Gmail) renders the exact
   * designed colours in BOTH dark and light mode instead of auto-re-tinting them
   * (which turned the gold maintenance header brown and dimmed the white heading
   * text in iOS dark mode). Trade-off: dark-mode users see the light design —
   * but it is consistent on every device, which is the goal.
   */
  _wrapEmailHtml(html) {
    // Single "Sent on <date/time>" stamp injected into EVERY outgoing email —
    // every send passes through this wrapper, so putting it here covers all
    // templates uniformly (rather than editing each one). IST, matching the
    // format the transactional templates already use, e.g. the password-changed
    // "Date:" line.
    const sentAt = new Date().toLocaleString("en-US", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: EMAIL_TIMEZONE,
    });
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <style>
    :root { color-scheme: light only; supported-color-schemes: light; }
    body { margin: 0; padding: 0; background: #f5f5f5; }
  </style>
</head>
<body>
${html}
<div style="text-align:center; font-family:Arial,Helvetica,sans-serif; font-size:11px; color:#9ca3af; padding:12px 8px;">
  Sent on ${sentAt} IST
</div>
</body>
</html>`;
  }

  async sendEmail({ to, subject, html, category = "General", orgId, orgName }) {
    // Lock the email to the light colour scheme so it looks identical in dark
    // and light mode on every device (see _wrapEmailHtml).
    html = this._wrapEmailHtml(html);
    const cfg = this._activeCfg || {};
    // Shared fields stored on every log row so the preview modal can render the
    // full email (sender, body, context) regardless of outcome.
    let from = null;
    try {
      const transporter = await this.getTransporter();
      const activeCfg = this._activeCfg || {};
      // If no SMTP host is configured at all, record a "skipped" log instead of
      // attempting (mirrors the screenshot's "skipped (SMTP not configured)").
      if (!activeCfg.host) {
        logEmail({
          to,
          subject,
          category,
          status: "skipped",
          error: "SMTP not configured",
          orgId,
          orgName,
          source: activeCfg.source,
          body: html,
          context: { smtpSource: activeCfg.source || null },
        });
        console.warn(`Email skipped (no SMTP host) to ${to}: ${subject}`);
        return;
      }
      const { platformName } = await this.getPlatformInfo();
      // Sender name follows the active SMTP source, which is ".env first":
      //   • No panel override  → activeCfg.fromName is the .env SMTP_FROM_NAME
      //   • Admin enabled panel → activeCfg.fromName is the panel's "From Name"
      // Only if neither provides a name do we fall back to the platform name,
      // then the hard default. This keeps email branding tied to the SMTP that
      // is actually sending, so updating .env (or the panel when .env SMTP is
      // blocked) is all that's needed to change the sender name.
      const fromName = activeCfg.fromName || platformName || "Dizola";
      // Resolve a NON-EMPTY sender address. A blank from-address makes nodemailer
      // send "MAIL FROM:<>" which Brevo rejects with "501 ... expecting MAIL arg
      // syntax of FROM:<address>". Fall back through every available address so
      // this can never break, even if config loaded before .env was ready.
      const fromEmail =
        activeCfg.fromEmail ||
        config.email.fromEmail ||
        activeCfg.user ||
        config.email.user;
      if (!fromEmail) {
        logEmail({
          to,
          subject,
          category,
          status: "failed",
          error: "No sender (from) email configured",
          orgId,
          orgName,
          source: activeCfg.source,
          body: html,
          context: { smtpSource: activeCfg.source || null },
        });
        console.error(`Email not sent (no from-address) to ${to}: ${subject}`);
        return;
      }
      from = `"${fromName}" <${fromEmail}>`;
      const info = await transporter.sendMail({
        from,
        // Explicit envelope sender guarantees a valid SMTP MAIL FROM command.
        envelope: { from: fromEmail, to },
        to,
        subject,
        html,
      });
      console.log(`Email sent to ${to}: ${subject}`);
      logEmail({
        to,
        subject,
        category,
        status: "sent",
        orgId,
        orgName,
        source: activeCfg.source,
        from,
        body: html,
        smtpResponse: info?.messageId || info?.response || null,
        context: { smtpSource: activeCfg.source || null },
      });
    } catch (error) {
      console.error("Email send error:", error.message);
      logEmail({
        to,
        subject,
        category,
        status: "failed",
        error: error.message,
        orgId,
        orgName,
        source: this._activeCfg?.source,
        from,
        body: html,
        context: { smtpSource: cfg.source || null },
      });
      // Don't throw - email failure shouldn't break the flow
    }
  }

  // Notify the platform/support inbox that a new contact-form message arrived.
  async sendContactNotification({ name, email, phone, subject, message }) {
    const { platformName, supportEmail } = await this.getPlatformInfo();
    if (!supportEmail) return; // nowhere to send
    await this.sendEmail({
      to: supportEmail,
      subject: `New Contact Message${subject ? ` — ${subject}` : ""} from ${name}`,
      category: "Leads",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${platformName}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">New Contact Form Submission</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <table style="width: 100%; border-collapse: collapse; background: #fff; border-radius: 8px; overflow: hidden;">
              <tr><td style="padding: 12px 16px; font-weight: bold; width: 140px; border-bottom: 1px solid #eee;">Name</td><td style="padding: 12px 16px; border-bottom: 1px solid #eee;">${name}</td></tr>
              <tr><td style="padding: 12px 16px; font-weight: bold; border-bottom: 1px solid #eee;">Email</td><td style="padding: 12px 16px; border-bottom: 1px solid #eee;"><a href="mailto:${email}">${email}</a></td></tr>
              <tr><td style="padding: 12px 16px; font-weight: bold; border-bottom: 1px solid #eee;">Phone</td><td style="padding: 12px 16px; border-bottom: 1px solid #eee;">${phone || "—"}</td></tr>
              <tr><td style="padding: 12px 16px; font-weight: bold; border-bottom: 1px solid #eee;">Subject</td><td style="padding: 12px 16px; border-bottom: 1px solid #eee;">${subject || "—"}</td></tr>
              <tr><td style="padding: 12px 16px; font-weight: bold; vertical-align: top;">Message</td><td style="padding: 12px 16px; white-space: pre-wrap;">${message}</td></tr>
            </table>
            <p style="margin-top: 20px; color: #888; font-size: 13px;">View and manage all messages in the ${platformName} super admin panel → Contact Messages.</p>
          </div>
        </div>
      `,
    });
  }

  async sendOrgAdminCredentials({
    to,
    orgName,
    orgSlug,
    password,
    firstName,
    lastName,
    isReset = false,
  }) {
    const loginUrl = `${config.frontendUrl}/login`;
    const { platformName, supportEmail } = await this.getPlatformInfo();
    const fullName =
      [firstName, lastName].filter(Boolean).join(" ") || firstName || "there";
    // Same credentials email is sent both when an organisation is first created
    // and when the platform admin resets the org admin's password. Only the
    // subject + lead sentence differ; the credentials box and rest are identical.
    const subject = isReset
      ? `${platformName}: Password Reset for "${orgName}"`
      : `Welcome to ${platformName} - Your Organisation "${orgName}" Has Been Created`;
    const heading = isReset ? `Hi ${fullName},` : `Welcome, ${fullName}!`;
    const leadSentence = isReset
      ? `The password for your organisation <strong>${orgName}</strong> has been reset by Platform Administration.`
      : `Your organization <strong>${orgName}</strong> has been successfully created on ${platformName}.`;
    await this.sendEmail({
      to,
      orgName,
      subject,
      category: "Account",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${platformName}</h1>
            <p style="margin: 5px 0 0;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2>${heading}</h2>
            <p>${leadSentence}</p>
            <p>Here are your login credentials:</p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border: 1px solid #e8e8e8; margin: 20px 0;">
              <p><strong>Organisation ID:</strong> ${orgSlug}</p>
              <p><strong>Email:</strong> ${to}</p>
              <p><strong>Password:</strong> ${password}</p>
            </div>
            <p style="color: #ff4d4f;"><strong>Important:</strong> Please change your password after your first login and set up Two-Factor Authentication (2FA).</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Login to Dizola
              </a>
            </div>
            <p style="color: #888; font-size: 12px;">If you did not expect this email, please ignore it.</p>
          </div>
        </div>
      `,
    });
  }

  async sendUserCredentials({
    to,
    orgName,
    orgSlug,
    password,
    firstName,
    lastName,
    roleName,
    isNewAccount = false,
  }) {
    const loginUrl = `${config.frontendUrl}/login`;
    const roleLabel = roleName.charAt(0).toUpperCase() + roleName.slice(1);
    const fullName =
      [firstName, lastName].filter(Boolean).join(" ") || firstName || "there";
    // The same credentials email is sent both when a brand-new account is
    // created and when an admin resets/resends an existing user's credentials.
    // Only the subject + lead sentence differ; the rest (credentials, login
    // button, 2FA notice) is identical.
    const subject = isNewAccount
      ? `Welcome to Dizola - Your Account for "${orgName}" Is Ready`
      : `Dizola: Your Password Has Been Reset for "${orgName}"`;
    const leadSentence = isNewAccount
      ? `An account has been created for you at <strong>${orgName}</strong> with the role of <strong>${roleName}</strong>.`
      : `Your password has been successfully reset for the organization <strong>${orgName}</strong> with the role of <strong>${roleName}</strong>.`;
    await this.sendEmail({
      to,
      orgName,
      subject,
      category: "Account",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Dizola</h1>
            <p style="margin: 5px 0 0;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2>Welcome, ${fullName}!</h2>
            <p>${leadSentence}</p>
            <p>Here are your login credentials:</p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border: 1px solid #e8e8e8; margin: 20px 0;">
              <p><strong>Organisation ID:</strong> ${orgSlug}</p>
              <p><strong>Email:</strong> ${to}</p>
              <p><strong>Password:</strong> ${password}</p>
              <p><strong>Role:</strong> ${roleLabel}</p>
            </div>
            <p style="color: #ff4d4f;"><strong>Important:</strong> Please change your password after your first login and set up Two-Factor Authentication (2FA).</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Login to Dizola
              </a>
            </div>
            <p style="color: #888; font-size: 12px;">If you did not expect this email, please contact your organization administrator.</p>
          </div>
        </div>
      `,
    });
  }

  /**
   * Notify a user when their role inside an organisation is changed by an admin.
   * Triggered from user.service.js updateUser when `roleId` actually changes.
   */
  async sendRoleChanged({
    to,
    firstName,
    lastName,
    orgName,
    oldRoleName,
    newRoleName,
    changedByName,
  }) {
    const loginUrl = `${config.frontendUrl}/login`;
    const { platformName } = await this.getPlatformInfo();
    const fullName =
      [firstName, lastName].filter(Boolean).join(" ") || firstName || "there";
    const prettify = (role) => {
      if (!role) return "—";
      return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    };
    await this.sendEmail({
      to,
      orgName,
      subject: `Your role in ${orgName} has been updated`,
      category: "Account",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${platformName}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${fullName},</h2>
            <p style="color: #595959; font-size: 15px;">
              Your role in <strong>${orgName}</strong> has been updated by an administrator${changedByName ? ` (<strong>${changedByName}</strong>)` : ""}.
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #1890ff; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c; width: 140px;">Previous Role:</td>
                  <td style="padding: 8px 0; color: #262626;">${prettify(oldRoleName)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">New Role:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #1890ff;">${prettify(newRoleName)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Organisation:</td>
                  <td style="padding: 8px 0; color: #262626;">${orgName}</td>
                </tr>
              </table>
            </div>
            <p style="color: #595959; font-size: 14px;">
              Your permissions may have changed as a result. The next time you sign in, you'll see the updated access for your new role.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Sign In
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              If you believe this change was made in error, please contact your organisation administrator.
            </p>
          </div>
        </div>
      `,
    });
  }

  /**
   * Sent when an EXISTING account (one login, many companies) is added to
   * another organisation via the company switcher. Deliberately carries NO
   * password — the person keeps their single login and simply gains access to
   * one more company, chosen from the organisation picker / header switcher.
   */
  async sendAddedToOrganisation({ to, firstName, lastName, orgName, roleName }) {
    const loginUrl = `${config.frontendUrl}/login`;
    const { platformName } = await this.getPlatformInfo();
    const fullName =
      [firstName, lastName].filter(Boolean).join(" ") || firstName || "there";
    const prettify = (role) =>
      !role ? "Member" : role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    await this.sendEmail({
      to,
      orgName,
      subject: `You've been added to ${orgName}`,
      category: "Account",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${platformName}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${fullName},</h2>
            <p style="color: #595959; font-size: 15px;">
              You've been added to <strong>${orgName}</strong> as <strong>${prettify(roleName)}</strong>.
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #52c41a; margin: 20px 0;">
              <p style="color: #595959; font-size: 14px; margin: 0;">
                <strong>No new password is needed.</strong> Sign in with your existing ${platformName} credentials — after signing in, choose <strong>${orgName}</strong> from the organisation picker, or switch to it any time from the company menu at the top of the screen.
              </p>
            </div>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Sign In
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              If you didn't expect this, please contact your organisation administrator.
            </p>
          </div>
        </div>
      `,
    });
  }

  // Immediate alert to an Org Admin that a document/policy was deleted, with who
  // did it and why (Controlled Delete + deletion-notification features).
  async sendDeletionAlert({ to, adminFirstName, itemType, itemTitle, deletedByName, reason, orgName }) {
    const { platformName } = await this.getPlatformInfo();
    const label = itemType === 'policy' ? 'Policy' : 'Document';
    // Permanent = policy (hard delete) or an archived document purged for good.
    const isPermanent = itemType === 'policy' || itemType === 'document-permanent';
    const subjectVerb = itemType === 'document-permanent' ? 'permanently deleted' : 'deleted';
    const greeting = adminFirstName ? `Hi ${adminFirstName},` : 'Hi,';
    await this.sendEmail({
      to,
      orgName,
      subject: `${label} ${subjectVerb} in ${orgName || platformName}: "${itemTitle}"`,
      category: 'Alert',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #cf1322; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${platformName}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Deletion alert</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">${greeting}</h2>
            <p style="color: #595959; font-size: 15px;">
              A ${label.toLowerCase()} was just deleted in <strong>${orgName || 'your organisation'}</strong>.
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #cf1322; margin: 20px 0;">
              <p style="margin: 0 0 8px; color: #595959; font-size: 14px;"><strong>${label}:</strong> ${itemTitle}</p>
              <p style="margin: 0 0 8px; color: #595959; font-size: 14px;"><strong>Deleted by:</strong> ${deletedByName || 'Unknown'}</p>
              <p style="margin: 0; color: #595959; font-size: 14px;"><strong>Reason:</strong> ${reason || '—'}</p>
            </div>
            <p style="color: #595959; font-size: 14px;">
              ${isPermanent
                ? `The ${label.toLowerCase()} has been permanently removed. If this was not intended, it will need to be re-created.`
                : 'The document has been archived and can be restored from the Archived list if this was not intended.'}
            </p>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              You are receiving this because you are an administrator of ${orgName || 'this organisation'}.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendExpiryReminder({
    to,
    recipientName,
    documentTitle,
    expiryDate,
    daysLeft,
    orgName,
    uploaderName,
    departmentName,
    documentUrl,
    department,
  }) {
    const formattedDate = new Date(expiryDate).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: EMAIL_TIMEZONE,
    });
    const urgencyColor =
      daysLeft <= 3 ? "#ff4d4f" : daysLeft <= 7 ? "#ff7a45" : "#faad14";
    const urgencyLabel =
      daysLeft <= 3 ? "Urgent" : daysLeft <= 7 ? "Warning" : "Reminder";
    const viewUrl = `${config.frontendUrl}${documentUrl || "/documents"}`;

    await this.sendEmail({
      to,
      orgName,
      subject: `[${urgencyLabel}] "${documentTitle}" expires in ${daysLeft} day${daysLeft > 1 ? "s" : ""}`,
      category: "Documents",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: ${urgencyColor}; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Document Expiry Alert</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${recipientName || "there"},</h2>
            <p style="color: #595959; font-size: 15px;">
              The following document is approaching its expiry date and requires your attention:
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid ${urgencyColor}; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c; width: 130px;">Document Name:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #262626;">${documentTitle}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Organisation:</td>
                  <td style="padding: 8px 0; color: #262626;">${orgName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Uploaded By:</td>
                  <td style="padding: 8px 0; color: #262626;">${uploaderName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Department:</td>
                  <td style="padding: 8px 0; color: #262626;">${departmentName || "Not Assigned"}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Expiry Date:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: ${urgencyColor};">${formattedDate}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Days Left:</td>
                  <td style="padding: 8px 0;">
                    <span style="background: ${urgencyColor}; color: #fff; padding: 2px 10px; border-radius: 12px; font-weight: bold; font-size: 13px;">
                      ${daysLeft} day${daysLeft > 1 ? "s" : ""}
                    </span>
                  </td>
                </tr>
              </table>
            </div>
            <p style="color: #595959; font-size: 14px;">
              Please review this document and take appropriate action — renew it if it's still needed, or delete it if it's no longer required.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${viewUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                View Document
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated notification from Dizola. You received this email because you are
              associated with this document as the uploader, an organization admin, or a platform admin.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendDocumentExpiredNotification({
    to,
    recipientName,
    documentTitle,
    expiryDate,
    orgName,
    uploaderName,
    departmentName,
    documentUrl,
  }) {
    const formattedDate = new Date(expiryDate).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: EMAIL_TIMEZONE,
    });
    const viewUrl = `${config.frontendUrl}${documentUrl || "/documents"}`;

    await this.sendEmail({
      to,
      orgName,
      subject: `[Expired] Document "${documentTitle}" has expired`,
      category: "Documents",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #ff4d4f; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Document Expired</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${recipientName || "there"},</h2>
            <p style="color: #595959; font-size: 15px;">
              The following document has <strong style="color: #ff4d4f;">expired</strong> and requires immediate attention:
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #ff4d4f; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c; width: 130px;">Document Name:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #262626;">${documentTitle}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Organisation:</td>
                  <td style="padding: 8px 0; color: #262626;">${orgName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Uploaded By:</td>
                  <td style="padding: 8px 0; color: #262626;">${uploaderName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Department:</td>
                  <td style="padding: 8px 0; color: #262626;">${departmentName || "Not Assigned"}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Expired On:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #ff4d4f;">${formattedDate}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Status:</td>
                  <td style="padding: 8px 0;">
                    <span style="background: #ff4d4f; color: #fff; padding: 2px 10px; border-radius: 12px; font-weight: bold; font-size: 13px;">
                      Expired
                    </span>
                  </td>
                </tr>
              </table>
            </div>
            <p style="color: #595959; font-size: 14px;">
              This document has been automatically marked as expired. Please renew it if it is still needed,
              or delete it if it is no longer required.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${viewUrl}" style="background: #ff4d4f; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                View Expired Document
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated notification from Dizola. You received this email because you are
              associated with this document as the uploader, an organization admin, or a platform admin.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendSignatureRequest({ to, requesterName, documentTitle }) {
    const viewUrl = `${config.frontendUrl}/signatures/requests`;
    await this.sendEmail({
      to,
      subject: `E-Signature Requested: "${documentTitle}"`,
      category: "Signatures",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">E-Signature Request</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Signature Required</h2>
            <p style="color: #595959; font-size: 15px;">
              <strong>${requesterName}</strong> has requested your electronic signature on the following document:
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #1890ff; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c; width: 130px;">Document:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #262626;">${documentTitle}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Requested By:</td>
                  <td style="padding: 8px 0; color: #262626;">${requesterName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Action Required:</td>
                  <td style="padding: 8px 0;">
                    <span style="background: #1890ff; color: #fff; padding: 2px 10px; border-radius: 12px; font-weight: bold; font-size: 13px;">
                      Sign or Decline
                    </span>
                  </td>
                </tr>
              </table>
            </div>
            <p style="color: #595959; font-size: 14px;">
              Please log in to Dizola to review and sign the document, or decline if not applicable.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${viewUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                View Signature Request
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated notification from Dizola. You received this email because someone requested your e-signature.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendPasswordResetLink({ to, firstName, orgName, resetUrl }) {
    await this.sendEmail({
      to,
      orgName,
      subject: `Dizola - Password Reset Request`,
      category: "Authentication",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Password Reset</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName},</h2>
            <p style="color: #595959; font-size: 15px;">
              We received a request to reset your password for your account at <strong>${orgName}</strong>.
            </p>
            <p style="color: #595959; font-size: 15px;">
              Click the button below to set a new password. This link will expire in <strong>30 minutes</strong>.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="background: #1890ff; color: #fff; padding: 14px 40px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px;">
                Reset Password
              </a>
            </div>
            <div style="background: #fff; padding: 16px; border-radius: 8px; border-left: 4px solid #1890ff; margin: 20px 0;">
              <p style="margin: 0; color: #595959; font-size: 13px;">
                <strong>Didn't request this?</strong> You can safely ignore this email. Your password will remain unchanged.
              </p>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated email from Dizola. If you didn't request a password reset, no action is needed.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendPasswordChanged({ to, firstName }) {
    await this.sendEmail({
      to,
      subject: "Dizola - Your Password Has Been Changed",
      category: "Authentication",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Password Changed</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName},</h2>
            <p style="color: #595959; font-size: 15px;">
              Your password has been successfully changed.
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #1890ff; margin: 20px 0;">
              <p style="margin: 0; color: #595959;">
                <strong>Date:</strong> ${new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: EMAIL_TIMEZONE })} IST
              </p>
            </div>
            <p style="color: #ff4d4f; font-size: 14px;">
              <strong>If you did not make this change</strong>, please contact your organization administrator immediately and reset your password.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${config.frontendUrl}/login" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Login to Dizola
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated security notification from Dizola.
            </p>
          </div>
        </div>
      `,
    });
  }

  /**
   * Notify someone when an account/organisation is suspended or reactivated by
   * an administrator. Three message variants:
   *   scope 'organisation'        → recipient is an org member; "your organisation '<name>'"
   *   scope 'account'             → recipient is the affected user; "your account"
   *   aboutUserName set (any scope)→ recipient is the org admin; ABOUT another user:
   *                                  "the account for <aboutUserName> in your organisation…"
   * `active` is the NEW state: true = reactivated, false = suspended/deactivated.
   */
  async sendAccountStatusChanged({ to, firstName, orgName, active, scope = 'account', aboutUserName = null }) {
    const { platformName } = await this.getPlatformInfo();
    const isOrg = scope === 'organisation';
    const isAdminNotice = !!aboutUserName;
    const name = firstName || 'there';
    const Verb = active ? 'Reactivated' : isOrg ? 'Suspended' : 'Deactivated';
    const verb = Verb.toLowerCase();
    const headerColor = active ? '#52c41a' : '#ff4d4f';

    let heading, subjectTarget, lead, detail;
    const showLoginButton = active && !isAdminNotice;
    if (isAdminNotice) {
      heading = `User Account ${Verb}`;
      subjectTarget = `A User Account Has Been ${Verb}`;
      lead = `The account for <strong>${aboutUserName}</strong> in your organisation <strong>${orgName}</strong> has been <strong>${verb}</strong> by an administrator.`;
      detail = active
        ? `This user can sign in and use ${platformName} again.`
        : `This user will not be able to sign in until their account is reactivated.`;
    } else if (isOrg) {
      heading = `Organisation ${Verb}`;
      subjectTarget = `Your Organisation "${orgName}" Has Been ${Verb}`;
      lead = `Your organisation <strong>${orgName}</strong> has been <strong>${verb}</strong> by an administrator.`;
      detail = active
        ? `You can now sign in and resume using ${platformName} as usual.`
        : `While it is suspended, members of this organisation will not be able to sign in. Please contact platform support if you believe this is a mistake.`;
    } else {
      heading = `Account ${Verb}`;
      subjectTarget = `Your Account Has Been ${Verb}`;
      lead = `Your account has been <strong>${verb}</strong> by an administrator.`;
      detail = active
        ? `You can now sign in and resume using ${platformName} as usual.`
        : `While your account is deactivated, you will not be able to sign in. Please contact your organisation administrator if you have any questions.`;
    }

    await this.sendEmail({
      to,
      orgName,
      subject: `${platformName}: ${subjectTarget}`,
      category: "Account",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: ${headerColor}; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">${heading}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">${platformName} - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${name},</h2>
            <p style="color: #595959; font-size: 15px;">${lead}</p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid ${headerColor}; margin: 20px 0;">
              <p style="margin: 0; color: #595959;">${detail}</p>
              <p style="margin: 12px 0 0; color: #595959;">
                <strong>Date:</strong> ${new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone: EMAIL_TIMEZONE })} IST
              </p>
            </div>
            ${showLoginButton ? `
            <div style="text-align: center; margin: 30px 0;">
              <a href="${config.frontendUrl}/login" style="background: ${headerColor}; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Login to ${platformName}
              </a>
            </div>` : ''}
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated notification from ${platformName}.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendEmailVerification({ to, firstName, orgName, token }) {
    const verifyUrl = `${config.frontendUrl}/verify-email?token=${token}`;
    await this.sendEmail({
      to,
      orgName,
      subject: `Verify your email - ${orgName}`,
      category: "Authentication",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1890ff; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Dizola</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName},</h2>
            <p style="color: #595959; font-size: 15px;">
              Thank you for registering <strong>${orgName}</strong> on Dizola!
            </p>
            <p style="color: #595959; font-size: 15px;">
              Please verify your email address to activate your account. This link will expire in <strong>24 hours</strong>.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${verifyUrl}" style="background: #52c41a; color: #fff; padding: 14px 40px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px;">
                Verify My Email
              </a>
            </div>
            <p style="color: #595959; font-size: 13px; text-align: center;">
              Or copy this link: <a href="${verifyUrl}" style="color: #1890ff;">${verifyUrl}</a>
            </p>
            <div style="background: #fff; padding: 16px; border-radius: 8px; border-left: 4px solid #52c41a; margin: 20px 0;">
              <p style="margin: 0; color: #595959; font-size: 13px;">
                <strong>Your login credentials</strong> have been sent in a separate email. Please verify your email first before logging in.
              </p>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              If you did not create this account, please ignore this email.
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendTrialExpiry({
    to,
    firstName,
    orgName,
    daysLeft,
    plan,
    upgradeUrl,
  }) {
    const urgencyColor =
      daysLeft <= 3 ? "#ff4d4f" : daysLeft <= 7 ? "#fa8c16" : "#1890ff";
    await this.sendEmail({
      to,
      orgName,
      subject: `Your Dizola trial ${daysLeft === 0 ? "has expired" : `expires in ${daysLeft} day${daysLeft > 1 ? "s" : ""}`}`,
      category: "Billing",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: ${urgencyColor}; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Dizola Trial ${daysLeft === 0 ? "Expired" : "Expiring Soon"}</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName},</h2>
            <p style="color: #595959; font-size: 15px;">
              ${
                daysLeft === 0
                  ? `Your 14-day free trial for <strong>${orgName}</strong> has ended.`
                  : `Your 14-day free trial for <strong>${orgName}</strong> will expire in <strong style="color: ${urgencyColor};">${daysLeft} day${daysLeft > 1 ? "s" : ""}</strong>.`
              }
            </p>
            <p style="color: #595959; font-size: 15px;">
              You're currently on the <strong>${plan.charAt(0).toUpperCase() + plan.slice(1)}</strong> plan. To continue using Dizola without interruption, please complete your payment.
            </p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${upgradeUrl}" style="background: ${urgencyColor}; color: #fff; padding: 14px 40px; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 16px;">
                ${daysLeft === 0 ? "Reactivate Account" : "Upgrade Now"}
              </a>
            </div>
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              Questions? Contact us at support@odms.io
            </p>
          </div>
        </div>
      `,
    });
  }

  async sendPaymentSuccess({
    to,
    firstName,
    orgName,
    plan,
    billingCycle,
    amount,
    currency,
    periodEnd,
  }) {
    const formattedDate = new Date(periodEnd).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: EMAIL_TIMEZONE,
    });
    const loginUrl = `${config.frontendUrl}/login`;
    await this.sendEmail({
      to,
      orgName,
      subject: `Payment Successful - ${orgName} Dizola Subscription`,
      category: "Billing",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #52c41a; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Payment Successful!</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">Dizola - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName},</h2>
            <p style="color: #595959; font-size: 15px;">
              Your payment was successful and your <strong>${orgName}</strong> Dizola subscription is now active!
            </p>
            <div style="background: #fff; padding: 20px; border-radius: 8px; border-left: 4px solid #52c41a; margin: 20px 0;">
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c; width: 140px;">Plan:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #262626;">${plan.charAt(0).toUpperCase() + plan.slice(1)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Billing:</td>
                  <td style="padding: 8px 0; color: #262626;">${billingCycle === "yearly" ? "Annual" : "Monthly"}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Amount Paid:</td>
                  <td style="padding: 8px 0; font-weight: bold; color: #52c41a;">${currency === "INR" ? "₹" : "$"}${amount}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; color: #8c8c8c;">Next Renewal:</td>
                  <td style="padding: 8px 0; color: #262626;">${formattedDate}</td>
                </tr>
              </table>
            </div>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" style="background: #1890ff; color: #fff; padding: 12px 30px; text-decoration: none; border-radius: 6px; font-weight: bold;">
                Go to Dashboard
              </a>
            </div>
          </div>
        </div>
      `,
    });
  }

  /**
   * Notify a user that the platform has entered maintenance mode. Unlike the
   * old blocking maintenance page, users stay logged in with full access — this
   * is purely an informational heads-up sent when a super admin turns
   * maintenance ON. `endsAt` is the scheduled end (already formatted) or null.
   */
  async sendMaintenanceNotice({ to, firstName, platformName, endsAt }) {
    const name = platformName || "Dizola";
    await this.sendEmail({
      to,
      subject: `Scheduled Maintenance Notice - ${name}`,
      category: "General",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #faad14; color: #fff; padding: 20px; text-align: center;">
            <h1 style="margin: 0;">Maintenance in Progress</h1>
            <p style="margin: 5px 0 0; opacity: 0.9;">${name} - Office Document Management System</p>
          </div>
          <div style="padding: 30px; background: #f9f9f9;">
            <h2 style="color: #262626; margin-top: 0;">Hi ${firstName || "there"},</h2>
            <p style="color: #595959; font-size: 15px;">
              We're currently performing maintenance on <strong>${name}</strong> to improve your experience.
              You can keep working as usual — <strong>you will not be logged out</strong> and your access is not interrupted.
              You may briefly notice slower performance while the work is underway.
            </p>
            ${
              endsAt
                ? `<div style="background: #fff; padding: 16px 20px; border-radius: 8px; border-left: 4px solid #faad14; margin: 20px 0;">
                     <span style="color: #8c8c8c;">Expected to finish:</span>
                     <strong style="color: #262626;"> ${endsAt}</strong>
                   </div>`
                : ""
            }
            <p style="color: #bfbfbf; font-size: 12px; text-align: center; margin-top: 30px; border-top: 1px solid #e8e8e8; padding-top: 16px;">
              This is an automated notice from the ${name} platform.
            </p>
          </div>
        </div>
      `,
    });
  }
}

export default new EmailService();
