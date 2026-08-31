import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Statistic, Progress, Tag, Table, Typography,
  Spin, message, Space, Empty, Select, Button, Tooltip,
} from 'antd';
import {
  FileOutlined, CheckCircleOutlined,
  ClockCircleOutlined, ReloadOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import reportService from '../../services/report.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';

const { Title, Text } = Typography;

const STATUS_COLORS = {
  active: '#52c41a',
  expired: '#ff4d4f',
  archived: '#8c8c8c',
  deleted: '#8c8c8c',
};

// The backend stores soft-deleted documents with status 'archived', but the
// entire user-facing flow calls this action "Delete" (button + success toast,
// no "Archive" feature exists). Map the internal status to the user's term so
// reports stay consistent with what users actually do.
const STATUS_LABELS = {
  active: 'Active',
  archived: 'Deleted',
  deleted: 'Deleted',
  expired: 'Expired',
};

const DocumentUsageReport = () => {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  // Upload-trend filter. Defaults to the current calendar year + "All months",
  // so the trend table shows Jan–Dec of this year out of the box. Picking a
  // specific month narrows the trend to that single bucket. Only the trend
  // section uses these; the rest of the report is unaffected.
  const [filterYear, setFilterYear] = useState(new Date().getFullYear());
  const [filterMonth, setFilterMonth] = useState(null); // null = "All months"
  const { selectedOrgId } = useOrgContextStore();

  const fetchReport = async () => {
    setLoading(true);
    try {
      const params = { year: filterYear };
      if (filterMonth) params.month = filterMonth;
      const res = await reportService.getDocumentUsage(params);
      const data = res.data?.data?.report || res.data?.data || {};
      setReport(data);
    } catch (error) {
      message.error('Unable to load document usage report. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [selectedOrgId, filterYear, filterMonth]);

  // Year list: ten years back through five years forward, so testers can
  // browse historical data AND check future months as the defect requested.
  const currentYear = new Date().getFullYear();
  const yearOptions = [];
  for (let y = currentYear + 5; y >= currentYear - 10; y--) {
    yearOptions.push({ value: y, label: String(y) });
  }
  const monthOptions = [
    { value: null, label: 'All months' },
    { value: 1, label: 'January' },
    { value: 2, label: 'February' },
    { value: 3, label: 'March' },
    { value: 4, label: 'April' },
    { value: 5, label: 'May' },
    { value: 6, label: 'June' },
    { value: 7, label: 'July' },
    { value: 8, label: 'August' },
    { value: 9, label: 'September' },
    { value: 10, label: 'October' },
    { value: 11, label: 'November' },
    { value: 12, label: 'December' },
  ];

  // Whether the Upload Trend filter differs from its default view (current
  // year, all months). Used to give the Reset control an "active" cue so users
  // can see at a glance that a filter is applied.
  const isTrendFiltered = filterMonth !== null || filterYear !== currentYear;

  // Clear the Upload Trend month/year filter and return to the default view.
  // Previously there was no way to undo an applied filter short of manually
  // re-selecting "All months" and the current year.
  const handleResetTrendFilter = () => {
    setFilterMonth(null);
    setFilterYear(currentYear);
  };

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Document Usage Report"
          subtitle="Analyse document upload, download, and view patterns"
          breadcrumbs={[{ label: 'Reports' }, { label: 'Document Usage' }]}
        />
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  const totalDocuments = report?.totalDocuments || 0;
  const activeDocuments = report?.activeDocuments || 0;
  const expiredDocuments = report?.expiredDocuments || 0;
  const byStatus = report?.byStatus || [];
  const byDepartment = report?.byDepartment || [];
  const byCategory = report?.byCategory || [];
  const uploadTrend = report?.uploadTrend || [];

  const trendColumns = [
    {
      title: 'Month',
      dataIndex: 'month',
      key: 'month',
    },
    {
      title: 'Uploads',
      dataIndex: 'count',
      key: 'count',
      render: (count) => <Text strong>{count}</Text>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Document Usage Report"
        subtitle="Analyse document upload, download, and view patterns"
        breadcrumbs={[{ label: 'Reports' }, { label: 'Document Usage' }]}
      />

      {/* Summary Stats — soft-deleted (archived) documents are intentionally
          excluded from this report, so there is no "Deleted" card and Total
          counts only the live library (Active + Expired). */}
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12} md={8}>
          <Card>
            <Statistic
              title="Total Documents"
              value={totalDocuments}
              prefix={<FileOutlined />}
              valueStyle={{ color: '#1890ff' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={8}>
          <Card>
            <Statistic
              title="Active"
              value={activeDocuments}
              prefix={<CheckCircleOutlined />}
              valueStyle={{ color: '#52c41a' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={8}>
          <Card>
            <Statistic
              title="Expired"
              value={expiredDocuments}
              prefix={<ClockCircleOutlined />}
              valueStyle={{ color: '#ff4d4f' }}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        {/* Documents by Status */}
        <Col xs={24} md={12}>
          <Card title="Documents by Status" style={{ height: '100%' }}>
            {byStatus.length > 0 ? (
              <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {byStatus.map((item, index) => {
                  const percent = totalDocuments > 0
                    ? Math.round((item.count / totalDocuments) * 100)
                    : 0;
                  return (
                    <div key={index} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <Text>{STATUS_LABELS[item.status] || (item.status ? item.status.charAt(0).toUpperCase() + item.status.slice(1) : 'Unknown')}</Text>
                        <Text type="secondary">{item.count} documents</Text>
                      </div>
                      <Progress
                        percent={percent}
                        strokeColor={STATUS_COLORS[item.status] || '#1890ff'}
                        showInfo={true}
                        size="small"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty description="No data available." />
            )}
          </Card>
        </Col>

        {/* Documents by Department */}
        <Col xs={24} md={12}>
          <Card title="Documents by Department" style={{ height: '100%' }}>
            {byDepartment.length > 0 ? (
              <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {byDepartment.map((item, index) => {
                  const maxCount = Math.max(...byDepartment.map((d) => d.count), 1);
                  const percent = Math.round((item.count / maxCount) * 100);
                  return (
                    <div key={index} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <Text>{item.department || item.name || 'Unassigned'}</Text>
                        <Text type="secondary">{item.count} documents</Text>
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
              <Empty description="No data available." />
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        {/* Documents by Category */}
        <Col xs={24} md={12}>
          <Card title="Documents by Category" style={{ height: '100%' }}>
            {byCategory.length > 0 ? (
              <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {byCategory.map((item, index) => {
                  const categoryColors = ['#1890ff', '#52c41a', '#fa8c16', '#722ed1', '#13c2c2', '#eb2f96', '#f5222d', '#faad14', '#a0d911', '#2f54eb'];
                  const color = categoryColors[index % categoryColors.length];
                  const maxCount = Math.max(...byCategory.map((c) => c.count), 1);
                  const percent = Math.round((item.count / maxCount) * 100);
                  return (
                    <div key={index} style={{ marginBottom: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <Text>{item.category || item.name || 'Uncategorized'}</Text>
                        <Text type="secondary">{item.count} documents</Text>
                      </div>
                      <Progress
                        percent={percent}
                        strokeColor={color}
                        showInfo={false}
                        size="small"
                      />
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty description="No data available." />
            )}
          </Card>
        </Col>

        {/* Upload Trend */}
        <Col xs={24} md={12}>
          <Card
            title="Upload Trend"
            style={{ height: '100%' }}
            extra={
              <Space size={8} wrap>
                <Select
                  value={filterMonth}
                  onChange={setFilterMonth}
                  size="small"
                  style={{ width: 130 }}
                  options={monthOptions}
                />
                <Select
                  value={filterYear}
                  onChange={setFilterYear}
                  size="small"
                  style={{ width: 100 }}
                  options={yearOptions}
                  showSearch
                  optionFilterProp="label"
                />
                <Tooltip
                  title={
                    isTrendFiltered
                      ? 'Clear filter — back to all months, current year'
                      : 'Showing the default view (all months, current year)'
                  }
                >
                  <Button
                    size="small"
                    icon={<ReloadOutlined />}
                    onClick={handleResetTrendFilter}
                    type={isTrendFiltered ? 'primary' : 'default'}
                    ghost={isTrendFiltered}
                  >
                    Reset
                  </Button>
                </Tooltip>
              </Space>
            }
          >
            {uploadTrend.length > 0 ? (
              <div style={{ maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
              <Table
                columns={trendColumns}
                dataSource={uploadTrend}
                rowKey={(record, index) => record.month || index}
                pagination={false}
                size="small"
                showSorterTooltip={{ target: 'sorter-icon' }}
              />
              </div>
            ) : (
              <Empty description="No trend data available." />
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default DocumentUsageReport;
