import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Statistic, Form, Switch, InputNumber, Button, Table, Tag,
  Typography, Divider, Space, Select, Popconfirm, message, Spin, Input,
} from 'antd';
import { GiftOutlined, ClockCircleOutlined, CheckCircleOutlined, StopOutlined } from '@ant-design/icons';
import { formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import {
  getPlatformReferrals, updateReferralConfig, voidReferral,
} from '../../services/referral.service.js';

const { Title, Text, Paragraph } = Typography;

// Quick-pick presets. The field itself accepts any 1–365 value — these are just
// the common choices so the usual cases are one click.
const PRESETS = [
  { label: '7d', days: 7 },
  { label: '15d', days: 15 },
  { label: '1 month', days: 30 },
  { label: '2 months', days: 60 },
  { label: '3 months', days: 90 },
];

const STATUS_TAG = {
  pending: <Tag color="gold">Pending</Tag>,
  rewarded: <Tag color="green">Rewarded</Tag>,
  void: <Tag>Void</Tag>,
};

const Referrals = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState({ stats: {}, referrals: [], config: {} });
  const [statusFilter, setStatusFilter] = useState('all');
  const [bonusDays, setBonusDays] = useState(30);

  const load = async (status = statusFilter) => {
    setLoading(true);
    try {
      const res = await getPlatformReferrals(status);
      const d = res.data?.data || {};
      setData(d);
      setBonusDays(d.config?.bonusDays ?? 30);
      form.setFieldsValue({
        enabled: !!d.config?.enabled,
        bonusDays: d.config?.bonusDays ?? 30,
        maxStackedDays: d.config?.maxStackedDays ?? 365,
      });
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load referrals'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (values) => {
    setSaving(true);
    try {
      await updateReferralConfig(values);
      message.success('Referral settings saved');
      await load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save referral settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleVoid = async (id, reason) => {
    try {
      await voidReferral(id, reason);
      message.success('Referral voided and bonus days clawed back');
      await load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to void referral'));
    }
  };

  const onFilter = (v) => { setStatusFilter(v); load(v); };

  const columns = [
    {
      title: 'Referrer',
      key: 'referrer',
      render: (_, r) => <Text strong>{r.referrer?.name || '—'}</Text>,
    },
    {
      title: 'Referred company',
      key: 'referred',
      render: (_, r) => r.referred?.name || '—',
    },
    {
      title: 'Code',
      dataIndex: 'code',
      key: 'code',
      render: (c) => <Text code>{c}</Text>,
    },
    {
      title: 'Signed up',
      dataIndex: 'signedUpAt',
      key: 'signedUpAt',
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(d)}</span>,
    },
    {
      title: 'Bonus',
      dataIndex: 'bonusDaysGranted',
      key: 'bonus',
      align: 'center',
      render: (n, r) => (r.status === 'rewarded' ? `${n} days` : <Text type="secondary">—</Text>),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (s) => STATUS_TAG[s] || <Tag>{s}</Tag>,
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, r) =>
        r.status === 'void' ? null : (
          <Popconfirm
            title="Void this referral?"
            description={
              r.status === 'rewarded'
                ? 'The granted bonus days will be removed from the referrer.'
                : 'This referral will never earn a bonus.'
            }
            okText="Void"
            okButtonProps={{ danger: true }}
            onConfirm={() => handleVoid(r.id, 'Voided by Master Admin')}
          >
            <Button size="small" danger icon={<StopOutlined />}>Void</Button>
          </Popconfirm>
        ),
    },
  ];

  if (loading && !data.referrals?.length) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }

  const s = data.stats || {};

  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>
        <GiftOutlined style={{ marginRight: 8 }} />Referrals
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        Company-to-company referral programme — an organisation that refers a new company earns
        bonus days on their trial / next renewal when the referred company activates.
      </Paragraph>

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col xs={12} md={6}>
          <Card
            className="stat-card stat-value-orange stat-icon-tile"
            style={{ borderRadius: 12, border: '1px solid var(--app-stat-border)', background: 'var(--app-stat-bg)' }}
          >
            <Statistic title="Pending" value={s.pending || 0} prefix={<ClockCircleOutlined style={{ color: '#faad14' }} />} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card
            className="stat-card stat-value-green stat-icon-tile"
            style={{ borderRadius: 12, border: '1px solid var(--app-stat-border)', background: 'var(--app-stat-bg)' }}
          >
            <Statistic title="Rewarded" value={s.rewarded || 0} prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card
            className="stat-card stat-value-blue stat-icon-tile"
            style={{ borderRadius: 12, border: '1px solid var(--app-stat-border)', background: 'var(--app-stat-bg)' }}
          >
            <Statistic title="Void" value={s.void || 0} prefix={<StopOutlined className="dark-only-icon" style={{ color: '#8c8c8c' }} />} />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card
            className="stat-card stat-value-purple stat-icon-tile"
            style={{ borderRadius: 12, border: '1px solid var(--app-stat-border)', background: 'var(--app-stat-bg)' }}
          >
            <Statistic title="Bonus days granted" value={s.bonusDaysGranted || 0} prefix={<GiftOutlined className="dark-only-icon" style={{ color: '#722ed1' }} />} />
          </Card>
        </Col>
      </Row>

      <Card title="Programme settings" style={{ marginBottom: 20 }}>
        <Form form={form} layout="vertical" onFinish={handleSave} requiredMark={false}>
          <Form.Item
            name="enabled"
            valuePropName="checked"
            label="Programme enabled"
            extra="When off, referral links still track sign-ups but no bonus is granted."
          >
            <Switch checkedChildren="ON" unCheckedChildren="OFF" />
          </Form.Item>

          <Divider orientation="left">Bonus for the referrer</Divider>

          <Form.Item
            name="bonusDays"
            label="Bonus days"
            rules={[{ required: true, message: 'Bonus days is required.' }]}
            extra="Awarded to the referrer when a company they referred pays and activates."
          >
            <InputNumber min={1} max={365} addonAfter="days" style={{ width: 180 }}
              onChange={(v) => setBonusDays(v || 0)} />
          </Form.Item>

          <Space wrap style={{ marginBottom: 16 }}>
            {PRESETS.map((p) => (
              <Button
                key={p.days}
                size="small"
                type={bonusDays === p.days ? 'primary' : 'default'}
                onClick={() => { form.setFieldsValue({ bonusDays: p.days }); setBonusDays(p.days); }}
              >
                {p.label}
              </Button>
            ))}
          </Space>

          <Form.Item
            name="maxStackedDays"
            label="Maximum stacked bonus days per organisation"
            rules={[{ required: true, message: 'A cap is required (use 0 for no cap).' }]}
            extra="Total days one organisation can ever earn from referrals. 0 = no cap. Stops a single org farming unlimited free time."
          >
            <InputNumber min={0} max={3650} addonAfter="days" style={{ width: 180 }} />
          </Form.Item>

          <Divider />
          <Space>
            <Button type="primary" htmlType="submit" loading={saving}>Save settings</Button>
            <Button onClick={() => load()} disabled={saving}>Reset</Button>
          </Space>
          <div style={{ marginTop: 12 }}>
            <Text type="secondary">
              Referrers earn <Text strong>{bonusDays || 0} bonus days</Text> when a referred company activates.
            </Text>
          </div>
        </Form>
      </Card>

      <Card
        title="All referrals"
        extra={
          <Select
            value={statusFilter}
            onChange={onFilter}
            style={{ width: 160 }}
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'pending', label: 'Pending' },
              { value: 'rewarded', label: 'Rewarded' },
              { value: 'void', label: 'Void' },
            ]}
          />
        }
      >
        <Table
          rowKey="id"
          columns={columns}
          dataSource={data.referrals || []}
          loading={loading}
          pagination={{ pageSize: 25, showSizeChanger: false }}
          locale={{ emptyText: 'No referrals yet — they appear here once a company signs up through another company’s referral link.' }}
          scroll={{ x: 'max-content' }}
        />
      </Card>
    </div>
  );
};

export default Referrals;
