import { useState, useEffect } from 'react';
import {
  Card, Button, Form, Input, Space, Typography, Divider,
  Row, Col, Upload, Avatar, Tag, message, Spin, Empty,
  Tabs, Modal, Tooltip, Badge, Table, Popconfirm, Alert, Select, Segmented, Checkbox, InputNumber,
} from 'antd';
import {
  DownloadOutlined, SaveOutlined, UploadOutlined,
  FileWordOutlined, FilePdfOutlined, UserOutlined, EditOutlined,
  CheckCircleOutlined, FileTextOutlined, DeleteOutlined,
  PlusOutlined, FileOutlined, PoweroffOutlined, CrownOutlined,
  FormOutlined, EyeOutlined, DownOutlined, PhoneOutlined, ReloadOutlined, ReadOutlined,
} from '@ant-design/icons';
import {
  listTemplates, getOrgPolicyProfile, saveOrgPolicyProfile,
  uploadOrgLogo, removeOrgLogo, generateDocument, uploadTemplate,
  deleteTemplate, bulkDeleteTemplates, toggleTemplate, previewTemplate,
  listArchivedTemplates, restoreTemplate, permanentDeleteTemplate,
  bulkRestoreTemplates, bulkPermanentDeleteTemplates,
  createTemplateFromEditor, updateTemplateInEditor,
  listOrgPolicies, uploadOrgPolicy, updateUploadOrgPolicy, previewOrgPolicy, downloadOrgPolicy, deleteOrgPolicy, bulkDeleteOrgPolicies,
  createOrgPolicyFromEditor, updateOrgPolicyInEditor,
  submitOrgPolicy, publishOrgPolicy, rejectOrgPolicy,
  listArchivedOrgPolicies, restoreOrgPolicy, permanentDeleteOrgPolicy,
  bulkRestoreOrgPolicies, bulkPermanentDeleteOrgPolicies,
} from '../../services/policyTemplate.service.js';
import { setHandbookPlacement } from '../../services/handbook.service.js';
import departmentService from '../../services/department.service.js';
import documentService from '../../services/document.service.js';
import categoryService from '../../services/category.service.js';
import { useNavigate } from 'react-router-dom';
import PolicyEditor from '../../components/common/PolicyEditor.jsx';
import DeleteReasonModal from '../../components/common/DeleteReasonModal.jsx';
import PolicyPreviewModal from '../../components/common/PolicyPreviewModal.jsx';
import { getErrorMessage, rules, LIMITS } from '../../utils/validation.js';
import { formatDate, formatDateTime, formatFileSize, inputCharCount } from '../../utils/helpers.js';
import { splitPhone, countryCodeOptions } from '../../utils/countryCodes.jsx';
import { useAuthStore } from '../../store/authStore.js';
import { isSuperAdmin, isOrgAdmin, hasPermission } from '../../utils/permissions.js';

const { Title, Text, Paragraph } = Typography;

// ─── Shared helpers ───────────────────────────────────────────────────────────

const isPdf = (fileName = '') => /\.pdf$/i.test(fileName);

const TemplateFileIcon = ({ fileName, size = 28 }) =>
  isPdf(fileName)
    ? <FilePdfOutlined  style={{ fontSize: size, color: '#e53935' }} />
    : <FileWordOutlined style={{ fontSize: size, color: '#2563eb' }} />;

const TemplateTypeTag = ({ fileName }) =>
  isPdf(fileName)
    ? <Tag color="red"  style={{ fontSize: 11 }}>PDF</Tag>
    : <Tag color="blue" style={{ fontSize: 11 }}>DOCX</Tag>;

// Approval-workflow status. Legacy policies (null status) count as published.
const POLICY_STATUS_META = {
  draft:     { label: 'Draft',            color: 'default' },
  pending:   { label: 'Pending approval', color: 'gold' },
  published: { label: 'Published',        color: 'green' },
  rejected:  { label: 'Rejected',         color: 'red' },
};
const policyStatusOf = (row) => row?.status || 'published';

// Curated policy library categories (topics). Free-string on the backend, so
// this list can be extended without a migration.
const POLICY_CATEGORIES = [
  'HR', 'Finance', 'IT & Security', 'Legal & Compliance',
  'Health & Safety', 'Operations', 'General',
];
const UNCATEGORISED = 'Uncategorised';
const policyCategoryOf = (row) => (row?.category && row.category.trim()) || UNCATEGORISED;

// ─── Main component ───────────────────────────────────────────────────────────

export default function PolicyDocuments() {
  const { user } = useAuthStore();
  const isAdmin   = isSuperAdmin(user);
  // canManage = org_admin OR super_admin → full policy management (upload,
  // create/edit/delete, Standard Templates, Company Profile). Everyone else
  // (employee / hr / manager) gets a read-only "My Company Policies" view.
  const canManage = isOrgAdmin(user);
  // View (open on screen) and Download (save a copy) are separate,
  // Org-Admin-assignable permissions (admins auto-pass). A viewer can have one
  // without the other — the matching action button is hidden when its
  // permission is absent.
  const canView = hasPermission(user, 'policies:view');
  const canDownload = hasPermission(user, 'policies:download');
  // Authoring workflow (e.g. HR): create/edit-own-draft, and submit-own for
  // admin approval. Admins auto-pass. Approve/Publish/Reject stay canManage-only.
  const canCreatePolicy = canManage || hasPermission(user, 'policies:create');
  const canSubmitPolicy = canManage || hasPermission(user, 'policies:submit');

  // Edit in Office — only offered when the OnlyOffice Document Server is
  // configured (same global check the Documents module uses).
  const navigate = useNavigate();
  const [officeEnabled, setOfficeEnabled] = useState(false);
  useEffect(() => {
    documentService.getOfficeStatus()
      .then((res) => setOfficeEnabled(!!(res.data?.data?.enabled ?? res.data?.enabled)))
      .catch(() => setOfficeEnabled(false));
  }, []);
  const openPolicyOffice = (row) => navigate(`/admin/policy-documents/${row.id}/office-edit`);

  // Admin-managed policy categories (scope=policy), seeded with defaults on the
  // backend so this is never empty. Used to populate the category pickers.
  const [policyCategories, setPolicyCategories] = useState([]);
  useEffect(() => {
    categoryService.getAll({ scope: 'policy' })
      .then((res) => {
        const d = res.data?.data;
        const list = Array.isArray(d) ? d : (d && Object.values(d).find((v) => Array.isArray(v))) || [];
        setPolicyCategories(list);
      })
      .catch(() => setPolicyCategories([]));
  }, []);
  // Options for the category Selects: the managed list, falling back to the
  // built-in defaults if the fetch hasn't returned yet.
  const policyCategoryOptions = (policyCategories.length
    ? policyCategories.map((c) => c.name)
    : POLICY_CATEGORIES
  ).map((name) => ({ label: name, value: name }));

  // ── Standard templates state
  const [templates,        setTemplates]        = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [generating,       setGenerating]       = useState(null);   // templateId
  const [generateModal,    setGenerateModal]    = useState(null);   // template object

  // ── Preview state
  const [previewOpen,    setPreviewOpen]    = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData,    setPreviewData]    = useState(null);
  const [previewTemplate_,setPreviewTemplate_] = useState(null); // template for "Download" btn

  // ── Add template via file upload (super admin only)
  const [addTemplateModal, setAddTemplateModal] = useState(false);
  const [addingTemplate,   setAddingTemplate]   = useState(false);
  const [addPendingFile,   setAddPendingFile]   = useState(null);
  const [addTemplateForm]                        = Form.useForm();

  // ── Create / edit template in editor (super admin only)
  const [tplEditorModal,  setTplEditorModal]  = useState(false); // 'create' | 'edit' | false
  const [editingTpl,      setEditingTpl]      = useState(null);
  const [tplEditorHtml,   setTplEditorHtml]   = useState('');
  const [tplEditorContentError, setTplEditorContentError] = useState('');
  const [savingTplEditor, setSavingTplEditor] = useState(false);
  const [tplEditorForm]                        = Form.useForm();

  // ── Profile state
  const [profile,       setProfile]       = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const [profileForm]                      = Form.useForm();

  // ── My policies state
  const [myPolicies,       setMyPolicies]       = useState([]);
  // Controlled Delete — policy pending a reason-required deletion.
  const [deletePolicyTarget,  setDeletePolicyTarget]  = useState(null);
  const [deletePolicyLoading, setDeletePolicyLoading] = useState(false);
  // Approval workflow — publish (with dept targeting) + reject (with note) modals.
  const [departments,     setDepartments]     = useState([]);
  const [publishTarget,   setPublishTarget]   = useState(null);
  const [publishDeptIds,  setPublishDeptIds]  = useState([]);
  const [publishLoading,  setPublishLoading]  = useState(false);
  const [rejectTarget,    setRejectTarget]    = useState(null);
  const [rejectNote,      setRejectNote]      = useState('');
  const [rejectLoading,   setRejectLoading]   = useState(false);
  // Archive view (soft-deleted policies) + permanent-delete reason modal.
  const [showArchived,      setShowArchived]      = useState(false);
  const [archivedPolicies,  setArchivedPolicies]  = useState([]);
  // Employee Handbook placement modal.
  const [handbookTarget,  setHandbookTarget]  = useState(null);
  const [handbookSection, setHandbookSection] = useState('');
  const [handbookOrder,   setHandbookOrder]   = useState(0);
  const [handbookSaving,  setHandbookSaving]  = useState(false);
  const [loadingArchived,   setLoadingArchived]   = useState(false);
  const [permDeleteTarget,  setPermDeleteTarget]  = useState(null);
  const [permDeleteLoading, setPermDeleteLoading] = useState(false);
  // Standard Templates archive lifecycle.
  const [showArchivedTpl,     setShowArchivedTpl]     = useState(false);
  const [archivedTemplates,   setArchivedTemplates]   = useState([]);
  const [loadingArchivedTpl,  setLoadingArchivedTpl]  = useState(false);
  const [deleteTplTarget,     setDeleteTplTarget]     = useState(null);   // archive (reason)
  const [deleteTplLoading,    setDeleteTplLoading]    = useState(false);
  const [permDeleteTplTarget, setPermDeleteTplTarget] = useState(null);   // permanent (reason)
  const [permDeleteTplLoading,setPermDeleteTplLoading]= useState(false);
  const [loadingMyPolicies,setLoadingMyPolicies] = useState(false);
  // uploadModal is a mode: 'create' | 'edit' | false. Edit mode reuses the
  // same modal for upload-based policies so the admin can rename them or
  // swap the file — the previous version only let editor policies be edited.
  const [uploadModal,      setUploadModal]      = useState(false);
  const [editingUpload,    setEditingUpload]    = useState(null);
  const [uploadingPolicy,  setUploadingPolicy]  = useState(false);
  const [pendingFile,      setPendingFile]      = useState(null);
  const [uploadForm]                             = Form.useForm();
  const [generateForm]                           = Form.useForm();

  // ── Editor (create / edit org policy)
  const [editorModal,  setEditorModal]  = useState(false);  // 'create' | 'edit' | false
  const [editingPolicy,setEditingPolicy]= useState(null);
  const [editorHtml,   setEditorHtml]   = useState('');
  const [editorContentError, setEditorContentError] = useState('');
  const [savingEditor, setSavingEditor] = useState(false);
  const [editorForm]                    = Form.useForm();

  // ── Data fetching ──────────────────────────────────────────────────────────

  const fetchTemplates = async () => {
    setLoadingTemplates(true);
    try {
      // Super admin sees ALL templates (to toggle/delete); others see active only
      const res = await listTemplates(!isAdmin);
      setTemplates(res.data.data || []);
    } catch {
      message.error('Failed to load templates.');
    } finally {
      setLoadingTemplates(false);
    }
  };

  const fetchAll = async () => {
    setLoadingMyPolicies(true);
    try {
      const myRes = await listOrgPolicies({ page: 1, limit: 50 });
      setMyPolicies(myRes.data.data?.data || []);
      // Company profile drives the "generate from template" + Company Profile
      // tab, which only managers see — skip the call for the read-only view.
      if (canManage) {
        // Departments feed the publish-targeting picker.
        departmentService.getAll().then((dRes) => {
          const d = dRes.data?.data;
          setDepartments(Array.isArray(d) ? d : (d && Object.values(d).find((v) => Array.isArray(v))) || []);
        }).catch(() => {});
        const profileRes = await getOrgPolicyProfile();
        const p = profileRes.data.data;
        setProfile(p);
        profileForm.setFieldsValue({
          // Default the company name to the organisation's own name when no
          // policy company name has been saved yet — so a new org doesn't
          // re-type a name it already has. Any name the admin actually saved wins.
          companyName:  p.companyName || user?.organization?.name || '',
          mobileNumber: p.mobileNumber,
          address:      p.address,
          emailId:      p.emailId,
        });
      }
    } catch {
      message.error('Failed to load policy data.');
    } finally {
      setLoadingMyPolicies(false);
    }
  };

  useEffect(() => {
    // Standard Templates tab is manager-only, so employees don't need templates.
    if (canManage) fetchTemplates();
    fetchAll();
  }, []);

  // ── Add Template (super admin) ────────────────────────────────────────────

  const closeAddModal = () => {
    setAddTemplateModal(false);
    addTemplateForm.resetFields();
    setAddPendingFile(null);
  };

  const handleAddTemplate = async (values) => {
    if (!addPendingFile) { message.error('Please select a file.'); return; }
    setAddingTemplate(true);
    try {
      const fd = new FormData();
      fd.append('file', addPendingFile);
      fd.append('name', values.name);
      if (values.description) fd.append('description', values.description);
      await uploadTemplate(fd);
      message.success('Template added successfully.');
      closeAddModal();
      fetchTemplates();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Upload failed.');
    } finally {
      setAddingTemplate(false);
    }
  };

  const handleToggleTemplate = async (id) => {
    try {
      const res     = await toggleTemplate(id);
      const updated = res.data.data;
      setTemplates((prev) => prev.map((t) => (t.id === id ? updated : t)));
      message.success(`Template ${updated.isActive ? 'activated' : 'deactivated'}.`);
    } catch {
      message.error('Failed to update template.');
    }
  };

  // Soft delete → archive (reason required).
  const handleDeleteTemplate = async (reason) => {
    if (!deleteTplTarget) return;
    setDeleteTplLoading(true);
    try {
      await deleteTemplate(deleteTplTarget.id, reason);
      message.success('Template moved to archive.');
      setTemplates((prev) => prev.filter((t) => t.id !== deleteTplTarget.id));
      setDeleteTplTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete template.');
    } finally {
      setDeleteTplLoading(false);
    }
  };

  // Bulk archive templates. Returns true on success so the tab can clear its
  // selection. Removes only the ids the server confirmed as archived.
  const handleBulkDeleteTemplates = async (ids, reason) => {
    try {
      const res = await bulkDeleteTemplates(ids, reason);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Templates moved to archive.');
      setTemplates((prev) => prev.filter((t) => !succeeded.includes(t.id)));
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete templates.');
      return false;
    }
  };

  const fetchArchivedTemplates = async () => {
    setLoadingArchivedTpl(true);
    try {
      const res = await listArchivedTemplates();
      setArchivedTemplates(res.data.data || []);
    } catch {
      message.error('Failed to load archived templates.');
    } finally {
      setLoadingArchivedTpl(false);
    }
  };

  const handleRestoreTemplate = async (tpl) => {
    try {
      await restoreTemplate(tpl.id);
      message.success('Template restored (inactive — activate to use).');
      fetchArchivedTemplates();
      fetchTemplates();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore template.');
    }
  };

  const handlePermanentDeleteTemplate = async (reason) => {
    if (!permDeleteTplTarget) return;
    setPermDeleteTplLoading(true);
    try {
      await permanentDeleteTemplate(permDeleteTplTarget.id, reason);
      message.success('Template permanently deleted.');
      setArchivedTemplates((prev) => prev.filter((t) => t.id !== permDeleteTplTarget.id));
      setPermDeleteTplTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete template.');
    } finally {
      setPermDeleteTplLoading(false);
    }
  };

  // Bulk archived-lifecycle for templates. Both return true on success so the
  // tab can clear its selection; they remove only server-confirmed ids.
  const handleBulkRestoreTemplates = async (ids) => {
    try {
      const res = await bulkRestoreTemplates(ids);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Templates restored.');
      setArchivedTemplates((prev) => prev.filter((t) => !succeeded.includes(t.id)));
      fetchTemplates();
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore templates.');
      return false;
    }
  };

  const handleBulkPermanentDeleteTemplates = async (ids, reason) => {
    try {
      const res = await bulkPermanentDeleteTemplates(ids, reason);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Templates permanently deleted.');
      setArchivedTemplates((prev) => prev.filter((t) => !succeeded.includes(t.id)));
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete templates.');
      return false;
    }
  };

  // ── Preview handlers ──────────────────────────────────────────────────────

  const handlePreview = async (template) => {
    setPreviewTemplate_(template);
    setPreviewData(null);
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const res = await previewTemplate(template.id);
      setPreviewData(res.data.data);
    } catch {
      message.error('Failed to load preview.');
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePreviewDownload = () => {
    if (!previewTemplate_) return;
    setPreviewOpen(false);
    openGenerateModal(previewTemplate_);
  };

  // ── Template editor handlers (super admin) ────────────────────────────────

  const openTplEditorCreate = () => {
    setEditingTpl(null);
    setTplEditorHtml('');
    tplEditorForm.resetFields();
    setTplEditorModal('create');
  };

  const openTplEditorEdit = (tpl) => {
    setEditingTpl(tpl);
    setTplEditorHtml(tpl.htmlContent || '');
    tplEditorForm.setFieldsValue({ name: tpl.name, description: tpl.description || '' });
    setTplEditorModal('edit');
  };

  const closeTplEditorModal = () => {
    setTplEditorModal(false);
    setEditingTpl(null);
    setTplEditorHtml('');
    setTplEditorContentError('');
    tplEditorForm.resetFields();
  };

  const handleSaveTplEditor = async (values) => {
    if (isEditorEmpty(tplEditorHtml)) {
      setTplEditorContentError('Policy Content is required.');
      return;
    }
    setTplEditorContentError('');
    setSavingTplEditor(true);
    try {
      if (tplEditorModal === 'edit' && editingTpl) {
        const res = await updateTemplateInEditor(editingTpl.id, {
          name:        values.name,
          description: values.description,
          htmlContent: tplEditorHtml,
        });
        setTemplates((prev) => prev.map((t) => (t.id === editingTpl.id ? res.data.data : t)));
        message.success('Template updated.');
      } else {
        await createTemplateFromEditor({
          name:        values.name,
          description: values.description,
          htmlContent: tplEditorHtml,
        });
        message.success('Template created.');
        fetchTemplates();
      }
      closeTplEditorModal();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save template.'));
    } finally {
      setSavingTplEditor(false);
    }
  };

  // ── Profile handlers ───────────────────────────────────────────────────────

  const handleSaveProfile = async (values) => {
    setSavingProfile(true);
    try {
      await saveOrgPolicyProfile(values);
      message.success('Company profile saved.');
      const res = await getOrgPolicyProfile();
      setProfile(res.data.data);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogoUpload = async (file) => {
    setUploadingLogo(true);
    try {
      const fd = new FormData();
      // Field name must match the dedicated `uploadLogo` middleware on the
      // backend (`.single('logo')`) — using 'signature' here previously
      // routed through the signature middleware and produced the misleading
      // "Signature must be PNG, JPEG, or WebP." error on the Company Logo
      // field.
      fd.append('logo', file);
      await uploadOrgLogo(fd);
      message.success('Logo uploaded.');
      const res = await getOrgPolicyProfile();
      setProfile(res.data.data);
    } catch (err) {
      message.error(getErrorMessage(err, 'Logo upload failed.'));
    } finally {
      setUploadingLogo(false);
    }
    return false;
  };

  const handleLogoRemove = async () => {
    setRemovingLogo(true);
    try {
      await removeOrgLogo();
      message.success('Logo removed.');
      const res = await getOrgPolicyProfile();
      setProfile(res.data.data);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to remove logo.'));
    } finally {
      setRemovingLogo(false);
    }
  };

  // ── Generate handlers ──────────────────────────────────────────────────────

  const openGenerateModal = (template) => {
    generateForm.setFieldsValue({
      // Pre-fill from the saved Company Profile, applying the SAME company-name
      // fallback the Company Profile tab uses (org name) so the field is never
      // blank just because the profile hasn't been saved yet. Any partial saved
      // values (contact/email/address) are pre-filled too, so the user only
      // fills the gaps rather than starting from an empty form.
      companyName:  profile?.companyName  || user?.organization?.name || '',
      mobileNumber: profile?.mobileNumber || '',
      address:      profile?.address      || '',
      emailId:      profile?.emailId      || '',
    });
    setGenerateModal(template);
  };

  const handleGenerate = async (values) => {
    const template = generateModal;
    setGenerating(template.id);
    try {
      const res = await generateDocument(template.id, {
        ...values,
        logoS3Key: profile?.logoS3Key || null,
      });
      const disposition  = res.headers['content-disposition'] || '';
      const match        = disposition.match(/filename\*?=(?:UTF-8'')?([^;]+)/i);
      const fileName     = match
        ? decodeURIComponent(match[1].replace(/['"]/g, ''))
        : `${template.name}${isPdf(template.fileName) ? '.pdf' : '.docx'}`;
      const contentType  = res.headers['content-type'] || '';
      const blobType     = contentType.includes('pdf')
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

      const url = URL.createObjectURL(new Blob([res.data], { type: blobType }));
      const a   = document.createElement('a');
      a.href     = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      message.success('Document generated and downloaded.');
      setGenerateModal(null);
      generateForm.resetFields();
    } catch (err) {
      message.error(getErrorMessage(err, 'Generation failed. Please try again.'));
    } finally {
      setGenerating(null);
    }
  };

  // ── My policies handlers ───────────────────────────────────────────────────

  const handleUploadPolicy = async (values) => {
    const isEdit = uploadModal === 'edit';
    // Create-mode requires a file; edit-mode file is optional (metadata-only
    // update is a valid case — renaming the policy without touching the PDF).
    if (!isEdit && !pendingFile) { message.error('Please select a file.'); return; }
    setUploadingPolicy(true);
    try {
      const fd = new FormData();
      if (pendingFile) fd.append('file', pendingFile);
      fd.append('name', values.name);
      // Send description even when empty so edit-mode can clear it — the
      // backend treats "" as "clear this field", missing key as "leave alone".
      fd.append('description', values.description || '');
      fd.append('category', values.category || '');
      if (isEdit) {
        await updateUploadOrgPolicy(editingUpload.id, fd);
        message.success('Policy updated.');
      } else {
        await uploadOrgPolicy(fd);
        message.success('Policy uploaded.');
      }
      closeUploadModal();
      const res = await listOrgPolicies({ page: 1, limit: 50 });
      setMyPolicies(res.data.data?.data || []);
    } catch (err) {
      message.error(getErrorMessage(err, isEdit ? 'Update failed.' : 'Upload failed.'));
    } finally {
      setUploadingPolicy(false);
    }
  };

  const openUploadCreate = () => {
    setEditingUpload(null);
    setPendingFile(null);
    uploadForm.resetFields();
    setUploadModal('create');
  };

  const openUploadEdit = (policy) => {
    setEditingUpload(policy);
    setPendingFile(null);
    uploadForm.setFieldsValue({ name: policy.name, description: policy.description || '', category: policy.category || undefined });
    setUploadModal('edit');
  };

  const closeUploadModal = () => {
    setUploadModal(false);
    setEditingUpload(null);
    setPendingFile(null);
    uploadForm.resetFields();
  };

  const handleViewPolicy = async (policy) => {
    try {
      const res = await previewOrgPolicy(policy.id);
      const { url } = res.data.data || {};
      if (url) {
        // Open on screen (new tab) without triggering a save.
        window.open(url, '_blank', 'noopener');
      } else {
        message.error('Unable to open this policy for viewing.');
      }
    } catch {
      message.error('Unable to open this policy for viewing.');
    }
  };

  const handleDownloadPolicy = async (policy) => {
    try {
      const res = await downloadOrgPolicy(policy.id);
      const blob = res.data;

      // Upload-based policies come back as JSON { url, fileName } wrapped in
      // a blob (because responseType is 'blob'). Editor-based policies come
      // back as raw DOCX bytes with Content-Disposition. Branch on the blob's
      // MIME type — application/json means the URL path, anything else is
      // treated as a downloadable file.
      if (blob.type?.includes('application/json')) {
        const parsed = JSON.parse(await blob.text());
        const url = parsed?.data?.url;
        const fileName = parsed?.data?.fileName || policy.fileName;
        if (!url) throw new Error('Missing download URL.');
        const a = document.createElement('a');
        a.href     = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }

      // Binary case (editor-generated DOCX). Read filename from
      // Content-Disposition when present, else fall back to the policy name.
      const cd = res.headers?.['content-disposition'] || '';
      const match = cd.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
      const fileName = match
        ? decodeURIComponent(match[1].replace(/^"|"$/g, ''))
        : `${policy.name}.docx`;
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href     = objUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch (err) {
      message.error(getErrorMessage(err, 'Download failed.'));
    }
  };

  // ── Archive handlers ───────────────────────────────────────────────────────
  const fetchArchived = async () => {
    setLoadingArchived(true);
    try {
      const res = await listArchivedOrgPolicies({ page: 1, limit: 50 });
      setArchivedPolicies(res.data.data?.data || []);
    } catch {
      message.error('Failed to load archived policies.');
    } finally {
      setLoadingArchived(false);
    }
  };

  const handleRestorePolicy = async (policy) => {
    try {
      await restoreOrgPolicy(policy.id);
      message.success('Policy restored (as a draft).');
      fetchArchived();
      fetchAll();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore policy.');
    }
  };

  const handlePermanentDeletePolicy = async (reason) => {
    if (!permDeleteTarget) return;
    setPermDeleteLoading(true);
    try {
      await permanentDeleteOrgPolicy(permDeleteTarget.id, reason);
      message.success('Policy permanently deleted.');
      setArchivedPolicies((prev) => prev.filter((p) => p.id !== permDeleteTarget.id));
      setPermDeleteTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete policy.');
    } finally {
      setPermDeleteLoading(false);
    }
  };

  const handleBulkRestorePolicies = async (ids) => {
    try {
      const res = await bulkRestoreOrgPolicies(ids);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Policies restored.');
      setArchivedPolicies((prev) => prev.filter((p) => !succeeded.includes(p.id)));
      fetchAll();
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to restore policies.');
      return false;
    }
  };

  const handleBulkPermanentDeletePolicies = async (ids, reason) => {
    try {
      const res = await bulkPermanentDeleteOrgPolicies(ids, reason);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Policies permanently deleted.');
      setArchivedPolicies((prev) => prev.filter((p) => !succeeded.includes(p.id)));
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to permanently delete policies.');
      return false;
    }
  };

  // ── Approval workflow handlers ─────────────────────────────────────────────
  const handleSubmitPolicy = async (policy) => {
    try {
      await submitOrgPolicy(policy.id);
      message.success('Policy submitted for approval.');
      fetchAll();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to submit policy.');
    }
  };

  const openPublish = (policy) => {
    setPublishTarget(policy);
    setPublishDeptIds(Array.isArray(policy.departmentIds) ? policy.departmentIds : []);
  };
  const handlePublish = async () => {
    if (!publishTarget) return;
    setPublishLoading(true);
    try {
      await publishOrgPolicy(publishTarget.id, publishDeptIds);
      message.success('Policy published.');
      setPublishTarget(null);
      fetchAll();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to publish policy.');
    } finally {
      setPublishLoading(false);
    }
  };

  const openReject = (policy) => { setRejectTarget(policy); setRejectNote(''); };
  const handleReject = async () => {
    if (!rejectTarget) return;
    setRejectLoading(true);
    try {
      await rejectOrgPolicy(rejectTarget.id, rejectNote.trim());
      message.success('Policy rejected.');
      setRejectTarget(null);
      fetchAll();
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to reject policy.');
    } finally {
      setRejectLoading(false);
    }
  };

  const handleDeletePolicy = async (reason) => {
    if (!deletePolicyTarget) return;
    setDeletePolicyLoading(true);
    try {
      await deleteOrgPolicy(deletePolicyTarget.id, reason);
      message.success('Policy deleted.');
      setMyPolicies((prev) => prev.filter((p) => p.id !== deletePolicyTarget.id));
      setDeletePolicyTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Delete failed.');
    } finally {
      setDeletePolicyLoading(false);
    }
  };

  const handleBulkDeletePolicies = async (ids, reason) => {
    try {
      const res = await bulkDeleteOrgPolicies(ids, reason);
      const succeeded = (res.data?.data?.succeeded || []).map((s) => s.id);
      message.success(res.data?.message || 'Policies moved to archive.');
      setMyPolicies((prev) => prev.filter((p) => !succeeded.includes(p.id)));
      return true;
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to delete policies.');
      return false;
    }
  };

  // ── Employee Handbook placement ─────────────────────────────────────────────
  const openHandbookModal = (policy) => {
    setHandbookTarget(policy);
    setHandbookSection(policy.handbookSection || '');
    setHandbookOrder(policy.handbookOrder ?? 0);
  };
  const handleSaveHandbook = async () => {
    if (!handbookTarget) return;
    setHandbookSaving(true);
    const clean = handbookSection.trim();
    try {
      await setHandbookPlacement(handbookTarget.id, { section: clean, order: handbookOrder });
      message.success(clean ? 'Added to the Employee Handbook.' : 'Removed from the Employee Handbook.');
      setMyPolicies((prev) => prev.map((p) => (p.id === handbookTarget.id
        ? { ...p, handbookSection: clean || null, handbookOrder: clean ? (Number(handbookOrder) || 0) : null }
        : p)));
      setHandbookTarget(null);
    } catch (e) {
      message.error(e?.response?.data?.message || 'Failed to update the handbook.');
    } finally {
      setHandbookSaving(false);
    }
  };

  // ── Editor handlers ────────────────────────────────────────────────────────

  const openCreateEditor = () => {
    setEditingPolicy(null);
    setEditorHtml('');
    editorForm.resetFields();
    setEditorModal('create');
  };

  const openEditEditor = (policy) => {
    setEditingPolicy(policy);
    setEditorHtml(policy.htmlContent || '');
    editorForm.setFieldsValue({ name: policy.name, description: policy.description || '', category: policy.category || undefined });
    setEditorModal('edit');
  };

  const closeEditorModal = () => {
    setEditorModal(false);
    setEditingPolicy(null);
    setEditorHtml('');
    setEditorContentError('');
    editorForm.resetFields();
  };

  // A ProseMirror-empty document also renders as '<p></p>' or '<p><br></p>'
  // depending on the browser — normalise both, plus any stripped whitespace.
  const isEditorEmpty = (html) => {
    if (!html) return true;
    const stripped = html
      .replace(/<p><br\/?><\/p>/gi, '')
      .replace(/<p><\/p>/gi, '')
      .replace(/<[^>]+>/g, '')
      .trim();
    return stripped.length === 0;
  };

  const handleSaveEditor = async (values) => {
    if (isEditorEmpty(editorHtml)) {
      setEditorContentError('Policy Content is required.');
      return;
    }
    setEditorContentError('');
    setSavingEditor(true);
    try {
      if (editorModal === 'edit' && editingPolicy) {
        await updateOrgPolicyInEditor(editingPolicy.id, {
          name: values.name,
          description: values.description,
          htmlContent: editorHtml,
          category: values.category || null,
        });
        message.success('Policy updated.');
      } else {
        await createOrgPolicyFromEditor({
          name: values.name,
          description: values.description,
          htmlContent: editorHtml,
          category: values.category || null,
        });
        message.success('Policy created.');
      }
      closeEditorModal();
      const res = await listOrgPolicies({ page: 1, limit: 50 });
      setMyPolicies(res.data.data?.data || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save policy.'));
    } finally {
      setSavingEditor(false);
    }
  };

  const profileComplete =
    profile?.companyName && profile?.mobileNumber &&
    profile?.address     && profile?.emailId;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div style={{ padding: 24 }}>
      {/* Controlled Delete — reason required before deleting a policy. */}
      <DeleteReasonModal
        open={!!deletePolicyTarget}
        title="Delete Policy"
        itemName={deletePolicyTarget?.title || deletePolicyTarget?.name}
        loading={deletePolicyLoading}
        onCancel={() => setDeletePolicyTarget(null)}
        onConfirm={handleDeletePolicy}
      />

      {/* Permanent delete from the Archive — reason required, then it's gone for good. */}
      <DeleteReasonModal
        open={!!permDeleteTarget}
        title="Permanently Delete Policy"
        itemName={permDeleteTarget?.name}
        loading={permDeleteLoading}
        onCancel={() => setPermDeleteTarget(null)}
        onConfirm={handlePermanentDeletePolicy}
      />

      {/* Standard Template — archive (soft delete) + permanent delete, both reason-required. */}
      <DeleteReasonModal
        open={!!deleteTplTarget}
        title="Delete Template"
        itemName={deleteTplTarget?.name}
        loading={deleteTplLoading}
        onCancel={() => setDeleteTplTarget(null)}
        onConfirm={handleDeleteTemplate}
      />
      <DeleteReasonModal
        open={!!permDeleteTplTarget}
        title="Permanently Delete Template"
        itemName={permDeleteTplTarget?.name}
        loading={permDeleteTplLoading}
        onCancel={() => setPermDeleteTplTarget(null)}
        onConfirm={handlePermanentDeleteTemplate}
      />

      {/* Employee Handbook placement — set a section to add the policy to the
          handbook, or clear the section to remove it. */}
      <Modal
        open={!!handbookTarget}
        title="Employee Handbook"
        onCancel={() => setHandbookTarget(null)}
        onOk={handleSaveHandbook}
        okText="Save"
        confirmLoading={handbookSaving}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Add this policy to the Employee Handbook by giving it a section. Employees see published handbook items grouped by section and confirm they've read each one. Clear the section to remove it from the handbook."
        />
        <div style={{ marginBottom: 12 }}>
          <Text strong>Policy</Text>
          <div><Text type="secondary">{handbookTarget?.name}</Text></div>
        </div>
        <div style={{ marginBottom: 12 }}>
          <Text strong>Handbook section</Text>
          <Select
            style={{ width: '100%', marginTop: 4 }}
            placeholder="e.g. Welcome, Code of Conduct, Leave & Attendance…"
            allowClear
            showSearch
            mode="tags"
            maxCount={1}
            value={handbookSection ? [handbookSection] : []}
            onChange={(vals) => setHandbookSection(vals[vals.length - 1] || '')}
            options={[
              'Welcome', 'Code of Conduct', 'Leave & Attendance', 'IT & Security',
              'Health & Safety', 'Benefits', 'Grievance & Discipline',
            ].map((s) => ({ label: s, value: s }))}
            tokenSeparators={[]}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>Pick a suggestion or type your own. Leave empty to remove from the handbook.</Text>
        </div>
        <div>
          <Text strong>Order within section</Text>
          <div>
            <InputNumber
              min={0}
              value={handbookOrder}
              onChange={(v) => setHandbookOrder(v ?? 0)}
              disabled={!handbookSection.trim()}
              style={{ marginTop: 4 }}
            />
            <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>Lower numbers appear first.</Text>
          </div>
        </div>
      </Modal>

      {/* Publish — choose which departments the policy goes to (empty = whole org). */}
      <Modal
        open={!!publishTarget}
        title={`Publish "${publishTarget?.name || ''}"`}
        okText="Publish"
        confirmLoading={publishLoading}
        onOk={handlePublish}
        onCancel={() => setPublishTarget(null)}
      >
        <p style={{ marginTop: 0 }}>
          Publishing makes this policy visible to employees and notifies them. Choose the
          target departments, or leave empty to publish to the <strong>whole organisation</strong>.
        </p>
        <Select
          mode="multiple"
          allowClear
          style={{ width: '100%' }}
          placeholder="All departments (whole organisation)"
          value={publishDeptIds}
          onChange={setPublishDeptIds}
          optionFilterProp="label"
          options={departments.map((d) => ({ label: d.name, value: d.id }))}
        />
      </Modal>

      {/* Reject — send the policy back to its author with an optional note. */}
      <Modal
        open={!!rejectTarget}
        title={`Reject "${rejectTarget?.name || ''}"`}
        okText="Reject"
        okButtonProps={{ danger: true }}
        confirmLoading={rejectLoading}
        onOk={handleReject}
        onCancel={() => setRejectTarget(null)}
      >
        <p style={{ marginTop: 0 }}>The author will be notified. Add a reason so they know what to fix.</p>
        <Input.TextArea
          rows={3}
          value={rejectNote}
          onChange={(e) => setRejectNote(e.target.value)}
          maxLength={500}
          showCount
          placeholder="Reason for rejection (optional)"
        />
      </Modal>

      <Title level={3} style={{ margin: 0 }}>Policy Documents</Title>
      <Text type="secondary" style={{ display: 'block', marginBottom: 24 }}>
        {canManage
          ? 'Use standard policy templates or upload your own company policies.'
          : 'View and download your organisation’s policies.'}
      </Text>

      <Tabs
        defaultActiveKey={canManage ? 'generate' : 'my-policies'}
        items={[
          /* ── Tab 1: Standard Templates (managers only) ─────────────────── */
          ...(canManage ? [{
            key: 'generate',
            label: (
              <Space>
                <FileWordOutlined />
                Standard Templates
                {templates.length > 0 && <Tag color="blue">{templates.length}</Tag>}
              </Space>
            ),
            children: (
              <>
                <div style={{ marginBottom: 12 }}>
                  <Segmented
                    value={showArchivedTpl ? 'archived' : 'active'}
                    onChange={(v) => {
                      const arch = v === 'archived';
                      setShowArchivedTpl(arch);
                      if (arch) fetchArchivedTemplates();
                    }}
                    options={[
                      { label: 'Active', value: 'active' },
                      { label: 'Archived', value: 'archived' },
                    ]}
                  />
                </div>
                <GenerateTab
                  templates={showArchivedTpl ? archivedTemplates : templates}
                  loading={showArchivedTpl ? loadingArchivedTpl : loadingTemplates}
                  generating={generating}
                  profileComplete={profileComplete}
                  isAdmin={isAdmin}
                  archived={showArchivedTpl}
                  onGenerate={openGenerateModal}
                  onPreview={handlePreview}
                  onAddTemplate={() => setAddTemplateModal(true)}
                  onCreateInEditor={openTplEditorCreate}
                  onEditInEditor={openTplEditorEdit}
                  onToggleTemplate={handleToggleTemplate}
                  onDeleteTemplate={(tpl) => setDeleteTplTarget(tpl)}
                  onBulkDelete={handleBulkDeleteTemplates}
                  onBulkRestore={handleBulkRestoreTemplates}
                  onBulkPermanentDelete={handleBulkPermanentDeleteTemplates}
                  onRestoreTemplate={handleRestoreTemplate}
                  onPermanentDeleteTemplate={(tpl) => setPermDeleteTplTarget(tpl)}
                />
              </>
            ),
          }] : []),

          /* ── Tab 2: My Company Policies (everyone) ─────────────────────── */
          {
            key: 'my-policies',
            label: (
              <Space>
                <FileOutlined />
                {canCreatePolicy ? 'My Company Policies' : 'Company Policies'}
                {myPolicies.length > 0 && <Tag color="green">{myPolicies.length}</Tag>}
              </Space>
            ),
            children: (
              <>
                {canManage && (
                  <div style={{ marginBottom: 12 }}>
                    <Segmented
                      value={showArchived ? 'archived' : 'active'}
                      onChange={(v) => {
                        const arch = v === 'archived';
                        setShowArchived(arch);
                        if (arch) fetchArchived();
                      }}
                      options={[
                        { label: 'Active', value: 'active' },
                        { label: 'Archived', value: 'archived' },
                      ]}
                    />
                  </div>
                )}
                {showArchived ? (
                  <MyPoliciesTab
                    policies={archivedPolicies}
                    loading={loadingArchived}
                    canManage={canManage}
                    canView={canView}
                    canDownload={canDownload}
                    archived
                    onView={handleViewPolicy}
                    onDownload={handleDownloadPolicy}
                    onRestore={handleRestorePolicy}
                    onPermanentDelete={(policy) => setPermDeleteTarget(policy)}
                    onBulkRestore={handleBulkRestorePolicies}
                    onBulkPermanentDelete={handleBulkPermanentDeletePolicies}
                  />
                ) : (
                  <MyPoliciesTab
                    policies={myPolicies}
                    loading={loadingMyPolicies}
                    canManage={canManage}
                    canCreate={canCreatePolicy}
                    canSubmit={canSubmitPolicy}
                    currentUserId={user?.id}
                    canView={canView}
                    canDownload={canDownload}
                    officeEnabled={officeEnabled}
                    onEditInOffice={openPolicyOffice}
                    onUpload={openUploadCreate}
                    onCreateInEditor={openCreateEditor}
                    onEditInEditor={openEditEditor}
                    onEditUpload={openUploadEdit}
                    onView={handleViewPolicy}
                    onDownload={handleDownloadPolicy}
                    onDelete={(policy) => setDeletePolicyTarget(policy)}
                    onBulkDelete={handleBulkDeletePolicies}
                    onSetHandbook={openHandbookModal}
                    onSubmit={handleSubmitPolicy}
                    onPublish={openPublish}
                    onReject={openReject}
                  />
                )}
              </>
            ),
          },

          /* ── Tab 3: Company Profile (managers only) ────────────────────── */
          ...(canManage ? [{
            key: 'profile',
            label: (
              <Space>
                <EditOutlined />
                Company Profile
                {profileComplete && <CheckCircleOutlined style={{ color: '#52c41a' }} />}
              </Space>
            ),
            children: (
              <ProfileTab
                form={profileForm}
                profile={profile}
                saving={savingProfile}
                uploadingLogo={uploadingLogo}
                removingLogo={removingLogo}
                onSave={handleSaveProfile}
                onLogoUpload={handleLogoUpload}
                onLogoRemove={handleLogoRemove}
              />
            ),
          }] : []),
        ]}
      />

      {/* ── Generate Modal ─────────────────────────────────────────────────── */}
      <GenerateModal
        template={generateModal}
        form={generateForm}
        profile={profile}
        profileComplete={profileComplete}
        generating={!!generating}
        onFinish={handleGenerate}
        onClose={() => { setGenerateModal(null); generateForm.resetFields(); }}
      />

      {/* ── Create / Edit Policy in Editor (org admin) ───────────────────── */}
      <Modal
        title={
          <Space>
            <EditOutlined style={{ color: '#722ed1' }} />
            {editorModal === 'edit' ? `Edit: ${editingPolicy?.name}` : 'Create Policy in Editor'}
          </Space>
        }
        open={!!editorModal}
        onCancel={closeEditorModal}
        footer={null}
        width={860}
        destroyOnClose
      >
        <Form form={editorForm} layout="vertical" onFinish={handleSaveEditor}>
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item
                label="Policy Name"
                name="name"
                rules={rules.policyName()} validateFirst
              >
                <Input
                  placeholder="e.g. Travel Reimbursement Policy, Anti-Harassment Policy"
                  maxLength={LIMITS.POLICY_NAME_MAX}
                  showCount={inputCharCount}
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Description" name="description">
                <Input placeholder="Short description (optional)" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Category" name="category">
            <Select
              placeholder="Select a category (optional)"
              allowClear
              showSearch
              options={policyCategoryOptions}
            />
          </Form.Item>

          <Form.Item label="Policy Content" required style={{ marginBottom: 0 }}>
            {editorContentError && (
              <div style={{ color: '#ff4d4f', fontSize: 14, marginBottom: 6 }}>
                {editorContentError}
              </div>
            )}
            <PolicyEditor
              value={editorHtml}
              onChange={(html) => {
                setEditorHtml(html);
                if (editorContentError && !isEditorEmpty(html)) {
                  setEditorContentError('');
                }
              }}
              // Enable the variable-insert row — the org's own Policy Profile
              // (company name, contact number, address, email id) is used to
              // substitute the placeholders when the DOCX is downloaded, same
              // as the super-admin template flow.
              showVars={true}
              placeholder="Write your company policy here — use bold text for headings, bullet points for lists..."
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
                icon={<DownloadOutlined />}
                // Validate the editor content on every save click, independent of
                // the Form's field validation. Otherwise, when Policy Name is ALSO
                // empty the field validation fails first and onFinish (which checks
                // the content) never runs — so the content error never appeared
                // next to the name error.
                onClick={() => setEditorContentError(
                  isEditorEmpty(editorHtml) ? 'Policy Content is required.' : '',
                )}
              >
                {editorModal === 'edit' ? 'Save Changes' : 'Save Policy'}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* ── Template Preview Modal ───────────────────────────────────────── */}
      <PolicyPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        previewData={previewData}
        loading={previewLoading}
        onDownload={previewTemplate_ ? handlePreviewDownload : undefined}
      />

      {/* ── Add Template via file upload (super admin) ───────────────────── */}
      <AddTemplateModal
        open={addTemplateModal}
        form={addTemplateForm}
        saving={addingTemplate}
        pendingFile={addPendingFile}
        onFileSelect={setAddPendingFile}
        onFinish={handleAddTemplate}
        onClose={closeAddModal}
      />

      {/* ── Create / Edit Template in Editor (super admin) ───────────────── */}
      <Modal
        title={
          <Space>
            <FormOutlined style={{ color: '#722ed1' }} />
            {tplEditorModal === 'edit'
              ? `Edit Template: ${editingTpl?.name}`
              : 'Create Policy Template in Editor'}
          </Space>
        }
        open={!!tplEditorModal}
        onCancel={closeTplEditorModal}
        footer={null}
        width={900}
        destroyOnClose
      >
        <Form form={tplEditorForm} layout="vertical" onFinish={handleSaveTplEditor}>
          <Row gutter={16}>
            <Col span={16}>
              <Form.Item
                label="Template Name"
                name="name"
                rules={[{ required: true, message: 'Template name is required.' }]}
              >
                <Input placeholder="e.g. Leave Policy, Code of Conduct, Privacy Policy" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Description" name="description">
                <Input placeholder="Short description (optional)" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Policy Content" required style={{ marginBottom: 0 }}>
            {tplEditorContentError && (
              <div style={{ color: '#ff4d4f', fontSize: 14, marginBottom: 6 }}>
                {tplEditorContentError}
              </div>
            )}
            <PolicyEditor
              value={tplEditorHtml}
              onChange={(html) => {
                setTplEditorHtml(html);
                if (tplEditorContentError && !isEditorEmpty(html)) {
                  setTplEditorContentError('');
                }
              }}
              showVars={true}
              placeholder="Write your policy here. Click the variable buttons above to insert placeholders like {company_name} that will be replaced with each organisation's details..."
            />
          </Form.Item>

          <Divider style={{ margin: '12px 0' }} />
          <div style={{ textAlign: 'right' }}>
            <Space>
              <Button onClick={closeTplEditorModal}>Cancel</Button>
              <Button
                type="primary"
                htmlType="submit"
                loading={savingTplEditor}
                icon={<FormOutlined />}
                // Same as the org-policy editor: validate content on click,
                // independent of field validation, so the content error still
                // shows when the template Name is also empty.
                onClick={() => setTplEditorContentError(
                  isEditorEmpty(tplEditorHtml) ? 'Policy Content is required.' : '',
                )}
              >
                {tplEditorModal === 'edit' ? 'Save Changes' : 'Save Template'}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>

      {/* ── Upload / Edit My Policy Modal ─────────────────────────────────── */}
      <Modal
        title={
          <Space>
            {uploadModal === 'edit' ? <EditOutlined /> : <PlusOutlined />}
            {uploadModal === 'edit' ? 'Edit Company Policy' : 'Upload Company Policy'}
          </Space>
        }
        open={!!uploadModal}
        onCancel={closeUploadModal}
        footer={null}
        width={500}
      >
        <Paragraph type="secondary" style={{ marginBottom: 16 }}>
          {uploadModal === 'edit'
            ? 'Update the policy name or description. Optionally replace the stored file — leave blank to keep the current file.'
            : 'Upload any policy document specific to your organisation (PDF, Word, etc.). Stored privately for your organisation only.'}
        </Paragraph>
        <Form form={uploadForm} layout="vertical" onFinish={handleUploadPolicy}>
          <Form.Item
            label="Policy Name"
            name="name"
            rules={rules.policyName()} validateFirst
          >
            <Input
              placeholder="e.g. Anti-Harassment Policy, Travel Reimbursement Policy"
              maxLength={LIMITS.POLICY_NAME_MAX}
              showCount={inputCharCount}
            />
          </Form.Item>
          <Form.Item label="Description" name="description">
            <Input.TextArea rows={2} placeholder="Brief description (optional)" />
          </Form.Item>
          <Form.Item label="Category" name="category">
            <Select
              placeholder="Select a category (optional)"
              allowClear
              showSearch
              options={policyCategoryOptions}
            />
          </Form.Item>
          <Form.Item
            label={uploadModal === 'edit' ? 'Replace File (optional)' : 'Document File'}
            required={uploadModal !== 'edit'}
          >
            {uploadModal === 'edit' && editingUpload?.fileName && !pendingFile && (
              <div style={{ marginBottom: 8, fontSize: 12, color: '#666' }}>
                Current: <Text code style={{ fontSize: 12 }}>{editingUpload.fileName}</Text>
              </div>
            )}
            <Upload
              accept=".pdf,.docx,.doc"
              maxCount={1}
              beforeUpload={(file) => { setPendingFile(file); return false; }}
              onRemove={() => setPendingFile(null)}
              fileList={pendingFile ? [{ uid: '-1', name: pendingFile.name, status: 'done' }] : []}
            >
              <Button icon={<UploadOutlined />}>
                {uploadModal === 'edit' ? 'Choose New File' : 'Select File (PDF / Word)'}
              </Button>
            </Upload>
          </Form.Item>
          <div style={{ textAlign: 'right' }}>
            <Space>
              <Button onClick={closeUploadModal}>Cancel</Button>
              <Button type="primary" htmlType="submit" loading={uploadingPolicy}>
                {uploadModal === 'edit' ? 'Save Changes' : 'Upload Policy'}
              </Button>
            </Space>
          </div>
        </Form>
      </Modal>
    </div>
  );
}

// ─── Tab 1: Standard Templates ────────────────────────────────────────────────

function GenerateTab({
  templates, loading, generating, profileComplete,
  isAdmin, archived = false, onGenerate, onPreview, onAddTemplate, onCreateInEditor, onEditInEditor,
  onToggleTemplate, onDeleteTemplate, onBulkDelete, onBulkRestore, onBulkPermanentDelete,
  onRestoreTemplate, onPermanentDeleteTemplate,
}) {
  // Bulk select (super admin). Active view → archive; Archived view → restore /
  // permanent delete. Templates render as cards, so selection is a checkbox on
  // each card + a "Select all" above the grid.
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkOpen, setBulkOpen] = useState(false);            // archive reason
  const [bulkPurgeOpen, setBulkPurgeOpen] = useState(false);  // permanent reason
  const [bulkLoading, setBulkLoading] = useState(false);
  const bulkSelectable = isAdmin && (archived
    ? (typeof onBulkRestore === 'function' || typeof onBulkPermanentDelete === 'function')
    : typeof onBulkDelete === 'function');
  const toggleSelect = (id, checked) =>
    setSelectedIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));
  const runBulkDelete = async (reason) => {
    setBulkLoading(true);
    const ok = await onBulkDelete(selectedIds, reason);
    setBulkLoading(false);
    if (ok) { setBulkOpen(false); setSelectedIds([]); }
  };
  const runBulkRestore = async () => {
    setBulkLoading(true);
    const ok = await onBulkRestore(selectedIds);
    setBulkLoading(false);
    if (ok) setSelectedIds([]);
  };
  const runBulkPurge = async (reason) => {
    setBulkLoading(true);
    const ok = await onBulkPermanentDelete(selectedIds, reason);
    setBulkLoading(false);
    if (ok) { setBulkPurgeOpen(false); setSelectedIds([]); }
  };

  if (loading) return <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>;

  return (
    <>
      {/* Header row: profile reminder + Add Template button (super admin only) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
        <div style={{ flex: 1, marginRight: 16 }}>
          {!profileComplete && (
            <Card style={{ background: '#fffbe6', borderColor: '#ffe58f' }} size="small">
              <Text>
                Set up your <Text strong>Company Profile</Text> (third tab) to pre-fill your details automatically when generating documents.
              </Text>
            </Card>
          )}
        </div>
        {isAdmin && (
          <Space wrap>
            {bulkSelectable && selectedIds.length > 0 && (
              <>
                <Text type="secondary" style={{ fontSize: 13 }}>{selectedIds.length} selected</Text>
                <Button size="small" onClick={() => setSelectedIds([])}>Clear</Button>
                {!archived && (
                  <Button danger type="primary" size="small" icon={<DeleteOutlined />} onClick={() => setBulkOpen(true)}>
                    Delete selected
                  </Button>
                )}
                {archived && typeof onBulkRestore === 'function' && (
                  <Popconfirm
                    title={`Restore ${selectedIds.length} template${selectedIds.length === 1 ? '' : 's'}?`}
                    okText="Restore"
                    onConfirm={runBulkRestore}
                  >
                    <Button size="small" icon={<ReloadOutlined />} loading={bulkLoading}>Restore selected</Button>
                  </Popconfirm>
                )}
                {archived && typeof onBulkPermanentDelete === 'function' && (
                  <Button danger type="primary" size="small" icon={<DeleteOutlined />} onClick={() => setBulkPurgeOpen(true)}>
                    Delete forever
                  </Button>
                )}
                <Divider type="vertical" />
              </>
            )}
            <Button
              icon={<FormOutlined />}
              onClick={onCreateInEditor}
            >
              Create in Editor
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={onAddTemplate}
            >
              Upload Template
            </Button>
          </Space>
        )}
      </div>

      {/* Bulk archive — one shared reason for all selected templates. */}
      <DeleteReasonModal
        open={bulkOpen}
        title={`Delete ${selectedIds.length} template${selectedIds.length === 1 ? '' : 's'}`}
        itemName={`${selectedIds.length} selected template${selectedIds.length === 1 ? '' : 's'}`}
        loading={bulkLoading}
        onCancel={() => setBulkOpen(false)}
        onConfirm={runBulkDelete}
      />
      {/* Bulk permanent delete (archived view) — one shared reason. */}
      <DeleteReasonModal
        open={bulkPurgeOpen}
        title={`Permanently delete ${selectedIds.length} template${selectedIds.length === 1 ? '' : 's'}`}
        itemName={`${selectedIds.length} selected template${selectedIds.length === 1 ? '' : 's'}`}
        loading={bulkLoading}
        onCancel={() => setBulkPurgeOpen(false)}
        onConfirm={runBulkPurge}
      />

      {/* Super admin status banner */}
      {isAdmin && (
        <Alert
          type="info"
          showIcon
          icon={<CrownOutlined />}
          message="You are viewing as Platform Admin — you can add, activate/deactivate, and delete templates here."
          style={{ marginBottom: 16 }}
        />
      )}

      {/* Empty state */}
      {templates.length === 0 && (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            isAdmin
              ? 'No templates yet. Click "Add Template" to upload the first one.'
              : 'No standard templates available yet. Contact your platform admin.'
          }
        />
      )}

      {/* Select-all — the card grid has no table header to host AntD's built-in
          select-all, so provide one here (active super-admin view only). */}
      {bulkSelectable && templates.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <Checkbox
            checked={selectedIds.length === templates.length}
            indeterminate={selectedIds.length > 0 && selectedIds.length < templates.length}
            onChange={(e) => setSelectedIds(e.target.checked ? templates.map((t) => t.id) : [])}
          >
            Select all ({templates.length})
          </Checkbox>
        </div>
      )}

      {/* Template cards */}
      {/* Stretch only in the org view so its bottom-pinned button rows align;
          the super-admin view keeps default top-alignment with its actions footer. */}
      <Row gutter={[16, 16]} align={isAdmin ? 'top' : 'stretch'}>
        {templates.map((t) => (
          <Col xs={24} sm={12} lg={8} key={t.id}>
            <Card
              hoverable={t.isActive}
              style={{
                height: '100%',
                opacity: t.isActive ? 1 : 0.55,
                border: t.isActive ? undefined : '1px dashed #d9d9d9',
                // Org view only: make the card a flex column so its two-button
                // row pins to the bottom. Super admin keeps normal block layout
                // + AntD's `actions` footer (untouched).
                ...(isAdmin ? {} : { display: 'flex', flexDirection: 'column' }),
              }}
              styles={isAdmin ? undefined : { body: { flex: 1, display: 'flex', flexDirection: 'column' } }}
              // Super admin keeps the compact multi-action footer; the org view
              // renders its two buttons as a proper button row inside the body
              // (see below) instead of AntD's divided `actions` cells.
              actions={isAdmin
                ? (archived
                  ? [
                      /* Archived template: Preview + Restore + Delete forever.
                         Icon-only so the (equal-width) action cells never
                         overflow the card — "Delete forever" used to spill out. */
                      <Tooltip key="preview" title="Preview document content">
                        <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onPreview(t)} />
                      </Tooltip>,
                      <Tooltip key="restore" title="Restore (comes back inactive)">
                        <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onRestoreTemplate(t)} />
                      </Tooltip>,
                      <Tooltip key="perm" title="Delete permanently (cannot be undone)">
                        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => onPermanentDeleteTemplate(t)} />
                      </Tooltip>,
                    ]
                  : [
                      /* Super admin: Preview + Edit (editor-type only) + Toggle + Delete */
                      <Tooltip key="preview" title="Preview document content">
                        <Button size="small" icon={<EyeOutlined />} onClick={() => onPreview(t)} style={{ margin: '0 2px' }}>Preview</Button>
                      </Tooltip>,
                      ...(t.templateSource === 'editor' ? [
                        <Tooltip key="edit" title="Edit content in editor">
                          <Button size="small" icon={<EditOutlined />} onClick={() => onEditInEditor(t)} style={{ margin: '0 2px' }}>Edit</Button>
                        </Tooltip>,
                      ] : []),
                      <Tooltip key="toggle" title={t.isActive ? 'Deactivate (hide from orgs)' : 'Activate (show to orgs)'}>
                        <Button
                          size="small"
                          icon={<PoweroffOutlined />}
                          onClick={() => onToggleTemplate(t.id)}
                          type={t.isActive ? 'default' : 'primary'}
                          ghost={!t.isActive}
                          style={{ margin: '0 2px' }}
                        >
                          {t.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </Tooltip>,
                      <Tooltip key="delete" title="Delete (moves to archive)">
                        <Button size="small" danger icon={<DeleteOutlined />} onClick={() => onDeleteTemplate(t)} style={{ margin: '0 2px' }}>Delete</Button>
                      </Tooltip>,
                    ])
                : undefined
              }
            >
              <Space direction="vertical" style={{ width: '100%' }}>
                <Space align="start">
                  {bulkSelectable && (
                    <Checkbox
                      checked={selectedIds.includes(t.id)}
                      onChange={(e) => toggleSelect(t.id, e.target.checked)}
                      style={{ marginTop: 2 }}
                    />
                  )}
                  <TemplateFileIcon fileName={t.fileName} />
                  <div>
                    <Space size={6} wrap>
                      <Text strong>{t.name}</Text>
                      <TemplateTypeTag fileName={t.fileName} />
                      {/* Status badge — only shown to super admin */}
                      {isAdmin && (
                        <Badge
                          status={t.isActive ? 'success' : 'default'}
                          text={<Text style={{ fontSize: 11 }}>{t.isActive ? 'Active' : 'Inactive'}</Text>}
                        />
                      )}
                    </Space>
                    <div>
                      <Tag color="default" style={{ fontSize: 11, marginTop: 2 }}>
                        {formatFileSize(t.fileSize)}
                      </Tag>
                    </div>
                  </div>
                </Space>
                {t.description && (
                  <Paragraph
                    type="secondary"
                    style={{ fontSize: 13, margin: 0 }}
                    ellipsis={{ rows: 2, tooltip: t.description }}
                  >
                    {t.description}
                  </Paragraph>
                )}
              </Space>

              {/* Org-admin action row — two equal-width buttons with a real gap,
                  pinned to the bottom of the card so every card's buttons line
                  up on the same baseline. Replaces the cramped `actions` cells. */}
              {!isAdmin && (
                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 16 }}>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => onPreview(t)}
                    style={{ flex: 1 }}
                  >
                    Preview
                  </Button>
                  <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    loading={generating === t.id}
                    onClick={() => onGenerate(t)}
                    disabled={!t.isActive}
                    style={{ flex: 1 }}
                  >
                    Customise &amp; Download
                  </Button>
                </div>
              )}
            </Card>
          </Col>
        ))}
      </Row>
    </>
  );
}

// ─── Tab 2: My Company Policies ───────────────────────────────────────────────

// Ellipsis-tooltip config that keeps the tooltip a contained box. Without a cap,
// a long max-length value — especially an unbroken string like "ddddd…" with no
// spaces — grows the tooltip until it fills the screen top-to-bottom. Cap the
// width, break long words, and scroll anything past a sensible height.
const clampedTooltip = (title) => ({
  title,
  styles: {
    root: { maxWidth: 380 },
    body: { maxWidth: 380, maxHeight: 240, overflowY: 'auto', wordBreak: 'break-word' },
  },
});

// Upload-based policies OnlyOffice can edit (Word/Excel/PowerPoint — not PDF).
const OFFICE_EDITABLE_POLICY_EXT = /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|csv|txt)$/i;
const isOfficeEditablePolicy = (row) =>
  row?.templateSource === 'upload' && !!row?.fileName && OFFICE_EDITABLE_POLICY_EXT.test(row.fileName);

function MyPoliciesTab({ policies, loading, canManage = true, canCreate = false, canSubmit = false, currentUserId = null, canView = true, canDownload = true, officeEnabled = false, archived = false, onUpload, onCreateInEditor, onEditInEditor, onEditUpload, onEditInOffice, onView, onDownload, onDelete, onBulkDelete, onBulkRestore, onBulkPermanentDelete, onSetHandbook, onSubmit, onPublish, onReject, onRestore, onPermanentDelete }) {
  // Category (topic) filter for the policy library.
  const [catFilter, setCatFilter] = useState(null);
  // Bulk select. Active managed view → archive; Archived view → restore / purge.
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [bulkOpen, setBulkOpen] = useState(false);            // archive reason
  const [bulkPurgeOpen, setBulkPurgeOpen] = useState(false);  // permanent reason
  const [bulkLoading, setBulkLoading] = useState(false);
  const bulkSelectable = canManage && (archived
    ? (typeof onBulkRestore === 'function' || typeof onBulkPermanentDelete === 'function')
    : typeof onBulkDelete === 'function');
  const runBulkDelete = async (reason) => {
    setBulkLoading(true);
    const ok = await onBulkDelete(selectedRowKeys, reason);
    setBulkLoading(false);
    if (ok) { setBulkOpen(false); setSelectedRowKeys([]); }
  };
  const runBulkRestore = async () => {
    setBulkLoading(true);
    const ok = await onBulkRestore(selectedRowKeys);
    setBulkLoading(false);
    if (ok) setSelectedRowKeys([]);
  };
  const runBulkPurge = async (reason) => {
    setBulkLoading(true);
    const ok = await onBulkPermanentDelete(selectedRowKeys, reason);
    setBulkLoading(false);
    if (ok) { setBulkPurgeOpen(false); setSelectedRowKeys([]); }
  };
  const shownPolicies = catFilter
    ? policies.filter((p) => policyCategoryOf(p) === catFilter)
    : policies;
  // Categories actually present, so the dropdown only offers relevant ones.
  const presentCategories = Array.from(new Set(policies.map(policyCategoryOf))).sort();

  const columns = [
    {
      title: 'Policy Name',
      dataIndex: 'name',
      key: 'name',
      // A description like "Policy regarding SOP mmmmm..." used to wrap
      // across the whole row and push the row height way beyond the other
      // cells. Clamp to 2 lines with a tooltip fallback for the full text.
      render: (name, row) => (
        <Space align="start">
          {row.templateSource === 'editor'
            ? <EditOutlined style={{ color: '#722ed1', fontSize: 16, marginTop: 4 }} />
            : <FileOutlined style={{ color: '#666',    fontSize: 16, marginTop: 4 }} />}
          <div style={{ minWidth: 0, maxWidth: 420 }}>
            <Space size={6}>
              <Text strong ellipsis={{ tooltip: clampedTooltip(name) }} style={{ maxWidth: 300 }}>{name}</Text>
              {row.templateSource === 'editor' && <Tag color="purple" style={{ fontSize: 11 }}>Editor</Tag>}
            </Space>
            {row.description && (
              <Paragraph
                type="secondary"
                style={{ fontSize: 12, margin: 0 }}
                ellipsis={{ rows: 2, tooltip: clampedTooltip(row.description) }}
              >
                {row.description}
              </Paragraph>
            )}
          </div>
        </Space>
      ),
    },
    {
      title: 'File',
      dataIndex: 'fileName',
      key: 'fileName',
      // Editor-created policies have no uploaded file (fileName/fileSize are
      // null) — show a plain "-" instead of an empty filename plus a misleading
      // "0 B". Upload-based policies always carry a fileName, so show name + size.
      render: (name, row) => (
        name ? (
          <div>
            <Text code style={{ fontSize: 12 }}>{name}</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>{formatFileSize(row.fileSize)}</Text></div>
          </div>
        ) : (
          <Text type="secondary">-</Text>
        )
      ),
    },
    {
      title: 'Category',
      key: 'category',
      width: 160,
      render: (_, row) => {
        const c = policyCategoryOf(row);
        return c === UNCATEGORISED
          ? <Text type="secondary">—</Text>
          : <Tag color="cyan">{c}</Tag>;
      },
    },
    // Status matters for anyone who runs/participates in the workflow (managers
    // and authors). Pure viewers only ever see published policies, so for them
    // the column would be all-green noise and is hidden.
    ...(canCreate ? [{
      title: 'Status',
      key: 'status',
      render: (_, row) => {
        const s = policyStatusOf(row);
        const meta = POLICY_STATUS_META[s] || POLICY_STATUS_META.published;
        return (
          <Space direction="vertical" size={0}>
            <Tag color={meta.color}>{meta.label}</Tag>
            {s === 'rejected' && row.reviewNote && (
              <Text type="secondary" style={{ fontSize: 11 }} ellipsis={{ tooltip: row.reviewNote }}>
                Reason: {row.reviewNote}
              </Text>
            )}
            {s === 'published' && Array.isArray(row.departmentIds) && row.departmentIds.length > 0 && (
              <Text type="secondary" style={{ fontSize: 11 }}>{row.departmentIds.length} dept(s)</Text>
            )}
          </Space>
        );
      },
    }] : []),
    {
      title: 'Uploaded',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (d) => formatDateTime(d),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => {
        const s = policyStatusOf(row);
        // Archived view: only View / Download / Restore / Permanent delete.
        if (archived) {
          return (
            <Space wrap>
              {canView && (
                <Tooltip title="View">
                  <Button size="small" icon={<EyeOutlined />} onClick={() => onView(row)}>View</Button>
                </Tooltip>
              )}
              {canDownload && (
                <Tooltip title="Download">
                  <Button size="small" type="primary" ghost icon={<DownloadOutlined />} onClick={() => onDownload(row)}>Download</Button>
                </Tooltip>
              )}
              {canManage && (
                <Tooltip title="Restore to draft">
                  <Button size="small" icon={<ReloadOutlined />} onClick={() => onRestore(row)}>Restore</Button>
                </Tooltip>
              )}
              {canManage && (
                <Tooltip title="Delete permanently (cannot be undone)">
                  <Button size="small" danger icon={<DeleteOutlined />} onClick={() => onPermanentDelete(row)}>Delete forever</Button>
                </Tooltip>
              )}
            </Space>
          );
        }
        // Author permissions: a non-admin (canCreate/canSubmit) may act only on
        // their OWN, not-yet-published policies. Admins (canManage) act on all.
        const isOwner = currentUserId && row.uploadedById === currentUserId;
        const isEditable = s === 'draft' || s === 'rejected' || !row.status;
        const mayEditRow = canManage || (canCreate && isOwner && isEditable);
        const maySubmitRow = canManage || (canSubmit && isOwner);
        return (
        <Space wrap>
          {maySubmitRow && (s === 'draft' || s === 'rejected') && (
            <Tooltip title="Submit for admin approval">
              <Button size="small" onClick={() => onSubmit(row)}>Submit</Button>
            </Tooltip>
          )}
          {/* Approve / Reject / Publish stay admin-only — the reviewer signs off. */}
          {canManage && s === 'pending' && (
            <Tooltip title="Reject and send back to the author">
              <Button size="small" danger onClick={() => onReject(row)}>Reject</Button>
            </Tooltip>
          )}
          {canManage && s !== 'published' && (
            <Tooltip title={s === 'pending' ? 'Approve & publish' : 'Publish to selected departments'}>
              <Button size="small" type="primary" onClick={() => onPublish(row)}>
                {s === 'pending' ? 'Approve' : 'Publish'}
              </Button>
            </Tooltip>
          )}
          {canManage && s === 'published' && (
            <Tooltip title="Change target departments / re-publish">
              <Button size="small" onClick={() => onPublish(row)}>Re-publish</Button>
            </Tooltip>
          )}
          {mayEditRow && row.templateSource === 'editor' && (
            <Tooltip title="Edit policy content">
              <Button size="small" icon={<EditOutlined />} onClick={() => onEditInEditor(row)}>
                Edit
              </Button>
            </Tooltip>
          )}
          {mayEditRow && row.templateSource === 'upload' && (
            <Tooltip title="Edit name/description or replace file">
              <Button size="small" icon={<EditOutlined />} onClick={() => onEditUpload(row)}>
                Edit
              </Button>
            </Tooltip>
          )}
          {mayEditRow && officeEnabled && isOfficeEditablePolicy(row) && (
            <Tooltip title="Edit the Word/Excel file in Office (edits are saved back)">
              <Button size="small" icon={<EditOutlined />} onClick={() => onEditInOffice(row)}>
                Edit in Office
              </Button>
            </Tooltip>
          )}
          {canView && (
            <Tooltip title="View policy">
              <Button size="small" icon={<EyeOutlined />} onClick={() => onView(row)}>
                View
              </Button>
            </Tooltip>
          )}
          {canDownload && (
            <Tooltip title="Download policy">
              <Button
                size="small"
                type="primary"
                ghost
                icon={<DownloadOutlined />}
                onClick={() => onDownload(row)}
              >
                Download
              </Button>
            </Tooltip>
          )}
          {canManage && typeof onSetHandbook === 'function' && (
            <Tooltip title={row.handbookSection ? `In Employee Handbook: ${row.handbookSection}` : 'Add to Employee Handbook'}>
              <Button
                size="small"
                icon={<ReadOutlined />}
                type={row.handbookSection ? 'primary' : 'default'}
                ghost={!!row.handbookSection}
                onClick={() => onSetHandbook(row)}
              />
            </Tooltip>
          )}
          {canManage && (
            <Tooltip title="Delete policy">
              <Button size="small" danger icon={<DeleteOutlined />} onClick={() => onDelete(row)} />
            </Tooltip>
          )}
        </Space>
        );
      },
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <Text type="secondary">
          {canCreate
            ? 'Upload an existing file or create a new policy directly in the editor.'
            : 'Company policies shared by your organisation. Select Download to save a copy.'}
        </Text>
        {canCreate && !archived && (
          <Space>
            <Button icon={<EditOutlined />} onClick={onCreateInEditor}>
              Create in Editor
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={onUpload}>
              Upload Policy
            </Button>
          </Space>
        )}
      </div>
      {(policies.length > 0 || selectedRowKeys.length > 0) && (
        <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Space>
            <Text type="secondary">Filter by category:</Text>
            <Select
              placeholder="All categories"
              allowClear
              style={{ width: 220 }}
              value={catFilter || undefined}
              onChange={(v) => setCatFilter(v || null)}
              options={presentCategories.map((c) => ({ label: c, value: c }))}
            />
          </Space>
          {bulkSelectable && selectedRowKeys.length > 0 && (
            <Space size={8}>
              <Text type="secondary" style={{ fontSize: 13 }}>{selectedRowKeys.length} selected</Text>
              <Button size="small" onClick={() => setSelectedRowKeys([])}>Clear</Button>
              {!archived && (
                <Button danger type="primary" size="small" icon={<DeleteOutlined />} onClick={() => setBulkOpen(true)}>
                  Delete selected
                </Button>
              )}
              {archived && typeof onBulkRestore === 'function' && (
                <Popconfirm
                  title={`Restore ${selectedRowKeys.length} polic${selectedRowKeys.length === 1 ? 'y' : 'ies'}?`}
                  okText="Restore"
                  onConfirm={runBulkRestore}
                >
                  <Button size="small" icon={<ReloadOutlined />} loading={bulkLoading}>Restore selected</Button>
                </Popconfirm>
              )}
              {archived && typeof onBulkPermanentDelete === 'function' && (
                <Button danger type="primary" size="small" icon={<DeleteOutlined />} onClick={() => setBulkPurgeOpen(true)}>
                  Delete forever
                </Button>
              )}
            </Space>
          )}
        </div>
      )}
      {/* Bulk archive — one shared reason for all selected policies. */}
      <DeleteReasonModal
        open={bulkOpen}
        title={`Delete ${selectedRowKeys.length} polic${selectedRowKeys.length === 1 ? 'y' : 'ies'}`}
        itemName={`${selectedRowKeys.length} selected polic${selectedRowKeys.length === 1 ? 'y' : 'ies'}`}
        loading={bulkLoading}
        onCancel={() => setBulkOpen(false)}
        onConfirm={runBulkDelete}
      />
      {/* Bulk permanent delete (archived view) — one shared reason. */}
      <DeleteReasonModal
        open={bulkPurgeOpen}
        title={`Permanently delete ${selectedRowKeys.length} polic${selectedRowKeys.length === 1 ? 'y' : 'ies'}`}
        itemName={`${selectedRowKeys.length} selected polic${selectedRowKeys.length === 1 ? 'y' : 'ies'}`}
        loading={bulkLoading}
        onCancel={() => setBulkPurgeOpen(false)}
        onConfirm={runBulkPurge}
      />
      <Table
        columns={columns}
        dataSource={shownPolicies}
        rowKey="id"
        loading={loading}
        {...(bulkSelectable
          ? { rowSelection: { selectedRowKeys, onChange: (keys) => setSelectedRowKeys(keys) } }
          : {})}
        pagination={{ pageSize: 10 }}
        locale={{ emptyText: canManage
          ? 'No policies uploaded yet. Click "Upload Policy" to add your first one.'
          : 'Your organisation has not published any policies yet.' }}
      />
    </div>
  );
}

// ─── Tab 3: Company Profile ────────────────────────────────────────────────────

function ProfileTab({ form, profile, saving, uploadingLogo, removingLogo, onSave, onLogoUpload, onLogoRemove }) {
  // The country code lives in the addonBefore Select; the Form field holds
  // only the local digits. On profile load we split whatever was stored
  // (e.g. "+91 9876543210") back into the two halves so the dropdown
  // reflects the saved country and the input shows just the digits.
  const [countryCode, setCountryCode] = useState('+91');

  useEffect(() => {
    const { code, local } = splitPhone(profile?.mobileNumber);
    setCountryCode(code);
    form.setFieldsValue({ mobileNumber: local });
    // Include `form` in deps — AntD useForm returns a stable instance so this
    // won't loop, but the linter still wants it declared.
  }, [profile, form]);

  // Re-validate the contact number when the country changes so the India (+91)
  // 6–9 rule applies/clears immediately. Only when the user has already touched
  // the field, so a freshly loaded value isn't flagged on mount.
  useEffect(() => {
    if (form.isFieldTouched('mobileNumber')) {
      form.validateFields(['mobileNumber']).catch(() => {});
    }
  }, [countryCode, form]);

  const handleFinish = (values) => {
    const localPhone = (values.mobileNumber || '').trim();
    const combined = localPhone ? `${countryCode} ${localPhone}` : '';
    onSave({ ...values, mobileNumber: combined });
  };

  return (
    <Row gutter={24}>
      <Col xs={24} lg={14}>
        <Card title="Company Details" style={{ marginBottom: 16 }}>
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            These details are pre-filled when generating any standard policy template. You can still edit them per document before downloading.
          </Paragraph>
          <Form form={form} layout="vertical" onFinish={handleFinish}>
            <Form.Item
              label="Company Name"
              name="companyName"
              rules={rules.companyName()} validateFirst
            >
              <Input
                placeholder="e.g. Acme Technologies Pvt. Ltd."
                maxLength={LIMITS.COMPANY_NAME_MAX}
                showCount={inputCharCount}
              />
            </Form.Item>
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  label="Contact Number"
                  name="mobileNumber"
                  rules={[
                    { required: true, message: 'Contact Number is required.' },
                    ...rules.phone(countryCode),
                  ]}
                  normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
                >
                  <Input
                    prefix={<PhoneOutlined style={{ transform: 'rotate(90deg)' }} />}
                    placeholder="Contact Number"
                    // Country code lives in the Select — the input itself
                    // holds only the 10-digit local number, so cap at 10.
                    maxLength={10}
                    inputMode="tel"
                    addonBefore={
                      <Select
                        value={countryCode}
                        onChange={setCountryCode}
                        style={{ width: 110 }}
                        showSearch
                        suffixIcon={<DownOutlined style={{ fontSize: 11, color: '#bfbfbf' }} />}
                        optionFilterProp="searchLabel"
                        options={countryCodeOptions}
                      />
                    }
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  label="Email ID"
                  name="emailId"
                  rules={rules.email('Email ID')}
                  normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
                >
                  <Input
                    placeholder="contact@company.com"
                    maxLength={LIMITS.EMAIL_MAX}
                    showCount={inputCharCount}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              label="Address"
              name="address"
              rules={[
                { required: true, message: 'Address is required.' },
                { pattern: /\S/, message: 'Address cannot be only whitespace.' },
                {
                  max: LIMITS.ADDRESS_MAX,
                  message: `Address must not exceed ${LIMITS.ADDRESS_MAX} characters.`,
                },
                {
                  // Must contain at least one letter — rejects digits-only
                  // ("3232312323132331") and specials-only inputs.
                  validator(_, value) {
                    if (!value) return Promise.resolve();
                    if (!/\p{L}/u.test(value)) {
                      return Promise.reject(
                        new Error('Address must contain at least one letter.'),
                      );
                    }
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <Input.TextArea
                rows={3}
                placeholder="123 Business Park, Bengaluru - 560001"
                maxLength={LIMITS.ADDRESS_MAX}
                showCount={inputCharCount}
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saving}>
              Save Profile
            </Button>
          </Form>
        </Card>
      </Col>

      <Col xs={24} lg={10}>
        <Card title="Company Logo">
          <Paragraph type="secondary" style={{ marginBottom: 16 }}>
            This logo is embedded into generated policy documents at the <Text code>{'{%logo}'}</Text> placeholder.
          </Paragraph>
          <div style={{ textAlign: 'center', marginBottom: 16 }}>
            {profile?.logoS3Key ? (
              <div>
                {/* Render the ACTUAL uploaded logo when the backend provides
                    a signed URL. Fall back to the generic avatar only if the
                    URL couldn't be presigned (rare — S3 hiccup). */}
                {profile.logoUrl ? (
                  <img
                    src={profile.logoUrl}
                    alt="Company logo"
                    style={{
                      maxWidth: 160,
                      maxHeight: 80,
                      objectFit: 'contain',
                      display: 'block',
                      margin: '0 auto',
                      background: '#fafafa',
                      borderRadius: 6,
                      padding: 8,
                      border: '1px solid #f0f0f0',
                    }}
                  />
                ) : (
                  <Avatar size={80} icon={<UserOutlined />} style={{ background: '#e6f4ff' }} />
                )}
                <div style={{ marginTop: 8 }}>
                  <Tag color="success" icon={<CheckCircleOutlined />}>Logo uploaded</Tag>
                </div>
              </div>
            ) : (
              <div style={{ padding: 24, background: '#fafafa', borderRadius: 8, border: '1px dashed #d9d9d9' }}>
                <FileTextOutlined style={{ fontSize: 32, color: '#bfbfbf' }} />
                <div><Text type="secondary">No logo uploaded</Text></div>
              </div>
            )}
          </div>
          <Upload
            accept="image/png,image/jpeg,image/webp"
            maxCount={1}
            showUploadList={false}
            beforeUpload={onLogoUpload}
          >
            <Button icon={<UploadOutlined />} loading={uploadingLogo} block>
              {profile?.logoS3Key ? 'Replace Logo' : 'Upload Logo'}
            </Button>
          </Upload>
          {profile?.logoS3Key && (
            <Popconfirm
              title="Remove company logo?"
              description="It will no longer be embedded in generated policy documents."
              okText="Remove"
              okButtonProps={{ danger: true }}
              cancelText="Cancel"
              onConfirm={onLogoRemove}
            >
              <Button danger icon={<DeleteOutlined />} loading={removingLogo} block style={{ marginTop: 8 }}>
                Remove Logo
              </Button>
            </Popconfirm>
          )}
          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
            PNG, JPEG or WebP · Max 2MB
          </Text>
        </Card>
      </Col>
    </Row>
  );
}

// ─── Add Template Modal (super admin only) ────────────────────────────────────

function AddTemplateModal({ open, form, saving, pendingFile, onFileSelect, onFinish, onClose }) {
  return (
    <Modal
      title={<Space><CrownOutlined style={{ color: '#faad14' }} />Add Standard Template</Space>}
      open={open}
      onCancel={onClose}
      footer={null}
      width={540}
      destroyOnClose
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message={
          <span>
            <Text strong>DOCX:</Text> Use <Text code>{'{company_name}'}</Text>, <Text code>{'{mobile_number}'}</Text>, <Text code>{'{address}'}</Text>, <Text code>{'{email_id}'}</Text>, <Text code>{'{%logo}'}</Text> as placeholders.
            <br />
            <Text strong>PDF:</Text> Add AcroForm text fields named <Text code>company_name</Text>, <Text code>mobile_number</Text>, <Text code>address</Text>, <Text code>email_id</Text>.
          </span>
        }
      />
      <Form form={form} layout="vertical" onFinish={onFinish}>
        <Form.Item
          label="Template Name"
          name="name"
          rules={[{ required: true, message: 'Template name is required.' }]}
        >
          <Input placeholder="e.g. Anti-Bribery Policy, Grievance Redressal Policy" />
        </Form.Item>

        <Form.Item label="Description" name="description">
          <Input.TextArea rows={2} placeholder="Brief description of what this policy covers (optional)" />
        </Form.Item>

        <Form.Item label="Template File (.docx or .pdf)" required>
          <Upload
            accept=".docx,.pdf"
            maxCount={1}
            beforeUpload={(file) => {
              const ok = file.name.endsWith('.docx') || file.name.endsWith('.pdf');
              if (!ok) { message.error('Only .docx or .pdf files are accepted.'); return Upload.LIST_IGNORE; }
              onFileSelect(file);
              return false;
            }}
            onRemove={() => onFileSelect(null)}
            fileList={pendingFile ? [{ uid: '-1', name: pendingFile.name, status: 'done' }] : []}
          >
            <Button icon={<UploadOutlined />}>Select .docx or .pdf File</Button>
          </Upload>
          {pendingFile && (
            <Alert
              style={{ marginTop: 8 }}
              type={isPdf(pendingFile.name) ? 'warning' : 'success'}
              showIcon
              message={
                isPdf(pendingFile.name)
                  ? 'PDF selected — ensure it has AcroForm fields for auto-fill.'
                  : 'Word document selected — ensure it has {placeholder} tags.'
              }
            />
          )}
        </Form.Item>

        <Divider style={{ margin: '12px 0' }} />
        <div style={{ textAlign: 'right' }}>
          <Space>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={saving} icon={<PlusOutlined />}>
              Add Template
            </Button>
          </Space>
        </div>
      </Form>
    </Modal>
  );
}

// ─── Generate Modal ────────────────────────────────────────────────────────────

function GenerateModal({ template, form, profile, profileComplete, generating, onFinish, onClose }) {
  // Same country-code split/join dance as ProfileTab so the Contact Number
  // field always shows the flag dropdown + digits, never a raw "+91 ..." blob.
  const [countryCode, setCountryCode] = useState('+91');
  // When the Company Profile is already complete, default to a compact summary
  // (no re-entry) — the details form is revealed only if the user chooses to
  // customise this one document. This is why the profile isn't "asked again".
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (template) {
      const current = form.getFieldValue('mobileNumber');
      const { code, local } = splitPhone(current);
      setCountryCode(code);
      form.setFieldsValue({ mobileNumber: local });
      // Complete profile → show the summary; incomplete → open the form to fill.
      setEditing(!profileComplete);
    }
  }, [template, form, profileComplete]);

  // Re-validate the contact number when the country changes (India 6–9 rule).
  useEffect(() => {
    if (form.isFieldTouched('mobileNumber')) {
      form.validateFields(['mobileNumber']).catch(() => {});
    }
  }, [countryCode, form]);

  // The details fields stay mounted (so their pre-filled values still submit),
  // but are hidden while showing the summary.
  const showForm = !profileComplete || editing;

  const handleGenerate = (values) => {
    const localPhone = (values.mobileNumber || '').trim();
    const combined = localPhone ? `${countryCode} ${localPhone}` : '';
    onFinish({ ...values, mobileNumber: combined });
  };

  if (!template) return null;
  return (
    <Modal
      title={<Space><TemplateFileIcon fileName={template.fileName} size={16} />Generate: {template.name}</Space>}
      open={!!template}
      onCancel={onClose}
      footer={null}
      width={560}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleGenerate}
        // If a pre-filled value is somehow invalid, the error would land on a
        // hidden field — reveal the form so the user can see and fix it.
        onFinishFailed={() => setEditing(true)}
      >
        {showForm ? (
          <>
            {!profileComplete && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="Tip: complete your Company Profile to auto-fill these"
                description="Fill in Company Name, Contact, Email and Address on the Company Profile tab and click Save Profile — then every template pre-fills automatically."
              />
            )}
            <Paragraph type="secondary" style={{ marginBottom: 16 }}>
              {profileComplete
                ? 'Edit the details for this document — changes here only affect this download.'
                : 'Fill in your company details to generate this document. Anything already saved in your Company Profile is pre-filled below.'}
            </Paragraph>
          </>
        ) : (
          <>
            <Alert
              type="success"
              showIcon
              style={{ marginBottom: 12 }}
              message="Using your saved Company Profile"
              description="These details are filled into the document automatically — no need to enter them again."
            />
            <div style={{ background: '#fafafa', border: '1px solid #f0f0f0', borderRadius: 8, padding: '10px 14px', marginBottom: 8, fontSize: 13, lineHeight: 1.9 }}>
              <div><Text type="secondary">Company:&nbsp;</Text><Text strong>{profile?.companyName}</Text></div>
              <div><Text type="secondary">Contact:&nbsp;</Text><Text>{profile?.mobileNumber || '—'}</Text></div>
              <div><Text type="secondary">Email:&nbsp;</Text><Text>{profile?.emailId || '—'}</Text></div>
              <div style={{ display: 'flex', minWidth: 0 }}>
                <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>Address:&nbsp;</Text>
                <Text ellipsis={{ tooltip: profile?.address }}>{profile?.address || '—'}</Text>
              </div>
            </div>
            <Button type="link" style={{ padding: 0, marginBottom: 8 }} onClick={() => setEditing(true)}>
              Customise details for this document
            </Button>
          </>
        )}
        <Form.Item
          label="Company Name"
          name="companyName"
          rules={rules.companyName()} validateFirst
          hidden={!showForm}
        >
          <Input placeholder="e.g. Acme Technologies Pvt. Ltd." maxLength={LIMITS.COMPANY_NAME_MAX} showCount={inputCharCount} />
        </Form.Item>
        <Row gutter={16} style={showForm ? undefined : { display: 'none' }}>
          <Col span={12}>
            <Form.Item
              label="Contact Number"
              name="mobileNumber"
              rules={[
                { required: true, message: 'Contact Number is required.' },
                ...rules.phone(countryCode),
              ]}
              normalize={(v) => (typeof v === 'string' ? v.trimStart() : v)}
            >
              <Input
                prefix={<PhoneOutlined style={{ transform: 'rotate(90deg)' }} />}
                placeholder="Contact Number"
                // Country code lives in the Select — the input itself holds
                // only the 10-digit local number, so cap at 10.
                maxLength={10}
                inputMode="tel"
                addonBefore={
                  <Select
                    value={countryCode}
                    onChange={setCountryCode}
                    style={{ width: 110 }}
                    showSearch
                    suffixIcon={<DownOutlined style={{ fontSize: 11, color: '#bfbfbf' }} />}
                    optionFilterProp="searchLabel"
                    options={countryCodeOptions}
                  />
                }
              />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item
              label="Email ID"
              name="emailId"
              rules={rules.email('Email ID')}
              normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
            >
              <Input
                placeholder="e.g. contact@acme.com"
                maxLength={LIMITS.EMAIL_MAX}
                showCount={inputCharCount}
              />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item
          label="Address"
          name="address"
          hidden={!showForm}
          rules={[
            { required: true, message: 'Address is required.' },
            { pattern: /\S/, message: 'Address cannot be only whitespace.' },
            {
              max: LIMITS.ADDRESS_MAX,
              message: `Address must not exceed ${LIMITS.ADDRESS_MAX} characters.`,
            },
            {
              // Must contain at least one letter — rejects digits-only
              // ("3232312323132331") and specials-only inputs.
              validator(_, value) {
                if (!value) return Promise.resolve();
                if (!/\p{L}/u.test(value)) {
                  return Promise.reject(
                    new Error('Address must contain at least one letter.'),
                  );
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input.TextArea rows={3} placeholder="e.g. 12 MG Road, Bengaluru, Karnataka 560001" maxLength={LIMITS.ADDRESS_MAX} showCount={inputCharCount} />
        </Form.Item>
        <Divider style={{ margin: '12px 0' }} />
        <div style={{ textAlign: 'right' }}>
          <Space>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="primary" htmlType="submit" icon={<DownloadOutlined />} loading={generating}>
              Generate &amp; Download
            </Button>
          </Space>
        </div>
      </Form>
    </Modal>
  );
}
