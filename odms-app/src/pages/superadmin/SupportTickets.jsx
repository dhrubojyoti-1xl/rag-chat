import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Table, Button, Input, Select, Tag, Space, message, Typography, Drawer,
  Divider, Popconfirm, Empty, Card, Row, Col, Upload,
} from 'antd';
import {
  SearchOutlined, ReloadOutlined, EyeOutlined, DeleteOutlined,
  CustomerServiceOutlined, SendOutlined, InboxOutlined, ClockCircleOutlined,
  SyncOutlined, CheckCircleOutlined, MinusCircleOutlined, PaperClipOutlined,
} from '@ant-design/icons';
import supportTicketsService from '../../services/supportTickets.service.js';
import TicketThread from '../../components/support/TicketThread.jsx';
import PolicyEditor from '../../components/common/PolicyEditor.jsx';
import { formatDateTime } from '../../utils/helpers.js';

// Reply bodies are rich text (HTML); an "empty" editor still emits <p><br></p>.
const isBlankHtml = (html) =>
  !html || html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() === '';
import {
  TICKET_STATUS_LABELS, TICKET_STATUS_COLORS,
  TICKET_PRIORITY_LABELS, TICKET_PRIORITY_COLORS,
  TICKET_CATEGORY_LABELS,
} from '../../utils/constants.js';

const { Text, Title, Paragraph } = Typography;

// Friendly label for a role name (super_admin → Master Admin, org_admin → Org
// Admin, else Title Case).
const prettyRole = (role) => {
  if (!role) return '';
  if (role === 'super_admin') return 'Master Admin';
  if (role === 'org_admin') return 'Org Admin';
  return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

// Matches the dashboard stat-card style: tinted rounded icon box + bold number
// + muted label.
const StatCard = ({ title, value, icon, color, bg }) => (
  <Card
    className="stat-card"
    style={{ borderRadius: 12, border: '1px solid var(--app-stat-border)', background: 'var(--app-stat-bg)', height: '100%' }}
    bodyStyle={{ padding: '20px 24px', height: '100%' }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
      <div style={{
        width: 44, height: 44, borderRadius: 10, background: bg,
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        fontSize: 20, color,
      }}>
        {icon}
      </div>
      <div>
        <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: 'var(--app-stat-value)' }}>{value}</div>
        <Text type="secondary" style={{ fontSize: 13 }}>{title}</Text>
      </div>
    </div>
  </Card>
);

export default function SupportTicketsMasterAdmin() {
  const [tickets, setTickets] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState({ total: 0, open: 0, in_progress: 0, resolved: 0, closed: 0 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  // Bumped by Refresh to force a reload even when the filters didn't change.
  const [refreshTick, setRefreshTick] = useState(0);
  const [search, setSearch] = useState('');
  // Raw input value (instant); `search` is the debounced value used for fetching
  // so results filter live as the user types — no Enter needed.
  const [searchInput, setSearchInput] = useState('');
  const searchTimer = useRef(null);

  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [replyLoading, setReplyLoading] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await supportTicketsService.getAllTickets({
        page, limit: pageSize, status, priority, search: search || undefined,
      });
      const result = res.data.data;
      setTickets(result.data || []);
      setTotal(result.total || 0);
      if (result.stats) setStats(result.stats);
    } catch {
      message.error('Unable to load support tickets.');
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, status, priority, search, refreshTick]);

  useEffect(() => { fetchTickets(); }, [fetchTickets]);

  // Debounced live search: reflect the keystroke instantly, apply the filter
  // 400ms after the user stops typing (resets to page 1).
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchInput(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => { setSearch(value); setPage(1); }, 400);
  };
  useEffect(() => () => { if (searchTimer.current) clearTimeout(searchTimer.current); }, []);

  // Refresh clears all filters back to the default view (All Status + All
  // Priority + no search), resets to page 1, and forces a reload (the tick
  // guarantees a refetch even when the filters were already at their defaults).
  const handleRefresh = () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchInput('');
    setSearch('');
    setStatus('all');
    setPriority('all');
    setPage(1);
    setRefreshTick((t) => t + 1);
  };

  const openDetail = async (id) => {
    setDetail({ id });
    setDetailLoading(true);
    setReplyText('');
    setReplyFiles([]);
    try {
      const res = await supportTicketsService.getTicket(id);
      setDetail(res.data.data.ticket);
    } catch {
      message.error('Unable to load ticket.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleReply = async () => {
    const files = replyFiles.map((f) => f.originFileObj).filter(Boolean);
    if (isBlankHtml(replyText) && files.length === 0) return;
    setReplyLoading(true);
    try {
      const res = await supportTicketsService.replyTicket(detail.id, replyText, files);
      setDetail(res.data.data.ticket);
      setReplyText('');
      setReplyFiles([]);
      fetchTickets();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to send reply.');
    } finally {
      setReplyLoading(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    setStatusSaving(true);
    try {
      const res = await supportTicketsService.updateStatus(detail.id, newStatus);
      setDetail(res.data.data.ticket);
      message.success(`Ticket marked ${TICKET_STATUS_LABELS[newStatus]}.`);
      fetchTickets();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to update status.');
    } finally {
      setStatusSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await supportTicketsService.deleteTicket(id);
      message.success('Ticket deleted.');
      if (detail?.id === id) setDetail(null);
      fetchTickets();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete ticket.');
    }
  };

  const columns = [
    {
      title: 'Ticket #', dataIndex: 'ticketNumber', key: 'ticketNumber', width: 130,
      render: (n) => <Text code style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{n || '-'}</Text>,
    },
    {
      title: 'Organisation', key: 'org', width: 220,
      render: (_, r) => (
        <Space direction="vertical" size={0}>
          <Text strong>{r.organizationName}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>{r.createdByName}</Text>
        </Space>
      ),
    },
    {
      title: 'Subject', dataIndex: 'subject', key: 'subject',
      render: (s) => <Text ellipsis={{ tooltip: s }} style={{ maxWidth: 280, display: 'inline-block' }}>{s}</Text>,
    },
    {
      title: 'Category', dataIndex: 'category', key: 'category', width: 130,
      render: (c) => <Tag>{TICKET_CATEGORY_LABELS[c] || c}</Tag>,
    },
    {
      title: 'Priority', dataIndex: 'priority', key: 'priority', width: 100,
      render: (p) => <Tag color={TICKET_PRIORITY_COLORS[p]}>{TICKET_PRIORITY_LABELS[p] || p}</Tag>,
    },
    {
      title: 'Status', dataIndex: 'status', key: 'status', width: 120,
      render: (s) => <Tag color={TICKET_STATUS_COLORS[s]}>{TICKET_STATUS_LABELS[s] || s}</Tag>,
    },
    {
      title: 'Replies', dataIndex: 'replyCount', key: 'replyCount', width: 80, align: 'center',
      render: (n) => n || 0,
    },
    {
      title: 'Created', dataIndex: 'createdAt', key: 'createdAt', width: 190,
      render: (d) => <Text style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{formatDateTime(d)}</Text>,
    },
    {
      title: 'Actions', key: 'actions', width: 120, align: 'center',
      render: (_, r) => (
        <Space>
          <Button size="small" icon={<EyeOutlined />} onClick={() => openDetail(r.id)} />
          <Popconfirm title="Delete this ticket?" okText="Delete" okButtonProps={{ danger: true }}
            onConfirm={() => handleDelete(r.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>
            <Space><CustomerServiceOutlined /> Support Tickets</Space>
          </Title>
          <Text type="secondary">Support requests raised by organisations across the platform.</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={handleRefresh}>Refresh</Button>
      </div>

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={12} md={8} lg={4}><StatCard title="Total" value={stats.total} icon={<InboxOutlined />} color="#722ed1" bg="#f9f0ff" /></Col>
        <Col xs={12} md={8} lg={5}><StatCard title="Open" value={stats.open} icon={<ClockCircleOutlined />} color="#1890ff" bg="#e6f7ff" /></Col>
        <Col xs={12} md={8} lg={5}><StatCard title="In Progress" value={stats.in_progress} icon={<SyncOutlined />} color="#faad14" bg="#fff7e6" /></Col>
        <Col xs={12} md={8} lg={5}><StatCard title="Resolved" value={stats.resolved} icon={<CheckCircleOutlined />} color="#52c41a" bg="#f6ffed" /></Col>
        <Col xs={12} md={8} lg={5}><StatCard title="Closed" value={stats.closed} icon={<MinusCircleOutlined />} color="#8c8c8c" bg="#f5f5f5" /></Col>
      </Row>

      <Space style={{ marginBottom: 16 }} wrap>
        <Input
          placeholder="Search subject or message..."
          prefix={<SearchOutlined />}
          allowClear
          style={{ width: 280 }}
          value={searchInput}
          onChange={handleSearchChange}
          onPressEnter={(e) => {
            if (searchTimer.current) clearTimeout(searchTimer.current);
            setSearch(e.target.value); setPage(1);
          }}
        />
        <Select value={status} style={{ width: 150 }}
          onChange={(v) => { setStatus(v); setPage(1); }}
          options={[{ value: 'all', label: 'All Status' }, ...STATUS_OPTIONS]} />
        <Select value={priority} style={{ width: 150 }}
          onChange={(v) => { setPriority(v); setPage(1); }}
          options={[
            { value: 'all', label: 'All Priority' },
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
            { value: 'urgent', label: 'Urgent' },
          ]} />
      </Space>

      <Table
        columns={columns}
        dataSource={tickets}
        rowKey="id"
        loading={loading}
        scroll={{ x: 1100 }}
        pagination={{
          current: page, pageSize, total, showSizeChanger: true,
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: (t, range) => `${range[0]}-${range[1]} of ${t} ticket${t === 1 ? '' : 's'}`,
          onChange: (p, ps) => { if (ps !== pageSize) { setPageSize(ps); setPage(1); } else setPage(p); },
        }}
        locale={{ emptyText: <Empty description="No support tickets yet." /> }}
      />

      {/* Conversation Drawer */}
      <Drawer
        title={<Space><CustomerServiceOutlined /> Ticket Details</Space>}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={580}
      >
        {detail && detail.subject ? (
          <>
            <Title level={5} style={{ marginTop: 0 }}>{detail.subject}</Title>
            <table style={{ width: '100%', marginBottom: 12, fontSize: 13 }}>
              <tbody>
                <tr><td style={{ padding: '3px 0', width: 100, color: '#888' }}>Ticket #</td><td><Text code>{detail.ticketNumber}</Text></td></tr>
                <tr><td style={{ padding: '3px 0', width: 100, color: '#888' }}>Organisation</td><td><Text strong>{detail.organizationName}</Text></td></tr>
                <tr><td style={{ padding: '3px 0', color: '#888' }}>Requester</td><td>{detail.createdByName} {detail.createdByEmail ? <Text type="secondary">({detail.createdByEmail})</Text> : null}</td></tr>
                {detail.createdByRole ? (
                  <tr><td style={{ padding: '3px 0', color: '#888' }}>Role</td><td><Tag>{prettyRole(detail.createdByRole)}</Tag></td></tr>
                ) : null}
                <tr><td style={{ padding: '3px 0', color: '#888' }}>Created</td><td>{formatDateTime(detail.createdAt)}</td></tr>
              </tbody>
            </table>
            <Space size={[8, 8]} wrap style={{ marginBottom: 12 }} align="center">
              <Tag color={TICKET_PRIORITY_COLORS[detail.priority]}>{TICKET_PRIORITY_LABELS[detail.priority]} priority</Tag>
              <Tag>{TICKET_CATEGORY_LABELS[detail.category]}</Tag>
              <span>
                <Text type="secondary" style={{ fontSize: 12, marginRight: 6 }}>Status:</Text>
                <Select size="small" value={detail.status} style={{ width: 150 }} loading={statusSaving}
                  disabled={detail.status === 'closed'}
                  onChange={handleStatusChange} options={STATUS_OPTIONS} />
              </span>
            </Space>
            <Divider style={{ margin: '8px 0 16px' }} />
            <TicketThread ticket={detail} currentSide="master" />

            <Divider style={{ margin: '8px 0 12px' }} />
            {detail.status === 'closed' ? (
              // A closed ticket is terminal — no reopening and no further replies.
              <Text type="secondary" style={{ display: 'block', textAlign: 'center', padding: '8px 0' }}>
                This ticket is closed — no further replies or status changes are allowed.
              </Text>
            ) : (
              <>
                <PolicyEditor
                  value={replyText}
                  onChange={setReplyText}
                  showVars={false}
                  placeholder="Write a reply to the customer..."
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
                  <Upload
                    beforeUpload={() => false}
                    multiple
                    maxCount={5}
                    fileList={replyFiles}
                    onChange={({ fileList }) => setReplyFiles(fileList)}
                    accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                  >
                    <Button size="small" icon={<PaperClipOutlined />}>Attach</Button>
                  </Upload>
                  <Button type="primary" icon={<SendOutlined />}
                    loading={replyLoading}
                    disabled={isBlankHtml(replyText) && replyFiles.length === 0}
                    onClick={handleReply}>
                    Send Reply
                  </Button>
                </div>
              </>
            )}
          </>
        ) : (
          <Paragraph type="secondary">{detailLoading ? 'Loading…' : 'No ticket selected.'}</Paragraph>
        )}
      </Drawer>
    </div>
  );
}
