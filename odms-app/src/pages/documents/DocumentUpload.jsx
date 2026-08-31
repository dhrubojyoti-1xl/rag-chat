import { useState, useEffect, useMemo } from 'react';
// import dayjs from 'dayjs';
import {
  Card, Form, Input, Button, Upload, Select, DatePicker, Switch,
  Row, Col, message, Modal, Typography, Space, Divider, Tooltip, Tag, Spin, Alert,
} from 'antd';
import {
  InboxOutlined, CloseOutlined, SaveOutlined, FileAddOutlined, UploadOutlined,
  LockOutlined, TeamOutlined, BankOutlined,
  FilePdfOutlined, FileWordOutlined, FileExcelOutlined,
  FilePptOutlined, FileImageOutlined, FileTextOutlined,
  FileOutlined, DeleteOutlined, QuestionCircleOutlined,
  ExclamationCircleOutlined,
} from '@ant-design/icons';
import { useNavigate, useLocation } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader.jsx';
import documentService from '../../services/document.service.js';
import categoryService from '../../services/category.service.js';
import folderService from '../../services/folder.service.js';
import departmentService from '../../services/department.service.js';
import userService from '../../services/user.service.js';
import { rules, getErrorMessage, toastMessages } from '../../utils/validation.js';
import { formatFileSize } from '../../utils/helpers.js';
import OfficeFilePreview, { detectOfficeKind } from '../../components/common/OfficeFilePreview.jsx';
import AccessListEditor from '../../components/access/AccessListEditor.jsx';

const { TextArea } = Input;
const { Dragger } = Upload;

const ALLOWED_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  // Archives + HTML. HTML is stored but only ever served as a download.
  'application/zip',
  'application/x-zip-compressed',
  'text/html',
];

// Extensions accepted even when the browser reports a generic/empty MIME type
// (common for .zip → application/octet-stream, and .html on some systems).
const ALLOWED_FALLBACK_EXTENSIONS = ['.zip', '.html', '.htm'];

// Some MIME types pass the MIME check but should still be blocked by extension:
//   - .gif         → image/gif (not in our image list, but listed for safety)
//   - .jfif        → image/jpeg (passes MIME check otherwise)
//   - .csv         → text/csv, sometimes reported as application/vnd.ms-excel
//                    which would pass the Office Excel MIME check
const DISALLOWED_EXTENSIONS = ['.gif', '.jfif', '.csv'];

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB (ordinary documents)
const MAX_FILE_SIZE_ARCHIVE = 100 * 1024 * 1024; // 100MB (ZIP archives)

// A file is an accepted type if its MIME is allowed OR its extension is a
// whitelisted fallback (zip/html sent with a generic MIME).
const isAllowedFile = (file) => {
  const name = (file?.name || '').toLowerCase();
  return ALLOWED_TYPES.includes(file?.type) || ALLOWED_FALLBACK_EXTENSIONS.some((ext) => name.endsWith(ext));
};

// ZIP archives get the larger ceiling; everything else stays at 50MB.
const isArchive = (file) => {
  const name = (file?.name || '').toLowerCase();
  return file?.type === 'application/zip' || file?.type === 'application/x-zip-compressed' || name.endsWith('.zip');
};
const maxSizeFor = (file) => (isArchive(file) ? MAX_FILE_SIZE_ARCHIVE : MAX_FILE_SIZE);
const maxLabelFor = (file) => (isArchive(file) ? '100 MB' : '50 MB');

const getFileTypeIcon = (fileType) => {
  if (!fileType) return <FileOutlined style={{ fontSize: 48, color: '#8c8c8c' }} />;
  if (fileType.includes('pdf')) return <FilePdfOutlined style={{ fontSize: 48, color: '#ff4d4f' }} />;
  if (fileType.includes('excel') || fileType.includes('sheet')) return <FileExcelOutlined style={{ fontSize: 48, color: '#52c41a' }} />;
  if (fileType.includes('powerpoint') || fileType.includes('presentation')) return <FilePptOutlined style={{ fontSize: 48, color: '#fa8c16' }} />;
  if (fileType.includes('word') || fileType.includes('wordprocessingml')) return <FileWordOutlined style={{ fontSize: 48, color: '#1890ff' }} />;
  if (fileType.includes('image')) return <FileImageOutlined style={{ fontSize: 48, color: '#13c2c2' }} />;
  if (fileType.includes('text') || fileType.includes('csv')) return <FileTextOutlined style={{ fontSize: 48, color: '#722ed1' }} />;
  return <FileOutlined style={{ fontSize: 48, color: '#8c8c8c' }} />;
};

const DocumentUpload = () => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [fileList, setFileList] = useState([]);
  // Inline validation message for the (non-Form.Item-controlled) file field.
  const [fileError, setFileError] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);
  const [categories, setCategories] = useState([]);
  const [folders, setFolders] = useState([]);
  const [departments, setDepartments] = useState([]);
  // Optional upload-time access restriction (Secure Documents). When `restricted`
  // is on, the document is created and locked to `accessEntries` in one step.
  const [restricted, setRestricted] = useState(false);
  const [accessEntries, setAccessEntries] = useState([]);
  const [orgUsers, setOrgUsers] = useState([]);
  const [orgRoles, setOrgRoles] = useState([]);
  // Manage-access-for-the-selected-folder modal (a restricted folder governs any
  // document placed in it, so we let the uploader view/edit it right here).
  const [folderAccessOpen, setFolderAccessOpen] = useState(false);
  const [folderAccessLoading, setFolderAccessLoading] = useState(false);
  const [folderAccessSaving, setFolderAccessSaving] = useState(false);
  const [folderRestricted, setFolderRestricted] = useState(false);
  const [folderAccessEntries, setFolderAccessEntries] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();
  const selectedFolderId = Form.useWatch('folderId', form);
  const selectedFolder = useMemo(
    () => folders.find((f) => f.id === selectedFolderId) || null,
    [folders, selectedFolderId],
  );

  // Options for the "add a user or role" picker, hiding any already added.
  const accessSubjectOptions = useMemo(() => {
    const added = new Set(accessEntries.map((e) => `${e.subjectType}:${e.subjectId}`));
    const userOpts = orgUsers.map((u) => ({
      value: `user:${u.id}`,
      label: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
    }));
    const roleOpts = orgRoles.map((r) => ({ value: `role:${r.id}`, label: r.name }));
    return [...roleOpts, ...userOpts].filter((o) => !added.has(o.value));
  }, [orgUsers, orgRoles, accessEntries]);

  // Pre-select file if passed from Documents list page. We re-validate here
  // even though the source page should have validated already — protects
  // against direct navigation with state and keeps a single source of truth.
  useEffect(() => {
    if (location.state?.file) {
      const file = location.state.file;
      const lowerName = (file.name || '').toLowerCase();
      const badExt = DISALLOWED_EXTENSIONS.find((ext) => lowerName.endsWith(ext));
      const typeOk = isAllowedFile(file);
      const sizeOk = file.size <= maxSizeFor(file);
      if (badExt || !typeOk) {
        message.error('This file type is not supported. Please upload a valid file.');
        // Replace history state so the next render doesn't try to re-attach it
        navigate(location.pathname, { replace: true, state: null });
        return;
      }
      if (!sizeOk) {
        message.error(`File size must be less than ${maxLabelFor(file)}.`);
        navigate(location.pathname, { replace: true, state: null });
        return;
      }
      setFileList([{
        uid: '-1',
        name: file.name,
        status: 'done',
        size: file.size,
        originFileObj: file,
      }]);
      const type = file.type || '';
      if (type.startsWith('image/') || type === 'application/pdf' || type.startsWith('text/')) {
        setPreviewUrl(URL.createObjectURL(file));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  useEffect(() => {
    loadDropdownData();
  }, []);

  const loadDropdownData = async () => {
    try {
      const [catRes, folderRes, deptRes, dirRes] = await Promise.all([
        categoryService.getAll().catch(() => ({ data: { data: [] } })),
        folderService.getAll().catch(() => ({ data: { data: [] } })),
        departmentService.getAll().catch(() => ({ data: { data: [] } })),
        // Directory endpoint works for every role (including Employees), so the
        // access picker is populated for anyone restricting their own upload.
        userService.getDirectory().catch(() => ({ data: { data: { users: [], roles: [] } } })),
      ]);

      // API responses: { data: { categories: [...] } }, { data: { folders: [...] } }, etc.
      const extractArray = (resData) => {
        const d = resData?.data;
        if (Array.isArray(d)) return d;
        if (d && typeof d === 'object') {
          const firstArray = Object.values(d).find((v) => Array.isArray(v));
          if (firstArray) return firstArray;
        }
        return [];
      };

      setCategories(extractArray(catRes.data));
      const folderList = extractArray(folderRes.data);
      setFolders(folderList);
      // Pre-select the folder when arriving from a folder's "Upload here" action
      // (folder-context upload). Only apply it if the folder is actually in the
      // user's accessible list, so a stale/foreign id can't be forced in.
      const preFolderId = location.state?.folderId;
      if (preFolderId && folderList.some((f) => f.id === preFolderId)) {
        form.setFieldsValue({ folderId: preFolderId });
      }
      setDepartments(extractArray(deptRes.data));
      const dir = dirRes.data?.data || dirRes.data || {};
      setOrgUsers(Array.isArray(dir.users) ? dir.users : []);
      setOrgRoles(Array.isArray(dir.roles) ? dir.roles : []);
    } catch (error) {
      console.error('Failed to load dropdown data:', error);
    }
  };

  // Options for the folder-access picker, hiding subjects already granted.
  const folderSubjectOptions = useMemo(() => {
    const added = new Set(folderAccessEntries.map((e) => `${e.subjectType}:${e.subjectId}`));
    const userOpts = orgUsers.map((u) => ({
      value: `user:${u.id}`,
      label: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
    }));
    const roleOpts = orgRoles.map((r) => ({ value: `role:${r.id}`, label: r.name }));
    return [...roleOpts, ...userOpts].filter((o) => !added.has(o.value));
  }, [orgUsers, orgRoles, folderAccessEntries]);

  const openFolderAccess = async () => {
    if (!selectedFolderId) return;
    setFolderAccessOpen(true);
    setFolderAccessLoading(true);
    try {
      const res = await folderService.getAccess(selectedFolderId);
      const data = res.data?.data || res.data || {};
      setFolderRestricted(!!data.isRestricted);
      setFolderAccessEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load folder access.'));
      setFolderAccessOpen(false);
    } finally {
      setFolderAccessLoading(false);
    }
  };

  const saveFolderAccess = async () => {
    if (!selectedFolderId) return;
    setFolderAccessSaving(true);
    try {
      await folderService.setAccess(selectedFolderId, {
        isRestricted: folderRestricted,
        entries: folderAccessEntries.map((e) => ({
          subjectType: e.subjectType,
          subjectId: e.subjectId,
          canView: true,
          canDownload: !!e.canDownload,
          canEdit: !!e.canEdit,
          canDelete: !!e.canDelete,
          expiresAt: e.expiresAt || null,
        })),
      });
      message.success('Folder access updated.');
      // Reflect the new restriction state in the local folder list (badge).
      setFolders((prev) => prev.map((f) => (f.id === selectedFolderId ? { ...f, isRestricted: folderRestricted } : f)));
      setFolderAccessOpen(false);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update folder access.'));
    } finally {
      setFolderAccessSaving(false);
    }
  };

  const beforeUpload = (file) => {
    const lowerName = (file.name || '').toLowerCase();
    const hasDisallowedExtension = DISALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (hasDisallowedExtension) {
      message.error('This file type is not supported. Please upload a valid file.');
      return Upload.LIST_IGNORE;
    }
    const isAllowedType = isAllowedFile(file);
    if (!isAllowedType) {
      message.error('This file type is not supported. Please upload a valid file.');
      return Upload.LIST_IGNORE;
    }
    const isWithinSize = file.size <= maxSizeFor(file);
    if (!isWithinSize) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      message.error(`File must be ${maxLabelFor(file)} or smaller. Your file is ${sizeMb} MB.`);
      return Upload.LIST_IGNORE;
    }
    return false; // Prevent auto upload
  };

  const generatePreview = (file) => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (file) {
      // Generate blob URL for images, PDFs, and text files
      const type = file.type || '';
      if (type.startsWith('image/') || type === 'application/pdf' || type.startsWith('text/')) {
        setPreviewUrl(URL.createObjectURL(file));
      }
    }
  };

  const handleFileChange = ({ fileList: newFileList }) => {
    // Keep ALL selected files — supports batch upload of multiple documents.
    setFileList(newFileList);
    if (newFileList.length > 0) setFileError('');

    // Only generate a preview when there's exactly one file. For batch
    // uploads we show a list instead of a preview.
    if (newFileList.length === 1) {
      generatePreview(newFileList[0].originFileObj);
    } else {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
    }
  };

  const handleRemoveFile = (uid) => {
    // Remove a specific file (used in batch list) or all files (no arg).
    const next = uid ? fileList.filter((f) => f.uid !== uid) : [];
    setFileList(next);
    if (next.length === 1) {
      generatePreview(next[0].originFileObj);
    } else if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
  };

  // Strip extension from filename to use as a default document title.
  const titleFromFilename = (name) => (name || 'document').replace(/\.[^./\\]+$/, '');

  // Build a FormData for a single file with the shared form metadata applied.
  const buildFormData = (file, values, titleOverride) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', titleOverride || values.title);
    if (values.description) formData.append('description', values.description);
    if (values.notes && values.notes.trim()) formData.append('notes', values.notes.trim());
    if (values.categoryId) formData.append('categoryId', values.categoryId);
    if (values.folderId) formData.append('folderId', values.folderId);
    if (values.departmentId) formData.append('departmentId', values.departmentId);
    if (values.expiryDate) formData.append('expiryDate', values.expiryDate.toISOString());
    if (values.renewalDate) formData.append('renewalDate', values.renewalDate.toISOString());
    if (values.reminderDaysBefore) formData.append('reminderDaysBefore', values.reminderDaysBefore);
    formData.append('isRenewable', values.isRenewable ? 'true' : 'false');
    formData.append('isTemplate', values.isTemplate ? 'true' : 'false');
    if (values.visibility) formData.append('visibility', values.visibility);
    // Optional upload-time restriction — sent as a JSON string alongside the
    // multipart fields. Only included when the toggle is on and at least one
    // user/role has been granted access.
    if (restricted && accessEntries.length > 0) {
      formData.append('access', JSON.stringify({
        isRestricted: true,
        entries: accessEntries.map((e) => ({
          subjectType: e.subjectType,
          subjectId: e.subjectId,
          canView: true,
          canDownload: !!e.canDownload,
          canEdit: !!e.canEdit,
          canDelete: !!e.canDelete,
          expiresAt: e.expiresAt || null,
        })),
      }));
    }
    return formData;
  };

  const performUpload = async (values) => {
    setLoading(true);
    try {
      if (fileList.length === 1) {
        // Single-file path: use the user-entered Title field.
        await documentService.upload(buildFormData(fileList[0].originFileObj, values));
      } else {
        // Batch path: upload sequentially, using each file's name (without
        // extension) as its title. All other metadata is shared.
        let succeeded = 0;
        const failed = [];
        for (const item of fileList) {
          const file = item.originFileObj;
          const fileTitle = titleFromFilename(item.name || file?.name);
          try {
            await documentService.upload(buildFormData(file, values, fileTitle));
            succeeded += 1;
          } catch (err) {
            failed.push({ name: item.name || file?.name, err });
          }
        }
        if (failed.length === 0) {
          message.success(`${succeeded} document${succeeded > 1 ? 's' : ''} uploaded successfully.`);
        } else if (succeeded > 0) {
          message.warning(`${succeeded} uploaded, ${failed.length} failed. First failure: ${failed[0].name}.`);
        } else {
          message.error(`Failed to upload ${failed.length} document${failed.length > 1 ? 's' : ''}.`);
          return; // skip the success modal when nothing went through
        }
        navigate('/documents');
        return;
      }

      message.success(toastMessages.documentUploaded);
      // Offer the user a choice: upload another document, or view the list.
      Modal.confirm({
        title: 'Document uploaded successfully',
        icon: <FileAddOutlined style={{ color: '#52c41a' }} />,
        content: 'Would you like to upload another document?',
        okText: 'Upload Another',
        cancelText: 'View Documents',
        onOk: () => {
          form.resetFields();
          if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            setPreviewUrl(null);
          }
          setFileList([]);
        },
        onCancel: () => navigate('/documents'),
      });
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to upload document'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (values) => {
    if (fileList.length === 0) {
      // Show an inline error under the file field, consistent with the other
      // required fields (which display an inline message, not just a toast).
      setFileError('Document File is required.');
      return;
    }

    // Warn when the expiry date is already past, is today, or is the next day.
    // Expiry takes effect at the END of the selected day (matching how the
    // backend stores it via toEndOfDay), so a document dated *today* is still
    // valid and must NOT be treated as already expired — it only counts as
    // expired once the whole calendar day has passed. Compare by day, matching
    // the inline reminder/renewal hints elsewhere on this form.
    if (values.expiryDate) {
      const expiry = dayjs(values.expiryDate);
      const daysUntilExpiry = expiry.startOf('day').diff(dayjs().startOf('day'), 'day');
      const hasExpired = daysUntilExpiry < 0;   // strictly before today
      const isToday = daysUntilExpiry === 0;
      const isExpiringSoon = daysUntilExpiry === 1; // tomorrow

      if (hasExpired || isToday || isExpiringSoon) {
        const dateStr = expiry.format('MMM D, YYYY');
        Modal.confirm({
          title: hasExpired
            ? 'Document has already expired'
            : isToday
              ? 'Expiry date is today'
              : 'Document expires soon',
          icon: <ExclamationCircleOutlined style={{ color: '#faad14' }} />,
          content: hasExpired
            ? `The expiry date you selected (${dateStr}) is in the past. Are you sure you want to upload this document?`
            : isToday
              ? `The expiry date you selected (${dateStr}) is today — the document will expire at the end of today. Are you sure you want to upload this document?`
              : `The expiry date you selected (${dateStr}) is tomorrow. Are you sure you want to upload this document?`,
          okText: 'Yes, upload anyway',
          cancelText: 'Cancel',
          okButtonProps: { danger: true },
          onOk: () => performUpload(values),
        });
        return;
      }
    }

    performUpload(values);
  };

  return (
    <div>
      <PageHeader
        title="Upload Document"
        subtitle="Upload a new document to your organisation"
        breadcrumbs={[
          // "Documents" is a non-clickable section label (no `link`) — consistent
          // with the Administration/Reports/E-Signatures section crumbs.
          { label: 'Documents' },
          { label: 'Upload' },
        ]}
      />

      {location.state?.folderName && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={`Uploading into folder: ${location.state.folderName}`}
          description="Select or drag multiple files to add them all to this folder at once. You can change the folder below if needed."
        />
      )}

      <Card>
        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
          initialValues={{ isRenewable: false, reminderDaysBefore: 30, isTemplate: false }}
        >
          {/* File Upload Area */}
          <Form.Item
            label="Document File"
            required
            validateStatus={fileError ? 'error' : ''}
            help={fileError || undefined}
          >
            <div style={{ display: fileList.length === 0 ? 'block' : 'none' }}>
              <Dragger
                fileList={fileList}
                beforeUpload={beforeUpload}
                onChange={handleFileChange}
                multiple
                showUploadList={false}
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.zip,.html,.htm"
              >
                <p className="ant-upload-drag-icon">
                  <FileAddOutlined />
                </p>
                <p className="ant-upload-text">Click or drag files to this area to upload</p>
                <p className="ant-upload-hint">
                  Select one or more files. Supports: PDF, Word, Excel, PowerPoint, Images, Text, HTML (max 50MB each) and ZIP (max 100MB)
                </p>
              </Dragger>
            </div>

            {fileList.length === 1 && (() => {
              const file = fileList[0]?.originFileObj;
              const fileType = file?.type || '';
              const isImage = fileType.startsWith('image/');
              const isPdf = fileType === 'application/pdf';
              const isText = fileType.startsWith('text/');

              return (
                <div style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden', background: '#fafafa' }}>
                  {/* File info bar */}
                  <div style={{
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    borderBottom: previewUrl ? '1px solid #f0f0f0' : 'none',
                  }}>
                    {getFileTypeIcon(fileType)}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Typography.Text strong style={{ display: 'block', marginBottom: 2 }} ellipsis>
                        {fileList[0]?.name || file?.name}
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                        {formatFileSize(file?.size || fileList[0]?.size)}
                        {' \u2022 '}
                        {fileType || 'Unknown type'}
                      </Typography.Text>
                    </div>
                    <Button
                      // Proper danger-outlined button so "Remove" reads
                      // as a real destructive action instead of plain red
                      // text. Consistent with the danger-button pattern
                      // used elsewhere (Cancel button on the same page,
                      // Delete confirmations, etc.).
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleRemoveFile()}
                    >
                      Remove
                    </Button>
                  </div>

                  {/* File preview area */}
                  {previewUrl && (
                    <div style={{
                      padding: 16,
                      display: 'flex',
                      justifyContent: 'center',
                      background: '#fff',
                      maxHeight: 400,
                      overflow: 'auto',
                    }}>
                      {isImage && (
                        <img
                          src={previewUrl}
                          alt="File preview"
                          style={{ maxWidth: '100%', maxHeight: 360, objectFit: 'contain', borderRadius: 4 }}
                        />
                      )}
                      {isPdf && (
                        <iframe
                          src={previewUrl}
                          title="PDF preview"
                          style={{ width: '100%', height: 360, border: 'none', borderRadius: 4 }}
                        />
                      )}
                      {isText && (
                        <iframe
                          src={previewUrl}
                          title="Text preview"
                          style={{ width: '100%', height: 200, border: '1px solid #f0f0f0', borderRadius: 4, background: '#fff' }}
                        />
                      )}
                    </div>
                  )}

                  {/* Office documents — render inline via mammoth (.docx) or
                      xlsx/SheetJS (.xlsx). PPTX and legacy .doc/.xls/.ppt
                      fall through to the friendlier no-preview card below. */}
                  {!previewUrl && detectOfficeKind(file) && (
                    <div style={{ background: '#fff', borderTop: '1px solid #f0f0f0' }}>
                      <OfficeFilePreview file={file} height={360} />
                    </div>
                  )}

                  {/* Non-previewable files message — only when neither the
                      native (image/pdf/text) preview nor the Office preview
                      applies. Includes PPT, PPTX, DOC, XLS, and any other
                      binary format the browser can't render inline. */}
                  {!previewUrl && !detectOfficeKind(file) && (
                    <div style={{ padding: '24px 16px', textAlign: 'center', background: '#fff' }}>
                      <Typography.Text type="secondary">
                        Inline preview isn&apos;t available for this file type in the browser.
                        The file is ready to upload — you can download or view it after upload.
                      </Typography.Text>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Batch upload — multiple files selected. Show a list of all files
                with per-file remove buttons, plus an "Add more files" Dragger. */}
            {fileList.length > 1 && (
              <div style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden', background: '#fafafa' }}>
                <div style={{ padding: '12px 16px', borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <Typography.Text strong style={{ flexShrink: 0 }}>{fileList.length} files selected</Typography.Text>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }} ellipsis>
                      Each file will be uploaded as a separate document. Title will be derived from the filename.
                    </Typography.Text>
                    <Button
                      type="text"
                      danger
                      size="small"
                      icon={<DeleteOutlined />}
                      onClick={() => handleRemoveFile()}
                      style={{ flexShrink: 0 }}
                    >
                      Remove all
                    </Button>
                  </div>
                </div>
                {fileList.map((f) => {
                  const fileObj = f.originFileObj;
                  return (
                    <div
                      key={f.uid}
                      style={{
                        padding: '10px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        background: '#fff',
                        borderBottom: '1px solid #f0f0f0',
                      }}
                    >
                      <div style={{ flexShrink: 0 }}>{getFileTypeIcon(fileObj?.type || '')}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Typography.Text strong style={{ display: 'block' }} ellipsis>
                          {f.name || fileObj?.name}
                        </Typography.Text>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {formatFileSize(fileObj?.size || f.size)}
                          {' • '}
                          {fileObj?.type || 'Unknown type'}
                        </Typography.Text>
                      </div>
                      <Button
                        type="text"
                        danger
                        icon={<DeleteOutlined />}
                        onClick={() => handleRemoveFile(f.uid)}
                      />
                    </div>
                  );
                })}
                <div style={{ padding: 12, background: '#fff' }}>
                  <Dragger
                    fileList={fileList}
                    beforeUpload={beforeUpload}
                    onChange={handleFileChange}
                    multiple
                    showUploadList={false}
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.zip,.html,.htm"
                    style={{ padding: '8px 0' }}
                  >
                    <p style={{ margin: 0, color: '#1890ff' }}>
                      <FileAddOutlined /> Click or drag here to add more files
                    </p>
                  </Dragger>
                </div>
              </div>
            )}
          </Form.Item>

          <Divider />

          {/* Document Info */}
          <Row gutter={16}>
            {fileList.length <= 1 ? (
              <Col xs={24} md={12}>
                <Form.Item
                  name="title"
                  label="Document Title"
                  rules={rules.documentTitle()} validateFirst
                  // Revalidate on every keystroke (and blur) so a stale error
                  // clears the instant the title becomes valid again.
                  validateTrigger={['onChange', 'onBlur']}
                  required
                >
                  <TextArea rows={1} placeholder="Enter Document Title" maxLength={255} showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }} style={{ resize: 'none' }} />
                </Form.Item>
              </Col>
            ) : (
              <Col xs={24} md={12}>
                <Form.Item label="Document Title">
                  <Input
                    value="Auto-generated from each file's name"
                    disabled
                  />
                </Form.Item>
              </Col>
            )}
            <Col xs={24} md={12}>
              <Form.Item name="categoryId" label="Category">
                <Select placeholder="Select Category" allowClear>
                  {categories.map((cat) => (
                    <Select.Option key={cat.id} value={cat.id}>{cat.name}</Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="description" label="Description" rules={rules.documentDescription()}>
            <TextArea rows={3} placeholder="Enter Description" maxLength={2000} showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }} className="constrained-textarea" />
          </Form.Item>

          <Form.Item name="notes" label="Notes (Optional)">
            <TextArea
              rows={2}
              placeholder="Add notes about this version (e.g. 'Original document.')"
              maxLength={500}
              showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }}
              className="constrained-textarea"
            />
          </Form.Item>

          <Row gutter={16}>
            <Col xs={24} md={6}>
              <Form.Item name="folderId" label="Folder">
                <Select
                  placeholder="Select Folder"
                  allowClear
                  optionLabelProp="label"
                  // Let the dropdown grow past the (narrow) field width so a long
                  // folder name doesn't clip the Restricted tag.
                  popupMatchSelectWidth={false}
                  dropdownStyle={{ maxWidth: 460 }}
                >
                  {folders.map((folder) => (
                    <Select.Option key={folder.id} value={folder.id} label={folder.name}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {folder.name}
                        </span>
                        {folder.isRestricted && (
                          <Tag color="red" icon={<LockOutlined />} style={{ fontSize: 10, marginInlineEnd: 0, flexShrink: 0 }}>Restricted</Tag>
                        )}
                        {!folder.isRestricted && folder.inheritsRestriction && (
                          <Tag color="orange" icon={<LockOutlined />} style={{ fontSize: 10, marginInlineEnd: 0, flexShrink: 0 }}>Inherited</Tag>
                        )}
                      </div>
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              {selectedFolder && (
                <div style={{ marginTop: -8, marginBottom: 8 }}>
                  {(selectedFolder.isRestricted || selectedFolder.inheritsRestriction) && (
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginBottom: 8 }}
                      message={
                        selectedFolder.isRestricted
                          ? 'This folder is Restricted — the document inherits the folder’s access unless you set a document-level restriction below.'
                          : 'This folder inherits a restriction from a parent folder — the document inherits that access unless you restrict it below.'
                      }
                    />
                  )}
                  <Button
                    size="small"
                    icon={<LockOutlined style={{ color: selectedFolder.isRestricted ? '#cf1322' : undefined }} />}
                    onClick={openFolderAccess}
                  >
                    Manage folder access
                  </Button>
                </div>
              )}
            </Col>
            <Col xs={24} md={6}>
              <Form.Item
                name="visibility"
                label="Visibility"
                tooltip={{ title: 'Controls who can see this document', icon: <QuestionCircleOutlined style={{ cursor: 'pointer' }} /> }}
              >
                <Select placeholder="Select Visibility" allowClear>
                  <Select.Option value="organization">
                    <Space><BankOutlined /> Organisation</Space>
                  </Select.Option>
                  <Select.Option value="department">
                    <Space><TeamOutlined /> Department</Space>
                  </Select.Option>
                  <Select.Option value="private">
                    <Space><LockOutlined /> Private</Space>
                  </Select.Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item
                name="isTemplate"
                label={
                  <Space size={4}>
                    Form / Template
                    <Tooltip title="Lists this document in the Forms & Templates section, grouped by its department.">
                      <QuestionCircleOutlined style={{ color: '#999', cursor: 'pointer' }} />
                    </Tooltip>
                  </Space>
                }
                valuePropName="checked"
              >
                <Switch checkedChildren="Yes" unCheckedChildren="No" />
              </Form.Item>
            </Col>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.visibility !== cur.visibility}>
              {({ getFieldValue }) =>
                getFieldValue('visibility') === 'department' ? (
                  <Col xs={24} md={6}>
                    <Form.Item
                      name="departmentId"
                      label="Department"
                      rules={[{ required: true, message: 'Please select a department to set visibility.' }]}
                    >
                      <Select placeholder="Select Department" allowClear>
                        {departments.map((dept) => (
                          <Select.Option key={dept.id} value={dept.id}>{dept.name}</Select.Option>
                        ))}
                      </Select>
                    </Form.Item>
                  </Col>
                ) : null
              }
            </Form.Item>
          </Row>

          <Divider>Access Restriction (Optional)</Divider>
          <AccessListEditor
            restricted={restricted}
            onRestrictedChange={setRestricted}
            entries={accessEntries}
            onEntriesChange={setAccessEntries}
            subjectOptions={accessSubjectOptions}
            restrictLabel="Restrict this document to specific users / roles"
            restrictHint="When on, only the people you list below — plus you (the uploader) and Org Admins / HR — can access it. Overrides the Visibility and folder settings. You can also set a per-person access deadline."
          />

          <Divider>Expiry & Renewal Settings</Divider>

          <Row gutter={16}>
            <Col xs={24} md={6}>
              <Form.Item
                name="expiryDate"
                label="Expiry Date"
                // Helper text so users know skipping the date is intentional
                // (never-expiring documents), instead of assuming Expiry Date
                // is required. Rendered by AntD directly below the input.
                // The reminder-vs-expiry rule now lives on the Reminder Days
                // field (blocking), so no validator is needed here.
                extra="Leave empty for a document that never expires."
              >
                <DatePicker
                  style={{ width: '100%' }}
                  placeholder="Select Expiry Date"
                  inputReadOnly
                  disabledDate={(current) => current && current < dayjs().startOf('day')}
                />
              </Form.Item>
            </Col>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.expiryDate !== cur.expiryDate}>
              {({ getFieldValue }) => {
                const expiry = getFieldValue('expiryDate');
                if (!expiry) return null;
                // Whole days from today (start) to the picked expiry day. A
                // reminder of N days only makes sense when daysUntilExpiry >= N,
                // otherwise the reminder date would already be in the past.
                const daysUntilExpiry = dayjs(expiry).startOf('day').diff(dayjs().startOf('day'), 'day');
                const REMINDER_CHOICES = [7, 14, 30, 60, 90];
                const allDisabled = REMINDER_CHOICES.every((n) => n > daysUntilExpiry);
                return (
                  <Col xs={24} md={6}>
                    <Form.Item
                      name="reminderDaysBefore"
                      label="Reminder Days"
                      dependencies={['expiryDate']}
                      extra={
                        allDisabled
                          ? `Expiry is ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} away — no reminder window fits. Clear this field to upload without a reminder, or pick a later Expiry Date.`
                          : daysUntilExpiry < 90
                            ? `Options greater than ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} are disabled because the reminder would fall before today.`
                            : undefined
                      }
                      rules={[
                        // Blocking (not warningOnly): a value picked before the
                        // expiry was shortened stays selected even once its
                        // option is disabled, so guard it on submit too.
                        () => ({
                          validator(_, value) {
                            if (!value) return Promise.resolve();
                            if (value > daysUntilExpiry) {
                              return Promise.reject(new Error(
                                `Document expires in ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} — choose ${Math.max(daysUntilExpiry, 0)} days or fewer, or clear it.`
                              ));
                            }
                            return Promise.resolve();
                          },
                        }),
                      ]}
                    >
                      <Select
                        placeholder="Select Reminder Days"
                        allowClear
                      >
                        {REMINDER_CHOICES.map((n) => (
                          <Select.Option
                            key={n}
                            value={n}
                            disabled={n > daysUntilExpiry}
                          >
                            {n} days
                          </Select.Option>
                        ))}
                      </Select>
                    </Form.Item>
                  </Col>
                );
              }}
            </Form.Item>
            <Col xs={24} md={4}>
              <Form.Item
                name="isRenewable"
                htmlFor=""
                label={
                  <Space size={4}>
                    Renewable
                    <Tooltip title="When enabled, you will receive alert reminders before the document expires and the document will be marked for renewal instead of being auto-archived.">
                      <QuestionCircleOutlined style={{ color: '#999', cursor: 'pointer' }} />
                    </Tooltip>
                  </Space>
                }
                valuePropName="checked"
              >
                <Switch checkedChildren="Yes" unCheckedChildren="No" />
              </Form.Item>
            </Col>
            <Form.Item
              noStyle
              shouldUpdate={(prev, cur) =>
                prev.isRenewable !== cur.isRenewable || prev.expiryDate !== cur.expiryDate
              }
            >
              {({ getFieldValue }) =>
                getFieldValue('isRenewable') ? (
                  <Col xs={24} md={6}>
                    {(() => {
                      const expiryVal = getFieldValue('expiryDate');
                      const minDate = expiryVal
                        ? dayjs(expiryVal).startOf('day').add(1, 'day')
                        : dayjs().startOf('day');
                      return (
                        <Form.Item
                          name="renewalDate"
                          label="Renewal Date"
                          dependencies={['expiryDate']}
                          validateTrigger={['onChange', 'onBlur']}
                          // Tell the user the exact earliest valid date BEFORE
                          // they open the calendar — no more wondering why the
                          // visible month is fully greyed out.
                          extra={
                            expiryVal
                              ? `Renewal must be after the Expiry Date. Earliest valid date: ${minDate.format('MMM D, YYYY')}.`
                              : 'Pick an Expiry Date first.'
                          }
                          rules={[
                            ({ getFieldValue: gfv }) => ({
                              validator(_, value) {
                                if (!value) return Promise.resolve();
                                const expiry = gfv('expiryDate');
                                if (!expiry) {
                                  return Promise.reject(
                                    new Error('Please select an Expiry Date before setting a Renewal Date.')
                                  );
                                }
                                // Renewal must be after the expiry date, so a
                                // document can be renewed the day after it expires.
                                const minRenewal = dayjs(expiry).startOf('day').add(1, 'day');
                                if (dayjs(value).startOf('day').isBefore(minRenewal)) {
                                  return Promise.reject(
                                    new Error('Renewal Date must be after the Expiry Date.')
                                  );
                                }
                                return Promise.resolve();
                              },
                            }),
                          ]}
                        >
                          <DatePicker
                            style={{ width: '100%' }}
                            placeholder="Select Renewal Date"
                            inputReadOnly
                            // Hard-disable until an expiry is picked. The
                            // form validator would still reject on submit,
                            // but the picker was openable and would accept
                            // a value, leaving a stale renewal in the field
                            // while expiry was blank — the exact confusion
                            // the tester screenshotted on the Edit modal.
                            disabled={!expiryVal}
                            // Keyed by minDate ms — remounts the picker whenever
                            // the earliest valid date shifts, so the panel
                            // ALWAYS opens on the first selectable month
                            // (Aug 2026 in the reported scenario), never on a
                            // fully-disabled month.
                            key={`renewal-${minDate.valueOf()}`}
                            defaultPickerValue={minDate}
                            disabledDate={(current) => current && current < minDate}
                          />
                        </Form.Item>
                      );
                    })()}
                  </Col>
                ) : null
              }
            </Form.Item>
          </Row>

          <Divider />

          <Form.Item>
            <Space>
              <Button
                type="primary"
                htmlType="submit"
                icon={<UploadOutlined />}
                loading={loading}
                size="large"
              >
                {fileList.length > 1 ? `Upload ${fileList.length} Documents` : 'Upload Document'}
              </Button>
              <Button
                icon={<CloseOutlined />}
                onClick={() => navigate('/documents')}
                size="large"
              >
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Card>

      {/* Manage access for the SELECTED folder — a restricted folder governs any
          document placed in it, so the uploader can view/edit it from here. */}
      <Modal
        title={
          <Space>
            <LockOutlined style={{ color: '#cf1322' }} />
            Manage folder access{selectedFolder ? ` — ${selectedFolder.name}` : ''}
          </Space>
        }
        open={folderAccessOpen}
        onCancel={() => setFolderAccessOpen(false)}
        width={620}
        destroyOnClose
        footer={[
          <Button key="cancel" onClick={() => setFolderAccessOpen(false)}>Cancel</Button>,
          <Button key="save" type="primary" loading={folderAccessSaving} disabled={folderAccessLoading} onClick={saveFolderAccess}>
            Save Access
          </Button>,
        ]}
      >
        {folderAccessLoading ? (
          <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
        ) : (
          <AccessListEditor
            restricted={folderRestricted}
            onRestrictedChange={setFolderRestricted}
            entries={folderAccessEntries}
            onEntriesChange={setFolderAccessEntries}
            subjectOptions={folderSubjectOptions}
            restrictLabel="Restrict this folder"
            restrictHint="When on, only the people below — plus the folder's creator and Org Admins / HR — can see and open its documents."
          />
        )}
      </Modal>
    </div>
  );
};

export default DocumentUpload;
