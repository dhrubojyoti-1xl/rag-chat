import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Select, Tooltip, Tree, Empty,
  Switch, Checkbox, Spin, Alert,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EditOutlined,
  DeleteOutlined, FolderOutlined, FolderOpenOutlined,
  ApartmentOutlined, TableOutlined, LockOutlined, UserOutlined,
  TeamOutlined, SafetyCertificateOutlined, CloudUploadOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import PermissionButton from '../../components/common/PermissionButton.jsx';
import folderService from '../../services/folder.service.js';
import departmentService from '../../services/department.service.js';
import userService from '../../services/user.service.js';
import AccessListEditor from '../../components/access/AccessListEditor.jsx';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission } from '../../utils/permissions.js';
import { rules, getErrorMessage, toastMessages, LIMITS } from '../../utils/validation.js';
import { getStoredPageSize, storePageSize } from '../../utils/pageSize.js';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';

const { Text } = Typography;

// localStorage key for this table's persisted page size.
const PAGE_SIZE_KEY = 'folders';

// Delete button that hides tooltip when Popconfirm is open. When `allowed` is
// false it renders disabled with an explanatory tooltip (no confirm popup).
const DeleteWithConfirm = ({ onConfirm, title, description, buttonProps = {}, allowed = true, deniedTooltip = "You don't have permission to delete." }) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  if (!allowed) {
    return (
      <Tooltip title={deniedTooltip}>
        <span style={{ display: 'inline-block', cursor: 'not-allowed' }}>
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            {...buttonProps}
            disabled
            style={{ ...(buttonProps.style || {}), pointerEvents: 'none' }}
          />
        </span>
      </Tooltip>
    );
  }
  return (
    <Popconfirm
      title={title}
      description={description}
      onConfirm={onConfirm}
      onOpenChange={(open) => setConfirmOpen(open)}
      okText="Delete"
      okButtonProps={{ danger: true }}
    >
      <Tooltip title="Delete" open={confirmOpen ? false : undefined}>
        <Button size="small" danger icon={<DeleteOutlined />} {...buttonProps} />
      </Tooltip>
    </Popconfirm>
  );
};

const extractArray = (resData) => {
  const d = resData?.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    const firstArray = Object.values(d).find((v) => Array.isArray(v));
    if (firstArray) return firstArray;
  }
  return [];
};

const FolderManagement = () => {
  const [folders, setFolders] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  // Selected creator ids for the "Created By" column filter (empty = show all).
  const [creatorFilter, setCreatorFilter] = useState([]);
  const [viewMode, setViewMode] = useState('table'); // table or tree
  // Controlled pagination — survives this page's frequent re-renders.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: getStoredPageSize(PAGE_SIZE_KEY) });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  // ── Secure Folders (Phase 1): Manage Access state
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [accessFolder, setAccessFolder] = useState(null);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [isRestricted, setIsRestricted] = useState(false);
  // Each: { subjectType: 'user'|'role', subjectId, label, canView, canDownload }
  const [accessEntries, setAccessEntries] = useState([]);
  const [orgUsers, setOrgUsers] = useState([]);
  const [orgRoles, setOrgRoles] = useState([]);
  const [addSubject, setAddSubject] = useState(undefined);
  const { selectedOrgId } = useOrgContextStore();
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const canCreateFolders = hasPermission(currentUser, 'folders:create');
  const canCreateDocuments = hasPermission(currentUser, 'documents:create');

  // Folder-context upload: jump to the multi-file upload form with this folder
  // pre-selected, so several documents can be added to one folder in one go.
  const handleUploadHere = (folder) => {
    navigate('/documents/upload', { state: { folderId: folder.id, folderName: folder.name } });
  };
  const canUpdateFolders = hasPermission(currentUser, 'folders:update');
  const canDeleteFolders = hasPermission(currentUser, 'folders:delete');

  // A folder's creator can always edit/delete the folder they made (owner
  // parity — mirrors the backend canManageFolder rule), even without the
  // org-wide folders:update / folders:delete permission. Admins auto-pass via
  // hasPermission above.
  const isFolderCreator = (folder) =>
    !!currentUser?.id && (folder?.createdBy === currentUser.id || folder?.creator?.id === currentUser.id);
  const canEditFolder = (folder) => canUpdateFolders || isFolderCreator(folder);
  const canRemoveFolder = (folder) => canDeleteFolders || isFolderCreator(folder);

  const fetchFolders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await folderService.getAll();
      const data = extractArray(res.data);
      setFolders(Array.isArray(data) ? data : []);
    } catch (error) {
      message.error('Unable to load folders. Please try again.');
      setFolders([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  const fetchDepartments = useCallback(async () => {
    try {
      const res = await departmentService.getAll();
      const data = extractArray(res.data);
      setDepartments(Array.isArray(data) ? data : []);
    } catch {
      setDepartments([]);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    fetchFolders();
    fetchDepartments();
  }, [fetchFolders, fetchDepartments]);

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      const data = { name: values.name.trim() };
      if (values.parentId) data.parentId = values.parentId;
      if (values.departmentId) data.departmentId = values.departmentId;
      await folderService.create(data);
      message.success(toastMessages.folderCreated);
      setCreateModalOpen(false);
      createForm.resetFields();
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to create folder'));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleEdit = async (values) => {
    if (!selectedFolder) return;
    setEditLoading(true);
    try {
      const data = {};
      if (values.name !== undefined) data.name = values.name.trim();
      // A cleared allowClear Select yields `undefined`; coerce to null so the
      // removal is actually sent. The old `!== undefined` guard dropped it, so
      // the backend saw "no change" and the parent/department stuck.
      data.parentId = values.parentId ?? null;          // null = root folder
      data.departmentId = values.departmentId ?? null;  // null = no department
      await folderService.update(selectedFolder.id, data);
      message.success(toastMessages.folderUpdated);
      setEditModalOpen(false);
      setSelectedFolder(null);
      editForm.resetFields();
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update folder'));
    } finally {
      setEditLoading(false);
    }
  };

  const handleOpenEdit = (folder) => {
    setSelectedFolder(folder);
    editForm.setFieldsValue({
      name: folder.name,
      parentId: folder.parentId || undefined,
      departmentId: folder.departmentId || folder.department?.id || undefined,
    });
    setEditModalOpen(true);
  };

  const handleDelete = async (id) => {
    try {
      await folderService.delete(id);
      message.success(toastMessages.folderDeleted);
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete folder'));
    }
  };

  // ── Secure Folders (Phase 1): Manage Access handlers ───────────────────────
  const openAccessModal = async (folder) => {
    setAccessFolder(folder);
    setAccessModalOpen(true);
    setAccessLoading(true);
    setAddSubject(undefined);
    try {
      const [accessRes, dirRes] = await Promise.all([
        folderService.getAccess(folder.id),
        // Directory endpoint works for every role (incl. Employees managing a
        // folder they created), unlike the admin-only users/roles list.
        (orgUsers.length && orgRoles.length) ? Promise.resolve(null) : userService.getDirectory(),
      ]);
      if (dirRes) {
        const dir = dirRes.data?.data || dirRes.data || {};
        setOrgUsers(Array.isArray(dir.users) ? dir.users : []);
        setOrgRoles(Array.isArray(dir.roles) ? dir.roles : []);
      }
      const data = accessRes.data?.data || accessRes.data || {};
      setIsRestricted(!!data.isRestricted);
      setAccessEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to load folder access.'));
      setAccessModalOpen(false);
    } finally {
      setAccessLoading(false);
    }
  };

  const handleAddSubject = (value) => {
    if (!value) return;
    const [subjectType, subjectId] = value.split(':');
    if (accessEntries.some((e) => e.subjectType === subjectType && e.subjectId === subjectId)) {
      setAddSubject(undefined);
      return;
    }
    const label =
      subjectType === 'user'
        ? (() => {
            const u = orgUsers.find((x) => x.id === subjectId);
            return u ? `${u.firstName} ${u.lastName || ''}`.trim() || u.email : subjectId;
          })()
        : orgRoles.find((r) => r.id === subjectId)?.name || subjectId;
    setAccessEntries((prev) => [...prev, { subjectType, subjectId, label, canView: true, canDownload: false, canEdit: false }]);
    setAddSubject(undefined);
  };

  const handleRemoveEntry = (subjectType, subjectId) => {
    setAccessEntries((prev) =>
      prev.filter((e) => !(e.subjectType === subjectType && e.subjectId === subjectId)),
    );
  };

  const handleToggleCap = (subjectType, subjectId, cap, checked) => {
    setAccessEntries((prev) =>
      prev.map((e) =>
        e.subjectType === subjectType && e.subjectId === subjectId ? { ...e, [cap]: checked } : e,
      ),
    );
  };

  const handleSaveAccess = async () => {
    if (!accessFolder) return;
    setAccessSaving(true);
    try {
      await folderService.setAccess(accessFolder.id, {
        isRestricted,
        entries: accessEntries.map((e) => ({
          subjectType: e.subjectType,
          subjectId: e.subjectId,
          canView: true, // listed subjects always get view; download/edit/delete optional
          canDownload: !!e.canDownload,
          canEdit: !!e.canEdit,
          canDelete: !!e.canDelete,
          expiresAt: e.expiresAt || null,
        })),
      });
      message.success('Folder access updated.');
      setAccessModalOpen(false);
      setAccessFolder(null);
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update folder access.'));
    } finally {
      setAccessSaving(false);
    }
  };

  // Grouped options for the "add subject" picker, excluding already-added ones.
  const subjectOptions = useMemo(() => {
    const added = new Set(accessEntries.map((e) => `${e.subjectType}:${e.subjectId}`));
    const roleOpts = orgRoles
      .filter((r) => !added.has(`role:${r.id}`))
      .map((r) => ({ label: r.name, value: `role:${r.id}` }));
    const userOpts = orgUsers
      .filter((u) => !added.has(`user:${u.id}`))
      .map((u) => ({
        label: `${u.firstName} ${u.lastName || ''}`.trim() || u.email,
        value: `user:${u.id}`,
      }));
    return [
      { label: 'Roles', options: roleOpts },
      { label: 'Users', options: userOpts },
    ];
  }, [orgUsers, orgRoles, accessEntries]);

  // Build tree data for Tree view
  const buildTreeData = (folderList) => {
    const map = {};
    const tree = [];
    folderList.forEach((f) => {
      const creatorName = f.creator
        ? `${f.creator.firstName || ''} ${f.creator.lastName || ''}`.trim()
        : '';
      map[f.id] = {
        key: f.id,
        title: (
          <Space wrap size={6}>
            <Text strong>{f.name}</Text>
            {f.department?.name && (
              <Tag color="blue" style={{ fontSize: 11 }}>{f.department.name}</Tag>
            )}
            {f.isRestricted && (
              <Tag color="red" icon={<LockOutlined />} style={{ fontSize: 11 }}>Restricted</Tag>
            )}
            {!f.isRestricted && f.inheritsRestriction && (
              <Tag color="volcano" icon={<LockOutlined />} style={{ fontSize: 11 }}>Restricted (inherited)</Tag>
            )}
            <Text type="secondary" style={{ fontSize: 12 }}>
              {f._count?.children || 0} sub-folders, {f.visibleDocumentCount ?? f._count?.documents ?? 0} docs
            </Text>
            {creatorName && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                · by <Text style={{ fontSize: 12 }}>{creatorName}</Text>
              </Text>
            )}
            {f.createdAt && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                · {formatDateTime(f.createdAt)}
              </Text>
            )}
            <Space size={4}>
              <PermissionButton
                allowed={canCreateDocuments}
                tooltip="Upload documents here"
                deniedTooltip="You don't have permission to upload documents."
                type="text"
                size="small"
                icon={<CloudUploadOutlined />}
                onClick={(e) => { e.stopPropagation(); handleUploadHere(f); }}
              />
              <PermissionButton
                allowed={canEditFolder(f)}
                tooltip={f.isRestricted ? 'Manage access (secured)' : 'Manage access'}
                deniedTooltip="You can only manage access for folders you created."
                type="text"
                size="small"
                icon={<LockOutlined style={{ color: f.isRestricted ? '#cf1322' : undefined }} />}
                onClick={(e) => { e.stopPropagation(); openAccessModal(f); }}
              />
              <PermissionButton
                allowed={canEditFolder(f)}
                tooltip="Edit"
                deniedTooltip="You can only edit folders you created."
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={(e) => { e.stopPropagation(); handleOpenEdit(f); }}
              />
              <DeleteWithConfirm
                allowed={canRemoveFolder(f) && f._count?.children === 0 && f._count?.documents === 0}
                deniedTooltip={(f._count?.children || f._count?.documents) ? 'Folder is not empty.' : (canRemoveFolder(f) ? "You don't have permission to delete folders." : 'You can only delete folders you created.')}
                title="Delete this folder?"
                description="This action cannot be undone."
                onConfirm={(e) => { e?.stopPropagation(); handleDelete(f.id); }}
                buttonProps={{ type: 'text', onClick: (e) => e.stopPropagation() }}
              />
            </Space>
          </Space>
        ),
        icon: <FolderOutlined style={{ color: '#faad14' }} />,
        children: [],
      };
    });
    folderList.forEach((f) => {
      if (f.parentId && map[f.parentId]) {
        map[f.parentId].children.push(map[f.id]);
      } else {
        tree.push(map[f.id]);
      }
    });
    return tree;
  };

  // Filter folders by search, then order by createdAt DESC so newly created
  // folders appear at the top of the list. Matches the same convention used
  // by Categories / Departments / Roles, and gives users immediate visual
  // confirmation that their just-created folder was saved (otherwise the
  // backend's case-sensitive name-sort scatters new folders into the middle
  // of the list, depending on whether the name starts with upper or lower
  // case).
  // Distinct folder creators, for the "Created By" column filter dropdown.
  const creatorFilters = useMemo(() => {
    const seen = new Map();
    folders.forEach((f) => {
      if (f.creator?.id && !seen.has(f.creator.id)) {
        const name = `${f.creator.firstName || ''} ${f.creator.lastName || ''}`.trim()
          || f.creator.email || 'Unknown';
        seen.set(f.creator.id, name);
      }
    });
    return Array.from(seen, ([value, text]) => ({ text, value }))
      .sort((a, b) => a.text.localeCompare(b.text));
  }, [folders]);

  const filteredFolders = (search
    ? folders.filter((f) =>
        // Search by folder NAME only. Matching the department name too meant a
        // query like "Test" matched every folder in "Testing Department",
        // burying the folder actually named "Test".
        f.name.toLowerCase().includes(search.toLowerCase())
      )
    : folders
  )
    // "Created By" filter. Filtering the flat list (not AntD's per-row onFilter)
    // is deliberate: AntD drops a parent row that fails the filter along with
    // ALL its children, which would hide a sub-folder created by the selected
    // user under a parent created by someone else. buildTableTree instead
    // promotes such orphaned sub-folders to the top level, so none are lost.
    .filter((f) => creatorFilter.length === 0 || creatorFilter.includes(f.creator?.id))
    .slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  // Build hierarchical table data for parent-child display
  const buildTableTree = (folderList) => {
    const map = {};
    const tree = [];
    folderList.forEach((f) => {
      map[f.id] = { ...f, children: [] };
    });
    folderList.forEach((f) => {
      if (f.parentId && map[f.parentId]) {
        map[f.parentId].children.push(map[f.id]);
      } else {
        tree.push(map[f.id]);
      }
    });
    // Remove empty children arrays so Table doesn't show expand icon for leaf nodes
    const cleanChildren = (nodes) => {
      nodes.forEach((node) => {
        if (node.children.length === 0) {
          delete node.children;
        } else {
          cleanChildren(node.children);
        }
      });
    };
    cleanChildren(tree);
    return tree;
  };

  // Memoized so its reference is stable across the page's frequent re-renders
  // (socket notifications, org-context updates). An unstable dataSource forces
  // the Table — and its open page-size popup — to reconcile and close mid-click.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hierarchicalFolders = useMemo(() => buildTableTree(filteredFolders), [folders, search, creatorFilter]);

  // Build parent folder options (exclude selected folder for edit)
  const getParentOptions = (excludeId = null) => {
    return folders
      .filter((f) => f.id !== excludeId)
      .map((f) => ({ value: f.id, label: f.parentId ? `  ${f.name}` : f.name }));
  };

  const columns = [
    {
      title: 'Folder Name',
      key: 'name',
      width: 360,
      sorter: (a, b) => (a.name || '').localeCompare(b.name || ''),
      render: (_, record) => (
        <Space style={{ whiteSpace: 'nowrap' }}>
          {record.parentId
            ? <FolderOutlined style={{ color: '#52c41a', fontSize: 16 }} />
            : <FolderOpenOutlined style={{ color: '#faad14', fontSize: 16 }} />
          }
          <Text strong>{record.name}</Text>
          {record.parentId && (
            <Tag color="default" style={{ fontSize: 11 }}>Sub-folder</Tag>
          )}
          {record.isRestricted && (
            <Tooltip title="Restricted — only specific users/roles can access">
              <Tag color="red" icon={<LockOutlined />} style={{ fontSize: 11 }}>Restricted</Tag>
            </Tooltip>
          )}
          {!record.isRestricted && record.inheritsRestriction && (
            <Tooltip title="Inside a restricted parent folder — access is limited by that folder">
              <Tag color="volcano" icon={<LockOutlined />} style={{ fontSize: 11 }}>Restricted (inherited)</Tag>
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: 'Department',
      key: 'department',
      width: 160,
      render: (_, record) =>
        record.department?.name ? (
          <Tag color="blue">{record.department.name}</Tag>
        ) : (
          <Text type="secondary">-</Text>
        ),
    },
    {
      title: 'Sub-Folders',
      key: 'children',
      width: 110,
      align: 'center',
      render: (_, record) => (
        <Tag color={record._count?.children > 0 ? 'orange' : 'default'}>
          {record._count?.children || 0}
        </Tag>
      ),
    },
    {
      title: 'Documents',
      key: 'documents',
      width: 110,
      align: 'center',
      render: (_, record) => {
        // Show what the viewer can actually see (visibleDocumentCount) rather
        // than the raw prisma _count, which leaks docs the viewer can't open
        // (other users' private docs, other-department docs) and made the
        // folder page's number disagree with the document list.
        const visible = record.visibleDocumentCount ?? record._count?.documents ?? 0;
        return (
          <Tag color={visible > 0 ? 'green' : 'default'}>{visible}</Tag>
        );
      },
    },
    {
      title: 'Created By',
      key: 'creator',
      width: 150,
      // Filter folders by who created them. The actual filtering happens in
      // filteredFolders (see note there) — the column is controlled via
      // filteredValue and captured through the Table's onChange, so we omit
      // onFilter to keep AntD from applying its own (tree-unsafe) filtering.
      filters: creatorFilters,
      filteredValue: creatorFilter.length ? creatorFilter : null,
      filterSearch: true,
      render: (_, record) =>
        record.creator
          ? `${record.creator.firstName} ${record.creator.lastName}`
          : '-',
    },
    {
      title: 'Created At',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 190,
      sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (date) => <span style={{ whiteSpace: 'nowrap' }}>{date ? formatDateTime(date) : '-'}</span>,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 170,
      align: 'center',
      render: (_, record) => {
        const empty = record._count?.children === 0 && record._count?.documents === 0;
        return (
          <Space size="small">
            <PermissionButton
              allowed={canCreateDocuments}
              tooltip="Upload documents here"
              deniedTooltip="You don't have permission to upload documents."
              size="small"
              icon={<CloudUploadOutlined />}
              onClick={() => handleUploadHere(record)}
            />
            <PermissionButton
              allowed={canEditFolder(record)}
              tooltip={record.isRestricted ? 'Manage access (secured)' : 'Manage access'}
              deniedTooltip="You can only manage access for folders you created."
              size="small"
              icon={<LockOutlined style={{ color: record.isRestricted ? '#cf1322' : undefined }} />}
              onClick={() => openAccessModal(record)}
            />
            <PermissionButton
              allowed={canEditFolder(record)}
              tooltip="Edit"
              deniedTooltip="You can only edit folders you created."
              size="small"
              icon={<EditOutlined />}
              onClick={() => handleOpenEdit(record)}
            />
            <DeleteWithConfirm
              allowed={canRemoveFolder(record) && empty}
              deniedTooltip={!empty ? 'Folder is not empty.' : (canRemoveFolder(record) ? "You don't have permission to delete folders." : 'You can only delete folders you created.')}
              title="Delete this folder?"
              description="This action cannot be undone."
              onConfirm={() => handleDelete(record.id)}
            />
          </Space>
        );
      },
    },
  ];

  return (
    <div>
      <PageHeader
        title="Folder Management"
        subtitle="Organise documents into folders with hierarchy support"
        breadcrumbs={[{ label: 'Administration' }, { label: 'Folders' }]}
      />

      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by folder name..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 250 }}
                allowClear
                maxLength={100}
              />
              <Button
                type={viewMode === 'table' ? 'primary' : 'default'}
                icon={<TableOutlined />}
                onClick={() => setViewMode('table')}
                size="middle"
              >
                Table View
              </Button>
              <Button
                type={viewMode === 'tree' ? 'primary' : 'default'}
                icon={<ApartmentOutlined />}
                onClick={() => setViewMode('tree')}
                size="middle"
              >
                Tree View
              </Button>
              <Button
                icon={<ReloadOutlined />}
                loading={loading}
                onClick={() => { setSearch(''); setCreatorFilter([]); fetchFolders(); }}
              >
                Refresh
              </Button>
            </Space>
          </Col>
          <Col>
            <PermissionButton
              allowed={canCreateFolders}
              tooltip=""
              deniedTooltip="You don't have permission to create folders."
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateModalOpen(true)}
            >
              New Folder
            </PermissionButton>
          </Col>
        </Row>

        {viewMode === 'table' ? (
          <Table
            columns={columns}
            dataSource={hierarchicalFolders}
            rowKey="id"
            loading={loading}
            defaultExpandAllRows
            showSorterTooltip={{ target: 'sorter-icon' }}
            indentSize={20}
            scroll={{ x: 1280 }}
            // Capture ONLY filter changes here (sorting is handled by AntD's own
            // client-side sorters; pagination by the pagination config below).
            // Guarding on action keeps this from resetting the page on paginate.
            onChange={(_pagination, filters, _sorter, extra) => {
              if (extra?.action === 'filter') {
                setCreatorFilter(filters.creator || []);
                setTablePage((prev) => ({ ...prev, current: 1 }));
              }
            }}
            locale={{
              emptyText: (
                <Empty
                  description={
                    search ? (
                      <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                        No results matching &quot;{search.length > 40 ? `${search.slice(0, 40)}…` : search}&quot;.
                      </span>
                    ) : (
                      'No folders yet.'
                    )
                  }
                />
              ),
            }}
            pagination={{
              current: tablePage.current,
              pageSize: tablePage.pageSize,
              showSizeChanger: { showSearch: false },
              showTotal: (total) => `Total ${total} folders`,
              pageSizeOptions: ['10', '20', '50', '100'],
              onChange: (current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current, pageSize }); },
              onShowSizeChange: (_current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current: 1, pageSize }); },
            }}
          />
        ) : (
          <div style={{ padding: '8px 0' }}>
            {filteredFolders.length > 0 ? (
              <Tree
                treeData={buildTreeData(filteredFolders)}
                showIcon
                showLine={{ showLeafIcon: false }}
                selectable={false}
                blockNode
                style={{
                  fontSize: 14,
                  background: '#fafafa',
                  borderRadius: 8,
                  padding: '12px 8px',
                }}
                className="folder-tree-view"
              />
            ) : (
              <Empty
                description={
                  search ? (
                    <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                      No results matching &quot;{search.length > 40 ? `${search.slice(0, 40)}…` : search}&quot;.
                    </span>
                  ) : (
                    'No folders yet.'
                  )
                }
              />
            )}
            <style>{`
              .folder-tree-view .ant-tree-treenode {
                padding: 6px 4px !important;
                margin-bottom: 2px;
                border-radius: 6px;
                transition: background 0.2s;
              }
              .folder-tree-view .ant-tree-treenode:hover {
                background: #e6f4ff !important;
              }
              .folder-tree-view .ant-tree-node-content-wrapper {
                padding: 4px 8px !important;
                border-radius: 6px;
                cursor: default !important;
              }
              .folder-tree-view .ant-tree-switcher {
                display: flex;
                align-items: center;
                justify-content: center;
              }
              /* Pointer ONLY on the real (clickable) expand/collapse switcher.
                 Leaf folders (0 sub-folders) render a no-op switcher placeholder
                 that isn't clickable, so its cursor must stay the default arrow —
                 a pointer there wrongly implies it can be clicked. */
              .folder-tree-view .ant-tree-switcher:not(.ant-tree-switcher-noop) {
                cursor: pointer;
              }
              .folder-tree-view .ant-tree-switcher-noop {
                cursor: default;
              }
            `}</style>
          </div>
        )}
      </Card>

      {/* Create Folder Modal */}
      <Modal
        title="Create New Folder"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); }}
        footer={null}
        width={480}
      >
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          <Form.Item
            name="name"
            label="Folder Name"
            rules={rules.folderName()}
            validateFirst
            required
          >
            <Input
              placeholder="Enter Folder Name"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item name="parentId" label="Parent Folder (Optional)">
            <Select
              placeholder="Select Parent Folder"
              allowClear
              showSearch
              optionFilterProp="label"
              options={getParentOptions()}
            />
          </Form.Item>

          {departments.length > 0 && (
            <Form.Item name="departmentId" label="Department (Optional)">
              <Select
                placeholder="Select Department"
                allowClear
                showSearch
                optionFilterProp="children"
                filterOption={(input, option) =>
                  (option?.children || '').toLowerCase().includes(input.toLowerCase())
                }
              >
                {departments.map((d) => (
                  <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                ))}
              </Select>
            </Form.Item>
          )}

          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={createLoading}>
                Create Folder
              </Button>
              <Button onClick={() => { setCreateModalOpen(false); createForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit Folder Modal */}
      <Modal
        title="Edit Folder"
        open={editModalOpen}
        onCancel={() => { setEditModalOpen(false); setSelectedFolder(null); editForm.resetFields(); }}
        footer={null}
        width={480}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEdit}>
          <Form.Item
            name="name"
            label="Folder Name"
            rules={rules.folderName()}
            validateFirst
            required
          >
            <Input
              placeholder="Folder Name"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item name="parentId" label="Parent Folder">
            <Select
              placeholder="Select Parent Folder"
              allowClear
              showSearch
              optionFilterProp="label"
              options={getParentOptions(selectedFolder?.id)}
            />
          </Form.Item>

          {departments.length > 0 && (
            <Form.Item name="departmentId" label="Department">
              <Select
                placeholder="Select Department"
                allowClear
                showSearch
                optionFilterProp="children"
                filterOption={(input, option) =>
                  (option?.children || '').toLowerCase().includes(input.toLowerCase())
                }
              >
                {departments.map((d) => (
                  <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                ))}
              </Select>
            </Form.Item>
          )}

          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={editLoading}>
                Save Changes
              </Button>
              <Button onClick={() => { setEditModalOpen(false); setSelectedFolder(null); editForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* Manage Access Modal — Secure Folders (Phase 1) */}
      <Modal
        title={
          <Space>
            <SafetyCertificateOutlined style={{ color: '#cf1322' }} />
            Manage Access{accessFolder ? ` — ${accessFolder.name}` : ''}
          </Space>
        }
        open={accessModalOpen}
        onCancel={() => { setAccessModalOpen(false); setAccessFolder(null); }}
        width={560}
        destroyOnClose
        footer={[
          <Button key="cancel" onClick={() => { setAccessModalOpen(false); setAccessFolder(null); }}>
            Cancel
          </Button>,
          <Button key="save" type="primary" loading={accessSaving} disabled={accessLoading} onClick={handleSaveAccess}>
            Save Access
          </Button>,
        ]}
      >
        {accessLoading ? (
          <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
        ) : (
          <AccessListEditor
            restricted={isRestricted}
            onRestrictedChange={setIsRestricted}
            entries={accessEntries}
            onEntriesChange={setAccessEntries}
            subjectOptions={subjectOptions}
            restrictLabel="Restrict this folder"
            restrictHint="When on, only the people below — plus the folder's creator and Org Admins / HR — can see and open its documents."
          />
        )}
      </Modal>
    </div>
  );
};

export default FolderManagement;
