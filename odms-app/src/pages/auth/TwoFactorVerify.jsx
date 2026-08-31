import { useState } from 'react';
import { Card, Form, Input, Button, Typography, message, Layout, Flex } from 'antd';
import { SafetyCertificateOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { useAuthStore } from '../../store/authStore.js';
import { rules } from '../../utils/validation.js';
import Logo from '../../components/common/Logo.jsx';

const { Title, Text, Paragraph } = Typography;
const { Content } = Layout;

const TwoFactorVerify = () => {
  const [loading, setLoading] = useState(false);
  const { verify2FA } = useAuth();
  const { logout: clearAuth } = useAuthStore();
  const navigate = useNavigate();

  const handleBackToLogin = () => {
    clearAuth();
    navigate('/login');
  };

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await verify2FA(values.code);
    } catch {
      // Error already shown by useAuth hook
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout style={{ minHeight: '100vh', background: '#f0f2f5' }}>
      <Content>
        <Flex justify="center" align="center" style={{ minHeight: '100vh', padding: '24px' }}>
          <div style={{ width: '100%', maxWidth: 440 }}>
            <Flex justify="center" align="center" gap={12} style={{ marginBottom: 32 }}>
              <Logo size="lg" framed />
              
            </Flex>
            <Card>
              <Title level={4} style={{ textAlign: 'center', marginBottom: 8 }}>
                <SafetyCertificateOutlined /> Two-Factor Verification
              </Title>

              <Paragraph type="secondary" style={{ textAlign: 'center', marginBottom: 24 }}>
                Enter the 6-digit code from your authenticator app.
              </Paragraph>

              <Form onFinish={onFinish} layout="vertical">
                <Form.Item
                  name="code"
                  rules={rules.twoFACode()}
                  style={{ marginBottom: 32 }}
                >
                  <Input
                    placeholder="000000"
                    maxLength={6}
                    size="large"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    style={{ textAlign: 'center', fontSize: 28, letterSpacing: 10 }}
                    autoFocus
                    onKeyDown={(e) => {
                      if (!/[0-9]/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                      }
                    }}
                  />
                </Form.Item>

                <Button type="primary" htmlType="submit" loading={loading} block size="large">
                  Verify
                </Button>
              </Form>

              <div style={{ textAlign: 'center', marginTop: 16 }}>
                <Button
                  type="link"
                  icon={<ArrowLeftOutlined />}
                  onClick={handleBackToLogin}
                  style={{ padding: 0 }}
                >
                  Back to Sign In
                </Button>
              </div>
            </Card>
          </div>
        </Flex>
      </Content>
    </Layout>
  );
};

export default TwoFactorVerify;
