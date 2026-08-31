import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import {
  Card,
  Button,
  Input,
  Typography,
  Space,
  Spin,
  Result,
  Descriptions,
  Tag,
  message,
  Divider,
  Alert,
} from 'antd';
import {
  FileOutlined,
  FilePdfOutlined,
  FileImageOutlined,
  FileWordOutlined,
  FileExcelOutlined,
  DownloadOutlined,
  EyeOutlined,
  LockOutlined,
  ClockCircleOutlined,
  StopOutlined,
  LinkOutlined,
  ExpandOutlined,
  CloseOutlined,
} from '@ant-design/icons';
import axios from 'axios';
import { downloadBlob } from '../../utils/helpers.js';
import PdfPreview from '../../components/signatures/PdfPreview.jsx';

// Build the same API base URL that the main api.js instance uses, so share
// endpoints resolve correctly in both dev (Vite proxy) and production.
const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL}/api`
  : '/api';

const { Title, Text, Paragraph } = Typography;

const FILE_ICONS = {
  'application/pdf': <FilePdfOutlined style={{ fontSize: 64, color: '#ff4d4f' }} />,
  'image/png': <FileImageOutlined style={{ fontSize: 64, color: '#1890ff' }} />,
  'image/jpeg': <FileImageOutlined style={{ fontSize: 64, color: '#1890ff' }} />,
  'image/jpg': <FileImageOutlined style={{ fontSize: 64, color: '#1890ff' }} />,
  'application/msword': <FileWordOutlined style={{ fontSize: 64, color: '#2f54eb' }} />,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': <FileWordOutlined style={{ fontSize: 64, color: '#2f54eb' }} />,
  'application/vnd.ms-excel': <FileExcelOutlined style={{ fontSize: 64, color: '#52c41a' }} />,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': <FileExcelOutlined style={{ fontSize: 64, color: '#52c41a' }} />,
};

const formatFileSize = (bytes) => {
  if (!bytes) return 'Unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const SharedDocumentView = () => {
  const { token } = useParams();
  const [loading, setLoading] = useState(true);
  const [documentData, setDocumentData] = useState(null);
  const [error, setError] = useState(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState(null);
  const [blobUrl, setBlobUrl] = useState(null);
  const [blobLoading, setBlobLoading] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  // Protected-viewer page navigation (used when copy/print is restricted).
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(1);

  // The org's copy/print restrictions, surfaced by the share endpoint so this
  // public viewer enforces the same policy as the logged-in app.
  const printRestriction = !!documentData?.security?.printRestriction;
  const copyProtection = !!documentData?.security?.copyProtection;
  // When either is on, a PDF must be shown in the protected canvas viewer
  // (react-pdf, no selectable text layer) instead of the browser's native
  // viewer, and the "new tab"/"fullscreen" escapes are hidden.
  const pdfProtected = printRestriction || copyProtection;

  // Stream the file through the backend proxy so the S3 URL is never exposed
  // and we avoid S3 CORS issues in the browser.
  const createBlobUrl = async (fileType) => {
    try {
      setBlobLoading(true);
      const resp = await axios.get(`${API_BASE}/share/download/${token}`, { responseType: 'blob' });
      const blob = new Blob([resp.data], { type: fileType || resp.data.type });
      const url = URL.createObjectURL(blob);
      setBlobUrl(url);
      return url;
    } catch {
      console.error('Failed to create blob URL');
      return null;
    } finally {
      setBlobLoading(false);
    }
  };

  const fetchDocument = async (pwd = null) => {
    try {
      setLoading(true);
      setError(null);

      let response;
      if (pwd) {
        response = await axios.post(`${API_BASE}/share/access/${token}`, { password: pwd });
      } else {
        response = await axios.get(`${API_BASE}/share/access/${token}`);
      }

      const data = response.data.data;
      setDocumentData(data);
      setNeedsPassword(false);

      // Stream file through the backend proxy for preview (avoids S3 CORS)
      const ft = data.document?.fileType?.toLowerCase() || '';
      if (ft.includes('pdf') || ft.includes('image')) {
        createBlobUrl(data.document.fileType);
      }
    } catch (err) {
      const status = err.response?.status;
      const msg = err.response?.data?.message || 'Something went wrong';

      if (status === 401 && msg.toLowerCase().includes('password')) {
        setNeedsPassword(true);
        setError(null);
        // Distinguish "password required" (first visit, no password sent yet)
        // from "wrong password" (a password was submitted but rejected).
        if (pwd) {
          setPasswordError('Incorrect password. Please try again.');
        } else {
          setPasswordError(null);
        }
      } else if (status === 410) {
        setError({ type: 'expired', message: msg });
      } else if (status === 404) {
        setError({ type: 'notfound', message: msg });
      } else {
        setError({ type: 'error', message: msg });
      }
    } finally {
      setLoading(false);
    }
  };

  // Cleanup blob URL on unmount
  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  useEffect(() => {
    fetchDocument();
  }, [token]);

  // Print Restriction — block Ctrl+P and blank the page on print, so a shared
  // document can't be printed when the org has printing disabled.
  useEffect(() => {
    if (!printRestriction) return;
    const style = window.document.createElement('style');
    style.id = 'odms-share-print-block';
    style.textContent = '@media print { body * { display: none !important; } body::after { content: "Printing is disabled for this document"; display: block !important; font-size: 24px; text-align: center; padding: 100px; } }';
    window.document.head.appendChild(style);
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase() === 'p') {
        e.preventDefault();
        message.warning('Printing is restricted for this document.');
      }
    };
    const onBefore = () => message.warning('Printing is restricted for this document.');
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeprint', onBefore);
    return () => {
      window.document.getElementById('odms-share-print-block')?.remove();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeprint', onBefore);
    };
  }, [printRestriction]);

  // Copy Protection — disable selection, right-click and Ctrl+C/A/X, and clear
  // whatever reaches the clipboard.
  useEffect(() => {
    if (!copyProtection) return;
    const style = window.document.createElement('style');
    style.id = 'odms-share-copy-block';
    style.textContent = 'body, body * { user-select: none !important; -webkit-user-select: none !important; -ms-user-select: none !important; } input, textarea { user-select: text !important; -webkit-user-select: text !important; }';
    window.document.head.appendChild(style);
    const onCtx = (e) => { e.preventDefault(); message.warning('Copying is restricted for this document.'); };
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'a', 'x'].includes(e.key?.toLowerCase())) {
        e.preventDefault();
        message.warning('Copying is restricted for this document.');
      }
    };
    const onCopy = (e) => {
      e.preventDefault();
      if (e.clipboardData) e.clipboardData.setData('text/plain', '');
      message.warning('Copying is restricted for this document.');
    };
    window.document.addEventListener('contextmenu', onCtx);
    window.addEventListener('keydown', onKey);
    window.document.addEventListener('copy', onCopy);
    window.document.addEventListener('cut', onCopy);
    return () => {
      window.document.getElementById('odms-share-copy-block')?.remove();
      window.document.removeEventListener('contextmenu', onCtx);
      window.removeEventListener('keydown', onKey);
      window.document.removeEventListener('copy', onCopy);
      window.document.removeEventListener('cut', onCopy);
    };
  }, [copyProtection]);

  const handlePasswordSubmit = async () => {
    if (!password.trim()) {
      setPasswordError('Please enter your password to continue.');
      return;
    }
    setPasswordError(null);
    setPasswordLoading(true);
    await fetchDocument(password);
    setPasswordLoading(false);
  };

  const handleOpenNewTab = () => {
    if (blobUrl) {
      window.open(blobUrl, '_blank');
    }
  };

  const handleDownload = async () => {
    if (!documentData) return;
    try {
      // Stream through backend proxy to avoid exposing S3 URL and CORS issues.
      // `download=1` signals download intent so the backend can reject it for
      // view-only links.
      const resp = await axios.get(`${API_BASE}/share/download/${token}?download=1`, { responseType: 'blob' });
      const doc = documentData.document;
      downloadBlob(resp, doc.title, doc.fileType);
      message.success('Download started.');
    } catch (err) {
      const status = err?.response?.status;
      if (status === 403) {
        message.warning('This link is view-only. Downloading is not permitted.');
      } else {
        message.error('Unable to download file. Please try again.');
      }
    }
  };

  const getFileIcon = (fileType) => {
    return FILE_ICONS[fileType] || <FileOutlined style={{ fontSize: 64, color: '#8c8c8c' }} />;
  };

  // Loading state
  if (loading && !needsPassword) {
    return (
      <div style={styles.container}>
        <Card style={styles.card}>
          <div style={styles.center}>
            <Spin size="large" tip="Loading shared document..." />
          </div>
        </Card>
      </div>
    );
  }

  // Error states
  if (error) {
    const errorConfig = {
      expired: {
        status: 'warning',
        icon: <ClockCircleOutlined />,
        title: 'Link Expired',
        subTitle: error.message || 'This share link has expired and is no longer accessible.',
      },
      notfound: {
        status: '404',
        icon: <StopOutlined />,
        title: 'Link Not Found',
        subTitle: error.message || 'This share link does not exist or has been removed.',
      },
      error: {
        status: 'error',
        title: 'Access Error',
        subTitle: error.message || 'Unable to access this shared document.',
      },
    };

    const cfg = errorConfig[error.type] || errorConfig.error;

    return (
      <div style={styles.container}>
        <Card style={styles.card}>
          <Result
            status={cfg.status}
            title={cfg.title}
            subTitle={cfg.subTitle}
          />
        </Card>
      </div>
    );
  }

  // Password required state
  if (needsPassword) {
    return (
      <div style={styles.container}>
        <Card style={styles.card}>
          <div style={styles.center}>
            <LockOutlined style={{ fontSize: 48, color: '#faad14', marginBottom: 16 }} />
            <Title level={3} style={{ marginBottom: 8 }}>Password Protected</Title>
            <Paragraph type="secondary" style={{ marginBottom: 24 }}>
              This shared document is protected with a password. Please enter the password to continue.
            </Paragraph>
            <Space direction="vertical" style={{ width: '100%', maxWidth: 360 }}>
              {passwordError && (
                <Alert
                  type="error"
                  message={passwordError}
                  showIcon
                  style={{ textAlign: 'left' }}
                />
              )}
              <Input.Password
                size="large"
                placeholder="Enter Password"
                prefix={<LockOutlined />}
                value={password}
                status={passwordError ? 'error' : ''}
                onChange={(e) => { setPassword(e.target.value); if (passwordError) setPasswordError(null); }}
                onPressEnter={handlePasswordSubmit}
              />
              <Button
                type="primary"
                size="large"
                block
                loading={passwordLoading}
                onClick={handlePasswordSubmit}
              >
                Access Document
              </Button>
            </Space>
          </div>
        </Card>
      </div>
    );
  }

  // Document view
  if (documentData) {
    const { document: doc, downloadUrl, permissions } = documentData;
    const canDownload = permissions === 'download' || permissions === 'edit';
    const fileType = doc.fileType?.toLowerCase() || '';
    const isPdf = fileType.includes('pdf');
    const isImage = fileType.includes('image');
    // Word / Excel / PowerPoint — rendered via Microsoft's Office Online
    // embed viewer, which only needs a publicly-fetchable URL (our share/
    // download endpoint already meets that since it's token-auth, not
    // cookie-auth). The viewer doesn't work for image/PDF, so keep those on
    // their own preview branches.
    const isOffice =
      fileType.includes('word') ||
      fileType.includes('msword') ||
      fileType.includes('officedocument.wordprocessingml') ||
      fileType.includes('excel') ||
      fileType.includes('spreadsheet') ||
      fileType.includes('officedocument.spreadsheetml') ||
      fileType.includes('powerpoint') ||
      fileType.includes('presentation') ||
      fileType.includes('officedocument.presentationml');
    // Build an absolute, publicly-reachable URL for the Office viewer. In
    // dev (VITE_API_URL unset) this resolves against the current origin via
    // the Vite proxy; in prod it uses the configured API host.
    const apiOrigin = import.meta.env.VITE_API_URL || window.location.origin;
    const absoluteDownloadUrl = `${apiOrigin}/api/share/download/${token}`;
    const officeViewerUrl = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(absoluteDownloadUrl)}`;
    const hasPreview = ((isPdf || isImage) && blobUrl) || isOffice;

    return (
      <div style={styles.container}>
        <div style={styles.header}>
          <LinkOutlined style={{ fontSize: 20, color: '#1890ff' }} />
          <Text strong style={{ fontSize: 16, marginLeft: 8 }}>Shared Document</Text>
        </div>

        <Card style={styles.card}>
          {/* Document Info */}
          <div style={styles.docHeader}>
            {getFileIcon(doc.fileType)}
            <div style={{ marginLeft: 20, flex: 1 }}>
              <Title level={3} style={{ marginBottom: 4 }}>{doc.title}</Title>
              {doc.description && (
                <Paragraph type="secondary" style={{ marginBottom: 8 }}>{doc.description}</Paragraph>
              )}
              <Space>
                <Tag color="blue">{doc.fileType || 'Unknown type'}</Tag>
                <Tag>{formatFileSize(doc.fileSize)}</Tag>
                <Tag color={canDownload ? 'green' : 'orange'}>
                  {canDownload ? 'View & Download' : 'View Only'}
                </Tag>
              </Space>
            </div>
          </div>

          <Divider />

          {/* Action Buttons */}
          <Space style={{ marginBottom: 16 }}>
            {/* Fullscreen renders a PDF in a native iframe (unprotected), so hide
                it for PDFs when copy/print is restricted. Images stay allowed —
                fullscreen images are on this same page, so the protection applies. */}
            {hasPreview && !(pdfProtected && isPdf) && (
              <Button
                type="primary"
                icon={<ExpandOutlined />}
                onClick={() => setFullscreen(true)}
              >
                Fullscreen View
              </Button>
            )}
            {/* Opening the raw blob in a new tab exposes the browser's native
                viewer (with print/save/download + selectable text). Only offer it
                when the link grants download AND no copy/print restriction is on
                — otherwise it bypasses view-only and the copy/print policy. */}
            {hasPreview && canDownload && !pdfProtected && (
              <Button
              type="primary"
                icon={<EyeOutlined />}
                onClick={handleOpenNewTab}
              >
                Open in New Tab
              </Button>
            )}
            {canDownload && (
              <Button
                // type={hasPreview ? 'default' : 'primary'}
                type="primary"
                icon={<DownloadOutlined />}
                onClick={handleDownload}
              >
                Download
              </Button>
            )}
          </Space>

          {/* Loading blob */}
          {(isPdf || isImage) && blobLoading && (
            <div style={{ ...styles.center, padding: '40px 0' }}>
              <Spin tip="Loading preview..." />
            </div>
          )}

          {/* Inline Preview for PDFs */}
          {isPdf && blobUrl && (
            <>
              <Divider>Document Preview</Divider>
              {pdfProtected ? (
                // Protected canvas viewer — no selectable text layer, and the
                // page's copy/print blocking applies (unlike a native iframe
                // viewer, which is a separate browsing context that escapes it).
                <div style={{ ...styles.previewContainer, maxHeight: 640, overflow: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 8 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 8 }}>
                    <Button size="small" disabled={pdfPage <= 1} onClick={() => setPdfPage((p) => Math.max(1, p - 1))}>Previous</Button>
                    <Text type="secondary">Page {pdfPage} of {pdfTotalPages}</Text>
                    <Button size="small" disabled={pdfPage >= pdfTotalPages} onClick={() => setPdfPage((p) => Math.min(pdfTotalPages, p + 1))}>Next</Button>
                  </div>
                  <PdfPreview
                    fileUrl={blobUrl}
                    mimeType={doc.fileType}
                    currentPage={pdfPage}
                    positions={[]}
                    onPositionChange={() => {}}
                    onTotalPagesChange={(n) => setPdfTotalPages(n || 1)}
                  />
                </div>
              ) : (
                <div style={styles.previewContainer}>
                  <iframe
                    src={`${blobUrl}#toolbar=0&navpanes=0`}
                    style={styles.pdfPreview}
                    title="Document Preview"
                  />
                </div>
              )}
            </>
          )}

          {/* Inline Preview for Images */}
          {isImage && blobUrl && (
            <>
              <Divider>Document Preview</Divider>
              <div style={styles.previewContainer}>
                <img
                  src={blobUrl}
                  alt={doc.title}
                  style={styles.imagePreview}
                />
              </div>
            </>
          )}

          {/* Inline preview for Word / Excel / PowerPoint via Microsoft's
              Office Online embed viewer. The viewer fetches the file from
              our public share endpoint and renders it server-side, so the
              user sees the actual document content right in the page. */}
          {isOffice && (
            <>
              <Divider>Document Preview</Divider>
              <div style={styles.previewContainer}>
                <iframe
                  src={officeViewerUrl}
                  style={styles.pdfPreview}
                  title="Document Preview"
                  allowFullScreen
                />
              </div>
            </>
          )}

          {/* No preview available — only for genuinely unsupported types
              (text, archives, unknown). PDF/image/Office all have dedicated
              branches above. */}
          {!isPdf && !isImage && !isOffice && (
            <div style={{ ...styles.center, padding: '40px 0' }}>
              {getFileIcon(doc.fileType)}
              <Text type="secondary" style={{ marginTop: 16 }}>
                Preview not available for this file type.
                {canDownload ? ' Click download to access the file.' : ''}
              </Text>
            </div>
          )}
        </Card>

        <div style={styles.footer}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Shared securely via Dizola - Office Document Management System
          </Text>
        </div>

        {/* Fullscreen Overlay */}
        {fullscreen && (isOffice || blobUrl) && (
          <div style={styles.fullscreenOverlay}>
            <div style={styles.fullscreenHeader}>
              <Text strong style={{ color: '#fff', fontSize: 16 }}>{doc.title}</Text>
              <Button
                type="text"
                icon={<CloseOutlined style={{ color: '#fff', fontSize: 20 }} />}
                onClick={() => setFullscreen(false)}
                style={{ color: '#fff' }}
              />
            </div>
            <div style={styles.fullscreenContent}>
              {isOffice ? (
                <iframe
                  src={officeViewerUrl}
                  style={{ width: '100%', height: '100%', border: 'none' }}
                  title="Document Fullscreen"
                  allowFullScreen
                />
              ) : isPdf ? (
                <iframe
                  src={`${blobUrl}#toolbar=0&navpanes=0`}
                  style={{ width: '100%', height: '100%', border: 'none' }}
                  title="Document Fullscreen"
                />
              ) : (
                <img
                  src={blobUrl}
                  alt={doc.title}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
};

const styles = {
  container: {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    padding: '40px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    marginBottom: 24,
    color: '#fff',
  },
  card: {
    width: '100%',
    maxWidth: 800,
    borderRadius: 12,
    boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
  },
  center: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '40px 0',
    textAlign: 'center',
  },
  docHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    padding: '8px 0',
  },
  previewContainer: {
    width: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    border: '1px solid #f0f0f0',
  },
  pdfPreview: {
    width: '100%',
    height: 600,
    border: 'none',
  },
  imagePreview: {
    width: '100%',
    maxHeight: 600,
    objectFit: 'contain',
  },
  footer: {
    marginTop: 24,
    textAlign: 'center',
  },
  fullscreenOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: 'rgba(0,0,0,0.92)',
    zIndex: 9999,
    display: 'flex',
    flexDirection: 'column',
  },
  fullscreenHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '12px 24px',
    background: 'rgba(0,0,0,0.5)',
  },
  fullscreenContent: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    overflow: 'auto',
  },
};

export default SharedDocumentView;
