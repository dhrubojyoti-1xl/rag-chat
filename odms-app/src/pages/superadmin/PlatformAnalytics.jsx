import { useState, useEffect } from 'react';
import {
  Card,
  Row,
  Col,
  Statistic,
  Table,
  Tag,
  Typography,
  Spin,
  Alert,
} from 'antd';
import {
  BankOutlined,
  TeamOutlined,
  FileOutlined,
  CloudOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import dashboardService from '../../services/dashboard.service.js';
import PlanTag from '../../components/common/PlanTag.jsx';
import { formatFileSize, formatDate } from '../../utils/helpers.js';

const { Text } = Typography;


const orgColumns = [
  {
    title: 'Sr. No.',
    key: 'srNo',
    width: 70,
    align: 'center',
    // This table is not paginated (shows the 10 most recent), so a simple
    // 1-based row index is the serial number.
    render: (_, __, index) => <Text strong>{index + 1}</Text>,
  },
  {
    title: 'Organisation Name',
    dataIndex: 'name',
    key: 'name',
    ellipsis: true,
    render: (name) => name || '-',
  },
  {
    title: 'Slug',
    dataIndex: 'slug',
    key: 'slug',
    width: 150,
    // Text code passes children through to a <code> tag. If the backend
    // returned no slug (undefined) React would warn but the Cell2 render
    // still succeeded; the crash was elsewhere, but this makes the column
    // more forgiving either way.
    render: (slug) => <Text code>{slug || '-'}</Text>,
  },
  {
    title: 'Status',
    dataIndex: 'isActive',
    key: 'isActive',
    width: 100,
    // Filters intentionally removed: this table only shows the 10 most
    // recent orgs. Filtering that limited slice created a confusing
    // mismatch — the card said "1 inactive" (counted org-wide), but if
    // the inactive org fell outside the recent 10 the filter matched
    // nothing and looked like a data bug. For real filtering, use the
    // "View All" link (goes to the full Organisations page).
    render: (isActive) => (
      <Tag color={isActive ? 'success' : 'error'}>
        {isActive ? 'Active' : 'Inactive'}
      </Tag>
    ),
  },
  {
    title: 'Plan',
    dataIndex: 'subscriptionPlan',
    key: 'subscriptionPlan',
    width: 100,
    // Same reasoning as Status — no per-column filter on a "recent 10"
    // slice. Use "View All" for filtering across every organisation.
    // Crash source: if `plan` was ever a non-string (e.g. an object shape
    // from a schema drift or a null from a legacy row), `plan.charAt` blew
    // up inside <Cell2>, which is what the tester screenshotted. Coerce
    // and typeof-guard so a bad value falls back to "N/A" instead.
    render: (plan) => {
      const key = typeof plan === 'string' ? plan : '';
      const label = key
        ? key.charAt(0).toUpperCase() + key.slice(1)
        : 'N/A';
      return <PlanTag plan={key || undefined}>{label}</PlanTag>;
    },
  },
  {
    title: 'Users',
    key: 'users',
    width: 80,
    align: 'center',
    render: (_, record) => record?._count?.users ?? 0,
  },
  {
    title: 'Documents',
    key: 'documents',
    width: 100,
    align: 'center',
    render: (_, record) => record?._count?.documents ?? 0,
  },
  {
    title: 'Created At',
    dataIndex: 'createdAt',
    key: 'createdAt',
    width: 120,
    render: (date) => formatDate(date),
  },
];

const PlatformAnalytics = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  // Per-column filtering was removed from this "recent 10" table — filter
  // dropdowns on a truncated slice created a card-vs-table mismatch (see
  // the Status column comment above). The full Organisations page has
  // proper filtering across every row. usePlanOptions was previously used
  // to populate a Plan filter list; no longer needed here.

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        setLoading(true);
        setError(null);
        const response = await dashboardService.getPlatformDashboard();
        setDashboardData(response.data.data);
      } catch (err) {
        setError(
          err.response?.data?.message || 'Failed to load platform analytics'
        );
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
  }, []);

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Platform Analytics"
          subtitle="Cross-organisation metrics and platform health"
          breadcrumbs={[
            { label: 'Super Admin' },
            { label: 'Platform Analytics' },
          ]}
        />
        <div style={{ textAlign: 'center', padding: '80px 0' }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader
          title="Platform Analytics"
          subtitle="Cross-organisation metrics and platform health"
          breadcrumbs={[
            { label: 'Super Admin' },
            { label: 'Platform Analytics' },
          ]}
        />
        <Alert
          message="Error"
          description={error}
          type="error"
          showIcon
        />
      </div>
    );
  }

  // Defensive destructure — a partial API response (missing `stats` or
  // `recentOrganizations`) previously crashed the whole page via
  // `stats.totalOrganizations` reads. Default both so the render survives.
  const stats = dashboardData?.stats || {};
  const recentOrganizations = Array.isArray(dashboardData?.recentOrganizations)
    ? dashboardData.recentOrganizations
    : [];

  return (
    <div>
      <PageHeader
        title="Platform Analytics"
        subtitle="Cross-organisation metrics and platform health"
        breadcrumbs={[
          { label: 'Super Admin' },
          { label: 'Platform Analytics' },
        ]}
      />

      {/* Platform Stat Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card className="analytics-stat dark-stat-text" style={{ height: '100%' }}>
            <Statistic
              title="Total Organisations"
              value={stats.totalOrganizations}
              prefix={<BankOutlined />}
              valueStyle={{ color: '#1677ff' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {stats.activeOrganizations} active / {stats.inactiveOrganizations} inactive
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card className="analytics-stat dark-stat-text" style={{ height: '100%' }}>
            <Statistic
              title="Total Users"
              value={stats.totalUsers}
              prefix={<TeamOutlined />}
              valueStyle={{ color: '#52c41a' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Across all organisations
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card className="analytics-stat dark-stat-text" style={{ height: '100%' }}>
            <Statistic
              title="Total Documents"
              value={stats.totalDocuments}
              prefix={<FileOutlined />}
              valueStyle={{ color: '#722ed1' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Across all organisations
            </Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card className="analytics-stat dark-stat-text" style={{ height: '100%' }}>
            <Statistic
              title="Storage Used"
              value={formatFileSize(stats.totalStorageUsed)}
              prefix={<CloudOutlined />}
              valueStyle={{ color: '#fa8c16' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Total platform storage
            </Text>
          </Card>
        </Col>
      </Row>

      {/* Recent Organizations — shows the 10 latest orgs only. The "Total
          Organisations" stat above counts all orgs in the platform, which is
          why this list can be shorter than that number. Clarify with a count
          in the title and a View All link. */}
      <Card
        title={
          <span>
            Recent Organisations
            <Text type="secondary" style={{ fontSize: 12, fontWeight: 400, marginLeft: 8 }}>
              (showing the {recentOrganizations?.length || 0} most recent of {stats.totalOrganizations})
            </Text>
          </span>
        }
        size="small"
        extra={
          <Text
            style={{ color: '#1890ff', cursor: 'pointer', fontSize: 13 }}
            onClick={() => navigate('/superadmin/organizations')}
          >
            View All <RightOutlined style={{ fontSize: 10 }} />
          </Text>
        }
      >
        <Table
          columns={orgColumns}
          dataSource={recentOrganizations}
          rowKey="id"
          pagination={false}
          size="small"
          showSorterTooltip={{ target: 'sorter-icon' }}
          scroll={{ y: 350 }}
          locale={{ emptyText: 'No organisations found.' }}
        />
      </Card>
    </div>
  );
};

export default PlatformAnalytics;
