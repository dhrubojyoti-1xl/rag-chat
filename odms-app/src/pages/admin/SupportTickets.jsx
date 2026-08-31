import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Select, Tag, Space, message,
  Typography, Row, Col, Drawer, Divider, Empty, Upload,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EyeOutlined,
  CustomerServiceOutlined, SendOutlined, UploadOutlined, PaperClipOutlined,
} from '@ant-design/icons';
import supportTicketsService from '../../services/supportTickets.service.js';
import TicketThread from '../../components/support/TicketThread.jsx';
import PolicyEditor from '../../components/common/PolicyEditor.jsx';
import { formatDateTime } from '../../utils/helpers.js';
import {
  TICKET_STATUS_LABELS, TICKET_STATUS_COLORS,
  TICKET_PRIORITY_LABELS, TICKET_PRIORITY_COLORS,
  TICKET_CATEGORY_LABELS, TICKET_CATEGORY_OPTIONS, TICKET_PRIORITY_OPTIONS,
} from '../../utils/constants.js';

const { Text, Title, Paragraph } = Typography;

// Bodies are rich text (HTML). An "empty" editor still emits <p><br></p>, so
// validate against the stripped text, not the HTML string.
const isBlankHtml = (html) =>
  !html || html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() === '';

export default function SupportTickets() {
  const [tickets, setTickets] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('all');
  // Bumped by Refresh to force a reload even when the filters didn't change.
  const [refreshTick, setRefreshTick] = useState(0);
  const [search, setSearch] = useState('');
  // Raw input value (updates instantly); `search` is the debounced value used
  // for fetching, so results filter live as the user types — no Enter needed.
  const [searchInput, setSearchInput] = useState('');
  const searchTimer = useRef(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [form] = Form.useForm();

  const [detail, setDetail] = useState(null);     // full ticket object in the drawer
  const [detailLoading, setDetailLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [replyLoading, setReplyLoading] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await supportTicketsService.getOrgTickets({
        page, limit: pageSize, status, search: search || undefined,
      });
      const result = res.data.data;
      setTickets(result.data || []);
      setTotal(result.total || 0);
    } catch {
      message.error('Unable to load support tickets.');
      setTickets([]);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, status, search, refreshTick]);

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

  // Refresh clears all filters back to the default view (All Status + no search),
  // resets to page 1, and forces a reload (the tick guarantees a refetch even
  // when the filters were already at their defaults).
  const handleRefresh = () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchInput('');
    setSearch('');
    setStatus('all');
    setPage(1);
    setRefreshTick((t) => t + 1);
  };

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      const { attachments, ...fields } = values;
      const files = (attachments || []).map((f) => f.originFileObj).filter(Boolean);
      await supportTicketsService.createTicket({ ...fields, files });
      message.success('Support ticket created. Our team will get back to you soon.');
      setCreateOpen(false);
      form.resetFields();
      setPage(1);
      fetchTickets();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to create ticket.');
    } finally {
      setCreateLoading(false);
    }
  };

  const openDetail = async (id) => {
    setDetail({ id });          // open drawer immediately
    setDetailLoading(true);
    setReplyText('');
    setReplyFiles([]);
    try {
      const res = await supportTicketsService.getOrgTicket(id);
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
      const res = await supportTicketsService.replyOrgTicket(detail.id, replyText, files);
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

  const columns = [
    {
      title: 'Ticket #', dataIndex: 'ticketNumber', key: 'ticketNumber', width: 130,
      render: (n) => <Text code style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{n || '-'}</Text>,
    },
    {
      title: 'Subject', dataIndex: 'subject', key: 'subject',
      render: (s) => <Text strong ellipsis={{ tooltip: s }} style={{ maxWidth: 320, display: 'inline-block' }}>{s}</Text>,
    },
    {
      title: 'Category', dataIndex: 'category', key: 'category', width: 140,
      render: (c) => <Tag>{TICKET_CATEGORY_LABELS[c] || c}</Tag>,
    },
    {
      title: 'Priority', dataIndex: 'priority', key: 'priority', width: 110,
      render: (p) => <Tag color={TICKET_PRIORITY_COLORS[p]}>{TICKET_PRIORITY_LABELS[p] || p}</Tag>,
    },
    {
      title: 'Status', dataIndex: 'status', key: 'status', width: 130,
      render: (s) => <Tag color={TICKET_STATUS_COLORS[s]}>{TICKET_STATUS_LABELS[s] || s}</Tag>,
    },
    {
      title: 'Replies', dataIndex: 'replyCount', key: 'replyCount', width: 90, align: 'center',
      render: (n) => n || 0,
    },
    {
      title: 'Last Updated', dataIndex: 'updatedAt', key: 'updatedAt', width: 190,
      render: (d) => <Text style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{formatDateTime(d)}</Text>,
    },
    {
      title: 'Action', key: 'action', width: 90, align: 'center',
      render: (_, r) => <Button size="small" icon={<EyeOutlined />} onClick={() => openDetail(r.id)}>View</Button>,
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>
          <Space><CustomerServiceOutlined /> Support Tickets</Space>
        </Title>
        <Text type="secondary">Raise a request and chat with our support team until it's resolved.</Text>
      </div>

      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }} align="middle" wrap>
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search tickets..."
                prefix={<SearchOutlined />}
                allowClear
                style={{ width: 260 }}
                value={searchInput}
                onChange={handleSearchChange}
                onPressEnter={(e) => {
                  // Enter applies immediately, skipping the debounce.
                  if (searchTimer.current) clearTimeout(searchTimer.current);
                  setSearch(e.target.value); setPage(1);
                }}
              />
              <Select
                value={status}
                style={{ width: 150 }}
                onChange={(v) => { setStatus(v); setPage(1); }}
                options={[
                  { value: 'all', label: 'All Status' },
                  { value: 'open', label: 'Open' },
                  { value: 'in_progress', label: 'In Progress' },
                  { value: 'resolved', label: 'Resolved' },
                  { value: 'closed', label: 'Closed' },
                ]}
              />
              <Button
                icon={<ReloadOutlined />}
                onClick={handleRefresh}
                loading={loading}
              >
                Refresh
              </Button>
            </Space>
          </Col>
          <Col>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              New Ticket
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={tickets}
          rowKey="id"
          loading={loading}
          scroll={{ x: 900 }}
          pagination={{
            current: page, pageSize, total, showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50'],
            showTotal: (t, range) => `${range[0]}-${range[1]} of ${t} ticket${t === 1 ? '' : 's'}`,
            onChange: (p, ps) => { if (ps !== pageSize) { setPageSize(ps); setPage(1); } else setPage(p); },
          }}
          locale={{ emptyText: <Empty description="No support tickets yet." /> }}
        />
      </Card>

      {/* Create Ticket Modal */}
      <Modal
        title={<Space><CustomerServiceOutlined /> Create Support Ticket</Space>}
        open={createOpen}
        onCancel={() => { setCreateOpen(false); form.resetFields(); }}
        footer={null}
        width={540}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={handleCreate}
          initialValues={{ category: 'general', priority: 'medium' }}>
          <Form.Item name="subject" label="Subject"
            rules={[{ required: true, message: 'Subject is required.' }]}>
            <Input placeholder="Brief summary of your issue" maxLength={150} />
          </Form.Item>
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="category" label="Category">
                <Select options={TICKET_CATEGORY_OPTIONS} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="priority" label="Priority">
                <Select options={TICKET_PRIORITY_OPTIONS} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="description" label="Description"
            rules={[{ validator: (_, v) => (isBlankHtml(v) ? Promise.reject(new Error('Description is required.')) : Promise.resolve()) }]}>
            <PolicyEditor showVars={false} placeholder="Describe your issue in detail..." />
          </Form.Item>
          <Form.Item
            name="attachments"
            label="Attachments (optional)"
            valuePropName="fileList"
            getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)}
            extra="Screenshots or files help us understand the issue. Up to 5 files, 10 MB each."
          >
            <Upload
              beforeUpload={() => false}
              multiple
              maxCount={5}
              listType="picture"
              accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
            >
              <Button icon={<UploadOutlined />}>Add screenshots / files</Button>
            </Upload>
          </Form.Item>
          <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
            <Space>
              <Button onClick={() => { setCreateOpen(false); form.resetFields(); }}>Cancel</Button>
              <Button type="primary" htmlType="submit" loading={createLoading}>Submit Ticket</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* Conversation Drawer */}
      <Drawer
        title={<Space><CustomerServiceOutlined /> Ticket Details</Space>}
        open={!!detail}
        onClose={() => setDetail(null)}
        width={560}
      >
        {detail && detail.subject ? (
          <>
            <Title level={5} style={{ marginTop: 0, marginBottom: 4 }}>{detail.subject}</Title>
            <Text type="secondary" style={{ display: 'block', marginBottom: 10, fontSize: 12 }}>
              Ticket <Text code>{detail.ticketNumber}</Text>
            </Text>
            <Space size={[8, 8]} wrap style={{ marginBottom: 12 }}>
              <Tag color={TICKET_STATUS_COLORS[detail.status]}>{TICKET_STATUS_LABELS[detail.status]}</Tag>
              <Tag color={TICKET_PRIORITY_COLORS[detail.priority]}>{TICKET_PRIORITY_LABELS[detail.priority]} priority</Tag>
              <Tag>{TICKET_CATEGORY_LABELS[detail.category]}</Tag>
            </Space>
            <Divider style={{ margin: '8px 0 16px' }} />
            <TicketThread ticket={detail} currentSide="org" />

            <Divider style={{ margin: '8px 0 12px' }} />
            {detail.status === 'closed' ? (
              <Text type="secondary">This ticket is closed. Create a new ticket if you need further help.</Text>
            ) : (
              <div>
                <PolicyEditor
                  value={replyText}
                  onChange={setReplyText}
                  showVars={false}
                  placeholder="Write a reply..."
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
              </div>
            )}
          </>
        ) : (
          <Paragraph type="secondary">{detailLoading ? 'Loading…' : 'No ticket selected.'}</Paragraph>
        )}
      </Drawer>
    </div>
  );
}
