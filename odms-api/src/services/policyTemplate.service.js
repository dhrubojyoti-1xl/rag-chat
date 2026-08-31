import prisma from '../config/database.js';
import { uploadToS3, getFromS3, deleteFromS3, getSignedDownloadUrl } from '../config/s3.js';
import ApiError from '../utils/ApiError.js';
import { randomBytes } from 'crypto';
import path from 'path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import HTMLtoDOCX from 'html-to-docx';
import auditService from './audit.service.js';
import notificationService from './notification.service.js';
import emailService from './email.service.js';

// ─── Utilities ──────────────────────────────────────────────────────────────

const streamToBuffer = async (stream) => {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
};

const generateS3Key = (prefix, originalName) => {
  const ext = path.extname(originalName).toLowerCase();
  const token = randomBytes(6).toString('hex');
  return `${prefix}/${Date.now()}-${token}${ext}`;
};

const formatDate = () =>
  new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

const safeName = (str) => (str || 'Company').replace(/[^\w\- ]/g, '').trim();

const isPdfFile = (fileName) => /\.pdf$/i.test(fileName);

// ─── HTML escaping (prevents XML corruption when data has &, <, >, " etc.) ──

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&#039;');

// Addresses can have newlines — convert to <br/> so they render in Word
const escapeAddress = (str) =>
  String(str || '')
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/\r?\n/g, '<br/>');

// ─── HTML variable replacement ──────────────────────────────────────────────

const replaceHtmlVars = (html, data) =>
  html
    .replace(/\{company_name\}/g,  escapeHtml(data.companyName))
    .replace(/\{mobile_number\}/g, escapeHtml(data.mobileNumber))
    .replace(/\{address\}/g,       escapeAddress(data.address))
    .replace(/\{email_id\}/g,      escapeHtml(data.emailId))
    .replace(/\{date\}/g,          escapeHtml(formatDate()))
    .replace(/\{year\}/g,          String(new Date().getFullYear()));

// ─── Quill HTML sanitizer ────────────────────────────────────────────────────
// Converts Quill-specific CSS classes to inline styles that html-to-docx handles.

const sanitizeQuillHtml = (html) =>
  html
    // ql-align classes → inline text-align style
    .replace(/class="([^"]*?)ql-align-center([^"]*?)"/g, 'style="text-align:center"')
    .replace(/class="([^"]*?)ql-align-right([^"]*?)"/g,  'style="text-align:right"')
    .replace(/class="([^"]*?)ql-align-justify([^"]*?)"/g,'style="text-align:justify"')
    // ql-indent classes → inline margin-left
    .replace(/class="([^"]*?)ql-indent-(\d+)([^"]*?)"/g,
      (_, _a, n, _b) => `style="margin-left:${parseInt(n, 10) * 2}em"`)
    // Remove all remaining ql- classes
    .replace(/\s*class="ql-[^"]*"/g, '')
    // Quill empty paragraph <p><br></p> → non-breaking space paragraph
    .replace(/<p><br\s*\/?><\/p>/g, '<p>&nbsp;</p>')
    // Quill trailing newline placeholder
    .replace(/<p><br><\/p>$/g, '');

// ─── HTML → DOCX conversion ─────────────────────────────────────────────────

const generateFromHtml = async (htmlContent, data, logoBuffer, template) => {
  // 1. Replace variables (HTML-escaped to prevent XML corruption)
  const filledHtml = replaceHtmlVars(htmlContent, data);

  // 2. Sanitize Quill-specific classes → standard inline styles
  const cleanHtml = sanitizeQuillHtml(filledHtml);

  // 3. Build logo block (base64 embed so no external request needed)
  let logoBlock = '';
  if (logoBuffer) {
    const isPng = logoBuffer[0] === 0x89 && logoBuffer[1] === 0x50; // PNG magic bytes
    const mime  = isPng ? 'image/png' : 'image/jpeg';
    const b64   = logoBuffer.toString('base64');
    logoBlock   = `<div style="text-align:center;margin-bottom:12pt">
      <img src="data:${mime};base64,${b64}"
           style="max-width:160px;max-height:70px;object-fit:contain"/>
    </div>`;
  }

  // 4. Wrap in a clean HTML shell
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
<body>${logoBlock}${cleanHtml}</body>
</html>`;

  // 5. Convert to DOCX  (no complexScriptsFont — not a valid html-to-docx option)
  const result = await HTMLtoDOCX(fullHtml, null, {
    orientation: 'portrait',
    margins: { top: 720, right: 1440, bottom: 720, left: 1440 },
    font:     'Calibri',
    fontSize: 22,            // 11pt in half-points (Word unit)
  });

  const buffer   = Buffer.isBuffer(result) ? result : Buffer.from(result);
  const fileName = `${safeName(data.companyName)} - ${safeName(template.name)}.docx`;

  return {
    buffer,
    fileName,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
};

// ─── Super Admin: Template Management ──────────────────────────────────────

// The placeholder keys the fill engine understands (must match generateFromPdf
// / generateFromDocx). Used to tell the admin, at upload time, whether a PDF's
// form fields will actually be filled.
const EXPECTED_TEMPLATE_FIELDS = ['company_name', 'mobile_number', 'address', 'email_id', 'date', 'year'];

// Inspect an uploaded PDF for AcroForm fields and report which recognized
// placeholders it contains — so the super admin knows immediately whether the
// PDF will auto-fill or download as a flat, read-only document (bug 0013995).
const detectPdfFields = async (buffer) => {
  try {
    const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
    const names = pdfDoc.getForm().getFields().map((f) => (f.getName() || '').trim());
    const present = new Set(names.map((n) => n.toLowerCase()));
    const recognized = EXPECTED_TEMPLATE_FIELDS.filter((k) => present.has(k));
    return {
      hasFormFields: names.length > 0,
      totalFields: names.length,
      recognizedFields: recognized,
      missingFields: EXPECTED_TEMPLATE_FIELDS.filter((k) => !present.has(k)),
      willAutoFill: recognized.length > 0,
    };
  } catch {
    // Unreadable/encrypted → treat as "no fillable fields" so the admin is warned.
    return {
      hasFormFields: false, totalFields: 0, recognizedFields: [],
      missingFields: EXPECTED_TEMPLATE_FIELDS, willAutoFill: false,
    };
  }
};

// Best-effort auto-conversion: when an admin uploads a FLAT PDF whose text
// contains the placeholder keywords (e.g. a line reading "company_name"), locate
// each keyword and drop a named AcroForm text field on top of it, so the PDF
// becomes fillable without the admin hand-crafting fields (feature for 0013995).
//
// Uses pdfjs-dist to read text + positions. Calibrated: pdf.js item.transform[4]
// = x-from-left and [5] = y-from-bottom, i.e. the SAME coordinate space pdf-lib
// uses — so positions map across directly, no flip. Reliable for standalone
// keyword tokens; inline/split text may not match (the admin still gets the
// upload warning in that case).
const autoAddPdfFields = async (buffer) => {
  const keySet = new Set(EXPECTED_TEMPLATE_FIELDS);

  // 1) Locate placeholder tokens per page.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: true,
  }).promise;

  const matchesByPage = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const found = [];
    for (const it of tc.items) {
      const str = it.str || '';
      if (!str.trim()) continue;
      const itemWidth = it.width || 0;
      const baseX = it.transform[4];
      const baseY = it.transform[5];
      const fontSize = Math.abs(it.transform[3]) || 12;
      const totalLen = str.length || 1;

      // Scan for placeholder keywords ANYWHERE inside the text run — not just
      // when the whole run equals a keyword. Real templates often put several
      // placeholders on one line (pdf.js then returns them as a SINGLE text
      // item like "company_name mobile_number address ..."), which the old
      // whole-item match missed entirely (bug 0013995). We approximate each
      // token's x / width from its character offset within the run (proportional
      // to the run's measured width) — accurate enough to drop a field over the
      // keyword. Optional surrounding {braces} are tolerated so a placeholder
      // written {company_name} (DOCX-style) also matches.
      const re = /\{?\s*([A-Za-z][A-Za-z_]*)\s*\}?/g;
      let mt;
      while ((mt = re.exec(str)) !== null) {
        const key = mt[1].toLowerCase();
        if (!keySet.has(key)) continue;
        const startIdx = mt.index;
        const matchLen = mt[0].length;
        found.push({
          key,
          x: baseX + (startIdx / totalLen) * itemWidth,
          y: baseY,
          width: (matchLen / totalLen) * itemWidth,
          fontSize,
        });
      }
    }
    matchesByPage.push(found);
  }
  try { await (pdf.destroy?.() ?? pdf.cleanup?.()); } catch { /* ignore */ }

  const total = matchesByPage.reduce((n, a) => n + a.length, 0);
  if (total === 0) return null; // nothing recognisable — leave the PDF as-is

  // 2) Insert fields at those positions with pdf-lib.
  const doc  = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const pages = doc.getPages();
  const fieldByName = {};

  const GAP = 10; // gap (pt) between the visible keyword and its value field

  for (let i = 0; i < matchesByPage.length; i++) {
    const page = pages[i];
    if (!page) continue;
    const pageWidth = page.getWidth();
    const onPage = matchesByPage[i];
    if (!onPage.length) continue;

    // The typed keyword stays VISIBLE and acts as the label; the value goes to
    // its RIGHT (no masking). Keywords typed as a vertical list share a left
    // edge, so group them into columns and align every value field in a column
    // to a common x (widest keyword's right edge + gap) — values line up neatly.
    const COL_TOL = 6; // pts: left-x values within this belong to the same column
    const columns = [];
    for (const m of onPage) {
      let col = columns.find((c) => Math.abs(c.x - m.x) <= COL_TOL);
      if (!col) { col = { x: m.x, right: 0, items: [] }; columns.push(col); }
      col.right = Math.max(col.right, m.x + m.width);
      col.items.push(m);
    }

    for (const col of columns) {
      const valueX = Math.min(col.right + GAP, pageWidth - 80);
      for (const m of col.items) {
        const fs = m.fontSize;
        const bottom = m.y - fs * 0.28;          // baseline → box bottom
        const height = fs * 1.35;

        // Stop the value field before any OTHER keyword sitting to the right on
        // the same line (rare, but keeps multi-keyword lines from overlapping).
        let rightLimit = pageWidth - 20;
        for (const o of onPage) {
          if (o === m) continue;
          if (Math.abs(o.y - m.y) <= fs * 0.5 && o.x > valueX) {
            rightLimit = Math.min(rightLimit, o.x - 4);
          }
        }
        const width = Math.max(60, rightLimit - valueX);

        // One field per name; extra occurrences add another widget (same value).
        let field = fieldByName[m.key];
        if (!field) {
          field = form.createTextField(m.key);
          try { field.setFontSize(Math.min(fs, 12)); } catch { /* default */ }
          fieldByName[m.key] = field;
        }
        field.addToPage(page, { x: valueX, y: bottom, width, height, borderWidth: 0 });
      }
    }
  }
  for (const f of Object.values(fieldByName)) {
    try { f.setText(''); f.updateAppearances(font); } catch { /* ignore */ }
  }

  return { buffer: Buffer.from(await doc.save()), fieldsAdded: Object.keys(fieldByName), count: total };
};

const uploadTemplate = async (file, name, description, userId) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== '.docx' && ext !== '.pdf') {
    throw new ApiError(400, 'Only .docx or .pdf files are supported as policy templates.');
  }

  let buffer = file.buffer;
  let pdfDetection = null;

  if (ext === '.pdf') {
    pdfDetection = await detectPdfFields(buffer);
    // If it has no usable fields, TRY to auto-add them from the placeholder text.
    if (!pdfDetection.willAutoFill) {
      try {
        const converted = await autoAddPdfFields(buffer);
        if (converted) {
          buffer = converted.buffer;
          pdfDetection = {
            hasFormFields: true,
            totalFields: converted.fieldsAdded.length,
            recognizedFields: converted.fieldsAdded,
            missingFields: EXPECTED_TEMPLATE_FIELDS.filter((k) => !converted.fieldsAdded.includes(k)),
            willAutoFill: true,
            autoConverted: true, // tells the UI we generated the fields for them
          };
        }
      } catch (err) {
        console.error('PDF auto-field conversion failed:', err?.message || err);
      }
    }
  }

  const s3Key = generateS3Key('policy-templates', file.originalname);
  await uploadToS3(buffer, s3Key, file.mimetype);

  const created = await prisma.policyTemplate.create({
    data: {
      name,
      description: description || null,
      fileName: file.originalname,
      s3Key,
      fileSize: buffer.length,
      createdById: userId,
    },
  });

  // pdfDetection is transient (not persisted) — the frontend uses it to show an
  // upload-time success/warning message.
  return { ...created, pdfDetection };
};

const listTemplates = async (activeOnly = false, archived = false) => {
  // MongoDB gotcha: existing rows predate `archivedAt`, so the field is ABSENT
  // (not explicitly null). Prisma's `{ archivedAt: null }` does NOT match absent
  // fields — so "not archived" must match BOTH absent (isSet:false, legacy rows)
  // AND explicit null (restored rows). Archived = a real date (not null).
  const notArchived = { OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }] };
  const where = archived
    ? { archivedAt: { not: null } }
    : (activeOnly ? { AND: [notArchived, { isActive: true }] } : notArchived);
  return prisma.policyTemplate.findMany({ where, orderBy: { createdAt: 'desc' } });
};

const tplWhoName = (u) => (u ? (`${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email) : 'Someone');

// Soft delete → move a template to the Archive (recoverable). A reason is
// required; sends an IN-APP notification to platform admins (email is reserved
// for the permanent delete). Mirrors the document/policy delete flow.
const deleteTemplate = async (id, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for deletion is required.');
  const template = await prisma.policyTemplate.findUnique({ where: { id } });
  if (!template) throw new ApiError(404, 'Policy template not found.');
  if (template.archivedAt) throw new ApiError(400, 'Template is already archived.');

  const updated = await prisma.policyTemplate.update({
    where: { id },
    data: { archivedAt: new Date(), deleteReason: cleanReason, deletedById: userId, isActive: false },
  });

  auditService.createAuditLog({
    orgId: null, userId, action: 'policy_template.delete', entityType: 'policyTemplate', entityId: id,
    ipAddress: meta.ipAddress || null, userAgent: meta.userAgent || null,
    details: { name: template.name, reason: cleanReason },
  }).catch((e) => console.error('Audit (policy_template.delete) failed:', e.message));

  // Bulk callers pass meta.notify:false and send a single summary alert instead.
  if (meta.notify !== false) (async () => {
    const deleter = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
      : null;
    await notificationService.notifyPlatformAdmins({
      excludeUserId: null,
      type: 'deletion',
      title: 'Policy template deleted',
      message: `${tplWhoName(deleter)} deleted the template "${template.name}". Reason: ${cleanReason}`,
      link: '/admin/policy-documents',
    });
  })().catch((e) => console.error('Template archive notify failed:', e.message));

  return updated;
};

// Bulk archive templates. Loops deleteTemplate with notify off, collects
// successes/failures, then sends ONE summary alert to Platform Admins.
const bulkDeleteTemplates = async (ids, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for deletion is required.');
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No templates selected.');

  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try {
      await deleteTemplate(id, userId, cleanReason, { ...meta, notify: false });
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
      await notificationService.notifyPlatformAdmins({
        excludeUserId: null,
        type: 'deletion',
        title: `${n} template${n === 1 ? '' : 's'} deleted`,
        message: `${tplWhoName(deleter)} archived ${n} policy template${n === 1 ? '' : 's'}. Reason: ${cleanReason}`,
        link: '/admin/policy-documents',
      });
    })().catch((e) => console.error('Bulk template archive notify failed:', e.message));
  }

  return { succeeded, failed, total: unique.length };
};

// Restore an archived template (back to inactive, so it can be re-activated).
const restoreTemplate = async (id) => {
  const template = await prisma.policyTemplate.findUnique({ where: { id } });
  if (!template) throw new ApiError(404, 'Policy template not found.');
  if (!template.archivedAt) throw new ApiError(400, 'Only archived templates can be restored.');
  return prisma.policyTemplate.update({
    where: { id },
    data: { archivedAt: null, deleteReason: null, deletedById: null },
  });
};

// Permanently delete an ARCHIVED template — purges S3 + DB. Reason required;
// sends IN-APP notification AND email to platform admins.
const permanentDeleteTemplate = async (id, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for permanent deletion is required.');
  const template = await prisma.policyTemplate.findUnique({ where: { id } });
  if (!template) throw new ApiError(404, 'Policy template not found.');
  if (!template.archivedAt) {
    throw new ApiError(400, 'Only archived templates can be permanently deleted. Delete (archive) it first.');
  }
  const name = template.name;

  auditService.createAuditLog({
    orgId: null, userId, action: 'policy_template.permanent_delete', entityType: 'policyTemplate', entityId: id,
    ipAddress: meta.ipAddress || null, userAgent: meta.userAgent || null,
    details: { name, reason: cleanReason },
  }).catch((e) => console.error('Audit (policy_template.permanent_delete) failed:', e.message));

  // Only hit S3 when a key exists, and never let an S3 failure block the DB delete.
  if (template.s3Key) {
    try { await deleteFromS3(template.s3Key); } catch (err) {
      console.error(`Policy template S3 delete failed for key ${template.s3Key}:`, err?.message || err);
    }
  }
  await prisma.policyTemplate.delete({ where: { id } });

  // Bulk callers pass meta.notify:false and send a single summary alert instead.
  if (meta.notify !== false) (async () => {
    const deleter = userId
      ? await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true, email: true } })
      : null;
    const who = tplWhoName(deleter);
    const admins = await notificationService.notifyPlatformAdmins({
      excludeUserId: null,
      type: 'deletion',
      title: 'Policy template permanently deleted',
      message: `${who} permanently deleted the template "${name}" from the archive. Reason: ${cleanReason}`,
    });
    await Promise.all((admins || []).map((a) =>
      emailService.sendDeletionAlert({
        to: a.email,
        adminFirstName: a.firstName,
        itemType: 'policy',
        itemTitle: name,
        deletedByName: who,
        reason: cleanReason,
        orgName: 'Platform',
      }).catch((e) => console.error('Permanent-delete email (template) failed:', e.message)),
    ));
  })().catch((e) => console.error('Template permanent-delete notify failed:', e.message));
};

// Bulk restore archived templates.
const bulkRestoreTemplates = async (ids) => {
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No templates selected.');
  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try { await restoreTemplate(id); succeeded.push({ id }); }
    catch (e) { failed.push({ id, message: e.message || 'Failed' }); }
  }
  return { succeeded, failed, total: unique.length };
};

// Bulk permanent delete. Loops with notify off → one summary in-app + email.
const bulkPermanentDeleteTemplates = async (ids, userId = null, reason = '', meta = {}) => {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason for permanent deletion is required.');
  const unique = [...new Set((ids || []).map(String))].filter(Boolean);
  if (!unique.length) throw new ApiError(400, 'No templates selected.');

  const succeeded = [];
  const failed = [];
  for (const id of unique) {
    try {
      await permanentDeleteTemplate(id, userId, cleanReason, { ...meta, notify: false });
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
      const who = tplWhoName(deleter);
      const n = succeeded.length;
      const admins = await notificationService.notifyPlatformAdmins({
        excludeUserId: null,
        type: 'deletion',
        title: `${n} template${n === 1 ? '' : 's'} permanently deleted`,
        message: `${who} permanently deleted ${n} policy template${n === 1 ? '' : 's'} from the archive. Reason: ${cleanReason}`,
      });
      await Promise.all((admins || []).map((a) =>
        emailService.sendDeletionAlert({
          to: a.email,
          adminFirstName: a.firstName,
          itemType: 'policy',
          itemTitle: `${n} template${n === 1 ? '' : 's'}`,
          deletedByName: who,
          reason: cleanReason,
          orgName: 'Platform',
        }).catch((e) => console.error('Bulk permanent-delete email (template) failed:', e.message)),
      ));
    })().catch((e) => console.error('Bulk template permanent-delete notify failed:', e.message));
  }

  return { succeeded, failed, total: unique.length };
};

const toggleTemplate = async (id) => {
  const template = await prisma.policyTemplate.findUnique({ where: { id } });
  if (!template) throw new ApiError(404, 'Policy template not found.');
  return prisma.policyTemplate.update({
    where: { id },
    data: { isActive: !template.isActive },
  });
};

const createFromEditor = async (name, description, htmlContent, userId) => {
  if (!htmlContent?.trim()) throw new ApiError(400, 'Template content cannot be empty.');
  return prisma.policyTemplate.create({
    data: {
      name,
      description: description || null,
      htmlContent,
      templateSource: 'editor',
      isActive: true,
      createdById: userId,
    },
  });
};

const updateEditorTemplate = async (id, { name, description, htmlContent }) => {
  const tpl = await prisma.policyTemplate.findUnique({ where: { id } });
  if (!tpl) throw new ApiError(404, 'Template not found.');
  if (tpl.templateSource !== 'editor') throw new ApiError(400, 'Only editor-created templates can be edited.');
  return prisma.policyTemplate.update({
    where: { id },
    data: {
      ...(name        ? { name }        : {}),
      ...(description !== undefined ? { description } : {}),
      ...(htmlContent ? { htmlContent } : {}),
    },
  });
};

// ─── Org: Policy Profile ─────────────────────────────────────────────────────

const PROFILE_SETTING_KEYS = [
  'policy_company_name',
  'policy_mobile_number',
  'policy_address',
  'policy_email_id',
  'policy_logo_s3_key',
];

const saveOrgPolicyProfile = async (orgId, data) => {
  const { companyName, mobileNumber, address, emailId } = data;
  const entries = [
    { key: 'policy_company_name', value: companyName ?? '' },
    { key: 'policy_mobile_number', value: mobileNumber ?? '' },
    { key: 'policy_address', value: address ?? '' },
    { key: 'policy_email_id', value: emailId ?? '' },
  ];
  await Promise.all(
    entries.map(({ key, value }) =>
      prisma.orgSetting.upsert({
        where: { orgId_key: { orgId, key } },
        create: { orgId, key, value },
        update: { value },
      })
    )
  );
};

const getOrgPolicyProfile = async (orgId) => {
  const settings = await prisma.orgSetting.findMany({
    where: { orgId, key: { in: PROFILE_SETTING_KEYS } },
  });
  const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  const logoS3Key = map.policy_logo_s3_key || null;
  // Presign a short-lived URL so the frontend can render <img src={logoUrl}>
  // — otherwise it only had the S3 key (not directly loadable in the browser).
  let logoUrl = null;
  if (logoS3Key) {
    try {
      logoUrl = await getSignedDownloadUrl(logoS3Key, 3600);
    } catch {
      logoUrl = null; // silently omit if S3 hiccups; UI falls back to placeholder
    }
  }
  return {
    companyName: map.policy_company_name || '',
    mobileNumber: map.policy_mobile_number || '',
    address: map.policy_address || '',
    emailId: map.policy_email_id || '',
    logoS3Key,
    logoUrl,
  };
};

const uploadOrgLogo = async (orgId, file) => {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
    throw new ApiError(400, 'Logo must be PNG, JPEG, or WebP.');
  }
  const s3Key = generateS3Key(`${orgId}/policy-logos`, file.originalname);
  await uploadToS3(file.buffer, s3Key, file.mimetype);
  await prisma.orgSetting.upsert({
    where: { orgId_key: { orgId, key: 'policy_logo_s3_key' } },
    create: { orgId, key: 'policy_logo_s3_key', value: s3Key },
    update: { value: s3Key },
  });
  return { logoS3Key: s3Key };
};

const removeOrgLogo = async (orgId) => {
  const setting = await prisma.orgSetting.findUnique({
    where: { orgId_key: { orgId, key: 'policy_logo_s3_key' } },
  });
  // Nothing stored — treat as a no-op so the UI ends up in the "no logo" state
  // either way.
  if (!setting?.value) return { logoS3Key: null };
  // Best-effort delete of the S3 object so we don't leave orphaned files behind;
  // never let an S3 hiccup block clearing the reference.
  try {
    await deleteFromS3(setting.value);
  } catch {
    // ignore — the setting is still cleared below
  }
  await prisma.orgSetting.deleteMany({
    where: { orgId, key: 'policy_logo_s3_key' },
  });
  return { logoS3Key: null };
};

// ─── DOCX logo injection (direct OOXML — no buggy image module) ──────────────

const detectImageExt = (buf) => {
  if (buf?.[0] === 0x89 && buf?.[1] === 0x50) return 'png';   // PNG
  if (buf?.[0] === 0xff && buf?.[1] === 0xd8) return 'jpeg';  // JPEG
  return 'png';
};

/**
 * Injects the org logo into the DOCX zip at the {%logo} placeholder by:
 *  1. adding the image to word/media/
 *  2. registering a relationship in document.xml.rels
 *  3. declaring the image extension in [Content_Types].xml
 *  4. swapping the {%logo} text run for an inline <w:drawing>
 * If no logo is given, the {%logo} placeholder is simply removed.
 * All namespaces are declared inline so the drawing is self-contained.
 */
const injectLogoIntoDocxZip = (zip, logoBuffer) => {
  const docFile = zip.file('word/document.xml');
  if (!docFile) return;
  let docXml = docFile.asText();

  // No logo → strip the placeholder entirely
  if (!logoBuffer) {
    docXml = docXml
      .replace(/<w:t[^>]*>\{%logo\}<\/w:t>/g, '<w:t></w:t>')
      .replace(/\{%logo\}/g, '');
    zip.file('word/document.xml', docXml);
    return;
  }

  const ext       = detectImageExt(logoBuffer);
  const mediaName = `logo_inject.${ext}`;
  const rId       = 'rIdLogoInject';

  // 1. media
  zip.file(`word/media/${mediaName}`, logoBuffer);

  // 2. relationship
  const relsPath = 'word/_rels/document.xml.rels';
  const relsFile = zip.file(relsPath);
  if (relsFile) {
    let rels = relsFile.asText();
    if (!rels.includes(rId)) {
      rels = rels.replace(
        '</Relationships>',
        `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${mediaName}"/></Relationships>`
      );
      zip.file(relsPath, rels);
    }
  }

  // 3. content-type default for this extension
  const ctPath = '[Content_Types].xml';
  const ctFile = zip.file(ctPath);
  if (ctFile) {
    let ct = ctFile.asText();
    const ctType = ext === 'png' ? 'image/png' : 'image/jpeg';
    if (!new RegExp(`Extension="${ext}"`).test(ct)) {
      ct = ct.replace('</Types>', `<Default Extension="${ext}" ContentType="${ctType}"/></Types>`);
      zip.file(ctPath, ct);
    }
  }

  // 4. inline drawing (namespaces declared inline → self-contained)
  const W = Math.round(180 * 9525);  // ~180px wide, in EMU
  const H = Math.round(70 * 9525);   // ~70px tall
  const drawing =
    `<w:drawing>` +
    `<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${W}" cy="${H}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:docPr id="1001" name="Logo"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="1001" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${W}" cy="${H}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;

  // 5. swap the first {%logo} text run for the drawing, remove any extras
  if (/<w:t[^>]*>\{%logo\}<\/w:t>/.test(docXml)) {
    docXml = docXml.replace(/<w:t[^>]*>\{%logo\}<\/w:t>/, drawing);
  } else if (docXml.includes('{%logo}')) {
    docXml = docXml.replace('{%logo}', drawing);
  }
  docXml = docXml
    .replace(/<w:t[^>]*>\{%logo\}<\/w:t>/g, '<w:t></w:t>')
    .replace(/\{%logo\}/g, '');

  zip.file('word/document.xml', docXml);
};

// ─── DOCX Generation ────────────────────────────────────────────────────────

const generateFromDocx = async (templateBuffer, data, logoBuffer, template) => {
  const zip = new PizZip(templateBuffer);

  // Inject (or strip) the logo BEFORE docxtemplater runs the text vars
  injectLogoIntoDocxZip(zip, logoBuffer);

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',   // any unexpected leftover tag → empty, never crash
  });

  doc.render({
    company_name:  data.companyName,
    mobile_number: data.mobileNumber,
    address:       data.address,
    email_id:      data.emailId,
    date: formatDate(),
    year: String(new Date().getFullYear()),
  });

  const buffer = doc.getZip().generate({ type: 'nodebuffer' });
  const fileName = `${safeName(data.companyName)} - ${safeName(template.name)}.docx`;

  return {
    buffer,
    fileName,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
};

// ─── PDF Generation ─────────────────────────────────────────────────────────

/**
 * How PDF templates work:
 *  - Super admin creates a PDF with AcroForm text fields.
 *  - Field names must exactly match the placeholder keys:
 *      company_name | mobile_number | address | email_id | date | year
 *  - Server fills those fields and flattens the form (makes it non-editable).
 *  - If the PDF has no form fields, it is returned as-is (read-only distribution).
 */
const generateFromPdf = async (templateBuffer, data, template) => {
  const fieldValues = {
    company_name:  data.companyName,
    mobile_number: data.mobileNumber,
    address:       data.address,
    email_id:      data.emailId,
    date:          formatDate(),
    year:          String(new Date().getFullYear()),
  };

  // Load once to inspect. If this PDF has zero AcroForm fields (typically
  // because it was uploaded before the auto-add-on-upload logic existed OR
  // the auto-add silently failed on that specific file), run the SAME
  // keyword-to-field conversion here as a download-time fallback so old
  // templates get repaired on the fly instead of downloading as flat text.
  let workingBuffer = templateBuffer;
  let pdfDoc = await PDFDocument.load(workingBuffer, { ignoreEncryption: true });
  if (pdfDoc.getForm().getFields().length === 0) {
    try {
      const converted = await autoAddPdfFields(workingBuffer);
      if (converted?.buffer) {
        workingBuffer = converted.buffer;
        pdfDoc = await PDFDocument.load(workingBuffer, { ignoreEncryption: true });
      }
    } catch (err) {
      // Best-effort. If pdfjs / pdf-lib chokes on this PDF, fall through
      // and distribute it as-is — same as pre-fallback behaviour.
      console.error('Download-time PDF auto-field conversion failed:', err?.message || err);
    }
  }
  const form   = pdfDoc.getForm();
  const fields = form.getFields();

  // Embed a standard font. Fields created by external editors (PDFescape,
  // LibreOffice) frequently ship without a usable default appearance/font, so
  // pdf-lib sets the value but renders it BLANK after flatten() — which looks
  // like "the PDF isn't being filled" (bug 0013995). Regenerating appearances
  // with an embedded font fixes that.
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Match field names case-insensitively and trimmed, so a field named
  // "Company_Name" or " company_name " still resolves to the right value.
  const norm = (s) => (s || '').trim().toLowerCase();
  const valueByNorm = {};
  for (const [k, v] of Object.entries(fieldValues)) valueByNorm[norm(k)] = v;

  let filledCount = 0;

  for (const field of fields) {
    const rawName = field.getName();
    const value = valueByNorm[norm(rawName)];
    if (value !== undefined) {
      try {
        const textField = form.getTextField(rawName);
        textField.setText(String(value ?? ''));
        // Give the field a concrete font so its value is actually visible.
        try { textField.updateAppearances(helvetica); } catch { /* fall back to form-level below */ }
        filledCount++;
      } catch {
        // Field exists but is not a text field — skip silently
      }
    }
  }

  // Flatten only if we actually filled something (otherwise keep interactive).
  if (filledCount > 0) {
    // Regenerate ALL field appearances with the embedded font before flattening
    // — guarantees the filled text renders regardless of the source editor.
    try { form.updateFieldAppearances(helvetica); } catch { /* best-effort */ }
    form.flatten();
  }

  const buffer   = Buffer.from(await pdfDoc.save());
  const fileName = `${safeName(data.companyName)} - ${safeName(template.name)}.pdf`;

  return { buffer, fileName, mimeType: 'application/pdf' };
};

// ─── Unified Generate Entry Point ────────────────────────────────────────────

const generateDocument = async (templateId, orgId, inputData) => {
  const template = await prisma.policyTemplate.findFirst({
    where: { id: templateId, isActive: true },
  });
  if (!template) throw new ApiError(404, 'Policy template not found or inactive.');

  // Merge saved profile with any overrides from the request
  const profile      = await getOrgPolicyProfile(orgId);
  const companyName  = (inputData.companyName  ?? '').trim() || profile.companyName;
  const mobileNumber = (inputData.mobileNumber ?? '').trim() || profile.mobileNumber;
  const address      = (inputData.address      ?? '').trim() || profile.address;
  const emailId      = (inputData.emailId      ?? '').trim() || profile.emailId;

  const data = { companyName, mobileNumber, address, emailId };

  // ── Fetch logo early — used by both DOCX and HTML generators
  let logoBuffer = null;
  const logoKey  = inputData.logoS3Key || profile.logoS3Key;
  if (logoKey) {
    try {
      const logoObj = await getFromS3(logoKey);
      logoBuffer    = await streamToBuffer(logoObj.Body);
    } catch { /* logo missing — continue without it */ }
  }

  // ── Editor-created templates: substitute vars in HTML then convert to DOCX
  if (template.templateSource === 'editor') {
    if (!template.htmlContent) throw new ApiError(500, 'Template content is missing.');
    return generateFromHtml(template.htmlContent, data, logoBuffer, template);
  }

  // Fetch template file from S3
  const s3Obj          = await getFromS3(template.s3Key);
  const templateBuffer = await streamToBuffer(s3Obj.Body);

  // Route to the correct generator
  if (isPdfFile(template.fileName)) {
    return generateFromPdf(templateBuffer, data, template);
  }

  return generateFromDocx(templateBuffer, data, logoBuffer, template);
};

// ─── Template Preview ─────────────────────────────────────────────────────────

const previewTemplate = async (templateId) => {
  const template = await prisma.policyTemplate.findFirst({ where: { id: templateId } });
  if (!template) throw new ApiError(404, 'Template not found.');

  // Editor template — return HTML directly
  if (template.templateSource === 'editor') {
    return { type: 'html', content: template.htmlContent || '<p>No content</p>', name: template.name };
  }

  const s3Obj = await getFromS3(template.s3Key);
  const buffer = await streamToBuffer(s3Obj.Body);

  // PDF — return base64 so frontend can embed in an iframe
  if (isPdfFile(template.fileName)) {
    return {
      type:    'pdf',
      content: buffer.toString('base64'),
      name:    template.name,
    };
  }

  // DOCX — convert to HTML using mammoth
  const mammoth = await import('mammoth');
  const result  = await mammoth.convertToHtml({ buffer });
  return { type: 'html', content: result.value || '<p>Unable to preview this document.</p>', name: template.name };
};

// Generate a ready-to-use blank PDF containing the six named AcroForm fields,
// so a super admin can start from a working file instead of hand-crafting form
// fields in an external editor. They can edit the layout/labels — as long as the
// field names stay intact, it will auto-fill (feature for bug 0013995).
const generateBlankPdfTemplate = async () => {
  const doc  = await PDFDocument.create();
  const page = doc.addPage([595, 842]); // A4
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();

  page.drawText('Policy Template', { x: 50, y: 792, size: 16, font });
  page.drawText('Edit the layout and labels as you like — keep the fields and their names to enable auto-fill.',
    { x: 50, y: 770, size: 8, font });

  const rows = [
    { name: 'company_name',  label: 'Company Name:' },
    { name: 'mobile_number', label: 'Mobile Number:' },
    { name: 'address',       label: 'Address:' },
    { name: 'email_id',      label: 'Email ID:' },
    { name: 'date',          label: 'Date:' },
    { name: 'year',          label: 'Year:' },
  ];
  let y = 710;
  for (const r of rows) {
    page.drawText(r.label, { x: 50, y: y + 4, size: 12, font });
    const tf = form.createTextField(r.name);
    tf.addToPage(page, { x: 190, y, width: 320, height: 22, borderWidth: 1 });
    tf.setText('');
    tf.updateAppearances(font);
    y -= 55;
  }
  return Buffer.from(await doc.save());
};

export default {
  uploadTemplate,
  generateBlankPdfTemplate,
  listTemplates,
  deleteTemplate,
  bulkDeleteTemplates,
  restoreTemplate,
  bulkRestoreTemplates,
  permanentDeleteTemplate,
  bulkPermanentDeleteTemplates,
  toggleTemplate,
  createFromEditor,
  updateEditorTemplate,
  saveOrgPolicyProfile,
  getOrgPolicyProfile,
  uploadOrgLogo,
  removeOrgLogo,
  generateDocument,
  previewTemplate,
};
