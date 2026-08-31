import path from 'path';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { generateToken } from '../utils/helpers.js';
import { uploadToS3, getFromS3, getSignedDownloadUrl, deleteFromS3 } from '../config/s3.js';

// Best-effort mime-type inference for legacy DocumentVersion rows that
// pre-date the persisted fileType field. Covers the extensions we accept
// on upload; unknown falls back to null so the frontend keeps its own
// fallback behaviour rather than getting a wrong-but-confident answer.
const EXT_TO_MIME = {
  '.pdf':  'application/pdf',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.webp': 'image/webp',
  '.svg':  'image/svg+xml',
  '.txt':  'text/plain',
  '.csv':  'text/csv',
  '.json': 'application/json',
  '.html': 'text/html',
  '.doc':  'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls':  'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt':  'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const inferMimeFromKey = (key) => EXT_TO_MIME[path.extname(key || '').toLowerCase()] || null;

// Normalize an expiry/renewal date input to the END of that calendar day
// (23:59:59.999 UTC) — see notes in document.service.js for why.
const toEndOfDay = (dateInput) => {
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return d;
  d.setUTCHours(23, 59, 59, 999);
  return d;
};

class VersionService {
  _buildS3Key(orgId, originalname) {
    const ext = path.extname(originalname);
    const uniqueName = `${Date.now()}-${generateToken(8)}${ext}`;
    return `${orgId}/versions/${uniqueName}`;
  }

  async createVersion({ orgId, userId, documentId, file, changeNotes, expiryDate, renewalDate, reminderDaysBefore = null }) {
    const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    // Get the latest version number
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId },
      orderBy: { versionNumber: 'desc' },
    });

    const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1;

    // Upload new version file to S3
    const s3Key = this._buildS3Key(orgId, file.originalname);
    await uploadToS3(file.buffer, s3Key, file.mimetype);

    const versionData = {
      documentId,
      versionNumber: nextVersionNumber,
      filePath: s3Key,
      fileSize: file.size,
      // Capture the version's own MIME type so serving the latest version uses
      // ITS type, not the parent document's original type (which goes stale
      // when, e.g., a PDF version replaces an original PPTX).
      fileType: file.mimetype || null,
      changeNotes: changeNotes || null,
      createdBy: userId,
    };

    // Store expiry data on version if provided, and save previous values for rollback
    if (expiryDate || renewalDate) {
      // Save current document expiry values as "previous" for rollback on delete
      versionData.prevExpiryDate = document.expiryDate || null;
      versionData.prevRenewalDate = document.renewalDate || null;

      if (expiryDate) versionData.expiryDate = toEndOfDay(expiryDate);
      if (renewalDate) versionData.renewalDate = toEndOfDay(renewalDate);
    }

    const version = await prisma.documentVersion.create({
      data: versionData,
      include: {
        creator: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    // Update parent document's updatedAt timestamp and optionally expiry
    // fields. Also mirror the LATEST version's file metadata onto the parent
    // (fileType / fileName / fileSize) so the document detail card and the
    // All Documents list show the current file's type — not the original
    // type from v1. Without this a PDF uploaded as v2 still read "PPTX" at
    // the top of the detail page (the defect the tester screenshotted).
    // filePath is left alone; downloadDocument already routes to the latest
    // version's filePath when versions exist.
    const documentUpdateData = {
      updatedAt: new Date(),
      // Document has no fileName column — only fileType and fileSize — so
      // only sync those. Skip fileType when the upload had no mimetype so
      // we don't blank a required string field.
      ...(file.mimetype ? { fileType: file.mimetype } : {}),
      fileSize: file.size,
    };
    if (expiryDate) documentUpdateData.expiryDate = toEndOfDay(expiryDate);
    if (renewalDate) documentUpdateData.renewalDate = toEndOfDay(renewalDate);
    // Apply the reminder-days override only when a value was actually sent —
    // omitting the field preserves the document's existing setting.
    if (reminderDaysBefore != null) documentUpdateData.reminderDaysBefore = reminderDaysBefore;

    await prisma.document.update({
      where: { id: documentId },
      data: documentUpdateData,
    });

    return version;
  }

  async getVersions(documentId, orgId) {
    const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    const versions = await prisma.documentVersion.findMany({
      where: { documentId },
      orderBy: { versionNumber: 'desc' },
      include: {
        creator: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    // Fill in fileType for legacy rows that were saved before this field
    // existed. Infer from the S3 key's extension so the View / Preview
    // buttons on the client can still make a correct decision — otherwise
    // the frontend would fall back to document.fileType (the ORIGINAL
    // type) and misclassify a PDF version uploaded over a PPTX original.
    return versions.map((v) => (
      v.fileType ? v : { ...v, fileType: inferMimeFromKey(v.filePath) }
    ));
  }

  async downloadVersion(versionId, orgId) {
    const version = await prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: {
        document: { select: { orgId: true, title: true, fileType: true } },
      },
    });

    if (!version) throw new ApiError(404, 'Version not found');
    if (version.document.orgId !== orgId) throw new ApiError(403, 'Access denied');

    try {
      const s3Response = await getFromS3(version.filePath);
      const ext = path.extname(version.filePath);
      const mimeType = s3Response.ContentType || version.document.fileType;

      return {
        stream: s3Response.Body,
        fileName: `${version.document.title}_V${version.versionNumber}${ext}`,
        mimeType,
        fileSize: version.fileSize,
      };
    } catch (s3Error) {
      console.error('S3 download error:', s3Error.message);
      throw new ApiError(404, 'File not found in storage. It may have been deleted or moved.');
    }
  }
  async getVersionUrl(versionId, orgId) {
    const version = await prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: {
        document: { select: { orgId: true } },
      },
    });

    if (!version) throw new ApiError(404, 'Version not found');
    if (version.document.orgId !== orgId) throw new ApiError(403, 'Access denied');

    // View URL — force inline display so PDFs/images open in the tab, and
    // serve CSV/text files as text/plain so the browser renders them inline
    // instead of downloading.
    const mimeType = version.document.fileType;
    const isTextLike = mimeType === 'text/csv' || version.filePath.toLowerCase().endsWith('.csv') || mimeType === 'text/plain';
    const url = await getSignedDownloadUrl(version.filePath, 3600, {
      disposition: 'inline',
      ...(isTextLike && { contentType: 'text/plain; charset=utf-8' }),
    });
    return { url, mimeType };
  }

  async deleteVersion(versionId, orgId, userId, roleName) {
    const version = await prisma.documentVersion.findUnique({
      where: { id: versionId },
      include: {
        document: { select: { orgId: true, uploadedBy: true } },
      },
    });

    if (!version) throw new ApiError(404, 'Version not found');
    if (version.document.orgId !== orgId) throw new ApiError(403, 'Access denied');
    if (version.versionNumber === 1) throw new ApiError(400, 'Cannot delete the original version');

    // Permission check: only an admin (org/super), HR, or the document owner may
    // delete a version. NOTE: the role name is 'org_admin', not 'admin' — the
    // old check listed 'admin', so org admins who weren't the uploader were
    // wrongly blocked here.
    const isAdmin = ['org_admin', 'super_admin', 'hr'].includes(roleName);
    const isOwner = version.document.uploadedBy === userId;
    if (!isAdmin && !isOwner) throw new ApiError(403, 'Only admins or the document owner can delete versions');

    // Check if this is the latest version before deleting
    const latestBeforeDelete = await prisma.documentVersion.findFirst({
      where: { documentId: version.documentId },
      orderBy: { versionNumber: 'desc' },
    });
    const wasLatest = latestBeforeDelete && latestBeforeDelete.id === versionId;

    await deleteFromS3(version.filePath);
    await prisma.documentVersion.delete({ where: { id: versionId } });

    // After deleting, update document based on the now-latest version
    const newLatest = await prisma.documentVersion.findFirst({
      where: { documentId: version.documentId },
      orderBy: { versionNumber: 'desc' },
    });

    if (newLatest) {
      const documentUpdateData = { updatedAt: newLatest.createdAt };

      // Only revert expiry when deleting the LATEST version that had expiry changes
      // Deleting an older version should not affect current expiry
      if (wasLatest && (version.expiryDate || version.renewalDate)) {
        documentUpdateData.expiryDate = version.prevExpiryDate || null;
        documentUpdateData.renewalDate = version.prevRenewalDate || null;
      }

      await prisma.document.update({
        where: { id: version.documentId },
        data: documentUpdateData,
      });
    }

    return version;
  }
}

export default new VersionService();
