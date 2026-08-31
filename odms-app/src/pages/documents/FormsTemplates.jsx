import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Card, Table, Tag, Input, Button, Space, Typography, Empty, message, Collapse, Tooltip,
} from 'antd';
import {
  SearchOutlined, ReloadOutlined, EyeOutlined, DownloadOutlined,
  FileTextOutlined, TeamOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import documentService from '../../services/document.service.js';
import { formatFileSize, formatDateTime, getFileTypeLabel, downloadBlob } from '../../utils/helpers.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';

const { Text } = Typography;

// Label used to group forms that aren't tied to a department.
const NO_DEPARTMENT = 'General (whole organisation)';

const extractList = (resData) => {
  const d = resData?.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    if (Array.isArray(d.data)) return d.data;
    const first = Object.values(d).find((v) => Array.isArray(v));
    if (first) return first;
  }
  return [];
};

const FormsTemplates = () => {
  const navigate = useNavigate();
  const { selectedOrgId } = useOrgContextStore();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const [search, setSearch] = useState('');

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      // Only template-flagged documents. Large limit — these are a curated set.
      const res = await documentService.getAll({ isTemplate: true, limit: 1000 });
      setDocs(extractList(res.data));
    } catch {
      message.error('Unable to load forms & templates. Please try again.');
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => { fetchTemplates(); }, [fetchTemplates]);

  const handleDownload = async (row) => {
    setDownloadingId(row.id);
    try {
      const res = await documentService.download(row.id);
      downloadBlob(res, row.title, row.fileType);
    } catch {
      message.error('Unable to download this file. Please try again.');
    } finally {
      setDownloadingId(null);
    }
  };

  // Filter by search (name / type / department / uploader), then group by department.
  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = term
      ? docs.filter((d) => {
          const hay = [
            d.title,
            getFileTypeLabel(d.fileType),
            d.department?.name,
            d.uploader ? `${d.uploader.firstName} ${d.uploader.lastName || ''}` : '',
          ].filter(Boolean).join(' ').toLowerCase();
          return hay.includes(term);
        })
      : docs;

    const byDept = new Map();
    for (const d of filtered) {
      const key = d.department?.name || NO_DEPARTMENT;
      if (!byDept.has(key)) byDept.set(key, []);
      byDept.get(key).push(d);
    }
    // Sort: real departments A→Z, "General" last; documents by title.
    return Array.from(byDept.entries())
      .sort((a, b) => {
        if (a[0] === NO_DEPARTMENT) return 1;
        if (b[0] === NO_DEPARTMENT) return -1;
        return a[0].localeCompare(b[0]);
      })
      .map(([dept, list]) => [dept, list.slice().sort((x, y) => (x.title || '').localeCompare(y.title || ''))]);
  }, [docs, search]);

  const columns = [
    {
      title: 'Form / Template',
      key: 'title',
      render: (_, r) => (
        <Space>
          <FileTextOutlined style={{ color: '#1677ff' }} />
          <Text
            strong
            style={{ cursor: 'pointer', color: '#1677ff' }}
            onClick={() => navigate(`/documents/${r.id}`)}
          >
            {r.title}
          </Text>
          <Tag>{getFileTypeLabel(r.fileType)}</Tag>
        </Space>
      ),
    },
    { title: 'Size', dataIndex: 'fileSize', key: 'size', width: 110, render: (s) => <Text type="secondary">{formatFileSize(s)}</Text> },
    {
      title: 'Uploaded By', key: 'uploader', width: 170,
      render: (_, r) => (r.uploader ? `${r.uploader.firstName} ${r.uploader.lastName || ''}`.trim() : '-'),
    },
    {
      title: 'Last Updated', dataIndex: 'updatedAt', key: 'updatedAt', width: 190,
      render: (d) => <Text type="secondary" style={{ fontSize: 13 }}>{formatDateTime(d)}</Text>,
    },
    {
      title: 'Actions', key: 'actions', width: 200,
      render: (_, r) => (
        <Space size="small">
          <Tooltip title="Open">
            <Button size="small" icon={<EyeOutlined />} onClick={() => navigate(`/documents/${r.id}`)}>Open</Button>
          </Tooltip>
          <Tooltip title="Download the latest version">
            <Button size="small" type="primary" ghost icon={<DownloadOutlined />} loading={downloadingId === r.id} onClick={() => handleDownload(r)}>
              Download
            </Button>
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Forms & Templates"
        subtitle="Official forms and templates, organised by department — always the latest version."
        breadcrumbs={[{ label: 'Documents' }, { label: 'Forms & Templates' }]}
      />

      <Card>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            placeholder="Search forms by name, type, department…"
            prefix={<SearchOutlined />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 340 }}
            allowClear
          />
          <Button icon={<ReloadOutlined />} onClick={fetchTemplates} loading={loading}>Refresh</Button>
        </Space>

        {groups.length === 0 ? (
          <Empty
            description={
              search.trim()
                ? 'No forms or templates match your search.'
                : 'No forms or templates yet. Mark a document as a Form/Template (on upload or edit) to list it here.'
            }
          />
        ) : (
          <Collapse
            defaultActiveKey={groups.map(([dept]) => dept)}
            items={groups.map(([dept, list]) => ({
              key: dept,
              label: (
                <Space>
                  <TeamOutlined style={{ color: '#722ed1' }} />
                  <Text strong>{dept}</Text>
                  <Tag color="blue">{list.length}</Tag>
                </Space>
              ),
              children: (
                <Table
                  columns={columns}
                  dataSource={list}
                  rowKey="id"
                  loading={loading}
                  pagination={false}
                  size="middle"
                  scroll={{ x: 720 }}
                />
              ),
            }))}
          />
        )}
      </Card>
    </div>
  );
};

export default FormsTemplates;
