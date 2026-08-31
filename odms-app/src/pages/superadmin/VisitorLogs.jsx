import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Card, Table, Input, Select, DatePicker, Button, Row, Col, Tag, Typography,
  message, Drawer, Timeline, Statistic, Empty, Spin, Modal, InputNumber, Space,
} from 'antd';
import {
  SearchOutlined, EyeOutlined, ReloadOutlined, ClearOutlined,
  TeamOutlined, GlobalOutlined, ThunderboltOutlined, LaptopOutlined,
  LoginOutlined, LogoutOutlined, FileSearchOutlined, SettingOutlined,
  FileTextOutlined, FileExcelOutlined, FilePdfOutlined,
} from '@ant-design/icons';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar, PieChart, Pie, Cell, Legend,
} from 'recharts';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { formatDateTime, downloadBlob } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import { prettifyPath } from '../../utils/pageLabels.js';

const { Text } = Typography;

const EVENT_TAG = {
  page_view: { color: 'blue', icon: <FileSearchOutlined />, label: 'Page View' },
  login: { color: 'green', icon: <LoginOutlined />, label: 'Login' },
  logout: { color: 'red', icon: <LogoutOutlined />, label: 'Logout' },
};

const DEVICE_COLORS = { desktop: '#1677ff', mobile: '#52c41a', tablet: '#faad14', unknown: '#bfbfbf' };
const PIE_COLORS = ['#1677ff', '#52c41a', '#faad14', '#ff4d4f', '#722ed1', '#13c2c2'];

const StatCard = ({ title, value, icon, color }) => (
  <Card size="small" className="stat-card stat-icon-tile" style={{ borderTop: `3px solid ${color}` }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <Statistic title={title} value={value} valueStyle={{ color, fontSize: 26 }} />
      <div className="stat-icon-box" style={{ fontSize: 24, color }}>{icon}</div>
    </div>
  </Card>
);

// Tooltip for the Top Pages chart — shows the friendly page name plus the exact
// path it maps to, so readability improves without losing the raw route.
const TopPagesTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div style={{ background: '#fff', border: '1px solid #f0f0f0', borderRadius: 6, padding: '6px 10px', boxShadow: '0 2px 8px rgba(0,0,0,0.12)', maxWidth: 260 }}>
      <div style={{ fontWeight: 600, marginBottom: 2 }}>{d.name}</div>
      <div style={{ fontSize: 12, color: '#8c8c8c', wordBreak: 'break-all' }}>{d.path}</div>
      <div style={{ fontSize: 12, marginTop: 2 }}>{d.visits} visits</div>
    </div>
  );
};

const VisitorLogs = () => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [orgs, setOrgs] = useState([]);

  // Filters — `searchInput` is what the box shows; `search` is the debounced value
  // that actually drives the query.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [orgId, setOrgId] = useState('');
  const [eventType, setEventType] = useState('');
  const [device, setDevice] = useState('');
  const [range, setRange] = useState([]);
  // Debounce timer for the free-text search so we don't fire a request per keystroke.
  const debounceTimer = useRef(null);

  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });

  // Session detail drawer
  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionData, setSessionData] = useState(null);

  // Retention settings modal — reads/writes the platform `visitorLogRetentionDays`
  // setting via the existing superadmin settings endpoints.
  const [retentionOpen, setRetentionOpen] = useState(false);
  const [retentionLoading, setRetentionLoading] = useState(false);
  const [retentionSaving, setRetentionSaving] = useState(false);
  const [retentionDays, setRetentionDays] = useState(90);

  const queryParams = useCallback((page = 1, limit = 20) => {
    const p = { page, limit };
    if (search) p.search = search;
    if (orgId) p.orgId = orgId;
    if (eventType) p.eventType = eventType;
    if (device) p.device = device;
    if (range?.[0]) p.startDate = range[0].startOf('day').toISOString();
    if (range?.[1]) p.endDate = range[1].endOf('day').toISOString();
    return p;
  }, [search, orgId, eventType, device, range]);

  const loadLogs = useCallback(async (page = 1, limit = 20) => {
    setLoading(true);
    try {
      const res = await superadminService.getVisitorLogs(queryParams(page, limit));
      const d = res.data?.data;
      setLogs(d?.data || []);
      setPagination((p) => ({
        ...p,
        current: d?.pagination?.page || page,
        pageSize: limit,
        total: d?.pagination?.total || 0,
      }));
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load visitor logs'));
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      // Stats honour the same date/org filters but ignore pagination.
      const { page, limit, ...filters } = queryParams(1, 20);
      const res = await superadminService.getVisitorLogStats(filters);
      setStats(res.data?.data || null);
    } catch {
      setStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, [queryParams]);

  // Load org list once for the filter.
  useEffect(() => {
    superadminService.getOrgList()
      .then((res) => setOrgs(res.data?.data || []))
      .catch(() => setOrgs([]));
  }, []);

  // Auto-apply: reload whenever any filter changes, so users never have to click a
  // button — matching every other list page in the app. loadLogs/loadStats are
  // memoised on queryParams, whose identity only changes when a filter changes, so
  // this effect also performs the initial load on mount. The free-text search is
  // debounced (below) so typing doesn't fire a request per keystroke.
  useEffect(() => {
    loadLogs(1, pagination.pageSize);
    loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadLogs, loadStats]);

  // Update the visible input immediately; commit to `search` (which drives the
  // query, and therefore the auto-apply reload) 500ms after the user stops typing.
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchInput(value);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => setSearch(value), 500);
  };
  const commitSearchNow = () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    setSearch(searchInput);
  };
  useEffect(() => () => { if (debounceTimer.current) clearTimeout(debounceTimer.current); }, []);

  // Manual reload of the current view (server-side data may have changed).
  const refresh = () => { loadLogs(pagination.current, pagination.pageSize); loadStats(); };

  const resetFilters = () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    setSearchInput(''); setSearch(''); setOrgId(''); setEventType(''); setDevice('');
    setRange([]);
  };

  const openSession = async (sessionId) => {
    setSessionOpen(true);
    setSessionLoading(true);
    setSessionData(null);
    try {
      const res = await superadminService.getVisitorSession(sessionId);
      setSessionData(res.data?.data || null);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load session'));
    } finally {
      setSessionLoading(false);
    }
  };

  const openRetention = async () => {
    setRetentionOpen(true);
    setRetentionLoading(true);
    try {
      const res = await superadminService.getSystemSettings();
      const s = res.data?.data || {};
      const days = Number(s.visitorLogRetentionDays);
      setRetentionDays(Number.isFinite(days) ? days : 90);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load settings'));
    } finally {
      setRetentionLoading(false);
    }
  };

  const saveRetention = async () => {
    setRetentionSaving(true);
    try {
      await superadminService.updateSystemSettings({ visitorLogRetentionDays: retentionDays });
      message.success('Retention updated.');
      setRetentionOpen(false);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save retention'));
    } finally {
      setRetentionSaving(false);
    }
  };

  const handleExport = async (format) => {
    try {
      const { page, limit, ...filters } = queryParams(1, 10000);
      // Pass the viewer's timezone so exported timestamps render in local time
      // (matching the on-screen table), not raw UTC.
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await superadminService.exportVisitorLogs({ ...filters, format, tz });
      downloadBlob(res, `visitor-logs.${format === 'excel' ? 'xlsx' : format}`);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to export'));
    }
  };

  const columns = [
    {
      title: 'When', dataIndex: 'createdAt', width: 170,
      render: (d) => formatDateTime(d),
    },
    {
      title: 'User', key: 'user', width: 200,
      render: (_, r) => (
        r.user ? (
          <div>
            <div>{r.user.firstName} {r.user.lastName}</div>
            <Text type="secondary" style={{ fontSize: 12 }}>{r.user.email}</Text>
          </div>
        ) : <Text type="secondary">Anonymous</Text>
      ),
    },
    {
      title: 'Organisation', key: 'org', width: 160,
      render: (_, r) => r.organization?.name || <Text type="secondary">—</Text>,
    },
    {
      title: 'Event', dataIndex: 'eventType', width: 120,
      render: (e) => {
        const t = EVENT_TAG[e] || { color: 'default', label: e };
        return <Tag color={t.color} icon={t.icon}>{t.label}</Tag>;
      },
    },
    { title: 'Path', dataIndex: 'path', ellipsis: true },
    {
      title: 'Browser / Device', key: 'ua', width: 200,
      render: (_, r) => (
        <div>
          <div style={{ fontSize: 13 }}>{r.browser || '—'}</div>
          <Tag style={{ marginTop: 2 }} color={DEVICE_COLORS[r.device] || 'default'}>
            {r.device || 'unknown'}
          </Tag>
        </div>
      ),
    },
    {
      title: 'IP', dataIndex: 'ipAddress', width: 150,
      render: (ip) => <Text code style={{ fontSize: 12 }}>{ip || '—'}</Text>,
    },
    {
      title: 'Session', key: 'action', width: 110, fixed: 'right',
      render: (_, r) => (
        <Button size="small" icon={<EyeOutlined />} onClick={() => openSession(r.sessionId)}>
          Journey
        </Button>
      ),
    },
  ];

  const deviceData = (stats?.deviceSplit || []).map((d) => ({ name: d.device, value: d.count }));
  const topPagesData = (stats?.topPages || []).map((p) => ({
    name: prettifyPath(p.path),
    path: p.path,
    visits: p.count,
  }));

  return (
    <div>
      <PageHeader
        title="Visitor Logs"
        subtitle="Page visits, navigation, sessions and user journeys across all organisations."
        breadcrumbs={[{ label: 'Master Admin' }, { label: 'Visitor Logs' }]}
        extra={
          <Space wrap>
            <Button icon={<SettingOutlined />} onClick={openRetention}>Retention</Button>
            <Button icon={<FileTextOutlined />} onClick={() => handleExport('csv')}>CSV</Button>
            <Button icon={<FileExcelOutlined />} onClick={() => handleExport('excel')}>XLSX</Button>
            <Button icon={<FilePdfOutlined />} onClick={() => handleExport('pdf')}>PDF</Button>
          </Space>
        }
      />

      {/* ─── Dashboard stat cards ─── */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Total Visits" value={stats?.totalVisits ?? '—'} icon={<FileSearchOutlined />} color="#1677ff" />
        </Col>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Unique Visitors" value={stats?.uniqueVisitors ?? '—'} icon={<TeamOutlined />} color="#52c41a" />
        </Col>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Sessions" value={stats?.uniqueSessions ?? '—'} icon={<LaptopOutlined />} color="#722ed1" />
        </Col>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Active Now" value={stats?.activeSessions ?? '—'} icon={<ThunderboltOutlined />} color="#faad14" />
        </Col>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Unique IPs" value={stats?.uniqueIps ?? '—'} icon={<GlobalOutlined />} color="#13c2c2" />
        </Col>
        <Col xs={12} md={8} lg={4}>
          <StatCard title="Top Browser" value={stats?.topBrowsers?.[0]?.browser || '—'} icon={<EyeOutlined />} color="#ff4d4f" />
        </Col>
      </Row>

      {/* ─── Charts ─── */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} lg={12}>
          <Card title="Visits over time" size="small" loading={statsLoading} style={{ height: 320 }}>
            {stats?.visitsOverTime?.length ? (
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={stats.visitsOverTime}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" fontSize={11} />
                  <YAxis allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" stroke="#1677ff" strokeWidth={2} dot={false} name="Visits" />
                </LineChart>
              </ResponsiveContainer>
            ) : <Empty description="No data" style={{ marginTop: 60 }} />}
          </Card>
        </Col>
        <Col xs={24} md={12} lg={6}>
          <Card title="Top pages" size="small" loading={statsLoading} style={{ height: 320 }}>
            {topPagesData.length ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={topPagesData} layout="vertical" margin={{ left: 10 }}>
                  <XAxis type="number" allowDecimals={false} fontSize={11} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={120}
                    fontSize={11}
                    tickFormatter={(v) => (v && v.length > 18 ? `${v.slice(0, 17)}…` : v)}
                  />
                  <Tooltip content={<TopPagesTooltip />} />
                  <Bar dataKey="visits" fill="#52c41a" />
                </BarChart>
              </ResponsiveContainer>
            ) : <Empty description="No data" style={{ marginTop: 60 }} />}
          </Card>
        </Col>
        <Col xs={24} md={12} lg={6}>
          <Card title="Devices" size="small" loading={statsLoading} style={{ height: 320 }}>
            {deviceData.length ? (
              <ResponsiveContainer width="100%" height={250}>
                <PieChart>
                  <Pie data={deviceData} dataKey="value" nameKey="name" outerRadius={80} label>
                    {deviceData.map((d, i) => (
                      <Cell key={d.name} fill={DEVICE_COLORS[d.name] || PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            ) : <Empty description="No data" style={{ marginTop: 60 }} />}
          </Card>
        </Col>
      </Row>

      {/* ─── Filters + table ─── */}
      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col flex="auto" style={{ minWidth: 220 }}>
            <Input
              prefix={<SearchOutlined />}
              placeholder="Search path, page title, IP, browser..."
              value={searchInput}
              onChange={handleSearchChange}
              onPressEnter={commitSearchNow}
              allowClear
              onClear={() => { setSearchInput(''); setSearch(''); }}
            />
          </Col>
          <Col>
            <Select
              showSearch optionFilterProp="children"
              placeholder="All Organisations" value={orgId || undefined}
              onChange={(v) => setOrgId(v || '')} allowClear style={{ width: 200 }}
            >
              {orgs.map((o) => <Select.Option key={o.id} value={o.id}>{o.name}</Select.Option>)}
            </Select>
          </Col>
          <Col>
            <Select placeholder="All Events" value={eventType || undefined} onChange={(v) => setEventType(v || '')} allowClear style={{ width: 140 }}>
              <Select.Option value="page_view">Page View</Select.Option>
              <Select.Option value="login">Login</Select.Option>
              <Select.Option value="logout">Logout</Select.Option>
            </Select>
          </Col>
          <Col>
            <Select placeholder="All Devices" value={device || undefined} onChange={(v) => setDevice(v || '')} allowClear style={{ width: 130 }}>
              <Select.Option value="desktop">Desktop</Select.Option>
              <Select.Option value="mobile">Mobile</Select.Option>
              <Select.Option value="tablet">Tablet</Select.Option>
            </Select>
          </Col>
          <Col>
            <DatePicker.RangePicker value={range} onChange={(v) => setRange(v || [])} format="DD-MM-YYYY" />
          </Col>
          <Col>
            <Button icon={<ReloadOutlined />} onClick={refresh}>Refresh</Button>
          </Col>
          <Col>
            <Button icon={<ClearOutlined />} onClick={resetFilters}>Reset</Button>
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
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (t) => `Total ${t} events`,
            onChange: (page, pageSize) => loadLogs(page, pageSize),
          }}
          scroll={{ x: 1200 }}
        />
      </Card>

      {/* ─── Session journey drawer ─── */}
      <Drawer
        title="Session Journey"
        width={520}
        open={sessionOpen}
        onClose={() => setSessionOpen(false)}
      >
        {sessionLoading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><Spin /></div>
        ) : !sessionData ? (
          <Empty description="No session data" />
        ) : (
          <div>
            <Card size="small" style={{ marginBottom: 16 }}>
              <Row gutter={[12, 12]}>
                <Col span={12}><Text type="secondary">User</Text><div>{sessionData.session.user ? `${sessionData.session.user.firstName} ${sessionData.session.user.lastName}` : 'Anonymous'}</div></Col>
                <Col span={12}><Text type="secondary">Organisation</Text><div>{sessionData.session.organization?.name || '—'}</div></Col>
                <Col span={12}><Text type="secondary">IP</Text><div><Text code>{sessionData.session.ipAddress || '—'}</Text></div></Col>
                <Col span={12}><Text type="secondary">Device</Text><div><Tag color={DEVICE_COLORS[sessionData.session.device]}>{sessionData.session.device || 'unknown'}</Tag></div></Col>
                <Col span={12}><Text type="secondary">Browser</Text><div>{sessionData.session.browser || '—'}</div></Col>
                <Col span={12}><Text type="secondary">OS</Text><div>{sessionData.session.os || '—'}</div></Col>
                <Col span={12}><Text type="secondary">Pages</Text><div>{sessionData.session.pageCount}</div></Col>
                <Col span={12}><Text type="secondary">Started</Text><div>{formatDateTime(sessionData.session.startedAt)}</div></Col>
              </Row>
            </Card>

            <Text strong style={{ display: 'block', marginBottom: 12 }}>
              Navigation timeline ({sessionData.timeline.length})
            </Text>
            <Timeline
              items={sessionData.timeline.map((t) => {
                const tag = EVENT_TAG[t.eventType] || { color: 'gray', label: t.eventType };
                return {
                  color: tag.color === 'blue' ? 'blue' : tag.color === 'green' ? 'green' : tag.color === 'red' ? 'red' : 'gray',
                  children: (
                    <div>
                      <div><Tag color={tag.color}>{tag.label}</Tag> <Text>{t.path}</Text></div>
                      {t.pageTitle && <Text type="secondary" style={{ fontSize: 12 }}>{t.pageTitle}</Text>}
                      <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                        {formatDateTime(t.createdAt)}
                        {t.durationMs ? ` · ${Math.round(t.durationMs / 1000)}s on previous page` : ''}
                      </div>
                    </div>
                  ),
                };
              })}
            />
          </div>
        )}
      </Drawer>

      {/* ─── Retention settings ─── */}
      <Modal
        title={<Space><SettingOutlined /> Visitor Log Settings</Space>}
        open={retentionOpen}
        onCancel={() => setRetentionOpen(false)}
        onOk={saveRetention}
        okText="Save"
        confirmLoading={retentionSaving}
        destroyOnClose
      >
        <Spin spinning={retentionLoading}>
          <div style={{ marginBottom: 8 }}>
            <Text strong>Retention (days)</Text>
          </div>
          <InputNumber
            min={0}
            max={3650}
            value={retentionDays}
            onChange={(v) => setRetentionDays(v ?? 0)}
            style={{ width: '100%' }}
          />
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
            Page-view rows older than this are deleted nightly. Set to 0 to keep logs forever
            (automatic cleanup disabled).
          </Text>
        </Spin>
      </Modal>
    </div>
  );
};

export default VisitorLogs;
