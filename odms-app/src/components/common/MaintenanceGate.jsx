import { useState, useEffect, useRef } from 'react';
import { Result, Button, Spin, Typography } from 'antd';
import { ToolOutlined, ReloadOutlined } from '@ant-design/icons';
import { io } from 'socket.io-client';
import dayjs from 'dayjs';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../../services/api.js';
import { useAuthStore } from '../../store/authStore.js';

const { Paragraph, Text } = Typography;

// Routes that must stay reachable even during maintenance, so the Master Admin
// can still sign in (we can't know someone is a super admin until AFTER they
// log in) and the frontend can complete its own logout.
const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/2fa'];

/**
 * MaintenanceGate
 * Sits above the entire app. On mount (and every 20s after) it pings the
 * unauthenticated /public/system-status endpoint.
 *
 * When maintenance is active, every user EXCEPT the Master Admin (super_admin)
 * is logged out and shown a full maintenance screen — they cannot use the
 * platform until it's turned off. The Master Admin is exempt and keeps full
 * access so they can carry out the maintenance and flip it back off.
 *
 * Auth routes stay reachable so the Master Admin can sign in during maintenance.
 *
 * Polling means the screen appears/disappears on its own as maintenance
 * starts/ends. The first fetch is non-blocking: if it fails, we render children
 * so a flaky status endpoint never locks everyone out on its own.
 */
// Safety poll. Keeps the gate honest even if a precise transition timer is
// missed (tab was asleep, clock skew, etc.). Short enough that any scheduled
// start/end is reflected within this window at worst.
const POLL_INTERVAL_MS = 20 * 1000;

const MaintenanceGate = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);
  const isSuperAdmin = user?.role?.name === 'super_admin';

  const [status, setStatus] = useState(null);
  const [checked, setChecked] = useState(false);
  // Holds the latest status-fetch fn so the socket listener (a separate
  // effect) can trigger an immediate re-check without re-subscribing.
  const recheckRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let pollId = null;
    let transitionId = null;

    const fetchStatus = async () => {
      try {
        const res = await api.get('/public/system-status');
        if (cancelled) return;
        // ApiResponse wraps payload in { data: { ... } }
        const data = res.data?.data || res.data;
        setStatus(data);

        // Schedule a precise one-shot re-check at the next transition so the
        // maintenance page appears/disappears exactly when the scheduled
        // start (or end) arrives — not up to a poll-interval late.
        if (transitionId) {
          clearTimeout(transitionId);
          transitionId = null;
        }
        const now = Date.now();
        const candidates = [];
        if (data?.maintenanceStartAt) {
          const t = new Date(data.maintenanceStartAt).getTime();
          if (t > now) candidates.push(t);
        }
        if (data?.maintenanceEndAt) {
          const t = new Date(data.maintenanceEndAt).getTime();
          if (t > now) candidates.push(t);
        }
        if (candidates.length) {
          const next = Math.min(...candidates);
          // +1s buffer so the server has definitely crossed the boundary.
          // Cap at setTimeout's safe max; the safety poll covers anything
          // further out anyway.
          const delay = Math.min(next - now + 1000, 2 ** 31 - 1);
          transitionId = setTimeout(fetchStatus, delay);
        }
      } catch {
        // Fail open — don't block the app if the status endpoint is down
        if (!cancelled) setStatus(null);
      } finally {
        if (!cancelled) setChecked(true);
      }
    };

    recheckRef.current = fetchStatus;
    fetchStatus();
    pollId = setInterval(fetchStatus, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      recheckRef.current = null;
      if (pollId) clearInterval(pollId);
      if (transitionId) clearTimeout(transitionId);
    };
  }, []);

  // Instant propagation: the API broadcasts `maintenance:changed` whenever the
  // super admin saves settings or a scheduled window auto-expires. We open our
  // own socket here (no auth needed — the server accepts anonymous sockets) so
  // even logged-out visitors on the login page flip in/out of maintenance
  // immediately, instead of waiting for the safety poll.
  useEffect(() => {
    const socketUrl = import.meta.env.VITE_API_URL || '/';
    const socket = io(socketUrl, { transports: ['websocket'] });
    socket.on('maintenance:changed', () => {
      recheckRef.current?.();
    });
    return () => socket.disconnect();
  }, []);

  const active = !!status?.maintenanceMode;
  const onAuthRoute = AUTH_PATHS.some((p) => location.pathname.startsWith(p));

  // Log out any still-signed-in non-super-admin the moment maintenance is
  // active, so the client session matches the maintenance screen they now see.
  // Maintenance is enforced HERE on the frontend — the API no longer hard-blocks
  // requests (maintenanceGuard is a pass-through), which is exactly why auth
  // routes below stay reachable so the Master Admin can always sign back in.
  useEffect(() => {
    if (active && isAuthenticated && !isSuperAdmin) {
      logout();
    }
  }, [active, isAuthenticated, isSuperAdmin, logout]);

  // Initial paint: don't flash the app before we know the answer.
  if (!checked) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Spin size="large" />
      </div>
    );
  }

  // Master Admin, maintenance off, or an auth route (so the Master Admin can
  // still sign in) → render the app normally.
  if (!active || isSuperAdmin || onAuthRoute) {
    return children;
  }

  // Maintenance ON for a non-super-admin → full-screen block. They've been
  // logged out; this is the only thing they can see until it's turned off.
  const platformName = status.platformName || 'The platform';
  const endsAt = status.maintenanceEndAt
    ? dayjs(status.maintenanceEndAt).format('MMM D, YYYY hh:mm A')
    : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f4f5f7', padding: 24 }}>
      <Result
        icon={<ToolOutlined style={{ color: '#faad14' }} />}
        title={`${platformName} is under maintenance`}
        subTitle={
          <div style={{ maxWidth: 460, margin: '0 auto' }}>
            <Paragraph type="secondary">
              We&apos;re performing scheduled maintenance and the platform is temporarily unavailable.
              You&apos;ve been signed out — please sign in again once maintenance is complete.
            </Paragraph>
            {endsAt && (
              <Paragraph>
                <Text strong>Expected back:</Text> {endsAt}
              </Paragraph>
            )}
          </div>
        }
        extra={
          <Button icon={<ReloadOutlined />} onClick={() => navigate('/login')}>
            Back to Sign In
          </Button>
        }
      />
    </div>
  );
};

export default MaintenanceGate;
