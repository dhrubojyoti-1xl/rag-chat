import { useState, useEffect, useMemo } from 'react';
import {
  Card, Table, Tag, Button, Space, Modal, Form, Select,
  Typography, message, Alert, Tooltip, Input, Row, Col, Statistic,
} from 'antd';
import {
  ReloadOutlined, ClockCircleOutlined, CheckCircleOutlined,
  SearchOutlined, FilterOutlined, ClearOutlined,
  TeamOutlined, AppstoreOutlined, CloseCircleOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { usePlanOptions } from '../../hooks/usePlanOptions.js';
import PlanTag from '../../components/common/PlanTag.jsx';
import { formatDateTime } from '../../utils/helpers.js';

const { Text } = Typography;


const getDaysLeftColor = (days) => {
  if (days === null) return 'default';
  if (days <= 0)  return 'error';
  if (days <= 3)  return 'red';
  if (days <= 7)  return 'warning';
  return 'success';
};

const TrialManagement = () => {
  const [trials, setTrials]           = useState([]);
  const [loading, setLoading]         = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [convertModal, setConvertModal]   = useState(false);
  const [selectedOrg, setSelectedOrg]     = useState(null);
  const [form]                            = Form.useForm();
  // Real plan list so the plan filter includes plans created in Plan Management.
  const planOptions = usePlanOptions();
  // Convert-to-Paid never targets the Free tier.
  const paidPlanOptions = planOptions.filter((p) => p.key !== 'free');

  // ── Filters ──────────────────────────────────────────────────────────────────
  const [search, setSearch]             = useState('');
  const [filterPlan, setFilterPlan]     = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  // ── Pagination ────────────────────────────────────────────────────────────────
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10 });

  // ── Fetch ─────────────────────────────────────────────────────────────────────
  const fetchTrials = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getTrialOrgs();
      setTrials(res.data?.data || res.data || []);
    } catch {
      message.error('Unable to load trial organisations. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTrials(); }, []);

  // ── Filtered data ─────────────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trials.filter((t) => {
      if (q && !t.name?.toLowerCase().includes(q) && !t.slug?.toLowerCase().includes(q)) return false;
      if (filterPlan !== 'all' && t.subscriptionPlan !== filterPlan) return false;
      if (filterStatus === 'expired'  && !(t.daysLeft !== null && t.daysLeft <= 0)) return false;
      if (filterStatus === 'critical' && !(t.daysLeft !== null && t.daysLeft > 0 && t.daysLeft <= 3)) return false;
      if (filterStatus === 'warning'  && !(t.daysLeft !== null && t.daysLeft > 3 && t.daysLeft <= 7)) return false;
      if (filterStatus === 'healthy'  && !(t.daysLeft !== null && t.daysLeft > 7)) return false;
      return true;
    });
  }, [trials, search, filterPlan, filterStatus]);

  const hasActiveFilters = search || filterPlan !== 'all' || filterStatus !== 'all';

  const clearFilters = () => {
    setSearch('');
    setFilterPlan('all');
    setFilterStatus('all');
    setPagination(p => ({ ...p, current: 1 }));
  };

  // ── Stats ─────────────────────────────────────────────────────────────────────
  const totalTrials    = trials.length;
  const expiredCount   = trials.filter(t => t.daysLeft !== null && t.daysLeft <= 0).length;
  const criticalCount  = trials.filter(t => t.daysLeft !== null && t.daysLeft > 0 && t.daysLeft <= 3).length;
  const healthyCount   = trials.filter(t => t.daysLeft !== null && t.daysLeft > 7).length;

  // ── Actions ───────────────────────────────────────────────────────────────────
  const handleExtendTrial = async (orgId, days) => {
    setActionLoading(true);
    try {
      await superadminService.extendTrial(orgId, days);
      message.success(`Trial extended by ${days} days.`);
      fetchTrials();
    } catch {
      message.error('Unable to extend trial. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleConvertToPaid = async (values) => {
    setActionLoading(true);
    try {
      await superadminService.convertTrialToPaid(selectedOrg.id, values);
      message.success(`${selectedOrg.name} converted to paid successfully.`);
      setConvertModal(false);
      form.resetFields();
      fetchTrials();
    } catch {
      message.error('Unable to convert trial to paid. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const openConvert = (record) => {
    setSelectedOrg(record);
    form.setFieldsValue({ plan: record.subscriptionPlan || 'starter', billingCycle: 'monthly' });
    setConvertModal(true);
  };

  // ── Columns ───────────────────────────────────────────────────────────────────
  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, i) => {
        const offset = (pagination.current - 1) * pagination.pageSize;
        return <Text type="secondary">{offset + i + 1}</Text>;
      },
    },
    {
      title: 'Organisation',
      key: 'org',
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, record) => (
        <div>
          <Text strong>{record.name}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 11 }}>{record.slug}</Text>
        </div>
      ),
    },
    {
      title: 'Plan',
      dataIndex: 'subscriptionPlan',
      key: 'plan',
      filters: planOptions.map((p) => ({ text: p.name, value: p.key })),
      onFilter: (value, record) => record.subscriptionPlan === value,
      render: (plan) => (
        <PlanTag plan={plan}>
          {plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : 'N/A'}
        </PlanTag>
      ),
    },
    {
      title: 'Trial Ends At',
      dataIndex: 'trialEndsAt',
      key: 'trialEndsAt',
      sorter: (a, b) => new Date(a.trialEndsAt) - new Date(b.trialEndsAt),
      render: (date) =>
        date ? <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(date)}</span>
             : <Text type="secondary">—</Text>,
    },
    {
      title: 'Days Left',
      key: 'daysLeft',
      sorter: (a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999),
      render: (_, record) => {
        const days = record.daysLeft;
        if (days === null) return <Text type="secondary">—</Text>;
        return (
          <Tag color={getDaysLeftColor(days)} icon={<ClockCircleOutlined />}>
            {days <= 0 ? 'Expired' : `${days} day${days === 1 ? '' : 's'}`}
          </Tag>
        );
      },
    },
    {
      title: 'Users',
      key: 'users',
      align: 'center',
      sorter: (a, b) => (a._count?.users || 0) - (b._count?.users || 0),
      render: (_, record) => (
        <Tag icon={<TeamOutlined />}>{record._count?.users || 0}</Tag>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      fixed: 'right',
      width: 260,
      render: (_, record) => (
        <Space wrap size={4}>
          <Tooltip title="Extend by 7 days">
            <Button size="small" loading={actionLoading}
              onClick={() => handleExtendTrial(record.id, 7)}>+7d</Button>
          </Tooltip>
          <Tooltip title="Extend by 14 days">
            <Button size="small" loading={actionLoading}
              onClick={() => handleExtendTrial(record.id, 14)}>+14d</Button>
          </Tooltip>
          <Tooltip title="Extend by 30 days">
            <Button size="small" loading={actionLoading}
              onClick={() => handleExtendTrial(record.id, 30)}>+30d</Button>
          </Tooltip>
          <Tooltip title="Convert to paid plan">
            <Button size="small" type="primary" icon={<CheckCircleOutlined />}
              onClick={() => openConvert(record)}>Convert</Button>
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Trial Management"
        subtitle="Monitor and manage organisations on trial"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Trial Management' }]}
        extra={
          <Button icon={<ReloadOutlined />} onClick={fetchTrials} loading={loading}>
            Refresh
          </Button>
        }
      />

      {/* Expired alert */}
      {expiredCount > 0 && (
        <Alert
          type="error"
          showIcon
          message={`${expiredCount} trial${expiredCount > 1 ? 's have' : ' has'} expired`}
          description={
            trials.filter(t => t.daysLeft !== null && t.daysLeft <= 0).map(t => t.name).join(', ')
          }
          style={{ marginBottom: 16 }}
        />
      )}

      {/* Stats */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={12} sm={6}>
          <Card className="dark-stat-text stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Total Trials"
              value={totalTrials}
              valueStyle={{ color: '#1677ff' }}
              prefix={<AppstoreOutlined style={{ color: '#1677ff' }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="dark-stat-text stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Expired"
              value={expiredCount}
              valueStyle={{ color: '#ff4d4f' }}
              prefix={<CloseCircleOutlined style={{ color: '#ff4d4f' }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="dark-stat-text stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Expiring ≤ 3 Days"
              value={criticalCount}
              valueStyle={{ color: '#fa8c16' }}
              prefix={<ClockCircleOutlined style={{ color: '#fa8c16' }} />}
            />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="dark-stat-text stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Healthy"
              value={healthyCount}
              valueStyle={{ color: '#52c41a' }}
              prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />}
            />
          </Card>
        </Col>
      </Row>

      {/* Table Card */}
      <Card style={{ borderRadius: 12 }}>

        {/* Search & Filter Bar */}
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                prefix={<SearchOutlined />}
                placeholder="Search organisation..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPagination(p => ({ ...p, current: 1 })); }}
                allowClear
                style={{ width: 240 }}
              />
              <Select
                placeholder="All Plans"
                value={filterPlan === 'all' ? undefined : filterPlan}
                onChange={(v) => { setFilterPlan(v || 'all'); setPagination(p => ({ ...p, current: 1 })); }}
                style={{ width: 150 }}
                prefix={<FilterOutlined />}
                allowClear
              >
                {planOptions.map((p) => (
                  <Select.Option key={p.key} value={p.key}>
                    {p.name}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="All Status"
                value={filterStatus === 'all' ? undefined : filterStatus}
                onChange={(v) => { setFilterStatus(v || 'all'); setPagination(p => ({ ...p, current: 1 })); }}
                style={{ width: 160 }}
                allowClear
              >
                <Select.Option value="expired">Expired</Select.Option>
                <Select.Option value="critical">Critical (≤ 3 days)</Select.Option>
                <Select.Option value="warning">Warning (4–7 days)</Select.Option>
                <Select.Option value="healthy">Healthy (&gt; 7 days)</Select.Option>
              </Select>
              {hasActiveFilters && (
                <Button icon={<ClearOutlined />} onClick={clearFilters}>Clear Filters</Button>
              )}
            </Space>
          </Col>
          <Col>
            {hasActiveFilters && (
              <Text type="secondary" style={{ fontSize: 13 }}>
                {filtered.length} of {trials.length} organisations
              </Text>
            )}
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          showSorterTooltip={{ target: 'sorter-icon' }}
          loading={loading}
          scroll={{ x: 950 }}
          rowClassName={(record) => {
            if (record.daysLeft !== null && record.daysLeft <= 0) return 'row-danger';
            if (record.daysLeft !== null && record.daysLeft <= 3) return 'row-warning';
            return '';
          }}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: filtered.length,
            showSizeChanger: { showSearch: false },
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total, range) => `${range[0]}–${range[1]} of ${total} trial organisations`,
            onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
          }}
          locale={{
            emptyText: hasActiveFilters
              ? 'No organisations match your filters.'
              : 'No organisations currently on trial.',
          }}
        />
      </Card>

      {/* Convert to Paid Modal */}
      <Modal
        title={
          <Space>
            <CheckCircleOutlined style={{ color: '#52c41a' }} />
            Convert to Paid — {selectedOrg?.name}
          </Space>
        }
        open={convertModal}
        onCancel={() => { setConvertModal(false); form.resetFields(); }}
        footer={null}
        width={420}
      >
        <Form form={form} layout="vertical" onFinish={handleConvertToPaid} style={{ marginTop: 16 }}>
          <Form.Item
            name="plan"
            label="Select Plan"
            rules={[{ required: true, message: 'Please select a plan' }]}
          >
            <Select size="large">
              {paidPlanOptions.map((p) => (
                <Select.Option key={p.key} value={p.key} label={p.name}>
                  <PlanTag plan={p.key}>{p.name}</PlanTag>
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item name="billingCycle" label="Billing Cycle" initialValue="monthly">
            <Select size="large">
              <Select.Option value="monthly">Monthly</Select.Option>
              <Select.Option value="yearly">Yearly</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
              <Button onClick={() => { setConvertModal(false); form.resetFields(); }}>
                Cancel
              </Button>
              <Button type="primary" htmlType="submit" loading={actionLoading} icon={<CheckCircleOutlined />}>
                Activate Plan
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default TrialManagement;
