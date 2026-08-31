import { ConfigProvider, theme as antdTheme } from 'antd';
import { useFontSizeStore, FONT_SIZES } from '../../store/fontSizeStore.js';
import {
  useThemeStore,
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
} from '../../store/themeStore.js';

// Wraps AntD's ConfigProvider and feeds it the live appearance tokens from the
// two preference stores:
//
//   fontSize   → the `fontSize` token. AntD v5 derives component text/sizing
//                from it, so changing it here is what scales the whole UI.
//   mode       → the theme ALGORITHM (default vs dark). This is what repaints
//                every component for dark mode; nothing else needs to branch.
//   colorTheme → the `colorPrimary` token. AntD derives hovers, active states,
//                focus rings, selected rows and the sidebar's selected menu
//                item from it, so one value repaints the whole accent.
//
// Any `theme.token` passed in by the caller still wins for keys it sets, EXCEPT
// the three above which are owned by the stores — a caller-supplied
// colorPrimary would silently defeat the colour picker, so the store's value is
// applied last on purpose.
const ThemedConfigProvider = ({ children, theme, ...rest }) => {
  const fontSize = useFontSizeStore((s) => s.fontSize);
  const base = FONT_SIZES[fontSize]?.base ?? 14;

  const mode = useThemeStore((s) => s.mode);
  const colorTheme = useThemeStore((s) => s.colorTheme);
  const colorPrimary =
    COLOR_THEMES[colorTheme]?.colorPrimary ??
    COLOR_THEMES[DEFAULT_COLOR_THEME].colorPrimary;

  return (
    <ConfigProvider
      {...rest}
      theme={{
        ...theme,
        // CSS-variable mode. Without it AntD bakes each token set into hashed
        // class names and only swaps the class on re-render — changing
        // colorPrimary at runtime left already-painted components (primary
        // buttons, the selected sidebar item) frozen at the colour they were
        // built with, because the previously injected rules still matched at
        // equal specificity. With cssVar the tokens become CSS custom
        // properties, so a colour change repaints everything immediately with
        // no re-render or reload. Requires AntD >= 5.12 (we're on 5.29).
        cssVar: true,
        algorithm:
          mode === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          ...(theme?.token || {}),
          // AntD ships its own system-font stack and does NOT inherit the
          // body's font-family, so without this every AntD component (which is
          // most of the app) would stay on Segoe UI while the page chrome moved
          // to Inter. Pointed at the same CSS variable index.css defines rather
          // than a duplicated literal, so the two can't drift apart.
          fontFamily: 'var(--app-font-sans)',
          fontSize: base,
          colorPrimary,
          // Keep the informational accent in step with the brand accent —
          // otherwise Alert/Tag/Badge "info" states stay blue while the rest of
          // the dashboard turns violet or amber.
          colorInfo: colorPrimary,
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
};

export default ThemedConfigProvider;
