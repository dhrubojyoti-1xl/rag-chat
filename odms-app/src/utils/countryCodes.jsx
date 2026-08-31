// Shared country-code list + helpers for the Contact Number country-code
// dropdown. Kept in one place so Register, Profile, User Management, and
// Policy Documents Company Profile all show the same countries in the
// same order — matching flag imagery and split/join logic.
//
// NOTE: This file MUST have the `.jsx` extension because `flagLabel`
// returns JSX. A prior `.js` version failed to load in Vite, which
// silently kept serving the pre-change bundle and made the country-code
// dropdown appear to not update.

export const COUNTRY_CODES = [
  { value: '+91',  iso: 'in', name: 'India' },
  { value: '+1',   iso: 'us', name: 'United States / Canada' },
  { value: '+44',  iso: 'gb', name: 'United Kingdom' },
  { value: '+61',  iso: 'au', name: 'Australia' },
  { value: '+971', iso: 'ae', name: 'UAE' },
  { value: '+65',  iso: 'sg', name: 'Singapore' },
  { value: '+49',  iso: 'de', name: 'Germany' },
  { value: '+33',  iso: 'fr', name: 'France' },
  { value: '+81',  iso: 'jp', name: 'Japan' },
  { value: '+86',  iso: 'cn', name: 'China' },
  { value: '+880', iso: 'bd', name: 'Bangladesh' },
  { value: '+92',  iso: 'pk', name: 'Pakistan' },
  { value: '+94',  iso: 'lk', name: 'Sri Lanka' },
  { value: '+977', iso: 'np', name: 'Nepal' },
];

// Flag + dial code as the Select option label.
export const flagLabel = (c) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
    <img
      src={`https://flagcdn.com/20x15/${c.iso}.png`}
      srcSet={`https://flagcdn.com/40x30/${c.iso}.png 2x`}
      width={20}
      height={15}
      alt=""
      style={{ display: 'block', borderRadius: 2, flexShrink: 0 }}
    />
    {c.value}
  </span>
);

// Split a stored phone like "+91 9876543210" into { code, local }. Matches
// the longest country code first so "+971" wins over "+9". Falls back to
// India ("+91") if the stored value doesn't have a recognisable prefix.
export const splitPhone = (raw) => {
  if (!raw) return { code: '+91', local: '' };
  const trimmed = String(raw).trim();
  const sorted = [...COUNTRY_CODES].sort((a, b) => b.value.length - a.value.length);
  for (const c of sorted) {
    if (trimmed.startsWith(c.value)) {
      const local = trimmed.slice(c.value.length).trim();
      return { code: c.value, local };
    }
  }
  return { code: '+91', local: trimmed };
};

// Options ready to drop into <Select options={...} />.
export const countryCodeOptions = COUNTRY_CODES.map((c) => ({
  value: c.value,
  label: flagLabel(c),
  searchLabel: `${c.name} ${c.value}`,
}));
