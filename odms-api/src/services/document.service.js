import path from 'path';
import crypto from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { paginate, formatPaginationResponse } from '../utils/helpers.js';
import { DOCUMENT_STATUS, DOCUMENT_VISIBILITY, PLAN_LIMITS, ATTACHMENT_ONLY_MIME_TYPES } from '../utils/constants.js';
import { getSystemSettings } from '../utils/systemSettings.js';
import { buildVisibilityFilter, checkVisibilityAccess, canEditDocument } from '../utils/visibilityFilter.js';
import { getForbiddenDocumentIds, resolveDocumentAccess } from '../utils/documentAccess.js';
import { uploadToS3, getFromS3, getSignedDownloadUrl, deleteFromS3 } from '../config/s3.js';
import { generateToken } from '../utils/helpers.js';
import { processDocumentExpiry } from '../jobs/expiryReminder.job.js';
import auditService from './audit.service.js';
import notificationService from './notification.service.js';
import emailService from './email.service.js';

// Extension → MIME fallback, used to infer a served file's type from its S3 key
// when no stored MIME is available (older versions predating DocumentVersion.fileType).
const EXT_MIME_MAP = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain', '.csv': 'text/csv',
};

// Resolve the MIME type of the file ACTUALLY being served. `document.fileType`
// is the original upload's real mimetype and is authoritative ONLY for the
// original file — it goes stale the moment a newer version of a different type
// is added (e.g. a PDF replacing a PPTX), which made e-signature previews of a
// PDF version render as "Unsupported File Type". So: prefer the served
// version's own stored fileType, then infer from the served file's extension
// (for versions predating that field), and only use document.fileType for the
// original file.
const resolveServedMime = (document, latestVersion, filePath) => {
  const keyExt = path.extname(filePath || '').toLowerCase();
  const servingOriginal = !latestVersion || latestVersion.filePath === document.filePath;
  return (
    latestVersion?.fileType
    || (servingOriginal ? document.fileType : EXT_MIME_MAP[keyExt])
    || EXT_MIME_MAP[keyExt]
    || document.fileType
    || 'application/octet-stream'
  );
};

// Reconcile a document's stored `status` with its actual expiry date so the
// status tag NEVER disagrees with the "X days left / expired" badge:
//   • stored "expired" but expiry is still in the future  → show "active"
//   • stored "active"  but expiry has already passed       → show "expired"
// Archived is left untouched. Compares at start-of-day (matches the frontend
// getExpiryStatus + the expiry job), so time-of-day can't cause an off-by-one.
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const withEffectiveStatus = (doc) => {
  if (!doc || doc.status === 'archived' || !doc.expiryDate) return doc;
  // expiryDate is now stored as the LAST millisecond of the selecting user's
  // local expiry day (see toEndOfDay above). So a straight comparison against
  // `Date.now()` is correct: the doc is past expiry the instant the stored
  // timestamp has elapsed — which is exactly midnight in the user's local
  // timezone, the day after their picked date.
  const isPast = Date.now() > new Date(doc.expiryDate).getTime();
  if (isPast && doc.status !== 'expired') return { ...doc, status: 'expired' };
  if (!isPast && doc.status === 'expired') return { ...doc, status: 'active' };
  return doc;
};

/**
 * Normalize an expiry/renewal date input to the END of the selecting user's
 * LOCAL calendar day.
 *
 * The frontend sends `dayjs(date).toISOString()`, which is the user's LOCAL
 * start-of-day expressed as UTC (e.g. "Jun 30" picked in IST → "2026-06-29T18:30Z").
 * Adding (24h − 1ms) yields the last millisecond of that local day in UTC
 * ("2026-06-30T18:29:59.999Z" = "Jun 30 23:59:59.999 IST"). This is the
 * timezone-safe way to express "valid through the entire local Jun 30."
 *
 * The previous implementation used `setUTCHours(23, 59, 59, 999)` which
 * mutates the UTC hours, NOT the local hours — for east-of-UTC users it
 * turned "Jun 30" into "Jun 30 05:29 AM local," making documents look
 * expired hours after creation even though the UI said "expires today."
 */
const MS_PER_DAY_TOEOD = 24 * 60 * 60 * 1000;
const toEndOfDay = (dateInput) => {
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return d; // let caller / DB handle invalid input
  return new Date(d.getTime() + MS_PER_DAY_TOEOD - 1);
};

// Minimum allowed renewal date = the day after the expiry date. A document can
// be renewed as soon as it has expired (i.e. the very next day), so the only
// rule is that the renewal date falls after the expiry date.
const RENEWAL_MIN_GAP_DAYS = 1;
const minRenewalDate = (expiry) => {
  const d = new Date(expiry);
  d.setUTCDate(d.getUTCDate() + RENEWAL_MIN_GAP_DAYS);
  return d;
};

// A reminder of N days before expiry only fires if the document is at least N
// days from expiring; otherwise the reminder date is already in the past and can
// never be sent in time (bug 0017111). `daysUntilExpiry` uses the same formula
// as the expiry job's `daysLeft` (expiry is stored as end-of-day, see
// toEndOfDay), so this check agrees with when reminders actually fire.
const MS_PER_DAY_REMINDER = 24 * 60 * 60 * 1000;
const assertReminderWithinExpiry = (expiryEndOfDay, reminderDays) => {
  if (!expiryEndOfDay || !reminderDays) return;
  const daysUntilExpiry =
    Math.ceil((new Date(expiryEndOfDay).getTime() - Date.now()) / MS_PER_DAY_REMINDER) - 1;
  if (reminderDays > daysUntilExpiry) {
    throw new ApiError(
      400,
      daysUntilExpiry <= 0
        ? 'The document expires today or has already expired, so a reminder cannot be scheduled. Clear the Reminder Days field.'
        : `The document expires in ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'}, so a ${reminderDays}-day reminder cannot be sent in time. Choose ${daysUntilExpiry} days or fewer.`,
    );
  }
};

class DocumentService {
  /**
   * Generate SHA-256 hash from a buffer
   */
  _hashBuffer(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * Build the S3 key for a document file
   * Format: {orgId}/documents/{timestamp}-{random}{ext}
   */
  _buildS3Key(orgId, originalname, subDir = 'documents') {
    const ext = path.extname(originalname);
    const uniqueName = `${Date.now()}-${generateToken(8)}${ext}`;
    return `${orgId}/${subDir}/${uniqueName}`;
  }

  /**
   * Create a new document with file upload to S3
   */
  async createDocument({
    orgId,
    userId,
    title,
    description,
    file,
    categoryId,
    folderId,
    departmentId,
    expiryDate,
    renewalDate,
    reminderDaysBefore,
    isRenewable,
    tagIds,
    metadata,
    visibility,
    notes,
    isTemplate,
    // Optional upload-time restriction: { isRestricted, entries:[{subjectType,
    // subjectId, canView, canDownload, canEdit, canDelete, expiresAt}] }. When
    // set, the document is created and its access list written in one step.
    access,
  }) {
    if (!file) {
      throw new ApiError(400, 'File is required');
    }

    // ── Max file size check (from system settings) ───────────────────────────
    const { maxFileSizeMb } = await getSystemSettings();
    const maxFileSizeBytes = maxFileSizeMb * 1024 * 1024;
    if (file.size > maxFileSizeBytes) {
      throw new ApiError(
        413,
        `File size exceeds the maximum allowed limit of ${maxFileSizeMb} MB. Your file is ${(file.size / (1024 * 1024)).toFixed(1)} MB.`
      );
    }
    // ────────────────────────────────────────────────────────────────────────

    // ── Storage limit check ──────────────────────────────────────────────────
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { subscriptionPlan: true, storageLimit: true },
    });

    if (org) {
      // Use org.storageLimit if set, otherwise fall back to PLAN_LIMITS
      const planKey = org.subscriptionPlan || 'free';
      const planLimit = PLAN_LIMITS[planKey];
      const storageLimit = org.storageLimit
        ? Number(org.storageLimit)
        : (planLimit?.maxStorageBytes ?? null);

      // null = unlimited (enterprise)
      if (storageLimit !== null) {
        const storageUsed = await prisma.document.aggregate({
          where: { orgId },
          _sum: { fileSize: true },
        });
        const usedBytes = Number(storageUsed._sum.fileSize || 0);
        const newFileSize = file.size;

        if (usedBytes + newFileSize > storageLimit) {
          const usedGB = (usedBytes / (1024 ** 3)).toFixed(2);
          const limitGB = (storageLimit / (1024 ** 3)).toFixed(0);
          throw new ApiError(
            403,
            `Storage limit reached. You have used ${usedGB} GB of your ${limitGB} GB ${planKey} plan limit. Please upgrade your plan to upload more files.`
          );
        }
      }
    }
    // ────────────────────────────────────────────────────────────────────────

    // file.buffer is available from multer memory storage
    const fileBuffer = file.buffer;
    const fileHash = this._hashBuffer(fileBuffer);

    // Upload to S3
    const s3Key = this._buildS3Key(orgId, file.originalname);
    await uploadToS3(fileBuffer, s3Key, file.mimetype);

    // Validate visibility + departmentId combo
    const docVisibility = visibility || DOCUMENT_VISIBILITY.ORGANIZATION;
    if (docVisibility === DOCUMENT_VISIBILITY.DEPARTMENT && !departmentId) {
      throw new ApiError(400, 'Department is required when visibility is set to "department"');
    }

    // Build document data — store S3 key as filePath
    const documentData = {
      orgId,
      title,
      description: description || null,
      filePath: s3Key,
      fileType: file.mimetype,
      fileSize: file.size,
      fileHash,
      uploadedBy: userId,
      status: DOCUMENT_STATUS.ACTIVE,
      visibility: docVisibility,
      reminderDaysBefore: reminderDaysBefore || 30,
      isRenewable: isRenewable || false,
      metadata: metadata || null,
      isTemplate: isTemplate === true || isTemplate === 'true',
    };

    if (categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: categoryId, orgId },
      });
      if (!category) {
        throw new ApiError(404, 'Category not found');
      }
      documentData.categoryId = categoryId;
    }

    if (folderId) {
      const folder = await prisma.folder.findFirst({
        where: { id: folderId, orgId },
      });
      if (!folder) {
        throw new ApiError(404, 'Folder not found');
      }
      documentData.folderId = folderId;
    }

    if (departmentId) {
      const department = await prisma.department.findFirst({
        where: { id: departmentId, orgId },
      });
      if (!department) {
        throw new ApiError(404, 'Department not found');
      }
      documentData.departmentId = departmentId;
    }

    if (expiryDate) {
      documentData.expiryDate = toEndOfDay(expiryDate);
    }

    if (renewalDate) {
      documentData.renewalDate = toEndOfDay(renewalDate);
    }

    // The renewal date must be after the expiry date.
    // Validate server-side so the rule holds even if the client is bypassed.
    if (documentData.renewalDate && !documentData.expiryDate) {
      throw new ApiError(400, 'Please set an Expiry Date before setting a Renewal Date.');
    }
    if (documentData.renewalDate && documentData.expiryDate &&
        documentData.renewalDate < minRenewalDate(documentData.expiryDate)) {
      throw new ApiError(400, 'Renewal Date must be after the Expiry Date.');
    }

    // A reminder longer than the days left until expiry can never fire in time.
    assertReminderWithinExpiry(documentData.expiryDate, documentData.reminderDaysBefore);

    if (tagIds && tagIds.length > 0) {
      const tags = await prisma.tag.findMany({
        where: { id: { in: tagIds }, orgId },
      });
      if (tags.length !== tagIds.length) {
        throw new ApiError(400, 'One or more tags are invalid');
      }
      documentData.tagIds = tagIds;
    }

    const document = await prisma.document.create({
      data: documentData,
      include: {
        uploader: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            avatar: true,
          },
        },
        category: true,
        folder: true,
        department: true,
        tags: true,
      },
    });

    // Create v1 in DocumentVersion table for the original file. Use the
    // user-supplied notes when present, otherwise fall back to the default label.
    await prisma.documentVersion.create({
      data: {
        documentId: document.id,
        versionNumber: 1,
        filePath: s3Key,
        fileSize: file.size,
        fileType: file.mimetype || null,
        changeNotes: (notes && notes.trim()) ? notes.trim() : 'Original document.',
        createdBy: userId,
      },
    });

    // Optional upload-time restriction. Writing the ACL here (rather than making
    // the user open the doc afterwards and set it) keeps "restrict on upload" a
    // single action. Uploader context (no roleName) skips setDocumentAccess's
    // manage-permission guard — the uploader may always restrict their own doc.
    if (access && access.isRestricted) {
      try {
        await this.setDocumentAccess(document.id, orgId, access, { userId });
        document.isRestricted = true;
      } catch (err) {
        // Don't fail the whole upload if the ACL is malformed — the document is
        // already saved; the user can fix access from the detail page.
        console.error('Upload-time access set failed:', err.message);
      }
    }

    // If the uploaded document already falls within the 30-day expiry warning
    // window (or is already past its expiry), fire off the expiry check now so
    // the uploader / org admin / super admin get an immediate in-app
    // notification. Without this, they'd have to wait for the daily 8 AM cron.
    // Fire-and-forget so we don't block the upload response.
    if (document.expiryDate) {
      processDocumentExpiry(document.id).catch((err) =>
        console.error('On-create expiry check failed:', err),
      );
    }

    return document;
  }

  /**
   * Get all documents with pagination, search, and filters
   */
  async getAllDocuments({
    orgId,
    page = 1,
    limit = 20,
    search,
    status,
    categoryId,
    folderId,
    departmentId,
    expiryBefore,
    expiryAfter,
    isTemplate,
    sortBy,
    sortOrder,
    // Visibility context
    userId,
    userDepartmentId,
    roleName,
    roleId,
    visibility: visibilityFilter,
  }) {
    const { skip, take } = paginate(page, limit);

    // Build base where clause with visibility enforcement
    const where = buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName });

    // Handle search — must combine with visibility OR using AND
    if (search) {
      const orConditions = [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { visibility: { contains: search, mode: 'insensitive' } },
          { fileType: { contains: search, mode: 'insensitive' } },
          { folder: { name: { contains: search, mode: 'insensitive' } } },
      ];
      // "Root" means documents without a folder
      if (search.toLowerCase() === 'root') {
        orConditions.push({ folderId: null });
      }
      const searchCondition = { OR: orConditions };
      if (where.OR) {
        // Visibility already has OR conditions, combine with AND
        where.AND = [
          { OR: where.OR },
          searchCondition,
        ];
        delete where.OR;
      } else {
        where.OR = searchCondition.OR;
      }
    }

    // Optional filter by visibility level
    if (visibilityFilter) {
      where.visibility = visibilityFilter;
    }

    if (status) {
      where.status = status;
    } else {
      where.status = { not: DOCUMENT_STATUS.ARCHIVED };
    }

    if (categoryId) {
      where.categoryId = categoryId;
    }

    if (folderId) {
      where.folderId = folderId;
    }

    if (departmentId) {
      where.departmentId = departmentId;
    }

    // Forms & Templates: filter to (or exclude) template-flagged documents.
    if (isTemplate === true || isTemplate === 'true') {
      where.isTemplate = true; // only templates (explicit true)
    } else if (isTemplate === false || isTemplate === 'false') {
      // Hide templates → everything that ISN'T a template. Prisma's `{ not: true }`
      // excludes nulls, and existing docs predate the field (null/absent), so we
      // must match false OR null OR unset explicitly (the MongoDB isSet gotcha).
      // AND it in so it composes with the visibility OR / search AND already set.
      const notTemplate = { OR: [{ isTemplate: false }, { isTemplate: null }, { isTemplate: { isSet: false } }] };
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        notTemplate,
      ];
    }

    // Secure Folders & Documents: hide documents the viewer isn't allowed to see
    // — those in restricted folders they lack access to, or restricted documents
    // they aren't granted. Applied as an id exclusion on top of the visibility
    // filter. Admins/HR get an empty list, so this is a no-op for them.
    const forbiddenIds = await getForbiddenDocumentIds(orgId, { userId, roleId, roleName });
    if (forbiddenIds.length) {
      where.id = { notIn: forbiddenIds };
    }

    if (expiryBefore || expiryAfter) {
      where.expiryDate = {};
      if (expiryBefore) {
        where.expiryDate.lte = new Date(expiryBefore);
      }
      if (expiryAfter) {
        where.expiryDate.gte = new Date(expiryAfter);
      }
    }

    // Build sort order
    const allowedSortFields = ['title', 'fileSize', 'updatedAt', 'createdAt', 'visibility', 'expiryDate'];
    const order = sortBy && allowedSortFields.includes(sortBy)
      ? { [sortBy]: sortOrder === 'asc' ? 'asc' : 'desc' }
      : { createdAt: 'desc' };

    const [documents, total] = await Promise.all([
      prisma.document.findMany({
        where,
        skip,
        take,
        orderBy: order,
        include: {
          uploader: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              avatar: true,
            },
          },
          category: true,
          folder: true,
          department: true,
          tags: true,
          _count: {
            select: {
              comments: true,
              versions: true,
            },
          },
        },
      }),
      prisma.document.count({ where }),
    ]);

    // Reconcile each document's status with its real expiry date.
    const reconciled = documents.map(withEffectiveStatus);
    return formatPaginationResponse(reconciled, total, page, limit);
  }

  /**
   * Get a single document by ID with all relations
   */
  async getDocumentById(id, orgId, { userId, userDepartmentId, roleName, roleId } = {}) {
    const document = await prisma.document.findFirst({
      where: { id, orgId },
      include: {
        uploader: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            avatar: true,
          },
        },
        category: true,
        folder: true,
        department: true,
        tags: true,
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            creator: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
        _count: {
          select: {
            comments: true,
            versions: true,
            sharedLinks: true,
            signatureRequests: true,
          },
        },
      },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Enforce visibility check
    if (userId && roleName) {
      const canAccess = checkVisibilityAccess(document, { userId, userDepartmentId, roleName });
      if (!canAccess) {
        throw new ApiError(403, 'You do not have access to this document');
      }
    }

    // Secure Folders & Documents: block opening a document the viewer isn't
    // granted access to (restricted folder or restricted document).
    let viewerAccess = null;
    if (userId && roleName) {
      const access = await resolveDocumentAccess(orgId, document, { userId, roleId, roleName });
      if (!access.canView) {
        throw new ApiError(403, 'You do not have access to this document');
      }
      viewerAccess = access;
    }

    // Reconcile status with real expiry date so the tag matches the date badge.
    const result = withEffectiveStatus(document);
    // Expose the viewer's effective access so the UI can show edit/download/
    // delete affordances that honour ACL grants — not just role/uploader rules.
    if (viewerAccess) result.viewerAccess = viewerAccess;
    return result;
  }

  /**
   * Update document fields
   */
  async updateDocument(id, orgId, data, userContext = {}) {
    const document = await prisma.document.findFirst({
      where: { id, orgId },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Only the uploader or an admin/HR may edit a document. A manager, employee,
    // or custom role must not be able to change or relocate another user's
    // document (department, visibility, folder, …) — even one that is
    // organisation-visible to them (the tester's finding).
    //
    // Secure Documents (Phase 2): editing additionally requires VIEW access to
    // the item (you can't edit what a restriction hides from you), and an ACL
    // `edit` grant (folder- or document-level) also confers edit — so a
    // restricted item can delegate editing to specific users/roles.
    const { userId, roleName, roleId } = userContext;
    if (userId && roleName) {
      const access = await resolveDocumentAccess(orgId, document, { userId, roleId, roleName });
      const allowed = access.canView && (canEditDocument(document, { userId, roleName }) || access.canEditGrant);
      if (!allowed) {
        throw new ApiError(403, 'You do not have permission to edit this document.');
      }
    }

    if (document.status === DOCUMENT_STATUS.ARCHIVED) {
      throw new ApiError(400, 'Cannot update an archived document');
    }

    const updateData = {};

    if (data.title !== undefined) {
      updateData.title = data.title;
    }

    if (data.description !== undefined) {
      updateData.description = data.description;
    }

    if (data.status !== undefined) {
      updateData.status = data.status;
    }

    if (data.categoryId !== undefined) {
      if (data.categoryId) {
        const category = await prisma.category.findFirst({
          where: { id: data.categoryId, orgId },
        });
        if (!category) {
          throw new ApiError(404, 'Category not found');
        }
      }
      updateData.categoryId = data.categoryId || null;
    }

    if (data.folderId !== undefined) {
      if (data.folderId) {
        const folder = await prisma.folder.findFirst({
          where: { id: data.folderId, orgId },
        });
        if (!folder) {
          throw new ApiError(404, 'Folder not found');
        }
      }
      updateData.folderId = data.folderId || null;
    }

    if (data.departmentId !== undefined) {
      if (data.departmentId) {
        const department = await prisma.department.findFirst({
          where: { id: data.departmentId, orgId },
        });
        if (!department) {
          throw new ApiError(404, 'Department not found');
        }
      }
      updateData.departmentId = data.departmentId || null;
    }

    if (data.expiryDate !== undefined) {
      updateData.expiryDate = data.expiryDate ? toEndOfDay(data.expiryDate) : null;
    }

    if (data.renewalDate !== undefined) {
      updateData.renewalDate = data.renewalDate ? toEndOfDay(data.renewalDate) : null;
    }

    // Validate the effective expiry/renewal combination (whichever of the two
    // is being changed, compared against the other's new-or-existing value).
    // Renewal must be after the expiry date.
    const effectiveExpiry = updateData.expiryDate !== undefined ? updateData.expiryDate : document.expiryDate;
    const effectiveRenewal = updateData.renewalDate !== undefined ? updateData.renewalDate : document.renewalDate;
    if (effectiveRenewal && !effectiveExpiry) {
      throw new ApiError(400, 'Please set an Expiry Date before setting a Renewal Date.');
    }
    if (effectiveRenewal && effectiveExpiry &&
        effectiveRenewal < minRenewalDate(effectiveExpiry)) {
      throw new ApiError(400, 'Renewal Date must be after the Expiry Date.');
    }

    // A reminder longer than the days left until expiry can never fire in time
    // (bug 0017111). Check the effective values so the rule holds whether the
    // user is changing the reminder, the expiry, or neither.
    const effectiveReminder = data.reminderDaysBefore !== undefined
      ? data.reminderDaysBefore
      : document.reminderDaysBefore;
    assertReminderWithinExpiry(effectiveExpiry, effectiveReminder);

    // Re-derive the document status whenever the expiry date changes.
    // Extending an Expired document's expiry into the future must flip it back
    // to Active (the cron only ever moves Active→Expired, never the reverse,
    // so without this the status stayed stale as "Expired"). Never touch
    // archived (deleted) documents.
    if (data.expiryDate !== undefined && document.status !== DOCUMENT_STATUS.ARCHIVED) {
      // Valid through the whole expiry day → Expired only one day after the
      // stored (local-midnight) instant. Matches withEffectiveStatus + the job,
      // so "expires today" stays Active.
      const isExpired = !!(effectiveExpiry &&
        Date.now() >= new Date(effectiveExpiry).getTime() + MS_PER_DAY);
      updateData.status = isExpired ? DOCUMENT_STATUS.EXPIRED : DOCUMENT_STATUS.ACTIVE;
      // Clear the stale "overdue" renewal flag once it's no longer expired.
      if (!isExpired) {
        updateData.renewalStatus = null;
      }
    }

    if (data.reminderDaysBefore !== undefined) {
      updateData.reminderDaysBefore = data.reminderDaysBefore;
    }

    if (data.isRenewable !== undefined) {
      updateData.isRenewable = data.isRenewable;
    }

    if (data.metadata !== undefined) {
      updateData.metadata = data.metadata;
    }

    if (data.visibility !== undefined) {
      if (data.visibility === DOCUMENT_VISIBILITY.DEPARTMENT) {
        const effectiveDeptId = data.departmentId !== undefined ? data.departmentId : document.departmentId;
        if (!effectiveDeptId) {
          throw new ApiError(400, 'Department is required when visibility is set to "department"');
        }
      }
      updateData.visibility = data.visibility;
    }

    if (data.isTemplate !== undefined) {
      updateData.isTemplate = data.isTemplate === true || data.isTemplate === 'true';
    }

    if (data.tagIds !== undefined) {
      if (data.tagIds && data.tagIds.length > 0) {
        const tags = await prisma.tag.findMany({
          where: { id: { in: data.tagIds }, orgId },
        });
        if (tags.length !== data.tagIds.length) {
          throw new ApiError(400, 'One or more tags are invalid');
        }
      }
      updateData.tagIds = data.tagIds || [];
    }

    const updated = await prisma.document.update({
      where: { id },
      data: updateData,
      include: {
        uploader: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            avatar: true,
          },
        },
        category: true,
        folder: true,
        department: true,
        tags: true,
      },
    });

    // If the expiry date was changed and the doc now falls within the warning
    // window (or is past expiry), kick off the per-doc expiry check so
    // recipients get an immediate notification rather than waiting for the
    // daily cron. Fire-and-forget — the response shouldn't wait for it.
    if (data.expiryDate !== undefined && updated.expiryDate) {
      // Clear today's dedup records for this doc so the new expiry triggers a
      // fresh notification even if recipients were already notified earlier
      // today (otherwise editing an expiry mid-day silently produces nothing).
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      await prisma.renewalReminder.deleteMany({
        where: {
          documentId: updated.id,
          reminderDate: { gte: todayStart },
        },
      });
      processDocumentExpiry(updated.id).catch((err) =>
        console.error('On-update expiry check failed:', err),
      );
    }

    return updated;
  }

  /**
   * Soft delete - archive a document. A `reason` is REQUIRED (Controlled Delete):
   * it's stored on the document and written to the audit log for accountability.
   */
  async deleteDocument(id, orgId, userContext = {}, reason = '') {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new ApiError(400, 'A reason for deletion is required.');
    }

    const document = await prisma.document.findFirst({
      where: { id, orgId },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Authorisation: deletion follows the SAME rule as editing (canEditDocument)
    // — only the uploader, or an admin/HR acting on a non-private document, may
    // delete it. This is STRICTER than view access: a plain employee who can
    // merely SEE an organisation-visible document must not delete it — only the
    // documents they uploaded themselves. A PRIVATE document stays owner-only
    // (not even admins can delete someone else's private doc).
    //
    // Secure Documents: require VIEW access, and honour an ACL `delete` grant as
    // permission to delete (archive). Delete is now its OWN capability (Phase 4)
    // — a viewer granted edit-only can no longer delete.
    const { userId, roleName, roleId } = userContext;
    if (userId && roleName) {
      const access = await resolveDocumentAccess(orgId, document, { userId, roleId, roleName });
      const allowed = access.canView && (canEditDocument(document, { userId, roleName }) || access.canDeleteGrant);
      if (!allowed) {
        throw new ApiError(403, 'You do not have permission to delete this document.');
      }
    }

    if (document.status === DOCUMENT_STATUS.ARCHIVED) {
      throw new ApiError(400, 'Document is already archived');
    }

    // Archive document and cancel all related pending items in a transaction
    const [archived] = await prisma.$transaction([
      prisma.document.update({
        where: { id },
        data: {
          status: DOCUMENT_STATUS.ARCHIVED,
          deleteReason: cleanReason,
          deletedAt: new Date(),
          deletedById: userId || null,
        },
      }),
      // Expire pending signature requests (instead of deleting)
      prisma.signatureRequest.updateMany({
        where: { documentId: id, status: 'pending' },
        data: { status: 'expired', declineReason: 'Document was archived by the organisation.' },
      }),
      // Cancel pending approval workflows
      prisma.approvalWorkflow.updateMany({
        where: { documentId: id, status: { in: ['pending', 'in_progress'] } },
        data: { status: 'cancelled' },
      }),
      // Deactivate shared links
      prisma.sharedLink.updateMany({
        where: { documentId: id, isActive: true },
        data: { isActive: false },
      }),
    ]);

    // Accountability trail — who deleted what, and why (best-effort).
    auditService.createAuditLog({
      orgId,
      userId: userId || null,
      action: 'document.delete',
      entityType: 'document',
      entityId: id,
      ipAddress: userContext.ipAddress || null,
      userAgent: userContext.userAgent || null,
      details: { title: document.title, reason: cleanReason },
    }).catch((e) => console.error('Audit log (document.delete) failed:', e.message));

    // A soft delete (archive) is common + reversible, so it sends an IN-APP
    // notification only (with the reason). Email is reserved for the more serious
    // PERMANENT delete from the archive. Fully async so it never delays the response.
    // Bulk callers pass notify:false and send a single summary alert instead.
    if (userContext.notify !== false) (async () => {
      const deleter = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
        : null;
      const who = deleter ? (`${deleter.firstName || ''} ${deleter.lastName || ''}`.trim() || deleter.email) : 'Someone';
      await notificationService.notifyOrgAdmins({
        orgId,
        // Include the actor too — many orgs have a single admin (who is the
        // deleter), so excluding them would leave nobody notified.
        excludeUserId: null,
        type: 'deletion',
        title: 'Document deleted',
        message: `${who} deleted the document "${document.title}". Reason: ${cleanReason}`,
        // Point at the Archived list (where it can be restored) rather than a
        // /documents/:id deep link — the latter is suppressed for super_admin
        // recipients by the 0005801 guard, which silently dropped this alert.
        link: '/documents/archived',
      });
    })().catch((e) => console.error('Deletion admin-notify (document) failed:', e.message));

    return archived;
  }

  /**
   * Restore an archived (soft-deleted) document back to active. The effective
   * status logic still shows it as Expired if it is past its expiry date.
   * Visibility-enforced, same as delete.
   */
  async restoreDocument(id, orgId, userContext = {}) {
    const document = await prisma.document.findFirst({ where: { id, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');
    if (document.status !== DOCUMENT_STATUS.ARCHIVED) {
      throw new ApiError(400, 'Only archived documents can be restored.');
    }

    const { userId, roleName } = userContext;
    if (userId && roleName && !canEditDocument(document, { userId, roleName })) {
      throw new ApiError(403, 'You do not have permission to restore this document.');
    }

    const restored = await prisma.document.update({
      where: { id },
      data: { status: DOCUMENT_STATUS.ACTIVE },
    });
    return withEffectiveStatus(restored);
  }

  /**
   * PERMANENTLY delete an archived document: removes the DB record, all
   * document-scoped related records, and the S3 object(s). Admin-only (enforced
   * at the route). Requires the document to be archived first (trash-then-purge)
   * so nothing live is destroyed by accident. Audit logs are intentionally kept.
   */
  async permanentlyDeleteDocument(id, orgId, userContext = {}, reason = '') {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new ApiError(400, 'A reason for permanent deletion is required.');
    }
    const { userId } = userContext;

    const document = await prisma.document.findFirst({
      where: { id, orgId },
      include: { versions: { select: { filePath: true } } },
    });
    if (!document) throw new ApiError(404, 'Document not found');
    if (document.status !== DOCUMENT_STATUS.ARCHIVED) {
      throw new ApiError(400, 'Only archived documents can be permanently deleted. Delete (archive) it first.');
    }
    const docTitle = document.title;

    // S3 keys to purge: the main file + every version's file.
    const s3Keys = [document.filePath, ...(document.versions || []).map((v) => v.filePath)]
      .filter(Boolean);

    // Approval steps are nested under workflows — collect workflow ids first.
    const workflows = await prisma.approvalWorkflow.findMany({
      where: { documentId: id },
      select: { id: true },
    });
    const workflowIds = workflows.map((w) => w.id);

    // Remove all document-scoped records + the document itself in one transaction.
    await prisma.$transaction([
      ...(workflowIds.length
        ? [prisma.approvalStep.deleteMany({ where: { workflowId: { in: workflowIds } } })]
        : []),
      prisma.approvalWorkflow.deleteMany({ where: { documentId: id } }),
      prisma.documentVersion.deleteMany({ where: { documentId: id } }),
      prisma.comment.deleteMany({ where: { documentId: id } }),
      prisma.signatureRequest.deleteMany({ where: { documentId: id } }),
      prisma.sharedLink.deleteMany({ where: { documentId: id } }),
      prisma.renewalReminder.deleteMany({ where: { documentId: id } }),
      prisma.renewalHistory.deleteMany({ where: { documentId: id } }),
      prisma.documentAccess.deleteMany({ where: { documentId: id } }),
      prisma.document.delete({ where: { id } }),
    ]);

    // Best-effort S3 cleanup AFTER the DB commit — a storage hiccup must not
    // leave the record half-deleted. Failures are logged, not fatal.
    for (const key of s3Keys) {
      deleteFromS3(key).catch((e) =>
        console.error(`Permanent delete: S3 cleanup failed for ${key}:`, e.message),
      );
    }

    // Accountability trail (audit logs survive the purge by design).
    auditService.createAuditLog({
      orgId,
      userId: userId || null,
      action: 'document.permanent_delete',
      entityType: 'document',
      entityId: id,
      ipAddress: userContext.ipAddress || null,
      userAgent: userContext.userAgent || null,
      details: { title: docTitle, reason: cleanReason },
    }).catch((e) => console.error('Audit log (document.permanent_delete) failed:', e.message));

    // Immediate alert (in-app + email) to Org Admins. The record is gone, so no
    // link. Fully async so it never delays the response.
    // Bulk callers pass notify:false and send a single summary alert instead.
    if (userContext.notify !== false) (async () => {
      const deleter = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
        : null;
      const who = deleter ? (`${deleter.firstName || ''} ${deleter.lastName || ''}`.trim() || deleter.email) : 'Someone';
      const admins = await notificationService.notifyOrgAdmins({
        orgId,
        excludeUserId: null, // include the actor (single-admin orgs)
        type: 'deletion',
        title: 'Document permanently deleted',
        message: `${who} permanently deleted the document "${docTitle}" from the archive. Reason: ${cleanReason}`,
      });
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
      await Promise.all((admins || []).map((a) =>
        emailService.sendDeletionAlert({
          to: a.email,
          adminFirstName: a.firstName,
          itemType: 'document-permanent',
          itemTitle: docTitle,
          deletedByName: who,
          reason: cleanReason,
          orgName: org?.name,
        }).catch((e) => console.error('Permanent-delete email failed:', e.message)),
      ));
    })().catch((e) => console.error('Permanent-delete admin-notify failed:', e.message));

    return { message: 'Document permanently deleted.' };
  }

  // ─── Bulk operations ────────────────────────────────────────────────────────
  // Each loops the single-item method with notify:false (per-item permission,
  // ownership and existence checks still run inside), collects successes and
  // failures instead of throwing on the first bad id, then sends ONE summary
  // alert so a 10-file bulk delete doesn't spawn 10 notifications.

  async bulkDeleteDocuments(ids, orgId, userContext = {}, reason = '') {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) throw new ApiError(400, 'A reason for deletion is required.');
    const unique = [...new Set((ids || []).map(String))].filter(Boolean);
    if (!unique.length) throw new ApiError(400, 'No documents selected.');

    const succeeded = [];
    const failed = [];
    for (const id of unique) {
      try {
        const doc = await this.deleteDocument(id, orgId, { ...userContext, notify: false }, cleanReason);
        succeeded.push({ id, title: doc?.title });
      } catch (e) {
        failed.push({ id, message: e.message || 'Failed' });
      }
    }

    if (succeeded.length) {
      (async () => {
        const { userId } = userContext;
        const deleter = userId
          ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
          : null;
        const who = deleter ? (`${deleter.firstName || ''} ${deleter.lastName || ''}`.trim() || deleter.email) : 'Someone';
        const n = succeeded.length;
        await notificationService.notifyOrgAdmins({
          orgId,
          excludeUserId: null,
          type: 'deletion',
          title: `${n} document${n > 1 ? 's' : ''} deleted`,
          message: `${who} archived ${n} document${n > 1 ? 's' : ''}. Reason: ${cleanReason}`,
          link: '/documents/archived',
        });
      })().catch((e) => console.error('Bulk deletion admin-notify failed:', e.message));
    }

    return { succeeded, failed, total: unique.length };
  }

  async bulkRestoreDocuments(ids, orgId, userContext = {}) {
    const unique = [...new Set((ids || []).map(String))].filter(Boolean);
    if (!unique.length) throw new ApiError(400, 'No documents selected.');
    const succeeded = [];
    const failed = [];
    for (const id of unique) {
      try {
        await this.restoreDocument(id, orgId, userContext);
        succeeded.push({ id });
      } catch (e) {
        failed.push({ id, message: e.message || 'Failed' });
      }
    }
    return { succeeded, failed, total: unique.length };
  }

  async bulkPermanentlyDeleteDocuments(ids, orgId, userContext = {}, reason = '') {
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) throw new ApiError(400, 'A reason for permanent deletion is required.');
    const unique = [...new Set((ids || []).map(String))].filter(Boolean);
    if (!unique.length) throw new ApiError(400, 'No documents selected.');

    const succeeded = [];
    const failed = [];
    for (const id of unique) {
      try {
        await this.permanentlyDeleteDocument(id, orgId, { ...userContext, notify: false }, cleanReason);
        succeeded.push({ id });
      } catch (e) {
        failed.push({ id, message: e.message || 'Failed' });
      }
    }

    if (succeeded.length) {
      (async () => {
        const { userId } = userContext;
        const deleter = userId
          ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
          : null;
        const who = deleter ? (`${deleter.firstName || ''} ${deleter.lastName || ''}`.trim() || deleter.email) : 'Someone';
        const n = succeeded.length;
        const admins = await notificationService.notifyOrgAdmins({
          orgId,
          excludeUserId: null,
          type: 'deletion',
          title: `${n} document${n > 1 ? 's' : ''} permanently deleted`,
          message: `${who} permanently deleted ${n} document${n > 1 ? 's' : ''} from the archive. Reason: ${cleanReason}`,
        });
        const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
        await Promise.all((admins || []).map((a) =>
          emailService.sendDeletionAlert({
            to: a.email,
            adminFirstName: a.firstName,
            itemType: 'document-permanent',
            itemTitle: `${n} document${n > 1 ? 's' : ''}`,
            deletedByName: who,
            reason: cleanReason,
            orgName: org?.name,
          }).catch((e) => console.error('Bulk permanent-delete email failed:', e.message)),
        ));
      })().catch((e) => console.error('Bulk permanent-delete admin-notify failed:', e.message));
    }

    return { succeeded, failed, total: unique.length };
  }

  /**
   * Download a document — returns S3 stream and file metadata
   */
  async downloadDocument(id, orgId, { userId, userDepartmentId, roleName, roleId, mode = 'download' } = {}) {
    const document = await prisma.document.findFirst({
      where: { id, orgId },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Enforce visibility check
    if (userId && roleName) {
      const canAccess = checkVisibilityAccess(document, { userId, userDepartmentId, roleName });
      if (!canAccess) {
        throw new ApiError(403, 'You do not have access to this document');
      }
    }

    // Secure Folders & Documents: block access to a restricted item's file. The
    // no-download rule applies only to a real download — inline viewing
    // (mode 'view', used by the /view streamer) needs view access only, so a
    // view-only grantee can still preview but not save the file.
    if (userId && roleName) {
      const access = await resolveDocumentAccess(orgId, document, { userId, roleId, roleName });
      if (!access.canView) {
        throw new ApiError(403, 'You do not have access to this document');
      }
      if (mode === 'download' && !access.canDownload) {
        throw new ApiError(403, 'You do not have permission to download this document');
      }
    }

    // Use the latest version's file if available
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId: id },
      orderBy: { versionNumber: 'desc' },
    });
    const filePath = latestVersion ? latestVersion.filePath : document.filePath;
    const fileSize = Number(latestVersion ? latestVersion.fileSize : document.fileSize);

    // Get file from S3
    const s3Response = await getFromS3(filePath);

    // The MIME must describe the file ACTUALLY being served (the latest
    // version), not the parent document's original type — otherwise a PDF
    // version of a former PPTX streams with a PowerPoint Content-Type and the
    // e-signature preview rejects it as "Unsupported File Type".
    const keyExt = path.extname(filePath).toLowerCase();
    const mimeType = resolveServedMime(document, latestVersion, filePath);

    // Pick the correct extension FOR the authoritative MIME so the downloaded
    // filename matches the actual content.
    const extByMime = {
      'application/pdf': '.pdf',
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/gif': '.gif',
      'image/webp': '.webp',
      'application/msword': '.doc',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
      'application/vnd.ms-excel': '.xls',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
      'application/vnd.ms-powerpoint': '.ppt',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
      'text/plain': '.txt',
      'text/csv': '.csv',
      'text/html': '.html',
      'application/zip': '.zip',
      'application/x-zip-compressed': '.zip',
    };
    const fileExt = extByMime[mimeType] || keyExt || '';

    return {
      stream: s3Response.Body,
      fileName: `${document.title}${fileExt}`,
      mimeType,
      fileSize,
    };
  }

  /**
   * Get a pre-signed download URL for a document
   */
  async getDocumentUrl(id, orgId, expiresIn = 3600, { userId, userDepartmentId, roleName, roleId } = {}) {
    const document = await prisma.document.findFirst({
      where: { id, orgId },
    });

    if (!document) {
      throw new ApiError(404, 'Document not found');
    }

    // Enforce visibility check
    if (userId && roleName) {
      const canAccess = checkVisibilityAccess(document, { userId, userDepartmentId, roleName });
      if (!canAccess) {
        throw new ApiError(403, 'You do not have access to this document');
      }
    }

    // Secure Folders & Documents: inline view requires view access (download
    // grant is only enforced on the actual download path, so a view-only
    // grantee can still preview in-tab).
    if (userId && roleName) {
      const access = await resolveDocumentAccess(orgId, document, { userId, roleId, roleName });
      if (!access.canView) {
        throw new ApiError(403, 'You do not have access to this document');
      }
    }

    // Use the latest version's file if available
    const latestVersion = await prisma.documentVersion.findFirst({
      where: { documentId: id },
      orderBy: { versionNumber: 'desc' },
    });
    const filePath = latestVersion ? latestVersion.filePath : document.filePath;

    // View URL — force inline display so PDFs/images render in-tab, and
    // serve CSV/text files as text/plain so the browser renders them inline
    // instead of downloading. Use the served (latest) version's type so a newer
    // version of a different format renders correctly, not the stale original.
    const fileType = resolveServedMime(document, latestVersion, filePath);
    const lowerType = (fileType || '').toLowerCase();
    const lowerPath = filePath.toLowerCase();
    const isTextLike = fileType === 'text/csv' || lowerPath.endsWith('.csv') || fileType === 'text/plain';
    // HTML + ZIP are download-only — never inline in the app's origin. HTML also
    // gets a neutralised content-type so it can't execute if opened directly.
    const isHtml = lowerType === 'text/html' || lowerPath.endsWith('.html') || lowerPath.endsWith('.htm');
    const isAttachmentOnly =
      ATTACHMENT_ONLY_MIME_TYPES.includes(lowerType) || isHtml || lowerPath.endsWith('.zip');
    const url = await getSignedDownloadUrl(filePath, expiresIn, {
      disposition: isAttachmentOnly ? 'attachment' : 'inline',
      ...((isTextLike || isHtml) && { contentType: 'text/plain; charset=utf-8' }),
    });

    return {
      url,
      fileName: document.title,
      mimeType: fileType,
      expiresIn,
    };
  }

  /**
   * Get documents expiring within N days
   */
  async getExpiringDocuments(orgId, daysAhead = 30, { userId, userDepartmentId, roleName, roleId } = {}) {
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + daysAhead);

    // Build visibility-aware base filter
    const visibilityWhere = buildVisibilityFilter({ orgId, userId, userDepartmentId, roleName });

    // The page is "Expiring Documents — approaching or past their expiry date",
    // so include already-expired docs (no lower bound). Only the future side is
    // capped by `daysAhead`. Archived docs are still excluded.
    const where = {
      ...visibilityWhere,
      status: { not: DOCUMENT_STATUS.ARCHIVED },
      expiryDate: {
        not: null,
        lte: futureDate,
      },
    };

    // Secure Folders & Documents: drop documents the viewer can't see (same
    // overlay as the main document list).
    const forbiddenIds = await getForbiddenDocumentIds(orgId, { userId, roleId, roleName });
    if (forbiddenIds.length) {
      where.id = { notIn: forbiddenIds };
    }

    const documents = await prisma.document.findMany({
      where,
      orderBy: { expiryDate: 'asc' },
      include: {
        uploader: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        category: true,
        department: true,
      },
    });

    return documents;
  }

  // ─── Secure Documents (Phase 2): per-document access lists ──────────────────

  /**
   * Read a document's restriction state + its access grants, each subject
   * resolved to a display label. Caller must have view access (enforced at the
   * route via getDocumentById-style checks / the controller).
   */
  async getDocumentAccess(id, orgId) {
    const document = await prisma.document.findFirst({
      where: { id, orgId },
      select: { id: true, title: true, isRestricted: true, uploadedBy: true },
    });
    if (!document) throw new ApiError(404, 'Document not found');

    const rows = await prisma.documentAccess.findMany({
      where: { documentId: id },
      orderBy: { createdAt: 'asc' },
    });

    const userIds = rows.filter((r) => r.subjectType === 'user').map((r) => r.subjectId);
    const roleIds = rows.filter((r) => r.subjectType === 'role').map((r) => r.subjectId);
    const [users, roles] = await Promise.all([
      userIds.length
        ? prisma.user.findMany({
            where: { id: { in: userIds }, orgId },
            select: { id: true, firstName: true, lastName: true, email: true },
          })
        : [],
      roleIds.length
        ? prisma.role.findMany({ where: { id: { in: roleIds }, orgId }, select: { id: true, name: true } })
        : [],
    ]);
    const userById = new Map(users.map((u) => [u.id, u]));
    const roleById = new Map(roles.map((r) => [r.id, r]));

    const entries = rows.map((r) => ({
      subjectType: r.subjectType,
      subjectId: r.subjectId,
      label:
        r.subjectType === 'user'
          ? (() => {
              const u = userById.get(r.subjectId);
              return u ? `${u.firstName} ${u.lastName || ''}`.trim() || u.email : 'Unknown user';
            })()
          : roleById.get(r.subjectId)?.name || 'Unknown role',
      canView: r.canView,
      canDownload: r.canDownload,
      canEdit: r.canEdit,
      canDelete: r.canDelete,
      expiresAt: r.expiresAt,
    }));

    return { isRestricted: !!document.isRestricted, entries };
  }

  /**
   * Replace a document's restriction state + access list. Authorised by the
   * same rule as editing the document (uploader, or admin/HR on a non-private
   * doc) via canEditDocument.
   */
  async setDocumentAccess(id, orgId, payload = {}, userContext = {}) {
    const document = await prisma.document.findFirst({ where: { id, orgId } });
    if (!document) throw new ApiError(404, 'Document not found');

    const { userId, roleName } = userContext;
    if (userId && roleName && !canEditDocument(document, { userId, roleName })) {
      throw new ApiError(403, 'You do not have permission to manage access for this document.');
    }

    const isRestricted = !!payload.isRestricted;
    const rawEntries = Array.isArray(payload.entries) ? payload.entries : [];

    // Parse an optional access deadline: valid date → Date; anything else → null
    // (a permanent grant). The frontend computes the date from a duration preset
    // or a date picker, so the server only ever stores a concrete instant.
    const parseExpiry = (v) => {
      if (!v) return null;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d;
    };

    const seen = new Set();
    const normalised = [];
    for (const e of rawEntries) {
      const subjectType = e?.subjectType === 'role' ? 'role' : 'user';
      const subjectId = typeof e?.subjectId === 'string' ? e.subjectId : null;
      if (!subjectId) continue;
      const key = `${subjectType}:${subjectId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const canDownload = !!e?.canDownload;
      const canEdit = !!e?.canEdit;
      const canDelete = !!e?.canDelete;
      // download/edit/delete imply view; a row with nothing enabled is dropped.
      const canView = e?.canView === undefined ? true : !!e.canView || canDownload || canEdit || canDelete;
      if (!canView && !canDownload && !canEdit && !canDelete) continue;
      normalised.push({ subjectType, subjectId, canView: true, canDownload, canEdit, canDelete, expiresAt: parseExpiry(e?.expiresAt) });
    }

    const wantUserIds = normalised.filter((e) => e.subjectType === 'user').map((e) => e.subjectId);
    const wantRoleIds = normalised.filter((e) => e.subjectType === 'role').map((e) => e.subjectId);
    const [validUsers, validRoles] = await Promise.all([
      wantUserIds.length
        ? prisma.user.findMany({ where: { id: { in: wantUserIds }, orgId }, select: { id: true } })
        : [],
      wantRoleIds.length
        ? prisma.role.findMany({ where: { id: { in: wantRoleIds }, orgId }, select: { id: true } })
        : [],
    ]);
    const validUserIds = new Set(validUsers.map((u) => u.id));
    const validRoleIds = new Set(validRoles.map((r) => r.id));
    const finalEntries = normalised.filter((e) =>
      e.subjectType === 'user' ? validUserIds.has(e.subjectId) : validRoleIds.has(e.subjectId),
    );

    await prisma.$transaction([
      prisma.documentAccess.deleteMany({ where: { documentId: id } }),
      ...(finalEntries.length
        ? [
            prisma.documentAccess.createMany({
              data: finalEntries.map((e) => ({
                orgId,
                documentId: id,
                subjectType: e.subjectType,
                subjectId: e.subjectId,
                canView: e.canView,
                canDownload: e.canDownload,
                canEdit: e.canEdit,
                canDelete: e.canDelete,
                expiresAt: e.expiresAt,
              })),
            }),
          ]
        : []),
      prisma.document.update({ where: { id }, data: { isRestricted } }),
    ]);

    return this.getDocumentAccess(id, orgId);
  }
}

export default new DocumentService();
