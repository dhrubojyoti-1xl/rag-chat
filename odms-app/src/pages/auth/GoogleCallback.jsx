import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Spin, Result, Button, Typography } from 'antd';
import { message } from 'antd';
import { useAuthStore } from '../../store/authStore.js';
import { exchangeGoogleToken } from '../../services/googleSso.service.js';

const { Text } = Typography;

/**
 * Landing page for the Google OAuth round-trip. The API redirects the browser
 * here with a 60-second handoff token in the URL fragment (#t=...). Fragments
 * never reach a server or a Referer header, so the token can't leak in transit.
 *
 * We trade it for a real session and then follow the SAME branching as password
 * login — including the 2FA screens — so Google SSO can't bypass an org's 2FA
 * policy.
 */
const GoogleCallback = () => {
  const navigate = useNavigate();
  const setLoginResponse = useAuthStore((s) => s.setLoginResponse);
  const [error, setError] = useState('');
  // React 18 StrictMode double-invokes effects in dev; the handoff token is
  // single-use, so guard against a second exchange consuming a dead token.
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const token = new URLSearchParams(window.location.hash.slice(1)).get('t');
    // Strip the token from the address bar immediately.
    window.history.replaceState(null, '', window.location.pathname);

    if (!token) {
      setError('This sign-in link is missing or has expired. Please try again.');
      return;
    }

    (async () => {
      try {
        const res = await exchangeGoogleToken(token);
        const data = res.data.data;
        setLoginResponse(data);

        if (data.requires2FA) {
          navigate('/2fa/verify', { replace: true });
        } else if (data.requires2FASetup) {
          navigate('/2fa/setup', { replace: true });
        } else {
          message.success('You have been signed in.');
          navigate('/dashboard', { replace: true });
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Google sign-in could not be completed.');
      }
    })();
  }, [navigate, setLoginResponse]);

  if (error) {
    return (
      <Card>
        <Result
          status="warning"
          title="Google sign-in failed"
          subTitle={error}
          extra={
            <Button type="primary" onClick={() => navigate('/login', { replace: true })}>
              Back to Sign In
            </Button>
          }
        />
      </Card>
    );
  }

  return (
    <Card>
      <div style={{ textAlign: 'center', padding: '32px 0' }}>
        <Spin size="large" />
        <div style={{ marginTop: 16 }}>
          <Text type="secondary">Completing Google sign-in…</Text>
        </div>
      </div>
    </Card>
  );
};

export default GoogleCallback;
