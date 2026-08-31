import { useState, useEffect, useCallback } from 'react';
import {
  Card, Table, Input, Select, DatePicker, Button, Row, Col, Tag, Typography, message,
  Modal, Statistic,
} from 'antd';
import {
  SearchOutlined, DownloadOutlined, MailOutlined, CheckCircleOutlined,
  MinusCircleOutlined, WarningOutlined, InboxOutlined, EyeOutlined, ClearOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Text } = Typography;

const STATUS_TAG = {
  sent: { color: 'success', icon: <CheckCircleOutlined /> },
  skipped: { color: 'warning', icon: <MinusCircleOutlined /> },
  failed: { color: 'error', icon: <WarningOutlined /> },
};

const mono = {
  fontFamily: 'monospace', fontSize: 12, background: '#fafafa',
  border: '1px solid #f0f0f0', borderRadius: 6, padding: '8px 12px', margin: 0,
  whiteSpace: 'pre-wrap', wordBreak: 'break-all',
};

// Labelled field block used inside the preview modal.
const Field = ({ label, children, style }) => (
  <div style={style}>
    <div style={{ fontSize: 12, fontWeight: 600, color: '#8c8c8c', marginBottom: 4 }}>{label}</div>
    <div>{children}</div>
  </div>
);

// Uses AntD <Statistic> so the number renders in the same (normal) weight and
// the icon sits inline as a suffix — consistent with the other super-admin
// cards (e.g. Revenue Dashboard). The coloured top border is kept as a subtle
// per-status cue.
const StatCard = ({ title, value, icon, color }) => (
  <Card size="small" className="stat-card stat-icon-tile-end" style={{ borderTop: `3px solid ${color}` }}>
    <Statistic
      title={title}
      value={value}
      valueStyle={{ color }}
      suffix={icon}
    />
  </Card>
);

const EmailLogs = () => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState({ total: 0, sent: 0, skipped: 0, failed: 0 });
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [range, setRange] = useState([]);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [preview, setPreview] = useState(null);
  const [showContent, setShowContent] = useState(true);
  // Only mount the preview iframe once the modal has fully opened. Creating an
  // <iframe srcdoc> during the modal's open animation leaves it blank on the
  // first open (it only painted after a close+reopen). See bug 0013719.
  const [modalReady, setModalReady] = useState(false);

  const openPreview = (row) => { setShowContent(true); setPreview(row); };

  const queryParams = useCallback((page = 1, limit = 20) => {
    const p = { page, limit };
    if (search) p.search = search;
    if (status) p.status = status;
    if (category) p.category = category;
    if (range?.[0]) p.startDate = range[0].format('YYYY-MM-DD');
    if (range?.[1]) p.endDate = range[1].format('YYYY-MM-DD');
    return p;
  }, [search, status, category, range]);

  const load = useCallback(async (page = 1, limit = 20) => {
    setLoading(true);
    try {
      const [logsRes, statsRes] = await Promise.all([
        superadminService.getEmailLogs(queryParams(page, limit)),
        superadminService.getEmailLogStats(),
      ]);
      const d = logsRes.data?.data;
      setLogs(d?.data || []);
      setPagination((p) => ({ ...p, current: d?.pagination?.page || page, pageSize: limit, total: d?.pagination?.total || 0 }));
      const s = statsRes.data?.data;
      setStats(s?.stats || { total: 0, sent: 0, skipped: 0, failed: 0 });
      setCategories(s?.categories || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load email logs'));
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => { load(); }, [load]);

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(search || status || category || (range && range.length));

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setCategory('');
    setRange([]);
  };

  const handleExport = async () => {
    try {
      // Send the viewer's timezone so the exported Date column is formatted
      // in local time, matching what the panel shows (not raw UTC ISO).
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await superadminService.exportEmailLogs({ ...queryParams(1, 10000), tz });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'email-logs.csv';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to export'));
    }
  };

  const columns = [
    {
      title: 'Sr. No.', key: 'srNo', width: 70, align: 'center',
      render: (_, __, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Date & Time', dataIndex: 'createdAt', width: 180,
      render: (d) => formatDateTime(d),
    },
    { title: 'To', dataIndex: 'to', ellipsis: true },
    { title: 'Subject', dataIndex: 'subject', ellipsis: true },
    {
      title: 'Category', dataIndex: 'category', width: 140,
      render: (c) => <Tag>{c}</Tag>,
    },
    {
      title: 'Status', dataIndex: 'status', width: 110,
      render: (s) => {
        const t = STATUS_TAG[s] || { color: 'default' };
        return <Tag color={t.color} icon={t.icon}>{s}</Tag>;
      },
    },
    {
      title: 'Organisation', dataIndex: 'orgName', width: 180,
      render: (o) => o || <Text type="secondary">—</Text>,
    },
    {
      title: 'Action', key: 'action', width: 110, fixed: 'right',
      render: (_, row) => (
        <Button
          size="small"
          icon={<EyeOutlined />}
          onClick={() => openPreview(row)}
        >
          Preview
        </Button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Email Logs"
        subtitle="Every email the platform tried to send — sent, skipped (SMTP not configured), and failed (errors)."
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Email Logs' }]}
        extra={
          <Button icon={<DownloadOutlined />} onClick={handleExport}>Export CSV</Button>
        }
      />

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} md={6}><StatCard title="TOTAL (24H)" value={stats.total} icon={<InboxOutlined />} color="#1890ff" /></Col>
        <Col xs={12} md={6}><StatCard title="SENT (24H)" value={stats.sent} icon={<CheckCircleOutlined />} color="#52c41a" /></Col>
        <Col xs={12} md={6}><StatCard title="SKIPPED (24H)" value={stats.skipped} icon={<MinusCircleOutlined />} color="#faad14" /></Col>
        <Col xs={12} md={6}><StatCard title="FAILED (24H)" value={stats.failed} icon={<WarningOutlined />} color="#ff4d4f" /></Col>
      </Row>

      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col flex="auto">
            <Input
              prefix={<SearchOutlined />}
              placeholder="Search by recipient or subject..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onPressEnter={() => load()}
              allowClear
            />
          </Col>
          <Col>
            <Select placeholder="All Statuses" value={status || undefined} onChange={(v) => setStatus(v || '')} allowClear style={{ width: 150 }}>
              <Select.Option value="sent">Sent</Select.Option>
              <Select.Option value="skipped">Skipped</Select.Option>
              <Select.Option value="failed">Failed</Select.Option>
            </Select>
          </Col>
          <Col>
            <Select placeholder="All Categories" value={category || undefined} onChange={(v) => setCategory(v || '')} allowClear style={{ width: 180 }}>
              {categories.map((c) => <Select.Option key={c} value={c}>{c}</Select.Option>)}
            </Select>
          </Col>
          <Col>
            <DatePicker.RangePicker value={range} onChange={(v) => setRange(v || [])} format="DD-MM-YYYY" />
          </Col>
          <Col>
            <Button icon={<ClearOutlined />} onClick={clearFilters} disabled={!hasActiveFilters}>
              Clear Filters
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          size="middle"
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (t) => `Total ${t} emails`,
            onChange: (page, pageSize) => load(page, pageSize),
          }}
          scroll={{ x: 1100 }}
        />
      </Card>

      <Modal
        open={!!preview}
        title={
          preview && (
            <div>
              <span style={{ fontSize: 18, fontWeight: 700 }}><MailOutlined /> Email Preview</span>
              <div style={{ fontSize: 13, color: '#8c8c8c', fontWeight: 400 }}>
                {preview.status === 'sent' ? 'Sent on ' : preview.status === 'failed' ? 'Attempted on ' : 'Logged on '}
                {formatDateTime(preview.createdAt)}
              </div>
            </div>
          )
        }
        onCancel={() => setPreview(null)}
        afterOpenChange={(open) => setModalReady(open)}
        footer={<Button type="primary" onClick={() => setPreview(null)}>Close</Button>}
        width={760}
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        {preview && (
          <div>
            <Row gutter={24} style={{ marginBottom: 16 }}>
              <Col span={12}>
                <Field label="From">{preview.from || <Text type="secondary">—</Text>}</Field>
              </Col>
              <Col span={12}>
                <Field label="To"><Tag color="green">{preview.to}</Tag></Field>
              </Col>
            </Row>

            <Field label="Subject" style={{ marginBottom: 16 }}>
              <Text strong style={{ fontSize: 16 }}>{preview.subject}</Text>
            </Field>

            <Row gutter={24} style={{ marginBottom: 16 }}>
              <Col span={6}>
                <Field label="Status">
                  {(() => {
                    const t = STATUS_TAG[preview.status] || { color: 'default' };
                    return <Tag color={t.color} icon={t.icon}>{preview.status}</Tag>;
                  })()}
                </Field>
              </Col>
              <Col span={18}>
                <Field label="SMTP Response">
                  {preview.smtpResponse
                    ? <div style={mono}>{preview.smtpResponse}</div>
                    : <Text type="secondary">—</Text>}
                </Field>
              </Col>
            </Row>

            <Row gutter={24} style={{ marginBottom: 16 }}>
              <Col span={12}><Field label="Category"><Tag>{preview.category}</Tag></Field></Col>
              <Col span={12}><Field label="Organisation">{preview.orgName || <Text type="secondary">—</Text>}</Field></Col>
            </Row>

            {preview.error && (
              <Field label="Error / Reason" style={{ marginBottom: 16 }}>
                <Text type="danger">{preview.error}</Text>
              </Field>
            )}

            <div style={{ borderTop: '1px solid #f0f0f0', marginTop: 8, paddingTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <Text type="secondary" style={{ letterSpacing: 0.5, fontWeight: 600 }}>EMAIL CONTENT</Text>
                {preview.body && (
                  <Button type="link" style={{ padding: 0 }} onClick={() => setShowContent((v) => !v)}>
                    {showContent ? 'Hide preview' : 'Show preview'}
                  </Button>
                )}
              </div>
              {!preview.body ? (
                <Text type="secondary">No HTML body was captured for this email.</Text>
              ) : showContent && modalReady && (
                <iframe
                  key={preview.id}
                  title="Email content"
                  sandbox=""
                  srcDoc={`<style>a,button,input[type="submit"],input[type="button"]{pointer-events:none!important;cursor:default!important;}</style>${preview.body}`}
                  style={{ width: '100%', height: 360, border: '1px solid #f0f0f0', borderRadius: 8 }}
                />
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default EmailLogs;
