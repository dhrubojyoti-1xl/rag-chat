import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Tooltip, Empty,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EditOutlined,
  DeleteOutlined, TeamOutlined, FileOutlined, FolderOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import PermissionButton from '../../components/common/PermissionButton.jsx';
import departmentService from '../../services/department.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission } from '../../utils/permissions.js';
import { rules, getErrorMessage, toastMessages, LIMITS } from '../../utils/validation.js';
import { getStoredPageSize, storePageSize } from '../../utils/pageSize.js';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';

const { Text } = Typography;
const { TextArea } = Input;

// Ellipsis-tooltip config that keeps the tooltip a contained box. Without a cap,
// a long value — especially an unbroken string with no spaces — grows the
// tooltip until it stretches across the whole screen. Cap width, break long
// words, and scroll anything past a sensible height.
const clampedTooltip = (title) => ({
  title,
  styles: {
    root: { maxWidth: 380 },
    body: { maxWidth: 380, maxHeight: 240, overflowY: 'auto', wordBreak: 'break-word' },
  },
});

// localStorage key for this table's persisted page size.
const PAGE_SIZE_KEY = 'departments';

const extractArray = (resData) => {
  const d = resData?.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    const firstArray = Object.values(d).find((v) => Array.isArray(v));
    if (firstArray) return firstArray;
  }
  return [];
};

const DepartmentManagement = () => {
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  // Controlled pagination — survives this page's frequent re-renders.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: getStoredPageSize(PAGE_SIZE_KEY) });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedDept, setSelectedDept] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const { selectedOrgId } = useOrgContextStore();
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canCreateDepts = hasPermission(currentUser, 'departments:create');
  const canUpdateDepts = hasPermission(currentUser, 'departments:update');
  const canDeleteDepts = hasPermission(currentUser, 'departments:delete');

  const fetchDepartments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await departmentService.getAll();
      setDepartments(extractArray(res.data));
    } catch {
      message.error('Unable to load departments. Please try again.');
      setDepartments([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => { fetchDepartments(); }, [fetchDepartments]);

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      await departmentService.create({ name: values.name, description: values.description || null });
      message.success(toastMessages.departmentCreated);
      setCreateModalOpen(false);
      createForm.resetFields();
      fetchDepartments();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to create department'));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleEdit = async (values) => {
    if (!selectedDept) return;
    setEditLoading(true);
    try {
      await departmentService.update(selectedDept.id, {
        name: values.name,
        description: values.description || null,
      });
      message.success(toastMessages.departmentUpdated);
      setEditModalOpen(false);
      setSelectedDept(null);
      editForm.resetFields();
      fetchDepartments();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update department'));
    } finally {
      setEditLoading(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      await departmentService.delete(id);
      message.success(toastMessages.departmentDeleted);
      fetchDepartments();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete department'));
    }
  };

  const openEdit = (dept) => {
    setSelectedDept(dept);
    editForm.setFieldsValue({ name: dept.name, description: dept.description || '' });
    setEditModalOpen(true);
  };

  // Default order: newest first, so a just-created department appears at the
  // top and the user gets immediate visual confirmation it was saved.
  // Memoized so its reference is stable across the page's frequent re-renders
  // (socket notifications, org-context updates). An unstable dataSource forces
  // the Table — and its open page-size popup — to reconcile and close mid-click.
  const filtered = useMemo(() => (search
    ? departments.filter((d) => d.name.toLowerCase().includes(search.toLowerCase()) || (d.description || '').toLowerCase().includes(search.toLowerCase()))
    : departments
  ).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), [departments, search]);

  const columns = [
    {
      title: 'Department Name', key: 'name', width: 240, sorter: (a, b) => (a.name || '').localeCompare(b.name || ''),
      render: (_, r) => (
        <Space>
          <TeamOutlined style={{ color: '#1890ff', fontSize: 16, flexShrink: 0 }} />
          {/* Truncate a long name to one line with an ellipsis + hover tooltip
              (same pattern as the Description column) instead of letting it wrap
              onto multiple lines. maxWidth leaves room for the icon within the
              240px column. */}
          <Text strong ellipsis={{ tooltip: clampedTooltip(r.name) }} style={{ maxWidth: 180, display: 'inline-block' }}>{r.name}</Text>
        </Space>
      ),
    },
    {
      title: 'Description', dataIndex: 'description', key: 'description', width: 250, sorter: (a, b) => (a.description || '').localeCompare(b.description || ''),
      render: (d) => d ? <Text type="secondary" ellipsis={{ tooltip: clampedTooltip(d) }} style={{ maxWidth: 230 }}>{d}</Text> : <Text type="secondary">-</Text>,
    },
    {
      title: (
        <Tooltip title="Users are assigned to departments in User Management (Administration → Users)">
          <Space size={4}>Users <InfoCircleOutlined style={{ color: '#bfbfbf', fontSize: 12 }} /></Space>
        </Tooltip>
      ),
      key: 'users', width: 100, align: 'center',
      sorter: (a, b) => (a._count?.users || 0) - (b._count?.users || 0),
      render: (_, r) => {
        const count = r._count?.users || 0;
        return count > 0 ? (
          <Tag
            color="blue"
            style={{ cursor: 'pointer' }}
            onClick={() => navigate(`/admin/users?department=${r.id}`)}
          >
            {count}
          </Tag>
        ) : (
          <Tag color="default">0</Tag>
        );
      },
    },
    {
      title: 'Documents', key: 'documents', width: 110, align: 'center',
      sorter: (a, b) => (a._count?.documents || 0) - (b._count?.documents || 0),
      render: (_, r) => {
        const count = r._count?.documents || 0;
        return count > 0 ? (
          <Tag
            color="green"
            style={{ cursor: 'pointer' }}
            onClick={() => navigate(`/documents?departmentId=${r.id}`)}
          >
            {count}
          </Tag>
        ) : (
          <Tag color="default">0</Tag>
        );
      },
    },
    {
      title: 'Folders', key: 'folders', width: 100, align: 'center',
      sorter: (a, b) => (a._count?.folders || 0) - (b._count?.folders || 0),
      render: (_, r) => <Tag color={r._count?.folders > 0 ? 'orange' : 'default'}>{r._count?.folders || 0}</Tag>,
    },
    {
      title: 'Created At', dataIndex: 'createdAt', key: 'createdAt', width: 190, sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{d ? formatDateTime(d) : '-'}</span>,
    },
    {
      title: 'Actions', key: 'actions', width: 120, align: 'center',
      render: (_, r) => {
        const inUse = !((r._count?.users === 0 && r._count?.documents === 0 && r._count?.folders === 0));
        return (
          <Space size="small">
            <PermissionButton
              allowed={canUpdateDepts}
              tooltip="Edit"
              deniedTooltip="You don't have permission to edit departments."
              size="small"


              
              icon={<EditOutlined />}
              onClick={() => openEdit(r)}
            />
            <PermissionButton
              allowed={canDeleteDepts && !inUse}
              tooltip="Delete"
              deniedTooltip={inUse ? 'In use — cannot delete.' : "You don't have permission to delete departments."}
              size="small"
              danger
              icon={<DeleteOutlined />}
              confirm={{
                title: 'Delete this department?',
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

  return (
    <div>
      <PageHeader title="Department Management" subtitle="Create and manage organisational departments. Assign users to departments via Administration → Users." breadcrumbs={[{ label: 'Administration' }, { label: 'Departments' }]} />
      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input placeholder="Search Departments..." prefix={<SearchOutlined />} value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 250 }} allowClear />
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => { setSearch(''); fetchDepartments(); }}>Refresh</Button>
            </Space>
          </Col>
          <Col>
            <PermissionButton
              allowed={canCreateDepts}
              tooltip=""
              deniedTooltip="You don't have permission to create departments."
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateModalOpen(true)}
            >
              New Department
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
            showTotal: (t) => `Total ${t} departments`,
            pageSizeOptions: ['10', '20', '50', '100'],
            onChange: (current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current, pageSize }); },
            onShowSizeChange: (_current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current: 1, pageSize }); },
          }}
        />
      </Card>

      <Modal title="Create New Department" open={createModalOpen} onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); }} footer={null} width={480}>
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          <Form.Item name="name" label="Department Name" rules={rules.departmentName()} validateFirst required>
            <Input
              placeholder="e.g., Human Resources, IT, Finance"
              maxLength={LIMITS.DEPARTMENT_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>
          <Form.Item name="description" label="Description (Optional)">
            <TextArea placeholder="Brief Description" autoSize={{ minRows: 2, maxRows: 6 }} maxLength={500} showCount={inputCharCount} style={{ resize: 'none' }} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={createLoading}>Create</Button>
              <Button onClick={() => { setCreateModalOpen(false); createForm.resetFields(); }}>Cancel</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="Edit Department" open={editModalOpen} onCancel={() => { setEditModalOpen(false); setSelectedDept(null); editForm.resetFields(); }} footer={null} width={480}>
        <Form form={editForm} layout="vertical" onFinish={handleEdit}>
          <Form.Item name="name" label="Department Name" rules={rules.departmentName()} validateFirst required>
            <Input
              placeholder="Department Name"
              maxLength={LIMITS.DEPARTMENT_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <TextArea placeholder="Brief Description" autoSize={{ minRows: 2, maxRows: 6 }} maxLength={500} showCount={inputCharCount} style={{ resize: 'none' }} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={editLoading}>Save Changes</Button>
              <Button onClick={() => { setEditModalOpen(false); setSelectedDept(null); editForm.resetFields(); }}>Cancel</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default DepartmentManagement;
