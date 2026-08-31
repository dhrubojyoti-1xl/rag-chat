import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import speakeasy from "speakeasy";
import QRCode from "qrcode";
import prisma from "../config/database.js";
import config from "../config/index.js";
import ApiError from "../utils/ApiError.js";
import { ROLES } from "../utils/constants.js";
import { applyActiveOrg, listMemberships } from "../utils/activeOrg.js";
import emailService from "./email.service.js";

class AuthService {
  async login({ email, password }) {
    // Email is globally unique across the platform, so a single lookup
    // identifies the account — org users and super admins alike. No
    // Organisation ID is required any more.
    //
    // Emails are stored lowercase (user.service / organization.service both
    // lowercase on write), so lowercasing the input and matching EXACTLY is
    // both correct and safe.
    //
    // Do NOT "improve" this to `mode: 'insensitive'`. Prisma implements that on
    // MongoDB as an UNESCAPED regex, so an address containing regex
    // metacharacters — crucially `+`, as in plus-addressing like
    // "name+tag@gmail.com" — silently stops matching and the user is locked out.
    // Case-correctness comes from normalising on write, not from regex here.
    const normalizedEmail = email.trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: { email: normalizedEmail },
      include: { role: true, organization: true },
    });

    if (!user) {
      throw new ApiError(401, "Invalid Email ID or Password.");
    }

    const org = user.organization;

    // Block sign-in to a deactivated organisation (super admins are exempt).
    if (org && !org.isActive && user.role?.name !== ROLES.SUPER_ADMIN) {
      throw new ApiError(403, "Organisation is deactivated.");
    }

    if (user.status !== "active") {
      throw new ApiError(403, "Account is deactivated or locked");
    }

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new ApiError(401, "Invalid Email ID or Password.");
    }

    // Check email verification and subscription status for self-registered orgs
    await this.enforceOrgSubscription(org);

    // Check if org requires 2FA (from org settings)
    let is2faRequired = false; // default: disabled
    if (org) {
      const authSetting = await prisma.orgSetting.findUnique({
        where: { orgId_key: { orgId: org.id, key: "authentication" } },
      });
      if (
        authSetting &&
        authSetting.value &&
        typeof authSetting.value === "object"
      ) {
        is2faRequired = authSetting.value.require2fa !== false;
      }
    }

    // 2FA is required for this login if the org policy requires it OR the admin
    // has required it for this specific user (per-user override).
    const effectiveRequire = is2faRequired || !!user.twofaRequired;

    // If 2FA is enabled on user AND it's required, verify 2FA
    if (user.is2faEnabled && user.twofaSecret) {
      if (effectiveRequire) {
        const tempToken = jwt.sign(
          { userId: user.id, orgId: org?.id || null, step: "2fa_pending" },
          config.jwt.secret,
          { expiresIn: "5m" },
        );
        return { requires2FA: true, tempToken };
      }
      // 2FA not required — skip verification, login directly
    }

    // If 2FA not set up yet and it's required, force setup
    if (!user.is2faEnabled && effectiveRequire) {
      const tempToken = jwt.sign(
        { userId: user.id, orgId: org?.id || null, step: "2fa_setup" },
        config.jwt.secret,
        { expiresIn: "10m" },
      );
      return { requires2FASetup: true, tempToken };
    }

    // 2FA not required or already handled — issue tokens directly
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    return this.buildSession(user);
  }

  /**
   * Email-verification + subscription gate for a self-registered org. Extracted
   * from login() so switchOrg() applies the exact same rules when a user enters
   * a second company. No-op for admin-created orgs and super admins (org null).
   */
  async enforceOrgSubscription(org) {
    if (!org || org.source !== "self_registered") return;

    if (!org.emailVerified) {
      throw new ApiError(
        403,
        "Please verify your Email ID before logging in. Check your inbox for the verification link.",
      );
    }

    // Trial expiry — auto-transition to past_due for paid, active for free.
    if (
      org.subscriptionStatus === "trial" &&
      org.trialEndsAt &&
      new Date() > org.trialEndsAt
    ) {
      const newStatus = org.subscriptionPlan === "free" ? "active" : "past_due";
      await prisma.organization.update({
        where: { id: org.id },
        data: { subscriptionStatus: newStatus },
      });
      if (newStatus === "past_due") {
        throw new ApiError(
          402,
          JSON.stringify({
            code: "PAYMENT_REQUIRED",
            message:
              "Your 14-day trial has ended. Please complete payment to continue.",
            orgSlug: org.slug,
            plan: org.subscriptionPlan,
            billingCycle: org.billingCycle,
          }),
        );
      }
    }

    if (org.subscriptionStatus === "past_due") {
      throw new ApiError(
        402,
        JSON.stringify({
          code: "PAYMENT_REQUIRED",
          message:
            "Your subscription payment is due. Please complete payment to continue.",
          orgSlug: org.slug,
          plan: org.subscriptionPlan,
          billingCycle: org.billingCycle,
        }),
      );
    }

    if (
      org.subscriptionStatus === "suspended" ||
      org.subscriptionStatus === "cancelled"
    ) {
      throw new ApiError(
        403,
        "Your account has been suspended. Please contact support.",
      );
    }
  }

  /**
   * Package tokens + sanitised user + the company list for the switcher. Every
   * successful auth path returns through here so the response shape is identical.
   */
  async buildSession(user, activeOrgId = user.orgId) {
    const tokens = this.generateTokens(user, activeOrgId);
    const memberships = await listMemberships(user.id);
    return {
      ...tokens,
      user: this.sanitizeUser(user),
      activeOrgId: activeOrgId || user.orgId,
      memberships,
    };
  }

  /**
   * Switch the logged-in identity into another company they belong to. Validates
   * the membership, re-runs the org access + subscription gates for the target,
   * and re-issues tokens scoped to that org. 2FA is NOT re-prompted — the person
   * already authenticated this session; they are only changing context.
   */
  async switchOrg({ userId, targetOrgId }) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true, organization: true, department: true },
    });
    if (!user) throw new ApiError(404, "User not found");
    if (user.status !== "active") throw new ApiError(403, "Account is deactivated or locked");

    // Staying in the home org is a valid "switch back" — no membership needed.
    if (targetOrgId === user.orgId) {
      return this.buildSession(user, user.orgId);
    }

    const effectiveUser = await applyActiveOrg(user, targetOrgId);
    if (!effectiveUser) {
      throw new ApiError(403, "You do not have access to that company.");
    }

    const targetOrg = effectiveUser.organization;
    if (!targetOrg.isActive && effectiveUser.role?.name !== ROLES.SUPER_ADMIN) {
      throw new ApiError(403, "Organisation is deactivated.");
    }
    await this.enforceOrgSubscription(targetOrg);

    await prisma.membership.update({
      where: { userId_orgId: { userId, orgId: targetOrgId } },
      data: { lastActiveAt: new Date() },
    });

    return this.buildSession(effectiveUser, targetOrgId);
  }

  async verify2FA({ tempToken, code }) {
    let decoded;
    try {
      decoded = jwt.verify(tempToken, config.jwt.secret, { algorithms: ['HS256'] });
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        throw new ApiError(
          401,
          "Your verification session has expired. Please log in again to get a new code.",
        );
      }
      throw new ApiError(
        400,
        "Invalid or expired verification session. Please log in again.",
      );
    }

    if (decoded.step !== "2fa_pending") {
      throw new ApiError(400, "Invalid token for 2FA verification.");
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { role: true, organization: true },
    });
    if (!user) throw new ApiError(404, "User not found");

    const TOTP_STEP = 30; // seconds per code
    // ±2 steps (150-second acceptance window). Bumped from ±1 because the
    // test server's clock drifted ~30–60s relative to testers' phones and
    // valid codes were being rejected as "Invalid verification code". The
    // lastTwofaStep replay check below makes each accepted code single-use
    // regardless of window size, so widening the window doesn't reopen the
    // "old code reuse" hole the previous comment was worried about.
    const delta = speakeasy.totp.verifyDelta({
      secret: user.twofaSecret,
      encoding: "base32",
      token: code,
      step: TOTP_STEP,
      window: 2,
    });

    if (!delta) {
      throw new ApiError(401, "Invalid verification code. Please try again.");
    }

    // Replay prevention: derive the absolute time-step (counter) of the
    // supplied code and reject any code at or before the last one used.
    const usedStep = Math.floor(Date.now() / 1000 / TOTP_STEP) + delta.delta;
    if (user.lastTwofaStep != null && usedStep <= user.lastTwofaStep) {
      throw new ApiError(
        401,
        "This code has already been used. Please wait for a new code from your authenticator app.",
      );
    }

    // Update last login and record the used step to block reuse
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date(), lastTwofaStep: usedStep },
    });

    return this.buildSession(user);
  }

  async setup2FA({ tempToken }) {
    const decoded = jwt.verify(tempToken, config.jwt.secret, { algorithms: ['HS256'] });

    // Allow: tempToken from login flow (step=2fa_setup) OR regular access token from logged-in user (no step = reconfigure)
    const isLoginFlow =
      decoded.step === "2fa_setup" || decoded.step === "authenticated";
    const isAuthenticatedUser = !decoded.step && decoded.userId;
    if (!isLoginFlow && !isAuthenticatedUser) {
      throw new ApiError(400, "Invalid token for 2FA setup");
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
    });
    if (!user) throw new ApiError(404, "User not found");

    // Generate secret
    const secret = speakeasy.generateSecret({
      name: `${config.twoFA.appName} (${user.email})`,
      issuer: config.twoFA.appName,
    });

    // Park the new secret as PENDING — never touch the live twofaSecret here.
    // This endpoint fires every time the QR screen is opened, so writing
    // straight to twofaSecret meant a refresh, a second visit, or merely
    // opening "reconfigure" and walking away would destroy the secret the
    // user's authenticator already holds — locking them out with "Invalid
    // verification code" on every subsequent login. Only confirm2FASetup(),
    // after it has verified a real code, promotes this to twofaSecret.
    await prisma.user.update({
      where: { id: user.id },
      data: { twofaPendingSecret: secret.base32 },
    });

    // Generate QR code
    const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);

    return {
      secret: secret.base32,
      qrCode: qrCodeUrl,
      tempToken, // Return same token for confirm step
    };
  }

  async confirm2FASetup({ tempToken, code }) {
    const decoded = jwt.verify(tempToken, config.jwt.secret, { algorithms: ['HS256'] });

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { role: true, organization: true },
    });
    if (!user) throw new ApiError(404, "User not found");

    // Verify against the PENDING secret from setup2FA. Fall back to
    // twofaSecret only for a pairing that was started before this pending-
    // secret flow existed (old setup2FA wrote straight to twofaSecret), so a
    // user mid-setup across a deploy isn't stranded.
    const pairingSecret = user.twofaPendingSecret || user.twofaSecret;
    if (!pairingSecret) {
      throw new ApiError(400, "No 2FA setup in progress. Please scan the QR code again.");
    }

    const TOTP_STEP = 30; // seconds per code
    // ±2 steps (150s window) to match the login-verify tolerance and stay
    // resilient to server clock drift. The pairing itself is single-shot
    // (usedStep is recorded on success) so an accepted code can't be
    // replayed on subsequent logins.
    const delta = speakeasy.totp.verifyDelta({
      secret: pairingSecret,
      encoding: "base32",
      token: code,
      step: TOTP_STEP,
      window: 2,
    });

    if (!delta) {
      throw new ApiError(401, "Invalid 2FA code. Please try again.");
    }

    // Record the step used during setup so the same code cannot be replayed
    // at the first login.
    const usedStep = Math.floor(Date.now() / 1000 / TOTP_STEP) + delta.delta;

    // Code checked out — NOW promote the pending secret to the live one and
    // enable 2FA. Clearing twofaPendingSecret closes the pairing.
    await prisma.user.update({
      where: { id: user.id },
      data: {
        twofaSecret: pairingSecret,
        twofaPendingSecret: null,
        is2faEnabled: true,
        lastLogin: new Date(),
        lastTwofaStep: usedStep,
      },
    });

    // If user was already authenticated (reconfiguring 2FA), return existing-style response
    const isReconfigure = !decoded.step && decoded.userId;

    const session = await this.buildSession(user);
    return { ...session, reconfigured: isReconfigure || false };
  }

  // `activeOrgId` is the company the token acts in. It defaults to the user's
  // home org, and equals a switched-to org after switchOrg(). It is carried in
  // BOTH tokens so a silent refresh preserves the company the user is in.
  generateTokens(user, activeOrgId = user.orgId) {
    const active = activeOrgId || user.orgId;
    const accessToken = jwt.sign(
      { userId: user.id, orgId: user.orgId, activeOrgId: active, role: user.role?.name },
      config.jwt.secret,
      { expiresIn: config.jwt.expiresIn },
    );

    const refreshToken = jwt.sign(
      { userId: user.id, orgId: user.orgId, activeOrgId: active },
      config.jwt.refreshSecret,
      { expiresIn: config.jwt.refreshExpiresIn },
    );

    return { accessToken, refreshToken };
  }

  // Read-only "view as" token for a Super Admin to silently inspect a user's
  // account. Carries `act: 'impersonate'` + the originating super admin's id so
  // the auth middleware can enforce read-only access. No refresh token is
  // issued. The session is meant to end ONLY when the super admin clicks
  // "Exit view-as", so the token gets a long life (30 days) that acts purely as
  // a safety backstop — it will not auto-expire during normal use.
  generateImpersonationToken(targetUser, impersonatorId) {
    return jwt.sign(
      {
        userId: targetUser.id,
        orgId: targetUser.orgId,
        role: targetUser.role?.name,
        act: "impersonate",
        impersonatorId,
      },
      config.jwt.secret,
      { expiresIn: "30d" },
    );
  }

  async refreshToken(refreshToken) {
    const decoded = jwt.verify(refreshToken, config.jwt.refreshSecret, { algorithms: ['HS256'] });

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      include: { role: true, organization: true, department: true },
    });
    if (!user) throw new ApiError(404, "User not found");
    if (user.status !== "active")
      throw new ApiError(403, "Account is deactivated");

    // Preserve whichever company the user was in. If their membership there was
    // revoked in the meantime, fall back to the home org rather than erroring.
    const activeOrgId = decoded.activeOrgId || user.orgId;
    let effectiveUser = user;
    if (activeOrgId !== user.orgId) {
      effectiveUser = (await applyActiveOrg(user, activeOrgId)) || user;
    }

    // Block refresh with a token issued before an auth-policy (2FA) change —
    // otherwise the silent token refresh would bypass the forced re-login.
    const policyChangedAt = effectiveUser.organization?.authPolicyChangedAt;
    if (policyChangedAt && decoded.iat) {
      const changedAtSec = Math.floor(
        new Date(policyChangedAt).getTime() / 1000,
      );
      if (decoded.iat < changedAtSec) {
        throw new ApiError(
          401,
          "Your session has ended due to a security policy change. Please log in again.",
        );
      }
    }

    return this.buildSession(effectiveUser, effectiveUser.orgId);
  }

  async updateProfile(userId, { firstName, lastName, phone }) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(firstName !== undefined && { firstName }),
        ...(lastName !== undefined && { lastName }),
        ...(phone !== undefined && { phone }),
      },
      include: { role: true, organization: true },
    });

    return { user: this.sanitizeUser(updated) };
  }

  async forgotPassword(email) {
    // Exact match on the lowercased input — same reasoning as login(): emails
    // are normalised on write, and `mode: 'insensitive'` would break
    // plus-addressed emails (see the comment in login()).
    const users = await prisma.user.findMany({
      where: { email: email.trim().toLowerCase() },
      include: {
        organization: { select: { name: true, slug: true, isActive: true } },
        role: { select: { name: true } },
      },
    });

    // Reject unregistered emails up front so the user gets immediate feedback
    // instead of waiting on an email that never arrives.
    //
    // NOTE: this is intentionally tighter than the OWASP-recommended
    // "ambiguous response" pattern. To compensate for the reduced enumeration
    // protection, the /api/auth/forgot-password route is also rate-limited
    // separately in app.js. Keep both controls in sync.
    if (users.length === 0) {
      throw new ApiError(
        404,
        "No account is registered with this Email ID. Please check the address or contact your administrator.",
      );
    }

    // Block the reset flow for deactivated/locked accounts (and accounts whose
    // organisation has been deactivated — super admins excepted). Mirrors the
    // login guard so a disabled account can't regain access via "Forgot password".
    const eligibleUsers = users.filter((u) => {
      if (u.status !== "active") return false;
      if (u.role?.name !== ROLES.SUPER_ADMIN && u.organization?.isActive === false) return false;
      return true;
    });
    if (eligibleUsers.length === 0) {
      throw new ApiError(
        403,
        "This account is deactivated or locked. Please contact your administrator.",
      );
    }

    // Send reset email for each org the user belongs to
    for (const user of eligibleUsers) {
      const resetToken = jwt.sign(
        { userId: user.id, orgId: user.orgId, purpose: "password_reset" },
        config.jwt.secret,
        { expiresIn: "30m" },
      );

      const resetUrl = `${config.frontendUrl}/reset-password?token=${resetToken}`;

      try {
        await emailService.sendPasswordResetLink({
          to: user.email,
          firstName: user.firstName,
          orgName: user.organization.name,
          resetUrl,
        });
      } catch {
        // Don't fail if email fails
      }
    }

    return {
      message: "A password reset link has been sent to your Email ID.",
    };
  }

  async resetPassword({ token, newPassword }) {
    let decoded;
    try {
      decoded = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] });
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        throw new ApiError(
          400,
          "Reset link has expired. Please request a new one.",
        );
      }
      throw new ApiError(400, "Invalid reset link. Please request a new one.");
    }

    if (decoded.purpose !== "password_reset") {
      throw new ApiError(400, "Invalid reset token.");
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
    });
    if (!user) throw new ApiError(404, "User not found");

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword, passwordChangedAt: new Date() },
    });

    // Send confirmation email
    try {
      await emailService.sendPasswordChanged({
        to: user.email,
        firstName: user.firstName,
      });
    } catch {
      // Don't fail if email fails
    }

    return { message: "Password has been reset successfully." };
  }

  /**
   * Lightweight check used by the Profile page to tell the user "current
   * password is correct/wrong" as soon as they finish typing — without them
   * having to also fill a valid New Password just to reveal the answer.
   * Returns nothing on success; throws 400 with the same wording as
   * changePassword on mismatch so the frontend's existing error handling
   * keeps working.
   */
  async verifyCurrentPassword(userId, currentPassword) {
    if (!currentPassword) throw new ApiError(400, "Current Password is required.");
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");
    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) throw new ApiError(400, "Current password is incorrect.");
    return { ok: true };
  }

  async changePassword(userId, { currentPassword, newPassword }) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new ApiError(404, "User not found");

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) {
      throw new ApiError(400, "Current password is incorrect.");
    }

    // New password must differ from the current one. Compare against the
    // stored hash so it holds even if the client sends a matching value.
    const isSame = await bcrypt.compare(newPassword, user.password);
    if (isSame) {
      throw new ApiError(
        400,
        "New password must be different from the current password.",
      );
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    // Send password change confirmation email
    try {
      await emailService.sendPasswordChanged({
        to: user.email,
        firstName: user.firstName,
      });
    } catch {
      // Don't fail if email fails
    }

    return { message: "Password changed successfully" };
  }

  sanitizeUser(user) {
    const { password, twofaSecret, twofaPendingSecret, ...sanitized } = user;
    return sanitized;
  }
}

export default new AuthService();
