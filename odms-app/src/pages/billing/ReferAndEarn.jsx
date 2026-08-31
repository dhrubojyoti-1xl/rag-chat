import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Statistic, Input, Button, Table, Tag, Typography, Space, Alert, message, Spin,
} from 'antd';
import { GiftOutlined, CopyOutlined, UserAddOutlined, CheckCircleOutlined, InfoCircleOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import { getMyReferrals } from '../../services/referral.service.js';

const { Title, Text, Paragraph } = Typography;

// "Pending" previously meant "signed up but not yet on a paid plan" — but
// the tester read it as "signup hasn't happened yet" because the label is
// ambiguous. Renamed to "Signed Up" (matches what the user actually did)
// and every tag now has a tooltip explaining the state transition, so the
// meaning is discoverable without a spec.
const STATUS_TAG = {
  pending: (
    <Tooltip title="This company signed up through your link but hasn't upgraded to a paid plan yet. Bonus days are granted only after they subscribe.">
      <Tag color="gold" style={{ cursor: 'help' }}>Signed Up</Tag>
    </Tooltip>
  ),
  rewarded: (
    <Tooltip title="This company activated a paid plan. Bonus days have been added to your trial or next renewal.">
      <Tag color="green" style={{ cursor: 'help' }}>Rewarded</Tag>
    </Tooltip>
  ),
  void: (
    <Tooltip title="This referral was voided by the Master Admin (refund, fake signup, etc.) and any granted bonus days were clawed back.">
      <Tag style={{ cursor: 'help' }}>Void</Tag>
    </Tooltip>
  ),
};

/**
 * Refer & Earn — the organisation's own view. Shows their shareable link, what
 * they've earned, and their referral history. Read-only: the bonus amount is
 * set platform-wide by the Master Admin.
 */
const ReferAndEarn = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await getMyReferrals();
      setData(res.data?.data || null);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load your referrals'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const copyLink = () => {
    navigator.clipboard?.writeText(data?.referralLink || '').then(
      () => message.success('Referral link copied'),
      () => message.error('Could not copy — select the link and copy manually.'),
    );
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }
  if (!data) return null;

  const enabled = !!data.config?.enabled;
  const bonusDays = data.config?.bonusDays ?? 0;
  const s = data.stats || {};

  const columns = [
    {
      title: 'Referred company',
      key: 'referred',
      render: (_, r) => r.referred?.name || '—',
    },
    {
      title: 'Signed up',
      dataIndex: 'signedUpAt',
      key: 'signedUpAt',
      render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{formatDateTime(d)}</span>,
    },
    {
      title: 'Bonus earned',
      dataIndex: 'bonusDaysGranted',
      key: 'bonus',
      align: 'center',
      render: (n, r) => (r.status === 'rewarded' ? `${n} days` : <Text type="secondary">—</Text>),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (st) => STATUS_TAG[st] || <Tag>{st}</Tag>,
    },
  ];

  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>
        <GiftOutlined style={{ marginRight: 8 }} />Refer &amp; Earn
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        {enabled && bonusDays > 0
          ? `Invite another company and earn ${bonusDays} bonus days on your subscription when they subscribe.`
          : 'Invite another company to Dizola and earn bonus days on your subscription when they subscribe.'}
      </Paragraph>

      {!enabled && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 20 }}
          message="The referral programme is currently paused"
          description="Your link still works and sign-ups are still tracked, but no bonus days are granted while the programme is paused."
        />
      )}

      <Card style={{ marginBottom: 20 }}>
        <Text strong style={{ display: 'block', marginBottom: 8 }}>Your referral link</Text>
        <Space.Compact style={{ width: '100%' }}>
          <Input readOnly value={data.referralLink} style={{ fontFamily: 'monospace' }} />
          <Button type="primary" icon={<CopyOutlined />} onClick={copyLink}>Copy link</Button>
        </Space.Compact>
        <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
          Your code: <Text code>{data.code}</Text>
        </Text>
      </Card>

      <Row gutter={16} style={{ marginBottom: 20 }}>
        <Col xs={8}>
          <Card className="stat-card stat-card-gradient stat-value-green stat-icon-tile" style={{ background: 'var(--app-stat-bg)', border: '1px solid var(--app-stat-border)' }}>
            <Statistic
              title={
                <Space size={4}>
                  Signed Up
                  <Tooltip title="Companies that signed up through your link but haven't upgraded to a paid plan yet.">
                    <InfoCircleOutlined style={{ color: '#8c8c8c', fontSize: 12, cursor: 'help' }} />
                  </Tooltip>
                </Space>
              }
              value={s.pending || 0}
              // A clock read as "signup hasn't happened yet", which is the exact
              // misreading the "Pending" → "Signed Up" rename was meant to fix.
              // These companies HAVE signed up; they just haven't converted. A
              // person-added glyph says that, and pairs with the tick on
              // "Converted" as a two-step story.
              prefix={<UserAddOutlined style={{ color: '#faad14' }} />}
            />
          </Card>
        </Col>
        <Col xs={8}>
          <Card className="stat-card stat-card-gradient stat-value-blue stat-icon-tile" style={{ background: 'var(--app-stat-bg)', border: '1px solid var(--app-stat-border)' }}>
            <Statistic
              title={
                <Space size={4}>
                  Converted
                  <Tooltip title="Referred companies that activated a paid plan — bonus days have been credited.">
                    <InfoCircleOutlined style={{ color: '#8c8c8c', fontSize: 12, cursor: 'help' }} />
                  </Tooltip>
                </Space>
              }
              value={s.rewarded || 0}
              prefix={<CheckCircleOutlined style={{ color: '#52c41a' }} />}
            />
          </Card>
        </Col>
        <Col xs={8}>
          <Card className="stat-card stat-card-gradient stat-value-orange stat-icon-tile" style={{ background: 'var(--app-stat-bg)', border: '1px solid var(--app-stat-border)' }}><Statistic title="Bonus days earned" value={s.bonusDaysEarned || 0} prefix={<GiftOutlined style={{ color: '#722ed1' }} />} /></Card>
        </Col>
      </Row>

      <Card className="panel-card" title="How it works" style={{ marginBottom: 20 }}>
        <Row gutter={[24, 16]}>
          {[
            { n: 1, title: 'Share your link', body: 'Send your referral link to another company.' },
            { n: 2, title: 'They subscribe', body: 'They sign up and start a paid plan.' },
            {
              n: 3,
              title: 'You earn',
              body: `You get ${enabled && bonusDays > 0 ? `${bonusDays} bonus days` : 'bonus days'} added to your trial / next renewal.`,
            },
          ].map((s) => (
            <Col xs={24} md={8} key={s.n}>
              <Space align="start">
                <span
                  style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 24, height: 24, borderRadius: '50%', flexShrink: 0,
                    background: '#f0f5ff', color: '#1677ff', fontSize: 12, fontWeight: 600,
                  }}
                >
                  {s.n}
                </span>
                <span>
                  <Text strong style={{ display: 'block' }}>{s.title}</Text>
                  <Text type="secondary" style={{ fontSize: 13 }}>{s.body}</Text>
                </span>
              </Space>
            </Col>
          ))}
        </Row>
      </Card>

      <Card title="Your referrals">
        <Table
          rowKey="id"
          columns={columns}
          dataSource={data.referrals || []}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          locale={{ emptyText: 'No referrals yet — share your link to get started.' }}
          scroll={{ x: 'max-content' }}
        />
      </Card>
    </div>
  );
};

export default ReferAndEarn;
