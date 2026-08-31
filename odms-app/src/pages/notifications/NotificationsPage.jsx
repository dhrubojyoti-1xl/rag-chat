import { useState, useEffect, useCallback } from 'react';
import {
  Card,
  Input,
  List,
  Button,
  Tag,
  Space,
  Typography,
  Empty,
  Segmented,
  message,
  Popconfirm,
  Badge,
  Tooltip,
} from 'antd';
import {
  CheckOutlined,
  CheckCircleOutlined,
  DeleteOutlined,
  FileTextOutlined,
  WarningOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  CommentOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import updateLocale from 'dayjs/plugin/updateLocale';
import api from '../../services/api.js';
import { useNotificationStore } from '../../store/notificationStore.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { toastMessages } from '../../utils/validation.js';

dayjs.extend(relativeTime);
dayjs.extend(updateLocale);
dayjs.updateLocale('en', {
  relativeTime: {
    future: 'in %s',
    past: '%s ago',
    s: 'a few seconds',
    m: '1 minute',
    mm: '%d minutes',
    h: '1 hour',
    hh: '%d hours',
    d: '1 day',
    dd: '%d days',
    M: '1 month',
    MM: '%d months',
    y: '1 year',
    yy: '%d years',
  },
});

const { Title, Text, Paragraph } = Typography;

const typeConfig = {
  expiry: { color: 'orange', icon: <WarningOutlined />, label: 'Expiry' },
  signature: { color: 'blue', icon: <FileTextOutlined />, label: 'Signature' },
  comment: { color: 'cyan', icon: <CommentOutlined />, label: 'Comment' },
  workflow: { color: 'purple', icon: <ClockCircleOutlined />, label: 'Workflow' },
  system: { color: 'default', icon: <ExclamationCircleOutlined />, label: 'System' },
};

const NotificationsPage = () => {
  const navigate = useNavigate();
  const { setNotifications: setStoreNotifications, markAsRead: storeMarkAsRead, markAllAsRead: storeMarkAllAsRead, setUnreadCount } = useNotificationStore();
  // Read the authoritative unread count from the store — the same value the
  // header bell badge shows. Computing this from the current page only (as
  // before) caused three different numbers to appear: header bell = server
  // truth, page title on "All" tab = unread items on current page, page
  // title on "Unread" tab = size of current page. Sourcing all three from
  // one place fixes the mismatch.
  const storeUnreadCount = useNotificationStore((s) => s.unreadCount);
  const { selectedOrgId } = useOrgContextStore();

  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 0 });
  const [filter, setFilter] = useState('all');
  const [popconfirmOpen, setPopconfirmOpen] = useState(null);
  // Live input value — debounced to `search` (below) so we don't hit the API on every keystroke.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Debounce the search input by ~350ms.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Re-sync the header badge with the server's authoritative unread count.
  // The badge is otherwise only fetched once on app mount; notifications
  // created server-side (e.g. the daily expiry cron) don't emit a socket
  // event, so the badge drifts below the true count. Refreshing it whenever
  // the page loads or mutates keeps the header and the list consistent.
  const refreshUnreadCount = useCallback(async () => {
    try {
      const res = await api.get('/notifications/unread-count');
      setUnreadCount(res.data?.data?.unreadCount ?? 0);
    } catch {
      // Non-fatal — leave the existing badge value in place.
    }
  }, [setUnreadCount]);

  // Separate "All" total so the tab label can show it even while the user
  // is browsing the "Unread" tab. Kept in state (not derived) because it
  // only refreshes when we hit the API with filter=all.
  const [allTotal, setAllTotal] = useState(0);

  const fetchNotifications = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = { page, limit: 20 };
      if (filter === 'unread') params.unreadOnly = 'true';
      if (search) params.search = search;

      const res = await api.get('/notifications', { params });
      const { data, pagination: pag } = res.data.data;
      setNotifications(data);
      setPagination(pag);

      // Sync store for badge count only when viewing the unfiltered first page —
      // a search-restricted or unread-only result set shouldn't change the global badge.
      if (page === 1 && filter === 'all' && !search) {
        setStoreNotifications(data);
        // Also cache the total so the "All (N)" tab label reflects the true
        // account-wide count, not the current page.
        setAllTotal(pag?.total || 0);
      }
    } catch (err) {
      message.error('Unable to load notifications. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [filter, search, setStoreNotifications, selectedOrgId]);

  // The "All" count needs to reflect *all* notifications for the account,
  // independent of what tab or search is active. Fetch it once at mount
  // with an unfiltered page 1 hit so the label is right even if the user
  // lands on the Unread tab first via search / navigation.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get('/notifications', { params: { page: 1, limit: 1 } });
        if (!cancelled) setAllTotal(res.data?.data?.pagination?.total || 0);
      } catch {
        // Non-fatal — leave the last known count in place.
      }
    })();
    return () => { cancelled = true; };
  }, [selectedOrgId]);

  useEffect(() => {
    fetchNotifications(1);
  }, [fetchNotifications]);

  // Keep the header badge in sync with the server whenever the page mounts.
  useEffect(() => {
    refreshUnreadCount();
  }, [refreshUnreadCount]);

  const handleMarkAsRead = async (id) => {
    try {
      await api.put(`/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      storeMarkAsRead(id);
    } catch {
      message.error('Unable to mark as read. Please try again.');
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await api.put('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      storeMarkAllAsRead();
      message.success(toastMessages.notificationsCleared);
    } catch {
      message.error('Unable to mark all as read. Please try again.');
    }
  };

  const handleDelete = async (id) => {
    try {
      // Capture read state before removal so we know whether to adjust the badge.
      const deleted = notifications.find((n) => n.id === id);
      await api.delete(`/notifications/${id}`);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      setPagination((prev) => ({ ...prev, total: prev.total - 1 }));
      // "All" tab count reflects total notifications — decrement on delete
      // so the tab label stays synced.
      setAllTotal((prev) => Math.max(0, prev - 1));
      // Deleting an unread notification must also drop the header badge count.
      if (deleted && !deleted.isRead) {
        refreshUnreadCount();
      }
      message.success('Notification deleted successfully.');
    } catch {
      message.error('Unable to delete notification. Please try again.');
    }
  };

  const handleClick = (notification) => {
    if (!notification.isRead) {
      handleMarkAsRead(notification.id);
    }
    if (notification.link) {
      navigate(notification.link);
    }
  };

  // Server-truth unread count from the store — matches the header bell
  // badge exactly. Do NOT recompute from the current page.
  const unreadCount = storeUnreadCount;

  const getTypeInfo = (type) => typeConfig[type] || typeConfig.system;

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <Space>
          <Title level={3} style={{ margin: 0 }}>Notifications</Title>
          {unreadCount > 0 && (
            <Badge count={unreadCount} style={{ backgroundColor: '#1890ff' }} />
          )}
        </Space>
        <Space>
          <Tooltip title="Refresh">
            <Button icon={<ReloadOutlined />} onClick={() => fetchNotifications(pagination.page)} />
          </Tooltip>
          {unreadCount > 0 && (
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              onClick={handleMarkAllAsRead}
            >
              Mark All as Read
            </Button>
          )}
        </Space>
      </div>

      <Card>
        <div
          style={{
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <Segmented
            value={filter}
            onChange={(val) => setFilter(val)}
            options={[
              { label: `All (${allTotal})`, value: 'all', title: '' },
              { label: `Unread (${unreadCount})`, value: 'unread', title: '' },
            ]}
          />
          <Input
            placeholder="Search notifications by title, message, or type..."
            prefix={<SearchOutlined />}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            allowClear
            maxLength={100}
            style={{ maxWidth: 360, flex: 1, minWidth: 0 }}
          />
        </div>

        <List
          loading={loading}
          dataSource={notifications}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  search ? (
                    <span
                      style={{
                        display: 'inline-block',
                        maxWidth: '100%',
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                      }}
                    >
                      No notifications match &quot;
                      {search.length > 40 ? `${search.slice(0, 40)}…` : search}
                      &quot;
                    </span>
                  ) : filter === 'unread' ? (
                    'No unread notifications'
                  ) : (
                    'No notifications yet'
                  )
                }
              />
            ),
          }}
          pagination={
            pagination.totalPages > 1
              ? {
                  current: pagination.page,
                  pageSize: pagination.limit,
                  total: pagination.total,
                  onChange: (page) => fetchNotifications(page),
                  showSizeChanger: false,
                }
              : false
          }
          renderItem={(item) => {
            const typeInfo = getTypeInfo(item.type);
            return (
              <List.Item
                style={{
                  background: item.isRead ? 'transparent' : '#f0f5ff',
                  padding: '16px 20px',
                  borderRadius: 8,
                  marginBottom: 8,
                  cursor: item.link ? 'pointer' : 'default',
                  borderLeft: item.isRead ? '3px solid transparent' : '3px solid #1890ff',
                  transition: 'all 0.2s',
                }}
                onClick={() => handleClick(item)}
                actions={[
                  !item.isRead && (
                    <Tooltip title="Mark as read" key="read">
                      <Button
                        type="text"
                        size="small"
                        icon={<CheckOutlined />}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMarkAsRead(item.id);
                        }}
                      />
                    </Tooltip>
                  ),
                  <Popconfirm
                    key="delete"
                    title="Delete this notification?"
                    onConfirm={(e) => {
                      e?.stopPropagation();
                      handleDelete(item.id);
                    }}
                    onCancel={(e) => e?.stopPropagation()}
                    okText="Yes"
                    cancelText="No"
                    onOpenChange={(visible) => {
                      setPopconfirmOpen(visible ? item.id : null);
                    }}
                  >
                    <Tooltip title="Delete" open={popconfirmOpen === item.id ? false : undefined}>
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<DeleteOutlined style={{ fontSize: 18 }} />}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </Tooltip>
                  </Popconfirm>,
                ].filter(Boolean)}
              >
                <List.Item.Meta
                  avatar={
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        background: item.isRead ? '#f5f5f5' : '#e6f4ff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 18,
                        color: item.isRead ? '#bfbfbf' : '#1890ff',
                      }}
                    >
                      {typeInfo.icon}
                    </div>
                  }
                  title={
                    <Space>
                      <Text strong={!item.isRead}>{item.title}</Text>
                      <Tag color={typeInfo.color} style={{ fontSize: 11 }}>
                        {typeInfo.label}
                      </Tag>
                      {!item.isRead && (
                        <Badge status="processing" />
                      )}
                    </Space>
                  }
                  description={
                    <div>
                      <Paragraph
                        style={{
                          margin: '4px 0',
                          color: item.isRead ? '#8c8c8c' : '#595959',
                        }}
                        ellipsis={{ rows: 2 }}
                      >
                        {item.message}
                      </Paragraph>
                      <Tooltip title={dayjs(item.createdAt).fromNow()}>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {dayjs(item.createdAt).format('MMM D, YYYY hh:mm A')}
                        </Text>
                      </Tooltip>
                    </div>
                  }
                />
              </List.Item>
            );
          }}
        />
      </Card>
    </div>
  );
};

export default NotificationsPage;
