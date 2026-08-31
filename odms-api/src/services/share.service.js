import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { generateToken } from '../utils/helpers.js';
import { getSignedDownloadUrl, getFromS3 } from '../config/s3.js';
import orgSettingsService from './orgSettings.service.js';

class ShareService {
  // Validate a share-link password against the org's configured password policy.
  // Throws ApiError(400) listing every unmet rule. Shared by all create paths.
  async #validateLinkPassword(orgId, password) {
    let policy;
    try {
      policy = await orgSettingsService.getSetting(orgId, 'passwordPolicy');
    } catch {
      policy = null;
    }
    const p = policy || { minLength: 8, requireUppercase: true, requireNumbers: true, requireSpecialChars: false };
    const errors = [];
    if (password.length < (p.minLength ?? 8)) errors.push(`at least ${p.minLength ?? 8} characters`);
    if (p.requireUppercase && !/[A-Z]/.test(password)) errors.push('an uppercase letter');
    if (p.requireNumbers && !/\d/.test(password)) errors.push('a number');
    if (p.requireSpecialChars && !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password)) errors.push('a special character');
    if (errors.length) {
      throw new ApiError(400, `Link password must contain ${errors.join(', ')}.`);
    }
  }

  async createShareLink({ orgId, userId, documentId, expiresAt, permissions, password }) {
    const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    // An expired document is no longer valid to share, so block new secure links
    // for it (belt-and-suspenders: the picker already hides expired documents).
    // The expiry date is the source of truth, since the stored status can lag
    // the reconciliation job — mirrors withEffectiveStatus().
    const isExpired =
      document.status === 'expired' ||
      (document.expiryDate && Date.now() > new Date(document.expiryDate).getTime());
    if (isExpired) {
      throw new ApiError(400, 'This document has expired and can no longer be shared. Please renew it first.');
    }

    const token = generateToken(32);
    let passwordHash = null;
    if (password) {
      // Enforce the org's password policy server-side so EVERY link-creation
      // path (Security Settings page AND the document share modal) is consistent.
      await this.#validateLinkPassword(orgId, password);
      passwordHash = await bcrypt.hash(password, 10);
    }

    const shareLink = await prisma.sharedLink.create({
      data: {
        orgId,
        documentId,
        token,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
        permissions: permissions || 'view',
        passwordHash,
        isActive: true,
        accessCount: 0,
        createdBy: userId,
      },
      include: {
        document: { select: { id: true, title: true, fileType: true } },
        creator: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    return shareLink;
  }

  async getShareLinks(documentId, orgId) {
    const where = { orgId };
    if (documentId) where.documentId = documentId;

    const shareLinks = await prisma.sharedLink.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { id: true, title: true, fileType: true } },
        creator: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    return shareLinks;
  }

  async deactivateShareLink(id, orgId) {
    const link = await prisma.sharedLink.findFirst({ where: { id, orgId } });
    if (!link) throw new ApiError(404, 'Share link not found');

    const updated = await prisma.sharedLink.update({
      where: { id },
      data: { isActive: false },
    });

    return updated;
  }

  // A stable, privacy-preserving identity for a share-link viewer. Logged-in
  // users are keyed by their id; anonymous visitors by a SHA-256 of their IP +
  // user agent — so the same person refreshing the page maps to the same key
  // (counted once), while different visitors map to different keys (counted
  // separately). We store only the hash, never the raw IP/user agent.
  #buildViewerKey({ userId, ip, userAgent } = {}) {
    if (userId) return `u:${userId}`;
    const raw = `${ip || 'unknown'}|${userAgent || 'unknown'}`;
    return `a:${crypto.createHash('sha256').update(raw).digest('hex')}`;
  }

  async accessSharedDocument(token, password, viewer = {}) {
    const link = await prisma.sharedLink.findUnique({
      where: { token },
      include: {
        document: {
          select: { id: true, title: true, fileType: true, fileSize: true, filePath: true, description: true },
        },
      },
    });

    if (!link) throw new ApiError(404, 'Share link not found or has been removed');
    if (!link.isActive) throw new ApiError(410, 'This share link has been deactivated');

    if (link.expiresAt && new Date() > link.expiresAt) {
      throw new ApiError(410, 'This share link has expired');
    }

    if (link.passwordHash) {
      if (!password) throw new ApiError(401, 'This shared link requires a password');
      const isValid = await bcrypt.compare(password, link.passwordHash);
      if (!isValid) throw new ApiError(401, 'Invalid password');
    }

    // Count this view ONLY if it comes from a viewer we haven't recorded yet.
    // Repeat views (the same visitor refreshing the page) must not inflate the
    // count. The conditional updateMany is atomic in MongoDB: the "array does
    // not already contain this key" guard means only the FIRST request per
    // viewer both records the key and increments — so even concurrent refreshes
    // can't double-count.
    const viewerKey = this.#buildViewerKey(viewer);
    await prisma.sharedLink.updateMany({
      where: { id: link.id, NOT: { viewedKeys: { has: viewerKey } } },
      data: {
        viewedKeys: { push: viewerKey },
        accessCount: { increment: 1 },
      },
    });

    // Generate a pre-signed download URL
    const downloadUrl = await getSignedDownloadUrl(link.document.filePath, 3600);

    // Surface the org's copy/print restrictions so the public share viewer can
    // enforce them too (render PDFs in a protected canvas viewer and block
    // copy/print) — otherwise a share link is an easy way around the settings.
    const security = await orgSettingsService.getSetting(link.orgId, 'documentSecurity');

    return {
      document: {
        id: link.document.id,
        title: link.document.title,
        fileType: link.document.fileType,
        fileSize: link.document.fileSize,
        description: link.document.description,
      },
      downloadUrl,
      permissions: link.permissions,
      security: {
        printRestriction: !!security?.printRestriction,
        copyProtection: !!security?.copyProtection,
      },
    };
  }
  /**
   * Stream the shared document file through the server.
   * This avoids S3 CORS issues by proxying the file through the backend.
   */
  async downloadSharedFile(token, { asDownload = false } = {}) {
    const link = await prisma.sharedLink.findUnique({
      where: { token },
      include: {
        document: {
          select: { id: true, title: true, fileType: true, filePath: true },
        },
      },
    });

    if (!link) throw new ApiError(404, 'Share link not found or has been removed');
    if (!link.isActive) throw new ApiError(410, 'This share link has been deactivated');

    if (link.expiresAt && new Date() > link.expiresAt) {
      throw new ApiError(410, 'This share link has expired');
    }

    // Enforce the link's access level: a "view"-only link must not allow the
    // file to be saved/downloaded.
    if (asDownload && link.permissions !== 'download') {
      throw new ApiError(403, 'This link is view-only. Downloading is not permitted.');
    }

    // Stream file from S3
    const s3Response = await getFromS3(link.document.filePath);

    return {
      stream: s3Response.Body,
      mimeType: link.document.fileType || 'application/octet-stream',
      fileName: link.document.title || 'document',
      orgId: link.orgId,
      permissions: link.permissions,
    };
  }
}

export default new ShareService();
