import { useState, useEffect } from 'react';
import { Card, Tag, Typography, Timeline, Pagination, Spin, Empty, message } from 'antd';
import { NotificationOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { getErrorMessage } from '../../utils/validation.js';
import { listUpdates, markUpdatesSeen } from '../../services/productUpdate.service.js';

const { Title, Text, Paragraph } = Typography;

const CATEGORY_COLOUR = {
  Feature: 'blue',
  Improvement: 'green',
  Fix: 'gold',
  Security: 'red',
};

// One date format across the whole panel.
const DATE_FORMAT = 'DD/MM/YYYY';

/**
 * Latest Updates — the read-only feed every signed-in user sees.
 *
 * Opening the page marks everything as seen, which clears the "New" badge in
 * the sidebar. That's done AFTER the list loads, so a failed load never
 * silently clears the badge and hides updates the user hasn't actually read.
 */
const WhatsNew = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({ updates: [], total: 0, page: 1, limit: 10 });

  const load = async (page = 1, limit = 10) => {
    setLoading(true);
    try {
      const res = await listUpdates({ page, limit });
      setData(res.data?.data || { updates: [], total: 0, page: 1, limit: 10 });
      markUpdatesSeen().catch(() => {
        // Badge is cosmetic — never surface a failure here to the user.
      });
    } catch (err) {
      message.error(getErrorMessage(err, 'Unable to load updates.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading && data.updates.length === 0) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }

  return (
    <div style={{ maxWidth: 820 }}>
      <Title level={3} style={{ marginBottom: 2 }}>
        <NotificationOutlined style={{ marginRight: 8 }} />Latest Updates
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 20 }}>
        What&apos;s new on the platform — new features, improvements, fixes and security changes.
      </Paragraph>

      <Card>
        {data.updates.length === 0 ? (
          <Empty description="No records found." />
        ) : (
          <>
            <Timeline
              items={data.updates.map((u) => ({
                color: CATEGORY_COLOUR[u.category] || 'blue',
                children: (
                  <div style={{ paddingBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text strong style={{ fontSize: 15 }}>{u.title}</Text>
                      {u.isNew && <Tag color="magenta">New</Tag>}
                      <Tag color={CATEGORY_COLOUR[u.category]}>{u.category}</Tag>
                      {u.version && <Text code>{u.version}</Text>}
                    </div>
                    <div style={{ margin: '2px 0 6px' }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {dayjs(u.releasedAt).format(DATE_FORMAT)}
                      </Text>
                    </div>
                    {u.summary && (
                      <Paragraph style={{ marginBottom: 4 }}>{u.summary}</Paragraph>
                    )}
                    {u.description && (
                      <Paragraph type="secondary" style={{ whiteSpace: 'pre-wrap', marginBottom: 0 }}>
                        {u.description}
                      </Paragraph>
                    )}
                  </div>
                ),
              }))}
            />
            {data.total > data.limit && (
              <div style={{ textAlign: 'right', marginTop: 12 }}>
                <Pagination
                  current={data.page}
                  pageSize={data.limit}
                  total={data.total}
                  showSizeChanger
                  pageSizeOptions={['10', '20', '50', '100']}
                  showTotal={(t) => `Total ${t} records`}
                  onChange={(page, limit) => load(page, limit)}
                />
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
};

export default WhatsNew;
