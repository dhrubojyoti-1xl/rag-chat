import { useState, useEffect, useCallback } from 'react';
import {
  Card, Row, Col, Statistic, Table, Tag, Input, Select, DatePicker, Button,
  Space, Typography, message,
} from 'antd';
import {
  FileTextOutlined, CheckCircleOutlined, DollarOutlined, DownloadOutlined,
  SearchOutlined, ReloadOutlined, ClearOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';
import InvoiceReceiptModal, { money } from '../../components/billing/InvoiceReceiptModal.jsx';

const { Text } = Typography;

const PROVIDER_LABEL = { razorpay: 'Razorpay', stripe: 'Stripe', manual: 'Direct (Manual)', demo: 'Demo (Simulated)' };
const STATUS_COLOR = { paid: 'green', refunded: 'orange', failed: 'red' };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

const Invoices = () => {
  const [data, setData] = useState({ invoices: [], pagination: { page: 1, limit: 25, total: 0 }, summary: null });
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [exporting, setExporting] = useState(false);

  const [filters, setFilters] = useState({
    search: '', provider: '', status: '', from: null, to: null,
  });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const params = useCallback(() => ({
    page, limit: pageSize,
    search: filters.search || undefined,
    provider: filters.provider || undefined,
    status: filters.status || undefined,
    from: filters.from ? filters.from.format('YYYY-MM-DD') : undefined,
    to: filters.to ? filters.to.format('YYYY-MM-DD') : undefined,
  }), [page, pageSize, filters]);

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await superadminService.getInvoices(params());
      setData(res.data?.data || { invoices: [], pagination: {}, summary: null });
    } catch (error) {
      message.error(getErrorMessage(error, 'Unable to load invoices.'));
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const handleExport = async () => {
    setExporting(true);
    try {
      // Pass the viewer's timezone so exported dates render in local time and
      // in the same format as the on-screen table (not raw UTC ISO strings).
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await superadminService.exportInvoices({ ...params(), tz });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'invoices.csv';
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      message.error(getErrorMessage(error, 'Export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const setFilter = (patch) => { setPage(1); setFilters((f) => ({ ...f, ...patch })); };

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(
    filters.search || filters.provider || filters.status || filters.from || filters.to
  );

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setPage(1);
    setFilters({ search: '', provider: '', status: '', from: null, to: null });
  };

  const summary = data.summary || { total: 0, paid: 0, totalPaidByCurrency: [] };
  const totalPaidLabel = summary.totalPaidByCurrency?.length
    ? summary.totalPaidByCurrency.map((c) => money(c.amount, c.currency)).join('  ·  ')
    : money(0, 'USD');

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) => (
        <Text strong>{(page - 1) * pageSize + index + 1}</Text>
      ),
    },
    {
      title: 'Invoice #', dataIndex: 'invoiceNumber', key: 'invoiceNumber', width: 190,
      render: (v) => <Text strong style={{ color: '#1890ff', fontFamily: 'monospace', fontSize: 12 }}>{v}</Text>,
    },
    {
      title: 'Date', dataIndex: 'createdAt', key: 'createdAt', width: 190,
      render: (v) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(v)}</span>,
    },
    {
      title: 'Organisation', dataIndex: 'orgName', key: 'orgName',
      render: (v) => <Text strong>{v}</Text>,
    },
    {
      title: 'Plan', key: 'plan',
      render: (_, r) => (
        <div>
          <div>{cap(r.planName || r.plan)}</div>
          {r.periodStart && (
            <Text type="secondary" style={{ fontSize: 11 }}>
              {formatDateTime(r.periodStart)} → {formatDateTime(r.periodEnd)}
            </Text>
          )}
        </div>
      ),
    },
    {
      title: 'Provider', dataIndex: 'provider', key: 'provider', width: 150,
      render: (v) => PROVIDER_LABEL[v] || v,
    },
    {
      title: 'Amount', key: 'amount', width: 110, align: 'right',
      render: (_, r) => <Text strong>{money(r.amount, r.currency)}</Text>,
    },
    {
      title: 'Status', dataIndex: 'status', key: 'status', width: 100,
      render: (v) => <Tag color={STATUS_COLOR[v] || 'default'}>{cap(v)}</Tag>,
    },
    {
      title: 'Receipt', key: 'receipt', width: 90,
      render: (_, r) => <Button type="link" size="small" onClick={() => setReceipt(r)}>View</Button>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Invoices"
        subtitle="All subscription invoices across every organisation"
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Invoices' }]}
        extra={<Button icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>Export CSV</Button>}
      />

      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        <Col xs={24} sm={8}>
          {/* Green rather than the white the other two KPIs use, so
              `dark-stat-value-white` is swapped out here — it forces white with
              !important and would otherwise win over the colour. */}
          <Card className="dark-stat-text stat-value-green stat-icon-tile"><Statistic title="TOTAL INVOICES" value={summary.total} prefix={<FileTextOutlined />} /></Card>
        </Col>
        <Col xs={24} sm={8}>
          {/* Blue in dark mode. The inline valueStyle below still drives LIGHT
              mode (green); the modifier overrides it for dark only. */}
          <Card className="dark-stat-text stat-value-blue stat-icon-tile"><Statistic title="PAID" value={summary.paid} valueStyle={{ color: '#52c41a' }} prefix={<CheckCircleOutlined />} /></Card>
        </Col>
        <Col xs={24} sm={8}>
          {/* Orange in dark mode; the inline #722ed1 below still drives light. */}
          <Card className="dark-stat-text stat-value-orange stat-icon-tile">
            <div className="ant-statistic">
              <div className="ant-statistic-title">TOTAL PAID</div>
              <div className="ant-statistic-content stat-inline-content" style={{ color: '#722ed1' }}>
                {/* This card's markup mimics AntD's Statistic class names but
                    isn't a real <Statistic>, so AntD's scoped styles never
                    match it and the icon falls back to the page's 14px while
                    the other two KPI icons sit at 24px. Sized up in dark mode
                    via CSS — see .stat-inline-icon in index.css. */}
                <DollarOutlined className="stat-inline-icon" style={{ marginRight: 6 }} />
                <span className="ant-statistic-content-value" style={{ fontSize: 22 }}>{totalPaidLabel}</span>
              </div>
            </div>
          </Card>
        </Col>
      </Row>

      <Card>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input
            placeholder="Search by invoice #, plan, provider, or org name..."
            prefix={<SearchOutlined />}
            allowClear
            style={{ width: 340 }}
            value={filters.search}
            onChange={(e) => setFilter({ search: e.target.value })}
          />
          <Select
            placeholder="All Providers" style={{ width: 160 }} allowClear
            value={filters.provider || undefined}
            onChange={(v) => setFilter({ provider: v || '' })}
            options={[
              { value: 'razorpay', label: 'Razorpay' },
              { value: 'stripe', label: 'Stripe' },
              { value: 'manual', label: 'Direct (Manual)' },
              { value: 'demo', label: 'Demo (Simulated)' },
            ]}
          />
          <Select
            placeholder="All Status" style={{ width: 140 }} allowClear
            value={filters.status || undefined}
            onChange={(v) => setFilter({ status: v || '' })}
            options={[
              { value: 'paid', label: 'Paid' },
              { value: 'refunded', label: 'Refunded' },
              { value: 'failed', label: 'Failed' },
            ]}
          />
          {/* Range guards: no future dates (invoices are never future-dated, so a
              future range is always empty) and From ≤ To (the "To" can't be set
              earlier than the "From", which produced an invalid backwards range).
              Past dates stay selectable so historical invoices remain filterable. */}
          <DatePicker
            placeholder="From"
            value={filters.from}
            onChange={(d) => setFilter({ from: d })}
            disabledDate={(current) =>
              !!current &&
              (current.isAfter(dayjs(), 'day') ||
                (!!filters.to && current.isAfter(filters.to, 'day')))
            }
          />
          <DatePicker
            placeholder="To"
            value={filters.to}
            onChange={(d) => setFilter({ to: d })}
            disabledDate={(current) =>
              !!current &&
              (current.isAfter(dayjs(), 'day') ||
                (!!filters.from && current.isBefore(filters.from, 'day')))
            }
          />
          <Button icon={<ReloadOutlined />} onClick={fetchInvoices}>Refresh</Button>
          <Button icon={<ClearOutlined />} onClick={clearFilters} disabled={!hasActiveFilters}>
            Clear Filters
          </Button>
        </Space>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={data.invoices}
          loading={loading}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize,
            total: data.pagination?.total || 0,
            showSizeChanger: true,
            pageSizeOptions: ['25', '50', '100'],
            showTotal: (t, range) => `Showing ${range[0]}-${range[1]} of ${t}`,
            onChange: (p, ps) => { setPage(p); setPageSize(ps); },
          }}
        />
      </Card>

      <InvoiceReceiptModal open={!!receipt} invoice={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
};

export default Invoices;
