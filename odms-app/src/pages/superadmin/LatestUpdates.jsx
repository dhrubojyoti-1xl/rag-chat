import { useState, useEffect } from 'react';
import {
  Card, Table, Tag, Button, Space, Typography, Modal, Form, Input, Select,
  DatePicker, Switch, Popconfirm, message, Tooltip, Empty,
} from 'antd';
import {
  NotificationOutlined, PlusOutlined, EditOutlined, DeleteOutlined,
  ReloadOutlined, CalendarOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../utils/validation.js';
import {
  listUpdatesForAdmin, createUpdate, updateUpdate, deleteUpdate,
} from '../../services/productUpdate.service.js';

const { Title, Text, Paragraph } = Typography;

const CATEGORY_COLOUR = {
  Feature: 'blue',
  Improvement: 'green',
  Fix: 'gold',
  Security: 'red',
};

// One date format across the whole panel.
const DATE_FORMAT = 'DD/MM/YYYY';

const LatestUpdates = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState({ updates: [], total: 0, page: 1, limit: 10 });
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState({ search: '', category: 'all', status: 'all', page: 1, limit: 10 });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form] = Form.useForm();

  const load = async (f = filters) => {
    setLoading(true);
    try {
      const res = await listUpdatesForAdmin(f);
      const d = res.data?.data || {};
      setData(d);
      setCategories(d.categories || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Unable to load updates.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (patch) => {
    const next = { ...filters, ...patch, page: patch.page || 1 };
    setFilters(next);
    load(next);
  };

  const openCreate = () => {
    setEditing(null);
    // Clear any previous error state so a reopened form never shows stale errors.
    form.resetFields();
    form.setFieldsValue({ category: 'Feature', releasedAt: dayjs(), isPublished: false });
    setModalOpen(true);
  };

  const openEdit = (record) => {
    setEditing(record);
    form.resetFields();
    // Pre-populate EVERY saved value — nothing renders empty in edit mode.
    form.setFieldsValue({
      version: record.version || '',
      title: record.title || '',
      summary: record.summary || '',
      description: record.description || '',
      category: record.category || 'Feature',
      releasedAt: record.releasedAt ? dayjs(record.releasedAt) : dayjs(),
      isPublished: !!record.isPublished,
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    form.resetFields();
  };

  const submit = async (values) => {
    setSaving(true);
    try {
      const payload = { ...values, releasedAt: values.releasedAt ? values.releasedAt.toISOString() : undefined };
      // Success only fires after the server confirms.
      if (editing) {
        await updateUpdate(editing.id, payload);
        message.success('Update saved successfully.');
      } else {
        await createUpdate(payload);
        message.success('Update created successfully.');
      }
      closeModal();
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Unable to save the update.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (record) => {
    try {
      await deleteUpdate(record.id);
      message.success('Update deleted successfully.');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Unable to delete the update.'));
    }
  };

  const columns = [
    {
      title: 'SR. No.',
      key: 'sr',
      width: 90,
      render: (_, __, index) => (data.page - 1) * data.limit + index + 1,
    },
    {
      title: 'Version',
      dataIndex: 'version',
      key: 'version',
      width: 110,
      render: (v) => (v ? <Text code>{v}</Text> : <Text type="secondary">—</Text>),
    },
    {
      title: 'Title',
      dataIndex: 'title',
      key: 'title',
      render: (t, r) => (
        <div style={{ whiteSpace: 'normal', wordBreak: 'break-word', maxWidth: 320 }}>
          <Text strong>{t}</Text>
          {r.summary && (
            <div><Text type="secondary" style={{ fontSize: 12 }}>{r.summary}</Text></div>
          )}
        </div>
      ),
    },
    {
      title: 'Category',
      dataIndex: 'category',
      key: 'category',
      width: 130,
      render: (c) => <Tag color={CATEGORY_COLOUR[c]}>{c}</Tag>,
    },
    {
      title: 'Released On',
      dataIndex: 'releasedAt',
      key: 'releasedAt',
      width: 140,
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{dayjs(d).format(DATE_FORMAT)}</span>,
    },
    {
      title: 'Status',
      dataIndex: 'isPublished',
      key: 'isPublished',
      width: 120,
      render: (p) => (p ? <Tag color="green">Published</Tag> : <Tag>Draft</Tag>),
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 110,
      render: (_, record) => (
        <Space>
          <Tooltip title="Edit">
            <Button
              size="small"
              type="text"
              icon={<EditOutlined />}
              style={{ cursor: 'pointer' }}
              onClick={() => openEdit(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Delete update"
            description={`Are you sure you want to delete the update "${record.title}"?`}
            okText="Delete"
            cancelText="Cancel"
            okButtonProps={{ danger: true }}
            onConfirm={() => remove(record)}
          >
            <Tooltip title="Delete">
              <Button size="small" type="text" danger icon={<DeleteOutlined />} style={{ cursor: 'pointer' }} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>
        <NotificationOutlined style={{ marginRight: 8 }} />Latest Updates
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 16 }}>
        Publish release notes for the platform. Drafts are visible only here — users see an update
        once it is published.
      </Paragraph>

      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            placeholder="Search by title, summary or version"
            allowClear
            style={{ width: 300 }}
            onSearch={(v) => setFilter({ search: v })}
          />
          <Select
            value={filters.category}
            style={{ width: 170 }}
            onChange={(v) => setFilter({ category: v })}
            options={[
              { value: 'all', label: 'All Categories' },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
          />
          <Select
            value={filters.status}
            style={{ width: 150 }}
            onChange={(v) => setFilter({ status: v })}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'published', label: 'Published' },
              { value: 'draft', label: 'Draft' },
            ]}
          />
          <Button icon={<ReloadOutlined />} onClick={() => load()}>Refresh</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Add Update</Button>
        </Space>

        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={data.updates}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: <Empty description="No records found." /> }}
          pagination={{
            current: data.page,
            pageSize: data.limit,
            total: data.total,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (t) => `Total ${t} records`,
            onChange: (page, limit) => setFilter({ page, limit }),
          }}
        />
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit Update' : 'Add Update'}
        onCancel={closeModal}
        footer={null}
        width={620}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
          <Space style={{ display: 'flex' }} align="start">
            <Form.Item
              name="version"
              label="Version"
              style={{ width: 160 }}
              rules={[{ max: 20, message: 'Version cannot exceed 20 characters.' }]}
            >
              <Input placeholder="Enter Version" maxLength={20} />
            </Form.Item>
            <Form.Item
              name="category"
              label={<span>Category<span style={{ color: '#ff4d4f' }}>*</span></span>}
              style={{ width: 180 }}
              rules={[{ required: true, message: 'Category is required.' }]}
            >
              <Select
                placeholder="Select Category"
                options={categories.map((c) => ({ value: c, label: c }))}
              />
            </Form.Item>
            <Form.Item
              name="releasedAt"
              label={<span>Release Date<span style={{ color: '#ff4d4f' }}>*</span></span>}
              style={{ width: 180 }}
              rules={[{ required: true, message: 'Release Date is required.' }]}
            >
              <DatePicker
                format={DATE_FORMAT}
                placeholder="DD/MM/YYYY"
                suffixIcon={<CalendarOutlined />}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </Space>

          <Form.Item
            name="title"
            label={<span>Title<span style={{ color: '#ff4d4f' }}>*</span></span>}
            rules={[
              { required: true, message: 'Title is required.' },
              { whitespace: true, message: 'Title cannot be only spaces.' },
              { max: 120, message: 'Title cannot exceed 120 characters.' },
            ]}
          >
            <Input placeholder="Enter Title" maxLength={120} showCount />
          </Form.Item>

          <Form.Item
            name="summary"
            label="Summary"
            rules={[{ max: 300, message: 'Summary cannot exceed 300 characters.' }]}
          >
            <Input placeholder="Enter Summary" maxLength={300} showCount />
          </Form.Item>

          <Form.Item
            name="description"
            label="Description"
            rules={[{ max: 20000, message: 'Description cannot exceed 20000 characters.' }]}
          >
            <Input.TextArea
              placeholder="Enter Description"
              maxLength={20000}
              autoSize={{ minRows: 4, maxRows: 10 }}
            />
          </Form.Item>

          <Form.Item
            name="isPublished"
            label="Publish"
            valuePropName="checked"
            extra="Drafts are visible only to Master Admins. Publish when the release goes live."
          >
            <Switch checkedChildren="Published" unCheckedChildren="Draft" />
          </Form.Item>

          <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
            <Button onClick={closeModal}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={saving}>
              {editing ? 'Save' : 'Create'}
            </Button>
          </Space>
        </Form>
      </Modal>
    </div>
  );
};

export default LatestUpdates;
