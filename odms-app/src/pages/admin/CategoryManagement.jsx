import { useState, useEffect, useCallback } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Select, Tooltip, Tree, Empty, Segmented,
} from 'antd';
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, EditOutlined,
  DeleteOutlined, TagsOutlined, ApartmentOutlined, TableOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import PermissionButton from '../../components/common/PermissionButton.jsx';
import categoryService from '../../services/category.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission } from '../../utils/permissions.js';
import { rules, getErrorMessage, toastMessages, LIMITS } from '../../utils/validation.js';
import { formatDateTime, inputCharCount } from '../../utils/helpers.js';

const { Text } = Typography;
const { TextArea } = Input;

const extractArray = (resData) => {
  const d = resData?.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    const firstArray = Object.values(d).find((v) => Array.isArray(v));
    if (firstArray) return firstArray;
  }
  return [];
};

// Color palette for categories
const CATEGORY_COLORS = [
  '#1890ff', '#52c41a', '#faad14', '#f5222d', '#722ed1',
  '#13c2c2', '#eb2f96', '#fa8c16', '#2f54eb', '#a0d911',
];

const getCategoryColor = (index) => CATEGORY_COLORS[index % CATEGORY_COLORS.length];

const CategoryManagement = () => {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState('table');
  // Which category set to manage: 'document' (default) or 'policy'.
  const [scope, setScope] = useState('document');
  // Controlled pagination so the rows-per-page selection survives this page's
  // re-renders (search typing, view-mode toggle, etc.). A hardcoded inline
  // `pageSize` would otherwise snap back on every re-render.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: 20 });
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [createForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const { selectedOrgId } = useOrgContextStore();
  // Categories have no dedicated permission — the backend gates category writes
  // with the folders:* permissions, so mirror that here for consistency.
  const currentUser = useAuthStore((s) => s.user);
  const canCreateCategories = hasPermission(currentUser, 'folders:create');
  const canUpdateCategories = hasPermission(currentUser, 'folders:update');
  const canDeleteCategories = hasPermission(currentUser, 'folders:delete');

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await categoryService.getAll({ scope });
      const data = extractArray(res.data);
      setCategories(Array.isArray(data) ? data : []);
    } catch (error) {
      message.error('Unable to load categories. Please try again.');
      setCategories([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId, scope]);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      const data = { name: values.name, scope };
      if (values.description) data.description = values.description;
      if (values.parentId) data.parentId = values.parentId;
      await categoryService.create(data);
      message.success(toastMessages.categoryCreated);
      setCreateModalOpen(false);
      createForm.resetFields();
      fetchCategories();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to create category'));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleEdit = async (values) => {
    if (!selectedCategory) return;
    setEditLoading(true);
    try {
      const data = {};
      if (values.name !== undefined) data.name = values.name;
      if (values.description !== undefined) data.description = values.description || null;
      // A cleared allowClear Select yields `undefined`; coerce to null so the
      // removal is actually sent. The old `!== undefined` guard dropped it, so
      // the backend saw "no change" and the parent category stuck.
      data.parentId = values.parentId ?? null;          // null = root category
      await categoryService.update(selectedCategory.id, data);
      message.success(toastMessages.categoryUpdated);
      setEditModalOpen(false);
      setSelectedCategory(null);
      editForm.resetFields();
      fetchCategories();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to update category'));
    } finally {
      setEditLoading(false);
    }
  };

  const handleOpenEdit = (category) => {
    setSelectedCategory(category);
    editForm.setFieldsValue({
      name: category.name,
      description: category.description || '',
      parentId: category.parentId || undefined,
    });
    setEditModalOpen(true);
  };

  const handleDelete = async (id) => {
    try {
      await categoryService.delete(id);
      message.success(toastMessages.categoryDeleted);
      fetchCategories();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete category'));
    }
  };

  // Build tree data for Tree view
  const buildTreeData = (categoryList) => {
    const map = {};
    const tree = [];
    categoryList.forEach((c) => {
      const categoryColor = c.parentId ? '#52c41a' : '#faad14';
      map[c.id] = {
        key: c.id,
        title: (
          <Space>
            <Tag color={categoryColor} style={{ borderRadius: 4 }}>{c.name}</Tag>
            {c.description && (
              <Text type="secondary" style={{ fontSize: 12 }}>{c.description}</Text>
            )}
            <Text type="secondary" style={{ fontSize: 12 }}>
              ({c._count?.documents || 0} docs)
            </Text>
            <Space size={4}>
              <PermissionButton
                allowed={canUpdateCategories}
                tooltip="Edit"
                deniedTooltip="You don't have permission to edit categories."
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={(e) => { e.stopPropagation(); handleOpenEdit(c); }}
              />
              <PermissionButton
                allowed={canDeleteCategories && c._count?.children === 0 && c._count?.documents === 0}
                tooltip="Delete"
                deniedTooltip={(c._count?.children || c._count?.documents) ? 'Category is not empty.' : "You don't have permission to delete categories."}
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                confirm={{
                  title: 'Delete this category?',
                  description: 'This action cannot be undone.',
                  onConfirm: (e) => { e?.stopPropagation(); handleDelete(c.id); },
                  okText: 'Delete',
                  okButtonProps: { danger: true },
                }}
              />
            </Space>
          </Space>
        ),
        icon: <TagsOutlined style={{ color: categoryColor }} />,
        children: [],
      };
    });
    categoryList.forEach((c) => {
      if (c.parentId && map[c.parentId]) {
        map[c.parentId].children.push(map[c.id]);
      } else {
        tree.push(map[c.id]);
      }
    });
    return tree;
  };

  // Strip children property to prevent Ant Design Table from rendering tree mode
  // (API returns children for each category, which causes duplicate rows in flat table)
  const flatCategories = categories.map(({ children, ...rest }) => rest);

  // Sort: root categories first, then sub-categories grouped under their parent
  const sortedCategories = [...flatCategories].sort((a, b) => {
    if (!a.parentId && b.parentId) return -1;
    if (a.parentId && !b.parentId) return 1;
    return (a.name || '').localeCompare(b.name || '');
  });

  // Filter categories by search
  const filteredCategories = search
    ? sortedCategories.filter((c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.description || '').toLowerCase().includes(search.toLowerCase())
    )
    : sortedCategories;

  // Build hierarchical table data for parent-child display
  const buildTableTree = (categoryList) => {
    const map = {};
    const tree = [];
    categoryList.forEach((c) => {
      map[c.id] = { ...c, children: [] };
    });
    categoryList.forEach((c) => {
      if (c.parentId && map[c.parentId]) {
        map[c.parentId].children.push(map[c.id]);
      } else {
        tree.push(map[c.id]);
      }
    });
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

  const hierarchicalCategories = buildTableTree(filteredCategories);

  // Parent options for select (exclude selected category for edit)
  const getParentOptions = (excludeId = null) => {
    return categories
      .filter((c) => c.id !== excludeId)
      .map((c) => ({ value: c.id, label: c.parentId ? `  ${c.name}` : c.name }));
  };

  const columns = [
    {
      title: 'Category Name',
      key: 'name',
      width: 320,
      sorter: (a, b) => (a.name || '').localeCompare(b.name || ''),
      render: (_, record) => (
        <Space style={{ whiteSpace: 'nowrap' }}>
          <TagsOutlined
            style={{
              color: record.parentId ? '#52c41a' : '#faad14',
              fontSize: 16,
            }}
          />
          <Text strong>{record.name}</Text>
        </Space>
      ),
    },
    {
      title: 'Description',
      dataIndex: 'description',
      key: 'description',
      width: 250,
      render: (desc) => desc ? (
        <Text type="secondary" ellipsis={{ tooltip: desc }} style={{ maxWidth: 230 }}>
          {desc}
        </Text>
      ) : (
        <Text type="secondary">-</Text>
      ),
    },
    {
      title: 'Parent Category',
      key: 'parent',
      width: 150,
      render: (_, record) =>
        record.parent?.name ? (
          <Tag>{record.parent.name}</Tag>
        ) : (
          <Text type="secondary">Root</Text>
        ),
    },
    {
      title: 'Sub-Categories',
      key: 'children',
      width: 130,
      align: 'center',
      render: (_, record) => (
        <Tag color={record._count?.children > 0 ? 'purple' : 'default'}>
          {record._count?.children || 0}
        </Tag>
      ),
    },
    {
      title: 'Documents',
      key: 'documents',
      width: 110,
      align: 'center',
      sorter: (a, b) => (a._count?.documents || 0) - (b._count?.documents || 0),
      render: (_, record) => (
        <Tag color={record._count?.documents > 0 ? 'green' : 'default'}>
          {record._count?.documents || 0}
        </Tag>
      ),
    },
    {
      title: 'Created At',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 190,
      sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (date) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          {date ? formatDateTime(date) : '-'}
        </span>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 120,
      align: 'center',
      render: (_, record) => {
        const empty = record._count?.children === 0 && record._count?.documents === 0;
        return (
        <Space size="small">
          <PermissionButton
            allowed={canUpdateCategories}
            tooltip="Edit"
            deniedTooltip="You don't have permission to edit categories."
            size="small"
            icon={<EditOutlined />}
            onClick={() => handleOpenEdit(record)}
          />
          <PermissionButton
            allowed={canDeleteCategories && empty}
            tooltip="Delete"
            deniedTooltip={!empty ? 'Category is in use.' : "You don't have permission to delete categories."}
            size="small"
            danger
            icon={<DeleteOutlined />}
            confirm={{
              title: 'Delete this category?',
              description: 'This action cannot be undone.',
              onConfirm: () => handleDelete(record.id),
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
      <PageHeader
        title="Category Management"
        subtitle="Create and manage document categories for better organisation"
        breadcrumbs={[{ label: 'Administration' }, { label: 'Categories' }]}
      />

      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Segmented
                value={scope}
                onChange={(v) => setScope(v)}
                options={[
                  { label: 'Document Categories', value: 'document' },
                  { label: 'Policy Categories', value: 'policy' },
                ]}
              />
              <Input
                placeholder="Search Categories..."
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
                onClick={() => { setSearch(''); fetchCategories(); }}
              >
                Refresh
              </Button>
            </Space>
          </Col>
          <Col>
            <PermissionButton
              allowed={canCreateCategories}
              tooltip=""
              deniedTooltip="You don't have permission to create categories."
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateModalOpen(true)}
            >
              New Category
            </PermissionButton>
          </Col>
        </Row>

        {/* {viewMode === 'table' ? (
          <Table
            columns={columns}
            dataSource={hierarchicalCategories}
            rowKey="id"
            loading={loading}
            defaultExpandAllRows
            pagination={{
              showSizeChanger: { showSearch: false },
              showTotal: (total) => `Total ${total} categories`,
              pageSize: 20,
            }}
          />
        ) : ( */}
        {viewMode === 'table' ? (
          hierarchicalCategories.length > 0 ? (
            <Table
              columns={columns}
              dataSource={hierarchicalCategories}
              rowKey="id"
              loading={loading}
              // Keep the sort tooltip ("Click to sort…") on just the sort-icon
              // hover area, not the whole "Category Name" header — matching every
              // other sortable table in the app. AntD defaults this to
              // 'full-header' and does NOT honour it from ConfigProvider, so it
              // must be set per-table.
              showSorterTooltip={{ target: 'sorter-icon' }}
              indentSize={20}
              scroll={{ x: 1100 }}
              pagination={{
                current: tablePage.current,
                pageSize: tablePage.pageSize,
                showSizeChanger: { showSearch: false },
                showTotal: (total) => `Total ${total} categories`,
                pageSizeOptions: ['10', '20', '50', '100'],
                onChange: (current, pageSize) => setTablePage({ current, pageSize }),
                onShowSizeChange: (_current, pageSize) => setTablePage({ current: 1, pageSize }),
              }}
            />
          ) : (
            <Empty
              description={
                search ? (
                  <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    No results matching &quot;{search.length > 40 ? `${search.slice(0, 40)}…` : search}&quot;.
                  </span>
                ) : (
                  'No categories yet.'
                )
              }
            />
          )
        ) : (
          <div style={{ padding: '8px 0' }}>
            {filteredCategories.length > 0 ? (
              <Tree
                treeData={buildTreeData(filteredCategories)}
                showIcon
                selectable={false}
                style={{ fontSize: 14 }}
                className="category-tree-view"
              />
            ) : (
              <Empty
              description={
                search ? (
                  <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    No results matching &quot;{search.length > 40 ? `${search.slice(0, 40)}…` : search}&quot;.
                  </span>
                ) : (
                  'No categories yet.'
                )
              }
            />
            )}
            <style>{`
              .category-tree-view .ant-tree-node-content-wrapper {
                cursor: default !important;
              }
              /* Pointer only on the clickable expand/collapse switcher; a leaf
                 category's no-op switcher placeholder stays a default cursor. */
              .category-tree-view .ant-tree-switcher:not(.ant-tree-switcher-noop) {
                cursor: pointer;
              }
              .category-tree-view .ant-tree-switcher-noop {
                cursor: default;
              }
            `}</style>
          </div>
        )}
      </Card>

      {/* Create Category Modal */}
      <Modal
        title="Create New Category"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); createForm.resetFields(); }}
        footer={null}
        width={480}
      >
        <Form form={createForm} layout="vertical" onFinish={handleCreate}>
          <Form.Item
            name="name"
            label="Category Name"
            rules={rules.categoryName()}
            validateFirst
            required
          >
            <Input
              placeholder="e.g., Contracts, Invoices, Policies"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item name="description" label="Description (Optional)" rules={rules.description()}>
            <TextArea
              placeholder="Brief Description of This Category"
              autoSize={{ minRows: 2, maxRows: 6 }}
              maxLength={500}
              showCount={inputCharCount}
              style={{ resize: 'none' }}
            />
          </Form.Item>

          <Form.Item name="parentId" label="Parent Category (Optional)">
            <Select
              placeholder="Select Parent Category (Root if Empty)"
              allowClear
              showSearch
              optionFilterProp="label"
              options={getParentOptions()}
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={createLoading}>
                Create Category
              </Button>
              <Button onClick={() => { setCreateModalOpen(false); createForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* Edit Category Modal */}
      <Modal
        title="Edit Category"
        open={editModalOpen}
        onCancel={() => { setEditModalOpen(false); setSelectedCategory(null); editForm.resetFields(); }}
        footer={null}
        width={480}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEdit}>
          <Form.Item
            name="name"
            label="Category Name"
            rules={rules.categoryName()}
            validateFirst
            required
          >
            <Input
              placeholder="Category Name"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>

          <Form.Item name="description" label="Description" rules={rules.description()}>
            <TextArea
              placeholder="Brief Description of This Category"
              autoSize={{ minRows: 2, maxRows: 6 }}
              maxLength={500}
              showCount={inputCharCount}
              style={{ resize: 'none' }}
            />
          </Form.Item>

          <Form.Item name="parentId" label="Parent Category">
            <Select
              placeholder="Select Parent Category (Root if Empty)"
              allowClear
              showSearch
              optionFilterProp="label"
              options={getParentOptions(selectedCategory?.id)}
            />
          </Form.Item>

          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={editLoading}>
                Save Changes
              </Button>
              <Button onClick={() => { setEditModalOpen(false); setSelectedCategory(null); editForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default CategoryManagement;
