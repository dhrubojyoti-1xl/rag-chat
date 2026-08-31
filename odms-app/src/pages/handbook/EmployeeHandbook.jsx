import { useEffect, useState } from 'react';
import {
  Card, Typography, Button, Tag, Space, Progress, Empty, Spin, message, Alert, Tooltip,
} from 'antd';
import {
  BookOutlined, EyeOutlined, CheckCircleOutlined, CheckOutlined, WarningOutlined, FileTextOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import { getHandbook, acknowledgeItem } from '../../services/handbook.service.js';
import { previewOrgPolicy } from '../../services/policyTemplate.service.js';

const { Text, Paragraph, Title } = Typography;

export default function EmployeeHandbook() {
  const [loading, setLoading] = useState(false);
  const [sections, setSections] = useState([]);
  const [summary, setSummary] = useState({ total: 0, acknowledged: 0, pending: 0 });
  const [ackingId, setAckingId] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await getHandbook();
      const data = res.data?.data || {};
      setSections(data.sections || []);
      setSummary(data.summary || { total: 0, acknowledged: 0, pending: 0 });
    } catch {
      message.error('Unable to load the handbook.');
      setSections([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleView = async (item) => {
    try {
      const res = await previewOrgPolicy(item.id);
      const { url } = res.data?.data || {};
      if (url) window.open(url, '_blank', 'noopener');
      else message.error('Unable to open this item.');
    } catch {
      message.error('Unable to open this item.');
    }
  };

  const handleAcknowledge = async (item) => {
    setAckingId(item.id);
    try {
      await acknowledgeItem(item.id);
      message.success(`Acknowledged "${item.name}".`);
      await load();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Could not record your acknowledgement.');
    } finally {
      setAckingId(null);
    }
  };

  const pct = summary.total ? Math.round((summary.acknowledged / summary.total) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Employee Handbook"
        subtitle="Key company policies and information — read each item and confirm you've understood it."
        breadcrumbs={[{ label: 'Employee Handbook' }]}
      />

      {/* Progress summary */}
      {summary.total > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <Space align="center" size="large" wrap>
            <Progress
              type="circle"
              percent={pct}
              width={72}
              status={pct === 100 ? 'success' : 'active'}
            />
            <div>
              <Text strong style={{ fontSize: 16 }}>
                {summary.acknowledged} of {summary.total} acknowledged
              </Text>
              <div>
                {pct === 100 ? (
                  <Text type="success"><CheckCircleOutlined /> You're all caught up — thank you.</Text>
                ) : (
                  <Text type="secondary">{summary.pending} item{summary.pending === 1 ? '' : 's'} still need your confirmation.</Text>
                )}
              </div>
            </div>
          </Space>
        </Card>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
      ) : sections.length === 0 ? (
        <Card>
          <Empty
            image={<BookOutlined style={{ fontSize: 48, color: '#bfbfbf' }} />}
            description="No handbook items have been published yet. Please check back later."
          />
        </Card>
      ) : (
        sections.map((section) => (
          <Card
            key={section.title}
            title={<Space><BookOutlined />{section.title}</Space>}
            style={{ marginBottom: 16 }}
            styles={{ body: { padding: 0 } }}
          >
            {section.items.map((item, idx) => (
              <div
                key={item.id}
                style={{
                  padding: '14px 20px',
                  borderTop: idx === 0 ? 'none' : '1px solid #f0f0f0',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <FileTextOutlined style={{ fontSize: 18, color: '#722ed1', marginTop: 4, flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 220 }}>
                  <Space size={8} wrap>
                    <Text strong>{item.name}</Text>
                    {item.category && <Tag color="cyan" style={{ fontSize: 11 }}>{item.category}</Tag>}
                    {item.acknowledged && (
                      <Tag color="success" icon={<CheckCircleOutlined />}>Acknowledged</Tag>
                    )}
                    {item.needsReacknowledge && (
                      <Tag color="orange" icon={<WarningOutlined />}>Updated — please re-confirm</Tag>
                    )}
                  </Space>
                  {item.description && (
                    <Paragraph type="secondary" style={{ margin: '4px 0 0', fontSize: 13 }} ellipsis={{ rows: 2, tooltip: item.description }}>
                      {item.description}
                    </Paragraph>
                  )}
                  {item.acknowledged && item.acknowledgedAt && (
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      Confirmed on {new Date(item.acknowledgedAt).toLocaleDateString()}
                    </Text>
                  )}
                </div>
                <Space>
                  <Button icon={<EyeOutlined />} onClick={() => handleView(item)}>View</Button>
                  {item.acknowledged ? (
                    <Tooltip title="Already acknowledged">
                      <Button icon={<CheckOutlined />} disabled>Acknowledged</Button>
                    </Tooltip>
                  ) : (
                    <Button
                      type="primary"
                      icon={<CheckOutlined />}
                      loading={ackingId === item.id}
                      onClick={() => handleAcknowledge(item)}
                    >
                      I have read &amp; understood
                    </Button>
                  )}
                </Space>
              </div>
            ))}
          </Card>
        ))
      )}
    </div>
  );
}
