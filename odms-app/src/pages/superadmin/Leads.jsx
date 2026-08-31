import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Statistic, Table, Tag, Select, Input, Button, Space, Typography,
  Tabs, Modal, Form, Switch, Popconfirm, message, Tooltip, Alert, Empty,
} from 'antd';
import {
  ContactsOutlined, ApiOutlined, CopyOutlined, PlusOutlined, DeleteOutlined,
  ReloadOutlined, GlobalOutlined, GoogleOutlined, FacebookOutlined, NodeIndexOutlined,
  UserAddOutlined, SolutionOutlined, CheckCircleOutlined,
} from '@ant-design/icons';
import { formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import {
  listLeads, getLeadStats, updateLead, deleteLead,
  listConnectors, createConnector, updateConnector, deleteConnector,
} from '../../services/lead.service.js';

const { Title, Text, Paragraph } = Typography;

const STATUS_COLOR = {
  new: 'blue', contacted: 'gold', qualified: 'purple', converted: 'green', lost: 'default',
};
const STATUSES = ['new', 'contacted', 'qualified', 'converted', 'lost'];

// What each connector type is for. Meta is listed but flagged — the code is
// ready, the Meta App + review are not something the UI can do.
const TYPE_META = {
  website: { label: 'Website', icon: <GlobalOutlined />, blurb: 'Your own site forms posting to this URL.' },
  webhook: { label: 'Webhook', icon: <ApiOutlined />, blurb: 'Any system that can POST JSON (Zapier, custom code).' },
  n8n: { label: 'N8N', icon: <NodeIndexOutlined />, blurb: 'An n8n workflow with an HTTP Request node.' },
  google: { label: 'Google', icon: <GoogleOutlined />, blurb: 'Google Ads Lead Form extension webhook.' },
  meta: { label: 'Meta', icon: <FacebookOutlined />, blurb: 'Facebook/Instagram Lead Ads. Needs a Meta App + review.' },
};

const SOURCE_TAG = (s) => (
  <Tag icon={TYPE_META[s]?.icon}>{TYPE_META[s]?.label || s}</Tag>
);

// ─── Leads tab ──────────────────────────────────────────────────────────────

const LeadsTab = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ leads: [], total: 0 });
  const [stats, setStats] = useState({ byStatus: {}, bySource: {} });
  const [filters, setFilters] = useState({ status: 'all', source: 'all', search: '', page: 1 });

  const load = async (f = filters) => {
    setLoading(true);
    try {
      const [l, s] = await Promise.all([listLeads(f), getLeadStats()]);
      setData(l.data?.data || { leads: [], total: 0 });
      setStats(s.data?.data || { byStatus: {}, bySource: {} });
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load leads'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (patch) => {
    const next = { ...filters, ...patch, page: patch.page || 1 };
    setFilters(next);
    load(next);
  };

  const changeStatus = async (id, status) => {
    try {
      await updateLead(id, { status });
      message.success('Lead updated');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update lead'));
    }
  };

  const remove = async (id) => {
    try {
      await deleteLead(id);
      message.success('Lead deleted');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to delete lead'));
    }
  };

  const columns = [
    {
      title: 'Contact',
      key: 'contact',
      render: (_, r) => (
        <div>
          <Text strong>{r.name || <Text type="secondary">No name</Text>}</Text>
          {r.company && <div><Text type="secondary" style={{ fontSize: 12 }}>{r.company}</Text></div>}
        </div>
      ),
    },
    {
      title: 'Email / Phone',
      key: 'contactinfo',
      render: (_, r) => (
        <div style={{ fontSize: 13 }}>
          {r.email && <div><a href={`mailto:${r.email}`}>{r.email}</a></div>}
          {r.phone && <div><Text type="secondary">{r.phone}</Text></div>}
        </div>
      ),
    },
    { title: 'Source', dataIndex: 'source', key: 'source', render: SOURCE_TAG },
    {
      title: 'Campaign',
      dataIndex: 'campaign',
      key: 'campaign',
      render: (c) => c || <Text type="secondary">—</Text>,
    },
    {
      title: 'Received',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(d)}</span>,
    },
    {
      title: 'Status',
      key: 'status',
      render: (_, r) => (
        <Select
          size="small"
          value={r.status}
          style={{ width: 120 }}
          onChange={(v) => changeStatus(r.id, v)}
          options={STATUSES.map((s) => ({
            value: s,
            label: <Tag color={STATUS_COLOR[s]} style={{ marginRight: 0 }}>{s}</Tag>,
          }))}
        />
      ),
    },
    {
      title: '',
      key: 'actions',
      render: (_, r) => (
        <Popconfirm title="Delete this lead?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => remove(r.id)}>
          <Button size="small" danger type="text" icon={<DeleteOutlined />} />
        </Popconfirm>
      ),
    },
  ];

  return (
    <>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><Card size="small" className="stat-card stat-icon-tile"><Statistic title="Total leads" value={stats.total || 0} prefix={<ContactsOutlined style={{ '--stat-icon-color': 'var(--app-color-primary)' }} />} /></Card></Col>
        <Col xs={12} md={6}><Card size="small" className="stat-card stat-icon-tile"><Statistic title="New" value={stats.byStatus?.new || 0} valueStyle={{ color: '#1677ff' }} prefix={<UserAddOutlined />} /></Card></Col>
        <Col xs={12} md={6}><Card size="small" className="stat-card stat-icon-tile"><Statistic title="Qualified" value={stats.byStatus?.qualified || 0} valueStyle={{ color: '#722ed1' }} prefix={<SolutionOutlined />} /></Card></Col>
        <Col xs={12} md={6}><Card size="small" className="stat-card stat-icon-tile"><Statistic title="Converted" value={stats.byStatus?.converted || 0} valueStyle={{ color: '#52c41a' }} prefix={<CheckCircleOutlined />} /></Card></Col>
      </Row>

      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            placeholder="Search name, email, company, phone"
            allowClear
            style={{ width: 280 }}
            onSearch={(v) => setFilter({ search: v })}
          />
          <Select
            value={filters.status}
            style={{ width: 140 }}
            onChange={(v) => setFilter({ status: v })}
            options={[{ value: 'all', label: 'All statuses' }, ...STATUSES.map((s) => ({ value: s, label: s }))]}
          />
          <Select
            value={filters.source}
            style={{ width: 150 }}
            onChange={(v) => setFilter({ source: v })}
            options={[{ value: 'all', label: 'All sources' }, ...Object.keys(TYPE_META).map((t) => ({ value: t, label: TYPE_META[t].label }))]}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>Refresh</Button>
        </Space>

        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={data.leads}
          scroll={{ x: 'max-content' }}
          expandable={{
            expandedRowRender: (r) => (
              <div style={{ paddingLeft: 8 }}>
                {r.message && <Paragraph style={{ marginBottom: 8 }}><Text strong>Message: </Text>{r.message}</Paragraph>}
                {r.connector && <div><Text type="secondary" style={{ fontSize: 12 }}>Via connector: {r.connector.name}</Text></div>}
                <details style={{ marginTop: 8 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 12, color: '#888' }}>Raw payload</summary>
                  <pre style={{ fontSize: 11, background: '#fafafa', padding: 8, borderRadius: 4, overflow: 'auto', maxHeight: 220 }}>
                    {JSON.stringify(r.raw, null, 2)}
                  </pre>
                </details>
              </div>
            ),
          }}
          pagination={{
            current: data.page, pageSize: data.limit, total: data.total,
            showSizeChanger: false, onChange: (p) => setFilter({ page: p }),
          }}
          locale={{ emptyText: <Empty description="No leads yet — connect a source in the Connectors tab." /> }}
        />
      </Card>
    </>
  );
};

// ─── Connectors tab ─────────────────────────────────────────────────────────

const ConnectorsTab = () => {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      const res = await listConnectors();
      setRows(res.data?.data?.connectors || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load connectors'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const copy = (text, what = 'URL') =>
    navigator.clipboard?.writeText(text).then(
      () => message.success(`${what} copied`),
      () => message.error('Could not copy'),
    );

  const handleCreate = async (values) => {
    try {
      await createConnector(values);
      message.success('Connector created');
      setOpen(false);
      form.resetFields();
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to create connector'));
    }
  };

  const toggle = async (id, enabled) => {
    try {
      await updateConnector(id, { enabled });
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update connector'));
    }
  };

  const rotate = async (id) => {
    try {
      await updateConnector(id, { rotateToken: true });
      message.success('URL rotated — update it wherever it was configured.');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to rotate URL'));
    }
  };

  const remove = async (id) => {
    try {
      await deleteConnector(id);
      message.success('Connector deleted — its leads were kept.');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to delete connector'));
    }
  };

  return (
    <>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="How connectors work"
        description={
          <span>
            Every connector gets its own <b>ingest URL</b>. Point Meta, Google Ads, your website form,
            n8n or any tool that can POST JSON at it, and submissions arrive as leads. Set a secret and
            the sender must send it as an <Text code>X-Lead-Secret</Text> header.
          </span>
        }
      />

      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setOpen(true)}>Add connector</Button>
        <Button icon={<ReloadOutlined />} onClick={load}>Refresh</Button>
      </Space>

      <Row gutter={[16, 16]}>
        {rows.map((c) => (
          <Col xs={24} lg={12} key={c.id}>
            <Card
              size="small"
              title={<Space>{TYPE_META[c.type]?.icon}<Text strong>{c.name}</Text><Tag>{TYPE_META[c.type]?.label || c.type}</Tag></Space>}
              extra={
                <Space>
                  <Tooltip title={c.enabled ? 'Accepting leads' : 'Rejecting all leads'}>
                    <Switch size="small" checked={c.enabled} onChange={(v) => toggle(c.id, v)} />
                  </Tooltip>
                  <Popconfirm title="Delete this connector?" description="Leads it already collected are kept." okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => remove(c.id)}>
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Space>
              }
            >
              <Text type="secondary" style={{ fontSize: 12 }}>{TYPE_META[c.type]?.blurb}</Text>
              <div style={{ marginTop: 10 }}>
                <Text style={{ fontSize: 12 }} strong>Ingest URL</Text>
                <Space.Compact style={{ width: '100%', marginTop: 4 }}>
                  <Input readOnly value={c.ingestUrl} size="small" style={{ fontFamily: 'monospace', fontSize: 11 }} />
                  <Button size="small" icon={<CopyOutlined />} onClick={() => copy(c.ingestUrl)}>Copy</Button>
                </Space.Compact>
              </div>
              <Space style={{ marginTop: 10 }} wrap>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {c.leadCount} leads{c.lastLeadAt ? ` · last ${formatDateTime(c.lastLeadAt)}` : ''}
                </Text>
                {c.hasSecret && <Tag color="green" style={{ fontSize: 11 }}>Secret set</Tag>}
                <Popconfirm title="Rotate the ingest URL?" description="The old URL stops working immediately." onConfirm={() => rotate(c.id)}>
                  <Button size="small" type="link" style={{ padding: 0, fontSize: 12 }}>Rotate URL</Button>
                </Popconfirm>
              </Space>
            </Card>
          </Col>
        ))}
        {!loading && rows.length === 0 && (
          <Col span={24}>
            <Card><Empty description="No connectors yet — add one to start receiving leads." /></Card>
          </Col>
        )}
      </Row>

      <Modal
        open={open}
        title="Add lead connector"
        onCancel={() => { setOpen(false); form.resetFields(); }}
        onOk={() => form.submit()}
        okText="Create"
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} requiredMark={false}>
          <Form.Item name="type" label="Source" rules={[{ required: true, message: 'Pick a source.' }]}>
            <Select
              placeholder="Where will these leads come from?"
              options={Object.entries(TYPE_META).map(([v, m]) => ({
                value: v,
                label: <Space>{m.icon}{m.label}</Space>,
              }))}
            />
          </Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true, message: 'Give it a name.' }]} extra="For your reference, e.g. “Meta – Summer campaign”.">
            <Input placeholder="Meta – Summer campaign" maxLength={80} />
          </Form.Item>
          <Form.Item name="secret" label="Shared secret (optional)" extra="If set, the sender must include it as an X-Lead-Secret header. Recommended for public URLs.">
            <Input.Password placeholder="Leave blank for no secret" autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};

// ─── Page ───────────────────────────────────────────────────────────────────

const Leads = () => (
  <div>
    <Title level={3} style={{ marginBottom: 2 }}>
      <ContactsOutlined style={{ marginRight: 8 }} />Leads
    </Title>
    <Paragraph type="secondary" style={{ marginBottom: 16 }}>
      Leads generated by your ads and forms. Connect Meta, Google, your website, a webhook or n8n —
      when someone fills a form, the lead lands here.
    </Paragraph>

    <Tabs
      items={[
        { key: 'leads', label: 'All leads', children: <LeadsTab /> },
        { key: 'connectors', label: 'Connectors', children: <ConnectorsTab /> },
      ]}
    />
  </div>
);

export default Leads;
