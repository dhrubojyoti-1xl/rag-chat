/**
 * PolicyPreviewModal
 * Shows a read-only preview of any policy template:
 *   - HTML / Editor templates  → rendered in a styled container
 *   - DOCX templates           → converted to HTML by mammoth on the backend
 *   - PDF templates            → displayed in an iframe via base64
 */
import { Modal, Spin, Alert, Typography, Button, Space, Divider } from 'antd';
import { EyeOutlined, DownloadOutlined, PrinterOutlined } from '@ant-design/icons';
import DOMPurify from 'dompurify';

const { Title } = Typography;

/* Map {variable} → a styled pill so placeholders are visible in preview */
const highlightVars = (html) =>
  html.replace(
    /\{(%?[a-z_]+)\}/g,
    '<span style="background:#e6f4ff;color:#0958d9;border:1px solid #91caff;border-radius:4px;padding:0 4px;font-size:12px;font-family:monospace">{$1}</span>'
  );

export default function PolicyPreviewModal({
  open,
  onClose,
  previewData,   // { type: 'html'|'pdf', content: string, name: string }
  loading,
  onDownload,    // optional: callback to trigger generate+download
}) {
  const handlePrint = () => {
    const win = window.open('', '_blank');
    // Sanitize both the title and body — template content is authored HTML and
    // must never reach the print window as executable markup.
    const safeTitle = DOMPurify.sanitize(previewData?.name || 'Policy', { ALLOWED_TAGS: [] });
    const safeBody = DOMPurify.sanitize(previewData?.content || '');
    win.document.write(`
      <!DOCTYPE html><html><head>
      <title>${safeTitle}</title>
      <style>
        body { font-family: Calibri, sans-serif; font-size: 11pt; padding: 40px; }
        h1 { font-size: 16pt; text-align: center; }
        h2 { font-size: 13pt; }
        p  { margin: 4pt 0; line-height: 1.4; }
        ul, ol { margin: 4pt 0 4pt 22pt; }
      </style>
      </head><body>${safeBody}</body></html>
    `);
    win.document.close();
    win.print();
  };

  return (
    <Modal
      title={
        <Space>
          <EyeOutlined />
          Preview: {previewData?.name || ''}
        </Space>
      }
      open={open}
      onCancel={onClose}
      width={820}
      footer={
        <Space>
          <Button onClick={onClose}>Close</Button>
          {previewData?.type === 'html' && (
            <Button icon={<PrinterOutlined />} onClick={handlePrint}>
              Print
            </Button>
          )}
          {onDownload && (
            <Button type="primary" icon={<DownloadOutlined />} onClick={onDownload}>
              Customise &amp; Download
            </Button>
          )}
        </Space>
      }
      styles={{ body: { padding: 0, maxHeight: '72vh', overflowY: 'auto' } }}
    >
      {loading && (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <Spin tip="Loading preview..." />
        </div>
      )}

      {!loading && previewData?.type === 'html' && (
        <div>
          <Alert
            type="info"
            showIcon
            style={{ margin: '12px 16px 0', borderRadius: 6 }}
            message={
              <span style={{ fontSize: 12 }}>
                Variable placeholders are highlighted. They will be replaced with your company details when you download.
              </span>
            }
          />
          <div
            style={{
              padding: '24px 32px',
              fontFamily: 'Calibri, Georgia, serif',
              fontSize: 11,
              lineHeight: 1.5,
              color: '#111',
            }}
            dangerouslySetInnerHTML={{
              // Sanitize the authored template HTML first, then apply our own
              // trusted placeholder highlighting on top.
              __html: highlightVars(DOMPurify.sanitize(previewData.content)),
            }}
          />
        </div>
      )}

      {!loading && previewData?.type === 'pdf' && (
        <div style={{ height: '65vh' }}>
          <iframe
            src={`data:application/pdf;base64,${previewData.content}`}
            title="PDF Preview"
            style={{ width: '100%', height: '100%', border: 'none' }}
          />
        </div>
      )}

      {!loading && !previewData && (
        <Alert
          type="warning"
          showIcon
          message="Preview not available for this template."
          style={{ margin: 24 }}
        />
      )}
    </Modal>
  );
}
