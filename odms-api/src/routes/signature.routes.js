import { Router } from 'express';
import {
  uploadSignature as uploadSignatureHandler,
  getUserSignatures, setDefaultSignature, renameSignature, deleteSignature,
  getEligibleSigners, createSignatureRequest, getSignatureRequests,
  signDocument, declineSignature, forwardSignatureRequest,
  downloadSignedDocument, getDocumentPreview,
} from '../controllers/signature.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import { uploadSignature } from '../middleware/upload.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createSignatureRequestSchema, signDocumentSchema, declineSignatureSchema, forwardSignatureSchema } from '../validations/signature.validation.js';

const router = Router();
router.use(authenticate);

// Signature management
router.post('/upload', uploadSignature, uploadSignatureHandler);
router.get('/my-signatures', getUserSignatures);
router.put('/:id/default', setDefaultSignature);
router.put('/:id/rename', renameSignature);
router.delete('/:id', deleteSignature);

// Eligible signers (role-hierarchy filtered)
router.get('/eligible-signers', hasPermission('documents:sign'), getEligibleSigners);

// Signature requests
router.post('/request', hasPermission('documents:sign'), validate(createSignatureRequestSchema), createSignatureRequest);
router.get('/requests', getSignatureRequests);
router.put('/requests/:requestId/sign', validate(signDocumentSchema), signDocument);
router.put('/requests/:requestId/decline', validate(declineSignatureSchema), declineSignature);
router.put('/requests/:requestId/forward', validate(forwardSignatureSchema), forwardSignatureRequest);
router.get('/requests/:requestId/document-preview', getDocumentPreview);
router.get('/requests/:requestId/download', downloadSignedDocument);

export default router;
