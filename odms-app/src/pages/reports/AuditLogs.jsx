import { useState, useEffect, useCallback, useRef } from 'react';
import UpgradeGate from '../../components/common/UpgradeGate.jsx';
import {
  Card, Table, Tag, Space, Input, Select, DatePicker, Typography,
  Button, Row, Col, message,
} from 'antd';
import {
  SearchOutlined, ReloadOutlined, AuditOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import auditService from '../../services/audit.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { formatDateTime } from '../../utils/helpers.js';
import { AUDIT_ACTION_OPTIONS } from '../../utils/constants.js';

const { Text } = Typography;

// Every action the audit log can emit needs its own colour — otherwise
// unmapped verbs (view, share, sign, logout, etc.) fall through to the
// outlined-gray 'default' tag and look identical to each other. Colours are
// grouped semantically: greens = creation/enable, blues = modify, reds =
// destructive, cyan/geekblue = read/transfer, warm tones = external actions,
// volcano = refuse/cancel, purple/magenta = auth.
const ACTION_COLORS = {
  // Content lifecycle
  create: 'green',
  update: 'blue',
  delete: 'red',
  view: 'cyan',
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

  // Impersonation (super admin)
  impersonate_start: 'purple',
  impersonate_end: 'purple',
  impersonate_stop: 'purple',

  // Policy / deletion workflow (verbs used after dotted-code normalisation)
  permanent_delete: 'red',
  publish: 'green',
  submit: 'blue',
};

// Some audit actions are written as "entity.verb" (e.g. "document.permanent_delete",
// "policy.publish"). Normalise to the trailing verb so the colour/label/description
// lookups match the same keys as the simple-verb actions.
const normalizeAction = (a) => {
  const s = (a || '').toLowerCase();
  return s.includes('.') ? s.split('.').pop() : s;
};

// Short, column-friendly tag labels for the Action chip (the column is narrow).
const ACTION_TAG_LABELS = {
  permanent_delete: 'Purge',
  publish: 'Publish',
  reject: 'Reject',
  submit: 'Submit',
  delete: 'Delete',
  view: 'View',
};

const prettyVerb = (v) => (v ? v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unknown');

const ACTION_OPTIONS = AUDIT_ACTION_OPTIONS;

// Genuine security-relevant actions (kept in sync with the dashboard's
// Security Alerts definition). Excludes generic create/update/view activity.
const SECURITY_ACTIONS = [
  'login_failed', 'account_locked', 'password_changed', 'password_reset',
  '2fa_disabled', '2fa_enabled', 'impersonate_start', 'suspend',
  'user_suspended', 'permission_changed', 'role_changed',
];

// IMPORTANT: the `value` here must match exactly what's stored in
// `auditLog.entityType` so the backend filter returns matching rows. Display
// labels can be friendlier but the value strings come from
// audit.middleware.js (PATH_TO_ENTITY + auth sub-path overrides), plus any
// URL segments that fall through to their raw form (e.g. "superadmin",
// "org-settings", "billing").
const ENTITY_TYPE_OPTIONS = [
  { value: 'Document', label: 'Document' },
  { value: 'User', label: 'User' },
  { value: 'Role', label: 'Role' },
  { value: 'Department', label: 'Department' },
  { value: 'Folder', label: 'Folder' },
  { value: 'Category', label: 'Category' },
  { value: 'Tag', label: 'Tag' },
  { value: 'Organisation', label: 'Organisation' },
  { value: 'Signature', label: 'Signature' },
  { value: 'Workflow', label: 'Workflow' },
  { value: 'SharedLink', label: 'Shared Link' },
  { value: 'Comment', label: 'Comment' },
  { value: 'Settings', label: 'Settings' },
  { value: 'Profile', label: 'Profile' },
  { value: 'Session', label: 'Session' },
  { value: 'Two-Factor Auth', label: 'Two-Factor Auth' },
  { value: 'Password Reset', label: 'Password Reset' },
  { value: 'superadmin', label: 'Super Admin' },
  { value: 'org-settings', label: 'Org Settings' },
  { value: 'billing', label: 'Billing' },
  { value: 'Version', label: 'Version' },
  { value: 'Notification', label: 'Notification' },
  { value: 'Share', label: 'Share' },
];

const AuditLogs = () => {
  const [searchParams] = useSearchParams();
  const isSecurityFilter = searchParams.get('filter') === 'security';

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState(isSecurityFilter ? SECURITY_ACTIONS.join(',') : undefined);
  const [entityTypeFilter, setEntityTypeFilter] = useState(undefined);
  const [dateRange, setDateRange] = useState(null);
  // Server-side sort so ordering spans the whole audit trail, not just the
  // current page. { field: <dataIndex>, order: 'ascend'|'descend' } | null.
  const [sortInfo, setSortInfo] = useState({ field: null, order: null });
  const { selectedOrgId } = useOrgContextStore();
  const debounceTimer = useRef(null);

  // Debounce search input — waits 500ms after user stops typing before triggering API call
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchInput(value);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      setSearch(value);
    }, 500);
  };

  // Clear debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const fetchLogs = useCallback(async (page = 1, limit = 20) => {
    setLoading(true);
    try {
      const params = { page, limit };
      if (search) params.search = search;
      if (actionFilter) params.action = actionFilter;
      if (entityTypeFilter) params.entityType = entityTypeFilter;
      if (dateRange && dateRange[0] && dateRange[1]) {
        params.startDate = dateRange[0].startOf('day').toISOString();
        params.endDate = dateRange[1].endOf('day').toISOString();
      }
      if (sortInfo.field) {
        params.sortBy = sortInfo.field;
        params.sortOrder = sortInfo.order === 'ascend' ? 'asc' : 'desc';
      }
      const res = await auditService.getLogs(params);
      const responseData = res.data?.data || res.data;
      setLogs(responseData?.data || []);
      setPagination({
        current: responseData?.pagination?.page || page,
        pageSize: responseData?.pagination?.limit || limit,
        total: responseData?.pagination?.total || 0,
      });
    } catch (error) {
      message.error('Unable to load audit logs. Please try again.');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [search, actionFilter, entityTypeFilter, dateRange, sortInfo, selectedOrgId]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Refresh resets search + all filters back to their defaults and reloads.
  // Clearing the filter state triggers the fetchLogs effect; if nothing is
  // applied we still force a reload so the button always refetches.
  const handleRefresh = () => {
    const defaultAction = isSecurityFilter ? SECURITY_ACTIONS.join(',') : undefined;
    const hasFilters =
      search || searchInput ||
      actionFilter !== defaultAction ||
      entityTypeFilter !== undefined ||
      dateRange !== null;
    if (hasFilters) {
      setSearchInput('');
      setSearch('');
      setActionFilter(defaultAction);
      setEntityTypeFilter(undefined);
      setDateRange(null);
    } else {
      fetchLogs();
    }
  };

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
      width: 180,
      sorter: true,
      render: (date) => {
        if (!date) return '-';
        return (
          <Text style={{ whiteSpace: 'nowrap' }}>
            {formatDateTime(date)}
          </Text>
        );
      },
    },
    {
      title: 'User Name',
      key: 'user',
      width: 220,
      render: (_, record) => {
        const user = record.user;
        if (!user) return <Text type="secondary">System</Text>;
        const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
        // Ellipsis + tooltip on overflow — long names/emails no longer bleed
        // into the neighbouring Action column's Tag.
        return (
          <div style={{ lineHeight: 1.4, minWidth: 0 }}>
            <Text strong ellipsis={{ tooltip: fullName }} style={{ display: 'block' }}>
              {fullName || '—'}
            </Text>
            <Text
              type="secondary"
              ellipsis={{ tooltip: user.email }}
              style={{ display: 'block', fontSize: 12 }}
            >
              {user.email}
            </Text>
          </div>
        );
      },
    },
    {
      title: 'Action',
      dataIndex: 'action',
      key: 'action',
      width: 100,
      // Not sortable — Action is a categorical field with its own "Filter by
      // Action" dropdown; it's filtered, not sorted (only Timestamp is sortable).
      render: (action) => {
        const norm = normalizeAction(action);
        const color = ACTION_COLORS[norm] || 'default';
        const label = ACTION_TAG_LABELS[norm] || prettyVerb(norm);
        return (
          <Tag color={color} style={{ whiteSpace: 'nowrap' }}>{label}</Tag>
        );
      },
    },
    {
      title: 'Module',
      dataIndex: 'entityType',
      key: 'entityType',
      width: 120,
      // Not sortable — categorical field with its own "Filter by Module"
      // dropdown; filtered, not sorted.
      render: (type, record) => {
        let label = type ? type.charAt(0).toUpperCase() + type.slice(1).replace(/_/g, ' ') : '-';
        // Map legacy "Auth" entity type based on action
        if (type && type.toLowerCase() === 'auth') {
          const action = (record.action || '').toLowerCase();
          if (action === 'logout' || action === 'login') label = 'Session';
          else if (action === 'update') label = 'Profile';
          else label = 'Profile';
        }
        return <Text style={{ whiteSpace: 'nowrap' }}>{label}</Text>;
      },
    },
    {
      title: 'Description',
      key: 'description',
      ellipsis: true,
      // The AuditLog schema doesn't carry a stored `description` field — we
      // synthesise a human-readable sentence from action + entityType + details
      // so the column is never just "-".
      render: (_, record) => {
        if (record.description) return record.description;

        const action = normalizeAction(record.action);
        const entityType = record.entityType || '';
        const details = record.details || {};
        // Prefer specific titles when the audit-write path captured them
        const itemName =
          details.documentTitle ||
          details.fileName ||
          details.title ||
          details.name ||
          null;

        // Action verb in past tense
        const VERB = {
          create: 'Created',
          update: 'Updated',
          delete: 'Deleted',
          permanent_delete: 'Permanently deleted',
          publish: 'Published',
          submit: 'Submitted',
          view: 'Viewed',
          download: 'Downloaded',
          upload: 'Uploaded',
          login: 'Signed in',
          logout: 'Signed out',
          sign: 'Signed',
          decline: 'Declined',
          approve: 'Approved',
          reject: 'Rejected',
          cancel: 'Cancelled',
          suspend: 'Suspended',
          activate: 'Activated',
          renew: 'Renewed',
          share: 'Shared',
          verify_2fa: 'Verified 2FA for',
          setup_2fa: 'Set up 2FA for',
          confirm_2fa: 'Confirmed 2FA for',
          resend_credentials: 'Resent credentials for',
        };
        const verb = VERB[action] || (action ? action.charAt(0).toUpperCase() + action.slice(1) : 'Performed action on');

        // Friendly entity-type label
        const entityLabel = entityType
          ? entityType.replace(/_/g, ' ')
          : 'record';

        // Session actions don't need a subject
        if (action === 'login' || action === 'logout') {
          return verb + (entityType === 'Session' ? ' to the platform' : '');
        }

        if (itemName) {
          return `${verb} ${entityLabel} "${itemName}"`;
        }
        return `${verb} ${entityLabel}`;
      },
    },
    {
      title: 'IP Address',
      dataIndex: 'ipAddress',
      key: 'ipAddress',
      width: 140,
      // Not sortable — categorical field, not a meaningful sort dimension for
      // an audit trail (only Timestamp is sortable).
      render: (ip) => (
        <Text code style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{ip || '-'}</Text>
      ),
    },
  ];

  return (
    <UpgradeGate feature="audit_logs" mode="page">
    <div>
      <PageHeader
        title={isSecurityFilter ? 'Security Alerts' : 'Audit Logs'}
        subtitle={isSecurityFilter ? 'Security-related audit events and alerts' : 'Complete audit trail of all system actions'}
        breadcrumbs={[{ label: 'Reports' }, { label: isSecurityFilter ? 'Security Alerts' : 'Audit Logs' }]}
      />

      <Card>
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search Logs..."
                prefix={<SearchOutlined />}
                value={searchInput}
                onChange={handleSearchChange}
                onPressEnter={() => { if (debounceTimer.current) clearTimeout(debounceTimer.current); setSearch(searchInput); }}
                style={{ width: 260 }}
                allowClear
                onClear={() => { setSearchInput(''); setSearch(''); }}
              />
              <Select
                placeholder="Filter by Action"
                value={actionFilter}
                onChange={(val) => setActionFilter(val)}
                style={{ width: 200 }}
                allowClear
                showSearch
                optionFilterProp="label"
                options={ACTION_OPTIONS}
              />
              <DatePicker
                value={dateRange?.[0] || null}
                onChange={(date) => setDateRange((prev) => [date, prev?.[1] || null])}
                placeholder="Start date"
                style={{ width: 140 }}
                allowClear
                format="YYYY-MM-DD"
                // Can't pick a Start date after the chosen End date. The End
                // picker already blocks dates before Start; together they keep
                // Start <= End no matter which one is chosen first.
                disabledDate={(current) => dateRange?.[1] && current && current.isAfter(dateRange[1], 'day')}
              />
              <DatePicker
                value={dateRange?.[1] || null}
                onChange={(date) => setDateRange((prev) => [prev?.[0] || null, date])}
                placeholder="End date"
                style={{ width: 140 }}
                allowClear
                format="YYYY-MM-DD"
                disabledDate={(current) => dateRange?.[0] && current && current.isBefore(dateRange[0], 'day')}
              />
              <Select
                placeholder="Filter by Module"
                value={entityTypeFilter}
                onChange={(val) => setEntityTypeFilter(val)}
                style={{ width: 180 }}
                allowClear
                options={ENTITY_TYPE_OPTIONS}
              />
            </Space>
          </Col>
          <Col>
            <Button icon={<ReloadOutlined />} onClick={handleRefresh}>
              Refresh
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          onChange={(_pag, _filters, sorter) => {
            // Server-side sort: update sortInfo only when the sort actually
            // changed (the guard stops pagination-only changes from recreating
            // fetchLogs and snapping the page back). The effect then refetches
            // page 1 with the new sort applied across the WHOLE audit trail,
            // ordering by the full createdAt datetime — not just the current page.
            const field = sorter?.order ? sorter.field : null;
            const order = sorter?.order || null;
            if (field !== sortInfo.field || order !== sortInfo.order) {
              setSortInfo({ field, order });
            }
          }}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} log entries`,
            onChange: (page, pageSize) => fetchLogs(page, pageSize),
          }}
          scroll={{ x: 1000 }}
          locale={{ emptyText: 'No audit logs found.' }}
        />
      </Card>
    </div>
    </UpgradeGate>
  );
};

export default AuditLogs;
