import usageReportConfigService from '../services/usageReportConfig.service.js';

// Runs hourly. The service decides whether this tick matches the configured
// frequency + send hour + timezone (and hasn't already sent for this period),
// then builds and dispatches the per-company and consolidated reports.
export const runScheduledUsageReports = async () => {
  try {
    const due = await usageReportConfigService.shouldRunNow();
    if (!due) return;
    console.log('Usage report: scheduled window matched — sending...');
    const result = await usageReportConfigService.run();
    console.log('Usage report sent:', JSON.stringify(result));
  } catch (err) {
    console.error('Usage report job failed:', err.message);
  }
};
