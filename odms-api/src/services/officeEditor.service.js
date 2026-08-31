/**
 * OnlyOffice Docs integration — edit Word/Excel/PowerPoint in the browser.
 *
 * Flow:
 *   1. Frontend asks GET /documents/:id/office-config. We return the editor
 *      config (a presigned S3 URL of the current file + a save callback URL),
 *      optionally signed with the Document Server's JWT secret.
 *   2. The browser loads the Document Server's api.js and mounts the editor.
 *   3. When the user saves, the Document Server POSTs to our callback URL with
 *      a URL to the edited file. We download it and store it as a NEW version.
 *
 * The whole feature is DISABLED unless `config.onlyoffice.url` is set — every
 * entry point checks isEnabled() first, so a deployment without a Document
 * Server behaves exactly as before.
 */
import jwt from 'jsonwebtoken';
import path from 'path';
import { randomBytes } from 'crypto';
import prisma from '../config/database.js';
import config from '../config/index.js';
import ApiError from '../utils/ApiError.js';
import { getSignedDownloadUrl, getFromS3, uploadToS3, deleteFromS3 } from '../config/s3.js';
import { resolveDocumentAccess } from '../utils/documentAccess.js';
import { canEditDocument } from '../utils/visibilityFilter.js';
import versionService from './version.service.js';

export const isEnabled = () => !!config.onlyoffice.url;

// extension → { type: OnlyOffice documentType, editable }. Anything not listed
// can't be opened in the Office editor.
const EXT_MAP = {
  // Legacy binary formats (doc/xls/ppt) are now editable too — OnlyOffice opens
  // them and saves the edits back. Modern OOXML (docx/xlsx/pptx) remains ideal.
  doc: { type: 'word', editable: true },
  docx: { type: 'word', editable: true },
  odt: { type: 'word', editable: true },
  rtf: { type: 'word', editable: true },
  txt: { type: 'word', editable: true },
  xls: { type: 'cell', editable: true },
  xlsx: { type: 'cell', editable: true },
  ods: { type: 'cell', editable: true },
  csv: { type: 'cell', editable: true },
  ppt: { type: 'slide', editable: true },
  pptx: { type: 'slide', editable: true },
  odp: { type: 'slide', editable: true },
};

// MIME → extension, used when the S3 key has no usable extension.
const MIME_EXT = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-powerpoint': 'ppt',
  'text/plain': 'txt',
  'text/csv': 'csv',
};

const extFrom = (filePath, fileType) => {
  const m = /\.([a-z0-9]+)$/i.exec(filePath || '');
  if (m && EXT_MAP[m[1].toLowerCase()]) return m[1].toLowerCase();
  return MIME_EXT[fileType] || null;
};

// The current file backing a document = its latest version's file, falling back
// to the document's own filePath.
const currentFileOf = async (document) => {
  const latest = await prisma.documentVersion.findFirst({
    where: { documentId: document.id },
    orderBy: { versionNumber: 'desc' },
    select: { filePath: true, fileType: true, versionNumber: true },
  });
  return {
    filePath: latest?.filePath || document.filePath,
    fileType: latest?.fileType || document.fileType,
    versionNumber: latest?.versionNumber || 1,
  };
};

// The file backing a SPECIFIC version (for viewing an older version in the Office
// viewer). Falls back to the latest file if the version can't be found.
const fileOfVersion = async (document, versionNumber) => {
  const n = Number(versionNumber);
  if (!n) return currentFileOf(document);
  const v = await prisma.documentVersion.findFirst({
    where: { documentId: document.id, versionNumber: n },
    select: { filePath: true, fileType: true, versionNumber: true },
  });
  if (!v?.filePath) return currentFileOf(document);
  return { filePath: v.filePath, fileType: v.fileType, versionNumber: v.versionNumber };
};

/**
 * Build the OnlyOffice editor config for a viewer. Throws ApiError for
 * disabled/forbidden/non-Office cases so the controller returns a clean status.
 */
export const buildEditorConfig = async (documentId, orgId, viewer) => {
  if (!isEnabled()) throw new ApiError(503, 'Office editing is not configured on this server.');

  const document = await prisma.document.findFirst({ where: { id: documentId, orgId } });
  if (!document) throw new ApiError(404, 'Document not found');

  // Access: must be able to view; edit mode requires the edit right.
  const access = await resolveDocumentAccess(orgId, document, viewer);
  if (!access.canView) throw new ApiError(403, 'You do not have access to this document.');
  const mayEdit = access.canView && (canEditDocument(document, viewer) || access.canEditGrant);

  // A specific version can be requested (View a past version) — it's always
  // read-only; editing only ever targets the current file.
  const requestedVersion = viewer.version ? Number(viewer.version) : null;
  const cur = requestedVersion ? await fileOfVersion(document, requestedVersion) : await currentFileOf(document);
  const ext = extFrom(cur.filePath, cur.fileType);
  const meta = ext && EXT_MAP[ext];
  if (!meta) throw new ApiError(400, 'This file type cannot be opened in the Office editor.');

  const editable = !viewer.forceView && !requestedVersion && mayEdit && meta.editable && document.status !== 'archived';

  // The Document Server fetches the current file from OUR API (server-to-server,
  // token-authenticated), which streams the bytes from S3. This is far more
  // robust than handing OnlyOffice a presigned S3 URL directly — presigned links
  // break the Doc Server's plain HTTP fetch whenever the AWS SDK adds checksum
  // query params (x-amz-checksum-mode), or on region/SSL quirks, surfacing as
  // "Download failed". Routing through our own domain removes all of that.
  const downloadToken = jwt.sign(
    { documentId, orgId, userId: viewer.userId, version: cur.versionNumber, purpose: 'office-download' },
    config.jwt.secret,
    { expiresIn: '12h' },
  );
  const fileUrl = `${config.onlyoffice.callbackBaseUrl}/api/documents/${documentId}/office-download?token=${downloadToken}`;

  // Cache key: unique per document + version + last change, so the editor never
  // serves a stale cached copy after a new version is saved. OnlyOffice requires
  // key ≤ 128 chars, [A-Za-z0-9-_].
  const key = `${documentId}_${cur.versionNumber}_${Date.parse(document.updatedAt) || 0}`.slice(0, 128);

  // Short-lived token identifying who is editing, echoed back on the callback so
  // the saved version is attributed to the right user/org.
  const callbackToken = jwt.sign(
    { documentId, orgId, userId: viewer.userId, purpose: 'office-callback' },
    config.jwt.secret,
    { expiresIn: '12h' },
  );
  const callbackUrl = `${config.onlyoffice.callbackBaseUrl}/api/documents/${documentId}/office-callback?token=${callbackToken}`;

  const cfg = {
    document: {
      fileType: ext,
      key,
      title: `${document.title}.${ext}`,
      url: fileUrl,
      permissions: {
        edit: editable,
        download: access.canDownload,
        print: access.canDownload,
      },
    },
    documentType: meta.type,
    editorConfig: {
      mode: editable ? 'edit' : 'view',
      lang: 'en',
      callbackUrl,
      user: { id: viewer.userId || 'anon', name: viewer.name || 'User' },
      customization: { forcesave: true, autosave: true },
    },
  };

  // Sign the whole config when the Document Server has JWT enabled.
  if (config.onlyoffice.jwtSecret) {
    cfg.token = jwt.sign(cfg, config.onlyoffice.jwtSecret);
  }

  return { documentServerUrl: config.onlyoffice.url, config: cfg, editable };
};

/**
 * Stream the current file of a document to the Document Server. Called by the
 * `office-download` route (server-to-server, no session auth) — the JWT in the
 * URL identifies the document + org. Returns the S3 body stream + metadata.
 */
export const streamOfficeDocument = async (paramId, token) => {
  let claims;
  try {
    claims = jwt.verify(token, config.jwt.secret);
  } catch {
    throw new ApiError(401, 'Invalid or expired download token.');
  }
  if (claims.purpose !== 'office-download' || claims.documentId !== paramId) {
    throw new ApiError(400, 'Download token does not match this document.');
  }
  const document = await prisma.document.findFirst({ where: { id: paramId, orgId: claims.orgId } });
  if (!document) throw new ApiError(404, 'Document not found');
  // The token carries the exact version this editor session opened, so an old
  // version being viewed streams its own file, not the latest.
  const cur = claims.version ? await fileOfVersion(document, claims.version) : await currentFileOf(document);
  const obj = await getFromS3(cur.filePath);
  return {
    stream: obj.Body,
    contentType: obj.ContentType || 'application/octet-stream',
    contentLength: obj.ContentLength,
    fileName: `${document.title}.${extFrom(cur.filePath, cur.fileType) || 'docx'}`,
  };
};

/**
 * Handle the Document Server's save callback. `token` is our own JWT from the
 * callback URL; `body` is the OnlyOffice payload. Returns the object OnlyOffice
 * expects ({ error: 0 } on success).
 */
export const handleCallback = async (paramId, token, body) => {
  // Identify who/what this callback is for.
  let claims;
  try {
    claims = jwt.verify(token, config.jwt.secret);
  } catch {
    throw new ApiError(401, 'Invalid callback token.');
  }
  if (claims.purpose !== 'office-callback' || claims.documentId !== paramId) {
    throw new ApiError(400, 'Callback token does not match this document.');
  }

  // When the Document Server signs callbacks, verify the body signature too.
  if (config.onlyoffice.jwtSecret) {
    const bodyToken = body?.token;
    if (!bodyToken) throw new ApiError(401, 'Missing callback signature.');
    try {
      jwt.verify(bodyToken, config.onlyoffice.jwtSecret);
    } catch {
      throw new ApiError(401, 'Invalid callback signature.');
    }
  }

  // status 2 = ready to save, 6 = force-save (both carry the edited file URL).
  // 1 = a user is editing, 4 = closed with no changes → nothing to do.
  const status = body?.status;
  if (status !== 2 && status !== 6) {
    return { error: 0 };
  }

  const fileUrl = body?.url;
  if (!fileUrl) return { error: 0 };

  const document = await prisma.document.findFirst({ where: { id: paramId, orgId: claims.orgId } });
  if (!document) throw new ApiError(404, 'Document not found');

  const cur = await currentFileOf(document);
  const ext = extFrom(cur.filePath, cur.fileType) || 'docx';

  // Download the edited file from the Document Server (Node 18+ global fetch).
  const res = await fetch(fileUrl);
  if (!res.ok) throw new ApiError(502, 'Could not fetch the edited document from the editor.');
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimetype = res.headers.get('content-type') || cur.fileType || 'application/octet-stream';

  await versionService.createVersion({
    orgId: claims.orgId,
    userId: claims.userId,
    documentId: paramId,
    file: {
      buffer,
      originalname: `${document.title}.${ext}`,
      mimetype,
      size: buffer.length,
    },
    changeNotes: 'Edited in Office',
  });

  return { error: 0 };
};

// ─── Policy Documents: "Edit in Office" for upload-based DOCX/XLSX policies ────

const policyGenKey = (orgId, originalName) => {
  const ext = path.extname(originalName || '').toLowerCase() || '.docx';
  return `${orgId}/org-policies/${Date.now()}-${randomBytes(6).toString('hex')}${ext}`;
};

/**
 * Build the OnlyOffice editor config for an UPLOAD-based policy. Admins may edit
 * any; a non-admin author may edit only their OWN, not-yet-published policy
 * (same rule as assertAuthorCanModify). Editor policies (in-app rich text) and
 * PDFs are rejected.
 */
export const buildPolicyEditorConfig = async (policyId, orgId, viewer) => {
  if (!isEnabled()) throw new ApiError(503, 'Office editing is not configured on this server.');

  const policy = await prisma.orgPolicy.findFirst({ where: { id: policyId, orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');
  if (policy.templateSource !== 'upload' || !policy.s3Key) {
    throw new ApiError(400, 'Only uploaded policies can be edited in Office — editor policies use the in-app editor.');
  }
  if (policy.status === 'archived') throw new ApiError(400, 'Archived policies cannot be edited.');

  const isOwner = viewer.userId && policy.uploadedById === viewer.userId;
  const editableStatus = policy.status === 'draft' || policy.status === 'rejected' || policy.status == null;
  const mayEdit = viewer.canManage || (isOwner && editableStatus);
  if (!mayEdit) throw new ApiError(403, 'You do not have permission to edit this policy in Office.');

  const ext = extFrom(policy.s3Key, policy.fileType);
  const meta = ext && EXT_MAP[ext];
  if (!meta || !meta.editable) {
    throw new ApiError(400, 'This policy file cannot be edited in Office (Word/Excel only — not PDF).');
  }

  // Stream through OUR API (see buildEditorConfig for why — presigned S3 URLs
  // break the Doc Server fetch with "Download failed").
  const downloadToken = jwt.sign(
    { policyId, orgId, userId: viewer.userId, purpose: 'policy-office-download' },
    config.jwt.secret,
    { expiresIn: '12h' },
  );
  const fileUrl = `${config.onlyoffice.callbackBaseUrl}/api/org-policies/${policyId}/office-download?token=${downloadToken}`;
  const key = `pol_${policyId}_${Date.parse(policy.updatedAt) || 0}`.slice(0, 128);

  const callbackToken = jwt.sign(
    { policyId, orgId, userId: viewer.userId, purpose: 'policy-office-callback' },
    config.jwt.secret,
    { expiresIn: '12h' },
  );
  const callbackUrl = `${config.onlyoffice.callbackBaseUrl}/api/org-policies/${policyId}/office-callback?token=${callbackToken}`;

  const viewOnly = !!viewer.forceView;
  const cfg = {
    document: {
      fileType: ext,
      key,
      title: policy.fileName || `${policy.name}.${ext}`,
      url: fileUrl,
      permissions: { edit: !viewOnly, download: true, print: true },
    },
    documentType: meta.type,
    editorConfig: {
      mode: viewOnly ? 'view' : 'edit',
      lang: 'en',
      callbackUrl,
      user: { id: viewer.userId || 'anon', name: viewer.name || 'User' },
      customization: { forcesave: true, autosave: true },
    },
  };
  if (config.onlyoffice.jwtSecret) {
    cfg.token = jwt.sign(cfg, config.onlyoffice.jwtSecret);
  }
  return { documentServerUrl: config.onlyoffice.url, config: cfg, editable: true };
};

/**
 * Stream an upload-based policy's file to the Document Server (token-auth,
 * server-to-server). Mirrors streamOfficeDocument.
 */
export const streamOfficePolicy = async (paramId, token) => {
  let claims;
  try {
    claims = jwt.verify(token, config.jwt.secret);
  } catch {
    throw new ApiError(401, 'Invalid or expired download token.');
  }
  if (claims.purpose !== 'policy-office-download' || claims.policyId !== paramId) {
    throw new ApiError(400, 'Download token does not match this policy.');
  }
  const policy = await prisma.orgPolicy.findFirst({ where: { id: paramId, orgId: claims.orgId } });
  if (!policy || !policy.s3Key) throw new ApiError(404, 'Policy not found.');
  const obj = await getFromS3(policy.s3Key);
  return {
    stream: obj.Body,
    contentType: obj.ContentType || 'application/octet-stream',
    contentLength: obj.ContentLength,
    fileName: policy.fileName || `${policy.name}.${extFrom(policy.s3Key, policy.fileType) || 'docx'}`,
  };
};

/**
 * Save callback for a policy edited in Office. Overwrites the policy's file with
 * the edited one. If the policy was PUBLISHED, it re-enters the approval flow
 * (status → pending) so content changes are reviewed again.
 */
export const handlePolicyCallback = async (paramId, token, body) => {
  let claims;
  try {
    claims = jwt.verify(token, config.jwt.secret);
  } catch {
    throw new ApiError(401, 'Invalid callback token.');
  }
  if (claims.purpose !== 'policy-office-callback' || claims.policyId !== paramId) {
    throw new ApiError(400, 'Callback token does not match this policy.');
  }
  if (config.onlyoffice.jwtSecret) {
    const bodyToken = body?.token;
    if (!bodyToken) throw new ApiError(401, 'Missing callback signature.');
    try { jwt.verify(bodyToken, config.onlyoffice.jwtSecret); }
    catch { throw new ApiError(401, 'Invalid callback signature.'); }
  }

  const status = body?.status;
  if (status !== 2 && status !== 6) return { error: 0 };
  const fileUrl = body?.url;
  if (!fileUrl) return { error: 0 };

  const policy = await prisma.orgPolicy.findFirst({ where: { id: paramId, orgId: claims.orgId } });
  if (!policy) throw new ApiError(404, 'Policy not found.');

  const res = await fetch(fileUrl);
  if (!res.ok) throw new ApiError(502, 'Could not fetch the edited policy from the editor.');
  const buffer = Buffer.from(await res.arrayBuffer());
  const mimetype = res.headers.get('content-type') || policy.fileType || 'application/octet-stream';

  const oldKey = policy.s3Key;
  const newKey = policyGenKey(claims.orgId, policy.fileName || `${policy.name}.docx`);
  await uploadToS3(buffer, newKey, mimetype);

  const data = { s3Key: newKey, fileSize: buffer.length, fileType: mimetype };
  // Re-approval: an edit to a PUBLISHED policy goes back to pending review.
  if (policy.status === 'published') {
    data.status = 'pending';
    data.submittedById = claims.userId;
    data.submittedAt = new Date();
    data.reviewedById = null;
    data.reviewedAt = null;
    data.reviewNote = null;
  }
  await prisma.orgPolicy.update({ where: { id: paramId }, data });

  // Best-effort cleanup of the previous S3 object.
  if (oldKey && oldKey !== newKey) deleteFromS3(oldKey).catch(() => {});

  return { error: 0 };
};
