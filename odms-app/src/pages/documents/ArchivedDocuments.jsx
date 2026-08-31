import { useState, useEffect, useCallback } from 'react';
import {
  Card, Table, Tag, Space, Button, Input, message, Typography,
  Popconfirm, Tooltip, Empty, Alert,
} from 'antd';
import {
  InboxOutlined, SearchOutlined, ReloadOutlined, UndoOutlined,
  DeleteOutlined, EyeOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import DeleteReasonModal from '../../components/common/DeleteReasonModal.jsx';
import documentService from '../../services/document.service.js';
import { formatFileSize, formatDateTime, getFileTypeLabel } from '../../utils/helpers.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import { hasPermission, isOrgAdmin } from '../../utils/permissions.js';
import { DOCUMENT_VISIBILITY_LABELS, DOCUMENT_VISIBILITY_COLORS } from '../../utils/constants.js';

const { Text } = Typography;

export default function ArchivedDocuments() {
  const navigate = useNavigate();
  const { selectedOrgId } = useOrgContextStore();
  const user = useAuthStore((s) => s.user);

  const canRestore = hasPermission(user, 'documents:delete');
  const canPurge = isOrgAdmin(user); // permanent delete = org admin / super admin only

  const [documents, setDocuments] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  // Controlled Delete — the archived doc pending a reason-required permanent delete.
  const [permDeleteTarget, setPermDeleteTarget] = useState(null);
  // Bulk select → restore / permanent delete.
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [bulkRestoreLoading, setBulkRestoreLoading] = useState(false);
  const [bulkPurgeOpen, setBulkPurgeOpen] = useState(false);
  const [bulkPurgeLoading, setBulkPurgeLoading] = useState(false);

  const fetchArchived = useCallback(async () => {
    setLoading(true);
    try {
      const res = await documentService.getAll({
        status: 'archived', page, limit: pageSize, search: search || undefined,
      });
      const data = res.data?.data || res.data || {};
      setDocuments(data.data || []);
      setTotal(data.pagination?.total || 0);
    } catch {
      message.error('Unable to load archived documents.');
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, selectedOrgId]);

  useEffect(() => { fetchArchived(); }, [fetchArchived]);

  const handleRestore = async (id) => {
    setBusyId(id);
    try {
      await documentService.restore(id);
      message.success('Document restored.');
      fetchArchived();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore document.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkRestore = async () => {
    if (!selectedRowKeys.length) return;
    setBulkRestoreLoading(true);
    try {
      const res = await documentService.bulkRestore(selectedRowKeys);
      message.success(res.data?.message || 'Documents restored.');
      setSelectedRowKeys([]);
      fetchArchived();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore documents.');
    } finally {
      setBulkRestoreLoading(false);
    }
  };

  const handleBulkPurge = async (reason) => {
    if (!selectedRowKeys.length) return;
    setBulkPurgeLoading(true);
    try {
      const res = await documentService.bulkPermanentDelete(selectedRowKeys, reason);
      message.success(res.data?.message || 'Documents permanently deleted.');
      setBulkPurgeOpen(false);
      setSelectedRowKeys([]);
      fetchArchived();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete documents.');
    } finally {
      setBulkPurgeLoading(false);
    }
  };

  const handlePermanentDelete = async (reason) => {
    if (!permDeleteTarget) return;
    setBusyId(permDeleteTarget.id);
    try {
      await documentService.permanentDelete(permDeleteTarget.id, reason);
      message.success('Document permanently deleted.');
      setPermDeleteTarget(null);
      fetchArchived();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete document.');
    } finally {
      setBusyId(null);
    }
  };

  const columns = [
    {
      title: 'Sr. No.', key: 'sr', width: 70,
      render: (_, __, i) => (page - 1) * pageSize + i + 1,
    },
    {
      // Fixed width + cell-level ellipsis so a long, unbroken title (e.g.
      // "ppppppppppp…") is clipped by the cell instead of overflowing into the
      // Type column. The Typography ellipsis keeps the hover tooltip with the
      // full name.
      title: 'Document Name', dataIndex: 'title', key: 'title', width: 260, ellipsis: true,
      render: (t) => <Text strong ellipsis={{ tooltip: t }} style={{ display: 'block', maxWidth: '100%' }}>{t}</Text>,
    },
    {
      title: 'Type', dataIndex: 'fileType', key: 'type', width: 90,
      render: (ft) => <Tag>{getFileTypeLabel(ft)}</Tag>,
    },
    {
      title: 'Size', dataIndex: 'fileSize', key: 'size', width: 100,
      render: (s) => <Text type="secondary">{formatFileSize(s)}</Text>,
    },
    {
      title: 'Category', key: 'category', width: 130,
      render: (_, r) => <Text type="secondary">{r.category?.name || '-'}</Text>,
    },
    {
      title: 'Visibility', dataIndex: 'visibility', key: 'visibility', width: 130,
      render: (v) => {
        const vis = v || 'organization';
        return <Tag color={DOCUMENT_VISIBILITY_COLORS[vis] || 'default'}>{DOCUMENT_VISIBILITY_LABELS[vis] || vis}</Tag>;
      },
    },
    {
      title: 'Uploaded By', key: 'uploader', width: 160,
      render: (_, r) => (r.uploader ? `${r.uploader.firstName} ${r.uploader.lastName || ''}`.trim() : '-'),
    },
    {
      title: 'Archived At', dataIndex: 'updatedAt', key: 'updatedAt', width: 190,
      render: (d) => <Text type="secondary" style={{ whiteSpace: 'nowrap', fontSize: 13 }}>{formatDateTime(d)}</Text>,
    },
    {
      title: 'Actions', key: 'actions', width: 210, fixed: 'right',
      render: (_, r) => (
        <Space>
          <Tooltip title="Preview">
            <Button size="small" icon={<EyeOutlined />} onClick={() => navigate(`/documents/${r.id}`)} />
          </Tooltip>
          <Popconfirm
            title="Restore this document?"
            description="It will move back to All Documents."
            okText="Restore"
            onConfirm={() => handleRestore(r.id)}
            disabled={!canRestore}
          >
            <Tooltip title={canRestore ? 'Restore' : 'You do not have permission to restore'}>
              <Button size="small" type="primary" ghost icon={<UndoOutlined />}
                disabled={!canRestore} loading={busyId === r.id}>
                Restore
              </Button>
            </Tooltip>
          </Popconfirm>
          {canPurge && (
            <Tooltip title="Permanently delete (cannot be undone)">
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                loading={busyId === r.id}
                onClick={() => setPermDeleteTarget({ id: r.id, title: r.title })}
              />
            </Tooltip>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      {/* Controlled Delete — reason required before permanently deleting. */}
      <DeleteReasonModal
        open={!!permDeleteTarget}
        title="Permanently Delete Document"
        itemName={permDeleteTarget?.title}
        loading={busyId === permDeleteTarget?.id}
        onCancel={() => setPermDeleteTarget(null)}
        onConfirm={handlePermanentDelete}
      />
      {/* Bulk permanent delete — one shared reason for all selected. */}
      <DeleteReasonModal
        open={bulkPurgeOpen}
        title={`Permanently delete ${selectedRowKeys.length} document${selectedRowKeys.length === 1 ? '' : 's'}`}
        itemName={`${selectedRowKeys.length} selected document${selectedRowKeys.length === 1 ? '' : 's'}`}
        loading={bulkPurgeLoading}
        onCancel={() => setBulkPurgeOpen(false)}
        onConfirm={handleBulkPurge}
      />
      <PageHeader
        title="Archived Documents"
        subtitle="Deleted documents are archived here — restore them, or permanently remove them."
        breadcrumbs={[
          // "Documents" is a non-clickable section label (no `link`) — consistent
          // with the Administration/Reports/E-Signatures/Super Admin section
          // crumbs. Navigation to the list is via the sidebar.
          { label: 'Documents' },
          { label: 'Archived' },
        ]}
      />

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="Deleting a document archives it (it isn't erased). Restore brings it back to All Documents. Permanent delete removes the file and all its data for good and frees the storage — org admins only."
      />

      <Card>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            placeholder="Search archived documents..."
            prefix={<SearchOutlined />}
            allowClear
            style={{ width: 300 }}
            onChange={(e) => { if (!e.target.value) { setSearch(''); setPage(1); } }}
            onPressEnter={(e) => { setSearch(e.target.value); setPage(1); }}
          />
          <Button icon={<ReloadOutlined />} onClick={fetchArchived} loading={loading}>Refresh</Button>
          {/* Bulk actions — visible once rows are ticked. */}
          {selectedRowKeys.length > 0 && (
            <>
              <Text type="secondary" style={{ fontSize: 13 }}>{selectedRowKeys.length} selected</Text>
              <Button size="small" onClick={() => setSelectedRowKeys([])}>Clear</Button>
              {canRestore && (
                <Popconfirm
                  title={`Restore ${selectedRowKeys.length} document${selectedRowKeys.length === 1 ? '' : 's'}?`}
                  okText="Restore"
                  onConfirm={handleBulkRestore}
                >
                  <Button size="small" icon={<UndoOutlined />} loading={bulkRestoreLoading}>
                    Restore selected
                  </Button>
                </Popconfirm>
              )}
              {canPurge && (
                <Button
                  danger
                  type="primary"
                  size="small"
                  icon={<DeleteOutlined />}
                  onClick={() => setBulkPurgeOpen(true)}
                >
                  Delete forever
                </Button>
              )}
            </>
          )}
        </Space>

        <Table
          columns={columns}
          dataSource={documents}
          rowKey="id"
          loading={loading}
          {...((canRestore || canPurge)
            ? {
                rowSelection: {
                  selectedRowKeys,
                  onChange: (keys) => setSelectedRowKeys(keys),
                },
              }
            : {})}
          scroll={{ x: 1340 }}
          pagination={{
            current: page, pageSize, total, showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (t) => `Total ${t} archived document${t === 1 ? '' : 's'}`,
            onChange: (p, ps) => { if (ps !== pageSize) { setPageSize(ps); setPage(1); } else setPage(p); },
          }}
          locale={{ emptyText: <Empty image={<InboxOutlined style={{ fontSize: 40, color: '#bfbfbf' }} />} description="No archived documents." /> }}
        />
      </Card>
    </div>
  );
}
