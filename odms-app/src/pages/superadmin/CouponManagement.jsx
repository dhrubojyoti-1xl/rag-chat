import { useState, useEffect, useMemo } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Select, InputNumber,
  Switch, Tag, Space, Typography, Popconfirm, message, DatePicker, Tooltip,
  Row, Col, Statistic, Divider,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, TagOutlined,
  CopyOutlined, CheckCircleOutlined, StopOutlined, ReloadOutlined,
  SearchOutlined, FilterOutlined, ClearOutlined, GiftOutlined,
  ClockCircleOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import couponService from '../../services/coupon.service.js';
import { usePlanOptions } from '../../hooks/usePlanOptions.js';
import PlanTag from '../../components/common/PlanTag.jsx';
import PageHeader from '../../components/common/PageHeader.jsx';
import { formatDate } from '../../utils/helpers.js';

const { Text } = Typography;
const { Option } = Select;


const DISCOUNT_TYPE_LABELS = {
  percentage: (v) => `${v}% off`,
  fixed_inr:  (v) => `₹${v} off`,
  fixed_usd:  (v) => `$${v} off`,
};

const DISCOUNT_TYPE_COLORS = {
  percentage: 'purple',
  fixed_inr:  'orange',
  fixed_usd:  'cyan',
};

const CouponManagement = () => {
  const [coupons, setCoupons]         = useState([]);
  const [loading, setLoading]         = useState(true);
  const [modalOpen, setModalOpen]     = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [saving, setSaving]           = useState(false);
  const [form]                        = Form.useForm();
  // Real plan list (incl. plans created in Plan Management). Free is excluded
  // since coupons don't target the Free tier — preserves prior behaviour.
  const PLAN_OPTIONS = usePlanOptions({ includeFree: false }).map((p) => ({
    value: p.key,
    label: p.name,
  }));
  // key → display name, so the Plans column shows "Silver" not the raw key "sl".
  const planLabelMap = Object.fromEntries(PLAN_OPTIONS.map((o) => [o.value, o.label]));

  // ── Filters ──────────────────────────────────────────────────────────────────
  const [search, setSearch]               = useState('');
  const [filterStatus, setFilterStatus]   = useState('all');
  const [filterType, setFilterType]       = useState('all');
  const [filterPlan, setFilterPlan]       = useState('all');

  // ── Pagination ────────────────────────────────────────────────────────────────
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10 });

  // ── Fetch ─────────────────────────────────────────────────────────────────────
  const fetchCoupons = async () => {
    setLoading(true);
    try {
      const res = await couponService.getAllCoupons();
      setCoupons(res.data.data.coupons || []);
    } catch (err) {
      message.error(err?.response?.data?.message || err?.message || 'Failed to load coupons.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchCoupons(); }, []);

  // ── Filtered data (client-side) ───────────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return coupons.filter((c) => {
      if (q && !c.code.toLowerCase().includes(q) && !c.description?.toLowerCase().includes(q)) return false;
      if (filterStatus === 'active' && !c.isActive) return false;
      if (filterStatus === 'inactive' && c.isActive) return false;
      if (filterType !== 'all' && c.discountType !== filterType) return false;
      if (filterPlan !== 'all') {
        // "all plans" coupons have empty applicablePlans → show for any filter
        if (c.applicablePlans?.length > 0 && !c.applicablePlans.includes(filterPlan)) return false;
      }
      return true;
    });
  }, [coupons, search, filterStatus, filterType, filterPlan]);

  const hasActiveFilters = search || filterStatus !== 'all' || filterType !== 'all' || filterPlan !== 'all';

  const clearFilters = () => {
    setSearch('');
    setFilterStatus('all');
    setFilterType('all');
    setFilterPlan('all');
    setPagination(p => ({ ...p, current: 1 }));
  };

  // ── Stats ─────────────────────────────────────────────────────────────────────
  const totalCoupons    = coupons.length;
  const activeCoupons   = coupons.filter(c => c.isActive).length;
  const inactiveCoupons = coupons.filter(c => !c.isActive).length;
  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0);
  const expiredCoupons  = coupons.filter(c => c.validUntil && new Date(c.validUntil) < new Date()).length;

  // ── Modal helpers ─────────────────────────────────────────────────────────────
  const openCreate = () => {
    setEditingCoupon(null);
    form.resetFields();
    form.setFieldsValue({ isActive: true, discountType: 'percentage', applicablePlans: [] });
    setModalOpen(true);
  };

  const openEdit = (coupon) => {
    setEditingCoupon(coupon);
    form.setFieldsValue({
      code:            coupon.code,
      description:     coupon.description,
      discountType:    coupon.discountType,
      discountValue:   coupon.discountValue,
      maxUses:         coupon.maxUses,
      validFrom:       coupon.validFrom  ? dayjs(coupon.validFrom)  : null,
      validUntil:      coupon.validUntil ? dayjs(coupon.validUntil) : null,
      isActive:        coupon.isActive,
      applicablePlans: coupon.applicablePlans || [],
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);

      const payload = {
        ...values,
        validFrom:  values.validFrom  ? values.validFrom.toISOString()  : undefined,
        validUntil: values.validUntil ? values.validUntil.toISOString() : null,
        maxUses:    values.maxUses || null,
      };

      if (editingCoupon) {
        await couponService.updateCoupon(editingCoupon.code, payload);
        message.success('Coupon updated successfully.');
      } else {
        await couponService.createCoupon(payload);
        message.success('Coupon created successfully.');
      }

      setModalOpen(false);
      fetchCoupons();
    } catch (err) {
      if (err?.errorFields) return;
      message.error(err?.response?.data?.message || err?.message || 'Failed to save coupon.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (code) => {
    try {
      await couponService.deleteCoupon(code);
      message.success('Coupon deleted successfully.');
      fetchCoupons();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to delete coupon.');
    }
  };

  const handleToggleActive = async (coupon) => {
    try {
      await couponService.updateCoupon(coupon.code, { isActive: !coupon.isActive });
      message.success(`Coupon ${coupon.isActive ? 'deactivated' : 'activated'}`);
      fetchCoupons();
    } catch (err) {
      message.error('Unable to update coupon status. Please try again.');
    }
  };

  const copyCode = (code) => {
    navigator.clipboard.writeText(code);
    message.success('Coupon code copied to clipboard.');
  };

  // ── Columns ───────────────────────────────────────────────────────────────────
  const columns = [
    {
      title: 'Code',
      dataIndex: 'code',
      key: 'code',
      sorter: (a, b) => a.code.localeCompare(b.code),
      render: (code, record) => (
        <Space>
          <Tag
            color={record.isActive ? 'blue' : 'default'}
            style={{ fontFamily: 'monospace', fontSize: 13, cursor: 'pointer' }}
            onClick={() => copyCode(code)}
          >
            {code}
          </Tag>
          <Tooltip title="Copy code">
            <CopyOutlined
              style={{ color: '#888', cursor: 'pointer', fontSize: 12 }}
              onClick={() => copyCode(code)}
            />
          </Tooltip>
        </Space>
      ),
    },
    {
      title: 'Description',
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (v) => v || <Text type="secondary">—</Text>,
    },
    {
      title: 'Discount',
      key: 'discount',
      sorter: (a, b) => a.discountValue - b.discountValue,
      render: (_, record) => {
        const label = DISCOUNT_TYPE_LABELS[record.discountType]?.(record.discountValue) || `${record.discountValue}`;
        return <Tag color={DISCOUNT_TYPE_COLORS[record.discountType] || 'blue'}>{label}</Tag>;
      },
    },
    {
      title: 'Usage',
      key: 'usage',
      sorter: (a, b) => (a.usedCount || 0) - (b.usedCount || 0),
      render: (_, record) => (
        <Text>
          {record.usedCount}
          {record.maxUses !== null ? ` / ${record.maxUses}` : ' / ∞'}
        </Text>
      ),
    },
    {
      title: 'Valid Until',
      dataIndex: 'validUntil',
      key: 'validUntil',
      sorter: (a, b) => {
        if (!a.validUntil) return 1;
        if (!b.validUntil) return -1;
        return new Date(a.validUntil) - new Date(b.validUntil);
      },
      render: (v) => {
        if (!v) return <Tag color="green">No expiry</Tag>;
        const expired = new Date(v) < new Date();
        return (
          <Tag color={expired ? 'red' : 'default'}>
            {formatDate(v)}
            {expired && ' (Expired)'}
          </Tag>
        );
      },
    },
    {
      title: 'Plans',
      dataIndex: 'applicablePlans',
      key: 'applicablePlans',
      render: (plans) => {
        if (!plans?.length) return <Tag color="green">All Plans</Tag>;
        return plans.map(p => (
          <PlanTag key={p} plan={p} style={{ textTransform: 'capitalize' }}>{planLabelMap[p] || p}</PlanTag>
        ));
      },
    },
    {
      title: 'Status',
      dataIndex: 'isActive',
      key: 'isActive',
      sorter: (a, b) => Number(b.isActive) - Number(a.isActive),
      filters: [
        { text: 'Active', value: true },
        { text: 'Inactive', value: false },
      ],
      onFilter: (value, record) => record.isActive === value,
      render: (v) => (
        <Tag color={v ? 'success' : 'default'} icon={v ? <CheckCircleOutlined /> : <StopOutlined />}>
          {v ? 'Active' : 'Inactive'}
        </Tag>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      fixed: 'right',
      width: 120,
      render: (_, record) => (
        <Space>
          <Tooltip title="Edit">
            <Button icon={<EditOutlined />} size="small" onClick={() => openEdit(record)} />
          </Tooltip>
          <Tooltip title={record.isActive ? 'Deactivate' : 'Activate'}>
            <Button
              icon={record.isActive ? <StopOutlined /> : <CheckCircleOutlined />}
              size="small"
              type={record.isActive ? 'default' : 'primary'}
              onClick={() => handleToggleActive(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Delete this coupon?"
            description="This action cannot be undone."
            onConfirm={() => handleDelete(record.code)}
            okText="Delete"
            okButtonProps={{ danger: true }}
          >
            <Tooltip title="Delete">
              <Button icon={<DeleteOutlined />} size="small" danger />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Coupon Management"
        subtitle="Create and manage discount coupons for plan upgrades"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Coupon Management' }]}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            Create Coupon
          </Button>
        }
      />

      {/* Stats */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col flex="1 1 180px">
          <Card className="stat-card dark-stat-value-white stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic title="Total Coupons" value={totalCoupons} prefix={<TagOutlined />} />
          </Card>
        </Col>
        <Col flex="1 1 180px">
          <Card className="stat-card dark-stat-value-white stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Active Coupons"
              value={activeCoupons}
              valueStyle={{ color: '#52c41a' }}
              prefix={<CheckCircleOutlined className="dark-only-icon" />}
            />
          </Card>
        </Col>
        <Col flex="1 1 180px">
          <Card className="stat-card dark-stat-value-white stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Inactive Coupons"
              value={inactiveCoupons}
              valueStyle={{ color: inactiveCoupons > 0 ? '#8c8c8c' : undefined }}
              prefix={<StopOutlined className="dark-only-icon" />}
            />
          </Card>
        </Col>
        <Col flex="1 1 180px">
          <Card className="stat-card dark-stat-value-white stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Total Redemptions"
              value={totalRedemptions}
              prefix={<GiftOutlined className="dark-only-icon" />}
            />
          </Card>
        </Col>
        <Col flex="1 1 180px">
          <Card className="stat-card dark-stat-value-white stat-icon-tile" style={{ borderRadius: 10 }}>
            <Statistic
              title="Expired"
              value={expiredCoupons}
              valueStyle={{ color: expiredCoupons > 0 ? '#ff4d4f' : undefined }}
              prefix={<ClockCircleOutlined className="dark-only-icon" />}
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
                placeholder="Search by code or description..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPagination(p => ({ ...p, current: 1 })); }}
                allowClear
                style={{ width: 260 }}
              />
              <Select
                value={filterStatus}
                onChange={(v) => { setFilterStatus(v); setPagination(p => ({ ...p, current: 1 })); }}
                style={{ width: 140 }}
                prefix={<FilterOutlined />}
              >
                <Option value="all">All Status</Option>
                <Option value="active">Active</Option>
                <Option value="inactive">Inactive</Option>
              </Select>
              <Select
                value={filterType}
                onChange={(v) => { setFilterType(v); setPagination(p => ({ ...p, current: 1 })); }}
                style={{ width: 170 }}
              >
                <Option value="all">All Discount Types</Option>
                <Option value="percentage">Percentage (%)</Option>
                <Option value="fixed_inr">Fixed INR (₹)</Option>
                <Option value="fixed_usd">Fixed USD ($)</Option>
              </Select>
              <Select
                value={filterPlan}
                onChange={(v) => { setFilterPlan(v); setPagination(p => ({ ...p, current: 1 })); }}
                style={{ width: 150 }}
              >
                <Option value="all">All Plans</Option>
                {PLAN_OPTIONS.map(p => (
                  <Option key={p.value} value={p.value}>{p.label}</Option>
                ))}
              </Select>
              {hasActiveFilters && (
                <Button icon={<ClearOutlined />} onClick={clearFilters}>
                  Clear Filters
                </Button>
              )}
            </Space>
          </Col>
          <Col>
            <Space>
              {hasActiveFilters && (
                <Text type="secondary" style={{ fontSize: 13 }}>
                  {filtered.length} of {coupons.length} coupons
                </Text>
              )}
              <Button icon={<ReloadOutlined />} onClick={fetchCoupons} loading={loading}>
                Refresh
              </Button>
            </Space>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          scroll={{ x: 950 }}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: filtered.length,
            showSizeChanger: { showSearch: false },
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total, range) => `${range[0]}–${range[1]} of ${total} coupons`,
            onChange: (page, pageSize) => setPagination({ current: page, pageSize }),
          }}
          locale={{ emptyText: hasActiveFilters ? 'No coupons match your filters.' : 'No coupons created yet.' }}
        />
      </Card>

      {/* Create / Edit Modal */}
      <Modal
        title={editingCoupon ? `Edit Coupon — ${editingCoupon.code}` : 'Create New Coupon'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        okText={editingCoupon ? 'Save Changes' : 'Create Coupon'}
        confirmLoading={saving}
        width={580}
        destroyOnClose
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Row gutter={16}>
            <Col span={14}>
              <Form.Item
                label="Coupon Code"
                name="code"
                // Optional by design: a blank code is valid — the backend
                // (createCoupon) auto-generates one. This matches the tooltip.
                tooltip="Leave blank to auto-generate"
              >
                <Input
                  placeholder="e.g. SAVE20"
                  style={{ textTransform: 'uppercase', fontFamily: 'monospace' }}
                  disabled={!!editingCoupon}
                  onChange={e => form.setFieldValue('code', e.target.value.toUpperCase())}
                />
              </Form.Item>
            </Col>
            <Col span={10}>
              <Form.Item label="Status" name="isActive" valuePropName="checked">
                <Switch checkedChildren="Active" unCheckedChildren="Inactive" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Description" name="description">
            <Input placeholder="e.g. Launch discount for early adopters" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Discount Type" name="discountType" rules={[{ required: true }]}>
                <Select>
                  <Option value="percentage">Percentage (%)</Option>
                  <Option value="fixed_inr">Fixed Amount (₹ INR)</Option>
                  <Option value="fixed_usd">Fixed Amount ($ USD)</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Discount Value" name="discountValue" rules={[{ required: true, message: 'Enter discount value' }]}>
                <InputNumber style={{ width: '100%' }} min={0.01} precision={2} placeholder="e.g. 20" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Max Uses" name="maxUses" tooltip="Leave blank for unlimited uses">
                <InputNumber style={{ width: '100%' }} min={1} placeholder="Unlimited" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Applicable Plans" name="applicablePlans" tooltip="Leave blank for all plans">
                <Select mode="multiple" placeholder="All plans">
                  {PLAN_OPTIONS.map(p => (
                    <Option key={p.value} value={p.value}>{p.label}</Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Divider style={{ margin: '8px 0 16px' }} />

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Valid From" name="validFrom">
                <DatePicker style={{ width: '100%' }} showTime format="YYYY-MM-DD HH:mm" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Valid Until"
                name="validUntil"
                dependencies={['validFrom']}
                tooltip="Leave blank for no expiry"
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const from = getFieldValue('validFrom');
                      if (!value || !from || value.isAfter(from)) return Promise.resolve();
                      return Promise.reject(new Error('Valid Until must be after Valid From.'));
                    },
                  }),
                ]}
              >
                <DatePicker
                  style={{ width: '100%' }}
                  showTime
                  format="YYYY-MM-DD HH:mm"
                  disabledDate={(current) => {
                    const from = form.getFieldValue('validFrom');
                    return !!from && !!current && current.isBefore(from, 'day');
                  }}
                />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Modal>
    </div>
  );
};

export default CouponManagement;
