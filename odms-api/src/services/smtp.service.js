import nodemailer from "nodemailer";
import prisma from "../config/database.js";
import config from "../config/index.js";
import { encryptSecret, decryptSecret } from "../utils/smtpCrypto.js";

// Master-admin managed SMTP. Single-row config: when `enabled` and a host is
// set, ALL outbound mail uses it; otherwise the app falls back to the .env
// config. Lets the platform owner switch mail providers with no redeploy.
class SmtpService {
  async getRecord() {
    let rec = await prisma.smtpConfig.findFirst();
    if (!rec) rec = await prisma.smtpConfig.create({ data: {} });
    return rec;
  }

  // The config the app will actually use right now (DB override or .env).
  async getActiveConfig() {
    const rec = await this.getRecord();
    if (rec.enabled && rec.host) {
      return {
        source: "database",
        host: rec.host,
        port: rec.port || 587,
        secure: rec.secure ?? rec.port === 465,
        user: rec.username || "",
        pass: decryptSecret(rec.password),
        fromEmail: rec.fromEmail || rec.username,
        fromName: rec.fromName || config.email.fromName || "Dizola",
        lastVerifiedAt: rec.lastVerifiedAt,
      };
    }
    return {
      source: "env",
      host: config.email.host,
      port: config.email.port,
      secure: config.email.port === 465,
      user: config.email.user,
      pass: config.email.pass,
      fromEmail: config.email.fromEmail,
      fromName: config.email.fromName || "Dizola",
      lastVerifiedAt: rec.lastVerifiedAt,
    };
  }

  buildTransporter(cfg) {
    return nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: !!cfg.secure,
      auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
    });
  }

  // For the UI — NEVER returns the real password, only whether one is stored.
  async getPublicSettings() {
    const rec = await this.getRecord();
    const active = await this.getActiveConfig();
    return {
      enabled: rec.enabled,
      host: rec.host || "",
      port: rec.port || 587,
      secure: rec.secure ?? false,
      username: rec.username || "",
      hasPassword: !!rec.password,
      fromEmail: rec.fromEmail || "",
      fromName: rec.fromName || "",
      lastVerifiedAt: rec.lastVerifiedAt,
      lastError: rec.lastError || null,
      activeSource: active.source, // 'database' | 'env'
    };
  }

  async updateSettings(data = {}, userId) {
    const rec = await this.getRecord();
    const patch = {
      enabled: data.enabled ?? rec.enabled,
      host: data.host ?? rec.host,
      port: data.port != null ? parseInt(data.port, 10) || 587 : rec.port,
      secure: data.secure ?? rec.secure,
      username: data.username ?? rec.username,
      fromEmail: data.fromEmail ?? rec.fromEmail,
      fromName: data.fromName ?? rec.fromName,
      updatedBy: userId || null,
    };
    // Only (re)encrypt when a real new password is supplied (the UI sends the
    // masked placeholder or empty string when the user didn't change it).
    if (data.password && data.password !== "********") {
      patch.password = encryptSecret(data.password);
    }
    await prisma.smtpConfig.update({ where: { id: rec.id }, data: patch });

    // Bust the email transporter cache so the change takes effect immediately.
    // Dynamic import avoids a circular dependency with email.service.
    try {
      const { default: emailService } = await import("./email.service.js");
      emailService.resetTransporter?.();
    } catch {
      /* non-fatal */
    }

    return this.getPublicSettings();
  }

  // Verify + send a test email using the CURRENTLY ACTIVE config.
  async sendTest(to) {
    const cfg = await this.getActiveConfig();
    const rec = await this.getRecord();
    const transporter = this.buildTransporter(cfg);
    try {
      await transporter.verify();
      await transporter.sendMail({
        from: `"${cfg.fromName}" <${cfg.fromEmail}>`,
        to,
        subject: "ODMS SMTP test email",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto;">
            <h2 style="color:#262626;">SMTP test successful ✅</h2>
            <p style="color:#595959;">This confirms your outbound email settings are working.</p>
            <p style="color:#595959;">Active source: <strong>${cfg.source}</strong><br/>
               Host: <strong>${cfg.host}</strong> · Port: <strong>${cfg.port}</strong></p>
          </div>`,
      });
      await prisma.smtpConfig.update({
        where: { id: rec.id },
        data: { lastVerifiedAt: new Date(), lastError: null },
      });
      return { ok: true };
    } catch (err) {
      await prisma.smtpConfig
        .update({ where: { id: rec.id }, data: { lastError: err.message } })
        .catch(() => {});
      throw err;
    }
  }
}

export default new SmtpService();
