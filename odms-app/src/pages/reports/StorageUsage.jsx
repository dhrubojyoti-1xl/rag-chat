import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Progress, Tag, Table, Typography,
  Spin, message, Space, Empty,
} from 'antd';
import {
  DatabaseOutlined, HddOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import reportService from '../../services/report.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { formatFileSize } from '../../utils/helpers.js';

const { Title, Text } = Typography;

const FILE_TYPE_COLORS = {
  pdf: '#ff4d4f',
  doc: '#1890ff',
  docx: '#1890ff',
  xls: '#52c41a',
  xlsx: '#52c41a',
  csv: '#52c41a',
  png: '#faad14',
  jpg: '#faad14',
  jpeg: '#faad14',
  gif: '#faad14',
  svg: '#722ed1',
  txt: '#8c8c8c',
  zip: '#13c2c2',
  rar: '#13c2c2',
};

const StorageUsage = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const { selectedOrgId } = useOrgContextStore();

  const fetchReport = async () => {
    setLoading(true);
    try {
      const res = await reportService.getStorageUsage();
      const data = res.data?.data?.report || res.data?.data || {};
      setReport(data);
    } catch (error) {
      message.error('Unable to load storage usage report. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [selectedOrgId]);

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Storage Usage"
          subtitle="Monitor storage consumption across departments and users"
          breadcrumbs={[{ label: 'Reports' }, { label: 'Storage Usage' }]}
        />
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  const totalUsed = report?.totalUsed || 0;
  // Backend returns null for unlimited (enterprise plans). Treat 0 and null
  // as the same "no quota" condition — neither makes a percent meaningful.
  const rawLimit = report?.storageLimit;
  const isUnlimited = rawLimit === null || rawLimit === undefined || rawLimit === 0;
  const storageLimit = isUnlimited ? 0 : rawLimit;
  const byDepartment = report?.byDepartment || [];
  const byFileType = report?.byFileType || [];
  const topUsers = report?.topUsers || [];

  const usagePercent = isUnlimited ? 0 : (totalUsed / storageLimit) * 100;
  // Label never hides real usage as "0.0%": tiny non-zero usage shows "<0.1%".
  const usagePercentLabel = usagePercent === 0 ? '0' : usagePercent < 0.1 ? '<0.1' : usagePercent.toFixed(1);
  // Bar FILL floored to 3% for any non-zero usage so a tiny amount is still
  // visible; the label keeps showing the real figure. Zero usage stays empty.
  const usageBarPercent = totalUsed > 0 ? Math.max(usagePercent, 3) : 0;

  const getProgressStatus = (percent) => {
    if (percent >= 90) return 'exception';
    if (percent >= 70) return 'active';
    return 'normal';
  };

  const topUserColumns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) => <Text strong>{index + 1}</Text>,
    },
    {
      title: 'User Name',
      key: 'name',
      render: (_, record) => {
        const name = record.name || `${record.firstName || ''} ${record.lastName || ''}`.trim();
        return (
          <div>
            <Text strong>{name || 'Unknown'}</Text>
            {record.email && (
              <>
                <br />
                <Text type="secondary" style={{ fontSize: 12 }}>{record.email}</Text>
              </>
            )}
          </div>
        );
      },
    },
    {
      title: 'Role',
      key: 'role',
      width: 140,
      render: (_, record) => {
        const roleName = record.role?.name || record.roleName || '-';
        return <Tag color="purple">{roleName}</Tag>;
      },
    },
    {
      title: 'Department',
      key: 'department',
      width: 150,
      render: (_, record) => {
        const dept = record.department?.name || record.departmentName || '-';
        return <Text>{dept}</Text>;
      },
    },
    {
      title: 'Category',
      key: 'category',
      width: 180,
      render: (_, record) => {
        // Distinct document categories the user has uploaded (or '-' if none).
        const category = record.categoryName || '-';
        return <Text ellipsis={{ tooltip: category }}>{category}</Text>;
      },
    },
    {
      title: 'Files',
      dataIndex: 'count',
      key: 'count',
      width: 100,
      align: 'center',
      sorter: (a, b) => (a.count || 0) - (b.count || 0),
      render: (count) => <Text strong>{count || 0}</Text>,
    },
    {
      title: 'Storage Used',
      dataIndex: 'used',
      key: 'used',
      width: 150,
      sorter: (a, b) => (a.used || 0) - (b.used || 0),
      defaultSortOrder: 'descend',
      render: (bytes) => (
        <Text strong style={{ color: '#1890ff' }}>{formatFileSize(bytes)}</Text>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Storage Usage"
        subtitle="Monitor storage consumption across departments and users"
        breadcrumbs={[{ label: 'Reports' }, { label: 'Storage Usage' }]}
      />

      {/* Overall Storage */}
      <Card style={{ marginBottom: 24 }}>
        <Row gutter={[24, 16]} align="middle">
          <Col xs={24} md={4} style={{ textAlign: 'center' }}>
            <DatabaseOutlined style={{ fontSize: 48, color: '#1890ff' }} />
          </Col>
          <Col xs={24} md={20}>
            <div style={{ marginBottom: 8 }}>
              <Text strong style={{ fontSize: 16 }}>Total Storage Usage</Text>
              <Text type="secondary" style={{ float: 'right', fontSize: 14 }}>
                {formatFileSize(totalUsed)} / {isUnlimited ? '∞ Unlimited' : formatFileSize(storageLimit)}
              </Text>
            </div>
            {isUnlimited ? (
              // Unlimited plans: don't show a misleading 0%/100% bar. Render a
              // small fill in green with an "∞ Unlimited" label so the user
              // immediately understands there is no quota to worry about.
              <Progress
                percent={100}
                strokeWidth={20}
                strokeColor="#52c41a"
                showInfo={true}
                format={() => `∞ Unlimited (${formatFileSize(totalUsed)} used)`}
              />
            ) : (
              <Progress
                percent={usageBarPercent}
                status={getProgressStatus(usagePercent)}
                strokeWidth={20}
                format={() => `${usagePercentLabel}%`}
              />
            )}
            {!isUnlimited && usagePercent >= 90 && (
              <Text type="danger" style={{ marginTop: 8, display: 'block' }}>
                Storage is critically high! Consider archiving or deleting unused documents.
              </Text>
            )}
          </Col>
        </Row>
      </Card>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        {/* Storage by Department */}
        <Col xs={24} md={12}>
          <Card title="Storage by Department" style={{ height: '100%' }}>
            {byDepartment.length > 0 ? (
              <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {byDepartment.map((item, index) => {
                  const maxUsed = Math.max(...byDepartment.map((d) => d.used || d.storageUsed || d.size || 0), 1);
                  const used = item.used || item.storageUsed || item.size || 0;
                  const fileCount = item.count || 0;
                  const percent = Math.round((used / maxUsed) * 100);
                  return (
                    <div key={index} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text>{item.department || item.name || 'Unassigned'}</Text>
                        <Text type="secondary">
                          {formatFileSize(used)} ({fileCount} {fileCount === 1 ? 'file' : 'files'})
                        </Text>
                      </div>
                      <Progress
                        percent={percent}
                        strokeColor="#1890ff"
                        showInfo={false}
                        size="small"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty description="No department data available." />
            )}
          </Card>
        </Col>

        {/* Storage by File Type */}
        <Col xs={24} md={12}>
          <Card title="Storage by File Type" style={{ height: '100%' }}>
            {byFileType.length > 0 ? (
              <Space wrap size={[8, 12]} style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', paddingRight: 4 }}>
                {byFileType.map((item, index) => {
                  const rawType = (item.fileType || item.type || 'other').toLowerCase();
                  // Map full MIME types to friendly short extensions
                  const MIME_LABELS = {
                    'application/pdf': 'PDF',
                    'application/msword': 'DOC',
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
                    'application/vnd.ms-excel': 'XLS',
                    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
                    'application/vnd.ms-powerpoint': 'PPT',
                    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
                    'image/jpeg': 'JPEG',
                    'image/png': 'PNG',
                    'image/gif': 'GIF',
                    'image/webp': 'WEBP',
                    'image/svg+xml': 'SVG',
                    'text/plain': 'TXT',
                    'text/csv': 'CSV',
                  };
                  const ext = MIME_LABELS[rawType] || rawType.split('/').pop().toUpperCase();
                  const colorKey = ext.toLowerCase();
                  const color = FILE_TYPE_COLORS[colorKey] || '#8c8c8c';
                  // Coerce to Number — guards against the API returning a
                  // string-encoded size, which would render incorrectly.
                  const size = Number(item.used ?? item.storageUsed ?? item.size ?? 0) || 0;
                  const count = item.count || 0;
                  return (
                    <Tag
                      key={index}
                      color={color}
                      style={{ fontSize: 14, padding: '6px 14px', marginBottom: 4 }}
                    >
                      <HddOutlined style={{ marginRight: 4 }} />
                      {ext}: {formatFileSize(size)} ({count} {count === 1 ? 'file' : 'files'})
                    </Tag>
                  );
                })}
              </Space>
            ) : (
              <Empty description="No file type data available." />
            )}
          </Card>
        </Col>
      </Row>

      {/* Top Users */}
      <Card title="Top 10 Users by Storage Used" extra={<Text type="secondary" style={{ fontSize: 12 }}>Ranked by total file size (largest first)</Text>}>
        {topUsers.length > 0 ? (
          <Table
            columns={topUserColumns}
            dataSource={topUsers}
            rowKey={(record, index) => record.id || record._id || index}
            pagination={false}
            size="middle"
            showSorterTooltip={{ target: 'sorter-icon' }}
          />
        ) : (
          <Empty description="No user data available." />
        )}
      </Card>
    </div>
  );
};

export default StorageUsage;
