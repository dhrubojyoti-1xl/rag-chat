import versionService from '../services/version.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';

export const createVersion = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'File is required');
  // reminderDaysBefore is optional and sent as a string from FormData;
  // parse to int, drop non-positive / NaN values so a bad payload can't
  // silently blank the parent document's reminder setting.
  let reminderDaysBefore = null;
  if (req.body.reminderDaysBefore != null && req.body.reminderDaysBefore !== '') {
    const n = parseInt(req.body.reminderDaysBefore, 10);
    if (Number.isFinite(n) && n > 0) reminderDaysBefore = n;
  }
  const version = await versionService.createVersion({
    orgId: req.user.orgId, userId: req.user.id,
    documentId: req.params.documentId,
    file: req.file, changeNotes: req.body.changeNotes || null,
    expiryDate: req.body.expiryDate || null,
    renewalDate: req.body.renewalDate || null,
    reminderDaysBefore,
  });
  res.status(201).json(new ApiResponse(201, { version }, 'Version created'));
});

export const getVersions = catchAsync(async (req, res) => {
  const versions = await versionService.getVersions(req.params.documentId, req.user.orgId);
  res.json(new ApiResponse(200, { versions }, 'Versions retrieved'));
});

export const downloadVersion = catchAsync(async (req, res) => {
  const result = await versionService.downloadVersion(req.params.versionId, req.user.orgId);
  res.setHeader('Content-Type', result.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(result.fileName)}"`);
  if (result.fileSize) res.setHeader('Content-Length', result.fileSize);
  result.stream.on('error', (err) => {
    console.error('Stream error during version download:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Failed to stream file.' });
    } else {
      res.end();
    }
  });
  result.stream.pipe(res);
});

export const getVersionUrl = catchAsync(async (req, res) => {
  const result = await versionService.getVersionUrl(req.params.versionId, req.user.orgId);
  res.json(new ApiResponse(200, result, 'Version URL generated'));
});

export const deleteVersion = catchAsync(async (req, res) => {
  await versionService.deleteVersion(req.params.versionId, req.user.orgId, req.user.id, req.user.role?.name);
  res.json(new ApiResponse(200, null, 'Version deleted'));
});
