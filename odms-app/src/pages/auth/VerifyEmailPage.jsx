import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Result, Button, Spin, Typography } from 'antd';
import { CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import api from '../../services/api.js';
import Logo from '../../components/common/Logo.jsx';

const { Text } = Typography;

const VerifyEmailPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [status, setStatus] = useState('loading'); // loading | success | error
  const [data, setData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const token = searchParams.get('token');
    if (!token) {
      setStatus('error');
      setErrorMsg('No verification token found in the link.');
      return;
    }

    api.get(`/public/verify-email?token=${token}`)
      .then((res) => {
        setData(res.data.data);
        setStatus('success');
      })
      .catch((err) => {
        setStatus('error');
        setErrorMsg(err?.response?.data?.message || 'Verification failed. The link may have expired.');
      });
  }, [searchParams]);

  if (status === 'loading') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f0f2f5' }}>
        <div style={{ textAlign: 'center' }}>
          <Spin size="large" />
          <div style={{ marginTop: 16 }}>
            <Text type="secondary">Verifying your email...</Text>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 520 }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <Logo size="lg" framed />
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 40, boxShadow: '0 2px 16px rgba(0,0,0,0.08)' }}>
          {status === 'success' ? (
            <Result
              icon={<CheckCircleOutlined style={{ color: '#52c41a', fontSize: 64 }} />}
              title="Email Verified!"
              subTitle="Your email has been successfully verified. You can now log in to your account."
              extra={[
                <Button type="primary" size="large" onClick={() => navigate('/login')} key="login">
                  Go to Sign In
                </Button>,
              ]}
            />
          ) : (
            <Result
              icon={<CloseCircleOutlined style={{ color: '#ff4d4f', fontSize: 64 }} />}
              title="Verification Failed"
              subTitle={errorMsg}
              extra={[
                <Button type="primary" size="large" onClick={() => navigate('/register')} key="register">
                  Register Again
                </Button>,
                <Button onClick={() => navigate('/login')} key="login">
                  Go to Sign In
                </Button>,
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default VerifyEmailPage;
