import { Typography, Breadcrumb, Space, Flex, Tooltip } from 'antd';
import { Link, useLocation } from 'react-router-dom';
import {
  DashboardOutlined, FileOutlined, SettingOutlined, EditOutlined,
  BarChartOutlined, CrownOutlined, UserOutlined,
} from '@ant-design/icons';

const { Title } = Typography;

const SECTION_ICONS = {
  Documents: <FileOutlined style={{ fontSize: 14 }} />,
  Administration: <SettingOutlined style={{ fontSize: 14 }} />,
  'E-Signatures': <EditOutlined style={{ fontSize: 14 }} />,
  Reports: <BarChartOutlined style={{ fontSize: 14 }} />,
  'Super Admin': <CrownOutlined style={{ fontSize: 14 }} />,
  Settings: <UserOutlined style={{ fontSize: 14 }} />,
};

// Truncate a long breadcrumb label so a single document/folder title with
// hundreds of unbreakable characters can't push the breadcrumb row off-screen.
// Full text remains accessible via tooltip.
const CRUMB_MAX = 60;
const renderCrumbLabel = (label) => {
  if (typeof label !== 'string') return label;
  if (label.length <= CRUMB_MAX) return label;
  return (
    <Tooltip title={label}>
      <span style={{ maxWidth: 360, display: 'inline-block', verticalAlign: 'bottom', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {`${label.slice(0, CRUMB_MAX)}…`}
      </span>
    </Tooltip>
  );
};

const PageHeader = ({ title, subtitle, extra, breadcrumbs = [] }) => {
  // Leading breadcrumb icon is always the Dashboard icon (links back to /dashboard).
  // Section-specific icons (gear, file, etc.) were misleading — the icon should
  // indicate "home", not the current section.
  const breadcrumbItems = [
    {
      title: (
        <Link to="/dashboard" style={{ display: 'inline-flex', alignItems: 'center' }}>
          <DashboardOutlined style={{ fontSize: 14 }} />
        </Link>
      ),
    },
    ...breadcrumbs.map((crumb) => ({
      title: crumb.link ? (
        // Force cursor: pointer inline — AntD's default Breadcrumb Link
        // sometimes falls back to the parent's cursor (e.g. when the
        // hovered crumb points at the current URL, some browsers show
        // the default arrow instead of the hand). Explicit style
        // guarantees the pointer cursor on every clickable crumb.
        <Link to={crumb.link} style={{ cursor: 'pointer' }}>
          {renderCrumbLabel(crumb.label)}
        </Link>
      ) : (
        // Non-clickable crumb (usually the last one) — explicit default
        // cursor prevents users from mistaking it for a link.
        <span style={{ cursor: 'default' }}>{renderCrumbLabel(crumb.label)}</span>
      ),
    })),
  ];

  return (
    <div style={{ marginBottom: 24, maxWidth: '100%', overflow: 'hidden' }}>
      {breadcrumbs.length > 0 && (
        <Breadcrumb
          style={{ marginBottom: 8 }}
          items={breadcrumbItems}
        />
      )}
      <Flex justify="space-between" align="center" gap={16}>
        <div style={{ minWidth: 0, flex: 1 }}>
          {/* wordBreak guarantees that a single 255-char title still wraps inside the page */}
          <Title level={3} style={{ margin: 0, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{title}</Title>
          {subtitle && <Typography.Text type="secondary">{subtitle}</Typography.Text>}
        </div>
        {extra && <Space>{extra}</Space>}
      </Flex>
    </div>
  );
};

export default PageHeader;
