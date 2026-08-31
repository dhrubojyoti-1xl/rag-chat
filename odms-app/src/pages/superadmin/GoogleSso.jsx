import { useState, useEffect } from 'react';
import {
  Card, Form, Input, Switch, Button, Typography, Divider, Space, Tag, Alert, message, Spin,
} from 'antd';
import { GoogleOutlined, CopyOutlined, CheckCircleFilled } from '@ant-design/icons';
import { getGoogleSsoSettings, updateGoogleSsoSettings } from '../../services/googleSso.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Title, Text, Paragraph } = Typography;

// Shown in the secret field when a secret already exists. Submitting it
// unchanged tells the API to keep the stored secret (it's never sent back to us
// in the clear), mirroring the SMTP settings page.
const SECRET_PLACEHOLDER = '••••••••••••••••••••';

const GoogleSso = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [meta, setMeta] = useState({ hasSecret: false, redirectUri: '', configured: false });

  const load = async () => {
    setLoading(true);
    try {
      const res = await getGoogleSsoSettings();
      const d = res.data?.data || {};
      setMeta({ hasSecret: !!d.hasSecret, redirectUri: d.redirectUri || '', configured: !!d.configured });
      form.setFieldsValue({
        enabled: !!d.enabled,
        clientId: d.clientId || '',
        // Only show the placeholder if a secret is actually stored.
        clientSecret: d.hasSecret ? SECRET_PLACEHOLDER : '',
      });
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load Google SSO settings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (values) => {
    setSaving(true);
    try {
      const payload = {
        enabled: values.enabled,
        clientId: (values.clientId || '').trim(),
      };
      // Only send the secret if the admin actually typed a new one — an
      // untouched placeholder means "keep the existing secret".
      if (values.clientSecret && values.clientSecret !== SECRET_PLACEHOLDER) {
        payload.clientSecret = values.clientSecret;
      }
      await updateGoogleSsoSettings(payload);
      message.success('Google SSO settings saved');
      await load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save Google SSO settings'));
    } finally {
      setSaving(false);
    }
  };

  const copyRedirect = () => {
    navigator.clipboard?.writeText(meta.redirectUri).then(
      () => message.success('Redirect URI copied'),
      () => message.error('Could not copy'),
    );
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }

  // No maxWidth on the wrapper: the page was capped at 720px, so on a wide
  // screen the form stopped there and left the rest of the content area empty.
  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>
        <GoogleOutlined style={{ marginRight: 8 }} />Google SSO
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        Let people sign in to Dizola with their Google account. Applies to every organisation.
      </Paragraph>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 20 }}
        message="Before enabling"
        description={
          <span>
            Create an OAuth client in Google Cloud Console (APIs &amp; Services → Credentials),
            then paste the <b>Authorized redirect URI</b> shown below into it. Only users who already
            have a Dizola account can sign in — Google verifies identity, it doesn&apos;t create accounts.
          </span>
        }
      />

      <Card>
        <Form form={form} layout="vertical" onFinish={handleSave} requiredMark={false}>
          <Divider orientation="left" style={{ marginTop: 0 }}>Sign-in method</Divider>

          <Form.Item
            name="enabled"
            valuePropName="checked"
            label="Enable Google Sign-In"
            extra="When on, every organisation sees a “Sign in with Google” button on the login page. Turning it off hides the button immediately — no one is logged out."
          >
            <Switch checkedChildren="ON" unCheckedChildren="OFF" />
          </Form.Item>

          <Divider orientation="left">Google OAuth credentials</Divider>

          <Form.Item
            name="clientId"
            label="Client ID"
            rules={[{ max: 200 }]}
          >
            <Input placeholder="xxxxxx.apps.googleusercontent.com" style={{ fontFamily: 'monospace' }} />
          </Form.Item>

          <Form.Item
            name="clientSecret"
            label="Client secret"
            extra="Encrypted at rest and never shown again. Leave unchanged to keep the current secret."
          >
            <Input.Password placeholder="GOCSPX-…" autoComplete="new-password" style={{ fontFamily: 'monospace' }} />
          </Form.Item>

          <Form.Item label="Authorized redirect URI" extra="Paste this into Google Cloud Console. It must match exactly.">
            <Space.Compact style={{ width: '100%' }}>
              <Input readOnly value={meta.redirectUri} style={{ fontFamily: 'monospace', color: '#555' }} />
              <Button icon={<CopyOutlined />} onClick={copyRedirect}>Copy</Button>
            </Space.Compact>
          </Form.Item>

          <div style={{ margin: '12px 0 20px' }}>
            {meta.configured ? (
              <Tag color="success" icon={<CheckCircleFilled />}>Configured</Tag>
            ) : (
              <Tag>Not configured</Tag>
            )}
          </div>

          <Space>
            <Button type="primary" htmlType="submit" loading={saving}>Save settings</Button>
            <Button onClick={load} disabled={saving}>Reset</Button>
          </Space>
        </Form>
      </Card>

      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 12 }}>
        All changes are recorded in Platform Audit Logs.
      </Text>
    </div>
  );
};

export default GoogleSso;
