import { Typography, Tag, Space, Button, Tooltip } from 'antd';
import {
  FileTextOutlined, FileProtectOutlined, LinkOutlined, WarningOutlined,
} from '@ant-design/icons';

const { Text } = Typography;

/**
 * The documents an answer was drawn from.
 *
 * Only metadata the backend actually has is rendered: a page number appears
 * when the extractor really read one from the file, a section when a heading
 * was really detected. Nothing is invented to fill the row out, so an employee
 * can trust a citation that names a page.
 */
export default function AssistantSources({ sources = [], onOpen }) {
  if (!sources.length) return null;

  return (
    <div style={{ marginTop: 12 }}>
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
        {sources.length === 1 ? 'Source' : `Sources (${sources.length})`}
      </Text>

      <Space direction="vertical" size={6} style={{ width: '100%' }}>
        {sources.map((source) => {
          const isPolicy = source.sourceType === 'policy';
          const detail = [
            source.sections?.length ? `Section: ${source.sections.join(', ')}` : null,
            source.pages?.length
              ? `${source.pages.length === 1 ? 'Page' : 'Pages'}: ${source.pages.sort((a, b) => a - b).join(', ')}`
              : null,
          ].filter(Boolean);

          return (
            <div
              key={`${source.sourceType}-${source.sourceId}`}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                flexWrap: 'wrap',
                padding: '6px 10px',
                borderRadius: 6,
                border: '1px solid rgba(128,128,128,0.22)',
              }}
            >
              {isPolicy ? (
                <FileProtectOutlined style={{ marginTop: 4, opacity: 0.7 }} aria-hidden="true" />
              ) : (
                <FileTextOutlined style={{ marginTop: 4, opacity: 0.7 }} aria-hidden="true" />
              )}

              <div style={{ minWidth: 0, flex: 1 }}>
                <Text strong style={{ wordBreak: 'break-word' }}>
                  {source.title}
                </Text>
                <div>
                  <Space size={6} wrap style={{ marginTop: 2 }}>
                    <Tag color={isPolicy ? 'purple' : 'blue'} style={{ marginInlineEnd: 0 }}>
                      {isPolicy ? 'Policy' : 'Document'}
                    </Tag>
                    {source.category && <Tag style={{ marginInlineEnd: 0 }}>{source.category}</Tag>}
                    {/* An expired document can still be the best available
                        answer, but the reader must know its status. */}
                    {source.expired && (
                      <Tooltip title="This document has passed its expiry date — check whether a newer version exists.">
                        <Tag icon={<WarningOutlined />} color="warning" style={{ marginInlineEnd: 0 }}>
                          Expired
                        </Tag>
                      </Tooltip>
                    )}
                    {detail.length > 0 && (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {detail.join(' · ')}
                      </Text>
                    )}
                  </Space>
                </div>
              </div>

              <Button
                size="small"
                type="link"
                icon={<LinkOutlined />}
                onClick={() => onOpen?.(source)}
                aria-label={`Open ${source.title}`}
              >
                Open
              </Button>
            </div>
          );
        })}
      </Space>
    </div>
  );
}
