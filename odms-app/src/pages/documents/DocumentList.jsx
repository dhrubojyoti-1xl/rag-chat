import { useState, useEffect, useCallback, useRef } from "react";
import {
  Card,
  Table,
  Button,
  Input,
  Tag,
  Space,
  message,
  Row,
  Col,
  Select,
  Typography,
  Tooltip,
  Popconfirm,
  Tree,
  Modal,
  Form,
  Breadcrumb,
  Alert,
  Spin,
  Pagination,
  Upload,
  TreeSelect,
} from "antd";
import {
  PlusOutlined,
  SearchOutlined,
  EyeOutlined,
  DownloadOutlined,
  DeleteOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  UploadOutlined,
  UnorderedListOutlined,
  AppstoreOutlined,
  FolderAddOutlined,
  LockOutlined,
  TeamOutlined,
  BankOutlined,
  FilterFilled,
  EditOutlined,
} from "@ant-design/icons";
import { useNavigate, useSearchParams } from "react-router-dom";
import PageHeader from "../../components/common/PageHeader.jsx";
import DeleteReasonModal from "../../components/common/DeleteReasonModal.jsx";
import documentService from "../../services/document.service.js";
import folderService from "../../services/folder.service.js";
import departmentService from "../../services/department.service.js";
import {
  DOCUMENT_STATUS_COLORS,
  DOCUMENT_VISIBILITY_LABELS,
  DOCUMENT_VISIBILITY_COLORS,
} from "../../utils/constants.js";
import { formatFileSize, downloadBlob, getFileTypeLabel, formatDate, formatDateTime, inputCharCount } from "../../utils/helpers.js";
import { useOrgContextStore } from "../../store/orgContextStore.js";
import { useAuthStore } from "../../store/authStore.js";
import { hasPermission } from "../../utils/permissions.js";
import PermissionButton from "../../components/common/PermissionButton.jsx";
import { getErrorMessage, toastMessages, rules, LIMITS } from "../../utils/validation.js";

const { Text, Title } = Typography;

// Keep in sync with DocumentUpload.jsx — both upload entry points should
// validate the same way so users get immediate feedback on invalid files.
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
  'application/zip',
  'application/x-zip-compressed',
  'text/html',
];
const ALLOWED_FALLBACK_EXTENSIONS = ['.zip', '.html', '.htm'];
const DISALLOWED_EXTENSIONS = ['.gif', '.jfif', '.csv'];
const MAX_UPLOAD_SIZE = 50 * 1024 * 1024; // 50 MB (ordinary documents)
const MAX_UPLOAD_SIZE_ARCHIVE = 100 * 1024 * 1024; // 100 MB (ZIP)

const validateUploadFile = (file) => {
  if (!file) return { ok: false, reason: 'No file selected.' };
  const name = (file.name || '').toLowerCase();
  const badExt = DISALLOWED_EXTENSIONS.find((ext) => name.endsWith(ext));
  if (badExt) {
    return { ok: false, reason: 'This file type is not supported.' };
  }
  const typeOk = ALLOWED_TYPES.includes(file.type)
    || ALLOWED_FALLBACK_EXTENSIONS.some((ext) => name.endsWith(ext));
  if (!typeOk) {
    return { ok: false, reason: 'This file type is not supported.' };
  }
  const isArchive = file.type === 'application/zip' || file.type === 'application/x-zip-compressed' || name.endsWith('.zip');
  const limit = isArchive ? MAX_UPLOAD_SIZE_ARCHIVE : MAX_UPLOAD_SIZE;
  if (file.size > limit) {
    return { ok: false, reason: `File size must be less than ${isArchive ? '100 MB' : '50 MB'}.` };
  }
  return { ok: true };
};

// File type badge config. The LABEL comes from the shared getFileTypeLabel
// helper (PDF, XLSX, DOCX, PNG, JPEG, TXT, PPTX, …) so it matches the document
// detail page; only the colour is decided here per category.
const fileTypeBadge = (fileType) => {
  const label = getFileTypeLabel(fileType);
  if (!fileType) return { label, color: "#8c8c8c", bg: "#f5f5f5" };
  if (fileType.includes("pdf"))
    return { label, color: "#fff", bg: "#ff4d4f" };
  if (fileType.includes("excel") || fileType.includes("sheet"))
    return { label, color: "#fff", bg: "#52c41a" };
  if (fileType.includes("powerpoint") || fileType.includes("presentation"))
    return { label, color: "#fff", bg: "#fa8c16" };
  if (fileType.includes("word") || fileType.includes("wordprocessingml"))
    return { label, color: "#fff", bg: "#1890ff" };
  if (fileType.includes("image"))
    return { label, color: "#fff", bg: "#faad14" };
  if (fileType.includes("text") || fileType.includes("csv"))
    return { label, color: "#fff", bg: "#8c8c8c" };
  return { label, color: "#8c8c8c", bg: "#f5f5f5" };
};

const fileTypeIcon = (fileType) => {
  if (!fileType) return <FileOutlined style={{ color: "#8c8c8c" }} />;
  if (fileType.includes("pdf"))
    return <FilePdfOutlined style={{ color: "#ff4d4f" }} />;
  if (fileType.includes("excel") || fileType.includes("sheet"))
    return <FileExcelOutlined style={{ color: "#52c41a" }} />;
  if (fileType.includes("powerpoint") || fileType.includes("presentation"))
    return <FilePptOutlined style={{ color: "#fa8c16" }} />;
  if (fileType.includes("word") || fileType.includes("wordprocessingml"))
    return <FileWordOutlined style={{ color: "#1890ff" }} />;
  if (fileType.includes("image"))
    return <FileImageOutlined style={{ color: "#faad14" }} />;
  if (fileType.includes("text"))
    return <FileTextOutlined style={{ color: "#8c8c8c" }} />;
  return <FileOutlined style={{ color: "#8c8c8c" }} />;
};

// Status text styles
const statusStyle = (status) => {
  switch (status) {
    case "active":
      return { color: "#52c41a", fontWeight: 600, label: "Active" };
    case "expired":
      return { color: "#ff4d4f", fontWeight: 600, label: "Expired" };
    case "archived":
      return { color: "#d9d9d9", fontWeight: 600, label: "Deleted" };
    default:
      return { color: "#8c8c8c", fontWeight: 500, label: status || "-" };
  }
};

const DocumentList = () => {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({
    current: 1,
    pageSize: 20,
    total: 0,
  });
  // Remembers the user's chosen page size so a filter/sort change that resets
  // to page 1 does NOT also reset the page size back to the default.
  const pageSizeRef = useRef(20);
  const [search, setSearch] = useState("");
  const [filterText, setFilterText] = useState("");
  // Forms & Templates filter: null = all, 'only' = only templates, 'hide' = exclude.
  const [templateFilter, setTemplateFilter] = useState(null);
  const [selectedFolderId, setSelectedFolderId] = useState(null);
  const [folders, setFolders] = useState([]);
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderForm] = Form.useForm();
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameForm] = Form.useForm();
  const [folderBeingRenamed, setFolderBeingRenamed] = useState(null);
  const [renamingFolder, setRenamingFolder] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [viewMode, setViewMode] = useState("list"); // list or grid
  const [sortInfo, setSortInfo] = useState({ field: null, order: null });
  // Id of the row whose delete confirmation is open, so its hover tooltip can
  // be suppressed and not overlap the popconfirm.
  // Controlled Delete — the document pending a reason-required deletion.
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  // Bulk select + delete (archive).
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkLoading, setBulkLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const departmentIdFilter = searchParams.get("departmentId") || "";
  const { selectedOrgId } = useOrgContextStore();
  const { user } = useAuthStore();
  const canCreateFolder = hasPermission(user, "folders:create");
  const canUpdateFolder = hasPermission(user, "folders:update");
  const canDeleteFolder = hasPermission(user, "folders:delete");
  const canCreateDocument = hasPermission(user, "documents:create");
  const canDeleteDocument = hasPermission(user, "documents:delete");

  // Org-level document security settings. `downloadRestriction` blocks
  // non-admins from downloading. Mirror the exact logic used on the
  // Document Detail page so the download action behaves identically here.
  const [securitySettings, setSecuritySettings] = useState({});
  // Download restriction applies to EMPLOYEES only — org admins / super admins
  // always download. (Role is 'org_admin', not 'admin'.)
  const isAdmin = user?.role?.name === "org_admin" || user?.role?.name === "super_admin";
  const canDownload = !securitySettings.downloadRestriction || isAdmin;

  // Fetch folders (all folders for tree building)
  const fetchFolders = useCallback(async () => {
    try {
      const res = await folderService.getAll();
      // API returns { data: { folders: [...] } }
      const raw = res.data?.data;
      const data = raw?.folders || raw?.data || (Array.isArray(raw) ? raw : []);
      setFolders(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Failed to load folders:", error);
      setFolders([]);
    }
  }, [selectedOrgId]);

  // Fetch documents
  const fetchDocuments = useCallback(
    async (page = 1, limit = 20) => {
      setLoading(true);
      try {
        const params = { page, limit };
        if (selectedFolderId) params.folderId = selectedFolderId;
        if (departmentIdFilter) params.departmentId = departmentIdFilter;
        if (templateFilter === 'only') params.isTemplate = true;
        else if (templateFilter === 'hide') params.isTemplate = false;
        if (sortInfo.field) {
          params.sortBy = sortInfo.field;
          params.sortOrder = sortInfo.order === "ascend" ? "asc" : "desc";
        }
        const res = await documentService.getAll(params);
        const data = res.data?.data || res.data;
        setDocuments(data.data || []);
        const effectivePageSize = data.pagination?.limit || limit;
        pageSizeRef.current = effectivePageSize; // remember user's choice
        setPagination({
          current: data.pagination?.page || page,
          pageSize: effectivePageSize,
          total: data.pagination?.total || 0,
        });
      } catch (error) {
        message.error("Unable to load documents. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [selectedFolderId, departmentIdFilter, templateFilter, selectedOrgId, sortInfo],
  );

  const fetchDepartments = useCallback(async () => {
    try {
      const res = await departmentService.getAll();
      const data = res.data?.data || res.data || [];
      setDepartments(Array.isArray(data) ? data : []);
    } catch {
      setDepartments([]);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    fetchFolders();
    fetchDepartments();
  }, [fetchFolders, fetchDepartments]);

  useEffect(() => {
    // When filters/sort/folder/org change we reset to page 1 — but preserve
    // the page size the user picked instead of defaulting back to 20.
    fetchDocuments(1, pageSizeRef.current);
  }, [fetchDocuments]);

  // Load org document-security settings once so we can mirror the download
  // restriction behaviour from the Document Detail page.
  useEffect(() => {
    documentService
      .getSecuritySettings()
      .then((res) => {
        setSecuritySettings(res.data?.data || {});
      })
      .catch(() => {
        // If settings can't be loaded, fail open (no extra restriction) —
        // the backend still enforces the rule on the actual download call.
        setSecuritySettings({});
      });
  }, [selectedOrgId]);

  const handleDownload = async (id, title, fileType) => {
    // Guard: if downloads are restricted for this user, show the same clear
    // message instead of letting the request fail with a generic error.
    if (!canDownload) {
      message.warning("Downloads are restricted by your organisation.");
      return;
    }
    try {
      const res = await documentService.download(id);
      downloadBlob(res, title, fileType);
    } catch (error) {
      message.error("Unable to download document. Please try again.");
    }
  };

  const handleDelete = async (reason) => {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    try {
      await documentService.delete(deleteTarget.id, reason);
      message.success(toastMessages.documentDeleted);
      setDeleteTarget(null);
      fetchDocuments(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to archive document"));
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleBulkDelete = async (reason) => {
    if (!selectedRowKeys.length) return;
    setBulkLoading(true);
    try {
      const res = await documentService.bulkDelete(selectedRowKeys, reason);
      message.success(res.data?.message || "Documents deleted successfully");
      setBulkDeleteOpen(false);
      setSelectedRowKeys([]);
      fetchDocuments(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to delete documents"));
    } finally {
      setBulkLoading(false);
    }
  };

  // Build folder tree for TreeSelect (parent folder picker)
  const buildFolderTreeSelect = (folderList) => {
    const folderMap = {};
    const tree = [];
    folderList.forEach((f) => {
      folderMap[f.id] = { value: f.id, title: f.name, children: [] };
    });
    folderList.forEach((f) => {
      if (f.parentId && folderMap[f.parentId]) {
        folderMap[f.parentId].children.push(folderMap[f.id]);
      } else {
        tree.push(folderMap[f.id]);
      }
    });
    return tree;
  };

  const startRenameFolder = (folder) => {
    setFolderBeingRenamed(folder);
    renameForm.setFieldsValue({ name: folder.name });
    setRenameModalOpen(true);
  };

  const handleRenameFolder = async (values) => {
    if (!folderBeingRenamed) return;
    setRenamingFolder(true);
    try {
      await folderService.update(folderBeingRenamed.id, { name: values.name.trim() });
      message.success(toastMessages.folderUpdated || "Folder renamed successfully.");
      setRenameModalOpen(false);
      setFolderBeingRenamed(null);
      renameForm.resetFields();
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to rename folder."));
    } finally {
      setRenamingFolder(false);
    }
  };

  const handleDeleteFolder = async (folderId) => {
    try {
      await folderService.delete(folderId);
      message.success(toastMessages.folderDeleted || "Folder deleted successfully.");
      // If the deleted folder was selected, clear selection
      if (selectedFolderId === folderId) {
        setSelectedFolderId(null);
      }
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to delete folder."));
    }
  };

  const handleCreateFolder = async (values) => {
    setCreatingFolder(true);
    try {
      const data = { name: values.name.trim() };
      // The Parent Folder field is the source of truth. It's pre-filled with the
      // currently selected folder (so "New Folder" inside a folder still nests
      // there by default), but the user can change it or clear it to create at
      // the root. Empty ⇒ root.
      if (values.parentId) data.parentId = values.parentId;
      if (values.departmentId) data.departmentId = values.departmentId;
      await folderService.create(data);
      message.success(toastMessages.folderCreated);
      setFolderModalOpen(false);
      folderForm.resetFields();
      fetchFolders();
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to create folder"));
    } finally {
      setCreatingFolder(false);
    }
  };

  // Build folder tree data
  const buildFolderTree = (folderList) => {
    const folderMap = {};
    const tree = [];

    folderList.forEach((f) => {
      folderMap[f.id] = {
        key: f.id,
        title: (
          <span
            style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, width: "100%" }}
          >
            <span
              title={f.name}
              style={{
                flex: "1 1 auto",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {f.name}
            </span>
            {/* Rename icon — always rendered so users discover the affordance.
                Greyed + tooltip-explained when the role lacks the permission,
                so the missing capability doesn't look like a missing feature. */}
            <Tooltip
              title={
                canUpdateFolder
                  ? "Rename folder"
                  : "You don't have permission to rename folders. Ask your organisation admin to grant the Folders → Update permission under Administration → Roles."
              }
            >
              <EditOutlined
                style={{
                  color: canUpdateFolder ? "#1890ff" : "#bfbfbf",
                  fontSize: 12,
                  flexShrink: 0,
                  cursor: canUpdateFolder ? "pointer" : "not-allowed",
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!canUpdateFolder) return;
                  startRenameFolder(f);
                }}
              />
            </Tooltip>
            {/* Same pattern for Delete. Wrap in Popconfirm only when allowed,
                otherwise it would open on click of a disabled icon. */}
            {canDeleteFolder ? (
              <Popconfirm
                title="Delete this folder?"
                description="Documents inside this folder will not be deleted, but they will become uncategorised."
                okText="Delete"
                okButtonProps={{ danger: true }}
                cancelText="Cancel"
                onConfirm={(e) => {
                  e?.stopPropagation();
                  handleDeleteFolder(f.id);
                }}
                onCancel={(e) => e?.stopPropagation()}
              >
                <Tooltip title="Delete folder">
                  <DeleteOutlined
                    style={{ color: "#ff4d4f", fontSize: 12, flexShrink: 0, cursor: "pointer" }}
                    onClick={(e) => e.stopPropagation()}
                  />
                </Tooltip>
              </Popconfirm>
            ) : (
              <Tooltip title="You don't have permission to delete folders. Ask your organisation admin to grant the Folders → Delete permission under Administration → Roles.">
                <DeleteOutlined
                  style={{ color: "#bfbfbf", fontSize: 12, flexShrink: 0, cursor: "not-allowed" }}
                  onClick={(e) => e.stopPropagation()}
                />
              </Tooltip>
            )}
          </span>
        ),
        icon: <FolderOutlined style={{ color: "#faad14" }} />,
        children: [],
      };
    });

    folderList.forEach((f) => {
      if (f.parentId && folderMap[f.parentId]) {
        folderMap[f.parentId].children.push(folderMap[f.id]);
      } else {
        tree.push(folderMap[f.id]);
      }
    });

    return tree;
  };

  const folderTreeData = [
    {
      key: "all",
      title: (
        <Text
          strong
          style={{ color: selectedFolderId === null ? "#1890ff" : undefined }}
        >
          All Documents
        </Text>
      ),
      icon: (
        <HomeOutlined
          style={{ color: selectedFolderId === null ? "#1890ff" : "#52c41a" }}
        />
      ),
    },
    ...buildFolderTree(folders),
  ];

  // Build full folder path for breadcrumb (walks up parent chain)
  const getFolderPath = (folderId) => {
    const path = [];
    let currentId = folderId;
    while (currentId) {
      const folder = folders.find((f) => f.id === currentId);
      if (!folder) break;
      path.unshift(folder);
      currentId = folder.parentId || null;
    }
    return path;
  };

  const folderPath = selectedFolderId ? getFolderPath(selectedFolderId) : [];
  const currentFolderName = selectedFolderId
    ? folders.find((f) => f.id === selectedFolderId)?.name || "Folder"
    : "All Documents";

  // Search box matches the document NAME only. Folder / type / category /
  // visibility / status each have their own dedicated column filter, so
  // searching those here too would duplicate the filters — the two concerns are
  // kept separate (search = find by name, column filters = narrow by attribute).
  const filteredDocuments = filterText
    ? documents.filter((doc) =>
        (doc.title || "").toLowerCase().includes(filterText.toLowerCase()),
      )
    : documents;

  // Dynamic column-filter options built from the documents actually present.
  const typeFilters = Array.from(
    new Set(documents.map((d) => fileTypeBadge(d.fileType).label)),
  ).sort().map((label) => ({ text: label, value: label }));
  const categoryFilters = Array.from(
    new Set(documents.map((d) => d.category?.name).filter(Boolean)),
  ).sort().map((name) => ({ text: name, value: name }));
  const folderFilters = Array.from(
    new Set(documents.map((d) => d.folder?.name || "Unfiled")),
  ).sort().map((name) => ({ text: name, value: name }));

  // Table columns matching reference design
  const columns = [
    {
      title: "Sr. No.",
      key: "srNo",
      width: 60,
      align: "center",
      render: (_, __, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: "Document Name",
      key: "name",
      dataIndex: "title",
      width: 220,
      // showTitle:false suppresses the Table's native `title` tooltip so it
      // doesn't duplicate the explicit <Tooltip> below.
      ellipsis: { showTitle: false },
      sorter: true,
      // <Text ellipsis={{ tooltip }}> only fires when the text is actually
      // truncated — short names that fit the 220 px column never triggered
      // the tooltip while long ones did, which read as "inconsistent". Wrap
      // in an unconditional <Tooltip> so every document name shows its full
      // title on hover, and keep an inner CSS truncation for the visual.
      render: (_, record) => (
        <Space style={{ maxWidth: "100%", overflow: "hidden" }}>
          <span style={{ flexShrink: 0 }}>{fileTypeIcon(record.fileType)}</span>
          <Tooltip
            title={record.title}
            placement="topLeft"
            mouseEnterDelay={0.2}
            // Cap the tooltip's own width so ultra-long titles wrap inside
            // the bubble instead of stretching it beyond the viewport (which
            // was tripping AntD's collision-detection and dumping the
            // tooltip near the top-right of the page instead of beside the
            // row).
            overlayStyle={{ maxWidth: 420 }}
            overlayInnerStyle={{
              wordBreak: "break-word",
              whiteSpace: "normal",
            }}
            // Anchor the popup to the cell instead of `document.body`.
            // Stable positioning even when the row scrolls or the trigger
            // has a narrow overflow-clipped bounding box.
            getPopupContainer={(trigger) => trigger.parentElement}
          >
            <Text
              strong
              style={{
                cursor: "pointer",
                color: "#262626",
                display: "block",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              onClick={() => navigate(`/documents/${record.id}`)}
            >
              {record.title}
            </Text>
          </Tooltip>
          {record.isRestricted && (
            <Tooltip title="Restricted — access limited to specific users/roles">
              <LockOutlined style={{ color: "#cf1322", flexShrink: 0 }} />
            </Tooltip>
          )}
          {record.isTemplate && (
            <Tooltip title="Form / Template — listed under Forms & Templates">
              <Tag color="geekblue" style={{ marginInlineStart: 4, flexShrink: 0 }}>Template</Tag>
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: "Folder",
      key: "folder",
      width: 95,
      // showTitle:false — same de-duplication as the Document Name column.
      ellipsis: { showTitle: false },
      filters: folderFilters,
      filterSearch: true,
      filterIcon: (filtered) => (
        <Tooltip title="Filter by folder">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) => (record.folder?.name || "Unfiled") === value,
      render: (_, record) => (
        <Text
          type="secondary"
          ellipsis={{ tooltip: record.folder?.name || "Unfiled" }}
        >
          {record.folder?.name || "Unfiled"}
        </Text>
      ),
    },
    {
      title: "Type",
      key: "type",
      width: 85,
      align: "center",
      filters: typeFilters,
      filterIcon: (filtered) => (
        <Tooltip title="Filter by type">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) => fileTypeBadge(record.fileType).label === value,
      render: (_, record) => {
        const badge = fileTypeBadge(record.fileType);
        return (
          <span
            style={{
              background: badge.bg,
              color: badge.color,
              padding: "2px 8px",
              borderRadius: 4,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: 0.5,
            }}
          >
            {badge.label}
          </span>
        );
      },
    },
    {
      title: "Size",
      dataIndex: "fileSize",
      key: "size",
      width: 90,
      sorter: true,
      // Size-range filter so the column behaves like every other filterable
      // column (Folder, Type, Status, Category, Visibility). Previously
      // Size had only sort, so clicking the header just re-arranged rows —
      // the tester wanted a filter option too. Sort still works via the
      // caret; the funnel icon now opens these buckets.
      filters: [
        { text: "< 1 MB", value: "lt1" },
        { text: "1 – 10 MB", value: "1to10" },
        { text: "10 – 50 MB", value: "10to50" },
        { text: "> 50 MB", value: "gt50" },
      ],
      filterIcon: (filtered) => (
        <Tooltip title="Filter by size">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) => {
        const mb = (Number(record.fileSize) || 0) / (1024 * 1024);
        switch (value) {
          case "lt1": return mb < 1;
          case "1to10": return mb >= 1 && mb < 10;
          case "10to50": return mb >= 10 && mb < 50;
          case "gt50": return mb >= 50;
          default: return true;
        }
      },
      render: (size) => <Text type="secondary">{formatFileSize(size)}</Text>,
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 105,
      filters: [
        { text: "Active", value: "active" },
        { text: "Expired", value: "expired" },
        // { text: 'Archived', value: 'archived' },
      ],
      filterIcon: (filtered) => (
        <Tooltip title="Filter by status">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) => record.status === value,
      render: (status) => {
        const style = statusStyle(status);
        return (
          <Text
            style={{
              color: style.color,
              fontWeight: style.fontWeight,
              whiteSpace: "nowrap",
            }}
          >
            {style.label}
          </Text>
        );
      },
    },
    {
      title: "Expiry Date",
      dataIndex: "expiryDate",
      key: "expiry",
      width: 130,
      sorter: true,
      // Documents without an expiry date never expire → show "-" (same neutral
      // fallback the Created/Modified columns use). Otherwise the stored end-of-
      // day expiry is formatted with the app's standard date format.
      render: (date) => (
        <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
          {date ? formatDate(date) : "-"}
        </Text>
      ),
    },
    {
      title: "Category",
      dataIndex: "category",
      key: "category",
      width: 130,
      filters: categoryFilters,
      filterSearch: true,
      filterIcon: (filtered) => (
        <Tooltip title="Filter by category">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) => record.category?.name === value,
      render: (category) => (
        <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
          {category?.name || "-"}
        </Text>
      ),
    },
    {
      title: "Visibility",
      dataIndex: "visibility",
      key: "visibility",
      width: 140,
      filters: [
        { text: "Organisation", value: "organization" },
        { text: "Department", value: "department" },
        { text: "Private", value: "private" },
      ],
      filterIcon: (filtered) => (
        <Tooltip title="Filter by visibility">
          <FilterFilled style={{ color: filtered ? "#1890ff" : undefined }} />
        </Tooltip>
      ),
      onFilter: (value, record) =>
        (record.visibility || "organization") === value,
      render: (visibility) => {
        const v = visibility || "organization";
        const iconMap = {
          private: <LockOutlined />,
          department: <TeamOutlined />,
          organization: <BankOutlined />,
        };
        return (
          <Tag
            icon={iconMap[v]}
            color={DOCUMENT_VISIBILITY_COLORS[v] || "default"}
            style={{ borderRadius: 4, margin: 0 }}
          >
            {DOCUMENT_VISIBILITY_LABELS[v] || v}
          </Tag>
        );
      },
    },
    {
      title: "Created At",
      dataIndex: "createdAt",
      key: "created",
      width: 170,
      sorter: true,
      // Show date + time so a same-day modification is distinguishable from the
      // creation in the Modified At column (bug 0017101).
      render: (date) => (
        <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
          {date ? formatDateTime(date) : "-"}
        </Text>
      ),
    },
    {
      title: "Modified At",
      dataIndex: "updatedAt",
      key: "modified",
      width: 170,
      sorter: true,
      // A freshly created document has updatedAt === createdAt (Prisma stamps
      // both at the same instant), so show "-" until it is actually modified
      // (bug 0017101). The 1s tolerance absorbs any sub-second difference set
      // at insert time. Show date + time so a same-day edit reads differently
      // from the Created At value instead of looking identical.
      render: (date, record) => {
        const modified =
          date && record?.createdAt &&
          new Date(date).getTime() - new Date(record.createdAt).getTime() > 1000;
        return (
          <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
            {modified ? formatDateTime(date) : "-"}
          </Text>
        );
      },
    },
    {
      title: "Actions",
      key: "actions",
      width: 120,
      align: "center",
      fixed: "right",
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="View">
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined style={{ color: "#1890ff" }} />}
              onClick={() => navigate(`/documents/${record.id}`)}
            />
          </Tooltip>
          <Tooltip
            title={
              canDownload
                ? "Download Latest Version"
                : "Downloads are restricted by your organisation"
            }
          >
            <Button
              type="text"
              size="small"
              disabled={!canDownload}
              icon={
                <DownloadOutlined
                  style={{ color: canDownload ? "#52c41a" : undefined }}
                />
              }
              onClick={() => handleDownload(record.id, record.title, record.fileType)}
            />
          </Tooltip>
          {record.status !== "archived" &&
            (canDeleteDocument ? (
              <Tooltip title="Delete">
                <Button
                  type="text"
                  size="small"
                  icon={<DeleteOutlined style={{ color: "#ff4d4f" }} />}
                  onClick={() => setDeleteTarget({ id: record.id, title: record.title })}
                />
              </Tooltip>
            ) : (
              <Tooltip title="You don't have permission to delete documents.">
                <Button
                  type="text"
                  size="small"
                  disabled
                  icon={<DeleteOutlined />}
                />
              </Tooltip>
            ))}
        </Space>
      ),
    },
  ];

  return (
    <div>
      {/* Controlled Delete — reason required before archiving. */}
      <DeleteReasonModal
        open={!!deleteTarget}
        title="Delete Document"
        itemName={deleteTarget?.title}
        loading={deleteLoading}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
      {/* Bulk archive — one shared reason for all selected documents. */}
      <DeleteReasonModal
        open={bulkDeleteOpen}
        title={`Delete ${selectedRowKeys.length} document${selectedRowKeys.length === 1 ? "" : "s"}`}
        itemName={`${selectedRowKeys.length} selected document${selectedRowKeys.length === 1 ? "" : "s"}`}
        loading={bulkLoading}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={handleBulkDelete}
      />
      {/* Page Header */}
      <PageHeader
        title="Document Storage & Organisation"
        breadcrumbs={[
          // "Documents" is a section label — no `link` because clicking it
          // on this page (which is already /documents) navigated nowhere,
          // making the pointer cursor feel broken. Matches the pattern
          // used by every other section header (Administration, Reports,
          // Super Admin — all label-only, not links).
          { label: "Documents" },
          { label: "All Documents" },
        ]}
        extra={
          <>
            <PermissionButton
              allowed={canCreateFolder}
              deniedTooltip="You don't have permission to create folders."
              icon={<FolderAddOutlined />}
              onClick={() => setFolderModalOpen(true)}
              style={{ borderRadius: 6 }}
            >
              New Folder
            </PermissionButton>
            <PermissionButton
              allowed={canCreateDocument}
              deniedTooltip="You don't have permission to upload documents."
              type="primary"
              icon={<UploadOutlined />}
              onClick={() => navigate("/documents/upload")}
              style={{ borderRadius: 6 }}
            >
              Upload
            </PermissionButton>
          </>
        }
      />

      <Row gutter={16}>
        {/* Left Sidebar - Folder Tree */}
        <Col xs={24} md={7} lg={5}>
          <Card
            bodyStyle={{ padding: "12px 8px" }}
            style={{ borderRadius: 10, minHeight: 500, overflow: "hidden" }}
          >
            <Text
              strong
              style={{
                fontSize: 14,
                padding: "0 8px",
                display: "block",
                marginBottom: 8,
              }}
            >
              Folders
            </Text>
            <Tree
              className="folder-tree"
              treeData={folderTreeData}
              selectedKeys={[selectedFolderId || "all"]}
              // Single handler. AntD fires onSelect with `keys=[]` when the
              // user re-clicks the currently selected node (default
              // deselect-on-second-click). Ignoring the empty case keeps
              // the user on the same folder — which is what they expect —
              // instead of bouncing them back to All Documents.
              onSelect={(keys) => {
                if (!keys || keys.length === 0) return;
                const key = keys[0];
                const next = key === "all" ? null : key;
                if (next !== selectedFolderId) setSelectedFolderId(next);
              }}
              showIcon
              defaultExpandAll
              blockNode
              style={{ background: "transparent" }}
            />
          </Card>
        </Col>

        {/* Right Content */}
        <Col xs={24} md={17} lg={19}>
          {/* Breadcrumb & Controls */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 600 }}>Folder Path:</span>
              <Breadcrumb
                items={[
                  {
                    title:
                      folderPath.length > 0 ? (
                        <span
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedFolderId(null)}
                        >
                          All Documents
                        </span>
                      ) : (
                        <span>All Documents</span>
                      ),
                  },
                  ...folderPath.map((folder, index) => ({
                    title:
                      index < folderPath.length - 1 ? (
                        <span
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedFolderId(folder.id)}
                        >
                          {folder.name}
                        </span>
                      ) : (
                        folder.name
                      ),
                  })),
                ]}
              />
            </div>
            <Space>
              <Tooltip title="Show or hide Forms & Templates">
                <Select
                  value={templateFilter || 'all'}
                  onChange={(v) => setTemplateFilter(v === 'all' ? null : v)}
                  style={{ width: 160 }}
                  options={[
                    { label: 'All documents', value: 'all' },
                    { label: 'Only templates', value: 'only' },
                    { label: 'Hide templates', value: 'hide' },
                  ]}
                />
              </Tooltip>
              <Input
                placeholder="Search by document name..."
                prefix={<SearchOutlined style={{ color: "#bfbfbf" }} />}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                style={{ width: 200, borderRadius: 6 }}
                allowClear
              />
              <Tooltip title="List View">
                <Button
                  type={viewMode === "list" ? "primary" : "default"}
                  icon={<UnorderedListOutlined />}
                  onClick={() => setViewMode("list")}
                  style={{ borderRadius: "6px 0 0 6px" }}
                />
              </Tooltip>
              <Tooltip title="Grid View">
                <Button
                  type={viewMode === "grid" ? "primary" : "default"}
                  icon={<AppstoreOutlined />}
                  onClick={() => setViewMode("grid")}
                  style={{ borderRadius: "0 6px 6px 0", marginLeft: -1 }}
                />
              </Tooltip>
            </Space>
          </div>

          {/* Upload Strip — opens file browser, then navigates to Upload page.
              Hidden when the user lacks document-create permission (the gated
              Upload button in the header still shows the disabled state). */}
          {canCreateDocument && (
          <Upload
            beforeUpload={(file) => {
              // Validate immediately so users don't reach the upload page with
              // an unsupported file and only see the error at submit time.
              const check = validateUploadFile(file);
              if (!check.ok) {
                message.error(check.reason);
                return Upload.LIST_IGNORE;
              }
              navigate("/documents/upload", { state: { file } });
              return false;
            }}
            showUploadList={false}
            maxCount={1}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt"
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                padding: "8px 16px",
                marginBottom: 14,
                border: "1.5px dashed #d9d9d9",
                borderRadius: 8,
                background: "#fafafa",
                cursor: "pointer",
                transition: "all 0.2s",
                maxWidth: 320,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "#52c41a";
                e.currentTarget.style.background = "#f6ffed";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = "#d9d9d9";
                e.currentTarget.style.background = "#fafafa";
              }}
            >
              <UploadOutlined style={{ fontSize: 14, color: "#52c41a" }} />
              <span style={{ color: "#8c8c8c", fontSize: 13 }}>
                Drop files here or{" "}
                <span style={{ color: "#1890ff", fontWeight: 600 }}>
                  browse
                </span>
              </span>
            </div>
          </Upload>
          )}

          {/* Department filter banner */}
          {departmentIdFilter && (
            <Alert
              type="info"
              showIcon
              closable
              onClose={() => setSearchParams({})}
              message={`Showing documents filtered by department`}
              style={{ marginBottom: 14, borderRadius: 8 }}
            />
          )}

          {/* Document Table / Grid */}
          {viewMode === "list" ? (
            <Card
              bodyStyle={{ padding: 0 }}
              style={{ borderRadius: 10, overflow: "hidden" }}
            >
              <div
                style={{
                  padding: "16px 20px 8px",
                  borderBottom: "1px solid #f0f0f0",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <Text strong style={{ fontSize: 15 }}>
                  {currentFolderName}
                </Text>
                {/* Bulk action bar — appears once one or more rows are ticked. */}
                {selectedRowKeys.length > 0 && (
                  <Space size={8}>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {selectedRowKeys.length} selected
                    </Text>
                    <Button size="small" onClick={() => setSelectedRowKeys([])}>
                      Clear
                    </Button>
                    <Button
                      danger
                      type="primary"
                      size="small"
                      icon={<DeleteOutlined />}
                      onClick={() => setBulkDeleteOpen(true)}
                    >
                      Delete selected
                    </Button>
                  </Space>
                )}
              </div>
              <Table
                columns={columns}
                dataSource={filteredDocuments}
                rowKey="id"
                loading={loading}
                {...(canDeleteDocument
                  ? {
                      rowSelection: {
                        selectedRowKeys,
                        onChange: (keys) => setSelectedRowKeys(keys),
                        // Archived rows can't be archived again — only offer
                        // selection on non-archived documents.
                        getCheckboxProps: (record) => ({
                          disabled: record.status === "archived",
                        }),
                      },
                    }
                  : {})}
                showSorterTooltip={{ target: 'sorter-icon' }}
                // Contextual empty-state. Without this, an empty folder
                // shows the generic AntD "No data" — testers can't tell
                // whether their click selected the folder or not.
                locale={{
                  emptyText: loading
                    ? ' '
                    : filterText
                      ? `No documents match "${filterText.length > 40 ? `${filterText.slice(0, 40)}…` : filterText}".`
                      : selectedFolderId
                        ? `No documents in "${currentFolderName}" yet.`
                        : 'No documents yet.',
                }}
                pagination={{
                  ...pagination,
                  // When a client-side search filter is active, the backend
                  // total is meaningless — the table is rendering only the
                  // local matches. Reflect the filtered count so "Total N
                  // documents" matches what the user actually sees.
                  total: filterText ? filteredDocuments.length : pagination.total,
                  showSizeChanger: { showSearch: false },
                  showTotal: (total) => `Total ${total} documents`,
                  style: { padding: "0 16px" },
                }}
                onChange={(pag, _filters, sorter) => {
                  const fieldMap = {
                    title: "title",
                    fileSize: "fileSize",
                    visibility: "visibility",
                    createdAt: "createdAt",
                    updatedAt: "updatedAt",
                    expiryDate: "expiryDate",
                  };
                  const newField = sorter.order
                    ? (fieldMap[sorter.field] || sorter.field)
                    : null;
                  const newOrder = sorter.order || null;
                  // Only update sortInfo when the sort ACTUALLY changed. Setting
                  // it on every onChange (incl. pagination-only changes) created
                  // a new object each time → recreated the fetchDocuments
                  // callback → re-fired the reset effect → page/size snapped
                  // back to defaults, making page 2 vanish.
                  if (newField !== sortInfo.field || newOrder !== sortInfo.order) {
                    setSortInfo({ field: newField, order: newOrder });
                    // sort changed → effect will refetch page 1; nothing else to do
                  } else {
                    fetchDocuments(pag.current, pag.pageSize);
                  }
                }}
                scroll={{ x: 1370 }}
                size="middle"
                style={{ fontSize: 13 }}
              />
            </Card>
          ) : (
            <div>
              <div style={{ padding: "16px 0 8px" }}>
                <Text strong style={{ fontSize: 15 }}>
                  {currentFolderName}
                </Text>
              </div>
              <Spin spinning={loading}>
                {filteredDocuments.length === 0 ? (
                  <Card
                    style={{
                      borderRadius: 10,
                      textAlign: "center",
                      padding: 40,
                    }}
                  >
                    <FileOutlined style={{ fontSize: 48, color: "#d9d9d9" }} />
                    <div style={{ marginTop: 12, color: "#8c8c8c" }}>
                      {filterText
                        ? `No documents match "${filterText.length > 40 ? `${filterText.slice(0, 40)}…` : filterText}".`
                        : "No documents found."}
                    </div>
                  </Card>
                ) : (
                  <>
                    {/* Grid view must render the SAME filtered set as list view —
                        using the raw `documents` here ignored the search box. */}
                    <Row gutter={[16, 16]}>
                      {filteredDocuments.map((doc) => {
                        const badge = fileTypeBadge(doc.fileType);
                        const style = statusStyle(doc.status);
                        const v = doc.visibility || "organization";
                        const iconMap = {
                          private: <LockOutlined />,
                          department: <TeamOutlined />,
                          organization: <BankOutlined />,
                        };
                        return (
                          <Col xs={24} sm={12} md={8} lg={6} key={doc.id}>
                            <Card
                              hoverable
                              style={{ borderRadius: 10, overflow: "hidden" }}
                              bodyStyle={{ padding: 16 }}
                              onClick={() => navigate(`/documents/${doc.id}`)}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 10,
                                  marginBottom: 12,
                                }}
                              >
                                <div style={{ fontSize: 28, lineHeight: 1 }}>
                                  {fileTypeIcon(doc.fileType)}
                                </div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <Text
                                    strong
                                    ellipsis={{ tooltip: doc.title }}
                                    style={{ display: "block", fontSize: 14 }}
                                  >
                                    {doc.title}
                                  </Text>
                                  <Text
                                    type="secondary"
                                    style={{ fontSize: 12 }}
                                  >
                                    {doc.folder?.name || "Unfiled"}
                                  </Text>
                                </div>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  marginBottom: 8,
                                }}
                              >
                                <span
                                  style={{
                                    background: badge.bg,
                                    color: badge.color,
                                    padding: "2px 8px",
                                    borderRadius: 4,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    letterSpacing: 0.5,
                                  }}
                                >
                                  {badge.label}
                                </span>
                                <Text type="secondary" style={{ fontSize: 12 }}>
                                  {formatFileSize(doc.fileSize)}
                                </Text>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  marginBottom: 8,
                                }}
                              >
                                <Text
                                  style={{
                                    color: style.color,
                                    fontWeight: style.fontWeight,
                                    fontSize: 12,
                                  }}
                                >
                                  {style.label}
                                </Text>
                                <Tag
                                  icon={iconMap[v]}
                                  color={
                                    DOCUMENT_VISIBILITY_COLORS[v] || "default"
                                  }
                                  style={{
                                    borderRadius: 4,
                                    margin: 0,
                                    fontSize: 11,
                                  }}
                                >
                                  {DOCUMENT_VISIBILITY_LABELS[v] || v}
                                </Tag>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  borderTop: "1px solid #f0f0f0",
                                  paddingTop: 8,
                                }}
                              >
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                  {/* "-" until actually modified (bug 0017101) —
                                      matches the table's Modified At column. */}
                                  {doc.updatedAt && doc.createdAt &&
                                  new Date(doc.updatedAt).getTime() - new Date(doc.createdAt).getTime() > 1000
                                    ? formatDateTime(doc.updatedAt)
                                    : "-"}
                                </Text>

                                <Space
                                  size="small"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {doc.status !== "archived" &&
                                    (canDeleteDocument ? (
                                      <Tooltip title="Delete">
                                        <Button
                                          type="text"
                                          size="small"
                                          icon={
                                            <DeleteOutlined
                                              style={{ color: "#ff4d4f" }}
                                            />
                                          }
                                          onClick={() => setDeleteTarget({ id: doc.id, title: doc.title })}
                                        />
                                      </Tooltip>
                                    ) : (
                                      <Tooltip title="You don't have permission to delete documents.">
                                        <Button
                                          type="text"
                                          size="small"
                                          disabled
                                          icon={<DeleteOutlined />}
                                        />
                                      </Tooltip>
                                    ))}
                                </Space>
                              </div>
                            </Card>
                          </Col>
                        );
                      })}
                    </Row>
                    <div style={{ textAlign: "right", marginTop: 16 }}>
                      <Pagination
                        {...pagination}
                        total={filterText ? filteredDocuments.length : pagination.total}
                        showSizeChanger={{ showSearch: false }}
                        showTotal={(total) => `Total ${total} documents`}
                        onChange={(page, pageSize) =>
                          fetchDocuments(page, pageSize)
                        }
                      />
                    </div>
                  </>
                )}
              </Spin>
            </div>
          )}
        </Col>
      </Row>

      {/* New Folder Modal */}
      <Modal
        title="Create New Folder"
        open={folderModalOpen}
        onCancel={() => {
          setFolderModalOpen(false);
          folderForm.resetFields();
        }}
        onOk={() => folderForm.submit()}
        confirmLoading={creatingFolder}
        okText="Create Folder"
        cancelButtonProps={{ danger: true }}
      >
        <Form
          form={folderForm}
          layout="vertical"
          onFinish={handleCreateFolder}
          initialValues={{ parentId: selectedFolderId || undefined }}
        >
          <Form.Item
            name="name"
            label="Folder Name"
            rules={rules.folderName()} validateFirst
          >
            {/* Submit on Enter — the "Create Folder" button is the Modal's OK
                button (outside this <form>), so without this, pressing Enter in
                the name field did nothing here, unlike the Folders page. */}
            <Input
              placeholder="Enter Folder Name"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
              onPressEnter={() => folderForm.submit()}
            />
          </Form.Item>

          {/* Parent Folder + Department — kept consistent with the Administration
              → Folders create form (bug 0005632). Parent is pre-filled with the
              currently selected folder; clear it to create at the root. */}
          <Form.Item name="parentId" label="Parent Folder (Optional)">
            <Select
              placeholder="Select parent folder (root if empty)"
              allowClear
              showSearch
              optionFilterProp="label"
              options={folders.map((f) => ({
                value: f.id,
                label: f.parentId ? `  ${f.name}` : f.name,
              }))}
            />
          </Form.Item>

          {departments.length > 0 && (
            <Form.Item name="departmentId" label="Department (Optional)">
              <Select
                placeholder="Assign to department"
                allowClear
                showSearch
                optionFilterProp="children"
                filterOption={(input, option) =>
                  (option?.children || '').toLowerCase().includes(input.toLowerCase())
                }
              >
                {departments.map((d) => (
                  <Select.Option key={d.id} value={d.id}>{d.name}</Select.Option>
                ))}
              </Select>
            </Form.Item>
          )}
        </Form>
      </Modal>

      {/* Rename Folder Modal */}
      <Modal
        title="Rename Folder"
        open={renameModalOpen}
        onCancel={() => {
          setRenameModalOpen(false);
          setFolderBeingRenamed(null);
          renameForm.resetFields();
        }}
        onOk={() => renameForm.submit()}
        confirmLoading={renamingFolder}
        okText="Save"
        cancelButtonProps={{ danger: true }}
      >
        <Form form={renameForm} layout="vertical" onFinish={handleRenameFolder}>
          <Form.Item
            name="name"
            label="Folder Name"
            rules={rules.folderName()} validateFirst
          >
            {/* Submit on Enter (Save button is the Modal's OK, outside the form). */}
            <Input
              placeholder="Enter Folder Name"
              maxLength={LIMITS.CATEGORY_NAME_MAX}
              showCount={inputCharCount}
              onPressEnter={() => renameForm.submit()}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default DocumentList;
