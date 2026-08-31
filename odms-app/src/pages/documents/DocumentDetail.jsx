import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Card, Descriptions, Tag, Button, Space, Spin, Alert, Row, Col,
  Typography, Table, Upload, message, Popconfirm, Input, List,
  Avatar, Divider, Tooltip, Modal, Form, Select, DatePicker, Checkbox, Switch,
} from 'antd';
import {
  ArrowLeftOutlined, DownloadOutlined, EditOutlined, DeleteOutlined,
  FileOutlined, FilePdfOutlined, FileWordOutlined, FileExcelOutlined,
  FileImageOutlined, FileAddOutlined, FileTextOutlined, UploadOutlined, SendOutlined,
  UserOutlined, CommentOutlined, HighlightOutlined, ShareAltOutlined,
  LockOutlined, TeamOutlined, BankOutlined, EyeOutlined, QuestionCircleOutlined,
  LeftOutlined, RightOutlined, PlusOutlined, DownOutlined, RobotOutlined,
} from '@ant-design/icons';
import PdfPreview from '../../components/signatures/PdfPreview.jsx';
import { useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import PageHeader from '../../components/common/PageHeader.jsx';
import OfficeFilePreview, { detectOfficeKind } from '../../components/common/OfficeFilePreview.jsx';
import api from '../../services/api.js';
import documentService from '../../services/document.service.js';
import categoryService from '../../services/category.service.js';
import folderService from '../../services/folder.service.js';
import departmentService from '../../services/department.service.js';
import AccessListEditor from '../../components/access/AccessListEditor.jsx';
import DocumentSummaryModal from '../../components/assistant/DocumentSummaryModal.jsx';
import assistantService from '../../services/assistant.service.js';
import DeleteReasonModal from '../../components/common/DeleteReasonModal.jsx';
import signatureService from '../../services/signature.service.js';
import userService from '../../services/user.service.js';
import roleService from '../../services/role.service.js';
import DOMPurify from 'dompurify';
import { DOCUMENT_STATUS_COLORS, DOCUMENT_VISIBILITY_LABELS, DOCUMENT_VISIBILITY_COLORS } from '../../utils/constants.js';
import { formatFileSize, formatDate, formatDateTime, getExpiryStatus, downloadBlob, getFileTypeLabel, inputCharCount } from '../../utils/helpers.js';
import orgSettingsService from '../../services/orgSettings.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { useAuthStore } from '../../store/authStore.js';
import authService from '../../services/auth.service.js';
import { hasPermission } from '../../utils/permissions.js';
import { rules, getErrorMessage, toastMessages, LIMITS } from '../../utils/validation.js';

const { Text, Title, Paragraph } = Typography;
const { TextArea } = Input;

const fileTypeIcons = {
  'application/pdf': <FilePdfOutlined style={{ color: '#ff4d4f', fontSize: 36 }} />,
  'application/msword': <FileWordOutlined style={{ color: '#1890ff', fontSize: 36 }} />,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': <FileWordOutlined style={{ color: '#1890ff', fontSize: 36 }} />,
  'application/vnd.ms-excel': <FileExcelOutlined style={{ color: '#52c41a', fontSize: 36 }} />,
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': <FileExcelOutlined style={{ color: '#52c41a', fontSize: 36 }} />,
  'image/jpeg': <FileImageOutlined style={{ color: '#faad14', fontSize: 36 }} />,
  'image/png': <FileImageOutlined style={{ color: '#faad14', fontSize: 36 }} />,
};

// File extensions the Company Assistant can read text from. Mirrors the
// server's extract.service.js so the Summarise button is only offered where it
// can actually work; the server re-checks and returns a clear message anyway.
const SUMMARISABLE_EXTENSIONS = ['.pdf', '.docx', '.doc', '.txt', '.md', '.csv', '.html', '.htm', '.xlsx', '.xls'];
const isSummarisable = (doc) => {
  const byPath = SUMMARISABLE_EXTENSIONS.some((ext) => (doc?.filePath || '').toLowerCase().endsWith(ext));
  const byMime = /pdf|word|excel|spreadsheet|officedocument|text\/plain|text\/html|text\/csv/.test(
    (doc?.fileType || '').toLowerCase(),
  );
  return byPath || byMime;
};

// Default signature placement (pdf-lib coords) used when admin first adds a placement
const DEFAULT_SIG_PLACEMENT = { x: 100, y: 100, width: 200, height: 80 };

// Shared MIME-type check used by both the version-row View button gate and
// the handleVersionView click handler — so the two can't drift. Browsers
// natively render only PDFs, common image formats, plain text, JSON, and
// HTML in a new tab; anything else (Word, Excel, CSV, PPT, ZIP) triggers a
// download in one browser and a "save as" dialog in another. Keeping this
// list narrow means the View icon is only offered when the browser can
// actually preview — Excel and Word are correctly locked out and don't
// silently download when the tester clicks them.
const isBrowserPreviewable = (fileType) => {
  const ft = (fileType || '').toLowerCase();
  return (
    ft.includes('pdf') ||
    ft.startsWith('image/') ||
    ft === 'text/plain' ||
    ft === 'application/json' ||
    // HTML IS previewable, but ONLY through the in-page sandboxed iframe
    // (handleVersionView routes it there): the file is sanitized (DOMPurify) and
    // rendered with sandbox="" so its scripts can never execute in our origin.
    // It is never opened as a raw blob-URL tab (which would run as the app). ZIP
    // stays non-previewable (download-only).
    ft.includes('html')
  );
};

const DocumentDetail = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [document, setDocument] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [comments, setComments] = useState([]);
  const [commentLoading, setCommentLoading] = useState(false);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [versionUploading, setVersionUploading] = useState(false);
  const [categories, setCategories] = useState([]);
  const [folders, setFolders] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [editForm] = Form.useForm();
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [signatureLoading, setSignatureLoading] = useState(false);
  // Synchronous in-flight guard for the signature-request submit (blocks a
  // double-click from creating duplicate requests before state re-renders).
  const submittingSignatureRef = useRef(false);
  const [orgUsers, setOrgUsers] = useState([]);
  const [selectedSigner, setSelectedSigner] = useState(undefined);
  const [signatureForm] = Form.useForm();
  // Signature placement preview state (used inside the Request E-Signature modal)
  const [sigPreviewFileUrl, setSigPreviewFileUrl] = useState(null);
  const [sigPreviewMimeType, setSigPreviewMimeType] = useState(null);
  const [sigPreviewLoading, setSigPreviewLoading] = useState(false);
  const [sigPreviewCurrentPage, setSigPreviewCurrentPage] = useState(1);
  const [sigPreviewTotalPages, setSigPreviewTotalPages] = useState(1);
  // Array of placements [{ page, x, y, width, height }] in pdf-lib coords — one
  // signature box per page the requester marks. Supports multi-page requests.
  const [sigPreviewPositions, setSigPreviewPositions] = useState([]);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [generatedShareUrl, setGeneratedShareUrl] = useState('');
  // ── Secure Documents (Phase 2): Manage Access state
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [docRestricted, setDocRestricted] = useState(false);
  // Each: { subjectType, subjectId, label, canView, canDownload, canEdit, canDelete, expiresAt }
  const [accessEntries, setAccessEntries] = useState([]);
  // Whether the access list finished loading for the CURRENT Edit session — used
  // so a failed load doesn't cause the edit-save to wipe the document's access.
  const [editAccessLoaded, setEditAccessLoaded] = useState(false);
  // Controlled Delete — reason-required delete dialog.
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  // Company Assistant: summarise this document. Starts false so the button
  // only appears once the server confirms the feature is configured — it never
  // flashes in and then out on a deployment without a key.
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [assistantEnabled, setAssistantEnabled] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [orgRoles, setOrgRoles] = useState([]);
  const [addSubject, setAddSubject] = useState(undefined);
  // Manage-access-for-the-selected-folder (inside the Edit modal), mirroring the
  // Upload page — a restricted folder governs the document placed in it.
  const [folderAccessOpen, setFolderAccessOpen] = useState(false);
  const [folderAccessLoading, setFolderAccessLoading] = useState(false);
  const [folderAccessSaving, setFolderAccessSaving] = useState(false);
  const [folderRestricted, setFolderRestricted] = useState(false);
  const [folderAccessEntries, setFolderAccessEntries] = useState([]);
  const editFolderId = Form.useWatch('folderId', editForm);
  const editSelectedFolder = useMemo(
    () => folders.find((f) => f.id === editFolderId) || null,
    [folders, editFolderId],
  );
  const { selectedOrgId } = useOrgContextStore();
  const { user, setUser } = useAuthStore();

  // Refresh the user's role.permissions from /auth/me on mount so the Delete
  // button reflects what the Org Admin has actually granted right now — not a
  // stale snapshot from login. Without this, a user whose Delete permission
  // was revoked mid-session would still see the button enabled and only
  // discover the change after the backend rejects the request with 403.
  useEffect(() => {
    let cancelled = false;
    authService.getMe()
      .then((res) => {
        const fresh = res?.data?.data?.user;
        if (fresh && !cancelled) setUser(fresh);
      })
      .catch(() => { /* silent — keep existing user state on failure */ });
    return () => { cancelled = true; };
  }, [setUser]);
  const [securitySettings, setSecuritySettings] = useState({});

  // In-page protected viewer. Used INSTEAD of opening a new tab when print/copy
  // restriction is active — a new tab (or an iframe) is a separate browsing
  // context the page's copy/print blocking cannot reach, so the only way to
  // actually enforce the restriction is to render the document ON this page,
  // where the protection applies.
  const [viewer, setViewer] = useState({ open: false, url: null, mime: null, text: '', page: 1, totalPages: 1 });

  // Download restriction applies to EMPLOYEES only — org admins and super
  // admins can always download. (The org-admin role is 'org_admin', not 'admin';
  // the old check used 'admin' so admins were wrongly blocked.)
  const isAdmin = user?.role?.name === 'org_admin' || user?.role?.name === 'super_admin';
  const canDownload = !securitySettings.downloadRestriction || isAdmin;
  // When print/copy is restricted, documents are viewed in the in-page protected
  // viewer (see handleVersionView) instead of a new tab — a new tab is a
  // separate browsing context the copy/print protection cannot reach.
  const restrictionsActive = !!(securitySettings.printRestriction || securitySettings.copyProtection);
  // Delete now follows the SAME rule as edit: if you can edit a document you can
  // delete it. This fixes the reported asymmetry where the uploader could edit
  // their own (private) document but the Delete button returned "Insufficient
  // permissions". Only the uploader — or an admin/HR for non-private docs — may
  // delete, so the button is hidden for anyone who can't act on it. This mirrors
  // the backend, which gates DELETE /documents/:id on `documents:update` and
  // then narrows to canEditDocument (see document.routes.js).
  const canEdit = !!document
    && hasPermission(user, 'documents:update')
    && (
      document.uploadedBy === user?.id
      || (document.visibility !== 'private'
          && ['super_admin', 'org_admin', 'hr'].includes(user?.role?.name))
    );

  const canDelete = canEdit;

  // ACL edit grant from the backend's resolved access. A restricted document can
  // delegate editing to a specific user/role; the backend honours this grant for
  // both metadata edit and Office content edit, so surface it in the UI too.
  const canEditGrant = !!document?.viewerAccess?.canEditGrant;

  // OnlyOffice: only offer "Edit in Office" when the server has it configured AND
  // the current file is a format the editor can edit (the modern OOXML/text ones;
  // legacy .doc/.xls/.ppt open view-only, so no edit button for them).
  const [officeEnabled, setOfficeEnabled] = useState(false);
  useEffect(() => {
    documentService.getOfficeStatus()
      .then((res) => setOfficeEnabled(!!(res.data?.data?.enabled ?? res.data?.enabled)))
      .catch(() => setOfficeEnabled(false));
  }, []);
  // Is the Company Assistant configured on this deployment? Returns booleans
  // only — never a credential. A failure just hides the Summarise button.
  useEffect(() => {
    assistantService.getStatus()
      .then((res) => setAssistantEnabled(!!res.data?.data?.enabled))
      .catch(() => setAssistantEnabled(false));
  }, []);
  const OFFICE_EDITABLE_MIME = new Set([
    // Modern OOXML
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',   // docx
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',         // xlsx
    'application/vnd.openxmlformats-officedocument.presentationml.presentation', // pptx
    // Legacy binary (OnlyOffice can edit these too)
    'application/msword',              // doc
    'application/vnd.ms-excel',        // xls
    'application/vnd.ms-powerpoint',   // ppt
    // Text
    'text/plain', 'text/csv', 'application/rtf',
  ]);
  const officeEditable = officeEnabled && !!document && OFFICE_EDITABLE_MIME.has(document.fileType);

  // Managing a document's access follows the same rule as editing it (uploader,
  // or admin/HR on a non-private doc) — mirrors backend canEditDocument. Note it
  // does NOT require documents:update: an uploader can always secure their own doc.
  const canManageAccess = !!document && (
    document.uploadedBy === user?.id
    || (document.visibility !== 'private' && ['super_admin', 'org_admin', 'hr'].includes(user?.role?.name))
  );

  // ── Secure Documents (Phase 2): Manage Access handlers ──────────────────────
  const extractArr = (resData) => {
    const d = resData?.data;
    if (Array.isArray(d)) return d;
    if (d && typeof d === 'object') {
      const first = Object.values(d).find((v) => Array.isArray(v));
      if (first) return first;
    }
    return [];
  };

  // Fetch the document's current access (and org users/roles) into state. Shared
  // by the Manage Access modal and the Edit modal's inline access section.
  const loadDocAccessData = async () => {
    // Directory endpoint works for every role (incl. Employees), so the picker
    // populates even for a non-admin editing their own document.
    const [accessRes, dirRes] = await Promise.all([
      documentService.getAccess(document.id),
      (orgUsers.length && orgRoles.length) ? Promise.resolve(null) : userService.getDirectory(),
    ]);
    if (dirRes) {
      const dir = dirRes.data?.data || dirRes.data || {};
      setOrgUsers(Array.isArray(dir.users) ? dir.users : []);
      setOrgRoles(Array.isArray(dir.roles) ? dir.roles : []);
    }
    const data = accessRes.data?.data || accessRes.data || {};
    setDocRestricted(!!data.isRestricted);
    setAccessEntries(Array.isArray(data.entries) ? data.entries : []);
  };

  const openAccessModal = async () => {
    if (!document) return;
    setAccessModalOpen(true);
    setAccessLoading(true);
    setAddSubject(undefined);
    try {
      await loadDocAccessData();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load document access.'));
      setAccessModalOpen(false);
    } finally {
      setAccessLoading(false);
    }
  };

  const handleAddAccessSubject = (value) => {
    if (!value) return;
    const [subjectType, subjectId] = value.split(':');
    if (accessEntries.some((e) => e.subjectType === subjectType && e.subjectId === subjectId)) {
      setAddSubject(undefined);
      return;
    }
    const label =
      subjectType === 'user'
        ? (() => {
            const u = orgUsers.find((x) => x.id === subjectId);
            return u ? `${u.firstName} ${u.lastName || ''}`.trim() || u.email : subjectId;
          })()
        : orgRoles.find((r) => r.id === subjectId)?.name || subjectId;
    setAccessEntries((prev) => [...prev, { subjectType, subjectId, label, canView: true, canDownload: false, canEdit: false }]);
    setAddSubject(undefined);
  };

  const handleRemoveAccessEntry = (subjectType, subjectId) => {
    setAccessEntries((prev) => prev.filter((e) => !(e.subjectType === subjectType && e.subjectId === subjectId)));
  };

  const handleToggleAccessCap = (subjectType, subjectId, cap, checked) => {
    setAccessEntries((prev) =>
      prev.map((e) => (e.subjectType === subjectType && e.subjectId === subjectId ? { ...e, [cap]: checked } : e)),
    );
  };

  const handleSaveAccess = async () => {
    if (!document) return;
    setAccessSaving(true);
    try {
      await documentService.setAccess(document.id, {
        isRestricted: docRestricted,
        entries: accessEntries.map((e) => ({
          subjectType: e.subjectType,
          subjectId: e.subjectId,
          canView: true,
          canDownload: !!e.canDownload,
          canEdit: !!e.canEdit,
          canDelete: !!e.canDelete,
          expiresAt: e.expiresAt || null,
        })),
      });
      message.success('Document access updated.');
      setDocument((d) => (d ? { ...d, isRestricted: docRestricted } : d));
      setAccessModalOpen(false);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update document access.'));
    } finally {
      setAccessSaving(false);
    }
  };

  const accessSubjectOptions = (() => {
    const added = new Set(accessEntries.map((e) => `${e.subjectType}:${e.subjectId}`));
    return [
      {
        label: 'Roles',
        options: orgRoles
          .filter((r) => !added.has(`role:${r.id}`))
          .map((r) => ({ label: r.name, value: `role:${r.id}` })),
      },
      {
        label: 'Users',
        options: orgUsers
          .filter((u) => !added.has(`user:${u.id}`))
          .map((u) => ({ label: `${u.firstName} ${u.lastName || ''}`.trim() || u.email, value: `user:${u.id}` })),
      },
    ];
  })();

  // Grouped Roles/Users options for the folder-access picker (hides those already
  // granted on the folder).
  const folderSubjectOptions = (() => {
    const added = new Set(folderAccessEntries.map((e) => `${e.subjectType}:${e.subjectId}`));
    return [
      {
        label: 'Roles',
        options: orgRoles
          .filter((r) => !added.has(`role:${r.id}`))
          .map((r) => ({ label: r.name, value: `role:${r.id}` })),
      },
      {
        label: 'Users',
        options: orgUsers
          .filter((u) => !added.has(`user:${u.id}`))
          .map((u) => ({ label: `${u.firstName} ${u.lastName || ''}`.trim() || u.email, value: `user:${u.id}` })),
      },
    ];
  })();

  const openFolderAccess = async () => {
    if (!editFolderId) return;
    setFolderAccessOpen(true);
    setFolderAccessLoading(true);
    try {
      const res = await folderService.getAccess(editFolderId);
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
    if (!editFolderId) return;
    setFolderAccessSaving(true);
    try {
      await folderService.setAccess(editFolderId, {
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
      setFolders((prev) => prev.map((f) => (f.id === editFolderId ? { ...f, isRestricted: folderRestricted } : f)));
      setFolderAccessOpen(false);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update folder access.'));
    } finally {
      setFolderAccessSaving(false);
    }
  };

  const fetchSecuritySettings = useCallback(async () => {
    try {
      const res = await documentService.getSecuritySettings();
      setSecuritySettings(res.data?.data || {});
    } catch {
      // Silently fail — no security settings means no restrictions
    }
  }, [selectedOrgId]);

  const fetchDocument = useCallback(async (signal) => {
    try {
      setLoading(true);
      setError(null);
      const res = await documentService.getById(id, { signal });
      if (signal?.aborted) return;
      const data = res.data?.data || res.data;
      setDocument(data);
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || signal?.aborted) return;
      // Only show error if it's not a 404 during org switch (race condition)
      if (err.response?.status !== 404 || !selectedOrgId) {
        setError(err.response?.data?.message || 'Failed to load document');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [id, selectedOrgId]);

  const fetchComments = useCallback(async () => {
    try {
      setCommentLoading(true);
      const res = await documentService.getComments(id);
      const data = res.data?.data?.comments || res.data?.data || res.data || [];
      setComments(Array.isArray(data) ? data : []);
    } catch (err) {
      setComments([]);
    } finally {
      setCommentLoading(false);
    }
  }, [id]);

  const loadDropdownData = async () => {
    try {
      const [catRes, folderRes, deptRes] = await Promise.all([
        categoryService.getAll().catch(() => ({ data: { data: [] } })),
        folderService.getAll().catch(() => ({ data: { data: [] } })),
        departmentService.getAll().catch(() => ({ data: { data: [] } })),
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
      setFolders(extractArray(folderRes.data));
      setDepartments(extractArray(deptRes.data));
    } catch (error) {
      console.error('Failed to load dropdown data:', error);
    }
  };

  useEffect(() => {
    fetchDocument();
    fetchComments();
    loadDropdownData();
    fetchSecuritySettings();
  }, [fetchDocument, fetchComments, fetchSecuritySettings]);


  // Print Restriction — inject print-blocking CSS and block Ctrl+P
  useEffect(() => {
    if (!securitySettings.printRestriction) return;

    // Inject print-blocking CSS
    const style = window.document.createElement('style');
    style.id = 'odms-print-block';
    style.textContent = '@media print { body * { display: none !important; } body::after { content: "Printing is disabled for this organisation"; display: block !important; font-size: 24px; text-align: center; padding: 100px; } }';
    window.document.head.appendChild(style);

    // Block Ctrl+P
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase() === 'p') {
        e.preventDefault();
        message.warning('Printing is restricted by your organisation.');
      }
    };
    // beforeprint fires for any print trigger (menu, shortcut) — warn the user;
    // the @media print CSS above blanks the page regardless.
    const handleBeforePrint = () => {
      message.warning('Printing is restricted by your organisation.');
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeprint', handleBeforePrint);

    return () => {
      const el = window.document.getElementById('odms-print-block');
      if (el) el.remove();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, [securitySettings.printRestriction]);

  // Copy Protection — disable text selection, right-click, and Ctrl+C/Ctrl+A
  useEffect(() => {
    // Copy protection is a policy the ORG admin sets FOR OTHER USERS —
    // the admins themselves need to manage/copy content freely (e.g. copy
    // the notes they just typed into the Upload New Version modal, quote
    // a paragraph into a support ticket, etc.). Mirrors the download
    // restriction pattern at line 135. Skips both if the viewer is an
    // org_admin / super_admin.
    if (!securitySettings.copyProtection || isAdmin) return;

    // Inject copy-blocking CSS across the whole document (not just the app
    // content area) so document text/images can't be selected anywhere.
    const style = window.document.createElement('style');
    style.id = 'odms-copy-block';
    style.textContent = 'body, body * { user-select: none !important; -webkit-user-select: none !important; -ms-user-select: none !important; } input, textarea, [contenteditable="true"] { user-select: text !important; -webkit-user-select: text !important; }';
    window.document.head.appendChild(style);

    // Return true when the event originated from a form field the user is
    // typing INTO — their own text, not the document. Copy/cut on those
    // must never be blocked, otherwise users can't even copy notes they
    // just typed themselves (the tester's exact complaint).
    const isFormField = (target) => {
      if (!target) return false;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return true;
      if (target.isContentEditable) return true;
      return false;
    };

    // Block right-click on the document content, not on form fields (users
    // may want the native "Cut / Copy / Paste" menu on their own inputs).
    const handleContextMenu = (e) => {
      if (isFormField(e.target)) return;
      e.preventDefault();
      message.warning('Copying is restricted for this document.');
    };

    // Block Ctrl+C, Ctrl+A, Ctrl+X — but only when NOT typing in a form
    // field. Blocking Ctrl+C globally makes it impossible for the user to
    // copy notes they typed into the Upload New Version modal.
    const handleKeyDown = (e) => {
      if (isFormField(e.target)) return;
      if ((e.ctrlKey || e.metaKey) && ['c', 'a', 'x'].includes(e.key?.toLowerCase())) {
        e.preventDefault();
        message.warning('Copying is restricted for this document.');
      }
    };

    // Cancel the copy/cut events directly — catches selections the CSS misses
    // (e.g. via the browser Edit menu) and clears whatever reaches the clipboard.
    // Skip when the source is a form field so users can copy their own input.
    const handleCopy = (e) => {
      if (isFormField(e.target)) return;
      e.preventDefault();
      if (e.clipboardData) e.clipboardData.setData('text/plain', '');
      message.warning('Copying is restricted for this document.');
    };

    window.document.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);
    window.document.addEventListener('copy', handleCopy);
    window.document.addEventListener('cut', handleCopy);

    return () => {
      const el = window.document.getElementById('odms-copy-block');
      if (el) el.remove();
      window.document.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.document.removeEventListener('copy', handleCopy);
      window.document.removeEventListener('cut', handleCopy);
    };
  }, [securitySettings.copyProtection, isAdmin]);

  const handleDownload = async () => {
    try {
      // Stream through the backend /download endpoint (NOT the raw pre-signed S3
      // URL) so the org watermark + download restriction are actually applied.
      const res = await documentService.download(id);
      const blob = res.data;
      const blobUrl = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = blobUrl;
      link.download = document.title || 'document';
      window.document.body.appendChild(link);
      link.click();
      window.document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to download document.'));
    }
  };

  const handleDownloadLatest = async () => {
    try {
      const versions = document.versions || [];
      if (versions.length > 0) {
        const latest = versions.reduce((a, b) => (a.versionNumber > b.versionNumber ? a : b));
        await handleVersionDownload(latest.id, latest.versionNumber);
      } else {
        // No uploaded versions, download the original document
        await handleDownload();
      }
    } catch (err) {
      message.error('Unable to download latest version. Please try again.');
    }
  };

  const handleArchive = async (reason) => {
    setDeleteLoading(true);
    try {
      await documentService.delete(id, reason);
      message.success(toastMessages.documentDeleted);
      setDeleteModalOpen(false);
      navigate('/documents');
    } catch (err) {
      // A 403 here means the user isn't allowed to delete THIS document — they're
      // not its uploader, nor an admin/HR acting on a non-private doc. Surface an
      // actionable message AND re-sync the auth store so the Delete button
      // correctly reflects the user's current permissions for the rest of the
      // session.
      if (err?.response?.status === 403) {
        message.error(
          "You don't have permission to delete this document. You can only delete documents you uploaded.",
        );
        authService.getMe()
          .then((res) => {
            const fresh = res?.data?.data?.user;
            if (fresh) setUser(fresh);
          })
          .catch(() => { /* keep existing state */ });
      } else {
        message.error(getErrorMessage(err, 'Failed to archive document'));
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleShareLink = async (values) => {
    setShareLoading(true);
    try {
      // Use the /share endpoint (gated by `documents:read` permission) instead
      // of /org-settings/secure-links (gated by `isOrgAdmin`), so any user with
      // document read access can generate a share link — not just org admins.
      const hours = values.expiryHours || 24;
      const payload = {
        documentId: id,
        expiresAt: dayjs().add(hours, 'hour').toISOString(),
        permissions: values.accessLevel || 'view',
      };
      if (values.password) payload.password = values.password;
      const res = await api.post('/share', payload);
      const link = res.data?.data?.shareLink;
      if (link?.token) {
        const url = `${window.location.origin}/share/${link.token}`;
        setGeneratedShareUrl(url);
        await navigator.clipboard.writeText(url);
        message.success(toastMessages.shareLinkCreated);
        fetchDocument();
      } else {
        message.success('Share link created.');
      }
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to create share link.'));
    } finally {
      setShareLoading(false);
    }
  };

  const handleEditOpen = () => {
    editForm.setFieldsValue({
      title: document.title,
      description: document.description || '',
      status: document.status,
      categoryId: document.categoryId || undefined,
      folderId: document.folderId || undefined,
      departmentId: document.departmentId || undefined,
      expiryDate: document.expiryDate ? dayjs(document.expiryDate) : null,
      renewalDate: document.renewalDate ? dayjs(document.renewalDate) : null,
      isRenewable: document.isRenewable,
      reminderDaysBefore: document.expiryDate ? (document.reminderDaysBefore || 30) : undefined,
      visibility: document.visibility || 'organization',
      isTemplate: !!document.isTemplate,
    });
    setEditModalOpen(true);
    // Load the current access list so it can be managed inside the Edit modal.
    setEditAccessLoaded(false);
    setAccessLoading(true);
    setAddSubject(undefined);
    loadDocAccessData()
      .then(() => setEditAccessLoaded(true))
      .catch((err) => message.error(getErrorMessage(err, 'Failed to load document access.')))
      .finally(() => setAccessLoading(false));
  };

  const handleEditSubmit = async (values) => {
    setEditLoading(true);
    try {
      const updateData = {
        title: values.title,
        description: values.description || null,
        status: values.status,
        categoryId: values.categoryId || null,
        folderId: values.folderId || null,
        departmentId: values.departmentId || null,
        expiryDate: values.expiryDate ? values.expiryDate.toISOString() : null,
        renewalDate: values.renewalDate ? values.renewalDate.toISOString() : null,
        isRenewable: values.isRenewable || false,
        reminderDaysBefore: values.reminderDaysBefore,
        visibility: values.visibility || 'organization',
        isTemplate: !!values.isTemplate,
      };
      await documentService.update(id, updateData);
      // Persist the access list edited inline. Guarded by editAccessLoaded so a
      // failed access-load never causes the save to wipe existing grants.
      if (editAccessLoaded) {
        await documentService.setAccess(id, {
          isRestricted: docRestricted,
          entries: accessEntries.map((e) => ({
            subjectType: e.subjectType,
            subjectId: e.subjectId,
            canView: true,
            canDownload: !!e.canDownload,
            canEdit: !!e.canEdit,
            canDelete: !!e.canDelete,
            expiresAt: e.expiresAt || null,
          })),
        });
      }
      message.success(toastMessages.documentUpdated);
      setEditModalOpen(false);
      fetchDocument();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to update document'));
    } finally {
      setEditLoading(false);
    }
  };

  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [versionFileList, setVersionFileList] = useState([]);
  const [versionNotes, setVersionNotes] = useState('');
  const [updateExpiry, setUpdateExpiry] = useState(false);
  const [versionExpiryDate, setVersionExpiryDate] = useState(null);
  const [versionRenewalDate, setVersionRenewalDate] = useState(null);
  // Reminder days for the new version's expiry (mirrors the field on
  // DocumentUpload). Seeded with the document's current value so the admin
  // sees the existing setting when opening the modal; overwriting is opt-in.
  const [versionReminderDays, setVersionReminderDays] = useState(null);
  const [versionPreviewUrl, setVersionPreviewUrl] = useState(null);

  const getFileTypeIcon = (fileType) => {
    if (!fileType) return <FileOutlined style={{ fontSize: 48, color: '#8c8c8c' }} />;
    if (fileType.includes('pdf')) return <FilePdfOutlined style={{ fontSize: 48, color: '#ff4d4f' }} />;
    if (fileType.includes('excel') || fileType.includes('sheet')) return <FileExcelOutlined style={{ fontSize: 48, color: '#52c41a' }} />;
    if (fileType.includes('word') || fileType.includes('wordprocessingml')) return <FileWordOutlined style={{ fontSize: 48, color: '#1890ff' }} />;
    if (fileType.includes('image')) return <FileImageOutlined style={{ fontSize: 48, color: '#13c2c2' }} />;
    if (fileType.includes('text') || fileType.includes('csv')) return <FileTextOutlined style={{ fontSize: 48, color: '#722ed1' }} />;
    return <FileOutlined style={{ fontSize: 48, color: '#8c8c8c' }} />;
  };

  const handleVersionFileChange = ({ fileList: newFileList }) => {
    const updatedList = newFileList.slice(-1);
    setVersionFileList(updatedList);
    if (versionPreviewUrl) {
      URL.revokeObjectURL(versionPreviewUrl);
      setVersionPreviewUrl(null);
    }
    if (updatedList.length > 0) {
      const file = updatedList[0].originFileObj;
      if (file) {
        const type = file.type || '';
        // Match the render-time gate exactly. text/csv etc. would otherwise
        // create a blob URL the iframe can't show, and browsers convert that
        // into an automatic download — which is the defect.
        if (
          type.startsWith('image/') ||
          type === 'application/pdf' ||
          type === 'text/plain'
        ) {
          setVersionPreviewUrl(URL.createObjectURL(file));
        }
      }
    }
  };

  const handleRemoveVersionFile = () => {
    setVersionFileList([]);
    if (versionPreviewUrl) {
      URL.revokeObjectURL(versionPreviewUrl);
      setVersionPreviewUrl(null);
    }
  };

  const [downloading, setDownloading] = useState(false);
  const handleVersionDownload = async (versionId, versionNumber) => {
    if (downloading) return;
    setDownloading(true);
    try {
      const res = await documentService.getVersionUrl(versionId);
      const url = res.data?.data?.url;
      if (url) {
        // Fetch the file as blob and trigger download
        const response = await fetch(url);
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = window.document.createElement('a');
        link.href = blobUrl;
        link.download = `${document?.title || 'document'}_v${versionNumber}`;
        window.document.body.appendChild(link);
        link.click();
        window.document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
      } else {
        message.error('Unable to generate download URL. Please try again.');
      }
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to download version.'));
    } finally {
      setDownloading(false);
    }
  };

  const handleVersionView = async (versionId) => {
    // Stream the file as a blob and open via a blob URL. This is far more
    // consistent than `window.open(presignedS3Url)` — that path leaves the
    // preview-vs-download decision to whatever Content-Disposition S3 returns
    // and to each browser's own heuristics, which is exactly the
    // "depends on the browser" symptom the tester reported.
    //
    // With a blob URL the browser sees just MIME + bytes. Natively-renderable
    // types (PDF, images, plain text, JSON, HTML) preview in the tab. CSV /
    // Word / Excel are NOT natively renderable in any browser — for those we
    // tell the user up front to use Download instead of silently downloading.
    const version = (document?.versions || []).find((v) => v.id === versionId);
    const fileType = (version?.fileType || document?.fileType || '').toLowerCase();
    if (!isBrowserPreviewable(fileType)) {
      message.info(
        'In-browser preview is not available for this file type. Please use the Download button to open it.',
      );
      return;
    }
    // Detect HTML from the STORED type (the server neutralises the response
    // content-type to text/plain, so the header can't be trusted here).
    const isHtml = fileType.includes('html');
    try {
      const resp = await documentService.downloadVersion(versionId);
      const contentType =
        resp.headers?.['content-type'] ||
        resp.data?.type ||
        fileType ||
        'application/octet-stream';
      const blob = new Blob([resp.data], { type: contentType });

      // HTML is previewed ONLY in the in-page sandboxed iframe — never a
      // blob-URL new tab, because a blob: page inherits our origin and its
      // scripts would run as the app (stored-XSS). We sanitize (DOMPurify) as a
      // second layer on top of the iframe's sandbox="" (which already blocks
      // script execution).
      if (isHtml) {
        let raw = '';
        try { raw = await blob.text(); } catch { raw = ''; }
        const safe = DOMPurify.sanitize(raw, { WHOLE_DOCUMENT: true, FORBID_TAGS: ['script'] });
        setViewer({ open: true, url: null, mime: 'text/html', text: safe, page: 1, totalPages: 1 });
        return;
      }

      const url = URL.createObjectURL(blob);

      // When print/copy is restricted, render the document IN THIS PAGE via the
      // app's own react-pdf viewer, so the copy/print protection actually
      // applies. Opening a new tab (the unrestricted path below) would put the
      // document in a separate browsing context the protection can't touch —
      // which is exactly why restricted documents were still printable/copyable.
      if (restrictionsActive) {
        const mime = contentType.toLowerCase();
        // Plain-text types are read out so they can be shown in-page (an iframe
        // would re-open the native, unprotected viewer).
        let text = '';
        if (mime.includes('text') || mime.includes('json') || mime.includes('html')) {
          try { text = await blob.text(); } catch { text = ''; }
        }
        setViewer({ open: true, url, mime: contentType, text, page: 1, totalPages: 1 });
        return; // blob URL is revoked when the viewer closes
      }

      // Unrestricted: open in a new tab (fastest, best fidelity).
      const newWin = window.open(url, '_blank');
      if (!newWin) {
        message.warning('Pop-up was blocked. Please allow pop-ups for this site to preview documents.');
      }
      // Free the blob URL after the new tab has had time to load it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load preview.'));
    }
  };

  const handleVersionDelete = async (versionId) => {
    try {
      await documentService.deleteVersion(versionId);
      message.success('Version deleted successfully.');
      fetchDocument();
    } catch (err) {
      // 403 = the user isn't the document's uploader (nor an admin) — version
      // deletion follows the same owner rule as document deletion. Refresh
      // /auth/me silently so the UI reflects the user's current permissions.
      if (err?.response?.status === 403) {
        message.error(
          "You don't have permission to delete this version. You can only delete versions of documents you uploaded.",
        );
        authService.getMe()
          .then((res) => {
            const fresh = res?.data?.data?.user;
            if (fresh) setUser(fresh);
          })
          .catch(() => { /* keep existing state */ });
      } else {
        message.error(getErrorMessage(err, 'Failed to delete version.'));
      }
    }
  };

  const handleVersionUpload = async () => {
    if (versionFileList.length === 0) {
      message.error('Please select a file before continuing.');
      return;
    }

    setVersionUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', versionFileList[0].originFileObj || versionFileList[0]);
      if (versionNotes.trim()) {
        formData.append('changeNotes', versionNotes.trim());
      }
      if (updateExpiry) {
        if (versionExpiryDate) formData.append('expiryDate', versionExpiryDate.format('YYYY-MM-DD'));
        if (versionRenewalDate) formData.append('renewalDate', versionRenewalDate.format('YYYY-MM-DD'));
        // Reminder days is optional — omitting it keeps the document's
        // existing setting. Sent as an integer count of days before expiry.
        if (versionReminderDays != null) {
          formData.append('reminderDaysBefore', String(versionReminderDays));
        }
      }
      await documentService.uploadVersion(id, formData);
      message.success('New version uploaded successfully.');
      setVersionModalOpen(false);
      handleRemoveVersionFile();
      setVersionNotes('');
      setUpdateExpiry(false);
      setVersionExpiryDate(null);
      setVersionRenewalDate(null);
      setVersionReminderDays(null);
      fetchDocument();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to upload new version'));
    } finally {
      setVersionUploading(false);
    }
  };

  const handleAddComment = async () => {
    if (!newComment.trim()) return;
    setSubmittingComment(true);
    try {
      await documentService.addComment(id, { content: newComment.trim() });
      message.success(toastMessages.commentAdded);
      setNewComment('');
      fetchComments();
      fetchDocument();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to add comment'));
    } finally {
      setSubmittingComment(false);
    }
  };

  // Check if the latest version's file type is signable (PDF or image)
  const isLatestVersionSignable = () => {
    const versions = document?.versions || [];
    if (versions.length > 0) {
      const latest = versions.reduce((a, b) => a.versionNumber > b.versionNumber ? a : b);
      const ext = latest.filePath?.split('.').pop()?.toLowerCase() || '';
      const signableExts = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp'];
      return signableExts.includes(ext);
    }
    // Fall back to document's file type
    const fileType = (document?.fileType || '').toLowerCase();
    return fileType.includes('pdf') || fileType.includes('image/');
  };

  const handleOpenSignatureModal = async () => {
    if (!isLatestVersionSignable()) {
      message.warning('E-Signature is only available for PDF and image files. The latest version is not a supported format.');
      return;
    }
    openSignatureModal(); // opens modal + loads file preview + resets placement state
    try {
      const res = await signatureService.getEligibleSigners();
      const data = res.data?.data;
      let users = [];
      if (data?.users && Array.isArray(data.users)) users = data.users;
      else if (Array.isArray(data)) users = data;
      else if (data && typeof data === 'object') {
        const arr = Object.values(data).find((v) => Array.isArray(v));
        if (arr) users = arr;
      }
      setOrgUsers(users);
    } catch {
      message.error('Unable to load eligible signers. Please try again.');
    }
  };

  const handleRequestSignature = async (values) => {
    if (!sigPreviewPositions.length) {
      message.warning('Please place at least one signature on the document before sending the request.');
      return;
    }
    // Re-entrancy guard: a rapid double-click on "Send Request" (or the form
    // firing submit twice) can invoke this again before React re-renders the
    // button into its loading/disabled state — creating two identical requests
    // for the same document + signer. The ref flips synchronously, so the
    // second call is dropped immediately.
    if (submittingSignatureRef.current) return;
    submittingSignatureRef.current = true;
    setSignatureLoading(true);
    try {
      await signatureService.createRequest({
        documentId: id,
        signerUserId: values.signerUserId,
        // Optional free-text reason — surfaces to the signer and in the Sent
        // tab's Reason column. Omit when blank so the backend stores null.
        reason: values.reason?.trim() || undefined,
        // Send the full array of placements so every page the requester marked
        // reaches the signer (the backend + sign page both accept an array).
        signaturePosition: sigPreviewPositions
          .slice()
          .sort((a, b) => (a.page || 1) - (b.page || 1))
          .map((p) => ({
            page: p.page || 1,
            x: p.x,
            y: p.y,
            width: p.width,
            height: p.height,
          })),
      });
      message.success(toastMessages.signatureRequested);
      closeSignatureModal();
      fetchDocument();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to send signature request'));
    } finally {
      submittingSignatureRef.current = false;
      setSignatureLoading(false);
    }
  };

  // Open the request modal: fetch the document file for preview and reset state.
  const openSignatureModal = async () => {
    setSignatureModalOpen(true);
    setSigPreviewPositions([]);
    setSigPreviewCurrentPage(1);
    setSigPreviewTotalPages(1);
    setSigPreviewFileUrl(null);
    setSigPreviewMimeType(null);
    setSigPreviewLoading(true);
    try {
      // Use the VIEW endpoint (not download) for the placement preview: it needs
      // only documents:read and is NOT subject to the download-restriction rule,
      // so requesting an e-signature while downloads are disabled no longer
      // wrongly triggers "Downloads are restricted to administrators only".
      // Returns the file as a Blob (watermarked if that security setting is on).
      const res = await documentService.view(id);
      let contentType = res.headers?.['content-type']
        || res.data?.type
        || document?.fileType
        || 'application/pdf';
      if (contentType.includes(';')) contentType = contentType.split(';')[0].trim();
      const blob = new Blob([res.data], { type: contentType });
      if (blob.size === 0) {
        message.error('Document preview is empty. The file may have been deleted from storage.');
      } else {
        setSigPreviewFileUrl(URL.createObjectURL(blob));
        setSigPreviewMimeType(contentType);
      }
    } catch (err) {
      message.error(getErrorMessage(err, 'Could not load document preview.'));
    } finally {
      setSigPreviewLoading(false);
    }
  };

  const closeSignatureModal = () => {
    setSignatureModalOpen(false);
    signatureForm.resetFields();
    setSelectedSigner(undefined);
    setSigPreviewPositions([]);
    setSigPreviewCurrentPage(1);
    setSigPreviewTotalPages(1);
    if (sigPreviewFileUrl) {
      URL.revokeObjectURL(sigPreviewFileUrl);
    }
    setSigPreviewFileUrl(null);
    setSigPreviewMimeType(null);
  };

  // Add a default placement on the current page (one per page; clicking again
  // on a page that already has one is a no-op).
  const handleAddSigPlacement = () => {
    if (sigPreviewPositions.some((p) => p.page === sigPreviewCurrentPage)) return;
    setSigPreviewPositions((prev) => [
      ...prev,
      { page: sigPreviewCurrentPage, ...DEFAULT_SIG_PLACEMENT },
    ]);
  };

  // Called by PdfPreview when the requester drags/resizes an overlay — update
  // (or add) the placement for that page, leaving other pages' placements intact.
  const handleSigPositionChange = (pageNum, newPos) => {
    setSigPreviewPositions((prev) => [
      ...prev.filter((p) => p.page !== pageNum),
      { ...newPos, page: pageNum },
    ]);
  };

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Document Details"
          breadcrumbs={[{ label: 'Documents' }, { label: 'All Documents', link: '/documents' }, { label: 'Loading...' }]}
        />
        <div style={{ textAlign: 'center', padding: '80px 0' }}>
          <Spin size="large" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <PageHeader
          title="Document Details"
          breadcrumbs={[{ label: 'Documents' }, { label: 'All Documents', link: '/documents' }, { label: 'Error' }]}
        />
        <Alert message="Error" description={error} type="error" showIcon />
        <Button style={{ marginTop: 16 }} onClick={() => navigate('/documents')} icon={<ArrowLeftOutlined />}>
          Back to Documents
        </Button>
      </div>
    );
  }

  // Defensive null-guard: the loading + error branches above usually cover this,
  // but if the API returns 200 with an empty body the page would crash on the
  // first `document.foo` access below. Render a graceful fallback instead.
  if (!document) {
    return (
      <div>
        <PageHeader
          title="Document Details"
          breadcrumbs={[{ label: 'Documents' }, { label: 'All Documents', link: '/documents' }, { label: 'Not found' }]}
        />
        <Alert
          message="Document not found"
          description="This document doesn't exist or you don't have permission to view it."
          type="warning"
          showIcon
        />
        <Button style={{ marginTop: 16 }} onClick={() => navigate('/documents')} icon={<ArrowLeftOutlined />}>
          Back to Documents
        </Button>
      </div>
    );
  }

  const expiryInfo = getExpiryStatus(document.expiryDate);

  return (
    <div>
      <PageHeader
        title={document.title}
        subtitle="Document details, versions, and comments"
        breadcrumbs={[{ label: 'Documents' }, { label: 'All Documents', link: '/documents' }, { label: document.title }]}
      />

      {/* Action Bar */}
      <Card style={{ marginBottom: 16 }}>
        <Space wrap>
          <Button className="doc-action-btn doc-action-btn-back" icon={<ArrowLeftOutlined />} onClick={() => navigate('/documents')}>
            Back
          </Button>
          {/* View in the Office viewer (read-only) — lets ANY viewer read
              Word/Excel/PowerPoint in the browser, no download or edit rights
              needed. Available regardless of archived/edit status. */}
          {officeEditable && (
            <Button
              className="doc-action-btn"
              icon={<EyeOutlined />}
              onClick={() => navigate(`/documents/${id}/office-edit?mode=view`)}
            >
              View in Office
            </Button>
          )}
          {/* Summarise with the Company Assistant. Offered only when the feature
              is configured and the file has readable text; the server re-checks
              this user's access to the document before reading a single byte. */}
          {assistantEnabled && isSummarisable(document) && (
            <Button
              className="doc-action-btn"
              icon={<RobotOutlined />}
              onClick={() => setSummaryOpen(true)}
            >
              Summarise
            </Button>
          )}
          {document.status !== 'archived' && (
            <>
              {canEdit && (
                <Button className="doc-action-btn doc-action-btn-edit" icon={<EditOutlined />} onClick={handleEditOpen}>
                  Edit
                </Button>
              )}
              {canDelete ? (
                <Button
                  className="doc-action-btn doc-action-btn-delete"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setDeleteModalOpen(true)}
                >
                  Delete
                </Button>
              ) : (
                <Tooltip title="You don't have permission to delete documents.">
                  <Button className="doc-action-btn doc-action-btn-delete" danger icon={<DeleteOutlined />} disabled>
                    Delete
                  </Button>
                </Tooltip>
              )}
              {officeEditable && (canEdit || canEditGrant) && (
                <Button
                  className="doc-action-btn"
                  icon={<EditOutlined />}
                  onClick={() => navigate(`/documents/${id}/office-edit`)}
                >
                  Edit in Office
                </Button>
              )}
            </>
          )}
          {canDownload ? (
            <Button type="primary" icon={<DownloadOutlined />} onClick={handleDownloadLatest} loading={downloading}>
              Download Latest Version
            </Button>
          ) : (
            <Tooltip title="Downloads are restricted by your organisation">
              <Button type="primary" icon={<DownloadOutlined />} disabled>
                Download Latest Version
              </Button>
            </Tooltip>
          )}
          {document.status !== 'archived' && (() => {
            // Signature requests aren't valid on an expired document — the
            // signed copy would be immediately stale. Backend also rejects
            // this, so match the guard client-side to avoid a wasted trip.
            const isExpired =
              document.status === 'expired' ||
              (document.expiryDate && new Date(document.expiryDate).getTime() < Date.now());
            const disabled = !isLatestVersionSignable() || isExpired;
            const tooltip = isExpired
              ? 'E-Signature cannot be requested for an expired document. Renew the document or upload a new version first.'
              : !isLatestVersionSignable()
                ? 'E-Signature only available for PDF and image files'
                : '';
            return (
              <Tooltip title={tooltip}>
                <Button
                  className="doc-action-btn doc-action-btn-signature"
                  icon={<HighlightOutlined />}
                  onClick={handleOpenSignatureModal}
                  disabled={disabled}
                >
                  Request E-Signature
                </Button>
              </Tooltip>
            );
          })()}
        </Space>
      </Card>

      <Row gutter={[16, 16]}>
        {/* Left Column - Document Info */}
        <Col xs={24} lg={16}>
          {/* Document Metadata */}
          <Card
            title={
              <Space align="start" style={{ width: '100%' }}>
                {fileTypeIcons[document.fileType] || <FileOutlined style={{ fontSize: 36 }} />}
                <div style={{ minWidth: 0, flex: 1 }}>
                  {/* wordBreak keeps a single 255-char title contained inside the card */}
                  <Title level={4} style={{ margin: 0, wordBreak: 'break-word', overflowWrap: 'anywhere', whiteSpace: 'normal' }}>
                    {document.title}
                  </Title>
                  <Tag color={DOCUMENT_STATUS_COLORS[document.status] || 'default'}>
                    {document.status?.charAt(0).toUpperCase() + document.status?.slice(1)}
                  </Tag>
                  {document.isRestricted && (
                    <Tooltip title="Restricted — access limited to specific users/roles">
                      <Tag color="red" icon={<LockOutlined />}>Restricted</Tag>
                    </Tooltip>
                  )}
                  {document.isTemplate && (
                    <Tooltip title="Form / Template — listed under Forms & Templates">
                      <Tag color="geekblue">Template</Tag>
                    </Tooltip>
                  )}
                </div>
              </Space>
            }
            style={{ marginBottom: 16 }}
            styles={{ header: { padding: '20px 24px' } }}
          >
            {document.description && (
              <Paragraph>{document.description}</Paragraph>
            )}

            <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
              <Descriptions.Item label="File Type">{getFileTypeLabel(document.fileType)}</Descriptions.Item>
              <Descriptions.Item label="File Size">{formatFileSize(document.fileSize)}</Descriptions.Item>
              <Descriptions.Item label="Category">{document.category?.name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Folder">{document.folder?.name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Department">{document.department?.name || '-'}</Descriptions.Item>
              <Descriptions.Item label="Uploaded By">
                {document.uploader ? `${document.uploader.firstName} ${document.uploader.lastName}` : '-'}
              </Descriptions.Item>
              <Descriptions.Item label="Visibility">
                <Tag
                  icon={
                    (document.visibility || 'organization') === 'private' ? <LockOutlined /> :
                      (document.visibility || 'organization') === 'department' ? <TeamOutlined /> :
                        <BankOutlined />
                  }
                  color={DOCUMENT_VISIBILITY_COLORS[document.visibility || 'organization']}
                >
                  {DOCUMENT_VISIBILITY_LABELS[document.visibility || 'organization']}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Created At">{formatDateTime(document.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="Updated At">{formatDateTime(document.updatedAt)}</Descriptions.Item>
            </Descriptions>
          </Card>

          {/* Expiry Info — always shown so the section stays visible for every
              document. When the document has no expiry date, the date/reminder
              values render blank ("-") instead of the whole card being hidden. */}
          <Card title="Expiry & Renewal" size="small" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 32px' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>Expiry Date: </Text>
                <Text style={{ color: expiryInfo?.color }}>
                  {document.expiryDate ? formatDate(document.expiryDate) : '-'}
                </Text>
                {expiryInfo && (
                  <Tag color={expiryInfo.color} style={{ marginLeft: 8 }}>{expiryInfo.label}</Tag>
                )}
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>Renewal Date: </Text>
                <Text>{document.renewalDate ? formatDate(document.renewalDate) : '-'}</Text>
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>Renewable: </Text>
                {document.isRenewable ? <Tag color="green">Yes</Tag> : <Tag>No</Tag>}
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 13 }}>Reminder: </Text>
                <Text>
                  {document.expiryDate
                    ? `${document.reminderDaysBefore || 30} days before expiry`
                    : '-'}
                </Text>
              </div>
            </div>
          </Card>

          {/* Version History */}
          <Card
            title="Version History"
            size="small"
            style={{ marginBottom: 16 }}
            extra={
              document.status !== 'archived' && (
                <Button icon={<UploadOutlined />} size="small" onClick={() => {
                  // Pre-fill the reminder from whatever's already on the
                  // document so opening the modal reflects the current
                  // setting instead of appearing blank. Admin can override
                  // or clear it before uploading.
                  setVersionReminderDays(document.reminderDaysBefore ?? null);
                  setVersionModalOpen(true);
                }}>
                  Upload New Version
                </Button>
              )
            }
          >
            {(() => {
              const allVersions = (document.versions || []).map((v) => ({
                ...v,
                _isOriginal: v.versionNumber === 1,
              }));
              const maxVersionNumber = allVersions.length > 0 ? Math.max(...allVersions.map(v => v.versionNumber)) : 0;
              return (
              <Table
                dataSource={allVersions}
                rowKey="id"
                pagination={false}
                size="small"
                showSorterTooltip={{ target: 'sorter-icon' }}
                columns={[
                  {
                    title: 'Version',
                    dataIndex: 'versionNumber',
                    key: 'versionNumber',
                    width: 80,
                    render: (v) => <Tag>V{v}</Tag>,
                  },
                  {
                    title: 'Type',
                    key: 'fileType',
                    width: 90,
                    // Prefer the version's own fileType; fall back to the
                    // document's for legacy rows saved before per-version
                    // fileType was persisted. Shown as a coloured tag to
                    // match the type badges elsewhere in the app.
                    render: (_, record) => (
                      <Tag color="blue">
                        {getFileTypeLabel(record.fileType || document.fileType)}
                      </Tag>
                    ),
                  },
                  {
                    title: 'Size',
                    dataIndex: 'fileSize',
                    key: 'fileSize',
                    width: 100,
                    render: (size) => formatFileSize(size),
                  },
                  {
                    title: 'Uploaded By',
                    key: 'creator',
                    render: (_, record) =>
                      record.creator ? `${record.creator.firstName} ${record.creator.lastName}` : '-',
                  },
                  {
                    title: 'Date',
                    dataIndex: 'createdAt',
                    key: 'createdAt',
                    render: (date) => formatDateTime(date),
                  },
                  {
                    title: 'Notes',
                    dataIndex: 'changeNotes',
                    key: 'changeNotes',
                    // showTitle:false suppresses AntD Table's native `title`
                    // tooltip; we render our own bounded Tooltip below so
                    // very long unbreakable strings wrap inside a 420-px
                    // bubble instead of stretching past the viewport (the
                    // tester's "tooltip overflows" screenshot).
                    ellipsis: { showTitle: false },
                    render: (notes) => {
                      if (!notes) return '-';
                      return (
                        <Tooltip
                          title={notes}
                          placement="topLeft"
                          mouseEnterDelay={0.2}
                          overlayStyle={{ maxWidth: 420 }}
                          overlayInnerStyle={{
                            wordBreak: 'break-word',
                            whiteSpace: 'normal',
                          }}
                          getPopupContainer={(trigger) => trigger.parentElement}
                        >
                          <span
                            style={{
                              display: 'block',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {notes}
                          </span>
                        </Tooltip>
                      );
                    },
                  },
                  {
                    title: 'Actions',
                    key: 'actions',
                    width: 220,
                    render: (_, record) => (
                      <Space size="small" style={{ whiteSpace: 'nowrap', flexWrap: 'nowrap' }}>
                        {(() => {
                          // Prefer the version's own fileType (in case a
                          // newer version was uploaded in a different format
                          // than the original), fall back to the document's.
                          const fileType = record?.fileType || document?.fileType;
                          // Office files (Word/Excel/PPT) open in the OnlyOffice
                          // viewer for THIS version — read-only — instead of the
                          // old "Preview not available" dead end.
                          const isOffice = officeEnabled && OFFICE_EDITABLE_MIME.has(fileType);
                          if (isOffice) {
                            return (
                              <Tooltip title="View in Office">
                                <Button
                                  type="text"
                                  size="small"
                                  icon={<EyeOutlined style={{ color: '#1890ff' }} />}
                                  onClick={() => navigate(`/documents/${id}/office-edit?mode=view&version=${record.versionNumber}`)}
                                />
                              </Tooltip>
                            );
                          }
                          const isPreviewable = isBrowserPreviewable(fileType);
                          return (
                            <Tooltip title={isPreviewable ? 'View' : 'Preview not available for this file type — use Download'}>
                              <Button
                                type="text"
                                size="small"
                                disabled={!isPreviewable}
                                icon={<EyeOutlined style={{ color: isPreviewable ? '#1890ff' : '#d9d9d9' }} />}
                                onClick={() => handleVersionView(record.id)}
                              />
                            </Tooltip>
                          );
                        })()}
                        {/* Per-version download is shown only for OLDER versions.
                            The LATEST version is downloaded via the prominent
                            "Download Latest Version" button in the top action bar,
                            so repeating it here duplicated that control (the defect
                            testers flagged). Older versions still get their own
                            download so any specific version remains retrievable. */}
                        {record.versionNumber !== maxVersionNumber && (
                          <Tooltip title={canDownload ? "Download this version" : "Downloads restricted"}>
                            <Button
                              type="text"
                              size="small"
                              disabled={!canDownload}
                              icon={<DownloadOutlined style={{ color: canDownload ? '#52c41a' : '#d9d9d9' }} />}
                              onClick={() => {
                                if (record._isOriginal) {
                                  handleDownload();
                                } else {
                                  handleVersionDownload(record.id, record.versionNumber);
                                }
                              }}
                            />
                          </Tooltip>
                        )}
                        {/* Edit (document metadata) and Request E-Signature are
                            DOCUMENT-level actions — they live in the top action bar
                            and are not version-specific (both previously called the
                            same handlers and only rendered on the latest-version
                            row). Removed from here to eliminate the duplication. */}
                        {/* Show the Delete trash whenever the user has the
                            documents:delete permission. The backend route is
                            the single source of truth — gating on permission
                            here (and dropping the strict `isAdmin` role-name
                            equality + uploader-only check) lets custom roles
                            with delete permission act on versions too, which
                            is what the Org Admin in the screenshot expects.
                            Original (v1) is still excluded — it can only be
                            removed by deleting the document itself. */}
                        {!record._isOriginal && canDelete && (
                          <Popconfirm
                            title={record.versionNumber === maxVersionNumber
                              ? "Warning: Deleting the latest version may affect current document usage. Are you sure?"
                              : "Delete this version?"}
                            onConfirm={() => handleVersionDelete(record.id)}
                            okText="Delete"
                            okButtonProps={{ danger: true }}
                          >
                            <Tooltip title="Delete">
                              <Button
                                type="text"
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                              />
                            </Tooltip>
                          </Popconfirm>
                        )}
                        {/* DOCUMENT-level Edit / Delete, shown on the original (v1)
                            row so they appear exactly once and read as "edit / delete
                            the document" (deleting v1 = deleting the document). These
                            mirror the top action-bar buttons for quick access. */}
                        {record._isOriginal && document?.status !== 'archived' && officeEditable && (canEdit || canEditGrant) && (
                          <Tooltip title="Edit in Office">
                            <Button
                              type="text"
                              size="small"
                              icon={<EditOutlined style={{ color: '#52c41a' }} />}
                              onClick={() => navigate(`/documents/${id}/office-edit`)}
                            />
                          </Tooltip>
                        )}
                        {record._isOriginal && document?.status !== 'archived' && canDelete && (
                          <Tooltip title="Delete document">
                            <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => setDeleteModalOpen(true)} />
                          </Tooltip>
                        )}
                      </Space>
                    ),
                  },
                ]}
              />
              );
            })()}
          </Card>
        </Col>

        {/* Right Column - Comments & Stats */}
        <Col xs={24} lg={8}>
          {/* Stats */}
          <Card title="Quick Stats" size="small" style={{ marginBottom: 16 }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Versions</Text>
                <Text strong>{document._count?.versions || 0}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">Comments</Text>
                <Text strong>{document._count?.comments || 0}</Text>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text type="secondary">Shared Links</Text>
                <Space size="small">
                  <Text strong>{document._count?.sharedLinks || 0}</Text>
                  <Tooltip title="Generate Share Link">
                    <Button
                      type="link"
                      size="small"
                      icon={<ShareAltOutlined />}
                      onClick={() => { setGeneratedShareUrl(''); setShareModalOpen(true); }}
                      style={{ padding: 0, height: 'auto' }}
                    />
                  </Tooltip>
                </Space>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <Text type="secondary">E-Signature Requests</Text>
                <Text strong>{document._count?.signatureRequests || 0}</Text>
              </div>
            </Space>
          </Card>

          {/* Comments Section */}
          <Card title={<Space><CommentOutlined /> Comments</Space>} size="small">
            {/* Add Comment */}
            <div style={{ marginBottom: 16 }}>
              <TextArea
                rows={3}
                placeholder="Write a Comment..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                maxLength={LIMITS.COMMENT_MAX}
                showCount={inputCharCount}
                className="constrained-textarea"
              />
              <Button
                type="primary"
                icon={<SendOutlined />}
                size="small"
                style={{ marginTop: 8 }}
                onClick={handleAddComment}
                loading={submittingComment}
                disabled={!newComment.trim()}
              >
                Post Comment
              </Button>
            </div>

            <Divider style={{ margin: '12px 0' }} />

            <div style={{ maxHeight: 400, overflowY: 'auto' }}>
              {commentLoading ? (
                <Spin size="small" />
              ) : comments.length > 0 ? (
                <List
                  dataSource={comments}
                  renderItem={(item) => (
                    <List.Item style={{ padding: '8px 0' }}>
                      <List.Item.Meta
                        avatar={<Avatar size="small" icon={<UserOutlined />} />}
                        title={
                          <Space>
                            <Text strong style={{ fontSize: 13 }}>
                              {item.user ? `${item.user.firstName} ${item.user.lastName}` : 'Unknown'}
                            </Text>
                            <Text type="secondary" style={{ fontSize: 11 }}>
                              {formatDateTime(item.createdAt)}
                            </Text>
                          </Space>
                        }
                        description={<Text style={{ fontSize: 13 }}>{item.content}</Text>}
                      />
                    </List.Item>
                  )}
                />
              ) : (
                <Text type="secondary">No comments yet</Text>
              )}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Edit Modal */}
      <Modal
        title="Edit Document"
        open={editModalOpen}
        onCancel={() => setEditModalOpen(false)}
        onOk={() => editForm.submit()}
        okText="Update"
        confirmLoading={editLoading}
        width={700}
      >
        <Form form={editForm} layout="vertical" onFinish={handleEditSubmit}>
          <Row gutter={16}>
            <Col span={14}>
              <Form.Item
                name="title"
                label="Document Title"
                rules={rules.documentTitle()} validateFirst
                required
              >
                <TextArea rows={1} maxLength={255} placeholder="Enter Document Title" showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }} style={{ resize: 'none' }} />
              </Form.Item>
            </Col>
            <Col span={10}>
              <Form.Item name="folderId" label="Folder">
                <Select
                  placeholder="Select Folder"
                  allowClear
                  optionLabelProp="label"
                  popupMatchSelectWidth={false}
                  dropdownStyle={{ maxWidth: 460 }}
                >
                  {(folders.length > 0
                    ? folders
                    : document?.folder ? [document.folder] : []
                  ).map((f) => (
                    <Select.Option key={f.id} value={f.id} label={f.name}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {f.name}
                        </span>
                        {f.isRestricted && (
                          <Tag color="red" icon={<LockOutlined />} style={{ fontSize: 10, marginInlineEnd: 0, flexShrink: 0 }}>Restricted</Tag>
                        )}
                        {!f.isRestricted && f.inheritsRestriction && (
                          <Tag color="orange" icon={<LockOutlined />} style={{ fontSize: 10, marginInlineEnd: 0, flexShrink: 0 }}>Inherited</Tag>
                        )}
                      </div>
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              {editSelectedFolder && (
                <div style={{ marginTop: -8, marginBottom: 8 }}>
                  {(editSelectedFolder.isRestricted || editSelectedFolder.inheritsRestriction) && (
                    <Alert
                      type="warning"
                      showIcon
                      style={{ marginBottom: 8 }}
                      message={
                        editSelectedFolder.isRestricted
                          ? 'This folder is Restricted — the document inherits the folder’s access unless you restrict it below.'
                          : 'This folder inherits a restriction from a parent folder.'
                      }
                    />
                  )}
                  <Button
                    size="small"
                    icon={<LockOutlined style={{ color: editSelectedFolder.isRestricted ? '#cf1322' : undefined }} />}
                    onClick={openFolderAccess}
                  >
                    Manage folder access
                  </Button>
                </div>
              )}
            </Col>
          </Row>

          <Form.Item name="description" label="Description" rules={rules.documentDescription()}>
            <TextArea rows={3} maxLength={2000} placeholder="Enter Description (Optional)" showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }} />
          </Form.Item>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item name="categoryId" label="Category">
                <Select placeholder="Select Category" allowClear>
                  {(categories.length > 0
                    ? categories
                    : document?.category ? [document.category] : []
                  ).map((cat) => (
                    <Select.Option key={cat.id} value={cat.id}>{cat.name}</Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="visibility" label="Visibility">
                <Select placeholder="Select Visibility">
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
            <Col span={8}>
              <Form.Item
                name="isTemplate"
                label="Form / Template"
                valuePropName="checked"
                tooltip="Lists this document in the Forms & Templates section, grouped by its department."
              >
                <Switch checkedChildren="Yes" unCheckedChildren="No" />
              </Form.Item>
            </Col>
            <Form.Item noStyle shouldUpdate={(prev, cur) => prev.visibility !== cur.visibility}>
              {({ getFieldValue }) =>
                getFieldValue('visibility') === 'department' ? (
                  <Col span={8}>
                    <Form.Item
                      name="departmentId"
                      label="Department"
                      rules={[{ required: true, message: 'Please select a department to set visibility.' }]}
                    >
                      <Select placeholder="Select Department" allowClear>
                        {(departments.length > 0
                          ? departments
                          : document?.department ? [document.department] : []
                        ).map((d) => (
                          <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                        ))}
                      </Select>
                    </Form.Item>
                  </Col>
                ) : null
              }
            </Form.Item>
          </Row>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                name="expiryDate"
                label="Expiry Date"
                // Same hint as the Upload page — leaving the field empty is
                // a valid choice (document never expires), not an oversight.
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
            <Col span={8}>
              <Form.Item noStyle shouldUpdate={(prev, cur) => prev.expiryDate !== cur.expiryDate}>
                {({ getFieldValue }) => {
                  const expiry = getFieldValue('expiryDate');
                  const minDate = expiry
                    ? dayjs(expiry).startOf('day').add(1, 'day')
                    : dayjs().startOf('day');
                  return (
                    <Form.Item
                      name="renewalDate"
                      label="Renewal Date"
                      dependencies={['expiryDate']}
                      validateTrigger={['onChange', 'onBlur']}
                      extra={
                        expiry
                          ? `Renewal must be after the Expiry Date. Earliest valid date: ${minDate.format('MMM D, YYYY')}.`
                          : 'Pick an Expiry Date first.'
                      }
                      rules={[
                        ({ getFieldValue: gfv }) => ({
                          validator(_, value) {
                            if (!value) return Promise.resolve();
                            const exp = gfv('expiryDate');
                            if (!exp) {
                              return Promise.reject(new Error('Please select an Expiry Date before setting a Renewal Date.'));
                            }
                            const minRenewal = dayjs(exp).startOf('day').add(1, 'day');
                            if (dayjs(value).startOf('day').isBefore(minRenewal)) {
                              return Promise.reject(new Error('Renewal Date must be after the Expiry Date.'));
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
                        // Hard-disable the picker until an expiry is set. The
                        // form validator would reject on submit anyway, but
                        // the picker was still openable and would accept a
                        // value — the tester screenshotted a chosen renewal
                        // sitting there while expiry was blank. Disabling
                        // stops the misleading state at the source.
                        disabled={!expiry}
                        // Remount the picker whenever the earliest valid date
                        // shifts, so the calendar always lands on the first
                        // selectable month, not on the originally-mounted one.
                        key={`renewal-edit-${minDate.valueOf()}`}
                        defaultPickerValue={minDate}
                        disabledDate={(current) => current && current < minDate}
                      />
                    </Form.Item>
                  );
                }}
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item noStyle shouldUpdate={(prev, cur) => prev.expiryDate !== cur.expiryDate}>
                {({ getFieldValue }) => {
                  const expiry = getFieldValue('expiryDate');
                  // Whole days from today to the picked expiry day. A reminder of
                  // N days only fits when daysUntilExpiry >= N; otherwise the
                  // reminder date is already in the past (bug 0017111).
                  const daysUntilExpiry = expiry
                    ? dayjs(expiry).startOf('day').diff(dayjs().startOf('day'), 'day')
                    : null;
                  const REMINDER_CHOICES = [7, 14, 30, 60, 90];
                  const allDisabled = daysUntilExpiry !== null && REMINDER_CHOICES.every((n) => n > daysUntilExpiry);
                  return (
                    <Form.Item
                      name="reminderDaysBefore"
                      label="Reminder Days"
                      dependencies={['expiryDate']}
                      extra={
                        daysUntilExpiry === null
                          ? undefined
                          : allDisabled
                            ? `Expiry is ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} away — no reminder window fits. Clear this field, or pick a later Expiry Date.`
                            : daysUntilExpiry < 90
                              ? `Options greater than ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} are disabled — the reminder would fall before today.`
                              : undefined
                      }
                      rules={[
                        () => ({
                          validator(_, value) {
                            if (!value || daysUntilExpiry === null) return Promise.resolve();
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
                      <Select placeholder="Select Reminder Days" allowClear>
                        {REMINDER_CHOICES.map((n) => (
                          <Select.Option key={n} value={n} disabled={daysUntilExpiry !== null && n > daysUntilExpiry}>
                            {n} days
                          </Select.Option>
                        ))}
                      </Select>
                    </Form.Item>
                  );
                }}
              </Form.Item>
            </Col>
          </Row>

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

          <Divider>Access Restriction (Optional)</Divider>
          {accessLoading ? (
            <div style={{ textAlign: 'center', padding: 16 }}><Spin /></div>
          ) : (
            <AccessListEditor
              restricted={docRestricted}
              onRestrictedChange={setDocRestricted}
              entries={accessEntries}
              onEntriesChange={setAccessEntries}
              subjectOptions={accessSubjectOptions}
              restrictLabel="Restrict this document to specific users / roles"
              restrictHint="When on, only the people below — plus the uploader and Org Admins / HR — can access it. Overrides the Visibility and folder settings. You can also set a per-person access deadline."
            />
          )}
        </Form>
      </Modal>

      {/* Company Assistant — plain-language summary of this document. */}
      <DocumentSummaryModal
        open={summaryOpen}
        documentId={id}
        documentTitle={document.title}
        onClose={() => setSummaryOpen(false)}
      />

      {/* Controlled Delete — reason required before archiving. */}
      <DeleteReasonModal
        open={deleteModalOpen}
        title="Delete Document"
        itemName={document?.title}
        loading={deleteLoading}
        onCancel={() => setDeleteModalOpen(false)}
        onConfirm={handleArchive}
      />

      {/* Manage access for the folder selected in the Edit modal */}
      <Modal
        title={
          <Space>
            <LockOutlined style={{ color: '#cf1322' }} />
            Manage folder access{editSelectedFolder ? ` — ${editSelectedFolder.name}` : ''}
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

      {/* Request Signature Modal */}
      <Modal
        title={<Space><HighlightOutlined /> Request E-Signature</Space>}
        open={signatureModalOpen}
        onCancel={closeSignatureModal}
        onOk={() => signatureForm.submit()}
        confirmLoading={signatureLoading}
        okText="Send Request"
        width={760}
      >
        <Alert
          message="How it works"
          description="Select a user to sign this document and drag the dashed box on the preview below to set where the signature should be stamped."
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
        />
        <Form form={signatureForm} layout="vertical" onFinish={handleRequestSignature}>
          <Form.Item
            name="signerUserId"
            label="Select Signer"
            rules={[{ required: true, message: 'Please select a user to sign.' }]}
            required
          >
            <Select
              placeholder="Search and select a user..."
              showSearch
              // Pin the dropdown caret so antd doesn't swap in the
              // SearchOutlined magnifier while the search box is focused.
              suffixIcon={<DownOutlined />}
              optionFilterProp="label"
              options={orgUsers.map((u) => ({
                value: u.id,
                label: `${u.firstName} ${u.lastName} (${u.email})${u.role?.name ? ` - ${u.role.name}` : ''}`,
              }))}
            />
          </Form.Item>

          <Form.Item
            name="reason"
            label="Reason"
            rules={[{ max: 1000, message: 'Reason must not exceed 1000 characters.' }]}
          >
            <Input.TextArea
              placeholder="Why are you requesting this signature? (optional) — shown to the signer and in the Sent tab"
              autoSize={{ minRows: 2, maxRows: 4 }}
              maxLength={1000}
              showCount
            />
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 13 }}>
            Signature Position on Document
          </Divider>

          {sigPreviewLoading && (
            <div style={{ textAlign: 'center', padding: '40px 0' }}>
              <Spin tip="Loading document preview..." />
            </div>
          )}

          {!sigPreviewLoading && sigPreviewFileUrl && (
            <>
              <PdfPreview
                fileUrl={sigPreviewFileUrl}
                mimeType={sigPreviewMimeType}
                currentPage={sigPreviewCurrentPage}
                positions={sigPreviewPositions}
                onPositionChange={handleSigPositionChange}
                onTotalPagesChange={setSigPreviewTotalPages}
              />
              <Row gutter={8} align="middle" style={{ marginTop: 12 }}>
                {(sigPreviewMimeType || '').includes('pdf') && (
                  <>
                    <Col>
                      <Button
                        size="small"
                        icon={<LeftOutlined />}
                        disabled={sigPreviewCurrentPage <= 1}
                        onClick={() => setSigPreviewCurrentPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </Button>
                    </Col>
                    <Col>
                      <Text style={{ fontSize: 12 }}>
                        Page {sigPreviewCurrentPage} of {sigPreviewTotalPages}
                      </Text>
                    </Col>
                    <Col>
                      <Button
                        size="small"
                        icon={<RightOutlined />}
                        disabled={sigPreviewCurrentPage >= sigPreviewTotalPages}
                        onClick={() =>
                          setSigPreviewCurrentPage((p) => Math.min(sigPreviewTotalPages, p + 1))
                        }
                      >
                        Next
                      </Button>
                    </Col>
                  </>
                )}
                <Col flex="auto" style={{ textAlign: 'right' }}>
                  {sigPreviewPositions.some((p) => p.page === sigPreviewCurrentPage) ? (
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => setSigPreviewPositions((prev) => prev.filter((p) => p.page !== sigPreviewCurrentPage))}
                    >
                      Remove Placement
                    </Button>
                  ) : (
                    <Button
                      size="small"
                      type="primary"
                      icon={<PlusOutlined />}
                      onClick={handleAddSigPlacement}
                    >
                      Add Signature to Page {sigPreviewCurrentPage}
                    </Button>
                  )}
                </Col>
              </Row>
              <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                Click <b>Add Signature</b> to place the dashed box, then drag or resize it to the
                exact spot you want the signer's signature to appear.
              </Text>
            </>
          )}
        </Form>
      </Modal>

      {/* Upload New Version Modal */}
      <Modal
        title="Upload New Version"
        open={versionModalOpen}
        onCancel={() => { setVersionModalOpen(false); handleRemoveVersionFile(); setVersionNotes(''); setUpdateExpiry(false); setVersionExpiryDate(null); setVersionRenewalDate(null); setVersionReminderDays(null); }}
        onOk={handleVersionUpload}
        okText="Upload"
        confirmLoading={versionUploading}
        width={550}
        styles={{ body: { minHeight: 350, paddingTop: 20, paddingBottom: 30 } }}
      >
        <div style={{ marginBottom: 24 }}>
          <Text strong style={{ display: 'block', marginBottom: 8 }}>Document File<span style={{ color: '#ff4d4f' }}>*</span></Text>
          <div style={{ display: versionFileList.length === 0 ? 'block' : 'none' }}>
            <Upload.Dragger
              beforeUpload={() => false}
              fileList={versionFileList}
              onChange={handleVersionFileChange}
              maxCount={1}
              showUploadList={false}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.webp,.txt,.csv"
            >
              <p className="ant-upload-drag-icon">
                <FileAddOutlined />
              </p>
              <p className="ant-upload-text">Click or drag file to this area to upload</p>
              <p className="ant-upload-hint">
                Supports: PDF, Word, Excel, PowerPoint, Images, Text files (max 50MB)
              </p>
            </Upload.Dragger>
          </div>

          {versionFileList.length > 0 && (() => {
            const file = versionFileList[0]?.originFileObj;
            const fileType = file?.type || '';
            const isImage = fileType.startsWith('image/');
            const isPdf = fileType === 'application/pdf';
            // Only preview true plain-text. CSV / TSV / XML and other
            // `text/*` subtypes are NOT renderable inline by the browser —
            // pointing an iframe at their blob URL makes Chrome/Firefox
            // trigger an automatic file download instead of an inline view.
            const isText = fileType === 'text/plain';

            return (
              <div style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden', background: '#fafafa' }}>
                <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: versionPreviewUrl ? '1px solid #f0f0f0' : 'none' }}>
                  {getFileTypeIcon(fileType)}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text strong style={{ display: 'block', marginBottom: 2 }} ellipsis>
                      {versionFileList[0]?.name || file?.name}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {formatFileSize(file?.size || versionFileList[0]?.size)}
                      {' \u2022 '}
                      {fileType || 'Unknown type'}
                    </Text>
                  </div>
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    onClick={handleRemoveVersionFile}
                  >
                    Remove
                  </Button>
                </div>

                {versionPreviewUrl && (
                  <div style={{ padding: 16, display: 'flex', justifyContent: 'center', background: '#fff', maxHeight: 300, overflow: 'auto' }}>
                    {isImage && (
                      <img src={versionPreviewUrl} alt="File preview" style={{ maxWidth: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 4 }} />
                    )}
                    {isPdf && (
                      <iframe src={versionPreviewUrl} title="PDF preview" style={{ width: '100%', height: 260, border: 'none', borderRadius: 4 }} />
                    )}
                    {isText && (
                      <iframe src={versionPreviewUrl} title="Text preview" style={{ width: '100%', height: 150, border: '1px solid #f0f0f0', borderRadius: 4, background: '#fff' }} />
                    )}
                  </div>
                )}

                {/* Office documents — inline docx/xlsx preview. PPTX and
                    legacy .doc/.xls/.ppt fall through to the no-preview note. */}
                {!versionPreviewUrl && detectOfficeKind(file) && (
                  <div style={{ background: '#fff', borderTop: '1px solid #f0f0f0' }}>
                    <OfficeFilePreview file={file} height={260} />
                  </div>
                )}

                {!versionPreviewUrl && !detectOfficeKind(file) && (
                  <div style={{ padding: '16px', textAlign: 'center', background: '#fff' }}>
                    <Text type="secondary">
                      Inline preview isn&apos;t available for this file type in the browser.
                      The file is ready to upload — you can download or view it after upload.
                    </Text>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
        <div>
          <Text strong style={{ display: 'block', marginBottom: 8 }}>Notes (Optional)</Text>
          <Input.TextArea
            rows={5}
            value={versionNotes}
            onChange={(e) => setVersionNotes(e.target.value)}
            placeholder="Describe what changed in this version..."
            maxLength={500}
            showCount={{ formatter: ({ count, maxLength }) => `${count}/${maxLength}` }}
            className="constrained-textarea"
          />
        </div>
        <div style={{ marginTop: 20 }}>
          <Checkbox checked={updateExpiry} onChange={(e) => setUpdateExpiry(e.target.checked)}>
            <Text strong>Update Expiry & Renewal</Text>
          </Checkbox>
          {updateExpiry && (() => {
            // Match DocumentUpload's reminder options + the same "hide picks
            // that would fire before today" guard so the modal can't produce
            // an invalid combination (e.g. 90-day reminder for an expiry 30
            // days out).
            const REMINDER_CHOICES = [7, 14, 30, 60, 90];
            const daysUntilExpiry = versionExpiryDate
              ? Math.max(0, dayjs(versionExpiryDate).startOf('day').diff(dayjs().startOf('day'), 'day'))
              : 0;
            return (
              <div style={{ marginTop: 16, padding: 16, background: '#fafafa', borderRadius: 8, border: '1px solid #f0f0f0' }}>
                <Row gutter={[16, 16]}>
                  <Col xs={24} md={8}>
                    <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>Expiry Date</Text>
                    <DatePicker
                      style={{ width: '100%' }}
                      value={versionExpiryDate}
                      onChange={(d) => {
                        setVersionExpiryDate(d);
                        // Clearing the expiry must also clear any stale
                        // renewal — leaving it behind would send a renewal
                        // without an expiry, which the backend rejects.
                        if (!d) setVersionRenewalDate(null);
                        // Similarly a renewal that's now before/equal to the
                        // new expiry becomes invalid; drop it so the admin
                        // doesn't have to re-pick after we already know.
                        if (d && versionRenewalDate && !dayjs(versionRenewalDate).isAfter(dayjs(d), 'day')) {
                          setVersionRenewalDate(null);
                        }
                        // Clear the reminder if the new expiry no longer
                        // supports the current selection — same UX as the
                        // main upload page.
                        if (d && versionReminderDays != null) {
                          const days = Math.max(0, dayjs(d).startOf('day').diff(dayjs().startOf('day'), 'day'));
                          if (versionReminderDays > days) setVersionReminderDays(null);
                        }
                      }}
                      placeholder="Select date"
                      inputReadOnly
                      disabledDate={(current) => current && current < dayjs().startOf('day')}
                    />
                  </Col>
                  <Col xs={24} md={8}>
                    <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>Renewal Date</Text>
                    <DatePicker
                      style={{ width: '100%' }}
                      value={versionRenewalDate}
                      onChange={setVersionRenewalDate}
                      placeholder={versionExpiryDate ? 'Select date' : 'Pick an Expiry Date first'}
                      inputReadOnly
                      // Hard-disable until an expiry is picked so a stale
                      // renewal value can't sit in the field while the
                      // required expiry is empty.
                      disabled={!versionExpiryDate}
                      disabledDate={(current) => {
                        if (!current) return false;
                        const minDate = versionExpiryDate
                          ? dayjs(versionExpiryDate).add(1, 'day')
                          : dayjs().startOf('day');
                        return current < minDate;
                      }}
                    />
                  </Col>
                  <Col xs={24} md={8}>
                    <Text strong style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>Reminder Days</Text>
                    <Select
                      style={{ width: '100%' }}
                      value={versionReminderDays}
                      onChange={(v) => setVersionReminderDays(v ?? null)}
                      placeholder="Select Reminder Days"
                      allowClear
                      disabled={!versionExpiryDate}
                    >
                      {REMINDER_CHOICES.map((n) => (
                        <Select.Option key={n} value={n} disabled={n > daysUntilExpiry}>
                          {n} days
                        </Select.Option>
                      ))}
                    </Select>
                  </Col>
                </Row>
              </div>
            );
          })()}
        </div>
      </Modal>
      {/* Share Link Modal */}
      <Modal
        title="Generate Share Link"
        open={shareModalOpen}
        onCancel={() => setShareModalOpen(false)}
        footer={null}
        width={480}
      >
        {generatedShareUrl ? (
          <div>
            <Alert
              message="Share link created and copied to clipboard!"
              type="success"
              showIcon
              style={{ marginBottom: 16 }}
            />
            <Input.Search
              value={generatedShareUrl}
              readOnly
              enterButton="Copy"
              onSearch={() => {
                navigator.clipboard.writeText(generatedShareUrl);
                message.success('Link copied to clipboard.');
              }}
            />
            <Button
              type="link"
              style={{ marginTop: 8, padding: 0 }}
              onClick={() => setGeneratedShareUrl('')}
            >
              Generate another link
            </Button>
          </div>
        ) : (
          <Form layout="vertical" onFinish={handleShareLink} initialValues={{ expiryHours: 24, accessLevel: 'view' }}>
            <Form.Item name="accessLevel" label="Access Level">
              <Select>
                <Select.Option value="view">View Only</Select.Option>
                <Select.Option value="download">View & Download</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item name="expiryHours" label="Link Expires In">
              <Select>
                <Select.Option value={1}>1 hour</Select.Option>
                <Select.Option value={6}>6 hours</Select.Option>
                <Select.Option value={24}>24 hours</Select.Option>
                <Select.Option value={72}>3 days</Select.Option>
                <Select.Option value={168}>7 days</Select.Option>
                <Select.Option value={720}>30 days</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item
              name="password"
              label="Password (Optional)"
              tooltip="If set, must meet your organisation's password policy."
              rules={[
                {
                  validator: (_, value) => {
                    if (!value) return Promise.resolve(); // optional
                    if (value.length < 6) {
                      return Promise.reject(new Error('Password must be at least 6 characters.'));
                    }
                    return Promise.resolve();
                  },
                },
              ]}
            >
              <Input.Password placeholder="Set a password for the link" maxLength={50} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Space>
                <Button type="primary" htmlType="submit" loading={shareLoading} icon={<ShareAltOutlined />}>
                  Generate Link
                </Button>
                <Button onClick={() => setShareModalOpen(false)}>Cancel</Button>
              </Space>
            </Form.Item>
          </Form>
        )}
      </Modal>

      {/* Protected in-page viewer — used when print/copy restriction is on.
          Rendered on THIS page so the copy/print protection reaches it. */}
      <Modal
        open={viewer.open}
        title={document?.title || 'Document Preview'}
        onCancel={() => {
          if (viewer.url) URL.revokeObjectURL(viewer.url);
          setViewer({ open: false, url: null, mime: null, text: '', page: 1, totalPages: 1 });
        }}
        footer={null}
        width={860}
        style={{ top: 24 }}
        destroyOnClose
      >
        {(() => {
          const mime = (viewer.mime || '').toLowerCase();
          const isPdf = mime.includes('pdf');
          const isImage = mime.includes('image') || mime.includes('png') || mime.includes('jpeg') || mime.includes('jpg');
          if (isPdf) {
            return (
              <div>
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                  <Button
                    size="small"
                    disabled={viewer.page <= 1}
                    onClick={() => setViewer((v) => ({ ...v, page: Math.max(1, v.page - 1) }))}
                  >
                    Previous
                  </Button>
                  <Text type="secondary">Page {viewer.page} of {viewer.totalPages}</Text>
                  <Button
                    size="small"
                    disabled={viewer.page >= viewer.totalPages}
                    onClick={() => setViewer((v) => ({ ...v, page: Math.min(v.totalPages, v.page + 1) }))}
                  >
                    Next
                  </Button>
                </div>
                <div style={{ maxHeight: '70vh', overflow: 'auto', display: 'flex', justifyContent: 'center' }}>
                  <PdfPreview
                    fileUrl={viewer.url}
                    mimeType={viewer.mime}
                    currentPage={viewer.page}
                    positions={[]}
                    onPositionChange={() => {}}
                    onTotalPagesChange={(n) => setViewer((v) => ({ ...v, totalPages: n || 1 }))}
                  />
                </div>
              </div>
            );
          }
          if (isImage) {
            return (
              <div style={{ textAlign: 'center', maxHeight: '70vh', overflow: 'auto' }}>
                <img src={viewer.url} alt={document?.title || 'Preview'} style={{ maxWidth: '100%' }} draggable={false} />
              </div>
            );
          }
          if (mime.includes('html')) {
            // Sanitized HTML rendered in a fully-locked sandbox: sandbox="" gives
            // no allow-scripts and no allow-same-origin, so scripts can't run and
            // the content is an isolated opaque origin that can't reach the app.
            return (
              <iframe
                title="HTML preview"
                sandbox=""
                srcDoc={viewer.text || ''}
                style={{ width: '100%', height: '70vh', border: '1px solid #f0f0f0', borderRadius: 4, background: '#fff' }}
              />
            );
          }
          // Text / JSON — shown inline (never an iframe, which would re-open the
          // unprotected native viewer).
          return (
            <pre style={{ maxHeight: '70vh', overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13 }}>
              {viewer.text || 'Preview is not available for this file type.'}
            </pre>
          );
        })()}
      </Modal>

      {/* Manage Access Modal — Secure Documents (Phase 2) */}
      <Modal
        title={<Space><LockOutlined style={{ color: '#cf1322' }} />Manage Access{document ? ` — ${document.title}` : ''}</Space>}
        open={accessModalOpen}
        onCancel={() => setAccessModalOpen(false)}
        width={580}
        destroyOnClose
        footer={[
          <Button key="cancel" onClick={() => setAccessModalOpen(false)}>Cancel</Button>,
          <Button key="save" type="primary" loading={accessSaving} disabled={accessLoading} onClick={handleSaveAccess}>
            Save Access
          </Button>,
        ]}
      >
        {accessLoading ? (
          <div style={{ textAlign: 'center', padding: 32 }}><Spin /></div>
        ) : (
          <AccessListEditor
            restricted={docRestricted}
            onRestrictedChange={setDocRestricted}
            entries={accessEntries}
            onEntriesChange={setAccessEntries}
            subjectOptions={accessSubjectOptions}
            restrictLabel="Restrict this document"
            restrictHint="When on, only the people below — plus the uploader and Org Admins / HR — can access it. This overrides the document's folder settings."
          />
        )}
      </Modal>
    </div>
  );
};

export default DocumentDetail;
