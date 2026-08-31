import auditService from '../services/audit.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const getAuditLogs = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, search, action, entityType, startDate, endDate, userId, sortBy, sortOrder } = req.query;
  const result = await auditService.getAuditLogs({
    orgId: req.user.orgId,
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    search, action, entityType, startDate, endDate, userId, sortBy, sortOrder,
  });
  res.json(new ApiResponse(200, result, 'Audit logs retrieved'));
});
