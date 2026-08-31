/**
 * System Settings Utility
 * Reads platform settings saved by Super Admin from DB.
 * Falls back to defaults if not set.
 */
import prisma from '../config/database.js';
import { getIO } from '../config/socket.js';

const DEFAULTS = {
  trialDays: 14,
  maxFileSizeMb: 50,
  maintenanceMode: false,
  ipBlockerEnabled: false, // geographic access restriction (IP Blocker)
  // Optional schedule window. When both are null, maintenance applies
  // immediately and indefinitely (legacy behaviour). When set, the middleware
  // only enforces maintenance between maintenanceStartAt and maintenanceEndAt.
  maintenanceStartAt: null,
  maintenanceEndAt: null,
  platformName: 'Dizola',
  supportEmail: 'support@odms.io',
  // Days to retain Visitor Logs before the daily cleanup job deletes them.
  visitorLogRetentionDays: 90,
};

let _cachedSettings = null;
let _cacheExpiry = 0;
const CACHE_TTL_MS = 60 * 1000; // cache for 60 seconds

/**
 * Auto-expire a finished maintenance window.
 *
 * "Scheduled maintenance" should be set-and-forget: once the scheduled end
 * time passes, the platform must genuinely return to normal — not just stop
 * enforcing the block, but actually flip the toggle OFF and clear the window
 * so every surface (middleware, public status, the admin System Settings
 * page) reflects the truth. Without this, the toggle stays ON forever and the
 * admin page is stuck showing a stale "Maintenance ON" banner.
 *
 * This runs lazily on read. It only fires when maintenance is ON *and* an end
 * time exists *and* that end time is in the past. The DB writes are
 * idempotent (deleteMany / upsert false), so concurrent reads triggering it
 * at once is harmless. Returns the corrected settings object.
 */
export async function autoExpireIfWindowEnded(orgId, settings) {
  const endAt = settings.maintenanceEndAt
    ? new Date(settings.maintenanceEndAt).getTime()
    : null;

  const windowEnded =
    settings.maintenanceMode && endAt !== null && Date.now() > endAt;

  if (!windowEnded) return settings;

  const endedAtIso = new Date().toISOString();

  try {
    await prisma.$transaction([
      prisma.orgSetting.upsert({
        where: { orgId_key: { orgId, key: 'platform_maintenanceMode' } },
        create: { orgId, key: 'platform_maintenanceMode', value: false },
        update: { value: false },
      }),
      prisma.orgSetting.deleteMany({
        where: {
          orgId,
          key: { in: ['platform_maintenanceStartAt', 'platform_maintenanceEndAt'] },
        },
      }),
      // Record WHEN the window auto-expired. The admin page reads this as a
      // server fact to show the green "maintenance has ended" notice — so it
      // appears reliably on the very next data load (poll, socket, manual
      // refresh, or even a fresh page open), with zero dependency on the page
      // being open at the exact transition moment.
      prisma.orgSetting.upsert({
        where: { orgId_key: { orgId, key: 'platform_maintenanceEndedAt' } },
        create: { orgId, key: 'platform_maintenanceEndedAt', value: endedAtIso },
        update: { value: endedAtIso },
      }),
    ]);
  } catch {
    // Even if the write fails, return the effective (off) state so we never
    // keep blocking traffic after the scheduled window has ended.
  }

  // Tell every open client the window just ended so they drop the maintenance
  // page immediately instead of waiting for their next poll. Best-effort.
  try {
    getIO().emit('maintenance:changed');
  } catch {
    // Socket not initialised — polling/precise timers will catch up.
  }

  return {
    ...settings,
    maintenanceMode: false,
    maintenanceStartAt: null,
    maintenanceEndAt: null,
    maintenanceEndedAt: endedAtIso,
  };
}

/**
 * Get platform system settings (cached for 60s to avoid hitting DB on every request)
 */
export async function getSystemSettings() {
  const now = Date.now();
  if (_cachedSettings && now < _cacheExpiry) {
    return _cachedSettings;
  }

  try {
    // Find the platform-admin org to read settings from
    const platformOrg = await prisma.organization.findFirst({
      where: { slug: 'platform-admin' },
      select: { id: true },
    });

    if (!platformOrg) {
      return { ..._cachedSettings || DEFAULTS };
    }

    const settings = await prisma.orgSetting.findMany({
      where: { orgId: platformOrg.id, key: { startsWith: 'platform_' } },
    });

    const parsed = { ...DEFAULTS };
    settings.forEach((s) => {
      const key = s.key.replace('platform_', '');
      let value = s.value;
      // Type coercion
      if (key === 'trialDays' || key === 'maxFileSizeMb' || key === 'visitorLogRetentionDays') value = Number(value);
      if (key === 'maintenanceMode') value = value === true || value === 'true';
      if (key === 'ipBlockerEnabled') value = value === true || value === 'true';
      // Schedule timestamps are stored as ISO strings in OrgSetting.value (Json).
      // Normalise empty strings back to null so consumers can rely on a strict
      // null/ISO-string contract.
      if (key === 'maintenanceStartAt' || key === 'maintenanceEndAt') {
        value = value && typeof value === 'string' ? value : null;
      }
      parsed[key] = value;
    });

    // If the scheduled window has already ended, flip maintenance off (and
    // clear the schedule) so the platform is genuinely back to normal.
    const result = await autoExpireIfWindowEnded(platformOrg.id, parsed);

    _cachedSettings = result;
    _cacheExpiry = now + CACHE_TTL_MS;
    return result;
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * Invalidate cache (call this after settings are updated)
 */
export function invalidateSettingsCache() {
  _cachedSettings = null;
  _cacheExpiry = 0;
}
