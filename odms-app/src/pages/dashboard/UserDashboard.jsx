import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Typography, Spin, Alert, Tag, Space, Button,
  List, Badge, Empty, Progress, Tooltip, Avatar,
} from 'antd';
import {
  FileOutlined, EditOutlined, ClockCircleOutlined, ReadOutlined,
  BellOutlined, WarningOutlined, CheckCircleOutlined,
  FileTextOutlined, FilePdfOutlined, FileWordOutlined,
  FileExcelOutlined, FilePptOutlined, FileImageOutlined,
  EyeOutlined, UploadOutlined,
  InboxOutlined,
  CommentOutlined, ShareAltOutlined, ExclamationCircleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import { useAuthStore } from '../../store/authStore.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import dashboardService from '../../services/dashboard.service.js';
import notificationService from '../../services/notification.service.js';
import signatureService from '../../services/signature.service.js';
import { formatFileSize, formatDate, formatDateTime } from '../../utils/helpers.js';

const { Text, Title } = Typography;

const fileTypeIcon = (fileType) => {
  if (!fileType) return <FileOutlined style={{ color: '#8c8c8c' }} />;
  if (fileType.includes('pdf')) return <FilePdfOutlined style={{ color: '#ff4d4f' }} />;
  if (fileType.includes('word') || fileType.includes('wordprocessingml')) return <FileWordOutlined style={{ color: '#1890ff' }} />;
  if (fileType.includes('excel') || fileType.includes('sheet')) return <FileExcelOutlined style={{ color: '#52c41a' }} />;
  if (fileType.includes('powerpoint') || fileType.includes('presentation')) return <FilePptOutlined style={{ color: '#fa8c16' }} />;
  if (fileType.includes('image')) return <FileImageOutlined style={{ color: '#faad14' }} />;
  return <FileOutlined style={{ color: '#8c8c8c' }} />;
};

const statusColor = {
  active: 'success',
  archived: 'warning',
  expired: 'error',
};

const extractArray = (resData) => {
  const d = resData?.data?.data;
  if (!d) return [];
  if (Array.isArray(d)) return d;
  if (typeof d === 'object') {
    const arr = Object.values(d).find((v) => Array.isArray(v));
    if (arr) return arr;
  }
  return [];
};

const UserDashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [dashboardData, setDashboardData] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [signatureRequests, setSignatureRequests] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const { selectedOrgId } = useOrgContextStore();

  useEffect(() => {
    const fetchAll = async () => {
      try {
        setLoading(true);
        setError(null);

        const [dashRes, notifRes, sigRes, unreadRes] = await Promise.allSettled([
          dashboardService.getOrgDashboard(),
          notificationService.getAll({ limit: 5 }),
          signatureService.getRequests({ type: 'received', status: 'pending' }),
          notificationService.getUnreadCount(),
        ]);

        if (dashRes.status === 'fulfilled') {
          setDashboardData(dashRes.value.data.data);
        }

        if (notifRes.status === 'fulfilled') {
          const notifData = notifRes.value?.data?.data;
          if (Array.isArray(notifData)) setNotifications(notifData.slice(0, 5));
          else if (notifData && typeof notifData === 'object') {
            const arr = Object.values(notifData).find((v) => Array.isArray(v));
            setNotifications((arr || []).slice(0, 5));
          }
        }

        if (sigRes.status === 'fulfilled') {
          setSignatureRequests(extractArray(sigRes.value).slice(0, 5));
        }

        if (unreadRes.status === 'fulfilled') {
          // Backend responds with { data: { unreadCount: <number> } }. Accept the
          // legacy `count` key and a bare number too, so the card stays accurate
          // regardless of response shape.
          const payload = unreadRes.value?.data?.data;
          const count =
            payload?.unreadCount ??
            payload?.count ??
            (typeof payload === 'number' ? payload : 0);
          setUnreadCount(typeof count === 'number' ? count : 0);
        }
      } catch (err) {
        setError(err.response?.data?.message || 'Failed to load dashboard');
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [selectedOrgId]);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '120px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: '40px 0' }}>
        <Alert message="Error" description={error} type="error" showIcon />
      </div>
    );
  }

  const stats = dashboardData?.stats || {};
  const recentDocuments = dashboardData?.recentDocuments || [];
  const storageUsage = dashboardData?.storageUsage || {};

  const totalUsedBytes     = storageUsage.used || 0;
  const isUnlimitedStorage = storageUsage.limit === null || storageUsage.limit === undefined;
  const storageLimitBytes  = isUnlimitedStorage ? null : (storageUsage.limit || (10 * 1024 * 1024 * 1024));
  const usedPct = isUnlimitedStorage || !storageLimitBytes ? 0 : ((totalUsedBytes / storageLimitBytes) * 100).toFixed(1);
  // An unlimited plan has no cap to compute a real percentage against. A
  // near-empty arc reads as "no usage" and a full ring reads as "100% full" —
  // both misleading. Instead draw a small, gently-growing arc (log-scaled off
  // the used amount, capped at 30%) so usage is clearly visible as "slightly
  // filled" without implying the plan is full. The exact figure is in the
  // centre + the "∞ Unlimited" labels. Limited plans use the real %.
  const arcPercent = isUnlimitedStorage
    ? (totalUsedBytes > 0
        ? Math.min(12 + Math.log10(totalUsedBytes / (1024 * 1024) + 1) * 6, 35)
        : 0)
    // Limited plans: show the real %, but give any non-zero usage a small visible
    // floor (5%) so tiny usage — e.g. 1.05 MB of 50 GB ≈ 0.002%, which rounds to
    // 0 — still renders a clearly-coloured slice instead of a near-empty ring.
    // Zero usage stays truly empty.
    : (totalUsedBytes > 0 ? Math.max(parseFloat(usedPct), 5) : 0);

  return (
    <div>
      <PageHeader
        title={`Welcome Back, ${user?.firstName || 'User'}!`}
        subtitle="Your documents, pending tasks, and recent activity"
      />

      {/* Quick Action Buttons */}
      <Row gutter={16} style={{ marginBottom: 20 }}>
        <Col>
          <Button type="primary" icon={<UploadOutlined />} onClick={() => navigate('/documents/upload')}>
            Upload Document
          </Button>
        </Col>
        <Col>
          <Button icon={<FileOutlined />} onClick={() => navigate('/documents')}>
            Browse Documents
          </Button>
        </Col>
        <Col>
          <Button icon={<EditOutlined />} onClick={() => navigate('/signatures')}>
            My Signatures
          </Button>
        </Col>
        <Col>
          <Button icon={<ReadOutlined />} onClick={() => navigate('/handbook')}>
            Employee Handbook
          </Button>
        </Col>
      </Row>

      {/* Stat Cards */}
      <Row gutter={[16, 16]} align="stretch" style={{ marginBottom: 20 }}>
        {[
          {
            label: 'Total Documents',
            // Use the non-archived total so the card matches the All Documents
            // list (active + expired, minus archived) that it links to. Falls
            // back to the active count only if totalDocuments is unavailable.
            value: stats.totalDocuments ?? stats.documentsByStatus?.active ?? 0,
            icon: <FileOutlined style={{ fontSize: 22, color: '#1890ff' }} />,
            bg: '#e6f7ff',
            description: stats.documentsByStatus?.archived ? `${stats.documentsByStatus.archived} deleted` : undefined,
            onClick: () => navigate('/documents'),
          },
          {
            label: 'Pending Signatures',
            value: stats.pendingSignatures || signatureRequests.length,
            icon: <EditOutlined style={{ fontSize: 22, color: '#fa8c16' }} />,
            bg: '#fff7e6',
            onClick: () => navigate('/signatures/requests'),
          },
          {
            label: 'Expiring Soon',
            value: stats.expiringDocuments || 0,
            icon: <WarningOutlined style={{ fontSize: 22, color: '#ff4d4f' }} />,
            bg: '#fff2f0',
            onClick: () => navigate('/documents/expiring'),
          },
          {
            label: 'Unread Notifications',
            value: unreadCount,
            icon: <BellOutlined style={{ fontSize: 22, color: '#722ed1' }} />,
            bg: '#f9f0ff',
            onClick: () => navigate('/notifications'),
          },
        ].map((card) => (
          <Col xs={24} sm={12} lg={6} key={card.label}>
            <Card
              hoverable={!!card.onClick}
              onClick={card.onClick}
              style={{ borderRadius: 12, border: '1px solid #f0f0f0', cursor: card.onClick ? 'pointer' : 'default', height: '100%' }}
              bodyStyle={{ padding: '20px 24px', height: '100%' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{
                  width: 48, height: 48, borderRadius: 10, background: card.bg,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {card.icon}
                </div>
                <div>
                  <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.1, color: '#262626' }}>{card.value}</div>
                  <Text type="secondary" style={{ fontSize: 13 }}>{card.label}</Text>
                  <div style={{ minHeight: 16 }}>
                    {card.description ? (
                      <Text type="secondary" style={{ fontSize: 11 }}>{card.description}</Text>
                    ) : (
                      <Text type="secondary" style={{ fontSize: 11 }}>&nbsp;</Text>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          </Col>
        ))}
      </Row>

      {/* Row 2: Recent Documents + Pending Signatures */}
      <Row gutter={[16, 16]} align="stretch" style={{ marginBottom: 20 }}>
        <Col xs={24} lg={14}>
          <Card
            title={<Space><FileTextOutlined /> Recent Documents</Space>}
            extra={<Button type="link" size="small" onClick={() => navigate('/documents')}>View All</Button>}
            style={{ borderRadius: 12, height: '100%', overflow: 'hidden' }}
          >
            <div style={{ maxHeight: 350, overflowY: 'auto', paddingRight: 4 }}>
              {recentDocuments.length > 0 ? (
                <List
                  itemLayout="horizontal"
                  dataSource={recentDocuments}
                  renderItem={(doc) => (
                    <List.Item
                      style={{ cursor: 'pointer', padding: '10px 0' }}
                      onClick={() => navigate(`/documents/${doc.id}`)}
                      actions={[
                        <Tag color={statusColor[doc.status] || 'default'} key="status">
                          {doc.status?.charAt(0).toUpperCase() + doc.status?.slice(1)}
                        </Tag>,
                      ]}
                    >
                      <List.Item.Meta
                        avatar={fileTypeIcon(doc.fileType)}
                        title={<Text strong style={{ fontSize: 14 }}>{doc.title}</Text>}
                        description={
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            {formatDateTime(doc.createdAt)}
                            {doc.uploader ? ` by ${doc.uploader.firstName} ${doc.uploader.lastName}` : ''}
                          </Text>
                        }
                      />
                    </List.Item>
                  )}
                />
              ) : (
                <Empty description="No documents yet." image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            title={
              <Space>
                <EditOutlined />
                Pending Signature Requests
                {signatureRequests.length > 0 && (
                  <Badge count={signatureRequests.length} style={{ backgroundColor: '#fa8c16' }} />
                )}
              </Space>
            }
            extra={<Button type="link" size="small" onClick={() => navigate('/signatures/requests')}>View All</Button>}
            style={{ borderRadius: 12, height: '100%', overflow: 'hidden' }}
          >
            <div style={{ maxHeight: 350, overflowY: 'auto', paddingRight: 4 }}>
              {signatureRequests.length > 0 ? (
                <List
                  itemLayout="horizontal"
                  dataSource={signatureRequests}
                  renderItem={(req) => (
                    <List.Item
                      actions={[
                        <Button
                          type="primary"
                          size="small"
                          key="sign"
                          onClick={(e) => { e.stopPropagation(); navigate(`/signatures/sign/${req.id}`); }}
                        >
                          Sign
                        </Button>,
                      ]}
                    >
                      <List.Item.Meta
                        avatar={<Avatar icon={<FileTextOutlined />} style={{ backgroundColor: '#1890ff' }} />}
                        title={<Text style={{ fontSize: 13 }}>{req.document?.title || 'Document'}</Text>}
                        description={
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            From {req.requester ? `${req.requester.firstName} ${req.requester.lastName}` : 'Unknown'}
                            {' '}&middot;{' '}
                            {formatDate(req.createdAt)}
                          </Text>
                        }
                      />
                    </List.Item>
                  )}
                />
              ) : (
                <Empty description="No pending signature requests." image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Row 3: Notifications + Storage */}
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card
            title={
              <Space>
                <BellOutlined />
                Recent Notifications
              </Space>
            }
            style={{ borderRadius: 12 }}
          >
            <div style={{ maxHeight: 350, overflowY: 'auto' }}>
              {notifications.length > 0 ? (
                <List
                  itemLayout="horizontal"
                  dataSource={notifications}
                  renderItem={(notif) => (
                    <List.Item
                      // Clickable: if the notification carries a link, navigate
                      // to it (document detail, signature page, etc.); always
                      // mark as read on click so the badge updates. Falls back
                      // to /notifications when no link is set.
                      onClick={async () => {
                        if (!notif.isRead) {
                          try {
                            await notificationService.markAsRead(notif.id);
                            setNotifications((prev) =>
                              prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)),
                            );
                            setUnreadCount((c) => Math.max(0, c - 1));
                          } catch { /* non-blocking */ }
                        }
                        navigate(notif.link || '/notifications');
                      }}
                      style={{
                        cursor: 'pointer',
                        padding: '8px 12px',
                        borderRadius: 6,
                        transition: 'background 0.15s',
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = '#f0f5ff'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                    >
                      <List.Item.Meta
                        avatar={
                          <div style={{
                            width: 36, height: 36, borderRadius: '50%',
                            background: notif.isRead ? '#f5f5f5' : '#e6f7ff',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                          }}>
                            {notif.type === 'signature' ? <EditOutlined style={{ color: '#fa8c16' }} /> :
                             notif.type === 'expiry' ? <WarningOutlined style={{ color: '#ff4d4f' }} /> :
                             notif.type === 'comment' ? <CommentOutlined style={{ color: '#13c2c2' }} /> :
                             notif.type === 'workflow' || notif.type === 'approval' ? <CheckCircleOutlined style={{ color: '#52c41a' }} /> :
                             notif.type === 'share' ? <ShareAltOutlined style={{ color: '#2f54eb' }} /> :
                             notif.type === 'system' ? <ExclamationCircleOutlined style={{ color: '#8c8c8c' }} /> :
                             <BellOutlined style={{ color: '#1890ff' }} />}
                          </div>
                        }
                        title={
                          <Text strong={!notif.isRead} style={{ fontSize: 13 }}>
                            {notif.title}
                          </Text>
                        }
                        description={
                          <Space direction="vertical" size={0}>
                            <Text type="secondary" style={{ fontSize: 12 }}>{notif.message}</Text>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              {formatDateTime(notif.createdAt)}
                            </Text>
                          </Space>
                        }
                      />
                    </List.Item>
                  )}
                />
              ) : (
                <Empty description="No notifications." image={Empty.PRESENTED_IMAGE_SIMPLE} />
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            title={<Space><InboxOutlined /> Storage Usage</Space>}
            style={{ borderRadius: 12, height: '100%' }}
          >
            <div style={{ textAlign: 'center', padding: '20px 0' }}>
              <Progress
                type="dashboard"
                percent={arcPercent}
                strokeWidth={10}
                trailColor="#eef1f5"
                strokeColor={
                  isUnlimitedStorage
                    ? { '0%': '#1890ff', '100%': '#52c41a' }
                    : (usedPct > 80
                        ? { '0%': '#ff7875', '100%': '#ff4d4f' }
                        : usedPct > 50
                          ? { '0%': '#ffd666', '100%': '#faad14' }
                          : { '0%': '#69c0ff', '100%': '#1890ff' })
                }
                format={() => (
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{formatFileSize(totalUsedBytes)}</div>
                    <div style={{ fontSize: 12, color: '#8c8c8c' }}>
                      of {isUnlimitedStorage ? '∞' : formatFileSize(storageLimitBytes)}
                    </div>
                  </div>
                )}
                size={160}
              />
            </div>
            <div style={{ background: '#f5f5f5', borderRadius: 8, padding: '12px 16px', marginTop: 8 }}>
              <Row gutter={16}>
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Used</Text>
                  <div><Text strong>{formatFileSize(totalUsedBytes)}</Text></div>
                </Col>
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>{isUnlimitedStorage ? 'Limit' : 'Free'}</Text>
                  <div>
                    <Text strong>
                      {isUnlimitedStorage ? '∞ Unlimited' : formatFileSize(Math.max(0, storageLimitBytes - totalUsedBytes))}
                    </Text>
                  </div>
                </Col>
              </Row>
            </div>
            {!isUnlimitedStorage && usedPct > 80 && (
              <Alert
                message="Storage running low"
                description="Consider archiving or removing old documents."
                type="warning"
                showIcon
                style={{ marginTop: 12, borderRadius: 8 }}
              />
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default UserDashboard;
