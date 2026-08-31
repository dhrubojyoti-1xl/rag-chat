import { useState, useEffect } from 'react';
import {
  Card, Form, Select, TimePicker, Switch, Button, Space, Typography,
  message, Input, Row, Col, Divider,
} from 'antd';
import {
  BellOutlined, SaveOutlined, SendOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Title, Text } = Typography;

// Master-admin config for recurring activity reminders. Unlike one-shot
// notifications, these keep nudging the assigned role-owner (signer / approver /
// document owner) until the item is acted on, then auto-stop.
const ActivityReminderSettings = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getActivityReminderSettings();
      const d = res.data?.data || {};
      form.setFieldsValue({
        enabled: d.enabled,
        frequency: d.frequency || 'daily',
        sendTime: dayjs().hour(d.sendHour ?? 20).minute(d.sendMinute ?? 0),
        timezone: d.timezone || 'Asia/Kolkata',
        firstReminderAfterDays: d.firstReminderAfterDays ?? 2,
        remindSignatures: d.remindSignatures ?? true,
        remindExpiry: d.remindExpiry ?? true,
      });
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load activity reminder settings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (values) => {
    setSaving(true);
    try {
      const { sendTime, ...rest } = values;
      await superadminService.updateActivityReminderSettings({
        ...rest,
        sendHour: sendTime ? sendTime.hour() : 20,
        sendMinute: sendTime ? sendTime.minute() : 0,
      });
      message.success('Activity reminder settings saved');
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const res = await superadminService.runActivityReminders();
      const r = res.data?.data || {};
      message.success(
        `Reminders sent — ${r.signatures || 0} signatures, ${r.expiry || 0} expiry`,
      );
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to send reminders'));
    } finally {
      setRunning(false);
    }
  };

  const activityRow = (name, label, hint) => (
    <div
      style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: '12px 16px', border: '1px solid #f0f0f0', borderRadius: 8, marginBottom: 10,
      }}
    >
      <div>
        <Text strong>{label}</Text>
        <br />
        <Text type="secondary" style={{ fontSize: 12 }}>{hint}</Text>
      </div>
      <Form.Item name={name} valuePropName="checked" noStyle>
        <Switch />
      </Form.Item>
    </div>
  );

  return (
    <Card loading={loading}>
      <Space align="start">
        <BellOutlined className="dark-icon-white" style={{ fontSize: 22, color: '#1890ff' }} />
        <div>
          <Title level={4} style={{ margin: 0 }}>Activity Reminders</Title>
          <Text type="secondary">
            Nudge role-owners about activities sitting unactioned in their queue. Different from
            notifications — those fire once when something happens; reminders keep firing until the
            activity is actually acted on, then auto-stop.
          </Text>
        </div>
      </Space>

      {/* `name` prefixes every field's DOM id (e.g. activityReminder_enabled)
          so this form's toggles don't collide with the other three Switch
          forms on the same page — same fix as SmtpSettings / UsageReport. */}
      <Form form={form} name="activityReminder" layout="vertical" onFinish={handleSave} style={{ marginTop: 16 }}>
        <Form.Item name="enabled" label="Enable activity reminders" valuePropName="checked">
          <Switch />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={8}>
            <Form.Item name="frequency" label="Frequency">
              <Select
                options={[
                  { value: 'daily', label: 'Daily' },
                  { value: 'weekly', label: 'Weekly (Monday)' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item name="firstReminderAfterDays" label="Send first reminder after (days of inactivity)">
              <Select
                options={[
                  { value: 1, label: '1 day of inactivity' },
                  { value: 2, label: '2 days of inactivity' },
                  { value: 3, label: '3 days of inactivity' },
                  { value: 7, label: '7 days of inactivity' },
                ]}
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item
              name="sendTime"
              label="Send time"
              tooltip="Time of day (local to the timezone)"
            >
              <TimePicker format="HH:mm" showNow={false} needConfirm={false} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={6}>
            <Form.Item name="timezone" label="Timezone">
              <Input placeholder="Asia/Kolkata" />
            </Form.Item>
          </Col>
        </Row>

        <Divider orientation="left" style={{ fontSize: 13 }}>Which activities to remind about</Divider>

        <Text type="secondary" style={{ display: 'block', marginBottom: 12, fontSize: 12 }}>
          Each activity enabled below is reminded on the schedule set above: the first reminder is
          sent after the chosen days of inactivity, then repeats every period at the send time
          (in the selected timezone) until the item is actioned.
        </Text>

        {activityRow('remindSignatures', 'Signature requests awaiting signature', 'Reminds the assigned signer')}
        {/* "Documents awaiting approval" is intentionally hidden: the approval-
            workflow backend exists but has no frontend yet, so nothing creates
            approvals to remind about. Re-add this row once the approval UI ships —
            the backend field `remindApprovals` and reminder logic are preserved. */}
        {activityRow('remindExpiry', 'Documents approaching expiry', 'Reminds the document owner (uploader)')}

        <Divider />

        <Space>
          <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saving}>
            Save activity reminder settings
          </Button>
          <Button icon={<SendOutlined />} loading={running} onClick={handleRunNow}>
            Send now
          </Button>
        </Space>

        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          Tip: an item is reminded once per period (per day in Daily mode, per week in Weekly mode).
          The reminder thread auto-stops the moment the activity is acted on.
        </Text>
      </Form>
    </Card>
  );
};

export default ActivityReminderSettings;
