import { useState, useEffect, useCallback } from 'react';
import {
  Card,
  Table,
  Input,
  Select,
  Space,
  Tag,
  Typography,
  message,
  Row,
  Col,
  Button,
  Tooltip,
  Modal,
  Descriptions,
  Badge,
} from 'antd';
import { SearchOutlined, ReloadOutlined, InfoCircleOutlined, ClearOutlined } from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { formatDateTime } from '../../utils/helpers.js';
import { AUDIT_ACTION_OPTIONS } from '../../utils/constants.js';

const { Text } = Typography;

// Convert a raw entityType (e.g. "superadmin", "system_settings") into a
// readable noun phrase used in audit-log summaries.
const humanizeEntity = (entity) => {
  if (!entity) return null;
  const e = entity.toLowerCase();
  const map = {
    superadmin: 'super admin account',
    super_admin: 'super admin account',
    system_settings: 'system settings',
    systemsettings: 'system settings',
    auditlog: 'audit log',
    audit_log: 'audit log',
    signaturerequest: 'signature request',
    signature_request: 'signature request',
    organization: 'organisation',
  };
  if (map[e]) return map[e];
  // Generic: replace separators with spaces (e.g. "plan_change" → "plan change")
  return e.replace(/[_-]+/g, ' ');
};

// Convert action + entity + path into plain English
const getActivitySummary = (log) => {
  const action = log.action?.toLowerCase();
  const entity = log.entityType?.toLowerCase();
  const path = log.details?.path || '';
  const user = log.user ? `${log.user.firstName} ${log.user.lastName}` : 'System';
  const org = log.organization?.name;

  // ── Session / auth actions (no object) ──────────────────────────────────
  if (action === 'login') return `${user} signed in${org ? ` to ${org}` : ''}`;
  if (action === 'logout') return `${user} signed out${org ? ` from ${org}` : ''}`;
  if (action === 'refresh_token') return `Session refreshed for ${user}`;
  if (action === 'verify_2fa') return `${user} completed two-factor authentication`;
  if (action === 'setup_2fa') return `${user} set up two-factor authentication`;
  if (action === 'confirm_2fa') return `${user} confirmed two-factor authentication setup`;
  if (path.includes('/public/register')) return `A new organisation registered on the platform`;
  if (path.includes('/public/verify-email')) return `Organisation email verified`;

  // ── Verbs that already imply their object ──────────────────────────────
  if (action === 'download') return `${user} downloaded a file${org ? ` in ${org}` : ''}`;
  if (action === 'upload') return `${user} uploaded a file${org ? ` in ${org}` : ''}`;
  if (action === 'sign') return `${user} signed a document${org ? ` in ${org}` : ''}`;
  if (action === 'share') return `${user} shared a document${org ? ` in ${org}` : ''}`;
  if (action === 'suspend') return `${user} suspended${org ? ` ${org}` : ' an organisation'}`;
  if (action === 'activate') return `${user} activated${org ? ` ${org}` : ' an organisation'}`;

  // ── Common entity-specific phrasing ─────────────────────────────────────
  if (entity === 'document') {
    if (action === 'create') return `${user} uploaded a new document${org ? ` in ${org}` : ''}`;
    if (action === 'update') return `${user} updated a document${org ? ` in ${org}` : ''}`;
    if (action === 'delete') return `${user} deleted a document${org ? ` from ${org}` : ''}`;
  }
  if (entity === 'user') {
    if (action === 'create') return `${user} added a new user${org ? ` in ${org}` : ''}`;
    if (action === 'update') return `${user} updated a user account${org ? ` in ${org}` : ''}`;
    if (action === 'delete') return `${user} removed a user${org ? ` from ${org}` : ''}`;
  }
  if (entity === 'organization') {
    if (action === 'create') return `${user} created a new organisation`;
    if (action === 'update') return `${user} updated organisation settings${org ? ` for ${org}` : ''}`;
    if (action === 'delete') return `${user} deleted${org ? ` organisation ${org}` : ' an organisation'}`;
  }
  if (entity === 'role') {
    if (action === 'create') return `${user} created a new role${org ? ` in ${org}` : ''}`;
    if (action === 'update') return `${user} updated a role${org ? ` in ${org}` : ''}`;
    if (action === 'delete') return `${user} deleted a role${org ? ` from ${org}` : ''}`;
  }
  if (entity === 'folder') {
    if (action === 'create') return `${user} created a folder${org ? ` in ${org}` : ''}`;
    if (action === 'update') return `${user} renamed a folder${org ? ` in ${org}` : ''}`;
    if (action === 'delete') return `${user} deleted a folder${org ? ` from ${org}` : ''}`;
  }
  if (entity === 'notification') {
    if (action === 'create') return `${user} sent a notification${org ? ` in ${org}` : ''}`;
    if (action === 'update') return `${user} updated a notification${org ? ` in ${org}` : ''}`;
    if (action === 'delete') return `${user} dismissed a notification${org ? ` in ${org}` : ''}`;
  }
  // Platform broadcast — always an outbound announcement to organisations.
  if (entity === 'broadcast') {
    return `${user} sent a platform broadcast`;
  }
  // Super admin profile / platform-admin self-service actions
  if (entity === 'superadmin' || entity === 'super_admin') {
    if (action === 'create') return `${user} created a new super admin account`;
    if (action === 'update') return `${user} updated super admin profile settings`;
    if (action === 'delete') return `${user} removed a super admin account`;
  }
  if (entity === 'system_settings' || entity === 'systemsettings') {
    if (action === 'update') return `${user} updated platform system settings`;
  }

  // ── Generic fallback using humanized entity label ───────────────────────
  const entityLabel = humanizeEntity(entity) || 'record';
  // Use "the" for multi-word entities (e.g. "the audit log"); otherwise pick "a"/"an"
  const article = /\s/.test(entityLabel)
    ? 'the'
    : (/^[aeiou]/.test(entityLabel) ? 'an' : 'a');

  if (action === 'create') return `${user} created ${article} ${entityLabel}${org ? ` in ${org}` : ''}`;
  if (action === 'update') return `${user} updated ${article} ${entityLabel}${org ? ` in ${org}` : ''}`;
  if (action === 'delete') return `${user} deleted ${article} ${entityLabel}${org ? ` from ${org}` : ''}`;
  return `${user} performed an action${org ? ` in ${org}` : ''}`;
};

// Kept in lockstep with the org-level Audit Logs page so an action renders
// the same colour whether viewed by an Org Admin or a Super Admin. Every
// verb the audit log emits has a distinct semantic colour so no two actions
// look identical.
const ACTION_COLORS = {
  // Content lifecycle
  create: 'green',
  update: 'blue',
  delete: 'red',
  view: 'cyan',
  read: 'cyan',
  download: 'geekblue',
  upload: 'orange',
  share: 'gold',
  renew: 'blue',
  archive: 'volcano',
  restore: 'green',

  // Authentication
  login: 'purple',
  logout: 'magenta',
  login_failed: 'red',
  account_locked: 'red',
  password_changed: 'volcano',
  password_reset: 'volcano',

  // 2FA
  '2fa_enabled': 'green',
  '2fa_disabled': 'volcano',

  // Signature workflow
  sign: 'lime',
  decline: 'volcano',
  approve: 'green',
  reject: 'red',
  cancel: 'volcano',

  // User lifecycle
  suspend: 'volcano',
  user_suspended: 'volcano',
  activate: 'green',

  // Role / permission changes
  role_changed: 'blue',
  permission_changed: 'blue',

  // Impersonation
  impersonate_start: 'purple',
  impersonate_end: 'purple',
  impersonate_stop: 'purple',
};

const PlatformAuditLogs = () => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [orgOptions, setOrgOptions] = useState([]);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 50, total: 0 });
  const [detailModal, setDetailModal] = useState(false);
  const [selectedLog, setSelectedLog] = useState(null);

  const fetchOrgList = async () => {
    try {
      const res = await superadminService.getOrgList();
      setOrgOptions(res.data?.data || res.data || []);
    } catch {
      // silent fail
    }
  };

  const fetchLogs = useCallback(
    async (page = 1, limit = 50) => {
      setLoading(true);
      try {
        const params = { page, limit };
        if (search) params.search = search;
        if (orgFilter) params.orgId = orgFilter;
        if (actionFilter) params.action = actionFilter;

        const res = await superadminService.getPlatformAuditLogs(params);
        const d = res.data?.data || res.data;
        setLogs(d.data || []);
        setPagination({
          current: d.pagination?.page || page,
          pageSize: d.pagination?.limit || limit,
          total: d.pagination?.total || 0,
        });
      } catch {
        message.error('Unable to load audit logs. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [search, orgFilter, actionFilter]
  );

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(search || orgFilter || actionFilter);

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setSearch('');
    setOrgFilter('');
    setActionFilter('');
  };

  useEffect(() => {
    fetchOrgList();
  }, []);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) => (
        <Text strong>
          {(pagination.current - 1) * pagination.pageSize + index + 1}
        </Text>
      ),
    },
    {
      title: 'Timestamp',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 160,
      render: (date) => (
        <Text style={{ fontSize: 12 }}>{formatDateTime(date)}</Text>
      ),
      sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
    },
    {
      title: 'User Name',
      key: 'user',
      render: (_, record) =>
        record.user ? (
          <div>
            <Text style={{ fontSize: 12 }}>
              {record.user.firstName} {record.user.lastName}
            </Text>
            <br />
            <Text type="secondary" style={{ fontSize: 11 }}>
              {record.user.email}
            </Text>
          </div>
        ) : (
          <Text type="secondary">System</Text>
        ),
    },
    {
      title: 'Organisation',
      key: 'org',
      render: (_, record) =>
        record.organization ? (
          <div>
            <Text style={{ fontSize: 12 }}>{record.organization.name}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 11 }}>
              {record.organization.slug}
            </Text>
          </div>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: 'Action',
      dataIndex: 'action',
      key: 'action',
      render: (action) => (
        <Tag color={ACTION_COLORS[action] || 'default'}>
          {action ? action.toUpperCase() : 'N/A'}
        </Tag>
      ),
    },
    {
      title: 'Module',
      dataIndex: 'entityType',
      key: 'entityType',
      render: (type) =>
        type ? (
          <Text style={{ fontSize: 12 }}>{type.charAt(0).toUpperCase() + type.slice(1)}</Text>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: 'Entity ID',
      dataIndex: 'entityId',
      key: 'entityId',
      render: (id) =>
        id ? (
          <Text copyable style={{ fontSize: 11 }}>
            {id.length > 16 ? `${id.substring(0, 16)}...` : id}
          </Text>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: 'IP Address',
      dataIndex: 'ipAddress',
      key: 'ipAddress',
      render: (ip) => ip || <Text type="secondary">—</Text>,
    },
    {
      title: 'Details',
      dataIndex: 'details',
      key: 'details',
      // Centred in dark mode via CSS rather than AntD's `align: 'center'`,
      // because that would centre in both themes. The class is applied to the
      // header cell as well as the body cells so the two stay consistent.
      className: 'col-center-dark',
      onHeaderCell: () => ({ className: 'col-center-dark' }),
      render: (details, record) =>
        details ? (
          <Tooltip title="View Details">
            <InfoCircleOutlined
              style={{ color: '#1890ff', cursor: 'pointer', fontSize: 16 }}
              onClick={() => { setSelectedLog(record); setDetailModal(true); }}
            />
          </Tooltip>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Platform Audit Logs"
        subtitle="Complete audit trail across all organisations"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Platform Audit Logs' }]}
      />

      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by action, module or entity ID..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onPressEnter={() => fetchLogs()}
                style={{ width: 260 }}
                allowClear
              />
              <Select
                placeholder="Organisation"
                value={orgFilter || undefined}
                onChange={(val) => setOrgFilter(val || '')}
                style={{ width: 200 }}
                allowClear
                showSearch
                optionFilterProp="children"
              >
                {orgOptions.map((o) => (
                  <Select.Option key={o.id} value={o.id}>
                    {o.name}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Action"
                value={actionFilter || undefined}
                onChange={(val) => setActionFilter(val || '')}
                style={{ width: 200 }}
                allowClear
                showSearch
                optionFilterProp="label"
                options={AUDIT_ACTION_OPTIONS}
              />
              <Button icon={<ReloadOutlined />} onClick={() => fetchLogs()}>
                Refresh
              </Button>
              <Button
                icon={<ClearOutlined />}
                onClick={clearFilters}
                disabled={!hasActiveFilters}
              >
                Clear Filters
              </Button>
            </Space>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (total) => `Total ${total} log entries`,
            onChange: (page, pageSize) => fetchLogs(page, pageSize),
          }}
          scroll={{ x: 1100 }}
          size="small"
        />
      </Card>

      {/* ── Audit Log Detail Modal ── */}
      <Modal
        title={
          <Space>
            <InfoCircleOutlined style={{ color: '#1890ff' }} />
            <span>Audit Log Details</span>
          </Space>
        }
        open={detailModal}
        onCancel={() => { setDetailModal(false); setSelectedLog(null); }}
        footer={<Button onClick={() => { setDetailModal(false); setSelectedLog(null); }}>Close</Button>}
        width={560}
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        {selectedLog && (
          <div>
            {/* Activity Summary Banner */}
            <div className="audit-summary-banner" style={{
              background: '#f0f7ff',
              border: '1px solid #bae0ff',
              borderRadius: 8,
              padding: '12px 16px',
              marginBottom: 16,
            }}>
              <Text strong className="audit-summary-text" style={{ fontSize: 14, color: '#0958d9' }}>
                {getActivitySummary(selectedLog)}
              </Text>
            </div>

            {/* Label column background follows the theme. It was hardcoded to
                #fafafa, which stayed near-white in dark mode while AntD painted
                the label TEXT light — leaving the whole left column an
                unreadable white patch. Same variable the dashboard's list
                headers use, so label strips match app-wide. */}
            <Descriptions bordered column={1} size="small" labelStyle={{ width: 140, fontWeight: 500, background: 'var(--app-table-head-bg)' }}>
              <Descriptions.Item label="When">
                {formatDateTime(selectedLog.createdAt)}
              </Descriptions.Item>

              <Descriptions.Item label="Performed By">
                {selectedLog.user ? (
                  <div>
                    <Text strong>{selectedLog.user.firstName} {selectedLog.user.lastName}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>{selectedLog.user.email}</Text>
                  </div>
                ) : (
                  <Tag color="default">System / Auto</Tag>
                )}
              </Descriptions.Item>

              <Descriptions.Item label="Organisation">
                {selectedLog.organization
                  ? <Text strong>{selectedLog.organization.name}</Text>
                  : <Text type="secondary">Platform level (no org)</Text>}
              </Descriptions.Item>

              <Descriptions.Item label="Activity Type">
                <Tag color={ACTION_COLORS[selectedLog.action] || 'default'}>
                  {selectedLog.action?.replace(/_/g, ' ').toUpperCase() || 'N/A'}
                </Tag>
              </Descriptions.Item>

              <Descriptions.Item label="Module">
                {selectedLog.entityType
                  ? <Text>{selectedLog.entityType.charAt(0).toUpperCase() + selectedLog.entityType.slice(1)}</Text>
                  : <Text type="secondary">—</Text>}
              </Descriptions.Item>

              <Descriptions.Item label="Result">
                {/* Audit entries are only written for actions that succeeded
                    (failed requests are never logged), so a missing statusCode
                    still means success. Only an explicit >=300 is a failure. */}
                {selectedLog.details?.statusCode >= 300
                  ? <Badge status="error" text="Failed" />
                  : <Badge status="success" text="Successful" />}
              </Descriptions.Item>

              <Descriptions.Item label="IP Address">
                {selectedLog.ipAddress
                  ? <Text code>{selectedLog.ipAddress}</Text>
                  : <Text type="secondary">Not recorded</Text>}
              </Descriptions.Item>

              {selectedLog.entityId && (
                <Descriptions.Item
                  label={
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      Entity ID
                      <Tooltip
                        title="Unique identifier of the record affected by this action. Copy and paste this ID into the search field above to find every audit log entry for this same record."
                        placement="top"
                        trigger="hover"
                      >
                        <InfoCircleOutlined
                          style={{ color: '#8c8c8c', fontSize: 13, cursor: 'help' }}
                        />
                      </Tooltip>
                    </span>
                  }
                >
                  <div>
                    <Text copyable style={{ fontSize: 12 }}>{selectedLog.entityId}</Text>
                    <div style={{ marginTop: 4 }}>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        Tip: copy and paste this into the search box above to view all events for this record.
                      </Text>
                    </div>
                  </div>
                </Descriptions.Item>
              )}
            </Descriptions>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default PlatformAuditLogs;
