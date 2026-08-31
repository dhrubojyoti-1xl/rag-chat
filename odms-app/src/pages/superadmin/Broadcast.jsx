import { useState } from 'react';
import {
  Card,
  Form,
  Input,
  Select,
  Button,
  Modal,
  Typography,
  message,
  Space,
  Divider,
  Row,
  Col,
} from 'antd';
import {
  SendOutlined,
  NotificationOutlined,
  EyeOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { inputCharCount } from '../../utils/helpers.js';

const { Text, Title, Paragraph } = Typography;
const { TextArea } = Input;

const TARGET_LABELS = {
  all: 'All Active Organisations',
  active: 'Active (Paid) Organisations',
  trial: 'Trial Organisations Only',
  free: 'Free Plan Organisations',
};

const Broadcast = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingValues, setPendingValues] = useState(null);

  const subject = Form.useWatch('subject', form);
  const messageText = Form.useWatch('message', form);
  const target = Form.useWatch('target', form) || 'all';

  const handlePreview = () => {
    const values = form.getFieldsValue();
    if (!values.subject || !values.message) {
      message.warning('Please fill in both the subject and message fields to preview.');
      return;
    }
    setPreviewOpen(true);
  };

  const handleSend = async (values) => {
    setPendingValues(values);
    setConfirmOpen(true);
  };

  const confirmSend = async () => {
    setConfirmOpen(false);
    setLoading(true);
    try {
      const res = await superadminService.sendBroadcast(pendingValues);
      const data = res.data?.data || res.data;
      message.success(`Broadcast sent to ${data?.recipientCount || 0} organisation(s).`);
      form.resetFields();
    } catch {
      message.error('Unable to send broadcast. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Broadcast"
        subtitle="Send platform-wide announcements to organisation admins"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Broadcast' }]}
      />

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card title={<Space><NotificationOutlined /> Compose Announcement</Space>}>
            <Form form={form} layout="vertical" onFinish={handleSend}>
              <Form.Item
                name="target"
                label="Target Audience"
                initialValue="all"
                rules={[{ required: true }]}
              >
                <Select>
                  <Select.Option value="all">All Active Organisations</Select.Option>
                  <Select.Option value="active">Active (Paid) Organisations</Select.Option>
                  <Select.Option value="trial">Trial Organisations Only</Select.Option>
                  <Select.Option value="free">Free Plan Organisations</Select.Option>
                </Select>
              </Form.Item>

              <Form.Item
                name="subject"
                label="Subject"
                // validateFirst so the "required" / "too long" messages take
                // precedence over the "must contain a letter" hint — otherwise
                // an empty submit would surface the letter rule as its error.
                validateFirst
                rules={[
                  { required: true, message: 'Subject is required.' },
                  { max: 200, message: 'Subject cannot exceed 200 characters.' },
                  { pattern: /\S/, message: 'Subject cannot be only whitespace.' },
                  {
                    // Reject subjects made up entirely of digits, punctuation,
                    // symbols, and/or whitespace. \p{L} is any Unicode letter
                    // in any script — matches the pattern already used by
                    // Department/Category name validation.
                    validator(_, value) {
                      if (!value) return Promise.resolve();
                      if (!/\p{L}/u.test(value)) {
                        return Promise.reject(new Error('Subject must contain at least one letter.'));
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <Input placeholder="e.g., Important Platform Update" showCount={inputCharCount} maxLength={200} />
              </Form.Item>

              <Form.Item
                name="message"
                label="Message"
                validateFirst
                rules={[
                  { required: true, message: 'Message is required.' },
                  { max: 2000, message: 'Message cannot exceed 2000 characters.' },
                  { pattern: /\S/, message: 'Message cannot be only whitespace.' },
                  {
                    // Same "must contain at least one letter" guard as Subject —
                    // blocks messages that are only digits, symbols, or
                    // punctuation (e.g. "12345", "@@@", ".....").
                    validator(_, value) {
                      if (!value) return Promise.resolve();
                      if (!/\p{L}/u.test(value)) {
                        return Promise.reject(new Error('Message must contain at least one letter.'));
                      }
                      return Promise.resolve();
                    },
                  },
                ]}
              >
                <TextArea
                  rows={8}
                  placeholder="Write your announcement here..."
                  showCount={inputCharCount}
                  maxLength={2000}
                  style={{
                    resize: 'vertical',
                    maxHeight: 400,
                    overflowY: 'auto',
                  }}
                />
              </Form.Item>

              <Form.Item>
                <Space>
                  <Button
                    type="primary"
                    htmlType="submit"
                    icon={<SendOutlined />}
                    loading={loading}
                  >
                    Send Broadcast
                  </Button>
                  <Button icon={<EyeOutlined />} onClick={handlePreview}>
                    Preview
                  </Button>
                </Space>
              </Form.Item>
            </Form>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          {/* Background was hardcoded #f9f9f9, so in dark mode this card stayed
              white while AntD painted its <Paragraph type="secondary"> text
              light — the "Broadcasts are sent to…", Tip and Note lines were
              white-on-white and effectively invisible. */}
          <Card className="panel-card" title="About Broadcasting" style={{ background: 'var(--app-panel-subtle-bg)' }}>
            <Paragraph type="secondary">
              Broadcasts are sent to <Text strong>organisation administrators</Text> via:
            </Paragraph>
            {/* Also themed: at a fixed #595959 these bullets read fine on the
                old white card but would be near-invisible now it goes dark. */}
            <ul style={{ color: 'var(--app-muted-text)' }}>
              <li>In-app notifications (visible immediately)</li>
              <li>Email to each org admin's registered email</li>
            </ul>
            <Divider />
            <Paragraph type="secondary" style={{ fontSize: 12 }}>
              <Text strong>Tip:</Text> Use this for platform updates, maintenance windows, new
              feature announcements, or policy changes.
            </Paragraph>
            <Paragraph type="secondary" style={{ fontSize: 12 }}>
              <Text strong>Note:</Text> Only active organisation admins will receive this message.
              Suspended organisations are excluded.
            </Paragraph>
          </Card>
        </Col>
      </Row>

      {/* Preview Modal */}
      <Modal
        title="Email Preview"
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        footer={<Button onClick={() => setPreviewOpen(false)}>Close</Button>}
        width={600}
      >
        <div
          style={{
            border: '1px solid #e8e8e8',
            borderRadius: 8,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              background: '#1890ff',
              color: '#fff',
              padding: '16px 20px',
              textAlign: 'center',
            }}
          >
            <Title level={4} style={{ color: '#fff', margin: 0 }}>
              Platform Announcement
            </Title>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12 }}>
              Dizola - Office Document Management System
            </Text>
          </div>
          <div style={{ padding: 20, background: '#f9f9f9' }}>
            <Text strong style={{ fontSize: 13 }}>
              Subject:
            </Text>{' '}
            <Text>{subject || '(no subject)'}</Text>
            <br />
            <Text strong style={{ fontSize: 13 }}>
              To:
            </Text>{' '}
            <Text>{TARGET_LABELS[target]}</Text>
            <Divider />
            <Paragraph style={{ whiteSpace: 'pre-wrap' }}>
              {messageText || '(no message)'}
            </Paragraph>
          </div>
        </div>
      </Modal>

      {/* Confirm Modal */}
      <Modal
        title="Confirm Broadcast"
        open={confirmOpen}
        onOk={confirmSend}
        onCancel={() => setConfirmOpen(false)}
        okText="Send Now"
        okButtonProps={{ danger: true }}
      >
        <p>
          You are about to send this broadcast to{' '}
          <Text strong>{TARGET_LABELS[pendingValues?.target || 'all']}</Text>.
        </p>
        <p>This will send an email and in-app notification to all matching organisation admins.</p>
        <p>Are you sure you want to proceed?</p>
      </Modal>
    </div>
  );
};

export default Broadcast;
