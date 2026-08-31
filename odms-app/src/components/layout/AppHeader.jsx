import { useState } from 'react';
import { Layout, Space, Badge, Avatar, Dropdown, Typography, Tooltip, theme } from 'antd';
import {
  BellOutlined,
  UserOutlined,
  LogoutOutlined,
  SettingOutlined,
  DownOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { useNotificationStore } from '../../store/notificationStore.js';
import { isSuperAdmin } from '../../utils/permissions.js';
import { ROLE_LABELS } from '../../utils/constants.js';
import OrgSwitcher from './OrgSwitcher.jsx';
import CompanySwitcher from './CompanySwitcher.jsx';
import FontSizeSwitcher from './FontSizeSwitcher.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';

const { Header } = Layout;
const { Text } = Typography;

const AppHeader = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { unreadCount } = useNotificationStore();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  // Header chrome was hardcoded to #fff / #f0f0f0, which stayed white when the
  // dark algorithm kicked in and left a bright bar above a dark app. Reading
  // the live tokens keeps it correct in both modes with no branching here.
  const { token } = theme.useToken();

  const userMenuItems = [
    {
      key: 'profile',
      icon: <UserOutlined />,
      label: 'My Profile',
      onClick: () => navigate('/settings/profile'),
    },
    { type: 'divider' },
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: 'Sign Out',
      danger: true,
      onClick: logout,
    },
  ];

  return (
    <Header
      style={{
        background: token.colorBgContainer,
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
        position: 'sticky',
        top: 0,
        zIndex: 10,
      }}
    >
      <div />

      <Space size="middle">
        {isSuperAdmin(user) ? <OrgSwitcher /> : <CompanySwitcher />}

        <FontSizeSwitcher />

        <ThemeSwitcher />

        <Tooltip title="Notifications">
          <Badge count={unreadCount} size="small">
            <BellOutlined
              style={{ fontSize: 22, cursor: 'pointer' }}
              onClick={() => navigate('/notifications')}
            />
          </Badge>
        </Tooltip>

        <Dropdown
          menu={{ items: userMenuItems }}
          trigger={['click']}
          placement="bottomRight"
          onOpenChange={(open) => setDropdownOpen(open)}
        >
          <Space style={{ cursor: 'pointer' }}>
            <Avatar icon={<UserOutlined />} src={user?.avatar} size="small" />
            <div style={{ lineHeight: 1.3 }}>
              <Text style={{ display: 'block', fontWeight: 500 }}>{user?.firstName} {user?.lastName}</Text>
              <Text type="secondary" style={{ display: 'block', fontSize: 11 }}>
                {user?.role?.name
                  ? ROLE_LABELS[user.role.name]
                      || user.role.name
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                  : ''}
              </Text>
            </div>
            <DownOutlined
              style={{
                fontSize: 10,
                transition: 'transform 0.3s',
                transform: dropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
              }}
            />
          </Space>
        </Dropdown>
      </Space>
    </Header>
  );
};

export default AppHeader;
