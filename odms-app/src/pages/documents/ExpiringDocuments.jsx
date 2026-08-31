import { useState, useEffect, useCallback } from 'react';
import UpgradeGate from '../../components/common/UpgradeGate.jsx';
import {
  Card, Table, Tag, Space, Select, Typography, Button, Input,
  message, Alert, Progress, Tooltip, Row, Col, Statistic,
} from 'antd';
import {
  WarningOutlined, ClockCircleOutlined, FileOutlined,
  FilePdfOutlined, FileWordOutlined, FileExcelOutlined,
  FileImageOutlined, EyeOutlined, DownloadOutlined,
  ReloadOutlined, ExclamationCircleOutlined, SearchOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import documentService from '../../services/document.service.js';
import { formatFileSize, formatDate, getExpiryStatus, downloadBlob } from '../../utils/helpers.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';

const { Text } = Typography;

const fileTypeIcons = {
  'application/pdf': <FilePdfOutlined style={{ color: '#ff4d4f' }} />,
  'application/msword': <FileWordOutlined style={{ color: '#1890ff' }} />,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': <FileWordOutlined style={{ color: '#1890ff' }} />,
  'application/vnd.ms-excel': <FileExcelOutlined style={{ color: '#52c41a' }} />,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': <FileExcelOutlined style={{ color: '#52c41a' }} />,
  'image/jpeg': <FileImageOutlined style={{ color: '#faad14' }} />,
  'image/png': <FileImageOutlined style={{ color: '#faad14' }} />,
};

const ExpiringDocuments = () => {
  const [documents, setDocuments] = useState([]);
  const [allExpiringDocs, setAllExpiringDocs] = useState([]);
  // Docs with no expiry date at all. Populated on demand when the user
  // picks the "Never Expires" filter — the /documents/expiring endpoint
  // only returns docs WITH an expiryDate, so we fetch the never-expiring
  // set separately from /documents.
  const [neverExpiringDocs, setNeverExpiringDocs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [daysAhead, setDaysAhead] = useState(30);
  const [search, setSearch] = useState('');
  // Urgency filter — matches the three summary cards (Critical/Expired,
  // Warning, Safe). Null = no urgency filter applied.
  const [urgencyFilter, setUrgencyFilter] = useState(null);
  const navigate = useNavigate();
  const { selectedOrgId } = useOrgContextStore();

  // Fetches the docs to display in the table — scoped to the selected window.
  const fetchExpiring = useCallback(async () => {
    setLoading(true);
    try {
      const res = await documentService.getExpiring({ days: daysAhead });
      const data = res.data?.data || res.data || [];
      setDocuments(Array.isArray(data) ? data : []);
    } catch (error) {
      message.error('Unable to load expiring documents. Please try again.');
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }, [daysAhead, selectedOrgId]);

  // Fetches the full universe of expiring docs for the summary cards —
  // independent of the window filter, so card counts stay constant.
  const fetchAllForStats = useCallback(async () => {
    try {
      const res = await documentService.getExpiring({ days: 36500 });
      const data = res.data?.data || res.data || [];
      setAllExpiringDocs(Array.isArray(data) ? data : []);
    } catch {
      setAllExpiringDocs([]);
    }
  }, [selectedOrgId]);

  // Docs with no expiryDate — used by the "Never Expires" filter option.
  // Fetched once on mount (a big limit is fine; these are lightweight rows
  // and the client filters to expiryDate===null after fetch).
  const fetchNeverExpiring = useCallback(async () => {
    try {
      const res = await documentService.getAll({ limit: 10000 });
      const raw = res.data?.data || res.data || {};
      const list = Array.isArray(raw) ? raw : (raw.data || raw.documents || []);
      const noExpiry = (Array.isArray(list) ? list : []).filter(
        (d) => !d.expiryDate,
      );
      setNeverExpiringDocs(noExpiry);
    } catch {
      setNeverExpiringDocs([]);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    fetchExpiring();
  }, [fetchExpiring]);

  useEffect(() => {
    fetchAllForStats();
  }, [fetchAllForStats]);

  useEffect(() => {
    fetchNeverExpiring();
  }, [fetchNeverExpiring]);

  const handleDownload = async (id, title, fileType) => {
    try {
      const res = await documentService.download(id);
      downloadBlob(res, title, fileType);
    } catch (error) {
      message.error('Unable to download document. Please try again.');
    }
  };

  // Apply the urgency dropdown first, then the search term. "critical" covers
  // both `expired` and `critical` (red) so it lines up with the
  // Critical/Expired summary card the user sees above.
  //
  // When a status is picked, source from the full expiry universe instead of
  // the window-scoped list — otherwise picking "Safe (30+ days)" while the
  // window is 30 days would always return nothing. The "Show within" window
  // still applies when no status filter is set.
  const urgencyFiltered =
    urgencyFilter === 'never'
      ? // "Never Expires" pulls from a separate list (docs without an
        // expiryDate) — the expiry-scoped endpoint doesn't return them.
        neverExpiringDocs
      : urgencyFilter
        ? allExpiringDocs.filter((d) => {
            const info = getExpiryStatus(d.expiryDate);
            if (!info) return false;
            if (urgencyFilter === 'critical') {
              return info.status === 'critical' || info.status === 'expired';
            }
            return info.status === urgencyFilter;
          })
        : documents;

  // Filter documents by search term across all visible columns. Match at word
  // boundaries (not a loose substring) so e.g. "HR" matches the "HR" department
  // but NOT the "hr" buried inside an uploader name like "Shreyash" — that
  // buried match previously made every Shreyash-uploaded row match "HR", so the
  // search looked like it ignored the department. Terms starting with a non-word
  // character fall back to a plain substring test so symbols still search as typed.
  const searchTerm = search.trim();
  let matchesSearch = null;
  if (searchTerm) {
    if (/^\w/.test(searchTerm)) {
      const escaped = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordStart = new RegExp(`\\b${escaped}`, 'i');
      matchesSearch = (haystack) => wordStart.test(haystack);
    } else {
      const lower = searchTerm.toLowerCase();
      matchesSearch = (haystack) => haystack.toLowerCase().includes(lower);
    }
  }

  const matchedDocuments = matchesSearch
    ? urgencyFiltered.filter((d) => {
        const info = getExpiryStatus(d.expiryDate);
        const daysLeft = info ? (info.daysLeft < 0 ? `${Math.abs(info.daysLeft)}d overdue` : `${info.daysLeft}d left`) : '';
        const haystack = [
          d.title,
          d.department?.name,
          d.category?.name,
          d.uploader ? `${d.uploader.firstName} ${d.uploader.lastName}` : '',
          d.expiryDate ? formatDate(d.expiryDate) : '',
          formatFileSize(d.fileSize),
          daysLeft,
        ].filter(Boolean).join(' ');
        return matchesSearch(haystack);
      })
    : urgencyFiltered;

  // Always present nearest-expiry first; for ties, sort by title A→Z so the
  // sequence is deterministic instead of relying on backend insertion order.
  const filteredDocuments = [...matchedDocuments].sort((a, b) => {
    const expiryDiff = new Date(a.expiryDate) - new Date(b.expiryDate);
    if (expiryDiff !== 0) return expiryDiff;
    return (a.title || '').localeCompare(b.title || '');
  });

  // Compute urgency stats — always from the full set so the cards stay constant
  // regardless of the "Show documents expiring within" filter.
  const criticalCount = allExpiringDocs.filter((d) => {
    const info = getExpiryStatus(d.expiryDate);
    return info && (info.status === 'critical' || info.status === 'expired');
  }).length;

  const warningCount = allExpiringDocs.filter((d) => {
    const info = getExpiryStatus(d.expiryDate);
    return info && info.status === 'warning';
  }).length;

  const safeCount = allExpiringDocs.filter((d) => {
    const info = getExpiryStatus(d.expiryDate);
    return info && info.status === 'safe';
  }).length;

  const columns = [
    {
      title: 'Document Name',
      key: 'title',
      sorter: (a, b) => (a.title || '').localeCompare(b.title || ''),
      render: (_, record) => (
        <Space>
          {fileTypeIcons[record.fileType] || <FileOutlined />}
          <div>
            <Text
              strong
              style={{ cursor: 'pointer', color: '#1890ff' }}
              onClick={() => navigate(`/documents/${record.id}`)}
            >
              {record.title}
            </Text>
            {record.category && (
              <>
                <br />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {record.category.name}
                </Text>
              </>
            )}
          </div>
        </Space>
      ),
    },
    {
      title: 'Expiry Date',
      dataIndex: 'expiryDate',
      key: 'expiryDate',
      width: 150,
      sorter: (a, b) => new Date(a.expiryDate) - new Date(b.expiryDate),
      defaultSortOrder: 'ascend',
      render: (date) => {
        const info = getExpiryStatus(date);
        if (!info) return '-';
        return (
          <Text style={{ color: info.color, fontWeight: 600 }}>
            {formatDate(date)}
          </Text>
        );
      },
    },
    {
      title: 'Days Left',
      key: 'daysLeft',
      width: 130,
      render: (_, record) => {
        const info = getExpiryStatus(record.expiryDate);
        if (!info) return '-';

        let icon = <ClockCircleOutlined />;
        if (info.status === 'critical' || info.status === 'expired') {
          icon = <ExclamationCircleOutlined />;
        } else if (info.status === 'warning') {
          icon = <WarningOutlined />;
        }

        return (
          <Tag
            color={info.color}
            icon={icon}
            style={{ fontSize: 13, padding: '2px 10px' }}
          >
            {info.daysLeft < 0 ? `${Math.abs(info.daysLeft)}d overdue` : `${info.daysLeft}d left`}
          </Tag>
        );
      },
    },
    {
      title: 'Urgency',
      key: 'urgency',
      width: 120,
      render: (_, record) => {
        const info = getExpiryStatus(record.expiryDate);
        if (!info) return '-';

        // Map days-left to a distinct fill %, colour, and label so every
        // urgency band is visually unique. Earlier the expired and "<=7 days"
        // buckets both rendered as a full red bar, which is what the tester
        // saw as "every row looks the same".
        const days = info.daysLeft;
        let percent;
        let strokeColor;
        let band;
        let dayPhrase;
        let status = 'normal';
        if (days < 0) {
          percent = 100;
          strokeColor = '#a8071a';
          band = 'Critical — Expired';
          dayPhrase = `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
          status = 'exception';
        } else if (days <= 3) {
          percent = 90;
          strokeColor = '#ff4d4f';
          band = 'Critical';
          dayPhrase = days === 0 ? 'Expires today' : `${days} day${days === 1 ? '' : 's'} left`;
          status = 'exception';
        } else if (days <= 7) {
          percent = 75;
          strokeColor = '#ff7a45';
          band = 'High';
          dayPhrase = `${days} days left`;
        } else if (days <= 14) {
          percent = 60;
          strokeColor = '#faad14';
          band = 'Medium-High';
          dayPhrase = `${days} days left`;
        } else if (days <= 30) {
          percent = 40;
          strokeColor = '#fadb14';
          band = 'Medium';
          dayPhrase = `${days} days left`;
        } else {
          percent = 20;
          strokeColor = '#52c41a';
          band = 'Low';
          dayPhrase = `${days} days left`;
        }

        // Multi-line tooltip: urgency band + actual phrase + expiry date, so
        // hovering the bar tells the user everything they need without
        // scanning the Expiry Date / Days Left columns.
        const tooltipContent = (
          <div style={{ lineHeight: 1.5 }}>
            <div><strong>{band}</strong></div>
            <div>{dayPhrase}</div>
            <div style={{ opacity: 0.85, fontSize: 12 }}>
              Expires: {formatDate(record.expiryDate)}
            </div>
          </div>
        );

        return (
          <Tooltip title={tooltipContent}>
            <Progress
              percent={percent}
              size="small"
              status={status}
              showInfo={false}
              strokeColor={strokeColor}
            />
          </Tooltip>
        );
      },
    },
    {
      title: 'Size',
      dataIndex: 'fileSize',
      key: 'fileSize',
      width: 100,
      sorter: (a, b) => (Number(a.fileSize) || 0) - (Number(b.fileSize) || 0),
      render: (size) => formatFileSize(size),
    },
    {
      title: 'Department',
      key: 'department',
      width: 130,
      sorter: (a, b) => (a.department?.name || '').localeCompare(b.department?.name || ''),
      render: (_, record) => record.department?.name || '-',
    },
    {
      title: 'Uploaded By',
      key: 'uploader',
      width: 150,
      sorter: (a, b) => {
        const nameA = a.uploader ? `${a.uploader.firstName} ${a.uploader.lastName}` : '';
        const nameB = b.uploader ? `${b.uploader.firstName} ${b.uploader.lastName}` : '';
        return nameA.localeCompare(nameB);
      },
      render: (_, record) =>
        record.uploader ? `${record.uploader.firstName} ${record.uploader.lastName}` : '-',
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 100,
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="View">
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined style={{ color: '#1890ff' }} />}
              onClick={() => navigate(`/documents/${record.id}`)}
            />
          </Tooltip>
          <Tooltip title="Download">
            <Button
              type="text"
              size="small"
              icon={<DownloadOutlined style={{ color: '#52c41a' }} />}
              onClick={() => handleDownload(record.id, record.title, record.fileType)}
            />
          </Tooltip>
        </Space>
      ),
    },
  ];

  return (
    <UpgradeGate feature="expiry_tracking" mode="page">
    <div>
      <PageHeader
        title="Expiring Documents"
        subtitle="Documents approaching or past their expiry date"
        breadcrumbs={[
          // "Documents" is a non-clickable section label (no `link`) — consistent
          // with the Administration/Reports/E-Signatures section crumbs.
          { label: 'Documents' },
          { label: 'Expiring Soon' },
        ]}
      />

      {/* Summary Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title="Critical/Expired"
              value={criticalCount}
              prefix={<ExclamationCircleOutlined style={{ color: '#ff4d4f', marginRight: 8 }} />}
              valueStyle={{ color: '#ff4d4f' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title="Warning"
              value={warningCount}
              prefix={<WarningOutlined style={{ color: '#faad14', marginRight: 8 }} />}
              valueStyle={{ color: '#faad14' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={8}>
          <Card size="small">
            <Statistic
              title="Safe (30+ days)"
              value={safeCount}
              prefix={<CheckCircleOutlined style={{ color: '#52c41a', marginRight: 8 }} />}
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
      </Row>

      {criticalCount > 0 && (
        <Alert
          message={`${criticalCount} document${criticalCount !== 1 ? 's' : ''} require${criticalCount === 1 ? 's' : ''} immediate attention!`}
          description="These documents have expired or will expire within 7 days. Please renew or take action."
          type="error"
          showIcon
          style={{ marginBottom: 16 }}
        />
      )}

      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by name, department, or date..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 400 }}
                allowClear
              />
              <Text strong>Show documents expiring within:</Text>
              <Select value={daysAhead} onChange={setDaysAhead} style={{ width: 150 }}>
                <Select.Option value={7}>7 days</Select.Option>
                <Select.Option value={14}>14 days</Select.Option>
                <Select.Option value={30}>30 days</Select.Option>
                <Select.Option value={60}>60 days</Select.Option>
                <Select.Option value={90}>90 days</Select.Option>
              </Select>
              <Select
                placeholder="Status"
                value={urgencyFilter || undefined}
                onChange={(val) => setUrgencyFilter(val || null)}
                style={{ width: 200 }}
                allowClear
                options={[
                  { value: 'critical', label: 'Critical / Expired' },
                  { value: 'warning', label: 'Warning' },
                  { value: 'safe', label: 'Safe (30+ days)' },
                  { value: 'never', label: 'Never Expires' },
                ]}
              />
            </Space>
          </Col>
          <Col>
            <Button icon={<ReloadOutlined />} onClick={() => { setSearch(''); setDaysAhead(30); setUrgencyFilter(null); fetchExpiring(); fetchAllForStats(); fetchNeverExpiring(); }}>
              Refresh
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={filteredDocuments}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          pagination={{
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} expiring documents`,
          }}
          scroll={{ x: 900 }}
          locale={{
            emptyText: search.trim()
              ? 'No documents match your search.'
              : urgencyFilter === 'never'
                ? 'No documents without an expiry date. All your documents have an expiry set.'
                : 'No expiring documents found in this time range.',
          }}
        />
      </Card>
    </div>
    </UpgradeGate>
  );
};

export default ExpiringDocuments;
