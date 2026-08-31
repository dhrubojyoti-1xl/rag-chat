import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// Appearance control (header). Two independent axes:
//
//   mode       — light | dark. Switches AntD's theme ALGORITHM, which is what
//                actually repaints every component.
//   colorTheme — the accent/brand colour the dashboard is built around. Feeds
//                AntD's `colorPrimary` token; AntD derives hovers, active
//                states, focus rings, selected rows and the sidebar's selected
//                menu item from it, so one value repaints the whole accent.
//
// Both are persisted to localStorage so the choice survives a reload (per
// browser). Mirrors the shape of fontSizeStore.js deliberately — same pattern,
// same lifecycle, so the header controls stay easy to reason about together.

export const THEME_MODES = {
  light: { label: 'Light' },
  dark: { label: 'Dark' },
};

// Accent presets. `swatch` is what the picker renders; `colorPrimary` is the
// token AntD consumes. Kept to a tight set of six — enough to feel like a
// choice, few enough to stay a single row of swatches at every font size.
//
// Each colour is picked to hold up on BOTH algorithms: nothing so pale it
// washes out on dark, nothing so deep it disappears on light.
export const COLOR_THEMES = {
  blue: { label: 'Default Blue', colorPrimary: '#1890ff' },
  indigo: { label: 'Indigo', colorPrimary: '#6366f1' },
  violet: { label: 'Violet', colorPrimary: '#722ed1' },
  teal: { label: 'Teal', colorPrimary: '#13c2c2' },
  green: { label: 'Green', colorPrimary: '#52c41a' },
  amber: { label: 'Amber', colorPrimary: '#fa8c16' },
};

export const DEFAULT_THEME_MODE = 'light';
export const DEFAULT_COLOR_THEME = 'blue';

// Mirror onto the document root. `data-theme` drives the CSS overrides in
// index.css for the handful of surfaces AntD doesn't own (body, scrollbars).
// `color-scheme` tells the browser to render its OWN widgets (native
// scrollbars, form controls, the canvas behind the page) in the matching mode
// — without it, native scrollbars stay light-on-dark and look broken.
export const applyThemeMode = (mode) => {
  const resolved = THEME_MODES[mode] ? mode : DEFAULT_THEME_MODE;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;
  }
  return resolved;
};

// Expose the accent as a CSS variable too, so plain CSS (index.css utility
// classes, anything not rendered by AntD) can follow the chosen theme instead
// of hardcoding #1890ff.
export const applyColorTheme = (key) => {
  const resolved = COLOR_THEMES[key] ? key : DEFAULT_COLOR_THEME;
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-color-theme', resolved);
    document.documentElement.style.setProperty(
      '--app-color-primary',
      COLOR_THEMES[resolved].colorPrimary,
    );
  }
  return resolved;
};

export const useThemeStore = create(
  persist(
    (set, get) => ({
      mode: DEFAULT_THEME_MODE,
      colorTheme: DEFAULT_COLOR_THEME,

      setMode: (mode) => {
        if (!THEME_MODES[mode]) return;
        applyThemeMode(mode);
        set({ mode });
      },

      // Single-click flip, used by the header icon's own click target. Reads
      // through `get()` rather than closing over state so it can't act on a
      // stale value when two clicks land in the same tick.
      toggleMode: () => {
        const next = get().mode === 'dark' ? 'light' : 'dark';
        applyThemeMode(next);
        set({ mode: next });
      },

      setColorTheme: (key) => {
        if (!COLOR_THEMES[key]) return;
        applyColorTheme(key);
        set({ colorTheme: key });
      },
    }),
    {
      name: 'odms-theme',
      onRehydrateStorage: () => (state) => {
        // Re-apply the saved values as soon as the store hydrates on page load.
        // The inline script in index.html already did this before first paint;
        // this keeps the DOM correct if hydration resolves to something else
        // (e.g. a value written by another tab since the script ran).
        applyThemeMode(state?.mode || DEFAULT_THEME_MODE);
        applyColorTheme(state?.colorTheme || DEFAULT_COLOR_THEME);
      },
    },
  ),
);
