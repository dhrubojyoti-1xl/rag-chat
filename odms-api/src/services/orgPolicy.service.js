import prisma from '../config/database.js';
import { uploadToS3, getFromS3, deleteFromS3, getSignedDownloadUrl } from '../config/s3.js';
import ApiError from '../utils/ApiError.js';
import { randomBytes } from 'crypto';
import path from 'path';
import HTMLtoDOCX from 'html-to-docx';
import policyTemplateService from './policyTemplate.service.js';
import auditService from './audit.service.js';
import notificationService from './notification.service.js';
import emailService from './email.service.js';

// HTML-escape helper — untrusted profile values must not break out of the
// generated DOCX HTML into stray tags.
const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Replace {company_name}, {mobile_number}, {address}, {email_id}, {date},
// {year} in editor-authored HTML with the org's Policy Profile values.
// Matches the variable set offered in PolicyEditor's insert-row.
const substituteVariables = (html, profile) => {
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  const map = {
    '{company_name}':  escapeHtml(profile?.companyName || ''),
    '{mobile_number}': escapeHtml(profile?.mobileNumber || ''),
    '{address}':       escapeHtml(profile?.address || ''),
    '{email_id}':      escapeHtml(profile?.emailId || ''),
    '{date}':          escapeHtml(dateStr),
    '{year}':          escapeHtml(String(now.getFullYear())),
  };
  return String(html || '').replace(
    /\{(company_name|mobile_number|address|email_id|date|year)\}/g,
    (m) => map[m] ?? m,
  );
};

const genKey = (orgId, originalName) => {
  const ext = path.extname(originalName).toLowerCase();
  const token = randomBytes(6).toString('hex');
  return `${orgId}/org-policies/${Date.now()}-${token}${ext}`;
};

const formatDate = () =>
  new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

// ─── Upload org's own policy ─────────────────────────────────────────────────

const uploadPolicy = async (orgId, userId, file, name, description, category) => {
  const s3Key = genKey(orgId, file.originalname);
  await uploadToS3(file.buffer, s3Key, file.mimetype);

  return prisma.orgPolicy.create({
    data: {
      orgId,
      name: name.trim(),
      description: description?.trim() || null,
      category: category?.trim() || null,
      fileName: file.originalname,
      s3Key,
      fileSize: file.size,
      fileType: file.mimetype,
      templateSource: 'upload',
      uploadedById: userId,
      status: 'draft',
    },
  });
};

// ─── Create org policy from in-browser editor ─────────────────────────────────

const createFromEditor = async (orgId, userId, name, description, htmlContent, category) => {
  if (!htmlContent?.trim()) throw new ApiError(400, 'Policy content cannot be empty.');

  return prisma.orgPolicy.create({
    data: {
      orgId,
      name: name.trim(),
      description: description?.trim() || null,
      category: category?.trim() || null,
      htmlContent,
      templateSource: 'editor',
      uploadedById: userId,
      status: 'draft',
    },
  });
};

// ─── Update editor policy ─────────────────────────────────────────────────────

// A non-admin author (someone with policies:create but not org/super admin) may
// only modify a policy they created, and only while it hasn't been
// published/archived (draft, rejected, or legacy-null status). Admins (canManage)
// may modify anything. Keeps a policies:create grant from touching someone
// else's — or an already-published — policy.
const assertAuthorCanModify = (policy, viewer = {}) => {
  if (viewer.canManage) return;
  const isOwner = viewer.userId && policy.uploadedById === viewer.userId;
  if (!isOwner) throw new ApiError(403, 'You can only modify policies you created.');
  const editable = policy.status === 'draft' || policy.status === 'rejected' || policy.status == null;
  if (!editable) throw new ApiError(400, `A ${policy.status} policy can no longer be edited.`);
};

const updateEditorPolicy = async (orgId, policyId, { name, description, htmlContent, category }, viewer = {}) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  assertAuthorCanModify(policy, viewer);
  if (policy.templateSource !== 'editor') throw new ApiError(400, 'Only editor policies can be edited this way.');

  return prisma.orgPolicy.update({
    where: { id: policyId },
    data: {
      ...(name        ? { name }        : {}),
      ...(description !== undefined ? { description } : {}),
      ...(htmlContent ? { htmlContent } : {}),
      ...(category !== undefined ? { category: category?.trim() || null } : {}),
    },
  });
};

// ─── Update upload-based policy (metadata + optional file replacement) ──────
//
// Uploaded PDFs/DOCX can't be edited in the browser like editor policies, but
// the admin still needs to be able to fix the display name/description or swap
// in a corrected file. If a new `file` is passed we upload it and drop the old
// S3 object; otherwise it's a pure metadata update. Refuses editor policies so
// the two update paths don't cross-contaminate each other's fields.
const updateUploadPolicy = async (orgId, policyId, { name, description, file, category }, viewer = {}) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  assertAuthorCanModify(policy, viewer);
  if (policy.templateSource !== 'upload') {
    throw new ApiError(400, 'Editor-created policies cannot be updated via upload.');
  }

  const data = {};
  if (name !== undefined) {
    if (!name.trim()) throw new ApiError(400, 'Policy name is required.');
    data.name = name.trim();
  }
  if (description !== undefined) data.description = description?.trim() || null;
  if (category !== undefined) data.category = category?.trim() || null;

  let newS3Key = null;
  if (file) {
    newS3Key = genKey(orgId, file.originalname);
    await uploadToS3(file.buffer, newS3Key, file.mimetype);
    data.s3Key = newS3Key;
    data.fileName = file.originalname;
    data.fileSize = file.size;
    data.fileType = file.mimetype;
  }

  try {
    const updated = await prisma.orgPolicy.update({ where: { id: policyId }, data });
    // Only delete the old S3 object once the DB update commits — otherwise a
    // Prisma failure would leave the row pointing at a deleted key.
    if (newS3Key && policy.s3Key) {
      await deleteFromS3(policy.s3Key).catch(() => {});
    }
    return updated;
  } catch (err) {
    // DB update failed — clean up the freshly-uploaded S3 object so it doesn't
    // orphan storage.
    if (newS3Key) await deleteFromS3(newS3Key).catch(() => {});
    throw err;
  }
};

// ─── List org's policies ─────────────────────────────────────────────────────

const listPolicies = async (orgId, { page = 1, limit = 20, search, viewer, archived = false } = {}) => {
  const skip = (page - 1) * limit;
  const where = {
    orgId,
    ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
  };

  if (archived) {
    // Archived (soft-deleted) policies — managers only (management view).
    where.status = 'archived';
  } else if (!viewer?.canManage) {
    // Non-managers see PUBLISHED policies targeted to them, PLUS any policy they
    // authored themselves (so a policies:create author can see/act on their own
    // drafts, pending, and rejected). Archived is excluded from this active view.
    const publishedToViewer = {
      AND: [
        // published, OR legacy rows whose status field is null/absent (MongoDB
        // isSet gotcha — `status: null` alone misses absent fields).
        { OR: [{ status: 'published' }, { status: null }, { status: { isSet: false } }] },
        viewer?.departmentId
          ? { OR: [{ departmentIds: { isEmpty: true } }, { departmentIds: { has: viewer.departmentId } }] }
          : { departmentIds: { isEmpty: true } },
      ],
    };
    const ownedByViewer = viewer?.userId
      ? [{ AND: [{ uploadedById: viewer.userId }, { status: { not: 'archived' } }] }]
      : [];
    where.OR = [publishedToViewer, ...ownedByViewer];
  } else {
    // Managers see everything (drafts/pending/published/rejected) EXCEPT archived,
    // which lives in the separate Archived view.
    where.status = { not: 'archived' };
  }

  const [data, total] = await Promise.all([
    prisma.orgPolicy.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    prisma.orgPolicy.count({ where }),
  ]);

  return { data, total, page, limit };
};

// ─── Download ────────────────────────────────────────────────────────────────

// `inline: true` is used by the preview/view flow so the S3 URL renders in the
// browser (Content-Disposition: inline) instead of triggering a Save-As dialog.
// Download (inline: false, the default) forces the attachment/save behaviour.
const downloadPolicy = async (orgId, policyId, { inline = false } = {}) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');

  // Editor-created: generate DOCX from HTML on the fly
  if (policy.templateSource === 'editor') {
    // Resolve placeholders — {company_name}, {mobile_number}, {address},
    // {email_id}, {date}, {year} — with the org's Policy Profile values
    // BEFORE Quill-class sanitisation runs. Doing it first means placeholder
    // values that happen to contain angle brackets / ampersands are escaped
    // by substituteVariables and won't corrupt the downstream HTML.
    const profile = await policyTemplateService.getOrgPolicyProfile(orgId).catch(() => null);
    const substituted = substituteVariables(policy.htmlContent || '', profile);
    // Sanitize Quill classes → inline styles, and HTML-escape any stray entities
    const cleanHtml = substituted
      .replace(/class="([^"]*?)ql-align-center([^"]*?)"/g, 'style="text-align:center"')
      .replace(/class="([^"]*?)ql-align-right([^"]*?)"/g,  'style="text-align:right"')
      .replace(/class="([^"]*?)ql-align-justify([^"]*?)"/g,'style="text-align:justify"')
      .replace(/class="([^"]*?)ql-indent-(\d+)([^"]*?)"/g,
        (_, _a, n) => `style="margin-left:${parseInt(n, 10) * 2}em"`)
      .replace(/\s*class="ql-[^"]*"/g, '')
      .replace(/<p><br\s*\/?><\/p>/g, '<p>&nbsp;</p>');

    const fullHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<style>
body  { font-family: Calibri, sans-serif; font-size: 11pt; color: #111111; }
h1   { font-size: 16pt; font-weight: bold; text-align: center; margin: 12pt 0 6pt; }
h2   { font-size: 13pt; font-weight: bold; margin: 10pt 0 4pt; }
h3   { font-size: 12pt; font-weight: bold; margin: 8pt 0 4pt; }
p    { margin: 4pt 0; line-height: 1.4; }
ul, ol { margin: 4pt 0 4pt 22pt; }
li   { margin-bottom: 2pt; }
strong, b { font-weight: bold; }
em, i     { font-style: italic; }
u         { text-decoration: underline; }
</style>
</head>
<body>${cleanHtml}</body>
</html>`;

    let result;
    try {
      result = await HTMLtoDOCX(fullHtml, null, {
        orientation: 'portrait',
        margins: { top: 720, right: 1440, bottom: 720, left: 1440 },
        font:     'Calibri',
        fontSize: 22,
      });
    } catch (err) {
      // Surface a specific error rather than a generic 500 — HTMLtoDOCX
      // throws opaque messages ("Failed to construct 'DOMParser'", etc.)
      // when the stored HTML is malformed. The tester's toast will now say
      // "Could not generate the DOCX..." instead of a silent "Download failed."
      throw new ApiError(500, `Could not generate the DOCX for this policy. Please re-save it in the editor. (${err?.message || 'unknown error'})`);
    }
    const buffer = Buffer.isBuffer(result) ? result : Buffer.from(result);
    // Sanitize the policy name into a safe filename AND cap its length —
    // Windows/macOS both refuse filenames longer than 255 chars, which
    // silently fails the browser save when a policy title is very long.
    // Leaves room for the ".docx" suffix (5 chars) inside the 255 budget.
    const safeName = (policy.name || 'policy')
      .replace(/[^\w\- ]/g, '')
      .trim()
      .slice(0, 200) || 'policy';
    const fileName = `${safeName}.docx`;
    return { type: 'buffer', buffer, fileName, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  // Upload-based: return signed S3 URL. `inline` lets the browser preview the
  // file (PDF/image) in a tab; otherwise it's served as an attachment (save).
  const url = await getSignedDownloadUrl(policy.s3Key, 3600, {
    disposition: `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(policy.fileName)}"`,
  });
  return { type: 'url', url, fileName: policy.fileName };
};

// ─── Approval workflow ───────────────────────────────────────────────────────

const findPolicy = async (orgId, policyId) => {
  const p = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!p) throw new ApiError(404, 'Policy not found.');
  return p;
};

const personName = (u) =>
  u ? (`${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email) : 'Someone';

// Submit a draft/rejected policy for admin approval → status "pending".
const submitForApproval = async (orgId, policyId, userId, viewer = {}) => {
  const policy = await findPolicy(orgId, policyId);
  // A non-admin may only submit a policy they authored.
  if (!viewer.canManage && policy.uploadedById !== userId) {
    throw new ApiError(403, 'You can only submit policies you created.');
  }
  if (!(policy.status === 'draft' || policy.status === 'rejected' || policy.status == null)) {
    throw new ApiError(400, `A ${policy.status} policy cannot be submitted for approval.`);
  }
  const updated = await prisma.orgPolicy.update({
    where: { id: policyId },
    data: { status: 'pending', submittedById: userId, submittedAt: new Date(), reviewNote: null },
  });
  // Notify Org Admins there's a policy to review (fire-and-forget).
  (async () => {
    const submitter = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
      : null;
    await notificationService.notifyOrgAdmins({
      orgId,
      excludeUserId: userId,
      type: 'policy',
      title: 'Policy awaiting approval',
      message: `${personName(submitter)} submitted the policy "${policy.name}" for approval.`,
      link: '/admin/policy-documents',
    });
  })().catch((e) => console.error('Policy submit notify failed:', e.message));
  return updated;
};

// Approve / directly publish a policy → status "published", distribute to the
// targeted departments' employees (empty departmentIds = whole organisation).
const publishPolicy = async (orgId, policyId, reviewerId, { departmentIds = [], ipAddress = null, userAgent = null } = {}) => {
  const policy = await findPolicy(orgId, policyId);

  // Keep only department ids that actually belong to this org.
  let targets = [];
  if (Array.isArray(departmentIds) && departmentIds.length) {
    const valid = await prisma.department.findMany({
      where: { id: { in: departmentIds }, orgId },
      select: { id: true },
    });
    targets = valid.map((d) => d.id);
  }

  const updated = await prisma.orgPolicy.update({
    where: { id: policyId },
    data: {
      status: 'published',
      departmentIds: targets,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
      reviewNote: null,
    },
  });

  auditService.createAuditLog({
    orgId, userId: reviewerId, action: 'policy.publish', entityType: 'orgPolicy',
    entityId: policyId, ipAddress, userAgent, details: { name: policy.name, departmentIds: targets },
  }).catch((e) => console.error('Audit (policy.publish) failed:', e.message));

  // Distribute: in-app notification to the targeted employees (fire-and-forget).
  (async () => {
    const where = { orgId, status: 'active' };
    if (targets.length) where.departmentId = { in: targets };
    const recipients = await prisma.user.findMany({ where, select: { id: true } });
    await Promise.all(
      recipients
        .filter((r) => r.id !== reviewerId)
        .map((r) =>
          notificationService.createNotification({
            orgId, userId: r.id, type: 'policy',
            title: 'New policy published',
            message: `A new policy "${policy.name}" has been published${targets.length ? ' for your department' : ''}.`,
            link: '/policies',
          }).catch(() => {}),
        ),
    );
  })().catch((e) => console.error('Policy publish distribute failed:', e.message));

  return updated;
};

// Reject a pending policy back to its author with a note → status "rejected".
const rejectPolicy = async (orgId, policyId, reviewerId, { note = '', ipAddress = null, userAgent = null } = {}) => {
  const policy = await findPolicy(orgId, policyId);
  if (policy.status !== 'pending') throw new ApiError(400, 'Only a pending policy can be rejected.');
  const cleanNote = String(note || '').trim();

  const updated = await prisma.orgPolicy.update({
    where: { id: policyId },
    data: { status: 'rejected', reviewedById: reviewerId, reviewedAt: new Date(), reviewNote: cleanNote || null },
  });

  auditService.createAuditLog({
    orgId, userId: reviewerId, action: 'policy.reject', entityType: 'orgPolicy',
    entityId: policyId, ipAddress, userAgent, details: { name: policy.name, note: cleanNote },
  }).catch((e) => console.error('Audit (policy.reject) failed:', e.message));

  // Notify the author (submitter, else the original uploader).
  const authorId = policy.submittedById || policy.uploadedById;
  if (authorId && authorId !== reviewerId) {
    notificationService.createNotification({
      orgId, userId: authorId, type: 'policy',
      title: 'Policy rejected',
      message: `Your policy "${policy.name}" was rejected.${cleanNote ? ` Reason: ${cleanNote}` : ''}`,
      link: '/admin/policy-documents',
    }).catch(() => {});
  }
  return updated;
};

// ─── Delete ──────────────────────────────────────────────────────────────────

const whoName = (u) => (u ? (`${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email) : 'Someone');

// Soft delete → move the policy to the Archive (recoverable). A reason is
// required; sends an IN-APP notification only (email is reserved for the
// permanent delete). Mirrors the document delete flow.
const deletePolicy = async (orgId, policyId, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for deletion is required.');

  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  if (policy.status === 'archived') throw new ApiError(400, 'Policy is already archived.');

  const updated = await prisma.orgPolicy.update({
    where: { id: policyId },
    data: { status: 'archived', deleteReason: cleanReason, deletedAt: new Date(), deletedById: userId },
  });

  auditService.createAuditLog({
    orgId, userId, action: 'policy.delete', entityType: 'orgPolicy', entityId: policyId,
    ipAddress: meta.ipAddress || null, userAgent: meta.userAgent || null,
    details: { title: policy.name, reason: cleanReason },
  }).catch((e) => console.error('Audit log (policy.delete) failed:', e.message));

  // Bulk callers pass meta.notify:false and send a single summary alert instead.
  if (meta.notify !== false) (async () => {
    const deleter = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
      : null;
    await notificationService.notifyOrgAdmins({
      orgId,
      excludeUserId: null,
      type: 'deletion',
      title: 'Policy deleted',
      message: `${whoName(deleter)} deleted the policy "${policy.name}". Reason: ${cleanReason}`,
      link: '/admin/policy-documents',
    });
  })().catch((e) => console.error('Policy archive notify failed:', e.message));

  return updated;
};

// Bulk archive company policies. Loops deletePolicy with notify off, collects
// successes/failures, then sends ONE summary alert to Org Admins.
const bulkDeletePolicies = async (orgId, ids, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for deletion is required.');
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No policies selected.');

  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try {
      await deletePolicy(orgId, id, userId, cleanReason, { ...meta, notify: false });
      succeeded.push({ id });
    } catch (e) {
      failed.push({ id, message: e.message || 'Failed' });
    }
  }

  if (succeeded.length) {
    (async () => {
      const deleter = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
        : null;
      const n = succeeded.length;
      await notificationService.notifyOrgAdmins({
        orgId,
        excludeUserId: null,
        type: 'deletion',
        title: `${n} polic${n === 1 ? 'y' : 'ies'} deleted`,
        message: `${whoName(deleter)} archived ${n} polic${n === 1 ? 'y' : 'ies'}. Reason: ${cleanReason}`,
        link: '/admin/policy-documents',
      });
    })().catch((e) => console.error('Bulk policy archive notify failed:', e.message));
  }

  return { succeeded, failed, total: unique.length };
};

// Restore an archived policy back to a draft so it can be re-published.
const restorePolicy = async (orgId, policyId) => {
  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  if (policy.status !== 'archived') throw new ApiError(400, 'Only archived policies can be restored.');
  return prisma.orgPolicy.update({
    where: { id: policyId },
    data: { status: 'draft', deleteReason: null, deletedAt: null, deletedById: null },
  });
};

// Permanently delete an ARCHIVED policy — purges the S3 file + DB row. A reason
// is required; sends an IN-APP notification AND an email (serious, irreversible).
const permanentDeletePolicy = async (orgId, policyId, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for permanent deletion is required.');

  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  if (policy.status !== 'archived') {
    throw new ApiError(400, 'Only archived policies can be permanently deleted. Delete (archive) it first.');
  }
  const title = policy.name;

  // Record BEFORE deleting — the audit log is the only trace left afterwards.
  await auditService.createAuditLog({
    orgId, userId, action: 'policy.permanent_delete', entityType: 'orgPolicy', entityId: policyId,
    ipAddress: meta.ipAddress || null, userAgent: meta.userAgent || null,
    details: { title, reason: cleanReason },
  }).catch((e) => console.error('Audit log (policy.permanent_delete) failed:', e.message));

  if (policy.s3Key) await deleteFromS3(policy.s3Key).catch(() => {});
  await prisma.orgPolicy.delete({ where: { id: policyId } });

  // Bulk callers pass meta.notify:false and send a single summary alert instead.
  if (meta.notify !== false) (async () => {
    const deleter = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
      : null;
    const who = whoName(deleter);
    const admins = await notificationService.notifyOrgAdmins({
      orgId,
      excludeUserId: null,
      type: 'deletion',
      title: 'Policy permanently deleted',
      message: `${who} permanently deleted the policy "${title}" from the archive. Reason: ${cleanReason}`,
    });
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
    await Promise.all((admins || []).map((a) =>
      emailService.sendDeletionAlert({
        to: a.email,
        adminFirstName: a.firstName,
        itemType: 'policy',
        itemTitle: title,
        deletedByName: who,
        reason: cleanReason,
        orgName: org?.name,
      }).catch((e) => console.error('Permanent-delete email (policy) failed:', e.message)),
    ));
  })().catch((e) => console.error('Policy permanent-delete notify failed:', e.message));
};

// Bulk restore archived policies (back to draft).
const bulkRestorePolicies = async (orgId, ids) => {
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No policies selected.');
  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try { await restorePolicy(orgId, id); succeeded.push({ id }); }
    catch (e) { failed.push({ id, message: e.message || 'Failed' }); }
  }
  return { succeeded, failed, total: unique.length };
};

// Bulk permanent delete. Loops with notify off → one summary in-app + email.
const bulkPermanentDeletePolicies = async (orgId, ids, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for permanent deletion is required.');
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No policies selected.');

  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try {
      await permanentDeletePolicy(orgId, id, userId, cleanReason, { ...meta, notify: false });
      succeeded.push({ id });
    } catch (e) {
      failed.push({ id, message: e.message || 'Failed' });
    }
  }

  if (succeeded.length) {
    (async () => {
      const deleter = userId
        ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
        : null;
      const who = whoName(deleter);
      const n = succeeded.length;
      const admins = await notificationService.notifyOrgAdmins({
        orgId,
        excludeUserId: null,
        type: 'deletion',
        title: `${n} polic${n === 1 ? 'y' : 'ies'} permanently deleted`,
        message: `${who} permanently deleted ${n} polic${n === 1 ? 'y' : 'ies'} from the archive. Reason: ${cleanReason}`,
      });
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
      await Promise.all((admins || []).map((a) =>
        emailService.sendDeletionAlert({
          to: a.email,
          adminFirstName: a.firstName,
          itemType: 'policy',
          itemTitle: `${n} polic${n === 1 ? 'y' : 'ies'}`,
          deletedByName: who,
          reason: cleanReason,
          orgName: org?.name,
        }).catch((e) => console.error('Bulk permanent-delete email (policy) failed:', e.message)),
      ));
    })().catch((e) => console.error('Bulk policy permanent-delete notify failed:', e.message));
  }

  return { succeeded, failed, total: unique.length };
};

export default {
  uploadPolicy,
  createFromEditor,
  updateEditorPolicy,
  updateUploadPolicy,
  listPolicies,
  downloadPolicy,
  deletePolicy,
  bulkDeletePolicies,
  restorePolicy,
  bulkRestorePolicies,
  permanentDeletePolicy,
  bulkPermanentDeletePolicies,
  submitForApproval,
  publishPolicy,
  rejectPolicy,
};
