/**
 * <Logo /> — the Dizola brand mark.
 *
 * Single source of truth for the app's brand. Header, auth-shell, sidebar,
 * and payment pages all import this so tweaks happen in one place.
 *
 * ── Theming ────────────────────────────────────────────────────────────
 * The icon mark follows the dashboard colour picked in the header. It is
 * painted by using favicon.png as a CSS MASK and filling it with
 * `--app-color-primary` (set on <html> by themeStore, and by the pre-paint
 * script in index.html so it is correct on first frame). The PNG only
 * supplies the SHAPE — its own purple pixels are never shown — so the mark
 * lands on the exact selected colour rather than an approximation, and it
 * repaints with no React re-render.
 *
 * This is also why logo.png is no longer used. That file bakes the icon and
 * the wordmark into ONE raster, so there is no way to recolour just the icon
 * within it. Composing the mark from the masked icon plus real text gives us
 * a tintable icon in every variant — which is what the previous `framed`
 * (light-surface) branch already did, so the two branches now differ only in
 * the wordmark colour.
 *
 * ── Wordmark colour ────────────────────────────────────────────────────
 * Deliberately NOT themed by a CSS token. The sidebar is always slate
 * (#1e293b) and the standalone payment page is always light (#f0f2f5), so
 * neither can use a light/dark variable. The auth shell (AuthLayout) is the
 * one surface that DOES follow light/dark mode — it passes `framed` from
 * `useThemeStore().mode` itself, rather than this component reading the
 * theme, to keep "which surface" and "which mode" as separate concerns.
 *
 * Props:
 *  size      — 'sm' | 'md' | 'lg' | 'xl'  (default: 'lg')
 *  framed    — set TRUE on light backgrounds (auth pages, payment page).
 *              Renders the dark wordmark instead of the white one.
 *  iconOnly  — just the mark, for tight spaces like the COLLAPSED sidebar.
 */
const SIZES = {
  sm: 28,
  md: 44,
  lg: 52,
  xl: 72,
};

/** Wordmark colours. Keyed to the SURFACE, not the theme — see note above. */
const WORDMARK_ON_LIGHT = '#1e293b';
const WORDMARK_ON_DARK = '#ffffff';

/**
 * The icon mark, tinted to the active dashboard colour.
 *
 * `-webkit-` prefixes are kept alongside the standard properties: Safari
 * still needs them for mask-image, and without the prefixed pair the mark
 * renders as a solid coloured square there instead of the logo shape.
 */
const IconMark = ({ size }) => (
  <span
    aria-hidden="true"
    style={{
      display: 'block',
      height: size,
      width: size,
      flexShrink: 0,
      backgroundColor: 'var(--app-color-primary, #1890ff)',
      WebkitMaskImage: 'url(/favicon.png)',
      maskImage: 'url(/favicon.png)',
      WebkitMaskSize: 'contain',
      maskSize: 'contain',
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
      WebkitMaskPosition: 'center',
      maskPosition: 'center',
    }}
  />
);

const Logo = ({ size = 'lg', framed = false, iconOnly = false }) => {
  const height = SIZES[size] || SIZES.md;

  if (iconOnly) {
    return (
      <span role="img" aria-label="Dizola" style={{ display: 'block' }}>
        <IconMark size={height} />
      </span>
    );
  }

  // Icon is drawn slightly larger than the nominal height because the source
  // artwork carries transparent padding — matching what the previous <img>
  // lockup did, so the mark keeps its optical size.
  const iconSize = Math.round(height * 1.15);
  const fontSize = Math.round(height * 0.64);

  return (
    <div
      role="img"
      aria-label="Dizola"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
    >
      <IconMark size={iconSize} />
      <span
        aria-hidden="true"
        style={{
          fontSize,
          fontWeight: 800,
          letterSpacing: '-0.01em',
          color: framed ? WORDMARK_ON_LIGHT : WORDMARK_ON_DARK,
          lineHeight: 1,
          whiteSpace: 'nowrap',
          // Follows the app typeface. The old stack led with Poppins, which was
          // never actually loaded here — so the wordmark was silently rendering
          // in the Segoe UI fallback, not Poppins.
          fontFamily: 'var(--app-font-sans)',
        }}
      >
        Dizola
      </span>
    </div>
  );
};

export default Logo;
