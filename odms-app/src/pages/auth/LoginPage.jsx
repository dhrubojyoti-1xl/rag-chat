import { useState, useEffect } from 'react';
import { Card, Form, Input, Button, Typography, Divider, Space, Checkbox, message } from 'antd';
import { MailOutlined, LockOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import api from '../../services/api.js';
import { beginGoogleSignIn } from '../../services/googleSso.service.js';
import GoogleIcon from '../../components/common/GoogleIcon.jsx';

const { Title, Text } = Typography;

// Where the "Remember Me" email is persisted between sessions.
const REMEMBER_EMAIL_KEY = 'odms-remember-email';

const LoginPage = () => {
  const [loading, setLoading] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [form] = Form.useForm();
  const { login } = useAuth();

  // On load, if an email was remembered, prefill it and tick the checkbox so
  // "Remember Me" is selected by default for a returning user.
  useEffect(() => {
    const savedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY);
    if (savedEmail) {
      form.setFieldsValue({ email: savedEmail, remember: true });
    }
  }, [form]);

  // Ask the platform whether Google Sign-In is switched on. Same cheap public
  // endpoint the app already polls; failure just hides the button.
  useEffect(() => {
    api
      .get('/public/system-status')
      .then((res) => setGoogleEnabled(!!(res.data?.data?.googleSsoEnabled)))
      .catch(() => setGoogleEnabled(false));
  }, []);

  // Surface an error the Google OAuth redirect may have handed back (the API
  // sends the browser to /login?sso_error=... on failure).
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get('sso_error');
    if (err) {
      message.error(err);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      // Persist or clear the remembered email based on the checkbox.
      if (values.remember) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, values.email);
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
      await login({ email: values.email, password: values.password });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="auth-card">
      <Title level={4} style={{ textAlign: 'center', marginBottom: 8 }}>
        Sign In to Your Account
      </Title>
      <Text type="secondary" style={{ display: 'block', textAlign: 'center', marginBottom: 24 }}>
        Enter your email and password to continue
      </Text>

      <Form form={form} layout="vertical" onFinish={onFinish} size="large" autoComplete="off">
        <Form.Item
          name="email"
          rules={[
            { required: true, message: 'Email ID is required.' },
            { type: 'email', message: 'Please enter a valid Email ID.' },
            { max: 100, message: 'Email ID must not exceed 100 characters.' },
          ]}
          required
          normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
          style={{ marginBottom: 24 }}
        >
          <Input
            prefix={<MailOutlined className="auth-input-icon" style={{ color: 'var(--app-color-primary)' }} />}
            placeholder="Enter Email ID"
            maxLength={100}
          />
        </Form.Item>

        <Form.Item
          name="password"
          rules={[{ required: true, message: 'Password is required.' }]}
          required
          style={{ marginBottom: 24 }}
        >
          <Input.Password
            prefix={<LockOutlined style={{ color: 'var(--app-color-primary)' }} />}
            placeholder="Enter Password"
            maxLength={16}
          />
        </Form.Item>

        <Form.Item name="remember" valuePropName="checked" initialValue={false} style={{ marginBottom: 0, marginTop: 8 }}>
          <Checkbox>Remember Me</Checkbox>
        </Form.Item>

        <Form.Item>
          <Button type="primary" htmlType="submit" loading={loading} block>
            Sign In
          </Button>
        </Form.Item>
      </Form>

      {googleEnabled && (
        <>
          <Divider plain style={{ color: '#999', fontSize: 13 }}>or</Divider>
          <Button
            block
            size="large"
            icon={<GoogleIcon />}
            onClick={beginGoogleSignIn}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            Sign in with Google
          </Button>
        </>
      )}

      <Divider />

      <Space direction="vertical" style={{ width: '100%', textAlign: 'center' }}>
        <Link to="/forgot-password" className="forgot-password-link">
          Forgot password?
        </Link>
        <Text style={{ fontSize: 13 }}>
          Don&apos;t have an account?{' '}
          <Link to="/register" style={{ fontWeight: 600 }}>
            Register your organisation
          </Link>
        </Text>
      </Space>
    </Card>
  );
};

export default LoginPage;
