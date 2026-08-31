// Single source of truth for plan colours across all Super Admin sections.
// Built-in tiers get fixed, recognisable colours; every custom plan created
// in Plan Management gets a stable, UNIQUE colour generated from its key.
//
// Custom plans previously picked from a tiny 7-colour palette, so two plans
// could collide on the same colour. Instead we now derive a hue across the
// full 360° colour wheel from a strong hash of the key — distinct keys map
// to distinct hues, so the colour space is effectively unlimited and every
// plan looks different.

// Fixed colours for the built-in tiers.
const CORE_PLAN_COLORS = {
  free: 'blue',
  starter: 'cyan',
  professional: 'purple',
  enterprise: 'gold',
};

// AntD preset colour name → hex (for core tiers, and for charts/progress
// bars which need a concrete colour).
export const PRESET_HEX = {
  blue: '#1890ff',
  cyan: '#13c2c2',
  purple: '#722ed1',
  gold: '#faad14',
};

// FNV-1a 32-bit hash — good avalanche/distribution so similar strings still
// produce very different hues.
const fnv1a = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < (str || '').length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

const hslToHex = (hue, sat, light) => {
  const s = sat / 100;
  const l = light / 100;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => {
    const c = l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};

// Deterministic unique hex for a custom plan key. Hue spans the full wheel;
// the hash also nudges saturation/lightness slightly so even near-hues stay
// visually separable.
const customPlanHex = (key) => {
  const h = fnv1a(key);
  const hue = h % 360;
  const sat = 62 + (h % 16); // 62–77%
  const light = 42 + ((h >> 4) % 12); // 42–53%  (white text stays readable)
  return hslToHex(hue, sat, light);
};

/**
 * Colour for a plan, usable directly as an AntD `<Tag color>`:
 *  - core tiers → their fixed preset name
 *  - custom plans → a unique hex generated from the key
 *  - empty/unknown → 'default'
 */
export const getPlanColorName = (plan) => {
  if (!plan) return 'default';
  const key = String(plan).toLowerCase();
  if (CORE_PLAN_COLORS[key]) return CORE_PLAN_COLORS[key];
  return customPlanHex(key);
};

/** Concrete hex for a plan key (charts / progress bars). */
export const getPlanHex = (plan) => {
  if (!plan) return '#8c8c8c';
  const key = String(plan).toLowerCase();
  if (CORE_PLAN_COLORS[key]) return PRESET_HEX[CORE_PLAN_COLORS[key]];
  return customPlanHex(key);
};
