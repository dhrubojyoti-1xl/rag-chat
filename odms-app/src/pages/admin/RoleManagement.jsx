import { useState, useEffect, useCallback, useMemo } from 'react';
import UpgradeGate from '../../components/common/UpgradeGate.jsx';
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Tooltip, Checkbox, Divider, Badge, Empty, Select,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EditOutlined,
  DeleteOutlined, SafetyCertificateOutlined, LockOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import PermissionButton from '../../components/common/PermissionButton.jsx';
import roleService from '../../services/role.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission } from '../../utils/permissions.js';
import { rules, getErrorMessage, toastMessages } from '../../utils/validation.js';
import { getStoredPageSize, storePageSize } from '../../utils/pageSize.js';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';

const { Text } = Typography;

// localStorage key for this table's persisted page size.
const PAGE_SIZE_KEY = 'roles';

const extractArray = (resData) => {
  const d = resData?.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    const firstArray = Object.values(d).find((v) => Array.isArray(v));
    if (firstArray) return firstArray;
  }
  return [];
};

const PERMISSION_GROUPS = [
  { label: 'Documents', permissions: ['documents:read', 'documents:create', 'documents:update', 'documents:delete', 'documents:download', 'documents:sign'] },
  { label: 'Users', permissions: ['users:read', 'users:create', 'users:update', 'users:delete'] },
  { label: 'Roles', permissions: ['roles:read', 'roles:create', 'roles:update', 'roles:delete'] },
  { label: 'Departments', permissions: ['departments:read', 'departments:create', 'departments:update', 'departments:delete'] },
  { label: 'Folders', permissions: ['folders:read', 'folders:create', 'folders:update', 'folders:delete'] },
  { label: 'Policies', permissions: ['policies:read', 'policies:view', 'policies:download', 'policies:create', 'policies:submit'] },
  { label: 'Comments', permissions: ['comments:read', 'comments:create', 'comments:update', 'comments:delete'] },
  { label: 'Audit', permissions: ['audit:read'] },
  { label: 'Reports', permissions: ['reports:read'] },
  { label: 'Settings', permissions: ['settings:read', 'settings:update'] },
];

const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.permissions);

const PERMISSION_COLORS = {
  documents: 'blue', users: 'purple', roles: 'magenta', departments: 'cyan',
  folders: 'orange', policies: 'gold', comments: 'green', audit: 'red', reports: 'geekblue', settings: 'volcano',
};

const RoleManagement = () => {
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  // Role-type filter: 'all' | 'system' (built-in, locked) | 'custom' (org-created).
  const [typeFilter, setTypeFilter] = useState('all');
  // Controlled pagination — survives this page's frequent re-renders.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: getStoredPageSize(PAGE_SIZE_KEY) });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState(null);
  const [saving, setSaving] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const { selectedOrgId } = useOrgContextStore();
  const currentUser = useAuthStore((s) => s.user);
  const canCreateRoles = hasPermission(currentUser, 'roles:create');
  const canUpdateRoles = hasPermission(currentUser, 'roles:update');
  const canDeleteRoles = hasPermission(currentUser, 'roles:delete');
  const [createPerms, setCreatePerms] = useState([]);
  const [editPerms, setEditPerms] = useState([]);

  const fetchRoles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await roleService.getAll();
      setRoles(extractArray(res.data));
    } catch {
      message.error('Unable to load roles. Please try again.');
      setRoles([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => { fetchRoles(); }, [fetchRoles]);

  // const handleCreate = async (values) => {
  //   if (!values.permissions || values.permissions.length === 0) {
  //     message.warning('At least one permission must be selected');
  //     return;
  //   }
  //   setSaving(true);
  //   try {
  //     await roleService.create({ name: values.name, permissions: values.permissions });
  //     message.success(toastMessages.roleCreated);
  //     setCreateModalOpen(false);
  //     createForm.resetFields();
  //     fetchRoles();
  //   } catch (error) {
  //     message.error(getErrorMessage(error, 'Failed to create role'));
  //   } finally {
  //     setSaving(false);
  //   }
  // };

    const handleCreate = async (values) => {
      if (!createPerms || createPerms.length === 0) {
        message.warning('Please select at least one permission.');
        return;
      }
      setSaving(true);
      try {
        await roleService.create({ name: values.name, permissions: createPerms });
        message.success(toastMessages.roleCreated);
        setCreateModalOpen(false);
        setCreatePerms([]);
        createForm.resetFields();
        fetchRoles();
      } catch (error) {
        message.error(getErrorMessage(error, 'Failed to create role'));
      } finally {
        setSaving(false);
      }
    };
  
  // const handleEdit = async (values) => {
  //   if (!selectedRole) return;
  //   if (!values.permissions || values.permissions.length === 0) {
  //     message.warning('At least one permission must be selected');
  //     return;
  //   }
  //   setSaving(true);
  //   try {
  //     await roleService.update(selectedRole.id, { name: values.name, permissions: values.permissions });
  //     message.success(toastMessages.roleUpdated);
  //     setEditModalOpen(false);
  //     setSelectedRole(null);
  //     editForm.resetFields();
  //     fetchRoles();
  //   } catch (error) {
  //     message.error(getErrorMessage(error, 'Failed to update role'));
  //   } finally {
  //     setSaving(false);
  //   }
  // };

  const handleEdit = async (values) => {
    if (!selectedRole) return;
    if (!editPerms || editPerms.length === 0) {
      message.warning('Please select at least one permission.');
      return;
    }
    setSaving(true);
    try {
      await roleService.update(selectedRole.id, { name: values.name, permissions: editPerms });
      message.success(toastMessages.roleUpdated);
      setEditModalOpen(false);
      setSelectedRole(null);
      setEditPerms([]);
      editForm.resetFields();
      fetchRoles();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update role'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await roleService.delete(id);
      message.success(toastMessages.roleDeleted);
      fetchRoles();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete role'));
    }
  };

  // const openEdit = (role) => {
  //   setSelectedRole(role);
  //   const perms = Array.isArray(role.permissions) ? role.permissions : [];
  //   editForm.setFieldsValue({ name: role.name, permissions: perms });
  //   setEditModalOpen(true);
  // };

  const openEdit = (role) => {
  setSelectedRole(role);
  const perms = Array.isArray(role.permissions) ? role.permissions : [];
  editForm.setFieldsValue({ name: role.name, permissions: perms });
  setEditPerms(perms); // ← MISSING
  setEditModalOpen(true);
};

  // Default order: newest first, so a just-created role appears at the top
  // and the user gets immediate visual confirmation it was saved.
  // Memoized so its reference is stable across the page's frequent re-renders
  // (socket notifications, org-context updates). An unstable dataSource forces
  // the Table — and its open page-size popup — to reconcile and close mid-click.
  const filtered = useMemo(() => {
    // Hide the platform super_admin (Master Admin) role — it's not an org-
    // manageable role. Super admins bypass permission checks, so editing its
    // permissions has no effect, and its name is locked, so "Edit" would only
    // surface a confusing validation state. It should never appear here.
    let list = roles.filter((r) => r.name !== 'super_admin');
    if (search) {
      list = list.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()));
    }
    if (typeFilter === 'system') list = list.filter((r) => r.isSystem);
    else if (typeFilter === 'custom') list = list.filter((r) => !r.isSystem);
    return list.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }, [roles, search, typeFilter]);

  // const handleSelectAll = (form, group, checked) => {
  //   const current = form.getFieldValue('permissions') || [];
  //   let updated;
  //   if (checked) {
  //     updated = [...new Set([...current, ...group.permissions])];
  //   } else {
  //     updated = current.filter((p) => !group.permissions.includes(p));
  //   }
  //   form.setFieldsValue({ permissions: updated });
  // };

  const handleSelectAll = (group, checked, currentPerms, setPerms) => {
  const updated = checked
    ? [...new Set([...currentPerms, ...group.permissions])]
    : currentPerms.filter((p) => !group.permissions.includes(p));
  setPerms(updated);
};

  const columns = [
    {
      title: 'Role Name', key: 'name', width: 240, sorter: (a, b) => (a.name || '').localeCompare(b.name || ''),
      render: (_, r) => (
        <Space>
          <SafetyCertificateOutlined style={{ color: '#722ed1', fontSize: 16 }} />
          <Text strong>{r.name}</Text>
          {r.isSystem && <Tag color="red" icon={<LockOutlined />}>System</Tag>}
        </Space>
      ),
    },
    {
      title: 'Permissions', key: 'permissions', width: 350,
      render: (_, r) => {
        const perms = Array.isArray(r.permissions) ? r.permissions : [];
        if (perms.length === 0) return <Text type="secondary">No permissions</Text>;
        const groups = {};
        perms.forEach((p) => {
          const [category] = p.split(':');
          if (!groups[category]) groups[category] = 0;
          groups[category]++;
        });
        return (
          <Space wrap size={4}>
            {Object.entries(groups).map(([cat, count]) => (
              <Tag key={cat} color={PERMISSION_COLORS[cat] || 'default'}>{cat} ({count})</Tag>
            ))}
          </Space>
        );
      },
    },
    {
      title: 'Users', key: 'users', width: 90, align: 'center', sorter: (a, b) => (a._count?.users || 0) - (b._count?.users || 0),
      render: (_, r) => <Badge count={r._count?.users || 0} showZero color={r._count?.users > 0 ? '#1890ff' : '#d9d9d9'} />,
    },
    {
      title: 'Created At', dataIndex: 'createdAt', key: 'createdAt', width: 190, sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{d ? formatDateTime(d) : '-'}</span>,
    },
    {
      title: 'Actions', key: 'actions', width: 120, align: 'center',
      render: (_, r) => {
        const hasUsers = (r._count?.users || 0) > 0;
        return (
          <Space size="small">
            <PermissionButton
              allowed={canUpdateRoles}
              tooltip={r.isSystem ? 'Edit permissions (name is locked)' : 'Edit'}
              deniedTooltip="You don't have permission to edit roles."
              size="small"
              icon={<EditOutlined />}
              onClick={() => openEdit(r)}
            />
            <PermissionButton
              allowed={canDeleteRoles && !r.isSystem && !hasUsers}
              tooltip="Delete"
              deniedTooltip={r.isSystem ? 'System role cannot be deleted.' : hasUsers ? 'Role has assigned users.' : "You don't have permission to delete roles."}
              size="small"
              danger
              icon={<DeleteOutlined />}
              confirm={{
                title: 'Delete this role?',
                onConfirm: () => handleDelete(r.id),
                okText: 'Delete',
                okButtonProps: { danger: true },
              }}
            />
          </Space>
        );
      },
    },
  ];

  // const renderFormContent = (form) => (
  //   <>
  //     <Form.Item name="name" label="Role Name" rules={rules.roleName()} required>
  //       <Input.TextArea rows={1} placeholder="e.g., Editor, Viewer, Approver" maxLength={50} showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }} style={{ resize: 'none' }} />
  //     </Form.Item>
  //     <Divider>Permissions</Divider>
  //     <Form.Item name="permissions" label="Select Permissions">
  //       <Checkbox.Group style={{ width: '100%' }}>
  //         <Row gutter={[24, 16]}>
  //           {PERMISSION_GROUPS.map((group) => {
  //             const currentPerms = form.getFieldValue('permissions') || [];
  //             const checkedCount = group.permissions.filter((p) => currentPerms.includes(p)).length;
  //             const allChecked = checkedCount === group.permissions.length;
  //             const indeterminate = checkedCount > 0 && !allChecked;
  //             return (
  //               <Col xs={24} sm={12} key={group.label}>
  //                 <div style={{
  //                   padding: '10px 12px',
  //                   background: '#fafafa',
  //                   borderRadius: 6,
  //                   border: '1px solid #f0f0f0',
  //                   height: '100%',
  //                 }}>
  //                   <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
  //                     <Text strong style={{ color: '#000' }}>{group.label}</Text>
  //                     <Checkbox
  //                       indeterminate={indeterminate}
  //                       checked={allChecked}
  //                       onChange={(e) => handleSelectAll(form, group, e.target.checked)}
  //                       style={{ fontSize: 12 }}
  //                     >
  //                       <Text type="secondary" style={{ fontSize: 12 }}>Select All</Text>
  //                     </Checkbox>
  //                   </div>
  //                   <Row>
  //                     {group.permissions.map((p) => (
  //                       <Col span={12} key={p}>
  //                         <Checkbox value={p} style={{ marginBottom: 2 }}>{p.split(':')[1]}</Checkbox>
  //                       </Col>
  //                     ))}
  //                   </Row>
  //                 </div>
  //               </Col>
  //             );
  //           })}
  //         </Row>
  //       </Checkbox.Group>
  //     </Form.Item>
  //   </>
  // );

    const renderFormContent = (currentPerms, setPerms, nameLocked = false) => (
      <>
        <Form.Item
          name="name"
          label="Role Name"
          rules={rules.roleName()}
          validateFirst
          required
          extra={nameLocked ? 'This is a system role — its name is locked; you can still edit its permissions.' : undefined}
        >
          <Input placeholder="e.g., Editor, Viewer, Approver" maxLength={50} showCount={inputCharCount} disabled={nameLocked} />
        </Form.Item>
        <Divider>Permissions</Divider>
        <Form.Item label="Select Permissions">
        {/* <Form.Item name="permissions" label="Select Permissions"> */}
          {/* Each section is its OWN Checkbox.Group, and "Select All" is a
              standalone checkbox OUTSIDE any group. Previously every box lived in
              one shared Checkbox.Group, so the value-less "Select All" boxes got
              linked across sections (clicking one toggled the others) and their
              checked state was overridden by the group (never auto-ticking). */}
          <Row gutter={[24, 16]} style={{ width: '100%' }}>
            {PERMISSION_GROUPS.map((group) => {
              const groupValue = group.permissions.filter((p) => currentPerms.includes(p));
              const allChecked = groupValue.length === group.permissions.length;
              const indeterminate = groupValue.length > 0 && !allChecked;
              return (
                <Col xs={24} sm={12} key={group.label}>
                  <div style={{ padding: '10px 12px', background: '#fafafa', borderRadius: 6, border: '1px solid #f0f0f0', height: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <Text strong style={{ color: '#000' }}>{group.label}</Text>
                      <Checkbox
                        indeterminate={indeterminate}
                        checked={allChecked}
                        onChange={(e) => handleSelectAll(group, e.target.checked, currentPerms, setPerms)}
                        style={{ fontSize: 12 }}
                      >
                        <Text type="secondary" style={{ fontSize: 12 }}>Select All</Text>
                      </Checkbox>
                    </div>
                    <Checkbox.Group
                      style={{ width: '100%' }}
                      value={groupValue}
                      onChange={(vals) => {
                        // Replace only THIS section's permissions in the overall list.
                        const others = currentPerms.filter((p) => !group.permissions.includes(p));
                        setPerms([...others, ...vals]);
                      }}
                    >
                      <Row>
                        {group.permissions.map((p) => (
                          <Col span={12} key={p}>
                            <Checkbox value={p} style={{ marginBottom: 2 }}>{p.split(':')[1]}</Checkbox>
                          </Col>
                        ))}
                      </Row>
                    </Checkbox.Group>
                  </div>
                </Col>
              );
            })}
          </Row>
        </Form.Item>
      </>
    );
  
 return (
    <UpgradeGate feature="advanced_roles" mode="page">
    <div>
      <PageHeader title="Role Management" subtitle="Define custom roles and assign granular permissions" breadcrumbs={[{ label: 'Administration' }, { label: 'Roles' }]} />
      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input placeholder="Search Roles..." prefix={<SearchOutlined />} value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 250 }} allowClear />
              <Select
                value={typeFilter}
                onChange={setTypeFilter}
                style={{ width: 160 }}
                options={[
                  { value: 'all', label: 'All Types' },
                  { value: 'system', label: 'System' },
                  { value: 'custom', label: 'Custom' },
                ]}
              />
              <Tooltip title="Reload the list and clear the search & filter">
                <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { setSearch(''); setTypeFilter('all'); fetchRoles(); }}>Refresh</Button>
              </Tooltip>
            </Space>
          </Col>
          <Col>
            <PermissionButton
              allowed={canCreateRoles}
              tooltip=""
              deniedTooltip="You don't have permission to create roles."
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateModalOpen(true)}
            >
              New Role
            </PermissionButton>
          </Col>
        </Row>
        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          pagination={{
            current: tablePage.current,
            pageSize: tablePage.pageSize,
            showSizeChanger: { showSearch: false },
            showTotal: (t) => `Total ${t} roles`,
            pageSizeOptions: ['10', '20', '50', '100'],
            onChange: (current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current, pageSize }); },
            onShowSizeChange: (_current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current: 1, pageSize }); },
          }}
        />
      </Card>

      <Modal title="Create New Role" open={createModalOpen} onCancel={() => { setCreateModalOpen(false); setCreatePerms([]); createForm.resetFields(); }}
 footer={null} width={600}>
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          {/* {renderFormContent(createForm)} */}
          {renderFormContent(createPerms, setCreatePerms)}
          <Form.Item style={{ marginBottom: 0 }}>
            <Space><Button type="primary" htmlType="submit" loading={saving}>Create Role</Button><Button onClick={() => { setCreateModalOpen(false); setCreatePerms([]); createForm.resetFields(); }}>Cancel</Button></Space>
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="Edit Role" open={editModalOpen} onCancel={() => { setEditModalOpen(false); setSelectedRole(null); setEditPerms([]); editForm.resetFields(); }} footer={null} width={600}>
        <Form form={editForm} layout="vertical" onFinish={handleEdit}>
          {/* {renderFormContent(editForm)} */}
          {renderFormContent(editPerms, setEditPerms, selectedRole?.isSystem)}
          <Form.Item style={{ marginBottom: 0 }}>
            <Space><Button type="primary" htmlType="submit" loading={saving}>Save Changes</Button><Button onClick={() => { setEditModalOpen(false); setSelectedRole(null); setEditPerms([]); editForm.resetFields(); }}>Cancel</Button></Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
    </UpgradeGate>
  );
};

export default RoleManagement;
