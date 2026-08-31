import handbookService from '../services/handbook.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

const isManager = (req) =>
  req.user.role?.name === 'org_admin' || req.user.role?.name === 'super_admin';

// Employee-facing: the handbook visible to the current user, with their ack state.
export const getHandbook = catchAsync(async (req, res) => {
  const data = await handbookService.getHandbook(req.user.orgId, {
    userId: req.user.id,
    departmentId: req.user.departmentId,
    canManage: isManager(req),
  });
  res.json(new ApiResponse(200, data, 'Employee handbook'));
});

// Employee acknowledges one handbook item.
export const acknowledge = catchAsync(async (req, res) => {
  const data = await handbookService.acknowledge(req.user.orgId, req.user.id, req.params.policyId);
  res.json(new ApiResponse(200, data, 'Acknowledgement recorded.'));
});

// HR/admin: add/remove a policy in the handbook (section + order). Blank section
// removes it.
export const setPlacement = catchAsync(async (req, res) => {
  const policy = await handbookService.setPlacement(req.user.orgId, req.params.policyId, {
    section: req.body?.section,
    order: req.body?.order,
  });
  res.json(new ApiResponse(200, policy, 'Handbook updated.'));
});

// HR/admin: read-acknowledgement compliance report.
export const getReport = catchAsync(async (req, res) => {
  const data = await handbookService.getComplianceReport(req.user.orgId);
  res.json(new ApiResponse(200, data, 'Handbook compliance report'));
});
