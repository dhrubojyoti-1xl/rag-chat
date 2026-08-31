import reportService from '../services/report.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const getDocumentUsageReport = catchAsync(async (req, res) => {
  // Upload-trend window: how many trailing months to include. Restricted to a
  // small set of sensible options so the loop can never be abused with a huge
  // number. Defaults to 6.
  const allowed = [6, 12, 24];
  const requested = parseInt(req.query.months, 10);
  const trendMonths = allowed.includes(requested) ? requested : 6;

  // Optional year/month filter for the trend section. When `year` is provided,
  // the trend shows that calendar year's 12 months (or a single month if
  // `month` is also provided). Bounded so a bad value can't drive a huge loop.
  const yearNum = parseInt(req.query.year, 10);
  const monthNum = parseInt(req.query.month, 10);
  const currentYear = new Date().getFullYear();
  const year =
    Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= currentYear + 50
      ? yearNum
      : null;
  const month =
    year && Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12
      ? monthNum
      : null;

  const report = await reportService.getDocumentUsageReport(req.user.orgId, {
    trendMonths,
    year,
    month,
  });
  res.json(new ApiResponse(200, { report }, 'Document usage report generated'));
});

export const getExpiryReport = catchAsync(async (req, res) => {
  const report = await reportService.getExpiryReport(req.user.orgId);
  res.json(new ApiResponse(200, { report }, 'Expiry report generated'));
});

export const getStorageUsageReport = catchAsync(async (req, res) => {
  const report = await reportService.getStorageUsageReport(req.user.orgId);
  res.json(new ApiResponse(200, { report }, 'Storage usage report generated'));
});
