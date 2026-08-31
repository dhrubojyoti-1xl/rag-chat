import { useEffect, useState } from 'react';
import { Card, Table, Tag, Typography, Progress, Row, Col, Statistic, message, Button, Space, Input } from 'antd';
import { ReloadOutlined, SearchOutlined, CheckCircleOutlined } from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import { getHandbookReport } from '../../services/handbook.service.js';

const { Text } = Typography;

export default function HandbookReport() {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ employees: 0, fullyAcknowledged: 0, items: 0 });
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await getHandbookReport();
      const data = res.data?.data || {};
      setRows(data.rows || []);
      setSummary(data.summary || { employees: 0, fullyAcknowledged: 0, items: 0 });
    } catch {
      message.error('Unable to load the compliance report.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filtered = search
    ? rows.filter((r) =>
        `${r.name} ${r.email} ${r.department || ''}`.toLowerCase().includes(search.toLowerCase()))
    : rows;

  const columns = [
    { title: 'Employee', dataIndex: 'name', key: 'name',
      render: (name, r) => (
        <div>
          <Text strong>{name}</Text>
          <div><Text type="secondary" style={{ fontSize: 12 }}>{r.email}</Text></div>
        </div>
      ),
    },
    { title: 'Department', dataIndex: 'department', key: 'department',
      render: (d) => d ? <Tag>{d}</Tag> : <Text type="secondary">—</Text> },
    { title: 'Role', dataIndex: 'role', key: 'role',
      render: (r) => <Text type="secondary">{r || '—'}</Text> },
    { title: 'Progress', key: 'progress', width: 220,
      render: (_, r) => {
        const pct = r.total ? Math.round((r.acknowledged / r.total) * 100) : 0;
        return (
          <Space>
            <Progress percent={pct} size="small" style={{ width: 120 }} status={pct === 100 ? 'success' : 'active'} />
            <Text type="secondary" style={{ fontSize: 12 }}>{r.acknowledged}/{r.total}</Text>
          </Space>
        );
      },
      sorter: (a, b) => (a.acknowledged / (a.total || 1)) - (b.acknowledged / (b.total || 1)),
    },
    { title: 'Status', key: 'status', width: 130,
      filters: [{ text: 'Complete', value: true }, { text: 'Pending', value: false }],
      onFilter: (v, r) => r.complete === v,
      render: (_, r) => r.complete
        ? <Tag color="success" icon={<CheckCircleOutlined />}>Complete</Tag>
        : <Tag color="orange">Pending</Tag>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Handbook Compliance"
        subtitle="Who has read and acknowledged the Employee Handbook."
        breadcrumbs={[{ label: 'Reports' }, { label: 'Handbook Compliance' }]}
      />

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col xs={12} md={8}><Card><Statistic title="Employees" value={summary.employees} /></Card></Col>
        <Col xs={12} md={8}><Card><Statistic title="Fully acknowledged" value={summary.fullyAcknowledged} suffix={`/ ${summary.employees}`} valueStyle={{ color: '#52c41a' }} /></Card></Col>
        <Col xs={12} md={8}><Card><Statistic title="Handbook items" value={summary.items} /></Card></Col>
      </Row>

      <Card>
        <Space style={{ marginBottom: 16 }} wrap>
          <Input
            placeholder="Search employee…"
            prefix={<SearchOutlined />}
            allowClear
            style={{ width: 260 }}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button icon={<ReloadOutlined />} onClick={load} loading={loading}>Refresh</Button>
        </Space>
        <Table
          columns={columns}
          dataSource={filtered}
          rowKey="userId"
          loading={loading}
          pagination={{ pageSize: 20, showTotal: (t) => `${t} employee${t === 1 ? '' : 's'}` }}
        />
      </Card>
    </div>
  );
}
