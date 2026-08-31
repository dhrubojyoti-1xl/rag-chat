import { Router } from 'express';
import {
  createWorkflow,
  getWorkflows,
  getWorkflowById,
  approveStep,
  rejectStep,
  cancelWorkflow,
  getMyPendingApprovals,
} from '../controllers/workflow.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { hasPermission } from '../middleware/rbac.middleware.js';
import validate from '../middleware/validate.middleware.js';
import { createWorkflowSchema, approveRejectSchema } from '../validations/workflow.validation.js';

const router = Router();
router.use(authenticate);

// Get my pending approvals (any authenticated user)
router.get('/my-approvals', getMyPendingApprovals);

// CRUD workflows
router.post('/', hasPermission('documents:update'), validate(createWorkflowSchema), createWorkflow);
router.get('/', hasPermission('documents:read'), getWorkflows);
router.get('/:id', hasPermission('documents:read'), getWorkflowById);

// Approval actions (any authenticated user who is an approver)
router.put('/:id/approve', validate(approveRejectSchema), approveStep);
router.put('/:id/reject', validate(approveRejectSchema), rejectStep);
router.put('/:id/cancel', cancelWorkflow);

export default router;
