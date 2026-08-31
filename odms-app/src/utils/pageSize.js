// Persisted table page-size helpers.
//
// Table page size lives in local component state that resets to its default on
// every remount, so navigating away and back (or refreshing) loses the user's
// choice. These helpers persist the chosen size per-table in localStorage and
// restore it on mount, keyed by a stable table id (e.g. 'users', 'roles').

const KEY_PREFIX = 'tablePageSize:';
const DEFAULT_PAGE_SIZE = 20;
const ALLOWED = [10, 20, 50, 100];

/**
 * Read the persisted page size for a table, falling back to `fallback`.
 * Guards against tampered/invalid values so the table never gets a bad size.
 */
export const getStoredPageSize = (key, fallback = DEFAULT_PAGE_SIZE) => {
  try {
    const raw = parseInt(localStorage.getItem(KEY_PREFIX + key), 10);
    return ALLOWED.includes(raw) ? raw : fallback;
  } catch {
    return fallback;
  }
};

/** Persist the chosen page size for a table. Silently ignores storage errors. */
export const storePageSize = (key, size) => {
  try {
    if (ALLOWED.includes(size)) localStorage.setItem(KEY_PREFIX + key, String(size));
  } catch {
    /* storage unavailable (private mode / quota) — non-fatal */
  }
};
