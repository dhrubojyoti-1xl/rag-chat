import { useState, useEffect } from 'react';
import {
  Table, Button, Upload, Modal, Form, Input, Space,
  Tag, Tooltip, Popconfirm, message, Typography, Card,
  Badge, Alert, Tabs, Divider, Row, Col,
} from 'antd';
import {
  UploadOutlined, DeleteOutlined, PoweroffOutlined,
  FileWordOutlined, FilePdfOutlined, InfoCircleOutlined,
  EditOutlined, FormOutlined, EyeOutlined,
} from '@ant-design/icons';
import { formatDate, formatFileSize } from '../../utils/helpers.js';
import {
  listTemplates, uploadTemplate, deleteTemplate, bulkDeleteTemplates, toggleTemplate,
  createTemplateFromEditor, updateTemplateInEditor, previewTemplate,
} from '../../services/policyTemplate.service.js';
import PolicyEditor from '../../components/common/PolicyEditor.jsx';
import PolicyPreviewModal from '../../components/common/PolicyPreviewModal.jsx';
import DeleteReasonModal from '../../components/common/DeleteReasonModal.jsx';

const { Title, Text, Paragraph } = Typography;

// ─── Variable / field guide data ─────────────────────────────────────────────

const DOCX_VARS = [
  { tag: '{company_name}',  desc: 'Replaced with the company name' },
  { tag: '{mobile_number}', desc: 'Replaced with the contact number' },
  { tag: '{address}',       desc: 'Replaced with the company address' },
  { tag: '{email_id}',      desc: 'Replaced with the company email' },
  { tag: '{%logo}',         desc: 'Replaced with the company logo image' },
  { tag: '{date}',          desc: 'Auto-filled: document generation date' },
  { tag: '{year}',          desc: 'Auto-filled: current year' },
];

const PDF_FIELDS = [
  { tag: 'company_name',  desc: 'Text field — filled with company name' },
  { tag: 'mobile_number', desc: 'Text field — filled with contact number' },
  { tag: 'address',       desc: 'Text field — filled with company address' },
  { tag: 'email_id',      desc: 'Text field — filled with company email' },
  { tag: 'date',          desc: 'Text field — auto-filled: generation date' },
  { tag: 'year',          desc: 'Text field — auto-filled: current year' },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

const isPdf = (fileName = '') => /\.pdf$/i.test(fileName);

const FileIcon = ({ fileName, size = 18 }) =>
  isPdf(fileName)
    ? <FilePdfOutlined  style={{ color: '#e53935', fontSize: size }} />
    : <FileWordOutlined style={{ color: '#2563eb', fontSize: size }} />;

const TypeTag = ({ fileName }) =>
  isPdf(fileName)
    ? <Tag color="red"  style={{ fontSize: 11 }}>PDF</Tag>
    : <Tag color="blue" style={{ fontSize: 11 }}>DOCX</Tag>;

// ─── Component ───────────────────────────────────────────────────────────────

export default function PolicyTemplates() {
  const [templates,   setTemplates]   = useState([]);
  const [loading,     setLoading]     = useState(false);
  // Controlled Delete — single (reason modal) + bulk select.
  const [deleteTarget,  setDeleteTarget]  = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [bulkOpen,    setBulkOpen]    = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);

  // ── Upload modal
  const [uploadModal, setUploadModal] = useState(false);
  const [uploading,   setUploading]   = useState(false);
  const [pendingFile, setPendingFile] = useState(null);
  const [form] = Form.useForm();

  // ── Editor modal (create / edit)
  const [editorModal,   setEditorModal]   = useState(false);  // 'create' | 'edit' | false
  const [editingTpl,    setEditingTpl]    = useState(null);   // template being edited
  const [editorHtml,    setEditorHtml]    = useState('');
  const [savingEditor,  setSavingEditor]  = useState(false);
  const [editorForm] = Form.useForm();

  // ── Preview modal
  const [previewOpen,    setPreviewOpen]    = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData,    setPreviewData]    = useState(null);

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      const res = await listTemplates();
      setTemplates(res.data.data || []);
    } catch {
      message.error('Failed to load templates.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchTemplates(); }, []);

  const handleUpload = async (values) => {
    if (!pendingFile) { message.error('Please select a file.'); return; }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', pendingFile);
      fd.append('name', values.name);
      if (values.description) fd.append('description', values.description);
      const res = await uploadTemplate(fd);
      const d = res?.data?.data?.pdfDetection;
      closeModal();
      fetchTemplates();

      if (!d) {
        // DOCX (or no detection) — normal success.
        message.success('Template uploaded successfully.');
      } else if (d.autoConverted) {
        // We detected the placeholder words and inserted fields automatically.
        const base = `We detected the placeholder words in your PDF and automatically added fillable fields for: ${d.recognizedFields.join(', ')}. This PDF will now auto-fill.`;
        if (d.missingFields.length > 0) {
          message.warning(`${base} (Not found in the PDF text, so not added: ${d.missingFields.join(', ')}.)`, 10);
        } else {
          message.success(base, 8);
        }
      } else if (!d.willAutoFill) {
        // No usable fields — this PDF won't personalise. Warn prominently.
        Modal.warning({
          title: 'Uploaded — but this PDF will NOT auto-fill',
          content: d.hasFormFields
            ? `The PDF has ${d.totalFields} form field(s), but none are named correctly. Rename its text fields to: ${d.missingFields.join(', ')} — otherwise it downloads unchanged.`
            : `This PDF has no form fields, so it will be distributed read-only (company details won't be filled). Add AcroForm text fields named: ${d.missingFields.join(', ')} — or use a Word (.docx) / Editor template instead.`,
        });
      } else if (d.missingFields.length > 0) {
        // Partially correct.
        message.warning(
          `Uploaded. Fillable fields detected: ${d.recognizedFields.join(', ')}. These are missing and won't fill: ${d.missingFields.join(', ')}.`,
          8,
        );
      } else {
        message.success('Template uploaded — all fields detected. This PDF will auto-fill correctly.');
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const closeModal = () => {
    setUploadModal(false);
    form.resetFields();
    setPendingFile(null);
  };

  // Delete now archives (reason required) — matches the Policy Documents page.
  const handleDelete = async (reason) => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await deleteTemplate(deleteTarget.id, reason);
      message.success('Template moved to archive.');
      setTemplates((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete template.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleBulkDelete = async (reason) => {
    if (!selectedRowKeys.length) return;
    setBulkLoading(true);
    try {
      const res = await bulkDeleteTemplates(selectedRowKeys, reason);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Templates moved to archive.');
      setTemplates((prev) => prev.filter((t) => !succeeded.includes(t.id)));
      setBulkOpen(false);
      setSelectedRowKeys([]);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete templates.');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleToggle = async (id) => {
    try {
      const res   = await toggleTemplate(id);
      const updated = res.data.data;
      setTemplates((prev) => prev.map((t) => (t.id === id ? updated : t)));
      message.success(`Template ${updated.isActive ? 'activated' : 'deactivated'}.`);
    } catch {
      message.error('Failed to update template status.');
    }
  };

  // ── Table columns ────────────────────────────────────────────────────────

  // ── Editor handlers ────────────────────────────────────────────────────────

  const openCreateEditor = () => {
    setEditingTpl(null);
    setEditorHtml('');
    editorForm.resetFields();
    setEditorModal('create');
  };

  const openEditEditor = (tpl) => {
    setEditingTpl(tpl);
    setEditorHtml(tpl.htmlContent || '');
    editorForm.setFieldsValue({ name: tpl.name, description: tpl.description || '' });
    setEditorModal('edit');
  };

  const closeEditorModal = () => {
    setEditorModal(false);
    setEditingTpl(null);
    setEditorHtml('');
    editorForm.resetFields();
  };

  const handleSaveEditor = async (values) => {
    if (!editorHtml || editorHtml === '<p><br></p>') {
      message.error('Please write some content before saving.');
      return;
    }
    setSavingEditor(true);
    try {
      if (editorModal === 'edit' && editingTpl) {
        const res = await updateTemplateInEditor(editingTpl.id, {
          name: values.name,
          description: values.description,
          htmlContent: editorHtml,
        });
        setTemplates((prev) => prev.map((t) => (t.id === editingTpl.id ? res.data.data : t)));
        message.success('Template updated.');
      } else {
        await createTemplateFromEditor({
          name: values.name,
          description: values.description,
          htmlContent: editorHtml,
        });
        message.success('Template created.');
        fetchTemplates();
      }
      closeEditorModal();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to save template.');
    } finally {
      setSavingEditor(false);
    }
  };

  // ── Preview handler ───────────────────────────────────────────────────────

  const handlePreview = async (tpl) => {
    setPreviewData(null);
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const res = await previewTemplate(tpl.id);
      setPreviewData(res.data.data);
    } catch {
      message.error('Failed to load preview.');
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const columns = [
    {
      title: 'Template Name',
      dataIndex: 'name',
      key: 'name',
      render: (name, row) => (
        <Space>
          {row.templateSource === 'editor'
            ? <FormOutlined style={{ fontSize: 20, color: '#722ed1' }} />
            : <FileIcon fileName={row.fileName} size={20} />}
          <div>
            <Space size={6} wrap>
              <Text strong>{name}</Text>
              {row.templateSource === 'editor'
                ? <Tag color="purple" style={{ fontSize: 11 }}>Editor</Tag>
                : <TypeTag fileName={row.fileName} />}
            </Space>
            {row.description && (
              <div><Text type="secondary" style={{ fontSize: 12 }}>{row.description}</Text></div>
            )}
          </div>
        </Space>
      ),
    },
    {
      title: 'File',
      dataIndex: 'fileName',
      key: 'fileName',
      render: (name, row) => (
        <div>
          <Text code style={{ fontSize: 12 }}>{name}</Text>
          <div><Text type="secondary" style={{ fontSize: 12 }}>{formatFileSize(row.fileSize)}</Text></div>
        </div>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'isActive',
      key: 'isActive',
      render: (active) => (
        <Badge status={active ? 'success' : 'default'} text={active ? 'Active' : 'Inactive'} />
      ),
    },
    {
      title: 'Uploaded',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (d) => formatDate(d),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => (
        <Space wrap>
          {/* Preview */}
          <Tooltip title="Preview template content">
            <Button size="small" icon={<EyeOutlined />} onClick={() => handlePreview(row)}>
              Preview
            </Button>
          </Tooltip>

          {/* Edit in editor (only for editor-created templates) */}
          {row.templateSource === 'editor' && (
            <Tooltip title="Edit content in editor">
              <Button size="small" icon={<EditOutlined />} onClick={() => openEditEditor(row)}>
                Edit
              </Button>
            </Tooltip>
          )}

          <Tooltip title={row.isActive ? 'Deactivate (hide from orgs)' : 'Activate (show to orgs)'}>
            <Button
              size="small"
              icon={<PoweroffOutlined />}
              onClick={() => handleToggle(row.id)}
              type={row.isActive ? 'default' : 'primary'}
              ghost={!row.isActive}
            >
              {row.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </Tooltip>
          <Tooltip title="Delete (moves to archive)">
            <Button size="small" danger icon={<DeleteOutlined />} onClick={() => setDeleteTarget(row)}>Delete</Button>
          </Tooltip>
        </Space>
      ),
    },
  ];

  // ── Render ───────────────────────────────────────────────────────────────

  return (
    <div style={{ padding: 24 }}>

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <Title level={3} style={{ margin: 0 }}>Policy Templates</Title>
          <Text type="secondary">
            Upload master policy templates (.docx or .pdf). Organisations fill in their details and download a customised copy.
          </Text>
        </div>
        <Space>
          <Button icon={<FormOutlined />} onClick={openCreateEditor}>
            Create in Editor
          </Button>
          <Button type="primary" icon={<UploadOutlined />} onClick={() => setUploadModal(true)}>
            Upload Template
          </Button>
        </Space>
      </div>

      {/* Variable Guide */}
      <Card
        title={<Space><InfoCircleOutlined />Template Variable / Field Guide</Space>}
        size="small"
        className="variable-guide-card"
        style={{ marginBottom: 24, background: '#f0f7ff', borderColor: '#bae0ff' }}
      >
        <Tabs
          size="small"
          items={[
            {
              key: 'docx',
              label: <Space><FileWordOutlined style={{ color: '#2563eb' }} />Word (.docx)</Space>,
              children: (
                <>
                  <Paragraph style={{ marginBottom: 8 }}>
                    Type these tags directly inside the Word document — they will be replaced with the organisation&apos;s real data at generation time.
                  </Paragraph>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {DOCX_VARS.map(({ tag, desc }) => (
                      <Tooltip title={desc} key={tag}>
                        <Tag color="blue" style={{ fontFamily: 'monospace', cursor: 'default' }}>{tag}</Tag>
                      </Tooltip>
                    ))}
                  </div>
                </>
              ),
            },
            {
              key: 'pdf',
              label: <Space><FilePdfOutlined style={{ color: '#e53935' }} />PDF (.pdf)</Space>,
              children: (
                <>
                  <Paragraph style={{ marginBottom: 8 }}>
                    <Text strong>Easiest:</Text> just <Text strong>type these names as text</Text> in your PDF (each on its own line).
                    On upload we&apos;ll automatically detect them and insert fillable fields for you.
                    <br />
                    <Text type="secondary">Advanced: you can instead create your own <Text strong>AcroForm text fields</Text> named exactly as below (Adobe Acrobat, LibreOffice, etc.). If a name can&apos;t be found in the text and no matching field exists, that field won&apos;t fill.</Text>
                  </Paragraph>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    {PDF_FIELDS.map(({ tag, desc }) => (
                      <Tooltip title={desc} key={tag}>
                        <Tag color="red" style={{ fontFamily: 'monospace', cursor: 'default' }}>{tag}</Tag>
                      </Tooltip>
                    ))}
                  </div>
                  <Alert
                    type="info"
                    showIcon
                    message={
                      <span>
                        On upload, this page tells you whether your PDF will auto-fill. If none of the placeholder
                        words are found (and there are no matching form fields), the PDF is distributed as-is —
                        so keep the field names as plain text or use the <Text strong>Word (.docx)</Text> route.
                      </span>
                    }
                  />
                </>
              ),
            },
          ]}
        />
      </Card>

      {/* Bulk action bar — appears once one or more templates are ticked. */}
      {selectedRowKeys.length > 0 && (
        <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text type="secondary" style={{ fontSize: 13 }}>{selectedRowKeys.length} selected</Text>
          <Button size="small" onClick={() => setSelectedRowKeys([])}>Clear</Button>
          <Button danger type="primary" size="small" icon={<DeleteOutlined />} onClick={() => setBulkOpen(true)}>
            Delete selected
          </Button>
        </div>
      )}

      {/* Templates Table */}
      <Table
        columns={columns}
        dataSource={templates}
        rowKey="id"
        loading={loading}
        rowSelection={{
          selectedRowKeys,
          onChange: (keys) => setSelectedRowKeys(keys),
        }}
        pagination={{ pageSize: 10 }}
        locale={{ emptyText: 'No templates uploaded yet.' }}
      />

      {/* Controlled Delete — single + bulk (reason required → archive). */}
      <DeleteReasonModal
        open={!!deleteTarget}
        title="Delete Template"
        itemName={deleteTarget?.name}
        loading={deleteLoading}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
      <DeleteReasonModal
        open={bulkOpen}
        title={`Delete ${selectedRowKeys.length} template${selectedRowKeys.length === 1 ? '' : 's'}`}
        itemName={`${selectedRowKeys.length} selected template${selectedRowKeys.length === 1 ? '' : 's'}`}
        loading={bulkLoading}
        onCancel={() => setBulkOpen(false)}
        onConfirm={handleBulkDelete}
      />

      {/* Upload Modal */}
      <Modal
        title="Upload Policy Template"
        open={uploadModal}
        onCancel={closeModal}
        footer={null}
        width={540}
      >
        <Form form={form} layout="vertical" onFinish={handleUpload}>
          <Form.Item
            label="Template Name"
            name="name"
            rules={[{ required: true, message: 'Template name is required.' }]}
          >
            <Input placeholder="e.g. Leave Policy, Privacy Policy, Code of Conduct" />
          </Form.Item>

          <Form.Item label="Description" name="description">
            <Input.TextArea rows={2} placeholder="Brief description of this policy (optional)" />
          </Form.Item>

          <Form.Item label="Template File" required>
            <Upload
              accept=".docx,.pdf"
              maxCount={1}
              beforeUpload={(file) => {
                const ok = file.name.endsWith('.docx') || file.name.endsWith('.pdf');
                if (!ok) {
                  message.error('Only .docx or .pdf files are accepted.');
                  return Upload.LIST_IGNORE;
                }
                setPendingFile(file);
                return false;
              }}
              onRemove={() => setPendingFile(null)}
              fileList={pendingFile ? [{ uid: '-1', name: pendingFile.name, status: 'done' }] : []}
            >
              <Button icon={<UploadOutlined />}>Select .docx or .pdf File</Button>
            </Upload>

            {pendingFile && (
              <div style={{ marginTop: 8 }}>
                {isPdf(pendingFile.name) ? (
                  <Alert
                    type="warning"
                    showIcon
                    message="PDF detected — make sure your PDF has AcroForm text fields named company_name, mobile_number, address, email_id for auto-fill. PDFs without form fields are distributed as-is."
                  />
                ) : (
                  <Alert
                    type="info"
                    showIcon
                    message="Word template detected — make sure your .docx uses {company_name}, {mobile_number}, {address}, {email_id} as placeholders."
                  />
                )}
              </div>
            )}
          </Form.Item>

          <Divider style={{ margin: '12px 0' }} />
          <div style={{ textAlign: 'right' }}>
            <Space>
              <Button onClick={closeModal}>Cancel</Button>
              <Button type="primary" htmlType="submit" loading={uploading}>
                Upload Template
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* ── Create / Edit in Editor Modal ─────────────────────────────────── */}
      <Modal
        title={
          <Space>
            <FormOutlined style={{ color: '#722ed1' }} />
            {editorModal === 'edit' ? `Edit Template: ${editingTpl?.name}` : 'Create Policy Template in Editor'}
          </Space>
        }
        open={!!editorModal}
        onCancel={closeEditorModal}
        footer={null}
        width={900}
        destroyOnClose
      >
        <Form form={editorForm} layout="vertical" onFinish={handleSaveEditor}>
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item
                label="Template Name"
                name="name"
                rules={[{ required: true, message: 'Template name is required.' }]}
              >
                <Input placeholder="e.g. Anti-Bribery Policy, Grievance Redressal Policy" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Description" name="description">
                <Input placeholder="Short description (optional)" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Policy Content" required>
            <PolicyEditor
              value={editorHtml}
              onChange={setEditorHtml}
              showVars={true}
              placeholder="Write your policy content here. Use the variable buttons above to insert dynamic placeholders..."
            />
          </Form.Item>

          <Divider style={{ margin: '12px 0' }} />
          <div style={{ textAlign: 'right' }}>
            <Space>
              <Button onClick={closeEditorModal}>Cancel</Button>
              <Button
                type="primary"
                htmlType="submit"
                loading={savingEditor}
                icon={<FormOutlined />}
              >
                {editorModal === 'edit' ? 'Save Changes' : 'Save Template'}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* ── Preview Modal ─────────────────────────────────────────────────── */}
      <PolicyPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        previewData={previewData}
        loading={previewLoading}
      />
    </div>
  );
}

