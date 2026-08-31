import signatureService from '../services/signature.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';

export const uploadSignature = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Signature image is required');
  const signature = await signatureService.uploadSignature({
    userId: req.user.id,
    file: req.file,
    name: req.body?.name,
  });
  res.status(201).json(new ApiResponse(201, { signature }, 'Signature uploaded'));
});

export const getUserSignatures = catchAsync(async (req, res) => {
  const signatures = await signatureService.getUserSignatures(req.user.id);
  res.json(new ApiResponse(200, { signatures }, 'Signatures retrieved'));
});

export const setDefaultSignature = catchAsync(async (req, res) => {
  const signature = await signatureService.setDefaultSignature(req.params.id, req.user.id);
  res.json(new ApiResponse(200, { signature }, 'Default signature updated'));
});

export const renameSignature = catchAsync(async (req, res) => {
  const signature = await signatureService.renameSignature(req.params.id, req.user.id, req.body.name);
  res.json(new ApiResponse(200, { signature }, 'Signature renamed'));
});

export const deleteSignature = catchAsync(async (req, res) => {
  await signatureService.deleteSignature(req.params.id, req.user.id);
  res.json(new ApiResponse(200, null, 'Signature deleted'));
});

export const getEligibleSigners = catchAsync(async (req, res) => {
  const users = await signatureService.getEligibleSigners({
    orgId: req.user.orgId,
    userId: req.user.id,
    userRoleName: req.user.role?.name,
  });
  res.json(new ApiResponse(200, { users }, 'Eligible signers retrieved'));
});

export const createSignatureRequest = catchAsync(async (req, res) => {
  const { documentId, signerUserId, signaturePosition, reason } = req.body;
  const signatureRequest = await signatureService.createSignatureRequest({
    orgId: req.user.orgId, requestedBy: req.user.id, documentId, signerUserId, signaturePosition, reason,
  });
  res.status(201).json(new ApiResponse(201, { signatureRequest }, 'Signature request created'));
});

export const forwardSignatureRequest = catchAsync(async (req, res) => {
  const { signerUserId, note } = req.body;
  const result = await signatureService.forwardSignatureRequest({
    orgId: req.user.orgId,
    userId: req.user.id,
    requestId: req.params.requestId,
    newSignerUserId: signerUserId,
    note,
  });
  res.json(new ApiResponse(200, { signatureRequest: result }, 'Signature request forwarded'));
});

export const getSignatureRequests = catchAsync(async (req, res) => {
  const { status, type } = req.query;
  const signatureRequests = await signatureService.getSignatureRequests({
    orgId: req.user.orgId, userId: req.user.id, status, type,
  });
  res.json(new ApiResponse(200, { signatureRequests }, 'Signature requests retrieved'));
});

export const signDocument = catchAsync(async (req, res) => {
  const result = await signatureService.signDocument({
    orgId: req.user.orgId, userId: req.user.id,
    requestId: req.params.requestId, signatureId: req.body.signatureId,
    signaturePosition: req.body.signaturePosition || null,
    signaturePositions: req.body.signaturePositions || null,
  });
  res.json(new ApiResponse(200, { signatureRequest: result }, 'Document signed'));
});

export const declineSignature = catchAsync(async (req, res) => {
  const result = await signatureService.declineSignature({
    orgId: req.user.orgId, userId: req.user.id,
    requestId: req.params.requestId, reason: req.body.reason || null,
  });
  res.json(new ApiResponse(200, { signatureRequest: result }, 'Signature request declined'));
});

/**
 * Send the original document as a buffer for signature preview.
 * Uses buffer instead of stream piping for reliable delivery.
 * GET /api/v1/signatures/requests/:requestId/document-preview
 */
export const getDocumentPreview = catchAsync(async (req, res) => {
  const { buffer, mimeType, fileName } = await signatureService.getDocumentPreview({
    requestId: req.params.requestId,
    userId: req.user.id,
  });

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(fileName)}"`);
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
});

export const downloadSignedDocument = catchAsync(async (req, res) => {
  const { stream, fileName, mimeType } = await signatureService.downloadSignedDocument({
    orgId: req.user.orgId, userId: req.user.id,
    requestId: req.params.requestId,
  });

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
  stream.pipe(res);
});
