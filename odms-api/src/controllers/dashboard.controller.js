import dashboardService from '../services/dashboard.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const getOrgDashboard = catchAsync(async (req, res) => {
  const orgId = req.orgId;
  const activityDays = parseInt(req.query.activityDays) || 7;
  const result = await dashboardService.getOrgDashboard(orgId, {
    userId: req.user.id,
    userDepartmentId: req.user.departmentId,
    roleName: req.user.role?.name,
    activityDays: Math.min(activityDays, 30),
  });
  res.json(new ApiResponse(200, result, 'Organisation dashboard retrieved'));
});

export const getPlatformDashboard = catchAsync(async (req, res) => {
  const result = await dashboardService.getPlatformDashboard();
  res.json(new ApiResponse(200, result, 'Platform dashboard retrieved'));
});
