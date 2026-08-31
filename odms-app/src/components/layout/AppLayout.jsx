import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Layout } from 'antd';
import Sidebar from './Sidebar.jsx';
import AppHeader from './AppHeader.jsx';
import ImpersonationBanner from './ImpersonationBanner.jsx';
import { useUIStore } from '../../store/uiStore.js';
import { useNotifications } from '../../hooks/useNotifications.js';
import { useSessionTimeout } from '../../hooks/useSessionTimeout.js';
import { useVisitorTracking } from '../../hooks/useVisitorTracking.js';
import { useAuth } from '../../hooks/useAuth.js';

const { Content } = Layout;

const AppLayout = () => {
  const { sidebarCollapsed } = useUIStore();
  const { fetchUser } = useAuth();

  // Refresh the signed-in user's profile on app load so plan capabilities
  // (and any role/profile changes) are always current — without forcing a
  // re-login. This is what makes super-admin plan-feature changes take effect.
  useEffect(() => {
    fetchUser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize real-time notifications
  useNotifications();

  // Initialize session timeout (auto-logout on inactivity). Default is 1 hour;
  // an org can override it via Security Settings → Session Timeout.
  useSessionTimeout();

  // Track page visits / navigation for the super-admin Visitor Logs module.
  useVisitorTracking();

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sidebar />
      <Layout style={{ marginLeft: sidebarCollapsed ? 80 : 240, transition: 'margin-left 0.2s' }}>
        <ImpersonationBanner />
        <AppHeader />
        <Content
          style={{
            margin: '24px',
            minHeight: 'calc(100vh - 64px - 48px)',
          }}
        >
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
};

export default AppLayout;
