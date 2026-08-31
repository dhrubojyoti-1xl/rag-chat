import { useState } from 'react';
import { Card, Form, Input, Button, Typography, message, Result } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { Link, useSearchParams } from 'react-router-dom';
import authService from '../../services/auth.service.js';
import { getErrorMessage, rules } from '../../utils/validation.js';

const { Title, Text } = Typography;

const ResetPassword = () => {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  if (!token) {
    return (
      <Card>
        <Result
          status="error"
          title="Invalid Reset Link"
          subTitle="This password reset link is invalid or has expired. Please request a new one."
          extra={
            <Link to="/forgot-password">
              <Button type="primary">Request New Link</Button>
            </Link>
          }
        />
      </Card>
    );
  }

  const onFinish = async (values) => {
    if (values.newPassword !== values.confirmPassword) {
      message.error('Passwords do not match. Please try again.');
      return;
    }
    setLoading(true);
    try {
      await authService.resetPassword({
        token,
        newPassword: values.newPassword,
      });
      setSuccess(true);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to reset password'));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <Card>
        <Result
          status="success"
          title="Password Reset Successful"
          subTitle="Your password has been updated. You can now log in with your new password."
          extra={
            <Link to="/login">
              <Button type="primary" size="large">Go to Sign In</Button>
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <Card>
      <Title level={4} style={{ textAlign: 'center', marginBottom: 8 }}>
        Set New Password
      </Title>
      <Text type="secondary" style={{ display: 'block', textAlign: 'center', marginBottom: 24 }}>
        Enter your new password below
      </Text>
      <Form layout="vertical" onFinish={onFinish} size="large">
        <Form.Item
          name="newPassword"
          label="New Password"
          required
          rules={rules.password('New Password')}
        >
          <Input.Password
            prefix={<LockOutlined style={{ color: 'var(--app-color-primary)' }} />}
            placeholder="Enter New Password"
          />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label="Confirm New Password"
          dependencies={['newPassword']}
          required
          rules={[
            { required: true, message: 'Confirm New Password is required.' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('newPassword') === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error('Passwords do not match.'));
              },
            }),
          ]}
        >
          <Input.Password
            prefix={<LockOutlined style={{ color: 'var(--app-color-primary)' }} />}
            placeholder="Re-enter New Password"
          />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={loading} block>
          Reset Password
        </Button>
      </Form>
      <div style={{ textAlign: 'center', marginTop: 16 }}>
        <Link to="/login">Back to Sign In</Link>
      </div>
    </Card>
  );
};

export default ResetPassword;
