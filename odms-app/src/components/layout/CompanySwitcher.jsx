import { useState } from 'react';
import { Dropdown, Tag, Space, Typography } from 'antd';
import { BankOutlined, DownOutlined, CheckOutlined } from '@ant-design/icons';
import { useAuth } from '../../hooks/useAuth.js';
import { ROLE_LABELS } from '../../utils/constants.js';

const { Text } = Typography;

const roleLabel = (name) =>
  (name && (ROLE_LABELS[name] || name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))) || '';

/**
 * Company switcher for the header. An identity can belong to several companies
 * (one Membership each); this lets them move between them. When the user belongs
 * to a single company it renders exactly the static blue org Tag as before, so
 * nothing changes for the vast majority.
 */
const CompanySwitcher = () => {
  const { user, memberships, activeOrgId, switchCompany } = useAuth();
  const [switching, setSwitching] = useState(false);

  const list = Array.isArray(memberships) ? memberships : [];
  const activeName =
    list.find((m) => m.orgId === activeOrgId)?.orgName
    || user?.organization?.name
    || 'Organisation';

  const tag = (
    <Tag
      icon={<BankOutlined />}
      color="blue"
      style={{ fontSize: 13, padding: '4px 12px', borderRadius: 6, fontWeight: 500, margin: 0 }}
    >
      {activeName}
    </Tag>
  );

  // One (or zero) company — no switcher, identical to the previous UI.
  if (list.length <= 1) return tag;

  const onPick = async (orgId) => {
    if (switching || orgId === activeOrgId) return;
    setSwitching(true);
    try {
      await switchCompany(orgId);
    } finally {
      setSwitching(false);
    }
  };

  const items = [
    { key: '__label', type: 'group', label: 'Switch company' },
    ...list.map((m) => ({
      key: m.orgId,
      onClick: () => onPick(m.orgId),
      label: (
        <Space style={{ minWidth: 200, justifyContent: 'space-between', width: '100%' }}>
          <span>
            <Text strong style={{ display: 'block', lineHeight: 1.2 }}>{m.orgName}</Text>
            {m.role && <Text type="secondary" style={{ fontSize: 11 }}>{roleLabel(m.role)}</Text>}
          </span>
          {m.orgId === activeOrgId && <CheckOutlined style={{ color: '#1677ff' }} />}
        </Space>
      ),
    })),
  ];

  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight" disabled={switching}>
      <Space style={{ cursor: 'pointer' }}>
        {tag}
        <DownOutlined style={{ fontSize: 10, color: '#8c8c8c' }} />
      </Space>
    </Dropdown>
  );
};

export default CompanySwitcher;
