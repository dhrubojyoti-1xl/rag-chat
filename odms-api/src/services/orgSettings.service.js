import bcrypt from 'bcryptjs';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { generateToken } from '../utils/helpers.js';

// Default security settings
const DEFAULT_SETTINGS = {
  authentication: {
    require2fa: true,
    ssoEnabled: false,
    sessionTimeout: 30, // minutes
  },
  documentSecurity: {
    fileWatermark: false,
    downloadRestriction: false,
    printRestriction: false,
    copyProtection: false,
  },
  ipWhitelist: {
    enabled: false,
    ips: [],
  },
  passwordPolicy: {
    minLength: 8,
    requireUppercase: true,
    requireNumbers: true,
    requireSpecialChars: false,
  },
};

class OrgSettingsService {
  /**
   * Get a single setting by key
   */
  async getSetting(orgId, key) {
    const setting = await prisma.orgSetting.findUnique({
      where: { orgId_key: { orgId, key } },
    });
    return setting ? setting.value : (DEFAULT_SETTINGS[key] || null);
  }

  /**
   * Get all security settings for an organization
   */
  async getAllSettings(orgId) {
    const settings = await prisma.orgSetting.findMany({
      where: { orgId },
    });

    // Merge with defaults
    const result = { ...DEFAULT_SETTINGS };
    settings.forEach((s) => {
      result[s.key] = s.value;
    });

    return result;
  }

  /**
   * If the authentication policy (specifically require2fa) actually changed,
   * stamp the org so the auth middleware invalidates every token issued before
   * now — forcing all logged-in org users back to the login page.
   */
  async #maybeBumpAuthPolicy(orgId, key, newValue) {
    if (key !== 'authentication') return;
    const existing = await this.getSetting(orgId, 'authentication');
    const was2fa = existing?.require2fa !== false; // default ON
    const now2fa = newValue?.require2fa !== false;
    if (was2fa !== now2fa) {
      await prisma.organization.update({
        where: { id: orgId },
        data: { authPolicyChangedAt: new Date() },
      });
      // Turning the org-wide 2FA requirement OFF makes it the authoritative
      // switch: clear every home user's per-user 2FA requirement so no one is
      // asked for a code. Their existing 2FA setup is left intact (so re-enabling
      // doesn't force re-enrolment). Linked members are managed by their own home
      // org, so they're scoped out by matching orgId to THIS org.
      if (!now2fa) {
        await prisma.user.updateMany({
          where: { orgId, twofaRequired: true },
          data: { twofaRequired: false },
        });
      }
    }
  }

  /**
   * Update a single setting
   */
  async updateSetting(orgId, key, value) {
    await this.#maybeBumpAuthPolicy(orgId, key, value);
    const setting = await prisma.orgSetting.upsert({
      where: { orgId_key: { orgId, key } },
      update: { value },
      create: { orgId, key, value },
    });
    return setting;
  }

  /**
   * Update multiple settings at once
   */
  async updateSettings(orgId, settingsData) {
    const results = {};

    for (const [key, value] of Object.entries(settingsData)) {
      await this.#maybeBumpAuthPolicy(orgId, key, value);
      const setting = await prisma.orgSetting.upsert({
        where: { orgId_key: { orgId, key } },
        update: { value },
        create: { orgId, key, value },
      });
      results[key] = setting.value;
    }

    return results;
  }

  /**
   * Generate a time-bound secure link for a document
   */
  async generateSecureLink(orgId, { documentId, expiryHours, accessLevel, createdBy, password }) {
    // Verify document exists and belongs to org
    const document = await prisma.document.findFirst({
      where: { id: documentId, orgId },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    const token = generateToken();
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + (expiryHours || 1));

    // Hash the password if provided
    let passwordHash = null;
    if (password) {
      passwordHash = await bcrypt.hash(password, 10);
    }

    const sharedLink = await prisma.sharedLink.create({
      data: {
        orgId,
        documentId,
        token,
        expiresAt,
        permissions: accessLevel || 'view',
        passwordHash,
        isActive: true,
        createdBy,
      },
      include: {
        document: {
          select: { id: true, title: true },
        },
      },
    });

    return sharedLink;
  }

  /**
   * Get all active secure links for an organization
   */
  async getSecureLinks(orgId) {
    const links = await prisma.sharedLink.findMany({
      where: { orgId, isActive: true },
      orderBy: { createdAt: 'desc' },
      include: {
        document: {
          select: { id: true, title: true },
        },
        creator: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    return links;
  }

  /**
   * Revoke a secure link
   */
  async revokeSecureLink(orgId, linkId) {
    const link = await prisma.sharedLink.findFirst({
      where: { id: linkId, orgId },
    });

    if (!link) {
      throw new ApiError(404, 'Secure link not found');
    }

    await prisma.sharedLink.update({
      where: { id: linkId },
      data: { isActive: false },
    });

    return { message: 'Link revoked successfully' };
  }

async updateSecureLink(orgId, linkId, { permissions, expiresAt, password }) {
  const link = await prisma.sharedLink.findFirst({
    where: { id: linkId, orgId },
  });

  if (!link) throw new ApiError(404, 'Secure link not found');

  const updateData = {
    ...(permissions && { permissions }),
    ...(expiresAt && { expiresAt: new Date(expiresAt) }),
  };

  if (password) {
    updateData.passwordHash = await bcrypt.hash(password, 10);
  }

  return prisma.sharedLink.update({
    where: { id: linkId },
    data: updateData,
  });
}
}

export default new OrgSettingsService();
