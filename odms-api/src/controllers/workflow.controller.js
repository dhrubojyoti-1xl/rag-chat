import workflowService from '../services/workflow.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const createWorkflow = catchAsync(async (req, res) => {
  const workflow = await workflowService.createWorkflow(req.user.orgId, req.user.id, req.body);
  res.status(201).json(new ApiResponse(201, { workflow }, 'Approval workflow created'));
});

export const getWorkflows = catchAsync(async (req, res) => {
  const result = await workflowService.getWorkflows(req.user.orgId, req.query);
  res.json(new ApiResponse(200, { workflows: result.data, pagination: result.pagination }, 'Workflows retrieved'));
});

export const getWorkflowById = catchAsync(async (req, res) => {
  const workflow = await workflowService.getWorkflowById(req.user.orgId, req.params.id);
  res.json(new ApiResponse(200, { workflow }, 'Workflow retrieved'));
});

export const approveStep = catchAsync(async (req, res) => {
  const workflow = await workflowService.approveStep(req.user.orgId, req.user.id, req.params.id, req.body);
  res.json(new ApiResponse(200, { workflow }, 'Step approved'));
});

export const rejectStep = catchAsync(async (req, res) => {
  const workflow = await workflowService.rejectStep(req.user.orgId, req.user.id, req.params.id, req.body);
  res.json(new ApiResponse(200, { workflow }, 'Step rejected'));
});

export const cancelWorkflow = catchAsync(async (req, res) => {
  const workflow = await workflowService.cancelWorkflow(req.user.orgId, req.user.id, req.params.id);
  res.json(new ApiResponse(200, { workflow }, 'Workflow cancelled'));
});

export const getMyPendingApprovals = catchAsync(async (req, res) => {
  const result = await workflowService.getMyPendingApprovals(req.user.orgId, req.user.id, req.query);
  res.json(new ApiResponse(200, { approvals: result.data, pagination: result.pagination }, 'Pending approvals retrieved'));
});
