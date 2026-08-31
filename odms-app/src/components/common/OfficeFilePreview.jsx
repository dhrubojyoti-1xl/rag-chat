import { useEffect, useMemo, useState } from 'react';
import { Spin, Alert, Typography, Table, Tabs } from 'antd';
import DOMPurify from 'dompurify';

const { Text } = Typography;

// Recognise a file as Office by mime OR extension — a .docx dragged from
// Windows Explorer sometimes arrives with an empty `type`, and we still
// want to render it. Returns 'docx' | 'xlsx' | null.
export const detectOfficeKind = (file) => {
  if (!file) return null;
  const mt = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mt.includes('wordprocessingml') || name.endsWith('.docx')) return 'docx';
  if (mt.includes('spreadsheetml')     || name.endsWith('.xlsx')) return 'xlsx';
  return null;
};

// Inline preview for .docx and .xlsx files chosen from the local disk
// (before upload). Runs entirely in the browser via mammoth (docx→HTML)
// and xlsx/SheetJS (workbook→JSON). Old binary formats (.doc/.xls/.ppt)
// and .pptx aren't supported by either library and fall through to the
// caller's "no preview" state.
export default function OfficeFilePreview({ file, height = 360 }) {
  const kind = useMemo(() => detectOfficeKind(file), [file]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [docHtml, setDocHtml] = useState('');
  const [sheets, setSheets] = useState([]); // [{ name, rows: string[][] }]

  useEffect(() => {
    if (!file || !kind) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDocHtml('');
    setSheets([]);

    const run = async () => {
      try {
        const buf = await file.arrayBuffer();
        if (cancelled) return;
        if (kind === 'docx') {
          // Dynamic import keeps mammoth out of the initial bundle — it
          // only loads the first time a .docx preview is opened.
          const mammoth = await import('mammoth/mammoth.browser.js');
          const { value } = await mammoth.convertToHtml({ arrayBuffer: buf });
          if (!cancelled) {
            // The DOCX author's HTML flows through DOMPurify before it
            // reaches innerHTML — mammoth's output is normally safe but
            // a malicious .docx could inject <script> or event handlers.
            setDocHtml(DOMPurify.sanitize(value || '', { USE_PROFILES: { html: true } }));
          }
        } else if (kind === 'xlsx') {
          const XLSX = await import('xlsx');
          const wb = XLSX.read(buf, { type: 'array' });
          const out = wb.SheetNames.map((name) => {
            const ws = wb.Sheets[name];
            // Cap rows/cols so a 100k-row sheet doesn't lock the tab up.
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false });
            const capped = rows.slice(0, 200).map((r) => r.slice(0, 30).map((c) => (c == null ? '' : String(c))));
            return { name, rows: capped, total: rows.length };
          });
          if (!cancelled) setSheets(out);
        }
      } catch (e) {
        if (!cancelled) setError(e?.message || 'Preview failed.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();

    return () => { cancelled = true; };
  }, [file, kind]);

  if (!kind) return null;

  if (loading) {
    return (
      <div style={{ padding: 24, textAlign: 'center', height, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin tip="Rendering preview…" />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: 16 }}>
        <Alert
          type="warning"
          message="Preview couldn't be generated"
          description={`We couldn't render this file inline (${error}). The file itself is fine and will upload correctly.`}
          showIcon
        />
      </div>
    );
  }

  if (kind === 'docx') {
    return (
      <div
        style={{
          padding: 16,
          maxHeight: height,
          overflow: 'auto',
          background: '#fff',
          fontSize: 13,
          lineHeight: 1.5,
          color: '#222',
        }}
        // Sanitised above by DOMPurify — safe to render.
        dangerouslySetInnerHTML={{ __html: docHtml || '<p><em>Empty document.</em></p>' }}
      />
    );
  }

  // xlsx — one Tab per sheet, each tab renders as a compact table.
  if (kind === 'xlsx' && sheets.length) {
    return (
      <div style={{ padding: 12, background: '#fff', maxHeight: height, overflow: 'auto' }}>
        <Tabs
          size="small"
          items={sheets.map((s, i) => ({
            key: String(i),
            label: s.name,
            children: (
              <>
                <Table
                  size="small"
                  bordered
                  pagination={false}
                  scroll={{ x: 'max-content', y: Math.max(height - 90, 200) }}
                  dataSource={s.rows.map((row, ri) => {
                    const rec = { _k: ri };
                    row.forEach((cell, ci) => { rec[`c${ci}`] = cell; });
                    return rec;
                  })}
                  rowKey="_k"
                  columns={(s.rows[0] || []).map((_, ci) => ({
                    title: `Col ${ci + 1}`,
                    dataIndex: `c${ci}`,
                    key: `c${ci}`,
                    ellipsis: true,
                  }))}
                />
                {s.total > s.rows.length && (
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
                    Showing first {s.rows.length} of {s.total} rows.
                  </Text>
                )}
              </>
            ),
          }))}
        />
      </div>
    );
  }

  return null;
}
