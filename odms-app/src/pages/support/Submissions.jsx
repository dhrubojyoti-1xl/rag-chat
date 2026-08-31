import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Card, Tabs, Form, Input, Select, Button, Table, Tag, Drawer, Empty, Space, Typography, message,
} from 'antd';
import { PlusOutlined, SendOutlined } from '@ant-design/icons';
import PolicyEditor from '../../components/common/PolicyEditor.jsx';
import TicketThread from '../../components/support/TicketThread.jsx';
import supportTicketsService from '../../services/supportTickets.service.js';
import {
  TICKET_CATEGORY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_COLORS,
  TICKET_PRIORITY_OPTIONS,
} from '../../utils/constants.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Title, Text, Paragraph } = Typography;

// The two tabs are two categories of the SAME submission (one table, one queue).
// feature_request is fixed for that tab; the support tab picks a support category.
const TYPES = {
  support_ticket: {
    key: 'support_ticket',
    label: 'Support Ticket',
    // category options for the support tab (feature_request is the OTHER tab)
    categories: ['general', 'technical', 'billing', 'other'],
    editorPlaceholder: 'Describe your issue — what happened, and what you expected…',
    help: 'Report a problem or ask for help. Our support team will respond here.',
  },
  feature_request: {
    key: 'feature_request',
    label: 'Feature Request',
    categories: ['feature_request'],
    editorPlaceholder: 'Describe the feature and the problem it would solve for you…',
    help: 'Suggest an improvement or a new capability you would like to see.',
  },
};

// Editor-empty trap: an editor that looks empty still emits <p><br></p>.
const isBlankHtml = (html) =>
  !html || html.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim() === '';

const Submissions = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawType = searchParams.get('type');
  const type = TYPES[rawType] ? rawType : 'support_ticket'; // validate against the enum
  const cfg = TYPES[type];

  const [form] = Form.useForm();
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [rows, setRows] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const [detail, setDetail] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyLoading, setReplyLoading] = useState(false);

  const loadList = async () => {
    setLoadingList(true);
    try {
      const res = await supportTicketsService.getOrgTickets({ limit: 100 });
      setRows(res.data?.data?.data || []);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Unable to load your submissions.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => { loadList(); }, []);

  const onTab = (next) => {
    setSearchParams({ type: next }); // deep-linkable, survives refresh/back
  };

  const onSubmit = async (values) => {
    // Validate against the STRIPPED text, not the HTML length.
    if (isBlankHtml(body)) {
      message.error('Please write a description.');
      return;
    }
    setSubmitting(true);
    try {
      const category = cfg.categories.length === 1 ? cfg.categories[0] : values.category;
      await supportTicketsService.createTicket({
        subject: values.subject,
        description: body, // HTML — server sanitises on write
        category,
        priority: type === 'support_ticket' ? values.priority : 'medium',
      });
      message.success(`${cfg.label} submitted.`);
      form.resetFields();
      setBody('');
      loadList();
    } catch (e) {
      // Keep the tab and the editor content on error (do not reset).
      message.error(e?.response?.data?.message || 'Failed to submit.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDetail = async (id) => {
    try {
      const res = await supportTicketsService.getOrgTicket(id);
      setDetail(res.data?.data?.ticket || null);
      setReplyBody('');
      setDetailOpen(true);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Unable to open submission.');
    }
  };

  const sendReply = async () => {
    if (isBlankHtml(replyBody)) return;
    setReplyLoading(true);
    try {
      const res = await supportTicketsService.replyOrgTicket(detail.id, replyBody);
      setDetail(res.data?.data?.ticket || detail);
      setReplyBody('');
      loadList();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to send reply.');
    } finally {
      setReplyLoading(false);
    }
  };

  const columns = useMemo(() => [
    {
      title: 'Type', dataIndex: 'category', key: 'category', width: 150,
      render: (c) => (
        <Tag color={c === 'feature_request' ? 'geekblue' : 'default'}>
          {TICKET_CATEGORY_LABELS[c] || c}
        </Tag>
      ),
    },
    { title: 'Reference', dataIndex: 'ticketNumber', key: 'ticketNumber', width: 130,
      render: (n) => <Text code style={{ fontSize: 12 }}>{n}</Text> },
    { title: 'Subject', dataIndex: 'subject', key: 'subject', ellipsis: true,
      render: (s, r) => <a onClick={() => openDetail(r.id)}>{s}</a> },
    {
      title: 'Status', dataIndex: 'status', key: 'status', width: 130,
      render: (s) => <Tag color={TICKET_STATUS_COLORS[s]}>{TICKET_STATUS_LABELS[s] || s}</Tag>,
    },
    { title: 'Submitted', dataIndex: 'createdAt', key: 'createdAt', width: 180,
      render: (d) => formatDateTime(d) },
  ], []);

  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>Help &amp; Feature Requests</Title>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        Raise a support ticket or suggest a new feature. You can track your submissions and replies below.
      </Paragraph>

      <Card style={{ marginBottom: 24 }}>
        <Tabs
          activeKey={type}
          onChange={onTab}
          items={Object.values(TYPES).map((t) => ({ key: t.key, label: t.label }))}
        />
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>{cfg.help}</Text>

        <Form form={form} layout="vertical" onFinish={onSubmit} initialValues={{ priority: 'medium', category: cfg.categories[0] }}>
          <Form.Item name="subject" label="Subject" rules={[{ required: true, message: 'Subject is required.' }]}>
            <Input placeholder="A short summary" maxLength={150} showCount />
          </Form.Item>

          <Space size="middle" style={{ display: 'flex' }} wrap>
            {cfg.categories.length > 1 && (
              <Form.Item name="category" label="Category" style={{ minWidth: 220 }}>
                <Select
                  options={cfg.categories.map((c) => ({ value: c, label: TICKET_CATEGORY_LABELS[c] || c }))}
                />
              </Form.Item>
            )}
            {type === 'support_ticket' && (
              <Form.Item name="priority" label="Priority" style={{ minWidth: 200 }}>
                <Select options={TICKET_PRIORITY_OPTIONS} />
              </Form.Item>
            )}
          </Space>

          <Form.Item label="Description" required>
            <PolicyEditor
              value={body}
              onChange={setBody}
              showVars={false}
              placeholder={cfg.editorPlaceholder}
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
            <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={submitting}>
              Submit {cfg.label}
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card title="My Submissions">
        <Table
          rowKey="id"
          columns={columns}
          dataSource={rows}
          loading={loadingList}
          size="middle"
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{ emptyText: <Empty description="You haven't submitted anything yet." /> }}
        />
      </Card>

      <Drawer
        title={detail ? `${detail.ticketNumber} — ${detail.subject}` : 'Submission'}
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        width={640}
      >
        {detail && (
          <>
            <Space style={{ marginBottom: 12 }} wrap>
              <Tag color={detail.category === 'feature_request' ? 'geekblue' : 'default'}>
                {TICKET_CATEGORY_LABELS[detail.category] || detail.category}
              </Tag>
              <Tag color={TICKET_STATUS_COLORS[detail.status]}>
                {TICKET_STATUS_LABELS[detail.status] || detail.status}
              </Tag>
            </Space>

            <TicketThread ticket={detail} currentSide="org" />

            {detail.status !== 'closed' ? (
              <div style={{ marginTop: 16 }}>
                <PolicyEditor
                  value={replyBody}
                  onChange={setReplyBody}
                  showVars={false}
                  placeholder="Write a reply…"
                />
                <div style={{ textAlign: 'right', marginTop: 8 }}>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    loading={replyLoading}
                    disabled={isBlankHtml(replyBody)}
                    onClick={sendReply}
                  >
                    Send Reply
                  </Button>
                </div>
              </div>
            ) : (
              <Text type="secondary">This submission is closed.</Text>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
};

export default Submissions;
