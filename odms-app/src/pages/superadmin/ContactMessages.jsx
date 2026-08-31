import { useState, useEffect, useCallback } from 'react';
import {
  Table, Typography, Tag, Button, Space, Input, Select, Badge,
  Modal, Popconfirm, message, Tooltip,
} from 'antd';
import {
  MailOutlined, DeleteOutlined, EyeOutlined, CheckCircleOutlined,
  ReloadOutlined, PhoneOutlined, ClearOutlined,
} from '@ant-design/icons';
import superadminService from '../../services/superadmin.service.js';
import { formatDate } from '../../utils/helpers.js';

const { Title, Text, Paragraph } = Typography;

const SUBJECT_LABELS = {
  general: 'General Enquiry',
  demo: 'Request a Demo',
  pricing: 'Pricing & Plans',
  support: 'Technical Support',
  enterprise: 'Enterprise / Custom',
  partnership: 'Partnership',
};

const SUBJECT_COLORS = {
  general: 'default', demo: 'blue', pricing: 'gold',
  support: 'purple', enterprise: 'magenta', partnership: 'cyan',
};

export default function ContactMessages() {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [viewing, setViewing] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await superadminService.getContactMessages({
        page, limit: pageSize, status: statusFilter, search: search || undefined,
      });
      const result = res.data.data;
      setData(result.data || []);
      setTotal(result.total || 0);
      setUnread(result.unread || 0);
    } catch {
      message.error('Failed to load contact messages.');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, statusFilter, search]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(search || statusFilter !== 'all');

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setPage(1);
  };

  const handleView = async (record) => {
    setViewing(record);
    if (record.status === 'new') {
      try {
        await superadminService.markContactRead(record.id);
        setData((prev) => prev.map((m) => (m.id === record.id ? { ...m, status: 'read' } : m)));
        setUnread((u) => Math.max(0, u - 1));
      } catch { /* non-critical */ }
    }
  };

  const handleMarkRead = async (record) => {
    try {
      await superadminService.markContactRead(record.id);
      setData((prev) => prev.map((m) => (m.id === record.id ? { ...m, status: 'read' } : m)));
      setUnread((u) => Math.max(0, u - 1));
      message.success('Marked as read.');
    } catch {
      message.error('Failed to update.');
    }
  };

  const handleDelete = async (id) => {
    try {
      await superadminService.deleteContactMessage(id);
      message.success('Message deleted.');
      setData((prev) => prev.filter((m) => m.id !== id));
      setTotal((t) => Math.max(0, t - 1));
    } catch {
      message.error('Failed to delete.');
    }
  };

  const columns = [
    {
      title: 'From',
      dataIndex: 'name',
      key: 'name',
      render: (name, row) => (
        <Space direction="vertical" size={0}>
          <Space size={6}>
            {row.status === 'new' && <Badge status="processing" />}
            <Text strong={row.status === 'new'}>{name}</Text>
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>{row.email}</Text>
        </Space>
      ),
    },
    {
      title: 'Subject',
      dataIndex: 'subject',
      key: 'subject',
      render: (s) =>
        s ? <Tag color={SUBJECT_COLORS[s] || 'default'}>{SUBJECT_LABELS[s] || s}</Tag> : <Text type="secondary">—</Text>,
    },
    {
      title: 'Message',
      dataIndex: 'message',
      key: 'message',
      render: (msg) => (
        <Text type="secondary" style={{ fontSize: 13 }} ellipsis={{ tooltip: msg }}>
          {msg.length > 60 ? `${msg.slice(0, 60)}…` : msg}
        </Text>
      ),
    },
    {
      title: 'Contact Number',
      dataIndex: 'phone',
      key: 'phone',
      render: (p) => (p ? <Text style={{ fontSize: 13 }}>{p}</Text> : <Text type="secondary">—</Text>),
    },
    {
      title: 'Received',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (d) => <Text style={{ fontSize: 13 }}>{formatDate(d)}</Text>,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (s) =>
        s === 'new'
          ? <Badge status="processing" text="New" />
          : <Badge status="default" text="Read" />,
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => (
        <Space>
          <Tooltip title="View">
            <Button size="small" icon={<EyeOutlined />} onClick={() => handleView(row)} />
          </Tooltip>
          {row.status === 'new' && (
            <Tooltip title="Mark as read">
              <Button size="small" icon={<CheckCircleOutlined />} onClick={() => handleMarkRead(row)} />
            </Tooltip>
          )}
          <Popconfirm
            title="Delete this message?"
            onConfirm={() => handleDelete(row.id)}
            okText="Delete"
            okButtonProps={{ danger: true }}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>
            <Space><MailOutlined />Leads Management {unread > 0 && <Badge count={unread} />}</Space>
          </Title>
          <Text type="secondary">Leads &amp; enquiries submitted through the marketing website contact form.</Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={fetchData}>Refresh</Button>
      </div>

      <Space style={{ marginBottom: 16 }} wrap>
        <Input.Search
          placeholder="Search by name, Email ID, or message"
          allowClear
          style={{ width: 280 }}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          onSearch={(v) => { setSearch(v); setPage(1); }}
        />
        <Select
          value={statusFilter}
          style={{ width: 140 }}
          onChange={(v) => { setStatusFilter(v); setPage(1); }}
          options={[
            { value: 'all', label: 'All' },
            { value: 'new', label: 'Unread' },
            { value: 'read', label: 'Read' },
          ]}
        />
        <Button icon={<ClearOutlined />} onClick={clearFilters} disabled={!hasActiveFilters}>
          Clear Filters
        </Button>
      </Space>

      <Table
        columns={columns}
        dataSource={data}
        rowKey="id"
        loading={loading}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: { showSearch: false },
          pageSizeOptions: ['10', '20', '50', '100'],
          showTotal: (t, range) => `${range[0]}-${range[1]} of ${t} lead${t === 1 ? '' : 's'}`,
          onChange: (p, ps) => {
            // Reset to page 1 when page size changes, otherwise honour the page.
            if (ps !== pageSize) {
              setPageSize(ps);
              setPage(1);
            } else {
              setPage(p);
            }
          },
        }}
        rowClassName={(row) => (row.status === 'new' ? 'contact-row-unread' : '')}
        locale={{ emptyText: 'No leads yet.' }}
      />

      <Modal
        title={<Space><MailOutlined />Lead Details</Space>}
        open={!!viewing}
        onCancel={() => setViewing(null)}
        footer={[
          <Button key="close" onClick={() => setViewing(null)}>Close</Button>,
          viewing && (
            <Button
              key="reply"
              type="primary"
              icon={<MailOutlined />}
              href={`mailto:${viewing.email}?subject=Re: ${viewing.subject ? (SUBJECT_LABELS[viewing.subject] || viewing.subject) : 'Your enquiry'}`}
            >
              Reply by Email
            </Button>
          ),
        ]}
        width={560}
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        {viewing && (
          <div>
            <table style={{ width: '100%', marginBottom: 16 }}>
              <tbody>
                <tr><td style={{ padding: '6px 0', width: 90, color: '#888' }}>Name</td><td><Text strong>{viewing.name}</Text></td></tr>
                <tr><td style={{ padding: '6px 0', color: '#888' }}>Email</td><td><a href={`mailto:${viewing.email}`}>{viewing.email}</a></td></tr>
                <tr><td style={{ padding: '6px 0', color: '#888' }}><PhoneOutlined /> Phone</td><td>{viewing.phone || '—'}</td></tr>
                <tr><td style={{ padding: '6px 0', color: '#888' }}>Subject</td><td>{viewing.subject ? <Tag color={SUBJECT_COLORS[viewing.subject] || 'default'}>{SUBJECT_LABELS[viewing.subject] || viewing.subject}</Tag> : '—'}</td></tr>
                <tr><td style={{ padding: '6px 0', color: '#888' }}>Received</td><td>{formatDate(viewing.createdAt)}</td></tr>
              </tbody>
            </table>
            <Text type="secondary" style={{ fontSize: 12 }}>Message</Text>
            <Paragraph style={{ background: '#fafafa', padding: 16, borderRadius: 8, marginTop: 6, whiteSpace: 'pre-wrap' }}>
              {viewing.message}
            </Paragraph>
          </div>
        )}
      </Modal>
    </div>
  );
}
