import { useState, useEffect } from 'react';
import {
  Card, Form, InputNumber, TimePicker, Switch, Button, Space, Typography,
  message, Input, Row, Col, Divider,
} from 'antd';
import {
  NotificationOutlined, SaveOutlined, SendOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Title, Text } = Typography;

// Master-admin config for inactivity reminders. Nudges users who haven't logged
// in for a while; optionally escalates to the org admin once dormancy stretches
// further. Both timers reset on the user's next login.
const InactivityReminderSettings = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [notifyAdmin, setNotifyAdmin] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getInactivityReminderSettings();
      const d = res.data?.data || {};
      form.setFieldsValue({
        enabled: d.enabled,
        userAfterDays: d.userAfterDays ?? 7,
        notifyAdmin: d.notifyAdmin ?? true,
        adminAfterDays: d.adminAfterDays ?? 30,
        sendTime: dayjs().hour(d.sendHour ?? 9).minute(d.sendMinute ?? 0),
        timezone: d.timezone || 'Asia/Kolkata',
      });
      setNotifyAdmin(d.notifyAdmin ?? true);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load inactivity settings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (values) => {
    // Guard: admin escalation must be >= the user reminder threshold.
    if (values.notifyAdmin && values.adminAfterDays < values.userAfterDays) {
      message.error('Escalate-to-admin days must be at least the user-reminder days.');
      return;
    }
    setSaving(true);
    try {
      const { sendTime, ...rest } = values;
      await superadminService.updateInactivityReminderSettings({
        ...rest,
        sendHour: sendTime ? sendTime.hour() : 9,
        sendMinute: sendTime ? sendTime.minute() : 0,
      });
      message.success('Inactivity reminder settings saved');
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunning(true);
    try {
      const res = await superadminService.runInactivityReminders();
      const r = res.data?.data || {};
      message.success(
        `Done — ${r.userEmails || 0} user nudges, ${r.adminEmails || 0} admin alerts (${r.candidates || 0} candidates)`,
      );
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to send inactivity reminders'));
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card loading={loading}>
      <Space align="start">
        <NotificationOutlined className="dark-icon-white" style={{ fontSize: 22, color: '#1890ff' }} />
        <div>
          <Title level={4} style={{ margin: 0 }}>Inactivity Reminders</Title>
          <Text type="secondary">
            Send a friendly reminder to users who haven&apos;t logged in for a while, and
            (optionally) alert their organisation&apos;s admin once the inactivity stretches
            further. Both timers reset automatically the next time the user logs in.
          </Text>
        </div>
      </Space>

      {/* `name` prefixes every field's DOM id (e.g. inactivityReminder_enabled)
          so this form's toggles don't collide with the other three Switch
          forms on the same page — same fix as SmtpSettings / UsageReport. */}
      <Form
        form={form}
        name="inactivityReminder"
        layout="vertical"
        onFinish={handleSave}
        style={{ marginTop: 16 }}
        onValuesChange={(c) => { if ('notifyAdmin' in c) setNotifyAdmin(c.notifyAdmin); }}
      >
        <Form.Item name="enabled" label="Enable inactivity reminders" valuePropName="checked">
          <Switch />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item
              name="userAfterDays"
              label="Email the user after this many inactive days"
              rules={[{ required: true }]}
              extra="A single email is sent — the next reminder only fires after the user logs in again and goes quiet a second time."
            >
              <InputNumber min={1} max={365} style={{ width: '100%' }} addonAfter="days without logging in" />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item
              name="sendTime"
              label="Send time"
              tooltip="Time of day (local to the timezone)"
            >
              <TimePicker format="HH:mm" showNow={false} needConfirm={false} style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="timezone" label="Timezone">
              <Input placeholder="Asia/Kolkata" />
            </Form.Item>
          </Col>
        </Row>

        <Divider />

        <Form.Item name="notifyAdmin" valuePropName="checked" style={{ marginBottom: 8 }}>
          <Switch checkedChildren="ON" unCheckedChildren="OFF" /> &nbsp;
          <Text strong>Also alert the organisation&apos;s admin</Text>
        </Form.Item>

        {notifyAdmin && (
          <Form.Item
            name="adminAfterDays"
            label="Escalate to admin after this many inactive days"
            extra="Must be at least the user-reminder value — otherwise the admin would be alerted about a user who never even got their first nudge."
          >
            <InputNumber min={1} max={365} style={{ width: '100%', maxWidth: 360 }} addonAfter="days without logging in" />
          </Form.Item>
        )}

        <Divider />

        <Space>
          <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saving}>
            Save inactivity settings
          </Button>
          <Button icon={<SendOutlined />} loading={running} onClick={handleRunNow}>
            Send now
          </Button>
        </Space>

        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          Tip: the cron is fire-and-forget — no need to restart anything after saving. Changes
          apply on the next daily run.
        </Text>
      </Form>
    </Card>
  );
};

export default InactivityReminderSettings;
