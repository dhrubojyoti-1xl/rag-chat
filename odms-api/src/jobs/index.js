import cron from 'node-cron';
import config from '../config/index.js';
import { runExpiryReminders } from './expiryReminder.job.js';
import { runAutoArchive } from './autoArchive.job.js';
import { runScheduledUsageReports } from './usageReport.job.js';
import { runActivityReminders } from './activityReminder.job.js';
import { runInactivityReminders } from './inactivityReminder.job.js';
import { runVisitorLogCleanup } from './visitorLogCleanup.job.js';
import { runAssistantIndexing } from './assistantIndex.job.js';
import { runSoftwareWatchRollups } from '../softwareWatch/index.js';

export const initCronJobs = () => {
  // Run expiry reminder check every day at 8:00 AM
  cron.schedule('0 8 * * *', async () => {
    console.log('Running expiry reminder job (scheduled 8 AM)...');
    await runExpiryReminders();
  });

  // Run auto-archive every day at midnight
  cron.schedule('0 0 * * *', async () => {
    console.log('Running auto-archive job (scheduled midnight)...');
    await runAutoArchive();
  });

  // Usage report: check every minute. The job itself decides whether the
  // current time matches the configured frequency / send-hour / send-minute /
  // timezone (and dedupes per period), so a minute-level send time is honoured.
  cron.schedule('* * * * *', async () => {
    await runScheduledUsageReports();
  });

  // Activity reminders: per-minute check; the job decides if the configured
  // send time matches, then nudges role-owners about unactioned items.
  cron.schedule('* * * * *', async () => {
    await runActivityReminders();
  });

  // Inactivity reminders: per-minute check; fires once daily at the configured
  // time to nudge dormant users and escalate long-inactive ones to their admin.
  cron.schedule('* * * * *', async () => {
    await runInactivityReminders();
  });

  // Visitor log retention: prune logs/sessions older than the configured
  // retention window once a day at 2:30 AM.
  cron.schedule('30 2 * * *', async () => {
    console.log('Running visitor log cleanup job (scheduled 2:30 AM)...');
    await runVisitorLogCleanup();
  });

  // Company Assistant: incrementally index new/changed documents and newly
  // published policies overnight, so the assistant's knowledge stays current
  // with no manual step. Unchanged sources are skipped by content hash, and the
  // job no-ops entirely when ANTHROPIC_API_KEY is unset.
  cron.schedule(config.assistant.indexJobCron, async () => {
    try {
      await runAssistantIndexing();
    } catch (err) {
      console.error('Company Assistant indexing job failed:', err.message);
    }
  });

  // SoftwareWatch rollups: snapshot per-tenant + platform metrics (active_users,
  // MRR) daily at 3:00 AM so the gateway's watcher-meta/rollups history accrues.
  cron.schedule('0 3 * * *', async () => {
    try {
      const r = await runSoftwareWatchRollups();
      console.log(`SoftwareWatch rollups done for ${r.period}: ${r.tenants} tenants.`);
    } catch (err) {
      console.error('SoftwareWatch rollup job failed:', err.message);
    }
  });

  // Run the expiry job once on server startup so newly-expired documents are
  // surfaced immediately instead of waiting until the next 8 AM tick. This is
  // especially important for testers — they shouldn't have to wait a full day
  // to see notifications. The job is idempotent (uses RenewalReminder records
  // to prevent duplicate alerts for the same document on the same day).
  setTimeout(() => {
    runExpiryReminders().catch((err) =>
      console.error('Startup expiry reminder run failed:', err),
    );
  }, 5000); // small delay so the server is fully up before hitting the DB

  console.log('Cron jobs initialized (with startup expiry check)');
};
