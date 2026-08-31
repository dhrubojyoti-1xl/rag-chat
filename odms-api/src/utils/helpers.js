import crypto from 'crypto';

export const generateSlug = (name) => {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
};

export const generateToken = (length = 32) => {
  return crypto.randomBytes(length).toString('hex');
};

export const generateFileHash = (buffer) => {
  return crypto.createHash('sha256').update(buffer).digest('hex');
};

export const generatePassword = (length = 12) => {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const numbers = '0123456789';
  const symbols = '!@#$%&*';
  const allChars = uppercase + lowercase + numbers + symbols;

  // Ensure at least one of each type
  let password = '';
  password += uppercase[Math.floor(Math.random() * uppercase.length)];
  password += lowercase[Math.floor(Math.random() * lowercase.length)];
  password += numbers[Math.floor(Math.random() * numbers.length)];
  password += symbols[Math.floor(Math.random() * symbols.length)];

  // Fill the rest with random characters
  for (let i = password.length; i < length; i++) {
    password += allChars[Math.floor(Math.random() * allChars.length)];
  }

  // Shuffle the password so the pattern isn't predictable
  return password
    .split('')
    .sort(() => Math.random() - 0.5)
    .join('');
};

export const paginate = (page = 1, limit = 20) => {
  const skip = (page - 1) * limit;
  return { skip, take: limit };
};

export const formatPaginationResponse = (data, total, page, limit) => {
  return {
    data,
    pagination: {
      total,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Format a timestamp for exports (CSV/Excel/PDF) to match the on-screen panels
// in the viewer's timezone, instead of a raw UTC ISO string like
// "2026-07-10T10:21:28.350Z". `tz` is the client's IANA timezone (e.g.
// "Asia/Kolkata"); it falls back to UTC, and to the ISO string if the timezone is
// invalid. Options:
//   • { seconds: true } — include seconds (high-frequency logs, e.g. visitor events)
//   • { hour12: true }  — 12-hour clock with AM/PM ("Jul 09, 2026 03:43 PM"), matching
//                         the app's formatDateTime; default is 24-hour ("... 15:43").
export const formatExportDate = (date, tz, { seconds = false, hour12 = false } = {}) => {
  if (!date) return '';
  try {
    const opts = {
      timeZone: tz || 'UTC',
      month: 'short', day: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12,
    };
    if (seconds) opts.second = '2-digit';
    const parts = new Intl.DateTimeFormat('en-US', opts).formatToParts(new Date(date));
    const g = (t) => parts.find((p) => p.type === t)?.value || '';
    const time = seconds
      ? `${g('hour')}:${g('minute')}:${g('second')}`
      : `${g('hour')}:${g('minute')}`;
    // With hour12, Intl emits a dayPeriod part ("AM"/"PM") — append it so the
    // output matches the on-screen 12-hour panels.
    const period = hour12 && g('dayPeriod') ? ` ${g('dayPeriod')}` : '';
    return `${g('month')} ${g('day')}, ${g('year')} ${time}${period}`;
  } catch {
    return new Date(date).toISOString();
  }
};
