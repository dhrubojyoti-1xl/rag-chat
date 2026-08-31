import { useState, useEffect, useCallback } from 'react';
import { formatDate } from '../../utils/helpers.js';
import {
  Card,
  Table,
  Tag,
  Button,
  Input,
  Select,
  Space,
  Modal,
  Form,
  Typography,
  message,
  Row,
  Col,
  Tooltip,
  Descriptions,
} from 'antd';
import {
  ReloadOutlined,
  EditOutlined,
  EyeOutlined,
  SearchOutlined,
  ClearOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { usePlanOptions } from '../../hooks/usePlanOptions.js';
import PlanTag from '../../components/common/PlanTag.jsx';
import { getErrorMessage } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Text } = Typography;

const STATUS_COLORS = {
  active: 'success',
  trial: 'processing',
  past_due: 'warning',
  suspended: 'error',
  cancelled: 'default',
  pending_payment: 'warning',
};

const Subscriptions = () => {
  const [subs, setSubs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  // Payment ID column is hidden until at least one org has a REAL gateway
  // payment (demo checkouts don't count) — avoids a column full of dashes.
  const [hasPayments, setHasPayments] = useState(false);
  const [changePlanModal, setChangePlanModal] = useState(false);
  const [viewModal, setViewModal] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  // Real plan list (incl. plans created in Plan Management) so the
  // "Filter by Plan" dropdown isn't a stale hardcoded set.
  const planOptions = usePlanOptions();
  const [form] = Form.useForm();

  const fetchSubs = useCallback(
    async (page = 1, limit = 20) => {
      setLoading(true);
      try {
        const params = { page, limit };
        if (search.trim()) params.search = search.trim();
        if (planFilter) params.plan = planFilter;
        if (statusFilter) params.status = statusFilter;
        const res = await superadminService.getAllSubscriptions(params);
        const d = res.data?.data || res.data;
        setSubs(d.data || []);
        setHasPayments(!!d.hasPayments);
        setPagination({
          current: d.pagination?.page || page,
          pageSize: d.pagination?.limit || limit,
          total: d.pagination?.total || 0,
        });
      } catch {
        message.error('Unable to load subscriptions. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [search, planFilter, statusFilter]
  );

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(search || planFilter || statusFilter);

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setSearch('');
    setPlanFilter('');
    setStatusFilter('');
  };

  useEffect(() => {
    fetchSubs();
  }, [fetchSubs]);

  const handleChangePlan = (record) => {
    // Defence-in-depth: the Edit button is disabled for suspended orgs, but
    // guard here too (and the API also rejects it server-side).
    if (record.isActive === false) {
      message.warning(
        'This organisation is suspended. Reactivate it before changing its plan.',
      );
      return;
    }
    setSelectedOrg(record);
    form.setFieldsValue({
      plan: record.subscriptionPlan,
      billingCycle: record.billingCycle,
    });
    setChangePlanModal(true);
  };

  const handleActivatePlan = async (values) => {
    setActionLoading(true);
    try {
      await superadminService.manuallyActivatePlan(selectedOrg.id, values);
      message.success(`Plan updated for ${selectedOrg.name}`);
      setChangePlanModal(false);
      form.resetFields();
      fetchSubs(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, 'Unable to update plan. Please try again.'));
    } finally {
      setActionLoading(false);
    }
  };

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, i) => (
        <Text strong>{(pagination.current - 1) * pagination.pageSize + i + 1}</Text>
      ),
    },
    {
      title: 'Organisation',
      key: 'org',
      render: (_, record) => (
        <div>
          <Text strong>{record.name}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 11 }}>
            {record.slug}
          </Text>
        </div>
      ),
    },
    {
      title: 'Email ID',
      dataIndex: 'email',
      key: 'email',
    },
    {
      title: 'Plan',
      dataIndex: 'subscriptionPlan',
      key: 'plan',
      filters: planOptions.map((p) => ({ text: p.name, value: p.key })),
      // Apply only when the user clicks Apply — not when the dropdown is closed
      // by clicking outside (antd defaults filterOnClose to true). Bug 0013912.
      filterOnClose: false,
      onFilter: (value, record) => record.subscriptionPlan === value,
      render: (plan) => (
        <PlanTag plan={plan}>
          {plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : 'N/A'}
        </PlanTag>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'subscriptionStatus',
      key: 'status',
      filters: [
        { text: 'Active', value: 'active' },
        { text: 'Trial', value: 'trial' },
        { text: 'Past Due', value: 'past_due' },
        { text: 'Suspended', value: 'suspended' },
        { text: 'Cancelled', value: 'cancelled' },
        { text: 'Pending Payment', value: 'pending_payment' },
      ],
      // Apply only on Apply click, not on outside-click close (bug 0013912).
      filterOnClose: false,
      // A suspended org (organization.isActive === false) is shown as
      // "Suspended" regardless of its stored subscriptionStatus, and only
      // matches the "Suspended" filter bucket — mirrors the All Users page.
      onFilter: (value, record) => {
        if (value === 'suspended') {
          return record.isActive === false || record.subscriptionStatus === 'suspended';
        }
        if (record.isActive === false) return false;
        return record.subscriptionStatus === value;
      },
      render: (status, record) => {
        if (record.isActive === false) {
          return <Tag color="error">Suspended</Tag>;
        }
        return (
          <Tag color={STATUS_COLORS[status] || 'default'}>
            {status ? status.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'N/A'}
          </Tag>
        );
      },
    },
    {
      title: 'Billing Cycle',
      dataIndex: 'billingCycle',
      key: 'billing',
      render: (cycle) =>
        cycle ? cycle.charAt(0).toUpperCase() + cycle.slice(1) : <Text type="secondary">—</Text>,
    },
    {
      title: 'Trial Ends',
      dataIndex: 'trialEndsAt',
      key: 'trial',
      render: (date) =>
        date ? formatDateTime(date) : <Text type="secondary">—</Text>,
    },
    {
      title: 'Users',
      key: 'users',
      align: 'center',
      render: (_, record) => record._count?.users || 0,
    },
    {
      title: 'Payment ID',
      dataIndex: 'razorpayPaymentId',
      key: 'paymentId',
      render: (id) =>
        id ? (
          <Text copyable style={{ fontSize: 11 }}>
            {id}
          </Text>
        ) : (
          <Tooltip title="No gateway payment recorded — this plan was activated by an admin or is on a trial/free tier, so there is no Razorpay/Stripe transaction ID.">
            <Text type="secondary" style={{ cursor: 'help' }}>—</Text>
          </Tooltip>
        ),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 120,
      render: (_, record) => (
        // Same action buttons for every row regardless of subscription status —
        // View opens the read-only details modal, Edit opens the
        // "Edit/Change Plan" form (which also activates trial subscriptions).
        <Space>
          <Tooltip title="View Details">
            <Button
              size="small"
              icon={<EyeOutlined />}
              onClick={() => {
                setSelectedOrg(record);
                setViewModal(true);
              }}
            />
          </Tooltip>
          <Tooltip
            title={
              record.isActive === false
                ? 'Organisation is suspended — reactivate it before changing the plan'
                : 'Edit/Change Plan'
            }
          >
            <Button
              size="small"
              icon={<EditOutlined />}
              disabled={record.isActive === false}
              onClick={() => handleChangePlan(record)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Subscriptions"
        subtitle="Manage all organisation subscriptions"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Subscriptions' }]}
      />

      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by organisation or Email ID"
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onPressEnter={() => fetchSubs()}
                style={{ width: 280 }}
                allowClear
              />
              <Select
                placeholder="Plan"
                value={planFilter || undefined}
                onChange={(val) => setPlanFilter(val || '')}
                style={{ width: 160 }}
                allowClear
                showSearch
                optionFilterProp="children"
              >
                {planOptions.map((p) => (
                  <Select.Option key={p.key} value={p.key}>
                    {p.name}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Status"
                value={statusFilter || undefined}
                onChange={(val) => setStatusFilter(val || '')}
                style={{ width: 180 }}
                allowClear
              >
                <Select.Option value="active">Active</Select.Option>
                <Select.Option value="trial">Trial</Select.Option>
                <Select.Option value="past_due">Past Due</Select.Option>
                <Select.Option value="suspended">Suspended</Select.Option>
                <Select.Option value="cancelled">Cancelled</Select.Option>
              </Select>
              <Button
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={() => fetchSubs()}
              >
                Refresh
              </Button>
              <Button
                icon={<ClearOutlined />}
                onClick={clearFilters}
                disabled={!hasActiveFilters}
              >
                Clear Filters
              </Button>
            </Space>
          </Col>
        </Row>

        <Table
          columns={columns.filter((c) => c.key !== 'paymentId' || hasPayments)}
          dataSource={subs}
          rowKey="id"
          showSorterTooltip={{ target: 'sorter-icon' }}
          loading={loading}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} subscriptions`,
            onChange: (page, pageSize) => fetchSubs(page, pageSize),
          }}
          scroll={{ x: 1200 }}
        />
      </Card>

      {/* Change Plan Modal */}
      <Modal
        title={`Edit/Change Plan — ${selectedOrg?.name}`}
        open={changePlanModal}
        onCancel={() => {
          setChangePlanModal(false);
          form.resetFields();
        }}
        footer={null}
        width={420}
      >
        <Form form={form} layout="vertical" onFinish={handleActivatePlan}>
          <Form.Item
            name="plan"
            label="Select Plan"
            rules={[{ required: true, message: 'Please select a plan' }]}
          >
            <Select showSearch optionFilterProp="label">
              {planOptions.map((p) => (
                <Select.Option key={p.key} value={p.key} label={p.name}>
                  <PlanTag plan={p.key}>{p.name}</PlanTag>
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item name="billingCycle" label="Billing Cycle" initialValue="monthly">
            <Select>
              <Select.Option value="monthly">Monthly</Select.Option>
              <Select.Option value="yearly">Yearly</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={actionLoading}>
                Activate Plan
              </Button>
              <Button onClick={() => setChangePlanModal(false)}>Cancel</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* View Details Modal — read-only, shown for Active subscriptions */}
      <Modal
        title={`Subscription Details — ${selectedOrg?.name || ''}`}
        open={viewModal}
        onCancel={() => setViewModal(false)}
        footer={[
          <Button key="close" onClick={() => setViewModal(false)}>
            Close
          </Button>,
        ]}
        width={520}
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        {selectedOrg && (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Organisation">{selectedOrg.name}</Descriptions.Item>
            <Descriptions.Item label="Slug">{selectedOrg.slug}</Descriptions.Item>
            <Descriptions.Item label="Email ID">{selectedOrg.email || '—'}</Descriptions.Item>
            <Descriptions.Item label="Plan">
              <PlanTag plan={selectedOrg.subscriptionPlan}>
                {selectedOrg.subscriptionPlan
                  ? selectedOrg.subscriptionPlan.charAt(0).toUpperCase() +
                    selectedOrg.subscriptionPlan.slice(1)
                  : 'N/A'}
              </PlanTag>
            </Descriptions.Item>
            <Descriptions.Item label="Status">
              {/* Mirror the table: a suspended org (isActive === false) is shown
                  as "Suspended" regardless of its stored subscriptionStatus, so
                  the modal and the table never disagree (bug 0013903). */}
              {selectedOrg.isActive === false ? (
                <Tag color="error">Suspended</Tag>
              ) : (
                <Tag color={STATUS_COLORS[selectedOrg.subscriptionStatus] || 'default'}>
                  {selectedOrg.subscriptionStatus
                    ? selectedOrg.subscriptionStatus
                        .replace('_', ' ')
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                    : 'N/A'}
                </Tag>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="Billing Cycle">
              {selectedOrg.billingCycle
                ? selectedOrg.billingCycle.charAt(0).toUpperCase() +
                  selectedOrg.billingCycle.slice(1)
                : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Current Period">
              {selectedOrg.currentPeriodStart || selectedOrg.currentPeriodEnd
                ? `${selectedOrg.currentPeriodStart ? formatDate(selectedOrg.currentPeriodStart) : '—'} → ${selectedOrg.currentPeriodEnd ? formatDate(selectedOrg.currentPeriodEnd) : '—'}`
                : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Trial Ends">
              {selectedOrg.trialEndsAt
                ? formatDateTime(selectedOrg.trialEndsAt)
                : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Users">{selectedOrg._count?.users || 0}</Descriptions.Item>
            <Descriptions.Item label="Payment ID">
              {selectedOrg.razorpayPaymentId || '—'}
            </Descriptions.Item>
          </Descriptions>
        )}
      </Modal>
    </div>
  );
};

export default Subscriptions;
