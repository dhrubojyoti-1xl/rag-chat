import { useState, useEffect, useCallback } from 'react';
import { Modal, Button, Alert, Spin, Space, Typography, Tag } from 'antd';
import { RobotOutlined, ReloadOutlined } from '@ant-design/icons';
import AssistantAnswer from './AssistantAnswer.jsx';
import assistantService from '../../services/assistant.service.js';

const { Text } = Typography;

/**
 * "Summarise with Company Assistant" for a single document.
 *
 * Access is re-checked on the server against the live document before any text
 * is read, so this button can be offered wherever a user can already open the
 * document — it cannot become a way to read one they cannot.
 */
export default function DocumentSummaryModal({ open, documentId, documentTitle, onClose }) {
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState('');
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState(null);

  const run = useCallback(async () => {
    if (!documentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await assistantService.summariseDocument(documentId);
      const data = res.data?.data || {};
      setSummary(data.summary || '');
      setMeta(data.meta || null);
    } catch (err) {
      setSummary('');
      setError(
        err?.response?.data?.message ||
          'Sorry, the Company Assistant is temporarily unavailable. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  useEffect(() => {
    if (open) run();
    else {
      setSummary('');
      setMeta(null);
      setError(null);
    }
  }, [open, run]);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={
        <Space>
          <RobotOutlined />
          <span>Document summary</span>
        </Space>
      }
      width={680}
      footer={[
        <Button key="retry" icon={<ReloadOutlined />} onClick={run} disabled={loading}>
          Regenerate
        </Button>,
        <Button key="close" type="primary" onClick={onClose}>
          Close
        </Button>,
      ]}
    >
      <Text type="secondary" style={{ display: 'block', marginBottom: 12, wordBreak: 'break-word' }}>
        {documentTitle}
      </Text>

      {loading && (
        <div style={{ textAlign: 'center', padding: '32px 0' }} aria-live="polite">
          <Spin tip="Reading the document…" />
        </div>
      )}

      {!loading && error && <Alert type="error" showIcon message={error} />}

      {!loading && !error && summary && (
        <div aria-live="polite">
          {/* A partial summary must announce itself rather than look complete. */}
          {meta?.truncated && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="This document is very long, so only the first part was summarised."
            />
          )}
          <AssistantAnswer text={summary} />
          <div style={{ marginTop: 12 }}>
            <Tag>Generated from this document only</Tag>
          </div>
        </div>
      )}
    </Modal>
  );
}
