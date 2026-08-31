import { Outlet, Navigate } from 'react-router-dom';
import { Layout, Typography, Flex } from 'antd';
import { useAuthStore } from '../../store/authStore.js';
import { useThemeStore } from '../../store/themeStore.js';
import Logo from '../common/Logo.jsx';

const { Content } = Layout;
const { Title, Text } = Typography;

const AuthLayout = () => {
  const { isAuthenticated, memberships } = useAuthStore();
  // The shell backdrop now follows light/dark mode (see .auth-shell in
  // index.css) instead of always being the dark branded gradient, so the
  // logo wordmark and subtitle need to follow it too or they'd render
  // white-on-light in light mode.
  const mode = useThemeStore((state) => state.mode);
  const isDark = mode === 'dark';

  if (isAuthenticated) {
    // A multi-company account must land on the login-time company picker, not
    // straight on the dashboard. Without this, the moment login flips
    // isAuthenticated=true this redirect fired and overrode the /select-company
    // navigation, so the picker never appeared for multi-org users.
    const to = Array.isArray(memberships) && memberships.length > 1
      ? '/select-company'
      : '/dashboard';
    return <Navigate to={to} replace />;
  }

  return (
    <Layout style={{ minHeight: '100vh' }} className="auth-shell">
      <Content
        className="auth-shell"
        style={{ minHeight: '100vh' }}
      >
        <Flex justify="center" align="center" style={{ minHeight: '100vh', padding: '24px' }}>
          <div style={{ width: '100%', maxWidth: 440 }}>
            <Flex vertical justify="center" align="center" gap={14} style={{ marginBottom: 28 }}>
              <Logo size="xl" framed={!isDark} />
              <Text
                style={{
                  color: isDark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.45)',
                  fontSize: 13,
                  letterSpacing: 0.2,
                  marginTop: 4,
                }}
              >
                Office Document Management System
              </Text>
            </Flex>
            <Outlet />
          </div>
        </Flex>
      </Content>
    </Layout>
  );
};

export default AuthLayout;
