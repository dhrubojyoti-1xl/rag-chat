import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Typography, Spin, Alert, Tag, Space, Button, Select, Tooltip,
} from 'antd';
import {
  FileOutlined, TeamOutlined, WarningOutlined,
  ClockCircleOutlined, ArrowUpOutlined, ExportOutlined,
  PlusOutlined, StopOutlined, UserAddOutlined,
  FilePdfOutlined, FileWordOutlined, FileExcelOutlined,
  FilePptOutlined, FileTextOutlined, FileImageOutlined,
  BankOutlined, CloudOutlined, BarChartOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip,
  Legend, ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts';
import dashboardService from '../../services/dashboard.service.js';
import { formatFileSize, getExpiryStatus, formatDate, formatDateTime } from '../../utils/helpers.js';

// Build the expiry-alert line on the client (same helpers as the Expiring page)
// so the day count and date are identical there and here, regardless of the
// server's timezone. Falls back to the server-rendered description if the raw
// fields aren't present.
const buildExpiryDescription = (alert) => {
  if (alert?.type !== 'doc_expiring' || !alert?.time || !alert?.docTitle) {
    return alert?.description || '';
  }
  const info = getExpiryStatus(alert.time);
  const dateStr = formatDate(alert.time);
  if (!info) return alert.description || '';
  const rel = info.daysLeft < 0
    ? `expired ${Math.abs(info.daysLeft)} day(s) ago`
    : info.daysLeft === 0
      ? 'expires today'
      : `expires in ${info.daysLeft} day(s)`;
  return `${alert.docTitle} ${rel} (${dateStr})`;
};
import superadminService from '../../services/superadmin.service.js';
import { useAuthStore } from '../../store/authStore.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { isSuperAdmin, isOrgAdmin } from '../../utils/permissions.js';
import UserDashboard from './UserDashboard.jsx';

const { Text, Title } = Typography;

// Map raw entity types to user-friendly labels
const entityTypeLabel = (entityType, action) => {
  if (!entityType) return '-';
  const type = entityType.toLowerCase();
  if (type === 'auth') {
    const act = (action || '').toLowerCase();
    if (act === 'logout' || act === 'login') return 'Session';
    if (act === 'update') return 'Profile';
    return 'Profile';
  }
  return entityType;
};

// File type badge
const fileTypeBadge = (fileType) => {
  if (!fileType) return { label: 'FILE', color: '#8c8c8c' };
  if (fileType.includes('pdf')) return { label: 'PDF', color: '#ff4d4f' };
  if (fileType.includes('excel') || fileType.includes('sheet')) return { label: 'XLSX', color: '#52c41a' };
  if (fileType.includes('powerpoint') || fileType.includes('presentation')) return { label: 'PPTX', color: '#fa8c16' };
  if (fileType.includes('word') || fileType.includes('wordprocessingml')) return { label: 'DOCX', color: '#1890ff' };
  if (fileType.includes('image')) return { label: 'IMG', color: '#faad14' };
  return { label: 'FILE', color: '#8c8c8c' };
};

const fileTypeIcon = (fileType) => {
  if (!fileType) return <FileOutlined style={{ color: '#8c8c8c' }} />;
  if (fileType.includes('pdf')) return <FilePdfOutlined style={{ color: '#ff4d4f' }} />;
  if (fileType.includes('excel') || fileType.includes('sheet')) return <FileExcelOutlined style={{ color: '#52c41a' }} />;
  if (fileType.includes('powerpoint') || fileType.includes('presentation')) return <FilePptOutlined style={{ color: '#fa8c16' }} />;
  if (fileType.includes('word') || fileType.includes('wordprocessingml')) return <FileWordOutlined style={{ color: '#1890ff' }} />;
  if (fileType.includes('image')) return <FileImageOutlined style={{ color: '#faad14' }} />;
  return <FileOutlined style={{ color: '#8c8c8c' }} />;
};

// Security alert icons/colors
const alertConfig = {
  failed_login: { icon: <StopOutlined />, color: '#ff4d4f', bg: '#fff2f0' },
  security: { icon: <StopOutlined />, color: '#ff4d4f', bg: '#fff2f0' },
  doc_expiring: { icon: <WarningOutlined />, color: '#fa8c16', bg: '#fff7e6' },
  new_user: { icon: <UserAddOutlined />, color: '#1890ff', bg: '#e6f7ff' },
};

const AdminDashboard = () => {
  const { user } = useAuthStore();
  const { selectedOrgId } = useOrgContextStore();
  const isSuperAdminUser = isSuperAdmin(user);
  const isAdmin = isOrgAdmin(user);

  // Super admin with no org selected → show Super Admin Dashboard
  if (isSuperAdminUser && !selectedOrgId) {
    return <SuperAdminDashboard />;
  }

  // Non-admin users (employee, manager, HR) → show User Dashboard
  if (!isAdmin && !isSuperAdminUser) {
    return <UserDashboard />;
  }

  return <OrgDashboardContent />;
};

const SuperAdminDashboard = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [analyticsRes, logsRes] = await Promise.all([
          dashboardService.getPlatformDashboard().catch(() => null),
          superadminService.getPlatformAuditLogs({ page: 1, limit: 10 }).catch(() => null),
        ]);
        const analyticsData = analyticsRes?.data?.data?.stats || analyticsRes?.data?.data || {};
        setStats({
          totalOrganizations: analyticsData.totalOrganizations || 0,
          activeOrganizations: analyticsData.activeOrganizations || 0,
          inactiveOrganizations: analyticsData.inactiveOrganizations || 0,
          totalUsers: analyticsData.totalUsers || 0,
          totalDocuments: analyticsData.totalDocuments || 0,
          totalStorage: analyticsData.totalStorageUsed || 0,
        });
        const logsPayload = logsRes?.data?.data || logsRes?.data || {};
        const logs = Array.isArray(logsPayload) ? logsPayload : (logsPayload.data || []);
        setRecentActivity(logs);
      } catch {
        setStats({
          totalOrganizations: 0, activeOrganizations: 0, inactiveOrganizations: 0,
          totalUsers: 0, totalDocuments: 0, totalStorage: 0,
        });
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);



  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '120px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  const statCards = [
    {
      label: 'Total Organisations',
      value: stats?.totalOrganizations || 0,
      icon: <BankOutlined style={{ fontSize: 20, color: '#1890ff' }} />,
      bg: '#e6f7ff',
      sub: `${stats?.activeOrganizations || 0} active / ${stats?.inactiveOrganizations || 0} inactive`,
    },
    {
      label: 'Total Users',
      value: stats?.totalUsers || 0,
      icon: <TeamOutlined style={{ fontSize: 20, color: '#52c41a' }} />,
      bg: '#f6ffed',
      sub: 'Across all organisations',
    },
    {
      label: 'Total Documents',
      value: stats?.totalDocuments || 0,
      icon: <FileOutlined style={{ fontSize: 20, color: '#fa8c16' }} />,
      bg: '#fff7e6',
      sub: 'Across all organisations',
    },
    {
      label: 'Storage Used',
      value: formatFileSize(stats?.totalStorage || 0),
      icon: <CloudOutlined style={{ fontSize: 20, color: '#722ed1' }} />,
      bg: '#f9f0ff',
      sub: 'Total platform storage',
    },
  ];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="Welcome back! Here is your platform overview."
      />

      {/* Stat Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        {statCards.map((card) => (
          <Col xs={24} sm={12} lg={6} key={card.label}>
            <Card
              className="stat-card"
              // Background / border / value colour are driven by the
              // --app-stat-* variables (index.css) so dark mode gets the
              // black→grey gradient and white text while light mode keeps the
              // plain white card unchanged. Set inline rather than via the
              // class because AntD's own card background would otherwise win.
              style={{
                borderRadius: 12,
                border: '1px solid var(--app-stat-border)',
                background: 'var(--app-stat-bg)',
                height: '100%',
              }}
              bodyStyle={{ padding: '20px 24px' }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                <div className="stat-card-icon" style={{
                  width: 44, height: 44, borderRadius: 10, background: card.bg,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {card.icon}
                </div>
                <div>
                  <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: 'var(--app-stat-value)' }}>{card.value}</div>
                  <Text type="secondary" className="stat-card-label" style={{ fontSize: 13 }}>{card.label}</Text>
                  <div style={{ marginTop: 2 }} className="stat-card-sub">
                    <Text type="secondary" style={{ fontSize: 12 }}>{card.sub}</Text>
                  </div>
                </div>
              </div>
            </Card>
          </Col>
        ))}
      </Row>

      {/* Quick Actions + Recent Organizations */}
      <Row gutter={[16, 16]}>
        {/* Quick Actions */}
        <Col xs={24} lg={8}>
          <Card
            title={<Text strong style={{ fontSize: 16 }}>Quick Actions</Text>}
            style={{ borderRadius: 12, height: '100%' }}
            bodyStyle={{ padding: '12px 20px' }}
          >
            <Space direction="vertical" style={{ width: '100%' }} size={10}>
              <Button
                type="primary"
                icon={<BankOutlined />}
                block
                style={{ textAlign: 'left', height: 42, borderRadius: 8 }}
                onClick={() => navigate('/superadmin/organizations')}
              >
                Manage Organisations
              </Button>
              <Button
                icon={<BarChartOutlined />}
                block
                style={{ textAlign: 'left', height: 42, borderRadius: 8 }}
                onClick={() => navigate('/superadmin/analytics')}
              >
                View Platform Analytics
              </Button>
              <Button
                icon={<TeamOutlined />}
                block
                style={{ textAlign: 'left', height: 42, borderRadius: 8 }}
                onClick={() => navigate('/settings/profile')}
              >
                My Profile
              </Button>
            </Space>
          </Card>
        </Col>

        {/* Recent Platform Activity */}
        <Col xs={24} lg={16}>
          <Card
            style={{ borderRadius: 12, height: '100%' }}
            bodyStyle={{ padding: 0 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid var(--app-divider)' }}>
              <Text strong style={{ fontSize: 16 }}>Recent Platform Activity</Text>
              <Text
                style={{ color: '#1890ff', cursor: 'pointer', fontSize: 13 }}
                onClick={() => navigate('/superadmin/platform-audit-logs')}
              >
                View All <RightOutlined style={{ fontSize: 10 }} />
              </Text>
            </div>
            {/* Table Header */}
            <div style={{ display: 'flex', padding: '10px 26px 10px 20px', borderBottom: '1px solid var(--app-divider)', background: 'var(--app-table-head-bg)' }}>
              <Text type="secondary" style={{ width: 140, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>User</Text>
              <Text type="secondary" style={{ width: 160, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Action</Text>
              <Text type="secondary" style={{ flex: 1, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Module</Text>
              <Text type="secondary" className="activity-org-col" style={{ flex: 1, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Organisation</Text>
              <Text type="secondary" style={{ width: 140, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Timestamp</Text>
            </div>
            {/* Show every fetched row in full. The list is capped at 10 rows
                server-side, so a fixed maxHeight (which cut the last row in
                half) is unnecessary; a generous cap with clean overflow keeps
                the final row fully readable. */}
            <div style={{ maxHeight: 560, overflowY: 'auto', scrollbarGutter: 'stable', paddingBottom: 4 }}>
              {recentActivity.length > 0 ? recentActivity.map((log, idx) => (
                <div
                  key={log.id}
                  style={{ display: 'flex', alignItems: 'center', padding: '10px 20px', borderBottom: idx === recentActivity.length - 1 ? 'none' : '1px solid var(--app-divider)' }}
                >
                  <Text strong style={{ width: 140, fontSize: 13 }}>
                    {log.user ? `${log.user.firstName} ${log.user.lastName ? log.user.lastName[0] + '.' : ''}` : 'System'}
                  </Text>
                  <div style={{ width: 160, flexShrink: 0 }}>
                    <Tag color="green" style={{ fontSize: 11, borderRadius: 4, margin: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {(log.action || '').toUpperCase()}
                    </Tag>
                  </div>
                  <Text type="secondary" style={{ flex: 1, fontSize: 13 }}>
                    {entityTypeLabel(log.entityType, log.action)}
                  </Text>
                  <Text type="secondary" className="activity-org-col" style={{ flex: 1, fontSize: 13 }} ellipsis={{ tooltip: log.organization?.name }}>
                    {log.organization?.name || '—'}
                  </Text>
                  <Text type="secondary" style={{ width: 140, fontSize: 13 }}>
                    {log.createdAt ? formatDateTime(log.createdAt) : '-'}
                  </Text>
                </div>
              )) : (
                <div style={{ padding: 24, textAlign: 'center' }}>
                  <Text type="secondary">No recent platform activity.</Text>
                </div>
              )}
            </div>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

const OrgDashboardContent = () => {
  const { selectedOrgId } = useOrgContextStore();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [activityPeriod, setActivityPeriod] = useState('7');
  const navigate = useNavigate();

  const fetchDashboard = async (days = 7) => {
    try {
      setLoading(true);
      setError(null);
      const response = await dashboardService.getOrgDashboard({ activityDays: days });
      setDashboardData(response.data.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load dashboard data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard(parseInt(activityPeriod));
  }, [activityPeriod, selectedOrgId]);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '120px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: '40px 0' }}>
        <Alert message="Error" description={error} type="error" showIcon />
      </div>
    );
  }

  const { stats, recentDocuments, recentActivity, securityAlerts, expiryAlerts, storageUsage, activityChart, statChanges } = dashboardData;

  // Storage — real data only
  const totalUsedBytes    = storageUsage?.used || 0;
  const activeUsedBytes   = storageUsage?.activeUsed || 0;
  const archivedUsedBytes = storageUsage?.archivedUsed || 0;
  const otherUsedBytes    = storageUsage?.otherUsed || 0;
  const isUnlimitedStorage = storageUsage?.limit === null || storageUsage?.limit === undefined;
  const storageLimitBytes  = isUnlimitedStorage ? null : (storageUsage?.limit || (10 * 1024 * 1024 * 1024));
  const freeBytes  = isUnlimitedStorage ? null : Math.max(0, storageLimitBytes - totalUsedBytes);
  // Raw numeric percent (for the bar width) and a display label that never
  // hides real usage as "0.0%": a tiny non-zero usage shows "<0.1%".
  const usedPctRaw = isUnlimitedStorage || !storageLimitBytes ? 0 : (totalUsedBytes / storageLimitBytes) * 100;
  const usedPct = usedPctRaw === 0 ? '0' : usedPctRaw < 0.1 ? '<0.1' : usedPctRaw.toFixed(1);

  // Unlimited plans have no cap to show a fraction against, so render the donut
  // as a single full ring (the used amount + "∞ Unlimited" labels convey the
  // detail) instead of a near-empty slice. Limited plans show used vs free.
  // Floor the visible "Used" slice so tiny usage (e.g. 1.05 MB of 50 GB ≈ 0.002%)
  // still shows a coloured slice instead of an invisible sliver — the real figures
  // are in the centre + legend. Zero usage stays empty.
  const usedSliceFraction = !isUnlimitedStorage && storageLimitBytes
    ? Math.max(totalUsedBytes / storageLimitBytes, totalUsedBytes > 0 ? 0.05 : 0)
    : 0;
  const storageData = isUnlimitedStorage
    ? [{ name: 'Used', value: 1 }]
    : [{ name: 'Used', value: usedSliceFraction }, { name: 'Free', value: Math.max(1 - usedSliceFraction, 0.0001) }];

  return (
    <div>
      {/* Header */}
      <PageHeader
        title="Dashboard Overview"
      />

      {/* Stat Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        {[
          {
            label: 'Total Documents', value: stats.totalDocuments,
            icon: <FileOutlined style={{ fontSize: 20, color: '#1890ff' }} />, bg: '#e6f7ff',
            change: statChanges?.documents, changeNoun: 'documents uploaded',
            href: '/documents', tooltip: 'Click to view all documents',
          },
          {
            label: 'Active Users', value: stats.activeUsers,
            icon: <TeamOutlined style={{ fontSize: 20, color: '#52c41a' }} />, bg: '#f6ffed',
            change: statChanges?.users, changeNoun: 'users added',
            href: '/admin/users', tooltip: 'Click to view users in User Management',
          },
          {
            label: 'Pending Signatures', value: stats.pendingSignatures || 0,
            icon: <ClockCircleOutlined style={{ fontSize: 20, color: '#fa8c16' }} />, bg: '#fff7e6',
            change: null,
            href: '/signatures/requests', tooltip: 'Click to view pending signature requests',
          },
          {
            label: 'Total Expired', value: stats.expiredDocuments || 0,
            icon: <WarningOutlined style={{ fontSize: 20, color: '#ff4d4f' }} />, bg: '#fff2f0',
            change: null, isExpired: true,
            href: '/reports/expiry', tooltip: 'Click to view expired documents in the Expiry Report',
          },
        ].map((card) => {
          // statChanges entries are objects { change, curr, prev }; change===null
          // means "New" (nothing last week). Other cards pass change: null.
          const ch = card.change && typeof card.change === 'object' ? card.change : null;
          const isNew = !!ch && ch.change === null;            // last week 0, this week > 0
          const hasPct = !!ch && typeof ch.change === 'number'; // numeric percent
          const isPositive = hasPct ? ch.change >= 0 : isNew;
          const showArrow = hasPct || isNew;
          const changeColor = card.isExpired ? '#ff4d4f' : (isPositive ? '#52c41a' : '#ff4d4f');
          const changeText = card.isExpired
            ? ((stats.expiredDocuments || 0) > 0 ? 'Past expiry — needs renewal' : 'None')
            // When every item is new this week (curr === total), "+N new this
            // week" just repeats the big total above it, which reads as a
            // duplicated count. Show a non-numeric "All new this week" instead.
            // The partial case (some older items) keeps the "+N" delta, and
            // established orgs show a "% vs last week" — neither duplicates.
            : isNew ? (ch.curr >= card.value ? 'All new this week' : `+${ch.curr} new this week`)
            : hasPct ? `${ch.change >= 0 ? '+' : ''}${ch.change}% vs last week`
            : '';
          // Each stat card drills through to the section that shows the same
          // count in detail — Documents list, Users list, Signature Requests,
          // Expiry Report. Click target lives on the card config's `href`.
          const cardClickable = !!card.href;
          const cardInner = (
              <Card
                hoverable={cardClickable}
                onClick={cardClickable ? () => navigate(card.href) : undefined}
                style={{ borderRadius: 12, border: '1px solid var(--app-divider)', height: '100%', cursor: cardClickable ? 'pointer' : 'default' }}
                bodyStyle={{ padding: '20px 24px', height: '100%' }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                  <div style={{
                    width: 44, height: 44, borderRadius: 10, background: card.bg,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>
                    {card.icon}
                  </div>
                  <div>
                    <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: '#262626' }}>{card.value}</div>
                    <Text type="secondary" style={{ fontSize: 13 }}>{card.label}</Text>
                    <div style={{ marginTop: 2, minHeight: 18, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {changeText ? (
                        <Text style={{ color: changeColor, fontSize: 12, fontWeight: 600 }}>
                          {showArrow && <ArrowUpOutlined style={{ fontSize: 10, transform: isPositive ? 'none' : 'rotate(180deg)' }} />}{' '}
                          {changeText}
                        </Text>
                      ) : (
                        <Text type="secondary" style={{ fontSize: 12 }}>&nbsp;</Text>
                      )}
                      {cardClickable && (
                        <Text style={{ color: '#1890ff', fontSize: 12, fontWeight: 600 }}>
                          View details <RightOutlined style={{ fontSize: 9 }} />
                        </Text>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
          );
          return (
            <Col xs={24} sm={12} lg={6} key={card.label}>
              {/* Each card gets its OWN action-specific tooltip describing where
                  it navigates (card.tooltip) — so no two cards share the same
                  text. The inner week-over-week subtitle no longer has its own
                  nested tooltip, so exactly one tooltip shows per card with no
                  overlap. */}
              {cardClickable && card.tooltip
                ? <Tooltip title={card.tooltip}>{cardInner}</Tooltip>
                : cardInner}
            </Col>
          );
        })}
      </Row>

      {/* Row 2: Document Activity Chart + Storage Usage */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col xs={24} lg={15}>
          <Card style={{ borderRadius: 12 }} bodyStyle={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text strong style={{ fontSize: 16 }}>Document Activity</Text>
              <Select
                value={activityPeriod}
                onChange={setActivityPeriod}
                style={{ width: 130 }}
                size="small"
                options={[
                  { value: '7', label: 'Last 7 days' },
                  { value: '14', label: 'Last 14 days' },
                  { value: '30', label: 'Last 30 days' },
                ]}
              />
            </div>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={activityChart || []} margin={{ top: 5, right: 20, left: 10, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: '#8c8c8c' }}
                  label={{ value: 'Day', position: 'insideBottom', offset: -10, style: { fontSize: 13, fill: '#595959', fontWeight: 600 } }}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: '#8c8c8c' }}
                  allowDecimals={false}
                  label={{ value: 'Count', angle: -90, position: 'insideLeft', offset: 0, style: { fontSize: 13, fill: '#595959', fontWeight: 600 } }}
                />
                <RTooltip />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 12 }} />
                <Line type="monotone" dataKey="Views" stroke="#1890ff" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                <Line type="monotone" dataKey="Uploads" stroke="#fa8c16" strokeWidth={2} dot={{ r: 4 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
        </Col>

        <Col xs={24} lg={9}>
          <Card style={{ borderRadius: 12, height: '100%' }} bodyStyle={{ padding: '16px 20px' }}>
            <Text strong style={{ fontSize: 16, display: 'block', marginBottom: 8 }}>Storage Usage</Text>
            <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
              <div style={{ position: 'relative', width: 160, height: 160, flexShrink: 0 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={storageData} cx="50%" cy="50%" innerRadius={50} outerRadius={70} paddingAngle={2} dataKey="value">
                      <Cell fill="#1890ff" />
                      <Cell fill="#f0f0f0" />
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div style={{
                  position: 'absolute', top: '50%', left: '50%',
                  transform: 'translate(-50%, -50%)', textAlign: 'center',
                }}>
                  <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2, color: '#262626' }}>
                    {formatFileSize(totalUsedBytes)}
                  </div>
                  <div style={{ fontSize: 11, color: '#8c8c8c' }}>
                    of {isUnlimitedStorage ? '∞ Unlimited' : formatFileSize(storageLimitBytes)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <div style={{ width: 10, height: 10, borderRadius: '50%', background: '#1890ff' }} />
                    <Text style={{ fontSize: 13 }}>Used</Text>
                    <Text strong style={{ fontSize: 13, marginLeft: 'auto' }}>{formatFileSize(totalUsedBytes)}</Text>
                  </div>
                  {activeUsedBytes > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2, paddingLeft: 18 }}>
                      <Text type="secondary" style={{ fontSize: 11 }}>Active: {formatFileSize(activeUsedBytes)}</Text>
                    </div>
                  )}
                  {archivedUsedBytes > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2, paddingLeft: 18 }}>
                      <Text type="secondary" style={{ fontSize: 11 }}>Archived: {formatFileSize(archivedUsedBytes)}</Text>
                    </div>
                  )}
                  {otherUsedBytes > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, paddingLeft: 18 }}>
                      <Text type="secondary" style={{ fontSize: 11 }}>Other: {formatFileSize(otherUsedBytes)}</Text>
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--app-surface-subtle)' }} />
                    <Text style={{ fontSize: 13 }}>{isUnlimitedStorage ? 'Limit' : 'Free'}</Text>
                    <Text strong style={{ fontSize: 13, marginLeft: 'auto' }}>
                      {isUnlimitedStorage ? '∞ Unlimited' : formatFileSize(freeBytes)}
                    </Text>
                  </div>
                </div>
                <div style={{
                  background: 'var(--app-surface-subtle)', borderRadius: 8, padding: '10px 14px', marginTop: 4,
                }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Usage</Text>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                    <div style={{
                      flex: 1, height: 6, borderRadius: 3, background: 'var(--app-surface-subtle)', overflow: 'hidden',
                    }}>
                      <div style={{
                        // Unlimited → render a full green bar to signal "no
                        // quota to worry about" (matches StorageUsage page).
                        // Limited → actual used %, floored to 5% for any non-zero
                        // usage so a tiny amount still shows a visible slice.
                        width: isUnlimitedStorage
                          ? '100%'
                          : `${totalUsedBytes > 0 ? Math.max(Math.min(usedPctRaw, 100), 5) : 0}%`,
                        height: '100%',
                        borderRadius: 3,
                        background: isUnlimitedStorage ? '#52c41a' : '#1890ff',
                      }} />
                    </div>
                    <Text strong style={{ fontSize: 12, minWidth: 38 }}>
                      {isUnlimitedStorage ? '∞' : `${usedPct}%`}
                    </Text>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      {/* Row 3: Recent Uploads + Expiry Alerts */}
      <Row gutter={[16, 16]} style={{ marginBottom: 20, display: 'flex', flexWrap: 'wrap' }}>
        <Col xs={24} lg={14} style={{ display: 'flex', minWidth: 0 }}>
          <Card style={{ borderRadius: 12, flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }} bodyStyle={{ padding: 0, flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid var(--app-divider)' }}>
              <Text strong style={{ fontSize: 16 }}>Recent Uploads</Text>
              <Text style={{ color: '#1890ff', cursor: 'pointer', fontSize: 13 }} onClick={() => navigate('/documents')}>View All</Text>
            </div>
            {/* Header */}
            <div style={{ display: 'flex', minWidth: 0, padding: '10px 26px 10px 20px', borderBottom: '1px solid var(--app-divider)', background: 'var(--app-table-head-bg)' }}>
              <Text type="secondary" style={{ flex: 2, minWidth: 0, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Document Name</Text>
              <Text type="secondary" style={{ width: 70, flexShrink: 0, fontSize: 12, fontWeight: 600, textTransform: 'uppercase', textAlign: 'center' }}>Type</Text>
              <Text type="secondary" style={{ width: 140, flexShrink: 0, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Uploaded By</Text>
              <Text type="secondary" style={{ width: 150, flexShrink: 0, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Created At</Text>
            </div>
            <div style={{ flex: 1, minWidth: 0, maxHeight: 350, overflowY: 'auto', scrollbarGutter: 'stable', overflowX: 'hidden' }}>
              {(recentDocuments || []).length > 0 ? recentDocuments.map((doc, idx) => {
                const badge = fileTypeBadge(doc.fileType);
                const isLast = idx === recentDocuments.length - 1;
                return (
                  <div key={doc.id} style={{ display: 'flex', alignItems: 'center', minWidth: 0, padding: '10px 20px', borderBottom: isLast ? 'none' : '1px solid var(--app-divider)', cursor: 'pointer' }}
                    onClick={() => navigate(`/documents/${doc.id}`)}>
                    <div style={{ flex: 2, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, overflow: 'hidden' }}>
                      <span style={{ flexShrink: 0, display: 'inline-flex' }}>{fileTypeIcon(doc.fileType)}</span>
                      <Tooltip title={doc.title}>
                        <span style={{ fontSize: 13, flex: 1, minWidth: 0, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {doc.title}
                        </span>
                      </Tooltip>
                    </div>
                    <div style={{ width: 70, flexShrink: 0, textAlign: 'center' }}>
                      <span style={{ background: badge.color, color: '#fff', padding: '1px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700 }}>
                        {badge.label}
                      </span>
                    </div>
                    <Text type="secondary" style={{ width: 140, flexShrink: 0, fontSize: 13 }} ellipsis={{ tooltip: doc.uploader ? `${doc.uploader.firstName} ${doc.uploader.lastName || ''}`.trim() : '-' }}>
                      {doc.uploader ? `${doc.uploader.firstName} ${doc.uploader.lastName || ''}`.trim() : '-'}
                    </Text>
                    <Text type="secondary" style={{ width: 150, flexShrink: 0, fontSize: 13, whiteSpace: 'nowrap' }}>
                      {formatDateTime(doc.createdAt)}
                    </Text>
                  </div>
                );
              }) : (
                <div style={{ padding: 24, textAlign: 'center' }}>
                  <Text type="secondary">No documents uploaded yet.</Text>
                </div>
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={10} style={{ display: 'flex' }}>
          <Card style={{ borderRadius: 12, flex: 1, display: 'flex', flexDirection: 'column' }} bodyStyle={{ padding: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid var(--app-divider)' }}>
              <Text strong style={{ fontSize: 16 }}>Expiry Alerts</Text>
              <Text style={{ color: '#1890ff', cursor: 'pointer', fontSize: 13 }} onClick={() => navigate('/documents/expiring')}>View All</Text>
            </div>
            <div style={{ flex: 1, maxHeight: 350, overflowY: 'auto', scrollbarGutter: 'stable' }}>
              {(() => {
                // This card is the "Expiry Alerts" panel — only document
                // expiry items belong here. The `securityAlerts` feed mixes
                // failed_login / new_user / doc_expiring, so filter to keep
                // the section consistent with its title and View-All target.
                // Use the dedicated expiryAlerts list (every expiring doc) — not
                // the shared, top-5-sliced securityAlerts feed which dropped /
                // duplicated items. Falls back to the old filter for safety.
                const expiryItems = (expiryAlerts && expiryAlerts.length)
                  ? expiryAlerts
                  : (securityAlerts || []).filter((a) => a.type === 'doc_expiring');
                if (expiryItems.length === 0) {
                  return (
                    <div style={{ padding: 24, textAlign: 'center' }}>
                      <Text type="secondary">No expiring documents.</Text>
                    </div>
                  );
                }
                return expiryItems.map((alert, idx) => {
                  const config = alertConfig[alert.type] || alertConfig.doc_expiring;
                  const isLast = idx === expiryItems.length - 1;
                  // Click-through to the specific document (disambiguates docs
                  // that share the same name).
                  const docId = alert.documentId || alert.id;
                  return (
                    <div
                      key={alert.id}
                      onClick={() => docId && navigate(`/documents/${docId}`)}
                      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 20px', borderBottom: isLast ? 'none' : '1px solid var(--app-divider)', cursor: docId ? 'pointer' : 'default' }}
                    >
                      <div style={{
                        width: 36, height: 36, borderRadius: '50%', background: config.bg,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: config.color, fontSize: 16, flexShrink: 0,
                      }}>
                        {config.icon}
                      </div>
                      <div>
                        <Text strong style={{ fontSize: 13, display: 'block' }}>{alert.title}</Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>{buildExpiryDescription(alert)}</Text>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Row 4: Recent Activity */}
      <Card style={{ borderRadius: 12 }} bodyStyle={{ padding: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', borderBottom: '1px solid var(--app-divider)' }}>
          <Text strong style={{ fontSize: 16 }}>Recent Activity</Text>
          <Text style={{ color: '#1890ff', cursor: 'pointer', fontSize: 13 }} onClick={() => navigate('/reports/audit-logs')}>View All</Text>
        </div>
        {/* Header — proportional flex widths so extra horizontal space is
            distributed across the text columns instead of pooling into one
            column and leaving a visible gap. */}
        <div style={{ display: 'flex', padding: '10px 26px 10px 20px', borderBottom: '1px solid var(--app-divider)', background: 'var(--app-table-head-bg)', gap: 16 }}>
          <Text type="secondary" style={{ flex: '2 1 0', minWidth: 140, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>User Name</Text>
          <Text type="secondary" style={{ flex: '1 1 0', minWidth: 110, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Action</Text>
          <Text type="secondary" style={{ flex: '2 1 0', minWidth: 120, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Module</Text>
          <Text type="secondary" style={{ flex: '1 1 0', minWidth: 120, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>IP Address</Text>
          <Text type="secondary" style={{ flex: '2 1 0', minWidth: 160, fontSize: 12, fontWeight: 600, textTransform: 'uppercase' }}>Timestamp</Text>
        </div>
        <div style={{ maxHeight: 400, overflowY: 'auto', scrollbarGutter: 'stable' }}>
          {(recentActivity || []).length > 0 ? recentActivity.map((log, idx) => (
            <div key={log.id} style={{ display: 'flex', alignItems: 'center', padding: '10px 20px', borderBottom: idx === recentActivity.length - 1 ? 'none' : '1px solid var(--app-divider)', gap: 16 }}>
              <Text strong style={{ flex: '2 1 0', minWidth: 140, fontSize: 13 }} ellipsis={{ tooltip: log.user ? `${log.user.firstName} ${log.user.lastName || ''}`.trim() : 'System' }}>
                {log.user ? `${log.user.firstName} ${log.user.lastName || ''}`.trim() : 'System'}
              </Text>
              <div style={{ flex: '1 1 0', minWidth: 110, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Tag color="green" style={{ fontSize: 11, borderRadius: 4, margin: 0, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(log.action || '').toUpperCase()}</Tag>
              </div>
              <Text type="secondary" style={{ flex: '2 1 0', minWidth: 120, fontSize: 13 }} ellipsis>
                {entityTypeLabel(log.entityType, log.action)}
              </Text>
              <Text type="secondary" style={{ flex: '1 1 0', minWidth: 120, fontSize: 13, fontFamily: 'monospace' }}>
                {log.ipAddress || '-'}
              </Text>
              <Text type="secondary" style={{ flex: '2 1 0', minWidth: 160, fontSize: 13 }}>
                {log.createdAt ? formatDateTime(log.createdAt) : '-'}
              </Text>
            </div>
          )) : (
            <div style={{ padding: 24, textAlign: 'center' }}>
              <Text type="secondary">No recent activity.</Text>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};

export default AdminDashboard;
