import { useState, useRef, useCallback, useEffect } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import { Rnd } from 'react-rnd';
import { Spin, Alert, Button, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';

import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

const { Text } = Typography;

const RENDER_WIDTH = 580;

/**
 * PdfPreview — renders a PDF/image with draggable signature overlays.
 *
 * Props:
 *  fileUrl            — presigned S3 URL or object URL
 *  mimeType           — document MIME type
 *  signatureImageUrl  — presigned URL for signature image preview
 *  currentPage        — page number being viewed (1-indexed)
 *  positions          — array of { page, x, y, width, height } (pdf-lib coords)
 *  onPositionChange   — (pageNum, newPos) => void   — update a single page's position
 *  onTotalPagesChange — (numPages) => void
 */
const PdfPreview = ({
  fileUrl,
  mimeType,
  signatureImageUrl,
  currentPage,
  positions,
  onPositionChange,
  onTotalPagesChange,
}) => {
  const containerRef = useRef(null);
  const [pdfProxy, setPdfProxy] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [pageDimensions, setPageDimensions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isPdf = mimeType?.toLowerCase().includes('pdf');
  const isImage =
    mimeType?.toLowerCase().includes('image/') ||
    mimeType?.toLowerCase().includes('jpeg') ||
    mimeType?.toLowerCase().includes('jpg') ||
    mimeType?.toLowerCase().includes('png');

  // Scale factor: rendered pixel width / actual PDF point width
  const scale = pageDimensions ? RENDER_WIDTH / pageDimensions.width : 1;
  const renderHeight = pageDimensions ? pageDimensions.height * scale : 400;

  // Cap the signature box so it can't be resized to cover the whole document.
  // A signature is a small region, so limit it to a fraction of the page: 60%
  // of the width and 25% of the height. The default placement is ~34% × ~10%
  // of an A4 page, so this still leaves generous room to enlarge it.
  const maxSigWidth = RENDER_WIDTH * 0.6;
  const maxSigHeight = renderHeight * 0.25;

  // Find the position for the page actually being rendered. We use
  // safeCurrentPage further below to render `<Page pageNumber>`, so we MUST
  // match the placement on the same number — otherwise an out-of-range
  // currentPage prop would let the placement bleed onto a clamped page.
  // Coerce both sides to numbers so a stored "1" still matches numeric 1.
  const currentPageNum = Math.max(
    1,
    Math.min(Number(currentPage) || 1, numPages || Number(currentPage) || 1),
  );
  const pagePosition = positions.find((p) => Number(p.page) === currentPageNum);

  // Convert PDF coordinates (origin bottom-left) to screen coordinates (origin top-left)
  const pdfToScreen = useCallback(
    (pdfX, pdfY, pdfW, pdfH) => {
      if (!pageDimensions) return { x: 50, y: 50, width: 150, height: 60 };
      return {
        x: pdfX * scale,
        y: (pageDimensions.height - pdfY - pdfH) * scale,
        width: pdfW * scale,
        height: pdfH * scale,
      };
    },
    [pageDimensions, scale],
  );

  // Convert screen coordinates to PDF coordinates. Clamp the output so a
  // drag/resize near the page edges can never produce negative coordinates,
  // which would fail the backend Joi schema (x/y >= 0, w/h >= 10) and surface
  // as a generic "Validation error" the user can't act on.
  const screenToPdf = useCallback(
    (screenX, screenY, screenW, screenH) => {
      if (!pageDimensions) return { x: 100, y: 100, width: 200, height: 80 };
      const pdfW = Math.max(10, screenW / scale);
      const pdfH = Math.max(10, screenH / scale);
      const pdfX = Math.max(0, Math.min(screenX / scale, pageDimensions.width - pdfW));
      const pdfY = Math.max(
        0,
        Math.min(
          pageDimensions.height - screenY / scale - pdfH,
          pageDimensions.height - pdfH,
        ),
      );
      return { x: pdfX, y: pdfY, width: pdfW, height: pdfH };
    },
    [pageDimensions, scale],
  );

  // Screen position for overlay (only if this page has a signature)
  const screenPos = pagePosition
    ? pdfToScreen(pagePosition.x, pagePosition.y, pagePosition.width, pagePosition.height)
    : null;

  // PDF document loaded
  const onDocumentLoadSuccess = (pdf) => {
    setNumPages(pdf.numPages);
    setPdfProxy(pdf);
    if (onTotalPagesChange) onTotalPagesChange(pdf.numPages);
  };

  // Immediately stop loading for unsupported file types (not PDF, not image)
  useEffect(() => {
    if (!isPdf && !isImage) {
      setLoading(false);
    }
  }, [isPdf, isImage]);

  // Update page dimensions when page changes or PDF loads. Clear the previous
  // page's dimensions FIRST so screenPos can't render against the old page's
  // viewport while the new page's dimensions are being fetched (which would
  // briefly show the overlay on the wrong page during navigation).
  useEffect(() => {
    if (!pdfProxy || !isPdf) return;
    setPageDimensions(null);
    const pageNum = Math.max(1, Math.min(currentPage || 1, numPages || 1));
    pdfProxy.getPage(pageNum).then((page) => {
      const viewport = page.getViewport({ scale: 1 });
      setPageDimensions({ width: viewport.width, height: viewport.height });
      setLoading(false);
    });
  }, [pdfProxy, currentPage, numPages, isPdf]);

  const onDocumentLoadError = (err) => {
    console.error('PDF load error:', err);
    const errorMsg = err?.message || '';
    if (errorMsg.includes('worker') || errorMsg.includes('Worker')) {
      setError('Failed to load PDF viewer. Please refresh the page and try again.');
    } else if (errorMsg.includes('password')) {
      setError('This PDF is password-protected and cannot be previewed.');
    } else if (errorMsg.includes('Invalid') || errorMsg.includes('corrupt')) {
      setError('The PDF file appears to be corrupted or invalid. Please contact the document owner.');
    } else {
      setError('Failed to load PDF document. Please try again or contact support if the issue persists.');
    }
    setLoading(false);
  };

  // Image load handler — mirror backend A4 sizing logic
  const onImageLoad = (e) => {
    const naturalW = e.target.naturalWidth;
    const naturalH = e.target.naturalHeight;
    const maxW = 595;
    const maxH = 842;
    const scaleW = maxW / naturalW;
    const scaleH = maxH / naturalH;
    const s = Math.min(scaleW, scaleH, 1);
    const imgW = naturalW * s;
    const imgH = naturalH * s;
    setPageDimensions({
      width: Math.max(imgW, maxW),
      height: Math.max(imgH, maxH),
    });
    setLoading(false);
  };

  // Drag stop — update this page's position
  const handleDragStop = (e, d) => {
    if (!pagePosition) return;
    const pdfPos = screenToPdf(d.x, d.y, screenPos.width, screenPos.height);
    onPositionChange(currentPageNum, {
      ...pagePosition,
      x: Math.round(pdfPos.x * 100) / 100,
      y: Math.round(pdfPos.y * 100) / 100,
    });
  };

  // Resize stop — update this page's position + size
  const handleResizeStop = (e, direction, ref, delta, pos) => {
    if (!pagePosition) return;
    const newScreenW = parseFloat(ref.style.width);
    const newScreenH = parseFloat(ref.style.height);
    const pdfPos = screenToPdf(pos.x, pos.y, newScreenW, newScreenH);
    onPositionChange(currentPageNum, {
      ...pagePosition,
      x: Math.round(pdfPos.x * 100) / 100,
      y: Math.round(pdfPos.y * 100) / 100,
      width: Math.round(pdfPos.width * 100) / 100,
      height: Math.round(pdfPos.height * 100) / 100,
    });
  };

  const safeCurrentPage = Math.max(1, Math.min(currentPage || 1, numPages || 1));

  const handleRetry = () => {
    setError(null);
    setLoading(true);
    setPdfProxy(null);
    setPageDimensions(null);
    // Force re-render by briefly clearing and restoring (Document component re-mounts)
  };

  if (error) {
    return (
      <Alert
        type="error"
        message="Document Preview Error"
        description={error}
        showIcon
        action={
          <Button size="small" icon={<ReloadOutlined />} onClick={handleRetry}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          display: 'inline-block',
          border: '1px solid #d9d9d9',
          background: '#fff',
          overflow: 'hidden',
          width: RENDER_WIDTH,
          minHeight: loading ? 400 : renderHeight,
        }}
      >
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 400 }}>
            <Spin tip="Loading preview..." />
          </div>
        )}

        {isPdf && (
          <Document
            file={fileUrl}
            onLoadSuccess={onDocumentLoadSuccess}
            onLoadError={onDocumentLoadError}
            loading=""
          >
            <Page
              pageNumber={safeCurrentPage}
              width={RENDER_WIDTH}
              renderTextLayer={false}
              renderAnnotationLayer={false}
            />
          </Document>
        )}

        {isImage && (
          <img
            src={fileUrl}
            alt="Document"
            onLoad={onImageLoad}
            style={{ width: RENDER_WIDTH, display: 'block' }}
          />
        )}

        {!isPdf && !isImage && !loading && (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <Alert
              type="error"
              message="Unsupported File Type"
              description="E-signatures can only be applied to PDF and image files. This file type (e.g., Excel, Word, PowerPoint) cannot be previewed or signed. Please convert the document to PDF before requesting a signature."
              showIcon
            />
          </div>
        )}

        {/* Draggable signature overlay — only shown if this page has a placement.
            Keying by currentPageNum forces React to fully remount the Rnd on
            page change, so react-rnd can't carry its internal position state
            from the previous page into the new one. */}
        {pageDimensions && screenPos && (
          <Rnd
            key={`sig-rnd-page-${currentPageNum}`}
            position={{ x: screenPos.x, y: screenPos.y }}
            size={{ width: screenPos.width, height: screenPos.height }}
            onDragStop={handleDragStop}
            onResizeStop={handleResizeStop}
            bounds="parent"
            lockAspectRatio={false}
            minWidth={40}
            minHeight={16}
            maxWidth={maxSigWidth}
            maxHeight={maxSigHeight}
            style={{
              border: '2px dashed #1890ff',
              background: 'rgba(24, 144, 255, 0.05)',
              cursor: 'move',
              zIndex: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {signatureImageUrl ? (
              <img
                src={signatureImageUrl}
                alt="Signature preview"
                draggable={false}
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  pointerEvents: 'none',
                  opacity: 0.75,
                }}
              />
            ) : (
              <Text
                style={{
                  color: '#1890ff',
                  fontSize: 12,
                  fontWeight: 600,
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
              >
                Signature Area
              </Text>
            )}
          </Rnd>
        )}
      </div>

      {/* Helper text */}
      <Text type="secondary" style={{ marginTop: 8, fontSize: 12 }}>
        {screenPos
          ? 'Drag and resize the signature to position it on the document'
          : 'Click "Add Signature to Page" to place a signature on this page'}
      </Text>
    </div>
  );
};

export default PdfPreview;
