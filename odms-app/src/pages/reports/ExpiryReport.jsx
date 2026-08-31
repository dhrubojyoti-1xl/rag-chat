import { useState, useEffect, useMemo } from 'react';
import {
  Card, Row, Col, Statistic, Table, Tag, Typography,
  Spin, message, Empty, Tooltip, Input, Select, Space,
} from 'antd';
import {
  WarningOutlined, ClockCircleOutlined, CheckCircleOutlined,
  ExclamationCircleOutlined, CalendarOutlined, InfoCircleOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import reportService from '../../services/report.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { formatDate } from '../../utils/helpers.js';
import dayjs from 'dayjs';

const { Text } = Typography;

// Calendar-day expiry classification, computed in the viewer's local time so
// this report agrees with the Expiring Documents page and the dashboards (which
// use getExpiryStatus() with the exact same day math). Whole calendar days:
// a document whose expiry date is "Jul 17" is 1 day overdue on Jul 18 — NOT
// "expires today" (the old ceil-of-timestamps math rounded a just-past expiry
// up to 0 and left it out of the Expired count). The four buckets line up 1:1
// with the summary cards, so the cards, the status filter, and the per-row
// badge all derive from this one function and can never disagree.
//   expired           → expiry date is before today
//   expiringThisWeek  → today through the next 7 days
//   expiringThisMonth → 8+ days out but still within the current calendar month
//   upToDate          → beyond the current calendar month ("Safe")
const classifyExpiry = (expiryDate) => {
  if (!expiryDate) return { daysLeft: null, bucket: null };
  const today = dayjs().startOf('day');
  const expiry = dayjs(expiryDate).startOf('day');
  const daysLeft = expiry.diff(today, 'day');
  let bucket;
  if (daysLeft < 0) bucket = 'expired';
  else if (daysLeft <= 7) bucket = 'expiringThisWeek';
  else if (expiry.isSame(today, 'month')) bucket = 'expiringThisMonth';
  else bucket = 'upToDate';
  return { daysLeft, bucket };
};

const ExpiryReport = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  // statusFilter values: 'all' | 'expired' | 'thisWeek' | 'thisMonth' | 'safe'
  const [statusFilter, setStatusFilter] = useState('all');
  // Controlled pagination so the Sr. No. column can number rows continuously.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: 20 });
  const { selectedOrgId } = useOrgContextStore();

  const fetchReport = async () => {
    setLoading(true);
    try {
      const res = await reportService.getExpiryReport();
      const data = res.data?.data?.report || res.data?.data || {};
      setReport(data);
    } catch (error) {
      message.error('Unable to load expiry report. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [selectedOrgId]);

  // ⚠️ Hooks must be called unconditionally and in the same order on every
  // render — keep `useMemo` ABOVE any early returns (the `if (loading)` block
  // below). Moving this under the early return causes a React hooks-count
  // mismatch and crashes the page via the ErrorBoundary.
  const documents = report?.documents || [];

  // Card counts are derived from the same calendar-day classification as the
  // status filter and the per-row badge, so all three always agree (and match
  // the Expiring Documents page). Counted over the full set the endpoint
  // returns — independent of the search box and table pagination.
  const counts = useMemo(() => {
    const c = { expired: 0, expiringThisWeek: 0, expiringThisMonth: 0, upToDate: 0 };
    documents.forEach((doc) => {
      const { bucket } = classifyExpiry(doc.expiryDate);
      if (bucket) c[bucket] += 1;
    });
    return c;
  }, [documents]);

  // Filter + search the document list locally (the report endpoint returns
  // the full set, so this keeps the UX snappy without extra API calls)
  const filteredDocuments = useMemo(() => {
    const term = search.trim();
    // Build a word-boundary matcher for the search term. Matching at word
    // starts (not a loose substring) means "HR" matches the "HR" department
    // but NOT the "hr" buried inside an uploader name like "Shreyash" — that
    // buried match previously made every row match "HR", so the search looked
    // like it did nothing. A term starting with a non-word character falls
    // back to a plain substring test so symbols still search as typed.
    let matchesTerm = null;
    if (term) {
      if (/^\w/.test(term)) {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const wordStart = new RegExp(`\\b${escaped}`, 'i');
        matchesTerm = (haystack) => wordStart.test(haystack);
      } else {
        const lower = term.toLowerCase();
        matchesTerm = (haystack) => haystack.toLowerCase().includes(lower);
      }
    }

    return documents.filter((doc) => {
      // Text search across title, department, category, uploader
      if (matchesTerm) {
        const haystack = [
          doc.title,
          doc.department?.name || doc.department,
          doc.category?.name || doc.category,
          doc.uploadedBy,
        ].filter(Boolean).join(' ');
        if (!matchesTerm(haystack)) return false;
      }

      // Status filter — key off the same calendar-day bucket the count cards
      // use, so the filtered rows always match the card totals above.
      if (statusFilter !== 'all') {
        const wanted = {
          expired: 'expired',
          thisWeek: 'expiringThisWeek',
          thisMonth: 'expiringThisMonth',
          safe: 'upToDate',
        }[statusFilter];
        if (classifyExpiry(doc.expiryDate).bucket !== wanted) return false;
      }
      return true;
    });
  }, [documents, search, statusFilter]);

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Expiry Report"
          subtitle="Overview of document expiration and renewal status"
          breadcrumbs={[{ label: 'Reports' }, { label: 'Expiry Report' }]}
        />
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) =>
        (tablePage.current - 1) * tablePage.pageSize + index + 1,
    },
    {
      title: 'Title',
      dataIndex: 'title',
      key: 'title',
      ellipsis: true,
      render: (title) => <Text strong>{title || '-'}</Text>,
    },
    {
      title: 'Department',
      key: 'department',
      width: 140,
      render: (_, record) => record.department?.name || record.department || '-',
    },
    {
      title: 'Category',
      key: 'category',
      width: 140,
      render: (_, record) => record.category?.name || record.category || '-',
    },
    {
      title: 'Expiry Date',
      dataIndex: 'expiryDate',
      key: 'expiryDate',
      width: 140,
      sorter: (a, b) => new Date(a.expiryDate) - new Date(b.expiryDate),
      render: (date) => (date ? formatDate(date) : '-'),
    },
    {
      title: 'Days Until Expiry',
      key: 'daysUntilExpiry',
      width: 150,
      sorter: (a, b) => {
        const daysA = classifyExpiry(a.expiryDate).daysLeft ?? Infinity;
        const daysB = classifyExpiry(b.expiryDate).daysLeft ?? Infinity;
        return daysA - daysB;
      },
      render: (_, record) => {
        const days = classifyExpiry(record.expiryDate).daysLeft;
        if (days === null) return '-';

        let color = '#52c41a';
        let label = `${days} ${days === 1 ? 'day' : 'days'}`;

        if (days < 0) {
          color = '#ff4d4f';
          const absDays = Math.abs(days);
          label = `${absDays} ${absDays === 1 ? 'day' : 'days'} overdue`;
        } else if (days === 0) {
          color = '#ff4d4f';
          label = 'Expires today';
        } else if (days <= 7) {
          color = '#ff7a45';
        } else if (days <= 30) {
          color = '#faad14';
        }

        return (
          <Tag color={color} style={{ fontWeight: 600 }}>
            {label}
          </Tag>
        );
      },
    },
    {
      title: 'Renewable',
      key: 'isRenewable',
      width: 120,
      // Column filter (funnel icon in the header) so the list can be narrowed
      // to renewable / non-renewable documents. Single-select — a document is
      // either renewable or not. `isRenewable` may be undefined on older docs,
      // so coerce to a boolean before comparing.
      filters: [
        { text: 'Yes', value: true },
        { text: 'No', value: false },
      ],
      filterMultiple: false,
      onFilter: (value, record) => Boolean(record.isRenewable) === value,
      render: (_, record) => (
        <Tag color={record.isRenewable ? 'green' : 'default'}>
          {record.isRenewable ? 'Yes' : 'No'}
        </Tag>
      ),
    },
    {
      title: 'Uploaded By',
      key: 'uploadedBy',
      width: 150,
      render: (_, record) => {
        const user = record.uploader || record.uploadedBy;
        if (!user) return '-';
        if (typeof user === 'string') return user;
        return `${user.firstName || ''} ${user.lastName || ''}`.trim() || '-';
      },
    },  ];

  return (
    <div>
      <PageHeader
        title="Expiry Report"
        subtitle="Overview of document expiration and renewal status"
        breadcrumbs={[{ label: 'Reports' }, { label: 'Expiry Report' }]}
      />

      {/* Summary Cards — counts are mutually exclusive, no overlapping */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} md={6}>
          <Card style={{ borderTop: '3px solid #ff4d4f' }}>
            <Statistic
              title="Total Expired"
              value={counts.expired}
              prefix={<ExclamationCircleOutlined style={{ marginRight: 8 }} />}
              valueStyle={{ color: '#ff4d4f' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>Before today</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card style={{ borderTop: '3px solid #ff7a45' }}>
            <Statistic
              title="Expiring This Week"
              value={counts.expiringThisWeek}
              prefix={<WarningOutlined style={{ marginRight: 8 }} />}
              valueStyle={{ color: '#ff7a45' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>Next 7 days</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card style={{ borderTop: '3px solid #faad14' }}>
            <Statistic
              title="Expiring This Month"
              value={counts.expiringThisMonth}
              prefix={<ClockCircleOutlined style={{ marginRight: 8 }} />}
              valueStyle={{ color: '#faad14' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>After 7 days till month end</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card style={{ borderTop: '3px solid #52c41a' }}>
            <Statistic
              title={
                <span>
                  Safe (30+ days){' '}
                  <Tooltip title="Documents that have an expiry date but are NOT expired and NOT expiring within the next 30 days. These documents don't need attention right now.">
                    <InfoCircleOutlined style={{ color: '#bfbfbf', fontSize: 13, cursor: 'pointer' }} />
                  </Tooltip>
                </span>
              }
              value={counts.upToDate}
              prefix={<CheckCircleOutlined style={{ marginRight: 8 }} />}
              valueStyle={{ color: '#52c41a' }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>Beyond this month</Text>
          </Card>
        </Col>
      </Row>

      {/* Documents Table */}
      <Card title="Document Expiry Details">
        {/* Search + filter controls */}
        <Row gutter={[12, 12]} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space wrap>
              <Input
                placeholder="Search by title, department, or category..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ width: 320 }}
                allowClear
              />
              <Select
                placeholder="Filter by Status"
                value={statusFilter}
                onChange={setStatusFilter}
                style={{ width: 200 }}
                options={[
                  { value: 'all', label: 'All Documents' },
                  { value: 'expired', label: 'Expired' },
                  { value: 'thisWeek', label: 'Expiring This Week' },
                  { value: 'thisMonth', label: 'Expiring This Month' },
                  { value: 'safe', label: 'Safe (30+ days)' },
                ]}
              />
            </Space>
          </Col>
        </Row>

        {documents.length > 0 ? (
          <Table
            columns={columns}
            dataSource={filteredDocuments}
            rowKey={(record) => record.id || record._id || Math.random()}
            showSorterTooltip={{ target: 'sorter-icon' }}
            onChange={(_pagination, _filters, _sorter, extra) => {
              // Applying the Renewable column filter can shrink the result set;
              // jump back to page 1 so the controlled `current` never points
              // past the last available page (which would show an empty table).
              if (extra.action === 'filter') {
                setTablePage((prev) => ({ ...prev, current: 1 }));
              }
            }}
            locale={{
              emptyText: (
                <Empty
                  description={
                    search || statusFilter !== 'all'
                      ? `No results matching your filters.`
                      : 'No expiry data available.'
                  }
                />
              ),
            }}
            pagination={{
              current: tablePage.current,
              pageSize: tablePage.pageSize,
              onChange: (current, pageSize) => setTablePage({ current, pageSize }),
              showSizeChanger: { showSearch: false },
              showTotal: (total) => `Total ${total} documents`,
            }}
            scroll={{ x: 1000 }}
          />
        ) : (
          <Empty description="No expiry data available." />
        )}
      </Card>
    </div>
  );
};

export default ExpiryReport;
