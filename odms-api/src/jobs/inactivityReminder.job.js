import inactivityReminderService from '../services/inactivityReminder.service.js';

// Runs hourly. The service decides whether the configured daily send-hour /
// timezone matches (and it hasn't already run today), then nudges dormant users
// and escalates long-inactive ones to their org admin.
export const runInactivityReminders = async () => {
  try {
    const due = await inactivityReminderService.shouldRunNow();
    if (!due) return;
    console.log('Inactivity reminders: window matched — sending...');
    const result = await inactivityReminderService.run();
    console.log('Inactivity reminders sent:', JSON.stringify(result));
  } catch (err) {
    console.error('Inactivity reminder job failed:', err.message);
  }
};
