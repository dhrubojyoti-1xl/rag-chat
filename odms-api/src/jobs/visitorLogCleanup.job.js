import prisma from '../config/database.js';
import { getSystemSettings } from '../utils/systemSettings.js';

/**
 * Delete Visitor Logs (and ended/idle sessions) older than the configured
 * retention window. Retention days come from the platform setting
 * `visitorLogRetentionDays` (default 90). A value of 0 or less disables
 * automatic cleanup (keep forever).
 */
export const runVisitorLogCleanup = async () => {
  try {
    const settings = await getSystemSettings();
    const days = Number(settings.visitorLogRetentionDays);
    if (!Number.isFinite(days) || days <= 0) {
      return; // retention disabled — keep everything
    }

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [logs, sessions] = await Promise.all([
      prisma.visitorLog.deleteMany({ where: { createdAt: { lt: cutoff } } }),
      // Only drop sessions whose last activity is past the cutoff (don't remove
      // sessions that are still recent even if some of their logs aged out).
      prisma.visitorSession.deleteMany({ where: { lastActivityAt: { lt: cutoff } } }),
    ]);

    console.log(
      `Visitor log cleanup: removed ${logs.count} logs and ${sessions.count} sessions older than ${days} days.`,
    );
  } catch (err) {
    console.error('Visitor log cleanup failed:', err);
  }
};
