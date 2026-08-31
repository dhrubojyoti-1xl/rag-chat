import { Typography, Avatar } from 'antd';
import { UserOutlined, CustomerServiceOutlined, PaperClipOutlined } from '@ant-design/icons';
import DOMPurify from 'dompurify';
import { formatDateTime } from '../../utils/helpers.js';

const { Text } = Typography;

// Ticket/reply bodies are sanitised HTML (server-side, on write). We sanitise
// again on render as defence-in-depth before injecting it.
const cleanHtml = (html) => ({ __html: DOMPurify.sanitize(html || '') });

// Attachment strip: image files show as clickable thumbnails, everything else as
// a paperclip download chip. `url` is a short-lived presigned S3 link.
const Attachments = ({ items, mine }) => {
  if (!items || !items.length) return null;
  return (
    <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: mine ? 'flex-end' : 'flex-start' }}>
      {items.map((a, i) => {
        const isImg = (a.type || '').startsWith('image/') && a.url;
        return isImg ? (
          <a key={i} href={a.url} target="_blank" rel="noreferrer" title={a.name}>
            <img
              src={a.url}
              alt={a.name}
              style={{ maxWidth: 120, maxHeight: 120, borderRadius: 6, border: '1px solid #eee', objectFit: 'cover', display: 'block' }}
            />
          </a>
        ) : (
          <a
            key={i}
            href={a.url || undefined}
            target="_blank"
            rel="noreferrer"
            title={a.name}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 8px', border: '1px solid #eee', borderRadius: 6, background: '#fff', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            <PaperClipOutlined /> {a.name}
          </a>
        );
      })}
    </div>
  );
};

/**
 * Conversation view for a support ticket — the original message followed by the
 * reply thread. `currentSide` ('org' | 'master') is the viewer's side; their own
 * messages align right with a tinted bubble, the other party's align left.
 */
const Bubble = ({ side, mine, authorName, message, createdAt, attachments }) => {
  const isMaster = side === 'master';
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: mine ? 'row-reverse' : 'row',
        gap: 8,
        marginBottom: 14,
        alignItems: 'flex-start',
      }}
    >
      <Avatar
        size="small"
        icon={isMaster ? <CustomerServiceOutlined /> : <UserOutlined />}
        style={{ backgroundColor: isMaster ? '#722ed1' : '#1890ff', flexShrink: 0 }}
      />
      {/* minWidth: 0 lets this flex child actually shrink below its content's
          intrinsic width — without it a long unbroken string (e.g. "ppppp…")
          voids maxWidth and pushes a horizontal scrollbar onto the drawer. */}
      <div style={{ maxWidth: '78%', minWidth: 0, textAlign: mine ? 'right' : 'left' }}>
        <div style={{ marginBottom: 2 }}>
          <Text strong style={{ fontSize: 12 }}>
            {authorName}
          </Text>
          <Text type="secondary" style={{ fontSize: 11, marginLeft: 6 }}>
            {isMaster ? 'Support' : 'Customer'}
          </Text>
        </div>
        <div
          className="ticket-html-body"
          style={{
            display: 'inline-block',
            maxWidth: '100%',
            background: mine ? '#e6f4ff' : '#f5f5f5',
            border: '1px solid #f0f0f0',
            borderRadius: 8,
            padding: '8px 12px',
            fontSize: 13,
            // Break inside an unbroken word only when it can't fit on one line;
            // normal sentences still wrap at spaces.
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
            textAlign: 'left',
          }}
          dangerouslySetInnerHTML={cleanHtml(message)}
        />
        <Attachments items={attachments} mine={mine} />
        <div>
          <Text type="secondary" style={{ fontSize: 11 }}>
            {formatDateTime(createdAt)}
          </Text>
        </div>
      </div>
    </div>
  );
};

export default function TicketThread({ ticket, currentSide = 'org' }) {
  if (!ticket) return null;
  return (
    <div>
      {/* Original request — always from the org/customer side */}
      <Bubble
        side="org"
        mine={currentSide === 'org'}
        authorName={ticket.createdByName}
        message={ticket.description}
        createdAt={ticket.createdAt}
        attachments={ticket.attachments}
      />
      {(ticket.replies || []).map((r) => (
        <Bubble
          key={r.id}
          side={r.authorRole}
          mine={r.authorRole === currentSide}
          authorName={r.authorName}
          message={r.message}
          createdAt={r.createdAt}
          attachments={r.attachments}
        />
      ))}
    </div>
  );
}
