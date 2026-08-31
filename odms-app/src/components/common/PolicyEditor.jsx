/**
 * PolicyEditor
 * A rich-text editor for creating/editing policy documents in-browser.
 * Uses react-quill for formatting + variable-insert buttons.
 *
 * Props:
 *   value        - HTML string (controlled)
 *   onChange     - (html) => void
 *   showVars     - show variable insertion buttons (default true)
 *   placeholder  - editor placeholder text
 *   readOnly     - boolean
 */

import { useRef, useMemo } from 'react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { Button, Space, Tooltip, Typography } from 'antd';
import { PlusCircleOutlined } from '@ant-design/icons';

const { Text } = Typography;

// ─── Variable chips ───────────────────────────────────────────────────────────

const VARIABLES = [
  { label: 'Company Name',  tag: '{company_name}'  },
  { label: 'Contact Number', tag: '{mobile_number}' },
  { label: 'Address',       tag: '{address}'       },
  { label: 'Email ID',      tag: '{email_id}'      },
  { label: 'Date',          tag: '{date}'          },
  { label: 'Year',          tag: '{year}'          },
];

// ─── Quill toolbar config ─────────────────────────────────────────────────────

const TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ align: [] }],
  [{ color: [] }, { background: [] }],
  ['clean'],
];

// ─── Component ────────────────────────────────────────────────────────────────

export default function PolicyEditor({
  value,
  onChange,
  showVars = true,
  placeholder = 'Start typing your policy here...',
  readOnly = false,
}) {
  const quillRef = useRef(null);

  const modules = useMemo(() => ({
    toolbar: readOnly ? false : TOOLBAR,
  }), [readOnly]);

  const insertVariable = (tag) => {
    const quill = quillRef.current?.getEditor();
    if (!quill) return;
    const range = quill.getSelection(true);
    quill.insertText(range ? range.index : 0, tag, 'user');
    if (range) quill.setSelection(range.index + tag.length, 0, 'silent');
  };

  return (
    <div>
      {/* Variable insertion toolbar (only for editable, non-readOnly) */}
      {showVars && !readOnly && (
        <div
          style={{
            padding: '8px 10px',
            background: 'var(--app-panel-subtle-bg)',
            border: '1px solid var(--app-stat-border)',
            borderBottom: 'none',
            borderRadius: '6px 6px 0 0',
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 12, color: 'var(--app-muted-text)', marginRight: 4, whiteSpace: 'nowrap' }}>
            <PlusCircleOutlined /> Insert variable:
          </Text>
          {VARIABLES.map(({ label, tag }) => (
            <Tooltip key={tag} title={`Inserts ${tag} — replaced with company data at download`}>
              <Button
                size="small"
                type="dashed"
                style={{ fontSize: 11, height: 24, padding: '0 8px', fontFamily: 'monospace' }}
                onClick={() => insertVariable(tag)}
              >
                {label}
              </Button>
            </Tooltip>
          ))}
        </div>
      )}

      {/* Quill editor.
          Uncontrolled on purpose: we seed the initial content with `defaultValue`
          and never feed `value` back in. react-quill treats a `value` prop as
          controlled and re-applies setContents() on every parent re-render —
          and because it compares the incoming HTML string against its internal
          Delta, that comparison ALWAYS differs, so each keystroke/paste wipes and
          repaints the editor. On a multi-paste that repaint fights Quill's own
          clipboard rendering, which is the flicker/overlap the tester saw. Going
          uncontrolled removes the round-trip entirely; `onChange` still reports
          content out for saving/validation. Every caller mounts this inside a
          `destroyOnClose` modal and seeds the value synchronously, so the editor
          remounts fresh (re-reading defaultValue) whenever a different document
          is opened. */}
      <ReactQuill
        ref={quillRef}
        theme="snow"
        defaultValue={value || ''}
        onChange={onChange}
        readOnly={readOnly}
        placeholder={placeholder}
        modules={modules}
        style={{
          borderRadius: showVars && !readOnly ? '0 0 6px 6px' : '6px',
          minHeight: 320,
        }}
      />

      {/* Helper hint */}
      {showVars && !readOnly && (
        <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
          Variables in curly braces e.g. <Text code style={{ fontSize: 11 }}>{'{company_name}'}</Text> will be replaced with the organisation&apos;s real data when the document is downloaded.
        </Text>
      )}
    </div>
  );
}
