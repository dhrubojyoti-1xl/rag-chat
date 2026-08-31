import shareService from '../services/share.service.js';
import orgSettingsService from '../services/orgSettings.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import { applyWatermark, buildWatermarkText, streamToBuffer } from '../utils/watermark.js';
import { getClientIp } from '../middleware/audit.middleware.js';

export const createShareLink = catchAsync(async (req, res) => {
  const { documentId, expiresAt, permissions, password } = req.body;
  const shareLink = await shareService.createShareLink({
    orgId: req.user.orgId, userId: req.user.id, documentId,
    expiresAt: expiresAt || null, permissions: permissions || 'view', password: password || null,
  });
  res.status(201).json(new ApiResponse(201, { shareLink }, 'Share link created'));
});

export const getShareLinks = catchAsync(async (req, res) => {
  const shareLinks = await shareService.getShareLinks(req.query.documentId, req.user.orgId);
  res.json(new ApiResponse(200, { shareLinks }, 'Share links retrieved'));
});

export const deactivateShareLink = catchAsync(async (req, res) => {
  const shareLink = await shareService.deactivateShareLink(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, { shareLink }, 'Share link deactivated'));
});

export const accessSharedDocument = catchAsync(async (req, res) => {
  // Identify the viewer so repeat/refresh views by the same person don't
  // inflate the link's view count (unique-view semantics). `optionalAuth` may
  // have set req.user (a logged-in viewer); otherwise fall back to IP + agent.
  const viewer = {
    userId: req.user?.id || null,
    ip: getClientIp(req),
    userAgent: req.headers['user-agent'] || null,
  };
  const result = await shareService.accessSharedDocument(req.params.token, req.body?.password || null, viewer);
  res.json(new ApiResponse(200, result, 'Shared document accessed'));
});

/**
 * Stream the shared document file through the server.
 * This avoids S3 CORS issues by proxying the file download through the backend.
 * GET /api/share/download/:token
 */
export const downloadSharedFile = catchAsync(async (req, res) => {
  // `?download=1` means the viewer pressed Download; otherwise it's an inline
  // preview fetch. View-only links reject the download intent in the service.
  const asDownload = req.query.download === '1' || req.query.download === 'true';
  const { stream, fileName, mimeType, orgId } = await shareService.downloadSharedFile(
    req.params.token,
    { asDownload }
  );

  res.setHeader('Content-Type', mimeType);
  res.setHeader(
    'Content-Disposition',
    `${asDownload ? 'attachment' : 'inline'}; filename="${encodeURIComponent(fileName)}"`
  );

  // Apply the org watermark to shared files too, when enabled.
  const security = await orgSettingsService.getSetting(orgId, 'documentSecurity');
  if (security?.fileWatermark) {
    const buffer = await streamToBuffer(stream);
    const text = buildWatermarkText({ orgName: undefined, userEmail: 'Shared link' });
    const { buffer: out } = await applyWatermark(buffer, mimeType, text);
    res.setHeader('Content-Length', out.length);
    res.end(out);
    return;
  }

  stream.pipe(res);
});
