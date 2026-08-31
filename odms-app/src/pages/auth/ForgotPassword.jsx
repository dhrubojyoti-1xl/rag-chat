import { useState } from 'react';
import { Card, Form, Input, Button, Typography, message, Result } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import authService from '../../services/auth.service.js';
import { rules, getErrorMessage, toastMessages } from '../../utils/validation.js';

const { Title } = Typography;

const ForgotPassword = () => {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await authService.forgotPassword(values.email);
      setSent(true);
    } catch (error) {
      const status = error.response?.status;
      const backendMessage = error.response?.data?.message;
      if (status === 404) {
        // Backend returns 404 when the email isn't registered — show its
        // message so the user knows to correct or contact admin.
        message.error(backendMessage || 'No account is registered with this email.');
      } else if (status === 429) {
        message.error('Too many requests. Please try again after a few minutes.');
      } else {
        message.error(getErrorMessage(error, 'Failed to send reset email. Please try again later.'));
      }
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <Card className="auth-card">
        <Result
          status="success"
          title="Reset Email Sent"
          subTitle="Check your inbox for password reset instructions."
          extra={<Link to="/login"><Button type="primary">Back to Sign In</Button></Link>}
        />
      </Card>
    );
  }

  return (
    <Card className="auth-card">
      <Title level={4} style={{ textAlign: 'center', marginBottom: 24 }}>
        Reset Your Password
      </Title>
      <Form layout="vertical" onFinish={onFinish} size="large">
        <Form.Item
          name="email"
          rules={rules.email()}
          style={{ marginBottom: 24 }}
        >
          <Input
            prefix={<MailOutlined className="auth-input-icon" style={{ color: 'var(--app-color-primary)' }} />}
            placeholder="Enter Email ID"
            maxLength={100}
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} block style={{ marginTop: 8 }}>
          Send Reset Link
        </Button>
      </Form>
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Link to="/login">Back to Sign In</Link>
      </div>
    </Card>
  );
};

export default ForgotPassword;
