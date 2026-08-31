import { useState } from 'react';
import { Dropdown, Tooltip, Typography, theme } from 'antd';
import { SunOutlined, MoonOutlined, CheckOutlined } from '@ant-design/icons';
import {
  useThemeStore,
  THEME_MODES,
  COLOR_THEMES,
} from '../../store/themeStore.js';

const { Text } = Typography;

const MODE_OPTIONS = [
  { key: 'light', label: 'Light', desc: 'Bright surfaces', Icon: SunOutlined },
  { key: 'dark', label: 'Dark', desc: 'Dim surfaces, easier at night', Icon: MoonOutlined },
];

// Header appearance control. Rendered as a bare icon so it sits flush next to
// the notification bell — same 22px glyph, so the two read as a pair rather
// than one control floating beside a pill.
//
// The icon shows the mode you'd switch TO, which is the convention users
// already know from every OS and browser: a moon while you're in light mode
// means "click for dark". Clicking the icon flips light/dark directly;
// opening the dropdown (chevron-less, on the same target) also exposes the
// accent-colour picker.
const ThemeSwitcher = () => {
  const mode = useThemeStore((s) => s.mode);
  const colorTheme = useThemeStore((s) => s.colorTheme);
  const setMode = useThemeStore((s) => s.setMode);
  const setColorTheme = useThemeStore((s) => s.setColorTheme);
  const [open, setOpen] = useState(false);
  const { token } = theme.useToken();

  const isDark = mode === 'dark';
  const Icon = isDark ? SunOutlined : MoonOutlined;
  const label = `Appearance — ${THEME_MODES[mode]?.label ?? 'Light'}`;

  const items = [
    {
      key: 'mode-header',
      type: 'group',
      label: <Text type="secondary" style={{ fontSize: 11, letterSpacing: 0.5 }}>APPEARANCE</Text>,
    },
    ...MODE_OPTIONS.map((o) => ({
      key: `mode:${o.key}`,
      label: (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '4px 0' }}>
          <span style={{ width: 16, color: token.colorPrimary, flexShrink: 0 }}>
            {mode === o.key ? <CheckOutlined /> : null}
          </span>
          <div>
            <div
              style={{
                fontWeight: mode === o.key ? 600 : 500,
                color: mode === o.key ? token.colorPrimary : undefined,
              }}
            >
              <o.Icon style={{ marginInlineEnd: 6 }} />
              {o.label}
            </div>
            <Text type="secondary" style={{ fontSize: 12 }}>{o.desc}</Text>
          </div>
        </div>
      ),
    })),
    { type: 'divider' },
    {
      key: 'color-header',
      type: 'group',
      label: <Text type="secondary" style={{ fontSize: 11, letterSpacing: 0.5 }}>DASHBOARD COLOUR</Text>,
    },
    {
      key: 'swatches',
      // One row of swatches rather than six menu rows — a colour choice is
      // read by eye, so showing the colours side by side is both faster to
      // scan and far shorter than a stacked list.
      label: (
        <div style={{ display: 'flex', gap: 8, padding: '6px 0 2px', flexWrap: 'wrap', maxWidth: 232 }}>
          {Object.entries(COLOR_THEMES).map(([key, cfg]) => {
            const active = colorTheme === key;
            return (
              <Tooltip title={cfg.label} key={key}>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={cfg.label}
                  aria-pressed={active}
                  onClick={(e) => {
                    // The swatch row lives inside a menu item; without this the
                    // click bubbles to onClick below and closes the dropdown,
                    // so you couldn't try two colours without reopening it.
                    e.stopPropagation();
                    setColorTheme(key);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      e.stopPropagation();
                      setColorTheme(key);
                    }
                  }}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: cfg.colorPrimary,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                    fontSize: 13,
                    // Ring sits OUTSIDE the circle so the colour itself is never
                    // clipped, and uses the container colour so it reads on both
                    // light and dark surfaces.
                    boxShadow: active
                      ? `0 0 0 2px ${token.colorBgElevated}, 0 0 0 4px ${cfg.colorPrimary}`
                      : 'none',
                    transition: 'box-shadow 0.15s ease',
                  }}
                >
                  {active ? <CheckOutlined /> : null}
                </span>
              </Tooltip>
            );
          })}
        </div>
      ),
    },
  ];

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      menu={{
        items,
        selectable: false,
        onClick: ({ key }) => {
          if (key.startsWith('mode:')) setMode(key.slice(5));
        },
      }}
    >
      {/* The Dropdown's child must be a plain DOM element, not a Tooltip or an
          icon component. Dropdown clones its child to attach the trigger
          handlers + ref, and Tooltip clones ITS child for the same reason —
          nesting them directly (Dropdown > Tooltip > Icon) swallows the click
          and the menu never opens. Wrapping in a span gives each one its own
          element to own: Dropdown drives the span, Tooltip drives the icon. */}
      <span
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer' }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
        <Tooltip title={open ? '' : label}>
          <Icon style={{ fontSize: 22 }} />
        </Tooltip>
      </span>
    </Dropdown>
  );
};

export default ThemeSwitcher;
