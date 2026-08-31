import { useState, useEffect } from 'react';
import {
  Card,
  Row,
  Col,
  Statistic,
  Progress,
  Table,
  Tag,
  message,
  Spin,
  Typography,
  Space,
} from 'antd';
import {
  RiseOutlined,
  BankOutlined,
  TeamOutlined,
  ReloadOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { Button } from 'antd';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { getPlanHex } from '../../utils/planColors.js';
import PlanTag from '../../components/common/PlanTag.jsx';

const { Title, Text } = Typography;


// Plans are rendered in this fixed order (cheapest → most expensive). Without
// this, the backend's aggregation result order is non-deterministic and the
// list visibly shuffles every time the Refresh button is clicked.
const PLAN_ORDER = { free: 0, starter: 1, professional: 2, enterprise: 3 };
const sortByPlanOrder = (a, b) =>
  (PLAN_ORDER[a.plan] ?? 99) - (PLAN_ORDER[b.plan] ?? 99);

// Revenue is reported per currency (orgs pay in ₹, $, S$, £ …). Map each ISO
// currency to its display symbol; fall back to the raw code so a newly-added
// currency reads "XYZ 100" instead of silently rendering "$100".
const CURRENCY_SYMBOL = {
  USD: '$', INR: '₹', GBP: '£', EUR: '€', JPY: '¥',
  CAD: 'CA$', AUD: 'A$', AED: 'AED ', SGD: 'S$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', NZD: 'NZ$',
};
const currencySymbol = (c) => CURRENCY_SYMBOL[c] || `${c} `;
const formatMoney = (amount, currency) =>
  `${currencySymbol(currency)}${Number(amount || 0).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US')}`;

const RevenueDashboard = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getRevenueDashboard();
      setData(res.data?.data || res.data);
    } catch (err) {
      message.error('Unable to load revenue dashboard. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  if (loading && !data) {
    return (
      <div style={{ textAlign: 'center', marginTop: 80 }}>
        <Spin size="large" tip="Loading revenue data..." />
      </div>
    );
  }

  const totalOrgs = data?.totalOrgs || 0;
  // Revenue buckets, one per currency, already sorted largest-first by the API.
  const revenueRows = data?.revenueByCurrency || [];
  // Sort by predefined plan order so the list doesn't shuffle on each refresh.
  const planDist = [...(data?.planDistribution || [])].sort(sortByPlanOrder);

  const monthlySignupColumns = [
    { title: 'Month', dataIndex: 'month', key: 'month' },
    {
      title: 'New Organisations',
      dataIndex: 'count',
      key: 'count',
      // Plain count — a progress bar here is misleading (it implies progress
      // toward a target, but this is just a monthly total). See bug 0013887.
      render: (count) => <Text strong>{count}</Text>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Revenue Dashboard"
        subtitle="Platform revenue, subscriptions, and growth metrics"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Revenue Dashboard' }]}
        extra={
          <Button icon={<ReloadOutlined />} onClick={fetchData} loading={loading}>
            Refresh
          </Button>
        }
      />

      {/* KPI Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} lg={6}>
          <Card className="dark-stat-text stat-icon-tile-end">
            <Statistic
              title="Monthly Recurring Revenue"
              value={revenueRows[0] ? revenueRows[0].mrr : 0}
              valueStyle={{ color: '#52c41a' }}
              prefix={revenueRows[0] ? currencySymbol(revenueRows[0].currency) : '₹'}
              suffix={<WalletOutlined />}
            />
            {revenueRows.slice(1).map((r) => (
              <Text key={r.currency} style={{ display: 'block', color: '#52c41a', fontSize: 15, marginTop: 2 }}>
                {formatMoney(r.mrr, r.currency)}
              </Text>
            ))}
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card className="dark-stat-text stat-icon-tile-end">
            <Statistic
              title="Annual Recurring Revenue"
              value={revenueRows[0] ? revenueRows[0].arr : 0}
              valueStyle={{ color: '#1890ff' }}
              prefix={revenueRows[0] ? currencySymbol(revenueRows[0].currency) : '₹'}
              suffix={<RiseOutlined />}
            />
            {revenueRows.slice(1).map((r) => (
              <Text key={r.currency} style={{ display: 'block', color: '#1890ff', fontSize: 15, marginTop: 2 }}>
                {formatMoney(r.arr, r.currency)}
              </Text>
            ))}
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <Card className="dark-stat-text stat-icon-tile-end">
            <Statistic
              title="Paid Organisations"
              value={data?.paidOrgs || 0}
              valueStyle={{ color: '#722ed1' }}
              suffix={<BankOutlined />}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          {/* The only KPI here with no valueStyle, so its figure sat in the
              default text colour while MRR / ARR / Paid Orgs were green / blue
              / purple. Orange completes the set — applied via CSS rather than
              valueStyle so it stays dark-mode-only. */}
          <Card className="dark-stat-text stat-value-orange stat-icon-tile-end">
            <Statistic
              title="Total Organisations"
              value={totalOrgs}
              suffix={<TeamOutlined />}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        {/* Org Status Breakdown */}
        <Col xs={24} lg={12}>
          <Card title="Organisation Status Breakdown">
            {[
              { label: 'Paid (Active)', count: data?.paidOrgs || 0, color: '#52c41a' },
              { label: 'On Trial', count: data?.trialOrgs || 0, color: '#1890ff' },
              { label: 'Free Plan', count: data?.freeOrgs || 0, color: '#096dd9' },
              { label: 'Past Due / Cancelled', count: data?.pastDueOrgs || 0, color: '#fa8c16' },
              { label: 'Suspended', count: data?.suspendedOrgs || 0, color: '#ff4d4f' },
            ].map((item) => (
              <div key={item.label} style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text>{item.label}</Text>
                  <Text strong>{item.count}</Text>
                </div>
                <Progress
                  percent={totalOrgs > 0 ? Math.round((item.count / totalOrgs) * 100) : 0}
                  strokeColor={item.color}
                  size="small"
                />
              </div>
            ))}
          </Card>
        </Col>

        {/* Plan Distribution */}
        <Col xs={24} lg={12}>
          <Card title="Plan Distribution">
            {planDist.length === 0 ? (
              <Text type="secondary">No plan data available</Text>
            ) : (
              planDist.map((p) => (
                <div key={p.plan} style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Space>
                      <PlanTag plan={p.plan}>
                        {p.name || (p.plan ? p.plan.charAt(0).toUpperCase() + p.plan.slice(1) : 'Unknown')}
                      </PlanTag>
                    </Space>
                    <Text strong>{p.count} orgs</Text>
                  </div>
                  <Progress
                    percent={totalOrgs > 0 ? Math.round((p.count / totalOrgs) * 100) : 0}
                    strokeColor={getPlanHex(p.plan)}
                    size="small"
                  />
                </div>
              ))
            )}
          </Card>
        </Col>
      </Row>

      {/* Monthly Signups */}
      <Card title="Monthly New Organisations (Last 6 Months)">
        <Table
          columns={monthlySignupColumns}
          dataSource={data?.monthlySignups || []}
          rowKey="month"
          pagination={false}
          size="small"
          showSorterTooltip={{ target: 'sorter-icon' }}
        />
      </Card>
    </div>
  );
};

export default RevenueDashboard;
