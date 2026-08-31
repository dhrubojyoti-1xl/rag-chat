import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Card, Button, Space, message, Typography, Row, Col, Upload, Image,
  Popconfirm, Empty, Spin, Badge, Tooltip, Input,
} from 'antd';
import {
  UploadOutlined, DeleteOutlined, StarOutlined, StarFilled,
  EditOutlined, PlusOutlined, CheckOutlined, CloseOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import UpgradeGate from '../../components/common/UpgradeGate.jsx';
import signatureService from '../../services/signature.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { getErrorMessage, toastMessages, validateName } from '../../utils/validation.js';

const { Text, Title } = Typography;

const ACCEPTED_SIGNATURE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
// Extension fallback for files where the browser can't read a MIME type
// (e.g. renamed files, some scanned images, files from certain camera
// apps). If MIME is empty/unknown but the extension matches, we still
// accept — the backend re-validates anyway.
const ACCEPTED_SIGNATURE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];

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

const SignatureManagement = () => {
  const [signatures, setSignatures] = useState([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const canvasRef = useRef(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [lastPos, setLastPos] = useState({ x: 0, y: 0 });
  const { selectedOrgId } = useOrgContextStore();

  const fetchSignatures = useCallback(async () => {
    setLoading(true);
    try {
      const res = await signatureService.getMySignatures();
      const sigs = extractArray(res);
      // Sort: default signature always first, then by newest
      sigs.sort((a, b) => {
        if (a.isDefault && !b.isDefault) return -1;
        if (!a.isDefault && b.isDefault) return 1;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
      setSignatures(sigs);
    } catch {
      message.error('Unable to load signatures. Please try again.');
      setSignatures([]);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  useEffect(() => { fetchSignatures(); }, [fetchSignatures]);

  const uploadSignatureFile = async (file) => {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('signature', file);
      await signatureService.uploadSignature(formData);
      message.success(toastMessages.signatureUploaded);
      fetchSignatures();
    } catch (error) {
      message.error(getErrorMessage(error, 'Upload failed'));
    } finally {
      setUploading(false);
    }
  };

  // Validate the chosen file here rather than via the Upload `accept` prop:
  // antd silently drops files that don't match `accept` (before any handler
  // runs), so an unsupported pick — e.g. a .txt chosen via "All files" —
  // would vanish with no feedback. Validating in beforeUpload guarantees a
  // clear error. Returning false prevents antd's own upload; we POST manually.
  const handleBeforeUpload = (file) => {
    // Two-layer check: prefer the browser-reported MIME (accurate for most
    // files) but fall back to extension when MIME is empty or unusual.
    // Camera-taken photos, files from certain scanning apps, or renamed
    // files sometimes report an empty `file.type` — extension fallback
    // stops those from being wrongly rejected. Backend re-validates.
    const name = (file.name || '').toLowerCase();
    const mimeOk = ACCEPTED_SIGNATURE_TYPES.includes(file.type);
    const extOk = ACCEPTED_SIGNATURE_EXTS.some((ext) => name.endsWith(ext));
    if (!mimeOk && !extOk) {
      // Surface the detected type so users know what to convert from.
      const detected = file.type || (name.match(/\.[^.]+$/)?.[0] || 'unknown');
      message.error(
        `Unsupported file type (${detected}). Please upload a PNG, JPEG, or WebP image.`,
      );
      return Upload.LIST_IGNORE;
    }
    uploadSignatureFile(file);
    return false;
  };

  const handleSetDefault = async (id) => {
    try {
      await signatureService.setDefault(id);
      message.success('Default signature updated.');
      fetchSignatures();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to set default'));
    }
  };

  const handleDelete = async (id) => {
    try {
      await signatureService.deleteSignature(id);
      message.success(toastMessages.signatureDeleted);
      fetchSignatures();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete'));
    }
  };

  // Rename signature
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const startRename = (sig) => {
    setRenamingId(sig.id);
    setRenameValue(sig.name || 'Signature');
  };

  const cancelRename = () => {
    setRenamingId(null);
    setRenameValue('');
  };

  const handleRename = async (id) => {
    const trimmed = renameValue.trim();
    // Rejects empty, too-short/long, emojis, all-symbol names, and
    // filesystem-illegal characters. Same rules as folder/category names so
    // signatures can't be the back door for invalid input.
    const error = validateName(trimmed, 'Signature name', { minLen: 2, maxLen: 50 });
    if (error) {
      message.warning(error);
      return;
    }
    try {
      await signatureService.renameSignature(id, trimmed);
      message.success('Signature renamed successfully.');
      setRenamingId(null);
      setRenameValue('');
      fetchSignatures();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to rename signature'));
    }
  };

  // Drawing canvas handlers
  const initCanvas = () => {
    setDrawMode(true);
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
      }
    }, 100);
  };

  const startDraw = (e) => {
    setIsDrawing(true);
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    setLastPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const draw = (e) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    ctx.beginPath();
    ctx.moveTo(lastPos.x, lastPos.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    setLastPos({ x, y });
  };

  const stopDraw = () => setIsDrawing(false);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  };

  // Check if canvas has any drawn content (not just blank white)
  const isCanvasBlank = () => {
    const canvas = canvasRef.current;
    if (!canvas) return true;
    const ctx = canvas.getContext('2d');
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imageData.data;
    // Check if all pixels are white (255, 255, 255) — meaning nothing was drawn
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (r !== 255 || g !== 255 || b !== 255) {
        return false; // Found a non-white pixel, canvas has content
      }
    }
    return true; // All pixels are white, canvas is blank
  };

  const saveDrawnSignature = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Validate that the user has actually drawn something
    if (isCanvasBlank()) {
      message.warning('Please draw a signature before saving. The canvas is empty.');
      return;
    }

    setUploading(true);
    // The upload happens inside the async toBlob callback, so errors must be
    // handled there — the outer scope can't catch a rejected upload.
    canvas.toBlob(async (blob) => {
      try {
        const formData = new FormData();
        formData.append('signature', blob, 'drawn-signature.png');
        await signatureService.uploadSignature(formData);
        message.success(toastMessages.signatureUploaded);
        setDrawMode(false);
        fetchSignatures();
      } catch (error) {
        message.error(getErrorMessage(error, 'Unable to save drawn signature. Please try again.'));
      } finally {
        setUploading(false);
      }
    }, 'image/png');
  };

  return (
    <UpgradeGate feature="esignatures" mode="page">
    <div>
      <PageHeader
        title="My Signatures"
        subtitle="Upload or draw your signatures for document signing"
        breadcrumbs={[{ label: 'E-Signatures' }, { label: 'My Signatures' }]}
      />

      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={12}>
          <Card title="Upload Signature Image" size="small" style={{ height: '100%' }}>
            <Upload
              showUploadList={false}
              beforeUpload={handleBeforeUpload}
              disabled={uploading}
            >
              <Button icon={<UploadOutlined />} loading={uploading} type="primary">
                Upload Signature Image
              </Button>
            </Upload>
            <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
              PNG, JPEG, or WebP. Max 2MB. Transparent background recommended.
            </Text>
          </Card>
        </Col>
        <Col span={12}>
          <Card title="Draw Signature" size="small" style={{ height: '100%' }}>
            {!drawMode ? (
              <>
                <Button icon={<EditOutlined />} onClick={initCanvas} type="primary">
                  Open Drawing Pad
                </Button>
                <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                  Use your mouse to draw a signature on the canvas.
                </Text>
              </>
            ) : (
              <div style={{ position: 'relative' }}>
                <div style={{ position: 'relative', width: 'fit-content', overflow: 'hidden', borderRadius: 4, marginBottom: 12 }}>
                  <canvas
                    ref={canvasRef}
                    width={400}
                    height={150}
                    style={{
                      border: '1px solid #d9d9d9',
                      borderRadius: 4,
                      cursor: 'crosshair',
                      display: 'block',
                      position: 'relative',
                      zIndex: 1,
                      isolation: 'isolate',
                    }}
                    onMouseDown={startDraw}
                    onMouseMove={draw}
                    onMouseUp={stopDraw}
                    onMouseLeave={stopDraw}
                  />
                </div>
                <Space style={{ position: 'relative', zIndex: 2 }}>
                  <Button type="primary" onClick={saveDrawnSignature} loading={uploading}>Save</Button>
                  <Button onClick={clearCanvas}>Clear</Button>
                  <Button onClick={() => setDrawMode(false)}>Cancel</Button>
                </Space>
              </div>
            )}
          </Card>
        </Col>
      </Row>

      <Card title={`Saved Signatures (${signatures.length})`}>
        <Spin spinning={loading}>
          {signatures.length === 0 ? (
            <Empty description="No signatures yet. Upload or draw one above." />
          ) : (
            <Row gutter={[16, 16]}>
              {signatures.map((sig) => (
                <Col xs={24} sm={12} md={8} lg={6} key={sig.id}>
                  <Card
                    size="small"
                    className="signature-card"
                    style={{
                      border: 'none',
                      borderRadius: 8,
                      boxShadow: `0 0 0 1px ${sig.isDefault ? '#1890ff' : '#d9d9d9'}`,
                      transition: 'box-shadow 0.3s ease',
                    }}
                    cover={
                      <div style={{ padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <div style={{
                          width: '100%',
                          height: 90,
                          background: '#fff',
                          border: '1px solid #e8e8e8',
                          borderRadius: 4,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          overflow: 'hidden',
                          padding: 6,
                        }}>
                          {sig.imageUrl ? (
                            <Image
                              src={sig.imageUrl}
                              alt="Signature"
                              style={{ width: '100%', maxHeight: 76, objectFit: 'contain' }}
                              preview={{ mask: 'Preview' }}
                            />
                          ) : (
                            <Text type="secondary">No preview</Text>
                          )}
                        </div>
                      </div>
                    }
                    actions={[
                      <Tooltip title={sig.isDefault ? 'Default Signature' : 'Set as Default'} key="default">
                        <Button
                          type="text"
                          icon={sig.isDefault ? <StarFilled style={{ color: '#faad14' }} /> : <StarOutlined />}
                          onClick={() => handleSetDefault(sig.id)}
                          disabled={sig.isDefault}
                        />
                      </Tooltip>,
                      <Tooltip title="Rename Signature" key="rename">
                        <Button
                          type="text"
                          icon={<EditOutlined />}
                          onClick={() => startRename(sig)}
                        />
                      </Tooltip>,
                      <Tooltip title="Delete Signature" key="delete">
                        <Popconfirm title="Delete this signature?" onConfirm={() => handleDelete(sig.id)} okText="Delete" okButtonProps={{ danger: true }}>
                          <Button type="text" danger icon={<DeleteOutlined />} />
                        </Popconfirm>
                      </Tooltip>,
                    ]}
                  >
                    <Card.Meta
                      title={
                        renamingId === sig.id ? (
                          <Space size={4}>
                            <Input
                              size="small"
                              value={renameValue}
                              // Strip leading whitespace FIRST, then apply the
                              // 50-char cap. The DOM's `maxLength` attribute
                              // truncates BEFORE onChange fires — so a paste
                              // of "     " + 50 chars would be clipped to
                              // "     " + 45 chars by the browser, and the
                              // whitespace strip below would then produce
                              // only 45 usable characters. Doing both in
                              // onChange (without setting maxLength on the
                              // DOM) guarantees the user always gets 50
                              // usable chars regardless of leading whitespace.
                              onChange={(e) =>
                                setRenameValue(
                                  e.target.value.replace(/^\s+/, '').slice(0, 50),
                                )
                              }
                              onPressEnter={() => handleRename(sig.id)}
                              style={{ width: 120 }}
                              autoFocus
                            />
                            <Button type="text" size="small" icon={<CheckOutlined style={{ color: '#52c41a' }} />} onClick={() => handleRename(sig.id)} />
                            <Button type="text" size="small" icon={<CloseOutlined />} onClick={cancelRename} />
                          </Space>
                        ) : (
                          <Space style={{ maxWidth: '100%', minWidth: 0, display: 'flex' }}>
                            {sig.isDefault && <Badge status="processing" />}
                            {/* ellipsis + tooltip keeps a long name from
                                blowing out the card width — exactly the
                                misalignment the tester reported. */}
                            <Text
                              strong={sig.isDefault}
                              type={sig.isDefault ? undefined : 'secondary'}
                              ellipsis={{ tooltip: sig.name || 'Signature' }}
                              style={{ maxWidth: sig.isDefault ? 180 : 220 }}
                            >
                              {sig.name || 'Signature'}
                            </Text>
                            {sig.isDefault && <Text type="secondary" style={{ fontSize: 11 }}>(Default)</Text>}
                          </Space>
                        )
                      }
                      description={<Text type="secondary" style={{ fontSize: 12 }}>{new Date(sig.createdAt).toLocaleDateString()}</Text>}
                    />
                  </Card>
                </Col>
              ))}
            </Row>
          )}
        </Spin>
      </Card>
    </div>
    </UpgradeGate>
  );
};

export default SignatureManagement;
