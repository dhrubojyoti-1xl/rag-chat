import { Result, Button, Typography } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import { Link, useLocation } from 'react-router-dom';
import Logo from '../../components/common/Logo.jsx';

const { Text } = Typography;

const PendingVerification = () => {
  const location = useLocation();
  const email = location.state?.email || 'your email';
  const plan = location.state?.plan || 'free';

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 520 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <Logo size="lg" framed />
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 40, boxShadow: '0 2px 16px rgba(0,0,0,0.08)' }}>
          <Result
            icon={<MailOutlined style={{ color: 'var(--app-color-primary)', fontSize: 64 }} />}
            title="Check Your Email!"
            subTitle={
              <div>
                <Text>We sent a verification link to <strong>{email}</strong></Text>
                <br /><br />
                <Text type="secondary">
                  Please verify your email address to activate your account. The link expires in 24 hours.
                </Text>
                <br /><br />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  We also sent your login credentials separately — you'll need them after verification.
                </Text>
              </div>
            }
            extra={[
              <Link to="/login" key="login">
                <Button type="primary" size="large">Go to Sign In</Button>
              </Link>,
            ]}
          />
          <div style={{ textAlign: 'center', marginTop: 8 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Didn't receive the email? Check your spam folder or{' '}
              <Link to="/register">register again</Link>.
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PendingVerification;
