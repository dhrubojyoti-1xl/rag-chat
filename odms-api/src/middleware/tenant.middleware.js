import ApiError from '../utils/ApiError.js';

// Ensures all queries are scoped to the user's organization
export const tenantMiddleware = (req, res, next) => {
  if (!req.user || !req.orgId) {
    return next(new ApiError(401, 'Authentication required for tenant context'));
  }

  // Attach org filter helper that services can use
  req.tenantFilter = { orgId: req.orgId };

  next();
};

// For super admin routes that need to access any org
export const superAdminBypass = (req, res, next) => {
  if (req.user?.role?.name === 'super_admin') {
    // Super admin can optionally target a specific org via query param
    if (req.query.orgId) {
      req.orgId = req.query.orgId;
      req.tenantFilter = { orgId: req.query.orgId };
    }
  }
  next();
};
