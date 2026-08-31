import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { message } from 'antd';
import { useNotificationStore } from '../store/notificationStore.js';
import { useAuthStore } from '../store/authStore.js';
import api from '../services/api.js';

let socket = null;

export const useNotifications = () => {
  const { user, logout } = useAuthStore();
  const { addNotification, setNotifications, setUnreadCount } = useNotificationStore();

  // Fetch initial notifications + unread count on mount. The badge is driven
  // by the dedicated /unread-count endpoint (true total) — NOT by the length
  // of the first page of items, which would under-count past page 1.
  useEffect(() => {
    if (!user) return;

    const fetchInitial = async () => {
      try {
        const [listRes, countRes] = await Promise.all([
          api.get('/notifications', { params: { page: 1, limit: 20 } }),
          api.get('/notifications/unread-count'),
        ]);
        setNotifications(listRes.data.data?.data || []);
        setUnreadCount(countRes.data?.data?.unreadCount ?? 0);
      } catch (err) {
        console.error('Failed to fetch initial notifications:', err.message);
      }
    };

    fetchInitial();
  }, [user, setNotifications, setUnreadCount]);

  // Socket.io real-time listener
  useEffect(() => {
    if (!user) return;

    const socketUrl = import.meta.env.VITE_API_URL || '/';
    socket = io(socketUrl, {
      transports: ['websocket'],
    });

    socket.on('connect', () => {
      socket.emit('join-org', user.orgId);
      socket.emit('join-user', user.id);
    });

    socket.on('notification', (notification) => {
      addNotification(notification);
    });

    // Auto-logout when account is deactivated by admin
    socket.on('account-deactivated', (data) => {
      message.warning(data?.message || 'Your account has been deactivated. You will be signed out.');
      setTimeout(() => {
        logout();
        window.location.href = '/login';
      }, 1500);
    });

    // Auto-logout when security settings (2FA) change for the org — EXCEPT for
    // the admin who made the change (their session is intentionally kept alive
    // with fresh tokens, so they aren't bounced out of their own panel).
    socket.on('security-settings-changed', (data) => {
      if (data?.actorUserId && data.actorUserId === user?.id) return;
      message.info(data?.message || 'Security settings have been updated. Please sign in again.');
      setTimeout(() => {
        logout();
        window.location.href = '/login';
      }, 2000);
    });

    // Auto-logout when the whole organisation is suspended by the Super Admin
    socket.on('org-suspended', (data) => {
      message.warning(
        data?.message ||
          'This organisation has been suspended. You have been signed out.',
      );
      setTimeout(() => {
        logout();
        window.location.href = '/login';
      }, 1500);
    });

    return () => {
      if (socket) {
        socket.disconnect();
        socket = null;
      }
    };
  }, [user, addNotification, logout]);
};
