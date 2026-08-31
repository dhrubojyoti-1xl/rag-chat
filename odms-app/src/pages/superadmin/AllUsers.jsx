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
  Popconfirm,
} from 'antd';
import {
  SearchOutlined,
  ReloadOutlined,
  CheckCircleOutlined,
  StopOutlined,
  UserSwitchOutlined,
  ClearOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import ImpersonateModal from '../../components/superadmin/ImpersonateModal.jsx';
import superadminService from '../../services/superadmin.service.js';
import { useImpersonationStore } from '../../store/impersonationStore.js';
import { formatDate, formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import { getRoleColor, ROLE_LABELS } from '../../utils/constants.js';

const { Text } = Typography;

const AllUsers = () => {
  const startImpersonation = useImpersonationStore((s) => s.start);
  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonating, setImpersonating] = useState(false);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [nameSearch, setNameSearch] = useState('');
  const [emailSearch, setEmailSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [orgFilter, setOrgFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [orgOptions, setOrgOptions] = useState([]);
  const [roleOptions, setRoleOptions] = useState([]);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });

  const fetchOrgList = async () => {
    try {
      const res = await superadminService.getOrgList();
      setOrgOptions(res.data?.data || res.data || []);
    } catch {
      // silent fail
    }
  };

  const fetchRolesList = async () => {
    try {
      const res = await superadminService.getRolesList();
      const list = res.data?.data || res.data || [];
      setRoleOptions(Array.isArray(list) ? list : []);
    } catch {
      // silent fail — keep the dropdown empty rather than crash
    }
  };

  const fetchUsers = useCallback(
    async (page = 1, limit = 20) => {
      setLoading(true);
      try {
        const params = { page, limit };
        if (nameSearch) params.name = nameSearch;
        if (emailSearch) params.email = emailSearch;
        if (statusFilter) params.status = statusFilter;
        if (orgFilter) params.orgId = orgFilter;
        if (roleFilter) params.role = roleFilter;

        const res = await superadminService.getAllUsersAcrossOrgs(params);
        const d = res.data?.data || res.data;
        setUsers(d.data || []);
        setPagination({
          current: d.pagination?.page || page,
          pageSize: d.pagination?.limit || limit,
          total: d.pagination?.total || 0,
        });
      } catch {
        message.error('Unable to load users. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [nameSearch, emailSearch, statusFilter, orgFilter, roleFilter]
  );

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(
    nameSearch || emailSearch || statusFilter || orgFilter || roleFilter
  );

  // Reset every filter at once. The fetch effect (keyed on fetchUsers, which
  // depends on the filter state) refetches automatically once they clear.
  const clearFilters = () => {
    setNameSearch('');
    setEmailSearch('');
    setStatusFilter('');
    setOrgFilter('');
    setRoleFilter('');
  };

  useEffect(() => {
    fetchOrgList();
    fetchRolesList();
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Start a read-only, silent "view as" session for the chosen user. The user
  // is never notified — no email, no notification, no lastLogin change.
  const confirmImpersonate = async () => {
    if (!impersonateTarget) return;
    setImpersonating(true);
    try {
      const res = await superadminService.impersonateUser(impersonateTarget.id);
      const { token, user } = res.data?.data || {};
      if (!token) throw new Error('No session token returned');
      startImpersonation({ token, user });
      // Hard redirect rather than client-side navigate: changing the auth role
      // while still on the super-admin-only route trips its guard → /403. A
      // full reload lands cleanly on the impersonated dashboard.
      window.location.assign('/dashboard');
    } catch (error) {
      message.error(getErrorMessage(error, 'Unable to start view-as session.'));
      setImpersonating(false);
    }
  };

  const handleSetStatus = async (record, status) => {
    try {
      await superadminService.setUserStatus(record.id, status);
      message.success(status === 'active' ? 'User activated' : 'User deactivated');
      fetchUsers(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update user status'));
    }
  };

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) => (
        <Text strong>{(pagination.current - 1) * pagination.pageSize + index + 1}</Text>
      ),
    },
    {
      title: 'User Name',
      key: 'name',
      render: (_, record) => (
        <Text strong>{`${record.firstName} ${record.lastName}`}</Text>
      ),
    },
    {
      title: 'Email ID',
      dataIndex: 'email',
      key: 'email',
    },
    {
      title: 'Organisation Name',
      key: 'org',
      render: (_, record) => (
        <div>
          <Text>{record.organization?.name || 'N/A'}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 11 }}>
            {record.organization?.slug}
          </Text>
        </div>
      ),
    },
    {
      title: 'Role',
      key: 'role',
      render: (_, record) => {
        const role = record.role?.name || 'N/A';
        return (
          <Tag color={getRoleColor(role)}>
            {ROLE_LABELS[role] || role.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
          </Tag>
        );
      },
    },
    {
      title: 'Department',
      key: 'department',
      render: (_, record) => record.department?.name || <Text type="secondary">—</Text>,
    },
    {
      title: 'Status',
      key: 'status',
      // No column-header filter here — all filtering on this page is done via
      // the toolbar (Search / Organisation / Role / Status) for consistency.
      render: (_, record) => {
        // If the user's organisation is suspended, override the displayed
        // status to "Suspended" — those users can't sign in anyway because
        // the auth middleware blocks logins for users in inactive orgs.
        if (record.organization?.isActive === false) {
          return <Tag color="error">Suspended</Tag>;
        }
        const status = record.status;
        // Only 'active' / 'inactive' are valid user statuses — there is no
        // account-locking feature, so no 'locked' state is ever rendered.
        return (
          <Tag color={status === 'active' ? 'success' : 'error'}>
            {status ? status.charAt(0).toUpperCase() + status.slice(1) : 'N/A'}
          </Tag>
        );
      },
    },
    {
      title: 'Last Login',
      dataIndex: 'lastLogin',
      key: 'lastLogin',
      width: 170,
      render: (date) =>
        date ? formatDateTime(date) : <Text type="secondary">Never</Text>,
    },
    {
      title: 'Created At',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (date) => formatDateTime(date),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 180,
      align: 'center',
      fixed: 'right',
      render: (_, record) => {
        const isSuperAdmin = record.role?.name === 'super_admin';
        const orgSuspended = record.organization?.isActive === false;
        // Inactive/suspended users can't be impersonated — the auth middleware
        // would reject the session on the next request (bug 0013894).
        const userInactive = record.status !== 'active';

        // Read-only "view as" — available for any non-super-admin in an active
        // organisation. Silent: the user is never notified.
        const viewAsBtn = (
          <Tooltip
            title={
              isSuperAdmin
                ? 'Cannot view as a super admin'
                : orgSuspended
                  ? 'Organisation is suspended'
                  : userInactive
                    ? 'Cannot view as an inactive or suspended user'
                    : `Impersonate ${record.organization?.name || 'organisation'}`
            }
          >
            <Button
              size="small"
              icon={<UserSwitchOutlined />}
              style={{ color: isSuperAdmin || orgSuspended || userInactive ? undefined : '#1677ff' }}
              disabled={isSuperAdmin || orgSuspended || userInactive}
              onClick={() =>
                setImpersonateTarget({
                  id: record.id,
                  name: `${record.firstName || ''} ${record.lastName || ''}`.trim() || record.email,
                  email: record.email,
                  orgName: record.organization?.name,
                })
              }
            />
          </Tooltip>
        );

        // A user whose ORG is suspended can't sign in regardless of their own
        // status — reactivate the organisation first (Super Admin → Organizations).
        // The platform's Super Admin (Master Admin) cannot be deactivated — that
        // would lock the platform out of its own account. Show the button
        // DISABLED (matching the disabled "view as" icon) so the row stays
        // visually consistent.
        let statusBtn;
        if (isSuperAdmin) {
          statusBtn = (
            <Tooltip title="The Master Admin cannot be deactivated.">
              <Button size="small" danger icon={<StopOutlined />} disabled>
                Deactivate
              </Button>
            </Tooltip>
          );
        } else if (orgSuspended) {
            statusBtn = (
              <Tooltip title="Organisation is suspended — reactivate the organisation first">
                <Button size="small" disabled icon={<CheckCircleOutlined />} />
              </Tooltip>
            );
          } else if (record.status === 'active') {
            statusBtn = (
              <Popconfirm
                title="Deactivate this user?"
                description="They will be logged out and unable to sign in."
                onConfirm={() => handleSetStatus(record, 'inactive')}
                okText="Deactivate"
                okButtonProps={{ danger: true }}
              >
                <Tooltip title="Deactivate user">
                  <Button size="small" danger icon={<StopOutlined />}>
                    Deactivate
                  </Button>
                </Tooltip>
              </Popconfirm>
            );
          } else {
            statusBtn = (
              <Popconfirm
                title="Activate this user?"
                onConfirm={() => handleSetStatus(record, 'active')}
                okText="Activate"
              >
                <Tooltip title="Activate user">
                  <Button size="small" type="primary" icon={<CheckCircleOutlined />}>
                    Activate
                  </Button>
                </Tooltip>
              </Popconfirm>
            );
        }

        return (
          <Space>
            {viewAsBtn}
            {statusBtn}
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="All Users"
        subtitle="View all users across all organisations"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'All Users' }]}
      />

      <Card>
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by name"
                prefix={<SearchOutlined />}
                value={nameSearch}
                onChange={(e) => setNameSearch(e.target.value)}
                onPressEnter={() => fetchUsers()}
                style={{ width: 200 }}
                allowClear
              />
              <Input
                placeholder="Search by Email ID"
                prefix={<SearchOutlined />}
                value={emailSearch}
                onChange={(e) => setEmailSearch(e.target.value)}
                onPressEnter={() => fetchUsers()}
                style={{ width: 220 }}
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
                placeholder="Role"
                value={roleFilter || undefined}
                onChange={(val) => setRoleFilter(val || '')}
                style={{ width: 170 }}
                allowClear
                showSearch
                optionFilterProp="children"
              >
                {roleOptions.map((r) => (
                  <Select.Option key={r} value={r}>
                    {r.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Status"
                value={statusFilter || undefined}
                onChange={(val) => setStatusFilter(val || '')}
                style={{ width: 130 }}
                allowClear
              >
                {/* Only the statuses the system actually supports: active /
                    inactive (user.status) and suspended (synthetic — the user's
                    org is suspended). "Locked" was removed as there is no
                    account-locking feature, so it always returned no data
                    (bug 0008188). */}
                <Select.Option value="active">Active</Select.Option>
                <Select.Option value="inactive">Inactive</Select.Option>
                <Select.Option value="suspended">Suspended</Select.Option>
              </Select>
              <Button
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={() => fetchUsers()}
              >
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
          dataSource={users}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} users`,
            onChange: (page, pageSize) => fetchUsers(page, pageSize),
          }}
          scroll={{ x: 1300 }}
        />
      </Card>

      <ImpersonateModal
        open={!!impersonateTarget}
        target={impersonateTarget}
        loading={impersonating}
        onConfirm={confirmImpersonate}
        onCancel={() => setImpersonateTarget(null)}
      />
    </div>
  );
};

export default AllUsers;
