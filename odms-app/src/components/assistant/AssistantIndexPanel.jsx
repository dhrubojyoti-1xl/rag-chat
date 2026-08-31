import { useState, useEffect, useCallback } from 'react';
import { Card, Button, Space, Typography, Tag, Alert, Progress, Tooltip, message } from 'antd';
import { DatabaseOutlined, ReloadOutlined, SyncOutlined, InfoCircleOutlined } from '@ant-design/icons';
import assistantService from '../../services/assistant.service.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Text } = Typography;

/**
 * Knowledge-base coverage, shown to org admins on the Company Assistant page.
 *
 * Its job is to answer "why can't the assistant find our handbook?" without a
 * support ticket: it shows how much of the organisation's content is indexed,
 * how much yielded no text (scanned files), and offers a rebuild.
 */
export default function AssistantIndexPanel() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reindexing, setReindexing] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const res = await assistantService.getIndexStatus();
      setStatus(res.data?.data || null);
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startReindex = async () => {
    setReindexing(true);
    try {
      await assistantService.reindex(false);
      message.success('Indexing has started. It runs in the background.');
      // Indexing downloads and parses files, so the first useful progress
      // shows up after a few seconds rather than immediately.
      setTimeout(() => load({ quiet: true }), 4000);
    } catch (error) {
      message.error(error?.response?.data?.message || 'Could not start indexing.');
    } finally {
      setReindexing(false);
    }
  };

  if (loading || !status) return null;

  const total = status.documentsTotal + status.policiesTotal;
  const covered = status.indexed;
  const pct = total ? Math.round((covered / total) * 100) : 0;

  return (
    <Card
      size="small"
      style={{ marginBottom: 16 }}
      title={
        <Space>
          <DatabaseOutlined />
          <span>Knowledge base</span>
        </Space>
      }
      extra={
        <Space>
          <Tooltip title="Refresh these figures">
            <Button size="small" icon={<ReloadOutlined />} onClick={() => load()} aria-label="Refresh index status" />
          </Tooltip>
          <Button size="small" icon={<SyncOutlined />} loading={reindexing} onClick={startReindex}>
            Update index
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" size={10} style={{ width: '100%' }}>
        <Space size="large" wrap align="center">
          <div style={{ minWidth: 180 }}>
            <Progress percent={pct} size="small" status={pct === 100 ? 'success' : 'active'} />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {covered} of {total} searchable
            </Text>
          </div>

          <Space size={6} wrap>
            <Tag color="blue">{status.chunks.toLocaleString()} passages</Tag>
            <Tag>{status.documentsTotal} documents</Tag>
            <Tag>{status.policiesTotal} published policies</Tag>
            {status.empty > 0 && (
              <Tooltip title="These files contain no selectable text — usually scanned images. The assistant cannot read them.">
                <Tag color="warning">{status.empty} without readable text</Tag>
              </Tooltip>
            )}
            {status.unsupported > 0 && (
              <Tooltip title="File types the assistant cannot read (for example images, ZIP archives or PowerPoint).">
                <Tag>{status.unsupported} unsupported</Tag>
              </Tooltip>
            )}
            {status.failed > 0 && (
              <Tooltip title="These files could not be read during indexing. Try Update index; if it persists, check the server log.">
                <Tag color="error">{status.failed} failed</Tag>
              </Tooltip>
            )}
          </Space>
        </Space>

        <Text type="secondary" style={{ fontSize: 12 }}>
          <InfoCircleOutlined />{' '}
          {status.lastIndexedAt
            ? `Last updated ${formatDateTime(status.lastIndexedAt)}. New documents are indexed automatically overnight.`
            : 'Nothing has been indexed yet. Choose "Update index" to make your existing documents searchable.'}
          {status.semanticSearch ? ' Semantic search is on.' : ''}
        </Text>

        {status.pendingIndexing > 0 && (
          <Alert
            type="info"
            showIcon
            message={`${status.pendingIndexing} item${status.pendingIndexing === 1 ? '' : 's'} not indexed yet`}
            description="The assistant cannot answer from these until they are indexed. This happens automatically overnight, or choose Update index to do it now."
          />
        )}
      </Space>
    </Card>
  );
}
