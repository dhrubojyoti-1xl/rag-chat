import { useState } from 'react';
import { Card, Form, Input, Button, Typography, Space, message, Steps, Layout, Flex } from 'antd';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore.js';
import authService from '../../services/auth.service.js';
import { ROLES } from '../../utils/constants.js';
import { rules, getErrorMessage, toastMessages } from '../../utils/validation.js';
import Logo from '../../components/common/Logo.jsx';

const { Content } = Layout;

const { Title, Text, Paragraph } = Typography;

const TwoFactorSetup = () => {
  const [step, setStep] = useState(0);
  const [qrCode, setQrCode] = useState('');
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const { tempToken, accessToken, isAuthenticated, setLoginResponse } = useAuthStore();
  const navigate = useNavigate();

  // Use tempToken (login flow) or accessToken (reconfigure from profile)
  const token = tempToken || accessToken;
  const isReconfigure = !tempToken && isAuthenticated;

  const generateQR = async () => {
    if (!token) {
      message.error('Session expired. Please log in again.');
      navigate('/login');
      return;
    }
    setLoading(true);
    try {
      const response = await authService.setup2FA({ tempToken: token });
      const data = response.data.data;
      setQrCode(data.qrCode);
      setSecret(data.secret);
      setStep(1);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to generate 2FA'));
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (values) => {
    setLoading(true);
    try {
      const response = await authService.confirm2FASetup({
        tempToken: token,
        code: values.code,
      });
      const data = response.data.data;
      setLoginResponse(data);

      if (isReconfigure) {
        message.success(toastMessages.twoFASetupComplete);
        navigate('/settings/profile');
      } else {
        message.success(toastMessages.twoFASetupComplete);
        if (data.user?.role?.name === ROLES.SUPER_ADMIN) {
          navigate('/superadmin/organizations');
        } else if (Array.isArray(data.memberships) && data.memberships.length > 1) {
          // Multi-org account → let them choose which company to open, matching
          // the login and 2FA-verify redirects (otherwise the company picker is
          // skipped on the first login when 2FA setup is required).
          navigate('/select-company');
        } else {
          navigate('/dashboard');
        }
      }
    } catch (error) {
      message.error(getErrorMessage(error, toastMessages.twoFAInvalidCode));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout style={{ minHeight: '100vh', background: '#f0f2f5' }}>
      <Content>
        <Flex justify="center" align="center" style={{ minHeight: '100vh', padding: '24px' }}>
          <div style={{ width: '100%', maxWidth: 440 }}>
            {!isReconfigure && (
              <Flex justify="center" align="center" gap={12} style={{ marginBottom: 32 }}>
                <Logo size="lg" framed />
                
              </Flex>
            )}
            <Card>
              <Title level={4} style={{ textAlign: 'center', marginBottom: 24 }}>
                <SafetyCertificateOutlined /> {isReconfigure ? 'Reconfigure' : 'Setup'} Two-Factor Authentication
              </Title>

              <Paragraph type="secondary" style={{ textAlign: 'center' }}>
                {isReconfigure
                  ? 'Scan the new QR code with your authenticator app to reconfigure 2FA.'
                  : 'Two-factor authentication is required for your account security.'}
              </Paragraph>

              {isReconfigure && (
                <Button type="link" onClick={() => navigate('/settings/profile')} style={{ padding: 0, marginBottom: 16 }}>
                  &larr; Back to Profile
                </Button>
              )}

              <Steps
                current={step}
                size="small"
                style={{ marginBottom: 24 }}
                items={[
                  { title: 'Generate' },
                  { title: 'Scan QR' },
                  { title: 'Verify' },
                ]}
              />

              {step === 0 && (
                <Button type="primary" block size="large" onClick={generateQR} loading={loading}>
                  Generate QR Code
                </Button>
              )}

              {step === 1 && (
                <Space direction="vertical" style={{ width: '100%' }} align="center">
                  <Text>Scan this QR code with an authenticator app:</Text>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: 'center' }}>
                    Use <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>,{' '}
                    <strong>Authy</strong>, <strong>1Password</strong>, or any TOTP-compatible app.
                  </Text>
                  {qrCode && <img src={qrCode} alt="2FA QR Code" style={{ maxWidth: 200 }} />}
                  <Text type="secondary" style={{ fontSize: 12, textAlign: 'center' }}>
                    Can&apos;t scan? Enter this key manually in your app:
                  </Text>
                  <Text type="secondary" copyable style={{ fontSize: 12 }}>
                    {secret}
                  </Text>

                  <Form onFinish={verifyCode} style={{ width: '100%', marginTop: 16 }}>
                    <Form.Item
                      name="code"
                      rules={rules.twoFACode()}
                      required
                    >
                      <Input
                        placeholder="000000"
                        maxLength={6}
                        size="large"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        style={{ textAlign: 'center', fontSize: 24, letterSpacing: 8 }}
                        onKeyDown={(e) => {
                          if (!/[0-9]/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !e.ctrlKey && !e.metaKey) {
                            e.preventDefault();
                          }
                        }}
                      />
                    </Form.Item>
                    <Button type="primary" htmlType="submit" loading={loading} block size="large">
                      Verify & Complete Setup
                    </Button>
                  </Form>
                </Space>
              )}
            </Card>
          </div>
        </Flex>
      </Content>
    </Layout>
  );
};

export default TwoFactorSetup;
