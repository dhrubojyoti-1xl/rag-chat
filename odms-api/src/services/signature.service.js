import path from 'path';
import sharp from 'sharp';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { generateToken } from '../utils/helpers.js';
import { SIGNATURE_STATUS } from '../utils/constants.js';
import { uploadToS3, getFromS3, getSignedDownloadUrl, deleteFromS3 } from '../config/s3.js';
import notificationService from './notification.service.js';
import emailService from './email.service.js';

// Heuristic guard so obvious non-signatures (blank images, full-page
// screenshots, photos) can't be saved as signatures. It is intentionally
// LENIENT — only clear violations are blocked, so a real signature (sparse
// dark ink on a white/transparent background, whether drawn or scanned) always
// passes. Pixel stats alone can't perfectly recognise a signature; this just
// catches the obvious garbage the tester flagged.
const SIGNATURE_IMAGE_LIMITS = {
  minContentRatio: 0.002,  // < 0.2% non-background pixels → effectively blank
  maxContentRatio: 0.40,   // > 40% of the frame filled → too dense (signatures are sparse strokes)
  maxColorRatio: 0.12,     // > 12% strongly-coloured pixels → screenshot/photo, not ink
  maxSolidDarkRatio: 0.12, // > 12% solid very-dark pixels → large dark UI block (screenshot), not thin strokes
};

// Throws ApiError(400) when the image clearly isn't a signature.
const assertLooksLikeSignature = async (buffer) => {
  let data;
  let total;
  let channels;
  try {
    const raw = await sharp(buffer)
      .ensureAlpha() // always work in RGBA so the alpha read below is safe
      .resize(256, 256, { fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    data = raw.data;
    channels = raw.info.channels;
    total = raw.info.width * raw.info.height;
  } catch {
    throw new ApiError(400, 'The uploaded file could not be read as a valid image.');
  }

  if (!total) throw new ApiError(400, 'The uploaded image appears to be empty.');

  let content = 0;   // pixels that aren't transparent / near-white background
  let colored = 0;   // strongly-coloured pixels (signatures are near-monochrome)
  let solidDark = 0; // very dark pixels — thin ink strokes stay low; solid UI
                     // blocks (sidebars/headers) spike this, so it separates a
                     // screenshot from a genuine signature.
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = channels >= 4 ? data[i + 3] : 255;

    // Background = fully transparent OR light (white/near-white paper or canvas
    // fill). Slightly off-white scans count as background so they don't inflate
    // the content ratio.
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (a < 16 || luma >= 225) continue;

    content += 1;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 40) colored += 1;
    if (luma < 55) solidDark += 1;
  }

  const contentRatio = content / total;
  const colorRatio = colored / total;
  const solidDarkRatio = solidDark / total;

  if (contentRatio < SIGNATURE_IMAGE_LIMITS.minContentRatio) {
    throw new ApiError(400, 'This image looks blank. Please upload an actual signature.');
  }
  if (
    contentRatio > SIGNATURE_IMAGE_LIMITS.maxContentRatio ||
    colorRatio > SIGNATURE_IMAGE_LIMITS.maxColorRatio ||
    solidDarkRatio > SIGNATURE_IMAGE_LIMITS.maxSolidDarkRatio
  ) {
    throw new ApiError(
      400,
      "This image doesn't look like a signature. Please upload a clear signature — ink strokes on a plain white or transparent background. Screenshots and photos are not accepted.",
    );
  }
};

class SignatureService {
  // Upload a signature image to S3
  async uploadSignature({ userId, file, name }) {
    // Reject obvious non-signatures (blank, screenshots, photos) before doing
    // any DB work or S3 upload. This is the single chokepoint for both the
    // "Upload Image" and "Draw Signature" flows.
    await assertLooksLikeSignature(file.buffer);

    const ext = path.extname(file.originalname) || '.png';
    const s3Key = `signatures/${userId}/${Date.now()}-${generateToken(8)}${ext}`;

    // Resolve a unique display name for the signature.
    // If the caller supplied one, reject collisions; otherwise auto-generate
    // the lowest unused "Signature N" so cards are distinguishable at a glance.
    let finalName = (name || '').trim();
    if (finalName) {
      if (finalName.length > 50) throw new ApiError(400, 'Signature name must be 50 characters or less');
      const duplicate = await prisma.userSignature.findFirst({ where: { userId, name: finalName } });
      if (duplicate) throw new ApiError(409, `A signature named "${finalName}" already exists. Please choose a different name.`);
    } else {
      const existing = await prisma.userSignature.findMany({
        where: { userId },
        select: { name: true },
      });
      const used = new Set();
      for (const s of existing) {
        const m = /^Signature\s+(\d+)$/i.exec(s.name || '');
        if (m) used.add(Number(m[1]));
      }
      let n = 1;
      while (used.has(n)) n++;
      finalName = `Signature ${n}`;
    }

    await uploadToS3(file.buffer, s3Key, file.mimetype);

    const signature = await prisma.userSignature.create({
      data: {
        userId,
        name: finalName,
        signatureImagePath: s3Key,
        isDefault: false,
      },
    });

    // If this is the user's first signature, make it default
    const count = await prisma.userSignature.count({ where: { userId } });
    if (count === 1) {
      await prisma.userSignature.update({
        where: { id: signature.id },
        data: { isDefault: true },
      });
      signature.isDefault = true;
    }

    return signature;
  }

  async getUserSignatures(userId) {
    const signatures = await prisma.userSignature.findMany({
      where: { userId },
      orderBy: [
        { isDefault: 'desc' },
        { createdAt: 'desc' },
      ],
    });

    // Generate pre-signed URLs for each signature image
    const signaturesWithUrls = await Promise.all(
      signatures.map(async (sig) => {
        const imageUrl = await getSignedDownloadUrl(sig.signatureImagePath, 3600);
        return { ...sig, imageUrl };
      })
    );

    return signaturesWithUrls;
  }

  async setDefaultSignature(id, userId) {
    const signature = await prisma.userSignature.findFirst({ where: { id, userId } });
    if (!signature) throw new ApiError(404, 'Signature not found');

    // Unset all defaults
    await prisma.userSignature.updateMany({
      where: { userId },
      data: { isDefault: false },
    });

    // Set selected as default
    const updated = await prisma.userSignature.update({
      where: { id },
      data: { isDefault: true },
    });

    return updated;
  }

  async renameSignature(id, userId, name) {
    const signature = await prisma.userSignature.findFirst({ where: { id, userId } });
    if (!signature) throw new ApiError(404, 'Signature not found');

    const trimmedName = (name || '').trim();
    if (!trimmedName) throw new ApiError(400, 'Signature name is required');
    if (trimmedName.length < 2) throw new ApiError(400, 'Signature name must be at least 2 characters');
    if (trimmedName.length > 50) throw new ApiError(400, 'Signature name must be 50 characters or less');
    // Reject emojis / pictographic symbols (faces, hands, flags, etc.).
    if (/\p{Extended_Pictographic}/u.test(trimmedName)) {
      throw new ApiError(400, 'Signature name cannot contain emojis or pictographic symbols');
    }
    // Require at least one letter or digit so "!!@#" can't be saved as a name.
    if (!/[\p{L}\p{N}]/u.test(trimmedName)) {
      throw new ApiError(400, 'Signature name must contain at least one letter or number');
    }
    // Block filesystem-illegal and HTML-injection characters.
    // eslint-disable-next-line no-control-regex
    if (/[<>:"/\\|?*\x00-\x1F]/.test(trimmedName)) {
      throw new ApiError(400, 'Signature name cannot contain any of these characters: < > : " / \\ | ? *');
    }

    const duplicate = await prisma.userSignature.findFirst({
      where: { userId, name: trimmedName, NOT: { id } },
    });
    if (duplicate) {
      throw new ApiError(409, `A signature named "${trimmedName}" already exists. Please choose a different name.`);
    }

    const updated = await prisma.userSignature.update({
      where: { id },
      data: { name: trimmedName },
    });

    return updated;
  }

  async deleteSignature(id, userId) {
    const signature = await prisma.userSignature.findFirst({ where: { id, userId } });
    if (!signature) throw new ApiError(404, 'Signature not found');

    // Delete from S3
    try {
      await deleteFromS3(signature.signatureImagePath);
    } catch (err) {
      // Continue even if S3 delete fails
    }

    await prisma.userSignature.delete({ where: { id } });

    // If deleted was default, set another as default
    if (signature.isDefault) {
      const remaining = await prisma.userSignature.findFirst({ where: { userId } });
      if (remaining) {
        await prisma.userSignature.update({
          where: { id: remaining.id },
          data: { isDefault: true },
        });
      }
    }

    return { message: 'Signature deleted' };
  }

  /**
   * Get users eligible to receive signature requests from the current user,
   * filtered by role hierarchy.
   */
  async getEligibleSigners({ orgId, userId }) {
    // Any active user in the organisation (other than the requester) can be
    // asked to sign a document. The previous role-name hierarchy
    // (SIGNATURE_ROLE_HIERARCHY) only recognised the 5 built-in role names and
    // returned an empty list for any custom role — which is the norm in this
    // permission-based RBAC system — so the signer dropdown was always empty
    // for custom-role users and often empty for system roles too.
    const users = await prisma.user.findMany({
      where: {
        orgId,
        status: 'active',
        id: { not: userId },
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: { select: { id: true, name: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });

    return users;
  }

  async createSignatureRequest({ orgId, requestedBy, documentId, signerUserId, signaturePosition, reason, versionId }) {
    const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    // Block signature requests on expired or archived documents — a signer
    // shouldn't be asked to sign a doc that's already past its expiry (the
    // signed copy would be immediately stale) or that's been deleted.
    // Expiry is date-based to match the badges/reports (stored `status` can
    // lag if the cron hasn't run since expiry, so check the actual date too).
    if (document.status === 'archived') {
      throw new ApiError(400, 'Signature requests cannot be sent for archived documents.');
    }
    const isPastExpiry =
      document.expiryDate && new Date(document.expiryDate).getTime() < Date.now();
    if (document.status === 'expired' || isPastExpiry) {
      throw new ApiError(
        400,
        'Signature requests cannot be sent for expired documents. Please renew the document or upload a new version first.',
      );
    }

    // Block a duplicate active request FOR THE SAME SIGNER only — a document
    // can legitimately be sent to several people to sign in parallel, so the
    // guard is scoped by `signerUserId`, not the whole document. An existing
    // in-flight request (pending — the signer hasn't acted; forwarded — they
    // passed it on and a downstream pending request now exists) for THIS signer
    // blocks another until it finishes (signed/declined/expired) or is
    // cancelled, which stops that one signer seeing duplicate pending rows.
    // Other signers are unaffected.
    const existingActive = await prisma.signatureRequest.findFirst({
      where: {
        orgId,
        documentId,
        signerUserId,
        status: { in: [SIGNATURE_STATUS.PENDING, SIGNATURE_STATUS.FORWARDED] },
      },
      select: { id: true, status: true },
    });
    if (existingActive) {
      throw new ApiError(
        409,
        'This signer already has an active request for this document. Please wait for it to be completed, declined, or expired before sending them another.',
      );
    }

    // Get the latest version to check its file type
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId },
      orderBy: { versionNumber: 'desc' },
    });

    // Use version file type if available, otherwise use original document type
    const actualFileType = latestVersion ?
      (await this._getFileTypeFromPath(latestVersion.filePath)) || document.fileType :
      document.fileType;

    // Validate file type supports e-signatures (only PDF and images)
    const fileType = (actualFileType || '').toLowerCase();
    const isSignable = fileType.includes('pdf') || fileType.includes('image/') ||
      fileType.includes('jpeg') || fileType.includes('jpg') || fileType.includes('png') ||
      fileType.includes('gif') || fileType.includes('webp');
    if (!isSignable) {
      throw new ApiError(400,
        `E-signatures can only be requested for PDF and image files. The latest version is "${actualFileType}". Please convert it to PDF before requesting a signature.`
      );
    }

    const signer = await prisma.user.findFirst({
      where: { id: signerUserId, orgId, status: 'active' },
      include: { role: { select: { name: true } } },
    });
    if (!signer) throw new ApiError(404, 'Signer user not found');
    // Any active user in the org can be asked to sign — no rigid role-name
    // hierarchy (incompatible with custom roles, see getEligibleSigners).

    const request = await prisma.signatureRequest.create({
      data: {
        orgId,
        documentId,
        requestedBy,
        signerUserId,
        signaturePosition: signaturePosition || { x: 100, y: 100, page: 1, width: 200, height: 80 },
        reason: reason?.trim() || null,
        status: SIGNATURE_STATUS.PENDING,
      },
      include: {
        document: { select: { id: true, title: true, fileType: true } },
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        signer: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    // Notify signer about the signature request (in-app + email)
    try {
      const requesterName = `${request.requester.firstName} ${request.requester.lastName}`;
      await notificationService.createNotification({
        orgId,
        userId: signerUserId,
        type: 'signature',
        title: 'Signature Requested',
        message: `${requesterName} requested your signature on "${request.document.title}"`,
        link: `/signatures/requests`,
      });

      // Send email notification to the signer
      await emailService.sendSignatureRequest({
        to: request.signer.email,
        requesterName,
        documentTitle: request.document.title,
      });
    } catch {
      // Don't fail the main operation if notification/email fails
    }

    return request;
  }

  async getSignatureRequests({ orgId, userId, status, type = 'received' }) {
    const where = { orgId };
    if (status) where.status = status;

    if (type === 'received') {
      where.signerUserId = userId;
    } else if (type === 'sent') {
      where.requestedBy = userId;
    }

    const requests = await prisma.signatureRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { id: true, title: true, fileType: true, filePath: true } },
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        signer: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    // For every request whose own status is "forwarded", walk the chain
    // forward (via the next request's forwardedFrom link) until we hit a
    // terminal status (signed / declined / expired / pending). Surface that
    // terminal state on the parent so the UI can show the user what actually
    // happened to the document after they forwarded it — and download the
    // signed PDF when the chain ends in "signed".
    const enriched = await Promise.all(
      requests.map(async (r) => {
        if (r.status !== SIGNATURE_STATUS.FORWARDED) return r;
        const terminal = await this._resolveForwardedChainTerminal(r.id);
        if (!terminal) return r;
        return {
          ...r,
          forwardedChain: {
            terminalRequestId: terminal.id,
            terminalStatus: terminal.status,
            signedFilePath: terminal.signedFilePath || null,
            signedAt: terminal.signedAt || null,
            terminalSignerName: terminal.signer
              ? `${terminal.signer.firstName} ${terminal.signer.lastName}`.trim()
              : null,
          },
        };
      }),
    );

    return enriched;
  }

  /**
   * Walk a forwarded request's chain forward until we find the request that
   * was NOT itself forwarded (i.e. its status is signed / declined / expired /
   * pending). Bounded iteration so a cyclic data anomaly can't hang the API.
   */
  async _resolveForwardedChainTerminal(startId) {
    let currentId = startId;
    let terminal = null;
    for (let depth = 0; depth < 20; depth++) {
      const next = await prisma.signatureRequest.findFirst({
        where: { forwardedFrom: currentId },
        include: {
          signer: { select: { firstName: true, lastName: true } },
        },
      });
      if (!next) break;
      terminal = next;
      if (next.status !== SIGNATURE_STATUS.FORWARDED) break;
      currentId = next.id;
    }
    return terminal;
  }

  /**
   * Helper: stream S3 body to Buffer
   */
  _getFileTypeFromPath(filePath) {
    if (!filePath) return null;
    const ext = filePath.split('.').pop()?.toLowerCase();
    const mimeMap = {
      pdf: 'application/pdf',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
      webp: 'image/webp',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    return mimeMap[ext] || null;
  }

  async _s3ToBuffer(s3Key, label = 'file') {
    try {
      const response = await getFromS3(s3Key);
      const chunks = [];
      for await (const chunk of response.Body) {
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (err) {
      if (err.name === 'NoSuchKey' || err.Code === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        throw new ApiError(404, `The ${label} could not be found in storage. It may have been deleted or moved.`);
      }
      throw new ApiError(500, `Failed to retrieve ${label} from storage: ${err.message}`);
    }
  }

  async signDocument({ orgId, userId, requestId, signatureId, signaturePosition, signaturePositions }) {
    const request = await prisma.signatureRequest.findFirst({
      where: { id: requestId, orgId, signerUserId: userId },
      include: { document: true },
    });
    if (!request) throw new ApiError(404, 'Signature request not found');
    if (request.status !== SIGNATURE_STATUS.PENDING) {
      throw new ApiError(400, 'This request has already been processed');
    }

    const signature = await prisma.userSignature.findFirst({ where: { id: signatureId, userId } });
    if (!signature) throw new ApiError(404, 'Signature not found');

    // Use the latest version's file if available, otherwise use original document
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId: request.document.id },
      orderBy: { versionNumber: 'desc' },
    });
    const filePathToSign = latestVersion ? latestVersion.filePath : request.document.filePath;

    // Get document file from S3
    const docBuffer = await this._s3ToBuffer(filePathToSign, 'document file');

    // Get signature image from S3
    const sigBuffer = await this._s3ToBuffer(signature.signatureImagePath, 'signature image');

    const { PDFDocument, degrees } = await import('pdf-lib');

    // Determine if the document is a PDF or an image (use latest version's type)
    const actualFileType = latestVersion
      ? (this._getFileTypeFromPath(latestVersion.filePath) || request.document.fileType || '')
      : (request.document.fileType || '');
    const fileType = actualFileType.toLowerCase();
    const isPdf = fileType.includes('pdf');
    const isImage = fileType.includes('image/') || fileType.includes('jpeg') || fileType.includes('jpg') || fileType.includes('png') || fileType.includes('gif') || fileType.includes('webp');

    let pdfDoc;

    if (isPdf) {
      // Load the existing PDF
      try {
        pdfDoc = await PDFDocument.load(docBuffer);
      } catch (err) {
        throw new ApiError(400, 'Failed to load the PDF document. The file may be corrupted.');
      }
    } else if (isImage) {
      // For images: create a new PDF and embed the image as the first page
      pdfDoc = await PDFDocument.create();
      let docImage;
      try {
        // pdf-lib only supports PNG and JPG natively.
        // GIF, WebP, and other formats must be converted to PNG first using sharp.
        const needsConversion = fileType.includes('gif') || fileType.includes('webp');
        const imageBuffer = needsConversion
          ? await sharp(docBuffer, { animated: false }).flatten({ background: '#ffffff' }).png().toBuffer()
          : docBuffer;

        const embedAsPng = fileType.includes('png') || needsConversion;
        if (embedAsPng) {
          docImage = await pdfDoc.embedPng(imageBuffer);
        } else {
          docImage = await pdfDoc.embedJpg(imageBuffer);
        }
      } catch {
        // Fallback: force convert any image to PNG via sharp and retry
        try {
          const fallbackPng = await sharp(docBuffer, { animated: false })
            .flatten({ background: '#ffffff' })
            .png()
            .toBuffer();
          docImage = await pdfDoc.embedPng(fallbackPng);
        } catch (convErr) {
          console.error('Image conversion error:', convErr?.message);
          throw new ApiError(400, `Failed to process the document image (${fileType}). Please try converting it to PNG or JPEG before requesting a signature.`);
        }
      }
      // Create a page sized to the image (scale to fit A4 if too large)
      const maxWidth = 595;   // A4 width in points
      const maxHeight = 842;  // A4 height in points
      let imgWidth = docImage.width;
      let imgHeight = docImage.height;
      const scaleW = maxWidth / imgWidth;
      const scaleH = maxHeight / imgHeight;
      const scale = Math.min(scaleW, scaleH, 1); // Don't upscale
      imgWidth = imgWidth * scale;
      imgHeight = imgHeight * scale;
      const page = pdfDoc.addPage([Math.max(imgWidth, maxWidth), Math.max(imgHeight, maxHeight)]);
      // Anchor the image to the top of the page so the layout matches the
      // frontend preview (PdfPreview.jsx renders the image flush to the top of
      // its A4 container, with whitespace below for signature placement).
      // Centering it here would shift the image down by half the empty space,
      // causing signatures dropped "just below" the image on screen to land in
      // the page's bottom margin in the signed PDF.
      const xOffset = (page.getWidth() - imgWidth) / 2;
      const yOffset = page.getHeight() - imgHeight;
      page.drawImage(docImage, { x: xOffset, y: yOffset, width: imgWidth, height: imgHeight });
    } else {
      throw new ApiError(400, `E-signatures can only be applied to PDF and image files. This document is "${fileType}".`);
    }

    // Embed the signature image
    // Signature images can be PNG, JPG, or WebP — convert WebP/other formats to PNG first
    let sigImage;
    let processedSigBuffer = sigBuffer;
    try {
      // Detect if signature image needs conversion (WebP, GIF, or other non-PNG/JPG formats)
      const sigMime = (signature.signatureImagePath || '').toLowerCase();
      const sigNeedsConversion = sigMime.includes('webp') || sigMime.includes('gif');
      if (sigNeedsConversion) {
        processedSigBuffer = await sharp(sigBuffer).png().toBuffer();
      }
    } catch {
      // If detection/conversion fails, try embedding as-is
    }
    try {
      sigImage = await pdfDoc.embedPng(processedSigBuffer);
    } catch {
      try {
        sigImage = await pdfDoc.embedJpg(processedSigBuffer);
      } catch {
        // Last resort: force convert to PNG via sharp and try again
        try {
          const forcePng = await sharp(sigBuffer).png().toBuffer();
          sigImage = await pdfDoc.embedPng(forcePng);
        } catch {
          throw new ApiError(400, 'Failed to process the signature image. Please try uploading a new signature in PNG or JPEG format.');
        }
      }
    }

    // Build array of positions to stamp (supports multi-page signing)
    let positionsToStamp = [];

    if (Array.isArray(signaturePositions) && signaturePositions.length > 0) {
      // New multi-page format: array of { page, x, y, width, height }
      positionsToStamp = signaturePositions;
    } else if (signaturePosition) {
      // Single position override from signer
      positionsToStamp = Array.isArray(signaturePosition) ? signaturePosition : [signaturePosition];
    } else if (request.signaturePosition) {
      // Fallback to stored request position
      const stored = request.signaturePosition;
      positionsToStamp = Array.isArray(stored) ? stored : [stored];
    } else {
      // Default
      positionsToStamp = [{ page: 1, x: 100, y: 100, width: 200, height: 80 }];
    }

    // Stamp signature on each specified position
    const pages = pdfDoc.getPages();
    for (const rawPos of positionsToStamp) {
      const pos = {
        page: Number(rawPos.page) || 1,
        x: Number(rawPos.x) || 100,
        y: Number(rawPos.y) || 100,
        width: Number(rawPos.width) || 200,
        height: Number(rawPos.height) || 80,
      };
      const pageIndex = pos.page - 1;
      const targetPage = (pageIndex >= 0 && pageIndex < pages.length)
        ? pages[pageIndex]
        : pages[pages.length - 1];

      // The frontend captures coordinates against the visually-rendered page
      // (PDF.js applies the page's /Rotate property when computing its viewport).
      // pdf-lib's getSize() and drawImage operate in the underlying MediaBox space,
      // so a rotated source page would cause the signature to render at the wrong
      // angle. Detect the page's rotation and remap (x, y, width, height) and the
      // image orientation so it appears upright relative to the visible page.
      const rotation = ((targetPage.getRotation().angle % 360) + 360) % 360;
      // The signing preview (PDF.js) positions the signature against the page's
      // VISIBLE crop box, whereas pdf-lib's getSize()/drawImage use the MEDIA box
      // at raw user-space origin. When a PDF sets a CropBox that differs from its
      // MediaBox — or a MediaBox with a non-zero origin, both common in
      // certificate/design exports — the two disagree, so drawing at the raw
      // (x, y) lands the signature away from where the signer placed it. Anchor
      // to the crop box (its size AND origin) so the stamp matches the preview
      // exactly. getCropBox() falls back to the MediaBox, so for the common case
      // (CropBox == MediaBox at origin 0,0) this equals the old getSize() path
      // and ordinary PDFs are unaffected.
      const cropBox = targetPage.getCropBox();
      const mediaW = cropBox.width;
      const mediaH = cropBox.height;
      const ox = cropBox.x;
      const oy = cropBox.y;

      let drawOpts;
      if (rotation === 90) {
        // Visible page is media rotated 90° clockwise.
        // Visible (vx, vy) with sig size (vw, vh) maps to media-space rectangle
        // anchored so that the image, drawn with rotate=90°, lands at the right
        // visual position.
        drawOpts = {
          x: ox + mediaW - pos.y - pos.height,
          y: oy + pos.x,
          width: pos.width,
          height: pos.height,
          rotate: degrees(90),
        };
      } else if (rotation === 180) {
        drawOpts = {
          x: ox + mediaW - pos.x - pos.width,
          y: oy + mediaH - pos.y - pos.height,
          width: pos.width,
          height: pos.height,
          rotate: degrees(180),
        };
      } else if (rotation === 270) {
        drawOpts = {
          x: ox + pos.y,
          y: oy + mediaH - pos.x - pos.width,
          width: pos.width,
          height: pos.height,
          rotate: degrees(270),
        };
      } else {
        // rotation === 0 — straight passthrough (plus crop-box origin offset)
        drawOpts = {
          x: ox + pos.x,
          y: oy + pos.y,
          width: pos.width,
          height: pos.height,
        };
      }

      targetPage.drawImage(sigImage, drawOpts);
    }

    const signedPdfBytes = await pdfDoc.save();
    const signedBuffer = Buffer.from(signedPdfBytes);

    // Upload signed PDF to S3
    const signedKey = `${request.document.orgId}/signed/${Date.now()}-${generateToken(8)}.pdf`;
    await uploadToS3(signedBuffer, signedKey, 'application/pdf');

    // Update request
    const updated = await prisma.signatureRequest.update({
      where: { id: requestId },
      data: {
        status: SIGNATURE_STATUS.SIGNED,
        signedFilePath: signedKey,
        signedAt: new Date(),
      },
      include: {
        document: { select: { id: true, title: true } },
        requester: { select: { id: true, firstName: true, lastName: true } },
        signer: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    // Notify requester that document was signed
    try {
      const signerName = `${updated.signer.firstName} ${updated.signer.lastName}`;
      await notificationService.createNotification({
        orgId,
        userId: updated.requester.id,
        type: 'signature',
        title: 'Document Signed',
        message: `${signerName} signed "${updated.document.title}"`,
        link: `/documents/${updated.document.id}`,
      });

      // Walk the forwarding chain backwards (this request's forwardedFrom,
      // and that ancestor's forwardedFrom, ...). Every signer in the chain
      // had the request on their plate at some point and should know the
      // outcome — otherwise their "Received" tab keeps the document stuck
      // at "Forwarded" with no way to learn it was eventually signed.
      const notified = new Set([updated.requester.id]);
      let ancestorId = request.forwardedFrom;
      for (let depth = 0; depth < 20 && ancestorId; depth++) {
        const ancestor = await prisma.signatureRequest.findUnique({
          where: { id: ancestorId },
          select: { signerUserId: true, forwardedFrom: true },
        });
        if (!ancestor) break;
        if (!notified.has(ancestor.signerUserId)) {
          notified.add(ancestor.signerUserId);
          await notificationService.createNotification({
            orgId,
            userId: ancestor.signerUserId,
            type: 'signature',
            title: 'Forwarded Document Signed',
            message: `${signerName} signed "${updated.document.title}" that you forwarded`,
            link: `/signatures/requests`,
          });
        }
        ancestorId = ancestor.forwardedFrom;
      }
    } catch {
      // Don't fail the main operation if notification fails
    }

    return updated;
  }

  async declineSignature({ orgId, userId, requestId, reason }) {
    const request = await prisma.signatureRequest.findFirst({
      where: { id: requestId, orgId, signerUserId: userId },
    });
    if (!request) throw new ApiError(404, 'Signature request not found');
    if (request.status !== SIGNATURE_STATUS.PENDING) {
      throw new ApiError(400, 'This request has already been processed');
    }

    const updated = await prisma.signatureRequest.update({
      where: { id: requestId },
      data: {
        status: SIGNATURE_STATUS.DECLINED,
        declineReason: reason || null,
      },
      include: {
        document: { select: { id: true, title: true } },
        requester: { select: { id: true, firstName: true, lastName: true } },
        signer: { select: { id: true, firstName: true, lastName: true } },
      },
    });

    // Notify requester that signature was declined
    try {
      const signerName = `${updated.signer.firstName} ${updated.signer.lastName}`;
      await notificationService.createNotification({
        orgId,
        userId: updated.requester.id,
        type: 'signature',
        title: 'Signature Declined',
        message: `${signerName} declined to sign "${updated.document.title}"${reason ? `: ${reason}` : ''}`,
        link: `/documents/${updated.document.id}`,
      });
    } catch {
      // Don't fail the main operation if notification fails
    }

    return updated;
  }

  /**
   * Forward a pending signature request to another active org user for signing.
   * Marks the original request as "forwarded" and creates a new request in the chain.
   */
  async forwardSignatureRequest({ orgId, userId, requestId, newSignerUserId, note }) {
    // Only the current signer can forward
    const request = await prisma.signatureRequest.findFirst({
      where: { id: requestId, orgId, signerUserId: userId },
      include: {
        document: { select: { id: true, title: true, fileType: true } },
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        signer: { select: { id: true, firstName: true, lastName: true, email: true, role: { select: { name: true } } } },
      },
    });
    if (!request) throw new ApiError(404, 'Signature request not found');
    if (request.status !== SIGNATURE_STATUS.PENDING) {
      throw new ApiError(400, 'Only pending requests can be forwarded');
    }

    // Prevent forwarding loops (bug 0014087): a request must go to a *different*
    // authority — never back to the person who originally requested the
    // signature, and never to the current signer themselves.
    if (newSignerUserId === request.requestedBy) {
      throw new ApiError(400, 'You cannot forward this request back to the original requester.');
    }
    if (newSignerUserId === userId) {
      throw new ApiError(400, 'You cannot forward a request to yourself.');
    }

    // Validate new signer exists
    const newSigner = await prisma.user.findFirst({
      where: { id: newSignerUserId, orgId, status: 'active' },
      include: { role: { select: { name: true } } },
    });
    if (!newSigner) throw new ApiError(404, 'New signer not found');
    // Forwarding is allowed to any active user in the org — no rigid
    // role-name hierarchy (incompatible with custom roles).

    // Mark original request as forwarded
    await prisma.signatureRequest.update({
      where: { id: requestId },
      data: {
        status: SIGNATURE_STATUS.FORWARDED,
        forwardedBy: userId,
      },
    });

    // Create new request in the chain
    const newRequest = await prisma.signatureRequest.create({
      data: {
        orgId,
        documentId: request.documentId,
        requestedBy: request.requestedBy, // original requester stays the same
        signerUserId: newSignerUserId,
        signaturePosition: request.signaturePosition,
        status: SIGNATURE_STATUS.PENDING,
        forwardedFrom: requestId,
        forwardedBy: userId,
        forwardNote: note || null,
      },
      include: {
        document: { select: { id: true, title: true } },
        requester: { select: { id: true, firstName: true, lastName: true, email: true } },
        signer: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    });

    // Notify new signer
    try {
      const forwarderName = `${request.signer.firstName} ${request.signer.lastName}`;
      await notificationService.createNotification({
        orgId,
        userId: newSignerUserId,
        type: 'signature',
        title: 'Signature Request Forwarded to You',
        message: `${forwarderName} forwarded a signature request for "${request.document.title}" to you`,
        link: '/signatures/requests',
      });

      await emailService.sendSignatureRequest({
        to: newSigner.email,
        requesterName: forwarderName,
        documentTitle: request.document.title,
      });
    } catch {
      // Don't fail if notification/email fails
    }

    return newRequest;
  }

  /**
   * Retrieve the original document as a buffer for preview when signing.
   * Uses _s3ToBuffer for reliable retrieval (avoids stream piping issues).
   * Bypasses download restrictions since the signer must see the document.
   */
  async getDocumentPreview({ requestId, userId }) {
    const request = await prisma.signatureRequest.findFirst({
      where: {
        id: requestId,
        OR: [
          { signerUserId: userId },
          { requestedBy: userId },
        ],
      },
      include: {
        document: { select: { id: true, title: true, fileType: true, filePath: true } },
      },
    });

    if (!request) throw new ApiError(404, 'Signature request not found');
    if (!request.document?.filePath) {
      throw new ApiError(404, 'Document file path is missing. The document may have been deleted.');
    }

    // Use the latest version's file if available
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId: request.document.id },
      orderBy: { versionNumber: 'desc' },
    });
    const filePathToUse = latestVersion ? latestVersion.filePath : request.document.filePath;

    // Determine the actual mime type from the file being served
    const actualMimeType = latestVersion
      ? (this._getFileTypeFromPath(latestVersion.filePath) || request.document.fileType || 'application/pdf')
      : (request.document.fileType || 'application/pdf');

    const buffer = await this._s3ToBuffer(filePathToUse, 'document file');

    return {
      buffer,
      mimeType: actualMimeType,
      fileName: request.document.title || 'document',
    };
  }

  /**
   * Download the signed document PDF
   * Both requester and signer can download
   */
  async downloadSignedDocument({ orgId, userId, requestId }) {
    const request = await prisma.signatureRequest.findFirst({
      where: { id: requestId, orgId },
      include: {
        document: { select: { id: true, title: true } },
      },
    });

    if (!request) throw new ApiError(404, 'Signature request not found');
    if (request.status !== SIGNATURE_STATUS.SIGNED || !request.signedFilePath) {
      throw new ApiError(400, 'This document has not been signed yet');
    }

    // Authorize: requester, terminal signer, OR any upstream signer in the
    // forwarding chain. Without the upstream check a user who forwarded a
    // request couldn't download the signed result, which is exactly the
    // visibility gap the tester flagged.
    const allowedUserIds = new Set([request.requestedBy, request.signerUserId]);
    let ancestorId = request.forwardedFrom;
    for (let depth = 0; depth < 20 && ancestorId; depth++) {
      const ancestor = await prisma.signatureRequest.findUnique({
        where: { id: ancestorId },
        select: { signerUserId: true, forwardedFrom: true },
      });
      if (!ancestor) break;
      allowedUserIds.add(ancestor.signerUserId);
      ancestorId = ancestor.forwardedFrom;
    }
    if (!allowedUserIds.has(userId)) {
      throw new ApiError(404, 'Signature request not found');
    }

    // Get signed file from S3
    try {
      const s3Response = await getFromS3(request.signedFilePath);
      const fileName = `${request.document.title || 'document'} (signed).pdf`;

      return {
        stream: s3Response.Body,
        fileName,
        mimeType: 'application/pdf',
      };
    } catch (err) {
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        throw new ApiError(404, 'The signed document could not be found in storage.');
      }
      throw new ApiError(500, 'Failed to retrieve signed document');
    }
  }
}

export default new SignatureService();
