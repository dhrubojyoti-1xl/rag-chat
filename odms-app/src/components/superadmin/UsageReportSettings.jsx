import { useState, useEffect } from 'react';
import {
  Card, Form, Select, TimePicker, Switch, Button, Space, Typography,
  message, Input, Tag, Row, Col, Divider, Alert,
} from 'antd';
import dayjs from 'dayjs';
import {
  BarChartOutlined, SaveOutlined, SendOutlined, PlusOutlined,
  DeleteOutlined, MailOutlined,
} from '@ant-design/icons';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Title, Text } = Typography;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Master-admin config for the automatic usage-report emails: schedule + extra
// consolidated recipients. Each company's admin always gets its own report;
// the master admin + these extra addresses get the all-companies report.
const UsageReportSettings = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [recipients, setRecipients] = useState([]);
  const [newEmail, setNewEmail] = useState('');
  const [lastSentAt, setLastSentAt] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getUsageReportSettings();
      const d = res.data?.data || {};
      form.setFieldsValue({
        enabled: d.enabled,
        frequency: d.frequency || 'weekly',
        sendTime: dayjs().hour(d.sendHour ?? 20).minute(d.sendMinute ?? 0),
        timezone: d.timezone || 'Asia/Kolkata',
        sendPerCompany: d.sendPerCompany ?? true,
        sendConsolidated: d.sendConsolidated ?? true,
      });
      setRecipients(d.extraRecipients || []);
      setLastSentAt(d.lastSentAt || null);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load usage report settings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addEmail = () => {
    const e = newEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) { message.warning('Enter a valid email address'); return; }
    if (recipients.includes(e)) { message.info('Already added'); return; }
    setRecipients([...recipients, e]);
    setNewEmail('');
  };

  const removeEmail = (e) => setRecipients(recipients.filter((r) => r !== e));

  const handleSave = async (values) => {
    setSaving(true);
    try {
      const { sendTime, ...rest } = values;
      const res = await superadminService.updateUsageReportSettings({
        ...rest,
        sendHour: sendTime ? sendTime.hour() : 20,
        sendMinute: sendTime ? sendTime.minute() : 0,
        extraRecipients: recipients,
      });
      const d = res.data?.data || {};
      setRecipients(d.extraRecipients || []);
      message.success('Usage report settings saved');
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const res = await superadminService.runUsageReport();
      const r = res.data?.data || {};
      message.success(
        `Reports sent — ${r.perCompanySent || 0} company, ${r.consolidatedSent || 0} consolidated`,
      );
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to send reports'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card loading={loading}>
      <Space align="start">
        <BarChartOutlined className="dark-icon-white" style={{ fontSize: 22, color: '#1890ff' }} />
        <div>
          <Title level={4} style={{ margin: 0 }}>Usage Report by Email</Title>
          <Text type="secondary">
            Automatically email a software-usage summary on a schedule. Each company&apos;s admin
            receives its own activity report; the master admin (plus any extra recipients below)
            receives a consolidated report covering all companies. If there&apos;s no activity in
            the period, no email is sent.
          </Text>
        </div>
      </Space>

      {lastSentAt && (
        <Alert
          style={{ margin: '16px 0' }}
          type="success"
          showIcon
          message={`Last sent: ${formatDateTime(lastSentAt)}`}
        />
      )}

      {/* `name` prefixes every field's DOM id (e.g. usageReport_enabled) so
          the "enabled" Switch here doesn't collide with the "enabled" Switch
          in SmtpSettings on the same page. Without this, both toggles' <input>
          elements shared id="enabled" and clicking either label activated
          the first one in the DOM. */}
      <Form form={form} name="usageReport" layout="vertical" onFinish={handleSave} style={{ marginTop: 16 }}>
        <Form.Item name="enabled" label="Enable scheduled reports" valuePropName="checked">
          <Switch />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={8}>
            <Form.Item name="frequency" label="Frequency">
              <Select
                options={[
                  { value: 'daily', label: 'Daily (last 24 hours)' },
                  { value: 'weekly', label: 'Weekly (last 7 days, sent Monday)' },
                  { value: 'monthly', label: 'Monthly (last 30 days, sent on the 1st)' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item
              name="sendTime"
              label="Send time"
              tooltip="Time of day (local to the timezone) the report is sent"
            >
              <TimePicker
                format="HH:mm"
                showNow={false}
                needConfirm={false}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item name="timezone" label="Timezone">
              <Input placeholder="Asia/Kolkata" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item
              name="sendPerCompany"
              label="Per-company reports (to each org admin)"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item
              name="sendConsolidated"
              label="Consolidated report (to master admin)"
              valuePropName="checked"
            >
              <Switch />
            </Form.Item>
          </Col>
        </Row>

        <Divider orientation="left" style={{ fontSize: 13 }}>
          <MailOutlined /> Extra consolidated recipients
        </Divider>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Active super admins always receive the consolidated report. Add more addresses here in
          case the master admin email is unavailable.
        </Text>

        <div style={{ margin: '12px 0' }}>
          {recipients.length === 0 && <Text type="secondary">No extra recipients.</Text>}
          {recipients.map((e) => (
            <Tag
              key={e}
              closable
              closeIcon={<DeleteOutlined />}
              onClose={() => removeEmail(e)}
              style={{ padding: '4px 8px', marginBottom: 6 }}
            >
              {e}
            </Tag>
          ))}
        </div>

        <Space.Compact style={{ width: '100%', maxWidth: 420 }}>
          <Input
            placeholder="Enter Email ID..."
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            onPressEnter={(e) => { e.preventDefault(); addEmail(); }}
          />
          <Button icon={<PlusOutlined />} onClick={addEmail}>Add</Button>
        </Space.Compact>

        <Divider />

        <Space>
          <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saving}>
            Save settings
          </Button>
          <Button icon={<SendOutlined />} loading={running} onClick={handleRunNow}>
            Send now
          </Button>
        </Space>
      </Form>
    </Card>
  );
};

export default UsageReportSettings;
