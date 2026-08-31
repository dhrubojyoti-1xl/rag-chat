import { useState } from 'react';
import { Dropdown, Button, Typography } from 'antd';
import { FontSizeOutlined, DownOutlined, CheckOutlined } from '@ant-design/icons';
import { useFontSizeStore, FONT_SIZES } from '../../store/fontSizeStore.js';

const { Text } = Typography;

const OPTIONS = [
  { key: 'compact', label: 'Compact', desc: 'Smaller text, denser layout' },
  { key: 'medium', label: 'Medium', desc: 'Default size' },
  { key: 'large', label: 'Large', desc: 'Larger, more readable' },
];

// Header accessibility control: scales the whole app UI text. Three presets,
// remembered across sessions. Typed content keeps its original size.
const FontSizeSwitcher = () => {
  const fontSize = useFontSizeStore((s) => s.fontSize);
  const setFontSize = useFontSizeStore((s) => s.setFontSize);
  // Track open state so the chevron can flip — without this it stays static
  // and the user can't tell the dropdown is responsive.
  const [open, setOpen] = useState(false);

  const items = [
    {
      key: 'header',
      type: 'group',
      label: <Text type="secondary" style={{ fontSize: 11, letterSpacing: 0.5 }}>TEXT SIZE</Text>,
    },
    ...OPTIONS.map((o) => ({
      key: o.key,
      label: (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '4px 0' }}>
          <span style={{ width: 16, color: '#1890ff', flexShrink: 0 }}>
            {fontSize === o.key ? <CheckOutlined /> : null}
          </span>
          <div>
            <div
              style={{
                fontWeight: fontSize === o.key ? 600 : 500,
                color: fontSize === o.key ? '#1890ff' : undefined,
                // Preview each option at roughly its own scale.
                fontSize: o.key === 'compact' ? 13 : o.key === 'large' ? 17 : 15,
              }}
            >
              {o.label}
            </div>
            <Text type="secondary" style={{ fontSize: 12 }}>{o.desc}</Text>
          </div>
        </div>
      ),
    })),
    { type: 'divider' },
    {
      key: 'note',
      disabled: true,
      label: (
        <Text type="secondary" style={{ fontSize: 11, whiteSpace: 'normal', display: 'inline-block', maxWidth: 240 }}>
          Scales the whole application UI. Your typed notes and descriptions stay at their original size.
        </Text>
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
        onClick: ({ key }) => { if (FONT_SIZES[key]) setFontSize(key); },
      }}
    >
      <Button icon={<FontSizeOutlined />}>
        {FONT_SIZES[fontSize]?.label || 'Medium'}
        <DownOutlined
          style={{
            fontSize: 10,
            marginInlineStart: 4,
            transition: 'transform 0.2s ease',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </Button>
    </Dropdown>
  );
};

export default FontSizeSwitcher;
