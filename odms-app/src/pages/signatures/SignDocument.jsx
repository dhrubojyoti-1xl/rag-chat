import { useState, useEffect, useCallback } from 'react';
import {
  Card, Button, Space, message, Typography, Row, Col, Select,
  Spin, Alert, Tag, Tooltip,
} from 'antd';
import {
  CheckCircleOutlined, ArrowLeftOutlined, FileTextOutlined,
  LeftOutlined, RightOutlined, PlusOutlined, DeleteOutlined,
  EditOutlined,
} from '@ant-design/icons';
import { useParams, useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import PdfPreview from '../../components/signatures/PdfPreview.jsx';
import signatureService from '../../services/signature.service.js';
import { getErrorMessage, toastMessages } from '../../utils/validation.js';

const { Text } = Typography;

const extractArray = (resData) => {
  const d = resData?.data?.data;
  if (!d) return [];
  if (Array.isArray(d)) return d;
  if (typeof d === 'object') {
    const arr = Object.values(d).find((v) => Array.isArray(v));
    if (arr) return arr;
  }
  return [];
};

const DEFAULT_SIG_SIZE = { x: 100, y: 100, width: 200, height: 80 };

// File types that support e-signature (PDF and images only)
const SIGNABLE_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
];

const isSignableFileType = (fileType) => {
  if (!fileType) return false;
  const lower = fileType.toLowerCase();
  return SIGNABLE_MIME_TYPES.some((t) => lower.includes(t)) ||
    lower.includes('pdf') ||
    lower.includes('image/');
};

const SignDocument = () => {
  const { id: requestId } = useParams();
  const navigate = useNavigate();
  const [signatures, setSignatures] = useState([]);
  const [selectedSignatureId, setSelectedSignatureId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [signing, setSigning] = useState(false);
  const [requestInfo, setRequestInfo] = useState(null);

  // Document preview state
  const [fileUrl, setFileUrl] = useState(null);
  const [mimeType, setMimeType] = useState(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);

  // Multi-page signature positions array: [{ page, x, y, width, height }, ...]
  const [positions, setPositions] = useState([]);
  const [unsupportedFileType, setUnsupportedFileType] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Fetch user's signatures
      const sigRes = await signatureService.getMySignatures();
      const sigs = extractArray(sigRes);
      setSignatures(sigs);

      // Auto-select default signature
      const defaultSig = sigs.find((s) => s.isDefault);
      if (defaultSig) setSelectedSignatureId(defaultSig.id);
      else if (sigs.length > 0) setSelectedSignatureId(sigs[0].id);

      // Fetch request details
      const reqRes = await signatureService.getRequests({ type: 'received' });
      const reqs = extractArray(reqRes);
      const req = reqs.find((r) => r.id === requestId);
      if (req) {
        setRequestInfo(req);

        // Preemptively flag unsupported only when we have a known, EXPLICITLY
        // non-signable mime (Word/Excel/PowerPoint). For missing or unknown
        // values we wait for the live Content-Type from the preview fetch
        // below — otherwise we'd false-positive on PDFs whose stored mime
        // field is empty or stale, exactly the case the tester reported.
        const docFileType = req.document?.fileType || '';
        if (docFileType && !isSignableFileType(docFileType)) {
          setUnsupportedFileType(true);
        }

        // Initialize positions from the request's stored signaturePosition
        if (req.signaturePosition) {
          // Support both array (new) and single object (old) formats
          if (Array.isArray(req.signaturePosition)) {
            setPositions(
              req.signaturePosition.map((p) => ({
                page: Number(p.page) || 1,
                x: Number(p.x) || 100,
                y: Number(p.y) || 100,
                width: Number(p.width) || 200,
                height: Number(p.height) || 80,
              })),
            );
          } else {
            setPositions([
              {
                page: Number(req.signaturePosition.page) || 1,
                x: Number(req.signaturePosition.x) || 100,
                y: Number(req.signaturePosition.y) || 100,
                width: Number(req.signaturePosition.width) || 200,
                height: Number(req.signaturePosition.height) || 80,
              },
            ]);
          }
        } else {
          // Default: one signature on page 1
          setPositions([{ page: 1, ...DEFAULT_SIG_SIZE }]);
        }

        // Fetch document through backend for preview (avoids S3 CORS + download restrictions)
        if (req.document?.id) {
          setFileLoading(true);
          try {
            const blobRes = await signatureService.getDocumentPreview(requestId);
            // Detect content type from response headers, blob type, or fall back
            let contentType = blobRes.headers?.['content-type']
              || blobRes.data?.type
              || req.document?.fileType
              || 'application/pdf';
            // Strip charset if present (e.g., "image/jpeg; charset=utf-8" -> "image/jpeg")
            if (contentType.includes(';')) contentType = contentType.split(';')[0].trim();
            const blob = new Blob([blobRes.data], { type: contentType });

            // Validate that we received actual file data (not an empty or error response)
            if (blob.size === 0) {
              message.error('Document preview is empty. The file may have been deleted from storage.');
            } else {
              setFileUrl(URL.createObjectURL(blob));
              setMimeType(contentType);
              // The stored `document.fileType` can drift from the actual file
              // (older uploads with missing/stale mime, version-history files
              // with a different extension, etc.). Re-check against the live
              // Content-Type the backend just served — if THAT says it's a
              // PDF or image, the file IS signable and the "Unsupported" alert
              // shouldn't be shown.
              if (isSignableFileType(contentType)) {
                setUnsupportedFileType(false);
              }
            }
          } catch (error) {
            const errMsg = error?.response?.data?.message
              || error?.message
              || 'Could not load document preview';
            message.error(errMsg);
          } finally {
            setFileLoading(false);
          }
        }
      }
    } catch {
      message.error('Unable to load data. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Does the current page have a signature placement?
  const currentPageHasSignature = positions.some((p) => p.page === currentPage);

  // Add signature to current page
  const handleAddToPage = () => {
    if (currentPageHasSignature) return;
    setPositions((prev) => [...prev, { page: currentPage, ...DEFAULT_SIG_SIZE }]);
  };

  // Remove signature from current page
  const handleRemoveFromPage = () => {
    setPositions((prev) => prev.filter((p) => p.page !== currentPage));
  };

  // Update a specific page's position (called from PdfPreview drag/resize)
  const handlePositionChange = (pageNum, newPos) => {
    setPositions((prev) =>
      prev.map((p) => (p.page === pageNum ? { ...newPos, page: pageNum } : p)),
    );
  };

  const handleSign = async () => {
    if (!selectedSignatureId) {
      message.warning('Please select a signature to continue.');
      return;
    }
    if (positions.length === 0) {
      message.warning('Please add at least one signature placement before continuing.');
      return;
    }

    setSigning(true);
    try {
      await signatureService.signDocument(requestId, {
        signatureId: selectedSignatureId,
        signaturePositions: positions,
      });
      message.success(toastMessages.documentSigned);
      // Redirect to the Signature Requests list (the success toast above carries
      // over) instead of parking the user on a standalone full-page success
      // screen, which read as an empty page.
      navigate('/signatures/requests');
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to sign document'));
    } finally {
      setSigning(false);
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 100 }}>
        <Spin size="large" tip="Loading document..." />
      </div>
    );
  }

  const selectedSig = signatures.find((s) => s.id === selectedSignatureId);
  const signedPages = positions.map((p) => p.page).sort((a, b) => a - b);

  return (
    <div>
      <PageHeader
        title="Sign Document"
        subtitle="Review the document and position your signature on one or more pages"
        breadcrumbs={[{ label: 'E-Signatures' }, { label: 'Signature Requests', link: '/signatures/requests' }, { label: 'Sign Document' }]}
      />

      <Button
        icon={<ArrowLeftOutlined />}
        style={{ marginBottom: 16 }}
        onClick={() => navigate('/signatures/requests')}
      >
        Back to Requests
      </Button>

      <Row gutter={16}>
        {/* Left: Document Preview */}
        <Col xs={24} lg={16}>
          <Card
            title={<Space><FileTextOutlined />Document Preview</Space>}
            bodyStyle={{ padding: 16, textAlign: 'center', background: '#f5f5f5', minHeight: 400 }}
          >
            {fileLoading ? (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  height: 400,
                }}
              >
                <Spin tip="Loading document preview..." size="large" />
              </div>
            ) : fileUrl ? (
              <PdfPreview
                fileUrl={fileUrl}
                mimeType={mimeType}
                signatureImageUrl={selectedSig?.imageUrl}
                currentPage={currentPage}
                positions={positions}
                onPositionChange={handlePositionChange}
                onTotalPagesChange={setTotalPages}
              />
            ) : (
              <Alert
                type="info"
                message="Document preview not available"
                description="You can still sign the document using the controls on the right."
                showIcon
                style={{ margin: 40 }}
              />
            )}
          </Card>
        </Col>

        {/* Right: Controls */}
        <Col xs={24} lg={8}>
          {/* Document Info */}
          <Card size="small" style={{ marginBottom: 12 }}>
            <Row gutter={[8, 6]}>
              <Col span={9}>
                <Text type="secondary">Document:</Text>
              </Col>
              <Col span={15}>
                <Text strong>{requestInfo?.document?.title || 'Unknown'}</Text>
              </Col>
              <Col span={9}>
                <Text type="secondary">Requested By:</Text>
              </Col>
              <Col span={15}>
                <Text>
                  {requestInfo?.requester
                    ? `${requestInfo.requester.firstName} ${requestInfo.requester.lastName}`
                    : '-'}
                </Text>
              </Col>
            </Row>
          </Card>

          {/* Page Navigation */}
          <Card size="small" style={{ marginBottom: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <Button
                icon={<LeftOutlined />}
                size="small"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => p - 1)}
              >
                Prev
              </Button>
              <Text strong>
                Page {currentPage} of {totalPages}
              </Text>
              <Button
                size="small"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                Next <RightOutlined />
              </Button>
            </div>

            {/* Add / Remove signature on current page */}
            {currentPageHasSignature ? (
              <Button
                danger
                icon={<DeleteOutlined />}
                size="small"
                block
                onClick={handleRemoveFromPage}
              >
                Remove Signature from Page {currentPage}
              </Button>
            ) : (
              <Button
                type="dashed"
                icon={<PlusOutlined />}
                size="small"
                block
                onClick={handleAddToPage}
              >
                Add Signature to Page {currentPage}
              </Button>
            )}
          </Card>

          {/* Signature Placements Summary */}
          <Card
            size="small"
            title={
              <Space>
                <EditOutlined />
                <span>Signature Placements ({positions.length})</span>
              </Space>
            }
            style={{ marginBottom: 12 }}
          >
            {positions.length === 0 ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                No signatures placed yet. Navigate to a page and click "Add Signature".
              </Text>
            ) : (
              <Space wrap size={[4, 4]}>
                {signedPages.map((pageNum) => (
                  <Tooltip key={pageNum} title={`Go to page ${pageNum}`}>
                    <Tag
                      color={pageNum === currentPage ? 'blue' : 'default'}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setCurrentPage(pageNum)}
                    >
                      Page {pageNum}
                    </Tag>
                  </Tooltip>
                ))}
              </Space>
            )}
          </Card>

          {/* Signature Selection */}
          <Card title="Select Signature" style={{ marginBottom: 12 }}>
            {signatures.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 20 }}>
                <Text
                  type="secondary"
                  style={{ display: 'block', marginBottom: 12 }}
                >
                  No signatures available
                </Text>
                <Button type="primary" onClick={() => navigate('/signatures')}>
                  Upload Signature
                </Button>
              </div>
            ) : (
              <>
                <Select
                  value={selectedSignatureId}
                  onChange={setSelectedSignatureId}
                  style={{ width: '100%', marginBottom: 16 }}
                  placeholder="Choose a Signature"
                  options={signatures.map((s) => ({
                    value: s.id,
                    label: `${s.name || 'Signature'}${s.isDefault ? ' (Default)' : ''} - ${new Date(s.createdAt).toLocaleDateString()}`,
                  }))}
                />

                {selectedSig?.imageUrl && (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: 12,
                      background: '#fafafa',
                      borderRadius: 8,
                      border: '1px dashed #d9d9d9',
                      marginBottom: 16,
                    }}
                  >
                    <img
                      src={selectedSig.imageUrl}
                      alt="Selected signature"
                      style={{ maxHeight: 60, maxWidth: '100%' }}
                    />
                  </div>
                )}

                {unsupportedFileType && (
                  <Alert
                    type="error"
                    message="Unsupported File Type"
                    description={`E-signatures can only be applied to PDF and image files. This document (${requestInfo?.document?.fileType || 'unknown type'}) cannot be signed. Please ask the requester to convert it to PDF first.`}
                    showIcon
                    style={{ marginBottom: 16, textAlign: 'left' }}
                  />
                )}

                <Button
                  type="primary"
                  icon={<CheckCircleOutlined />}
                  size="large"
                  block
                  onClick={handleSign}
                  loading={signing}
                  disabled={!selectedSignatureId || positions.length === 0 || unsupportedFileType}
                >
                  Sign Document ({positions.length} page{positions.length !== 1 ? 's' : ''})
                </Button>
              </>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default SignDocument;
