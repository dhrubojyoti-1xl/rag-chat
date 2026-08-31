import { useState, useEffect } from 'react';
import {
  Card, Form, Input, InputNumber, Switch, Button, Space, Typography,
  message, Alert, Row, Col, Divider, Tag,
} from 'antd';
import {
  MailOutlined, SaveOutlined, SendOutlined, CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Title, Text } = Typography;
const PW_PLACEHOLDER = '********';

// Master-admin SMTP (email delivery) settings. Lets the platform owner switch
// the outbound mail provider at runtime if the active account gets blocked /
// rate-limited — no redeploy. Toggle the DB override off to fall back to .env.
const SmtpSettings = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [meta, setMeta] = useState({ activeSource: 'env', lastVerifiedAt: null, lastError: null });
  const [testTo, setTestTo] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await superadminService.getSmtpSettings();
      const d = res.data?.data || {};
      form.setFieldsValue({
        enabled: d.enabled,
        host: d.host,
        port: d.port || 587,
        secure: d.secure,
        username: d.username,
        password: d.hasPassword ? PW_PLACEHOLDER : '',
        fromEmail: d.fromEmail,
        fromName: d.fromName,
      });
      setMeta({
        activeSource: d.activeSource,
        lastVerifiedAt: d.lastVerifiedAt,
        lastError: d.lastError,
      });
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load SMTP settings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (values) => {
    setSaving(true);
    try {
      const payload = { ...values };
      // Don't send the masked placeholder back — that tells the API to keep
      // the stored password unchanged.
      if (payload.password === PW_PLACEHOLDER) delete payload.password;
      const res = await superadminService.updateSmtpSettings(payload);
      const d = res.data?.data || {};
      setMeta({ activeSource: d.activeSource, lastVerifiedAt: d.lastVerifiedAt, lastError: d.lastError });
      message.success('SMTP settings saved');
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save SMTP settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!testTo) {
      message.warning('Enter a recipient email for the test');
      return;
    }
    setTesting(true);
    try {
      await superadminService.testSmtp(testTo);
      message.success(`Test email sent to ${testTo}`);
      load(); // refresh "last verified"
    } catch (err) {
      message.error(getErrorMessage(err, 'Test email failed — check the settings'));
      load();
    } finally {
      setTesting(false);
    }
  };

  const isDb = meta.activeSource === 'database';

  return (
    <Card loading={loading}>
      <Space align="start">
        <MailOutlined className="dark-icon-white" style={{ fontSize: 22, color: '#1890ff' }} />
        <div>
          <Title level={4} style={{ margin: 0 }}>SMTP (Email delivery)</Title>
          <Text type="secondary">
            Configure the SMTP server used for ALL outbound emails (invites, password resets,
            reports, notifications). If the current mail account is blocked or rate-limited,
            switch to a different provider here — no redeploy needed. Leave the override toggle
            off to fall back to the <code>.env</code> config.
          </Text>
        </div>
      </Space>

      <Alert
        style={{ margin: '16px 0' }}
        type={isDb ? 'success' : 'info'}
        showIcon
        message={
          <Space wrap>
            <span>Active source: <strong>{isDb ? 'Database config' : '.env config'}</strong></span>
            {meta.lastVerifiedAt && (
              <Tag icon={<CheckCircleOutlined />} color="green">
                last verified {formatDateTime(meta.lastVerifiedAt)}
              </Tag>
            )}
            {meta.lastError && (
              <Tag icon={<CloseCircleOutlined />} color="red">last error: {meta.lastError}</Tag>
            )}
          </Space>
        }
      />

      {/* `name` on the Form prefixes every field's DOM id (e.g. smtp_enabled)
          so the "enabled" Switch here doesn't collide with the "enabled"
          Switch in UsageReportSettings on the same page — otherwise both
          labels resolved to the same htmlFor and clicking one toggled the
          other (the tester's screenshot). */}
      <Form form={form} name="smtp" layout="vertical" onFinish={handleSave}>
        <Form.Item
          name="enabled"
          label="DB override enabled"
          valuePropName="checked"
          tooltip="When on, these database settings are used. When off, the app uses the .env SMTP config."
        >
          <Switch />
        </Form.Item>

        <Form.Item
          name="host"
          label="SMTP host"
          rules={[{ required: true, message: 'SMTP host is required' }]}
        >
          <Input placeholder="smtp-relay.example.com" />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item name="port" label="Port" rules={[{ required: true }]}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} placeholder="587" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="secure" label="Use SSL/TLS (port 465)" valuePropName="checked">
              <Switch />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item name="username" label="Username">
              <Input placeholder="apikey / smtp user" autoComplete="off" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="password" label="Password">
              <Input.Password placeholder="••••••••" autoComplete="new-password" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={16}>
          <Col xs={24} sm={12}>
            <Form.Item name="fromEmail" label="From email" rules={[{ type: 'email' }]} normalize={(v) => (typeof v === 'string' ? v.trim() : v)}>
              <Input placeholder="noreply@yourdomain.com" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="fromName" label="From name">
              <Input placeholder="Your Platform" />
            </Form.Item>
          </Col>
        </Row>

        <Divider />

        <Row gutter={16} align="middle">
          <Col>
            <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saving}>
              Save SMTP settings
            </Button>
          </Col>
          <Col flex="auto">
            <Input
              placeholder="recipient@example.com"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              style={{ maxWidth: 280 }}
            />
          </Col>
          <Col>
            <Button icon={<SendOutlined />} loading={testing} onClick={handleTest}>
              Send test
            </Button>
          </Col>
        </Row>

        <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
          Tip: always click <strong>Send test</strong> before relying on a new config — the test
          email verifies the credentials actually work without breaking real notifications. To
          return to the <code>.env</code> config without losing these values, just turn
          <strong> DB override enabled</strong> off and save.
        </Text>
      </Form>
    </Card>
  );
};

export default SmtpSettings;
