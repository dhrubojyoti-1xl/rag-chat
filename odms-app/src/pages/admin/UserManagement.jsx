import { useState, useEffect, useCallback } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Select, Tooltip, Badge, Empty, Switch, Divider,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EditOutlined,
  DeleteOutlined, MailOutlined, SafetyCertificateOutlined, UsergroupAddOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import PermissionButton from '../../components/common/PermissionButton.jsx';
import BulkUserImport from './BulkUserImport.jsx';
import userService from '../../services/user.service.js';
import roleService from '../../services/role.service.js';
import { ROLE_LABELS, ROLE_COLORS, USER_STATUS_COLORS, getRoleColor } from '../../utils/constants.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission } from '../../utils/permissions.js';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';
import { rules, getErrorMessage, toastMessages, LIMITS } from '../../utils/validation.js';
import { getStoredPageSize, storePageSize } from '../../utils/pageSize.js';

// localStorage key for this table's persisted page size.
const PAGE_SIZE_KEY = 'users';

// Roles that see all org documents regardless of department. Everyone else
// (employee, manager, custom roles) is department-scoped, so they can't see
// department-visibility documents without a department — which is why Department
// is required for those roles.
const ORG_WIDE_ROLES = ['org_admin', 'hr', 'super_admin'];
const departmentRequiredFor = (roleName) => !!roleName && !ORG_WIDE_ROLES.includes(roleName);

const { Text } = Typography;

const UserManagement = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: getStoredPageSize(PAGE_SIZE_KEY), total: 0 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [roles, setRoles] = useState([]);
  // Bulk select → activate / deactivate.
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [bulkStatusLoading, setBulkStatusLoading] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const { selectedOrgId } = useOrgContextStore();
  const currentUser = useAuthStore((s) => s.user);
  const currentUserId = currentUser?.id;

  // Action-level permission gates — show buttons only for granted permissions
  // (hasPermission auto-grants org_admin & super_admin). Mirrors the backend.
  const canCreateUsers = hasPermission(currentUser, 'users:create');
  const canUpdateUsers = hasPermission(currentUser, 'users:update');
  const canDeleteUsers = hasPermission(currentUser, 'users:delete');
  // True when the admin is editing their own account — disable the Status
  // field so they cannot accidentally lock themselves out.
  const isEditingSelf = selectedUser?.id === currentUserId;

  const fetchUsers = useCallback(async (page = 1, limit = getStoredPageSize(PAGE_SIZE_KEY)) => {
    setLoading(true);
    try {
      const params = { page, limit };
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;
      if (roleFilter) params.roleName = roleFilter;
      if (departmentFilter) params.departmentId = departmentFilter;
      const res = await userService.getAll(params);
      // Defensive extraction — the backend responds with
      // { success, message, data: { data: [...], pagination: {...} } }, but
      // handle every plausible shape (bare array, missing wrapper) so a
      // schema drift doesn't crash the whole page with a cryptic toast.
      const outer = res?.data?.data ?? res?.data ?? {};
      const list = Array.isArray(outer)
        ? outer
        : Array.isArray(outer?.data)
          ? outer.data
          : [];
      const pag = outer?.pagination || {};
      setUsers(list);
      setPagination({
        current: pag.page || page,
        pageSize: pag.limit || limit,
        total: pag.total || 0,
      });
    } catch (error) {
      // Surface the ACTUAL backend error (401 session expired, 403 no
      // permission, 500 server crash) instead of a generic "try again" —
      // the tester couldn't tell what was wrong from the previous toast.
      // Also dedupes concurrent duplicates via a stable message key so React
      // strict-mode's double-invoke in dev doesn't stack two identical
      // toasts on top of each other.
      const msg = getErrorMessage(error, 'Unable to load users. Please try again.');
      message.error({ content: msg, key: 'users-fetch-error' });
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, roleFilter, departmentFilter, selectedOrgId]);

  // Refresh resets search + filters back to defaults and reloads. Clearing the
  // filter state triggers the fetchUsers effect; if nothing is set we still
  // force a reload so the button always refetches.
  const handleRefresh = () => {
    if (search || statusFilter || roleFilter || departmentFilter) {
      setSearch('');
      setStatusFilter('');
      setRoleFilter('');
      setDepartmentFilter('');
    } else {
      fetchUsers();
    }
  };

  const fetchDepartments = async () => {
    try {
      const res = await userService.getDepartments();
      const data = res.data?.data;
      // API returns { departments: [...] } — extract the array
      const depts = Array.isArray(data)
        ? data
        : (data?.departments || Object.values(data || {}).find((v) => Array.isArray(v)) || []);
      setDepartments(depts);
    } catch {
      // Departments endpoint may not be built yet
      setDepartments([]);
    }
  };

  const fetchRoles = async () => {
    try {
      const res = await roleService.getAll();
      const data = res.data?.data;
      const list = Array.isArray(data)
        ? data
        : (data?.roles || Object.values(data || {}).find((v) => Array.isArray(v)) || []);
      setRoles(list);
    } catch {
      setRoles([]);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchDepartments();
    fetchRoles();
  }, [fetchUsers]);

  // If the backend rejects a user create/update with a message that clearly
  // maps to one form field (e.g. "Email already exists"), surface the error
  // INLINE on that field instead of a generic toast — the tester's UX is
  // "the field turned invalid so the error should be next to it".
  const routeApiErrorToField = (form, error, fallback) => {
    const msg = getErrorMessage(error, fallback);
    const lower = msg.toLowerCase();
    if (lower.includes('email')) {
      form.setFields([{ name: 'email', errors: [msg] }]);
      return;
    }
    if (lower.includes('phone') || lower.includes('contact')) {
      form.setFields([{ name: 'phone', errors: [msg] }]);
      return;
    }
    if (lower.includes('first name')) {
      form.setFields([{ name: 'firstName', errors: [msg] }]);
      return;
    }
    if (lower.includes('last name')) {
      form.setFields([{ name: 'lastName', errors: [msg] }]);
      return;
    }
    message.error(msg);
  };

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      await userService.create(values);
      message.success(toastMessages.userCreated);
      setCreateModalOpen(false);
      createForm.resetFields();
      fetchUsers();
    } catch (error) {
      routeApiErrorToField(createForm, error, 'Failed to create user');
    } finally {
      setCreateLoading(false);
    }
  };

  const handleEdit = async (values) => {
    if (!selectedUser) return;
    setEditLoading(true);
    try {
      // A cleared Department (allowClear) yields `undefined`, which axios drops
      // from the JSON body — so the backend never sees the clear. Normalize to
      // `null` so the removal is actually sent and persisted.
      const payload = { ...values, departmentId: values.departmentId ?? null };
      await userService.update(selectedUser.id, payload);
      message.success(toastMessages.userUpdated);
      setEditModalOpen(false);
      setSelectedUser(null);
      editForm.resetFields();
      fetchUsers(pagination.current, pagination.pageSize);
    } catch (error) {
      routeApiErrorToField(editForm, error, 'Failed to update user');
    } finally {
      setEditLoading(false);
    }
  };

  const handleOpenEdit = (user) => {
    setSelectedUser(user);
    editForm.setFieldsValue({
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone || '',
      roleName: user.role?.name || undefined,
      departmentId: user.department?.id || undefined,
      status: user.status,
    });
    setEditModalOpen(true);
  };

  const handleDeleteUser = async (id) => {
    try {
      await userService.delete(id);
      message.success('User deleted successfully.');
      fetchUsers(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete user'));
    }
  };

  const handleResendCredentials = async (id) => {
    try {
      await userService.resendCredentials(id);
      message.success(toastMessages.credentialsResent);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to resend credentials'));
    }
  };

  // Per-user 2FA enable/disable (Org Admin). A user's 2FA is "on" when they have
  // it set up (is2faEnabled) OR the admin has required it (twofaRequired).
  const runBulkDelete = async () => {
    setBulkStatusLoading(true);
    try {
      const res = await userService.bulkDelete(selectedRowKeys);
      message.success(res.data?.message || 'Users deleted.');
      setSelectedRowKeys([]);
      fetchUsers(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete users.'));
    } finally {
      setBulkStatusLoading(false);
    }
  };

  // Bulk hard-delete is irreversible, so it goes through an explicit warning
  // dialog (not the lighter Popconfirm used for deactivate/activate).
  const confirmBulkDelete = () => {
    const n = selectedRowKeys.length;
    Modal.confirm({
      title: `Permanently delete ${n} user${n === 1 ? '' : 's'}?`,
      okText: 'Delete permanently',
      okButtonProps: { danger: true },
      cancelText: 'Cancel',
      content: (
        <Text type="secondary">
          This cannot be undone. Their documents and folders are reassigned to the
          organisation admin.
        </Text>
      ),
      onOk: runBulkDelete,
    });
  };

  const [twofaBusyId, setTwofaBusyId] = useState(null);
  const applySet2fa = async (record, enabled) => {
    setTwofaBusyId(record.id);
    try {
      await userService.set2fa(record.id, enabled);
      message.success(
        enabled
          ? `2FA is now required for ${record.firstName}. They'll set it up on next login.`
          : `2FA disabled for ${record.firstName}.`,
      );
      fetchUsers();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update 2FA.'));
    } finally {
      setTwofaBusyId(null);
    }
  };
  const confirmToggle2fa = (record, next) => {
    Modal.confirm({
      title: next ? 'Require 2FA for this user?' : 'Disable 2FA for this user?',
      content: next
        ? `${record.firstName} ${record.lastName} will be required to set up two-factor authentication on their next login.`
        : `This resets ${record.firstName}'s two-factor setup. They won't be asked for a 2FA code at next login, unless your organisation requires 2FA for everyone.`,
      okText: next ? 'Require 2FA' : 'Disable 2FA',
      okButtonProps: { danger: !next },
      onOk: () => applySet2fa(record, next),
    });
  };

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'User Name',
      key: 'name',
      width: 280,
      sorter: (a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`),
      render: (_, record) => (
        <div>
          <Text strong>{record.firstName} {record.lastName}</Text>
          {record.linkedFromOtherOrg && (
            <Tooltip title="Member from another organisation — added here via the company switcher. Their name and password are managed in their home organisation; here you can set their role, department and status.">
              <Tag color="purple" style={{ marginLeft: 8, fontSize: 10 }}>Linked</Tag>
            </Tooltip>
          )}
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>{record.email}</Text>
        </div>
      ),
    },
    {
      title: 'Role',
      key: 'role',
      width: 120,
      sorter: (a, b) => (a.role?.name || '').localeCompare(b.role?.name || ''),
      render: (_, record) => (
        <Tag color={getRoleColor(record.role?.name)}>
          {ROLE_LABELS[record.role?.name] || record.role?.name || 'N/A'}
        </Tag>
      ),
    },
    {
      title: 'Department',
      key: 'department',
      width: 140,
      sorter: (a, b) => (a.department?.name || '').localeCompare(b.department?.name || ''),
      render: (_, record) => record.department?.name || '-',
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      sorter: (a, b) => (a.status || '').localeCompare(b.status || ''),
      filters: [
        { text: 'Active', value: 'active' },
        { text: 'Inactive', value: 'inactive' },
        // "Locked" removed — there is no account-locking feature, so only
        // active/inactive are valid user statuses (matches All Users, bug 0008188).
      ],
      onFilter: (value, record) => record.status === value,
      render: (status) => (
        <Tag color={USER_STATUS_COLORS[status] || 'default'}>
          {status?.charAt(0).toUpperCase() + status?.slice(1)}
        </Tag>
      ),
    },
    {
      title: '2FA',
      dataIndex: 'is2faEnabled',
      key: '2fa',
      width: 100,
      align: 'center',
      render: (enabled, record) => {
        // "On" = the user has 2FA set up OR the admin has required it for them.
        const on = enabled || record.twofaRequired;
        const isSuper = record.role?.name === 'super_admin';
        const isLinked = record.linkedFromOtherOrg;

        // Linked member: their two-factor authentication is managed by their home
        // organisation — show a disabled, Off toggle here.
        if (isLinked) {
          return (
            <Tooltip title="This user's two-factor authentication is managed by their home organisation.">
              <span style={{ display: 'inline-flex' }}>
                <Switch size="small" checkedChildren="On" unCheckedChildren="Off" checked={false} disabled />
              </span>
            </Tooltip>
          );
        }

        const canManage = canUpdateUsers && !isSuper;
        return (
          <Tooltip
            title={
              !canUpdateUsers
                ? "You don't have permission to manage 2FA."
                : isSuper
                  ? "The Master Admin manages their own two-factor authentication from My Profile — it can't be changed here."
                  : on
                    ? 'Two-factor is on — click to disable for this user.'
                    : 'Click to require two-factor for this user.'
            }
          >
            {/* Wrap the switch in a span so the tooltip still fires when the
                toggle is disabled — disabled controls don't emit pointer events,
                so a Tooltip directly on a disabled Switch may not show. */}
            <span style={{ display: 'inline-flex' }}>
              <Switch
                size="small"
                checkedChildren="On"
                unCheckedChildren="Off"
                checked={on}
                loading={twofaBusyId === record.id}
                disabled={!canManage || twofaBusyId === record.id}
                onChange={(next) => confirmToggle2fa(record, next)}
              />
            </span>
          </Tooltip>
        );
      },
    },
    {
      title: 'Last Log In',
      dataIndex: 'lastLogin',
      key: 'lastLogin',
      width: 190,
      sorter: (a, b) => new Date(a.lastLogin || 0) - new Date(b.lastLogin || 0),
      render: (date) => (
        <span style={{ whiteSpace: 'nowrap' }}>{date ? formatDateTime(date) : 'Never'}</span>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 160,
      render: (_, record) => {
        const isOrgAdminRow = record.role?.name === 'org_admin';
        // Linked member: their identity is owned by their home organisation. Here
        // you can only edit their role/department or remove them from THIS org
        // (unlink) — never reset their credentials or hard-delete the account.
        const isLinked = record.linkedFromOtherOrg;
        return (
          <Space size="small">
            <PermissionButton
              allowed={canUpdateUsers}
              tooltip="Edit"
              deniedTooltip="You don't have permission to edit users."
              size="small"
              icon={<EditOutlined />}
              onClick={() => handleOpenEdit(record)}
            />
            {/* The platform Super Admin (Master Admin) can only be edited from
                here — its credentials aren't resent and it can't be deleted. */}
            {record.role?.name !== 'super_admin' && (
            <>
            <PermissionButton
              allowed={canUpdateUsers && !isLinked}
              tooltip="Resend Credentials"
              deniedTooltip={isLinked
                ? "This member's credentials are managed by their home organisation."
                : "You don't have permission to manage users."}
              size="small"
              icon={<MailOutlined />}
              confirm={{
                title: 'Resend credentials?',
                description: 'This will automatically reset the password and send new credentials via email.',
                onConfirm: () => handleResendCredentials(record.id),
                okText: 'Resend',
              }}
            />
            <PermissionButton
              allowed={canDeleteUsers && !isOrgAdminRow}
              tooltip={isLinked ? 'Remove from organisation' : 'Delete'}
              deniedTooltip={isOrgAdminRow
                ? 'Organisation admin cannot be deleted.'
                : "You don't have permission to delete users."}
              size="small"
              danger
              icon={<DeleteOutlined />}
              confirm={{
                title: isLinked ? 'Remove from this organisation?' : 'Delete this user?',
                description: isLinked
                  ? 'This removes the member from this organisation only. Their account in their home organisation is unaffected.'
                  : 'This will permanently delete the user and all their related data. This action cannot be undone.',
                onConfirm: () => handleDeleteUser(record.id),
                okText: isLinked ? 'Remove' : 'Delete',
                okButtonProps: { danger: true },
              }}
            />
            </>
            )}
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="User Management"
        subtitle="Manage organisation users and their roles"
        breadcrumbs={[{ label: 'Administration' }, { label: 'Users' }]}
      />

      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search Users..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onPressEnter={() => fetchUsers()}
                style={{ width: 250 }}
                allowClear
                maxLength={100}
              />
              <Select
                placeholder="Role"
                value={roleFilter || undefined}
                onChange={(val) => setRoleFilter(val || '')}
                style={{ width: 160 }}
                allowClear
              >
                {roles.map((r) => (
                  <Select.Option key={r.id} value={r.name}>
                    {ROLE_LABELS[r.name] || r.name}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Department"
                value={departmentFilter || undefined}
                onChange={(val) => setDepartmentFilter(val || '')}
                style={{ width: 180 }}
                allowClear
                showSearch
                optionFilterProp="children"
              >
                {departments.map((d) => (
                  <Select.Option key={d.id} value={d.id}>
                    {d.name}
                  </Select.Option>
                ))}
              </Select>
              <Select
                placeholder="Status"
                value={statusFilter || undefined}
                onChange={(val) => setStatusFilter(val || '')}
                style={{ width: 120 }}
                allowClear
              >
                <Select.Option value="active">Active</Select.Option>
                <Select.Option value="inactive">Inactive</Select.Option>
              </Select>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={handleRefresh}>
                Refresh
              </Button>
            </Space>
          </Col>
          <Col>
            <Space>
              <PermissionButton
                allowed={canCreateUsers}
                tooltip=""
                deniedTooltip="You don't have permission to add users."
                icon={<UsergroupAddOutlined />}
                onClick={() => setBulkImportOpen(true)}
              >
                Bulk Import
              </PermissionButton>
              <PermissionButton
                allowed={canCreateUsers}
                tooltip=""
                deniedTooltip="You don't have permission to add users."
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => setCreateModalOpen(true)}
              >
                Add User
              </PermissionButton>
            </Space>
          </Col>
        </Row>

        <BulkUserImport
          open={bulkImportOpen}
          onClose={() => setBulkImportOpen(false)}
          onImported={() => fetchUsers()}
        />

        {/* Bulk action bar — appears once one or more users are ticked. Self and
            the last active admin are protected server-side and reported as
            skipped. */}
        {canDeleteUsers && selectedRowKeys.length > 0 && (
          <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Text type="secondary" style={{ fontSize: 13 }}>{selectedRowKeys.length} selected</Text>
            <Button size="small" onClick={() => setSelectedRowKeys([])}>Clear</Button>
            <Button
              danger
              type="primary"
              size="small"
              icon={<DeleteOutlined />}
              loading={bulkStatusLoading}
              onClick={confirmBulkDelete}
            >
              Delete selected
            </Button>
          </div>
        )}

        <Table
          columns={columns}
          dataSource={users}
          rowKey="id"
          loading={loading}
          {...(canDeleteUsers
            ? {
                rowSelection: {
                  selectedRowKeys,
                  onChange: (keys) => setSelectedRowKeys(keys),
                  // Can't delete your own account — disable your own row.
                  getCheckboxProps: (record) => ({
                    disabled: record.id === currentUserId,
                  }),
                },
              }
            : {})}
          showSorterTooltip={{ target: 'sorter-icon' }}
          locale={{
            emptyText: (
              <Empty
                description={
                  search ? (
                    <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                      No results matching &quot;{search.length > 40 ? `${search.slice(0, 40)}…` : search}&quot;.
                    </span>
                  ) : (
                    'No users yet.'
                  )
                }
              />
            ),
          }}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} users`,
            onChange: (page, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); fetchUsers(page, pageSize); },
          }}
        />
      </Card>

      {/* Create User Modal */}
      <Modal
        title="Add New User"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); }}
        footer={null}
        width={500}
      >
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="firstName"
                label="First Name"
                rules={rules.firstName()}
                validateFirst
                required
                // trimStart on every keystroke — a value of just spaces
                // (like "   ") becomes "" immediately, so the required rule
                // fires with "First Name is required." inline instead of
                // letting the whitespace-only value reach the backend and
                // trigger the generic "Validation error" toast.
                normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
              >
                <Input placeholder="First Name" maxLength={50} showCount={inputCharCount} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="lastName"
                label="Last Name"
                rules={rules.lastName()}
                validateFirst
                required
                normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
              >
                <Input placeholder="Last Name" maxLength={50} showCount={inputCharCount} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="email"
            label="Email ID"
            rules={rules.email()}
            required
          >
            <Input
              placeholder="user@organisation.com"
              maxLength={LIMITS.EMAIL_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item name="phone" label="Contact Number (Optional)" rules={rules.phone()}>
            <Input placeholder="+91 98765 43210" maxLength={15} />
          </Form.Item>

          <Form.Item
            name="roleName"
            label="Role"
            rules={[{ required: true, message: 'Please Select a Role.' }]}
            required
          >
            <Select placeholder="Select Role">
              {/* Org Admin is not assignable from Add User, so it's excluded
                  entirely (super_admin is never an option either). */}
              {roles
                .filter((r) => r.name !== 'super_admin' && r.name !== 'org_admin')
                .map((r) => (
                  <Select.Option key={r.id} value={r.name}>
                    {ROLE_LABELS[r.name] || r.name}
                  </Select.Option>
                ))}
            </Select>
          </Form.Item>

          {departments.length > 0 && (
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.roleName !== cur.roleName}>
              {({ getFieldValue }) => {
                const req = departmentRequiredFor(getFieldValue('roleName'));
                return (
                  <Form.Item
                    name="departmentId"
                    label={req ? 'Department' : 'Department (Optional)'}
                    required={req}
                    rules={req ? [{ required: true, message: 'Department is required for this role so the user can access documents.' }] : []}
                  >
                    <Select placeholder="Select Department" allowClear>
                      {departments.map((d) => (
                        <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                );
              }}
            </Form.Item>
          )}

          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            A random password will be generated and sent to the user's email.
          </Text>

          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={createLoading}>
                Create User
              </Button>
              <Button onClick={() => { setCreateModalOpen(false); createForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        title="Edit User"
        open={editModalOpen}
        onCancel={() => { setEditModalOpen(false); setSelectedUser(null); editForm.resetFields(); }}
        footer={null}
        width={500}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEdit}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="firstName"
                label="First Name"
                rules={rules.firstName()}
                validateFirst
                required
                normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
              >
                <Input placeholder="First Name" maxLength={50} showCount={inputCharCount} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="lastName"
                label="Last Name"
                rules={rules.lastName()}
                validateFirst
                required
                normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
              >
                <Input placeholder="Last Name" maxLength={50} showCount={inputCharCount} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="phone" label="Contact Number" rules={rules.phone()}>
            <Input placeholder="+91 98765 43210" maxLength={15} />
          </Form.Item>

          <Form.Item
            name="roleName"
            label="Role"
            rules={[{ required: true, message: 'Please Select a Role.' }]}
            required
          >
            <Select placeholder="Select Role" disabled={isEditingSelf}>
              {/* When editing the Master Admin, show its label (its role isn't
                  an assignable option, so add a disabled entry so the field
                  reads "Master Admin" instead of the raw "super_admin"). */}
              {selectedUser?.role?.name === 'super_admin' && (
                <Select.Option value="super_admin" disabled>
                  {ROLE_LABELS.super_admin || 'Master Admin'}
                </Select.Option>
              )}
              {roles
                // Org Admin isn't assignable via edit either, so it's hidden —
                // EXCEPT when the edited user already is an Org Admin, where it's
                // shown (disabled) so their current role still displays and
                // submits unchanged rather than being blanked out.
                .filter((r) =>
                  r.name !== 'super_admin' &&
                  (r.name !== 'org_admin' || selectedUser?.role?.name === 'org_admin'))
                .map((r) => (
                  <Select.Option
                    key={r.id}
                    value={r.name}
                    disabled={r.name === 'org_admin' && selectedUser?.role?.name !== 'org_admin'}
                  >
                    {ROLE_LABELS[r.name] || r.name}
                  </Select.Option>
                ))}
            </Select>
          </Form.Item>

          {departments.length > 0 && (
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.roleName !== cur.roleName}>
              {({ getFieldValue }) => {
                const req = departmentRequiredFor(getFieldValue('roleName'));
                return (
                  <Form.Item
                    name="departmentId"
                    label={req ? 'Department' : 'Department (Optional)'}
                    required={req}
                    rules={req ? [{ required: true, message: 'Department is required for this role so the user can access documents.' }] : []}
                  >
                    <Select placeholder="Select Department" allowClear>
                      {departments.map((d) => (
                        <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                );
              }}
            </Form.Item>
          )}

          <Form.Item
            name="status"
            label="Status"
            extra={isEditingSelf ? 'You cannot change your own status. Ask another administrator to do it for you.' : undefined}
          >
            <Select disabled={isEditingSelf}>
              <Select.Option value="active">Active</Select.Option>
              <Select.Option value="inactive">Inactive</Select.Option>
            </Select>
          </Form.Item>

          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={editLoading}>
                Save Changes
              </Button>
              <Button onClick={() => { setEditModalOpen(false); setSelectedUser(null); editForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default UserManagement;
