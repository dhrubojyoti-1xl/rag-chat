import activityReminderService from '../services/activityReminder.service.js';

// Runs hourly. The service decides whether this tick matches the configured
// frequency + send hour + timezone (and hasn't already run this period), then
// nudges role-owners about their unactioned activities.
export const runActivityReminders = async () => {
  try {
    const due = await activityReminderService.shouldRunNow();
    if (!due) return;
    console.log('Activity reminders: window matched — sending...');
    const result = await activityReminderService.run();
    console.log('Activity reminders sent:', JSON.stringify(result));
  } catch (err) {
    console.error('Activity reminder job failed:', err.message);
  }
};
