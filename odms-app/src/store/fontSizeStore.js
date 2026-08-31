import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// Accessibility text-size control (header). Scales the whole app UI by setting
// a root scale on <html>; the user's typed content (notes/descriptions) is kept
// at its original size via CSS opt-outs. Persisted to localStorage so the choice
// is remembered across sessions (per browser).

// `base` = the AntD theme `fontSize` token (px). AntD v5 derives almost all
// component text/sizing from this token, so driving it is what actually scales
// the UI. `scale` mirrors it on the document root for any plain CSS/rem text.
export const FONT_SIZES = {
  compact: { label: 'Compact', base: 12, scale: 0.875 },
  medium: { label: 'Medium', base: 14, scale: 1 }, // AntD default
  large: { label: 'Large', base: 16, scale: 1.125 },
};

// Mirror onto the document root for plain CSS; AntD itself is driven by the
// fontSize token in ConfigProvider (see ThemedConfigProvider).
export const applyFontScale = (size) => {
  const cfg = FONT_SIZES[size] || FONT_SIZES.medium;
  if (typeof document !== 'undefined') {
    document.documentElement.style.fontSize = `${cfg.scale * 100}%`;
    document.documentElement.setAttribute('data-font-size', size);
  }
};

export const useFontSizeStore = create(
  persist(
    (set) => ({
      fontSize: 'medium',
      setFontSize: (size) => {
        if (!FONT_SIZES[size]) return;
        applyFontScale(size);
        set({ fontSize: size });
      },
    }),
    {
      name: 'odms-font-size',
      onRehydrateStorage: () => (state) => {
        // Re-apply the saved size as soon as the store hydrates on page load.
        applyFontScale(state?.fontSize || 'medium');
      },
    },
  ),
);
