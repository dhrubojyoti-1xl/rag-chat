import { Typography } from 'antd';

const { Paragraph, Text } = Typography;

/**
 * Renders a Company Assistant answer.
 *
 * Deliberately renders PLAIN TEXT, not HTML or markdown. The answer is model
 * output derived from company documents, so treating it as markup would create
 * a stored-XSS path straight from an uploaded file. React escapes text nodes,
 * so this is safe by construction — the only formatting applied is paragraph
 * and bullet layout, derived from the text itself.
 */
const BULLET_RE = /^\s*([-*•]|\d+[.)])\s+/;

export default function AssistantAnswer({ text }) {
  const answer = String(text || '').trim();
  if (!answer) return null;

  // Group consecutive bullet lines into one list, everything else into
  // paragraphs, so a short list reads as a list rather than run-on prose.
  const blocks = [];
  for (const line of answer.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      blocks.push({ type: 'gap' });
      continue;
    }
    if (BULLET_RE.test(trimmed)) {
      const item = trimmed.replace(BULLET_RE, '');
      const last = blocks[blocks.length - 1];
      if (last?.type === 'list') last.items.push(item);
      else blocks.push({ type: 'list', items: [item] });
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (last?.type === 'para') last.lines.push(trimmed);
    else blocks.push({ type: 'para', lines: [trimmed] });
  }

  return (
    <div style={{ wordBreak: 'break-word' }}>
      {blocks.map((block, i) => {
        if (block.type === 'gap') return null;

        if (block.type === 'list') {
          return (
            <ul key={i} style={{ margin: '0 0 8px', paddingLeft: 22 }}>
              {block.items.map((item, j) => (
                <li key={j} style={{ marginBottom: 2 }}>
                  <Text>{item}</Text>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <Paragraph key={i} style={{ marginBottom: 8, whiteSpace: 'pre-wrap' }}>
            {block.lines.join('\n')}
          </Paragraph>
        );
      })}
    </div>
  );
}
