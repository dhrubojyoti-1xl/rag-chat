import { useState, useEffect, useCallback } from "react";
import {
  Card, Table, Button, Modal, Form, Input, Tag, Space, message,
  Popconfirm, Typography, Row, Col, Select, Tooltip, Drawer, Tabs,
  Descriptions, Badge, Statistic, Divider, Alert, Empty,
} from "antd";
import {
  PlusOutlined, SearchOutlined, ReloadOutlined, StopOutlined, ClearOutlined,
  CheckCircleOutlined, EyeOutlined, DeleteOutlined, KeyOutlined,
  TeamOutlined, FileOutlined, InfoCircleOutlined, LockOutlined,
  ApartmentOutlined, FolderOutlined, UserSwitchOutlined,
} from "@ant-design/icons";
import PageHeader from "../../components/common/PageHeader.jsx";
import ImpersonateModal from "../../components/superadmin/ImpersonateModal.jsx";
import organizationService from "../../services/organization.service.js";
import superadminService from "../../services/superadmin.service.js";
import { usePlanOptions } from "../../hooks/usePlanOptions.js";
import PlanTag from "../../components/common/PlanTag.jsx";
import { rules, getErrorMessage, toastMessages } from "../../utils/validation.js";
import { formatDate, formatDateTime, inputCharCount } from "../../utils/helpers.js";
import { ROLE_LABELS } from "../../utils/constants.js";
import { useImpersonationStore } from "../../store/impersonationStore.js";

const { Text, Title } = Typography;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

// The backend stores "unlimited" storage as a huge sentinel (1 TB in
// organization.service, 1 PB in superadmin.service) because the schema column is
// non-nullable. The largest real plan cap is 200 GB, so any limit at/above 1 TB
// is effectively unlimited — show "Unlimited" instead of formatting the sentinel
// (1 PB overflowed formatBytes to "1 undefined"). Mirrors the org-side billing
// panel, which resolves unlimited plans to "Unlimited".
const UNLIMITED_STORAGE_THRESHOLD = 1024 ** 4; // 1 TB
function formatStorageLimit(bytes) {
  if (bytes == null || bytes >= UNLIMITED_STORAGE_THRESHOLD) return "Unlimited";
  return formatBytes(bytes);
}

const STATUS_COLORS = {
  active: "success", trial: "processing", past_due: "warning",
  suspended: "error", cancelled: "default",
};

// subscriptionStatus → antd Tag colour for the table's "Subscription" column.
// This is DISTINCT from the account "Status" column (isActive): an org can be
// account-active while its subscription is trial/past_due — which is why the
// Revenue page's "Paid Organisations" (subscription-active) can be lower than
// the number of account-active orgs shown here (bug 0013676).
const SUB_STATUS_TAG = {
  active: "green", trial: "blue", past_due: "orange",
  suspended: "red", cancelled: "default",
};

// Resolve a plan KEY to its real display NAME (e.g. "sl" -> "Silver") using the
// platform plan list (core tiers + custom plans from Plan Management). Falls back
// to a capitalised key for unknown/legacy plans, and "—" when there's no plan.
const planLabel = (key, options) => {
  const match = options?.find((p) => p.key === key);
  if (match) return match.name;
  return key ? key.charAt(0).toUpperCase() + key.slice(1) : "—";
};

// ─── Self-Registered Stats Panel ──────────────────────────────────────────────

function SelfRegisteredPanel({ org, planOptions }) {
  return (
    <div>
      <Alert
        type="info"
        showIcon
        icon={<LockOutlined />}
        message="Read-Only Access"
        description="This organisation self-registered. You can view stats, manage their subscription, and open a read-only view-as session for their users. Document contents remain private."
        style={{ marginBottom: 20 }}
      />

      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col span={8}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Users" value={org._count?.users || 0} prefix={<TeamOutlined />} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Documents" value={org._count?.documents || 0} prefix={<FileOutlined />} />
          </Card>
        </Col>
        <Col span={8}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Departments" value={org._count?.departments || 0} prefix={<ApartmentOutlined />} />
          </Card>
        </Col>
      </Row>

      <Descriptions bordered size="small" column={1} labelStyle={{ width: 160 }}>
        <Descriptions.Item label="Email ID">{org.email || "—"}</Descriptions.Item>
        <Descriptions.Item label="Contact Number">{org.phone || "—"}</Descriptions.Item>
        <Descriptions.Item label="Slug">{org.slug}</Descriptions.Item>
        <Descriptions.Item label="Email Verified">
          <Badge status={org.emailVerified ? "success" : "warning"} text={org.emailVerified ? "Verified" : "Pending"} />
        </Descriptions.Item>
        <Descriptions.Item label="Plan">
          <PlanTag plan={org.subscriptionPlan}>{planLabel(org.subscriptionPlan, planOptions)}</PlanTag>
        </Descriptions.Item>
        <Descriptions.Item label="Subscription Status">
          <Badge
            status={STATUS_COLORS[org.subscriptionStatus] || "default"}
            text={
              org.subscriptionStatus
                ? org.subscriptionStatus.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
                : "—"
            }
          />
        </Descriptions.Item>
        <Descriptions.Item label="Billing Cycle">
          {org.billingCycle
            ? org.billingCycle.charAt(0).toUpperCase() + org.billingCycle.slice(1)
            : "—"}
        </Descriptions.Item>
        {org.trialEndsAt && (
          <Descriptions.Item label="Trial Ends">
            {formatDateTime(org.trialEndsAt)}
          </Descriptions.Item>
        )}
        {org.currentPeriodEnd && (
          <Descriptions.Item label="Current Period End">
            {formatDateTime(org.currentPeriodEnd)}
          </Descriptions.Item>
        )}
        <Descriptions.Item label="Storage Used">
          {formatBytes(org.storageUsedBytes)} / {formatStorageLimit(org.storageLimit)}
        </Descriptions.Item>
        <Descriptions.Item label="Registered">
          {formatDateTime(org.createdAt)}
        </Descriptions.Item>
      </Descriptions>
    </div>
  );
}

// ─── Admin-Created Overview Tab ───────────────────────────────────────────────

function AdminOrgOverview({ org, planOptions }) {
  return (
    <div>
      <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
        <Col span={6}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Users" value={org._count?.users || 0} prefix={<TeamOutlined />} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Documents" value={org._count?.documents || 0} prefix={<FileOutlined />} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Departments" value={org._count?.departments || 0} prefix={<ApartmentOutlined />} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small" style={{ textAlign: "center" }}>
            <Statistic title="Folders" value={org._count?.folders || 0} prefix={<FolderOutlined />} />
          </Card>
        </Col>
      </Row>

      <Descriptions bordered size="small" column={1} labelStyle={{ width: 160 }}>
        <Descriptions.Item label="Email ID">{org.email || "—"}</Descriptions.Item>
        <Descriptions.Item label="Contact Number">{org.phone || "—"}</Descriptions.Item>
        <Descriptions.Item label="Slug">{org.slug}</Descriptions.Item>
        <Descriptions.Item label="Plan">
          <PlanTag plan={org.subscriptionPlan}>{planLabel(org.subscriptionPlan, planOptions)}</PlanTag>
        </Descriptions.Item>
        <Descriptions.Item label="Subscription Status">
          <Badge
            status={STATUS_COLORS[org.subscriptionStatus] || "default"}
            text={
              org.subscriptionStatus
                ? org.subscriptionStatus.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
                : "—"
            }
          />
        </Descriptions.Item>
        <Descriptions.Item label="Billing Cycle">
          {org.billingCycle
            ? org.billingCycle.charAt(0).toUpperCase() + org.billingCycle.slice(1)
            : "—"}
        </Descriptions.Item>
        {org.trialEndsAt && (
          <Descriptions.Item label="Trial Ends">
            {formatDateTime(org.trialEndsAt)}
          </Descriptions.Item>
        )}
        {org.currentPeriodEnd && (
          <Descriptions.Item label="Current Period End">
            {formatDateTime(org.currentPeriodEnd)}
          </Descriptions.Item>
        )}
        <Descriptions.Item label="Storage Used">
          {formatBytes(org.storageUsedBytes)} / {formatStorageLimit(org.storageLimit)}
        </Descriptions.Item>
        <Descriptions.Item label="Created At">
          {formatDateTime(org.createdAt)}
        </Descriptions.Item>
      </Descriptions>
    </div>
  );
}

// ─── Users Tab (admin-created only) ──────────────────────────────────────────

function OrgUsersTab({ orgId }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });

  const load = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const res = await superadminService.getOrgUsers(orgId, { page, limit: 10, search });
      const d = res.data?.data;
      setUsers(d?.data || []);
      setPagination(p => ({ ...p, current: d?.pagination?.page || page, total: d?.pagination?.total || 0 }));
    } catch {
      message.error("Unable to load users. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [orgId, search]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    {
      title: "User Name",
      key: "name",
      render: (_, r) => (
        <div>
          <Text strong>{r.firstName} {r.lastName}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>{r.email}</Text>
        </div>
      ),
    },
    {
      title: "Role",
      key: "role",
      width: 130,
      render: (_, r) => <Tag>{r.role?.name ? (ROLE_LABELS[r.role.name] || r.role.name) : "—"}</Tag>,
    },
    {
      title: "Department",
      key: "dept",
      width: 130,
      render: (_, r) => r.department?.name || "—",
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 90,
      filters: [
        { text: "Active", value: "active" },
        { text: "Inactive", value: "inactive" },
        // "Locked" removed — there is no account-locking feature, so only
        // active/inactive are valid user statuses (matches All Users, bug 0008188).
      ],
      onFilter: (value, record) => record.status === value,
      render: (s) => <Badge status={s === "active" ? "success" : "error"} text={s} />,
    },
    {
      title: "Last Login",
      dataIndex: "lastLogin",
      width: 170,
      render: (d) => d ? formatDateTime(d) : "Never",
    },
  ];

  return (
    <div>
      <Row gutter={8} style={{ marginBottom: 12 }}>
        <Col flex="auto">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Search by name or Email ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onPressEnter={() => load()}
            allowClear
          />
        </Col>
        <Col>
          <Button icon={<ReloadOutlined />} onClick={() => load()}>Refresh</Button>
        </Col>
      </Row>
      <Table
        columns={columns}
        dataSource={users}
        rowKey="id"
        loading={loading}
        size="small"
        showSorterTooltip={{ target: 'sorter-icon' }}
        pagination={{
          ...pagination,
          showTotal: (t) => `${t} users`,
          onChange: (p) => load(p),
        }}
      />
    </div>
  );
}

// ─── Documents Tab (admin-created only) ──────────────────────────────────────

function OrgDocumentsTab({ orgId }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(null);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 10, total: 0 });

  const load = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const res = await superadminService.getOrgDocuments(orgId, { page, limit: 10, search, status: statusFilter });
      const d = res.data?.data;
      setDocs(d?.data || []);
      setPagination(p => ({ ...p, current: d?.pagination?.page || page, total: d?.pagination?.total || 0 }));
    } catch {
      message.error("Unable to load documents. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [orgId, search, statusFilter]);

  useEffect(() => { load(); }, [load]);

  const columns = [
    {
      title: "Title",
      dataIndex: "title",
      render: (t, r) => (
        <div>
          <Text strong>{t}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>{r.fileType?.toUpperCase()} · {formatBytes(r.fileSize)}</Text>
        </div>
      ),
    },
    {
      title: "Category",
      key: "cat",
      width: 120,
      render: (_, r) => r.category?.name || "—",
    },
    {
      title: "Status",
      dataIndex: "status",
      width: 100,
      // Server-side single-select filter: the selected status is sent to the API
      // (see the Table onChange below) so the paginated total matches the filtered
      // rows. A client-side onFilter would hide rows while the footer count still
      // counted ALL documents.
      filterMultiple: false,
      filteredValue: statusFilter ? [statusFilter] : null,
      filters: [
        { text: "Active", value: "active" },
        { text: "Expired", value: "expired" },
        // DB value stays "archived" (soft-delete), label shows "Deleted" to
        // match the user-facing terminology used everywhere else.
        { text: "Deleted", value: "archived" },
      ],
      render: (s) => <Tag>{s === "archived" ? "Deleted" : s}</Tag>,
    },
    {
      title: "Expiry",
      dataIndex: "expiryDate",
      width: 100,
      render: (d) => d ? formatDate(d) : "—",
    },
    {
      title: "Uploaded By",
      key: "uploader",
      width: 140,
      render: (_, r) => r.uploader ? `${r.uploader.firstName} ${r.uploader.lastName}` : "—",
    },
    {
      title: "Date",
      dataIndex: "createdAt",
      width: 100,
      render: (d) => formatDate(d),
    },
  ];

  return (
    <div>
      <Row gutter={8} style={{ marginBottom: 12 }}>
        <Col flex="auto">
          <Input
            prefix={<SearchOutlined />}
            placeholder="Search documents..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onPressEnter={() => load()}
            allowClear
          />
        </Col>
        <Col>
          <Button icon={<ReloadOutlined />} onClick={() => load()}>Refresh</Button>
        </Col>
      </Row>
      <Table
        columns={columns}
        dataSource={docs}
        rowKey="id"
        loading={loading}
        showSorterTooltip={{ target: 'sorter-icon' }}
        size="small"
        onChange={(pag, filters) => {
          const next = filters?.status?.[0] || null;
          if (next !== statusFilter) {
            // Filter changed → the load effect refires on the statusFilter change
            // and resets to page 1.
            setStatusFilter(next);
          } else {
            load(pag.current);
          }
        }}
        pagination={{
          ...pagination,
          showTotal: (t) => `${t} documents`,
        }}
      />
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

const OrganizationList = () => {
  const startImpersonation = useImpersonationStore((s) => s.start);
  const [viewingAsOrgId, setViewingAsOrgId] = useState(null);
  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonating, setImpersonating] = useState(false);
  const [organizations, setOrganizations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20, total: 0 });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [form] = Form.useForm();
  // Real plan list so the Plan column filter includes plans created in
  // Plan Management (not just the four hardcoded tiers).
  const planOptions = usePlanOptions();

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerOrg, setDrawerOrg] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Manual "Update Plan" modal — lets a super admin set an org's plan without
  // going through the (not-yet-built) paid checkout flow. Reuses the same
  // manuallyActivatePlan endpoint as the Subscriptions page.
  const [updatePlanOpen, setUpdatePlanOpen] = useState(false);
  const [updatePlanLoading, setUpdatePlanLoading] = useState(false);
  const [planForm] = Form.useForm();

  const fetchOrganizations = useCallback(
    async (page = 1, limit = 20) => {
      setLoading(true);
      try {
        const params = { page, limit };
        if (search) params.search = search;
        if (statusFilter) params.status = statusFilter;
        const res = await organizationService.getAll(params);
        const data = res.data?.data || res.data;
        setOrganizations(data.data || []);
        setPagination({
          current: data.pagination?.page || page,
          pageSize: data.pagination?.limit || limit,
          total: data.pagination?.total || 0,
        });
      } catch {
        message.error("Unable to load organisations. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [search, statusFilter],
  );

  // Any active filter/search — used to enable the "Clear Filters" button.
  const hasActiveFilters = !!(search || statusFilter);

  // Reset every filter at once; the fetch effect refetches automatically.
  const clearFilters = () => {
    setSearch("");
    setStatusFilter("");
  };

  useEffect(() => { fetchOrganizations(); }, [fetchOrganizations]);

  const handleCreate = async (values) => {
    setCreateLoading(true);
    try {
      await organizationService.create(values);
      message.success(toastMessages.orgCreated);
      setCreateModalOpen(false);
      form.resetFields();
      fetchOrganizations();
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to create organisation"));
    } finally {
      setCreateLoading(false);
    }
  };

  const handleSuspend = async (id) => {
    try {
      await organizationService.suspend(id);
      message.success(toastMessages.orgDeactivated);
      fetchOrganizations(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to suspend organisation"));
    }
  };

  const handleActivate = async (id) => {
    try {
      await organizationService.activate(id);
      message.success(toastMessages.orgActivated);
      fetchOrganizations(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to activate organisation"));
    }
  };

  const handleDelete = async (id) => {
    try {
      await organizationService.delete(id);
      message.success("Organisation permanently deleted.");
      fetchOrganizations(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to delete organisation"));
    }
  };

  const handleResetPassword = async (id, orgName) => {
    try {
      const res = await organizationService.resetPassword(id);
      const data = res.data?.data || res.data;
      message.success(`Password reset for ${data.email || orgName}. New credentials sent via email.`);
    } catch (error) {
      message.error(getErrorMessage(error, "Failed to reset password"));
    }
  };

  const fetchOrgDetail = async (id) => {
    const res = await superadminService.getOrgDetail(id);
    return res.data?.data?.org || res.data?.data || res.data;
  };

  const openDrawer = async (id) => {
    setDrawerOpen(true);
    setDrawerOrg(null);
    setDrawerLoading(true);
    try {
      setDrawerOrg(await fetchOrgDetail(id));
    } catch {
      message.error("Unable to load organisation details. Please try again.");
      setDrawerOpen(false);
    } finally {
      setDrawerLoading(false);
    }
  };

  // Open the manual plan modal, prefilled with the org's current plan/cycle.
  const openUpdatePlan = () => {
    if (!drawerOrg) return;
    if (drawerOrg.isActive === false) {
      message.warning("This organisation is suspended. Reactivate it before changing its plan.");
      return;
    }
    planForm.setFieldsValue({
      plan: drawerOrg.subscriptionPlan || "free",
      billingCycle: drawerOrg.billingCycle || "monthly",
    });
    setUpdatePlanOpen(true);
  };

  // Apply the plan change via the manual-activation endpoint, then refresh both
  // the open drawer and the underlying list so the new plan/status show at once.
  const handleUpdatePlan = async (values) => {
    setUpdatePlanLoading(true);
    try {
      await superadminService.manuallyActivatePlan(drawerOrg.id, values);
      message.success(`Plan updated for ${drawerOrg.name}`);
      setUpdatePlanOpen(false);
      planForm.resetFields();
      setDrawerOrg(await fetchOrgDetail(drawerOrg.id));
      fetchOrganizations(pagination.current, pagination.pageSize);
    } catch (error) {
      message.error(getErrorMessage(error, "Unable to update plan. Please try again."));
    } finally {
      setUpdatePlanLoading(false);
    }
  };

  // Quick "View as" from an org row: resolve the org's admin (falls back to the
  // first non-super-admin user) and open the confirmation modal.
  const openImpersonateForOrg = async (record) => {
    setViewingAsOrgId(record.id);
    try {
      const res = await superadminService.getOrgUsers(record.id, { page: 1, limit: 50 });
      const list = res.data?.data?.data || [];
      const candidates = list.filter((u) => u.role?.name !== "super_admin");
      const target =
        candidates.find((u) => u.role?.name === "org_admin") || candidates[0];
      if (!target) {
        message.warning("This organisation has no user that can be viewed.");
        return;
      }
      setImpersonateTarget({
        id: target.id,
        name:
          `${target.firstName || ""} ${target.lastName || ""}`.trim() || target.email,
        email: target.email,
        orgName: record.name,
      });
    } catch (error) {
      message.error(getErrorMessage(error, "Unable to load organisation users."));
    } finally {
      setViewingAsOrgId(null);
    }
  };

  // Start the read-only, silent session once confirmed in the modal.
  const confirmImpersonate = async () => {
    if (!impersonateTarget) return;
    setImpersonating(true);
    try {
      const imp = await superadminService.impersonateUser(impersonateTarget.id);
      const { token, user } = imp.data?.data || {};
      if (!token) throw new Error("No session token returned");
      startImpersonation({ token, user });
      // Hard redirect (not client-side navigate): switching the auth role to
      // the target user while still mounted on the super-admin-only route would
      // trip its guard and bounce to /403. A full reload lands cleanly on the
      // impersonated dashboard using the persisted impersonation session.
      window.location.assign("/dashboard");
    } catch (error) {
      message.error(getErrorMessage(error, "Unable to start view-as session."));
      setImpersonating(false);
    }
  };

  // Match the list badge + backend rule: anything that isn't explicitly
  // self-registered is treated as admin-created (source may be "admin",
  // undefined, or null for older records). The drawer previously required
  // source === "admin" strictly, so admin-created orgs with no/legacy source
  // wrongly fell through to the self-registered read-only panel.
  const isAdminCreated = drawerOrg?.source !== "self_registered";

  const columns = [
    {
      title: "Sr. No.",
      key: "srNo",
      width: 70,
      align: "center",
      render: (_, __, index) => (
        <Text strong>{(pagination.current - 1) * pagination.pageSize + index + 1}</Text>
      ),
    },
    {
      title: "Organisation Name",
      dataIndex: "name",
      key: "name",
      width: 220,
      onHeaderCell: () => ({ style: { whiteSpace: "nowrap" } }),
      sorter: (a, b) => (a.name || "").localeCompare(b.name || ""),
      render: (name, record) => (
        <div>
          <Text strong>{name}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>{record.slug}</Text>
        </div>
      ),
    },
    {
      title: "Type",
      dataIndex: "source",
      key: "type",
      width: 140,
      align: "center",
      filters: [
        { text: "Admin Created", value: "admin" },
        { text: "Self-Registered", value: "self_registered" },
      ],
      onFilter: (value, record) =>
        value === "self_registered"
          ? record.source === "self_registered"
          : record.source !== "self_registered",
      render: (source) =>
        source === "self_registered" ? (
          <Tag color="geekblue" style={{ fontSize: 11 }}>Self-Registered</Tag>
        ) : (
          <Tag color="green" style={{ fontSize: 11 }}>Admin Created</Tag>
        ),
    },
    {
      title: "Email ID",
      dataIndex: "email",
      key: "email",
      width: 220,
      ellipsis: true,
      sorter: (a, b) => (a.email || "").localeCompare(b.email || ""),
    },
    {
      title: "Users",
      key: "users",
      render: (_, record) => record._count?.users || 0,
      width: 100,
      align: "center",
      onHeaderCell: () => ({ style: { whiteSpace: "nowrap" } }),
      sorter: (a, b) => (a._count?.users || 0) - (b._count?.users || 0),
    },
    {
      title: "Documents",
      key: "documents",
      render: (_, record) => record._count?.documents || 0,
      width: 130,
      align: "center",
      onHeaderCell: () => ({ style: { whiteSpace: "nowrap" } }),
      sorter: (a, b) => (a._count?.documents || 0) - (b._count?.documents || 0),
    },
    {
      title: "Plan",
      dataIndex: "subscriptionPlan",
      key: "plan",
      width: 120,
      filters: planOptions.map((p) => ({ text: p.name, value: p.key })),
      onFilter: (value, record) => record.subscriptionPlan === value,
      render: (plan) => <PlanTag plan={plan}>{planLabel(plan, planOptions)}</PlanTag>,
    },
    {
      // Billing status (trial / active / past_due / …) — separate from the
      // account "Status" column below. Makes it clear which active-account orgs
      // are actually paying, reconciling with the Revenue page (bug 0013676).
      title: "Subscription",
      dataIndex: "subscriptionStatus",
      key: "subscriptionStatus",
      width: 130,
      filters: [
        { text: "Active", value: "active" },
        { text: "Trial", value: "trial" },
        { text: "Past Due", value: "past_due" },
        { text: "Suspended", value: "suspended" },
        { text: "Cancelled", value: "cancelled" },
      ],
      onFilter: (value, record) => record.subscriptionStatus === value,
      render: (s) => {
        const label = s
          ? s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
          : "—";
        return <Tag color={SUB_STATUS_TAG[s] || "default"}>{label}</Tag>;
      },
    },
    {
      title: "Status",
      dataIndex: "isActive",
      key: "status",
      width: 100,
      filters: [
        { text: "Active", value: true },
        { text: "Suspended", value: false },
      ],
      onFilter: (value, record) => record.isActive === value,
      render: (isActive) => (
        <Tag color={isActive ? "success" : "error"}>{isActive ? "Active" : "Suspended"}</Tag>
      ),
    },
    {
      title: "Created At",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 190,
      sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (date) => <span style={{ whiteSpace: "nowrap" }}>{formatDateTime(date)}</span>,
    },
    {
      title: "Actions",
      key: "actions",
      width: 220,
      fixed: "right",
      // Centred in dark mode via CSS rather than AntD's `align: 'center'`,
      // which would centre in both themes. Class goes on the header cell too
      // so the "Actions" heading tracks the buttons.
      className: "col-center-dark",
      onHeaderCell: () => ({ className: "col-center-dark" }),
      render: (_, record) => (
        <Space size="small">
          <Tooltip title="View Details">
            <Button size="small" icon={<EyeOutlined />} onClick={() => openDrawer(record.id)} />
          </Tooltip>
          {/* The Platform Administration org (platform-admin) is the platform's
              own account — it can't be impersonated, password-reset, or
              suspended. Only View is shown for it. */}
          {record.slug !== "platform-admin" && (
            <>
              <Tooltip title={`Impersonate ${record.name}`}>
                <Button
                  size="small"
                  icon={<UserSwitchOutlined />}
                  style={{ color: "#1677ff" }}
                  loading={viewingAsOrgId === record.id}
                  disabled={!record.isActive}
                  onClick={() => openImpersonateForOrg(record)}
                />
              </Tooltip>
              <Popconfirm
                title="Reset admin password?"
                description={`This will generate a new password for ${record.name}'s admin and send it via email. 2FA will also be reset.`}
                onConfirm={() => handleResetPassword(record.id, record.name)}
                okText="Reset"
                disabled={!record.isActive}
              >
                <Tooltip
                  title={
                    record.isActive
                      ? "Reset Admin Password"
                      : "Reactivate the organisation to reset its password"
                  }
                >
                  <Button
                    size="small"
                    icon={<KeyOutlined />}
                    style={record.isActive ? { color: "#fa8c16" } : undefined}
                    disabled={!record.isActive}
                  />
                </Tooltip>
              </Popconfirm>
              {record.isActive ? (
                <Popconfirm
                  title="Suspend this organisation?"
                  description="Users will not be able to log in."
                  onConfirm={() => handleSuspend(record.id)}
                  okText="Suspend"
                  okButtonProps={{ danger: true }}
                >
                  <Tooltip title="Suspend">
                    <Button size="small" danger icon={<StopOutlined />} />
                  </Tooltip>
                </Popconfirm>
              ) : (
                <Popconfirm
                  title="Activate this organisation?"
                  onConfirm={() => handleActivate(record.id)}
                  okText="Activate"
                >
                  <Tooltip title="Activate">
                    <Button size="small" type="primary" icon={<CheckCircleOutlined />} />
                  </Tooltip>
                </Popconfirm>
              )}
            </>
          )}
          {record.slug !== "platform-admin" && (
            <Popconfirm
              title="Permanently delete this organisation?"
              description="This will delete all data including users, documents, and settings. This action cannot be undone!"
              onConfirm={() => handleDelete(record.id)}
              okText="Delete Forever"
              okButtonProps={{ danger: true }}
            >
              <Tooltip title="Delete Permanently">
                <Button size="small" danger type="primary" icon={<DeleteOutlined />} />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Organisations"
        subtitle="Manage all organisations on the platform"
        breadcrumbs={[{ label: "Super Admin" }, { label: "Organisations" }]}
      />

      <Card>
        <Row gutter={16} style={{ marginBottom: 16 }} align="middle">
          <Col flex="auto">
            <Space>
              <Input
                placeholder="Search by name, slug or Email ID..."
                prefix={<SearchOutlined />}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onPressEnter={() => fetchOrganizations()}
                style={{ width: 300 }}
                allowClear
              />
              <Select
                placeholder="Status"
                value={statusFilter || undefined}
                onChange={(val) => setStatusFilter(val || "")}
                style={{ width: 140 }}
                allowClear
              >
                <Select.Option value="active">Active</Select.Option>
                <Select.Option value="inactive">Suspended</Select.Option>
              </Select>
              <Button icon={<ReloadOutlined />} onClick={() => fetchOrganizations()}>Refresh</Button>
              <Button icon={<ClearOutlined />} onClick={clearFilters} disabled={!hasActiveFilters}>
                Clear Filters
              </Button>
            </Space>
          </Col>
          <Col>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
              Create Organisation
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={organizations}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          scroll={{ x: 1650 }}
          pagination={{
            ...pagination,
            showSizeChanger: { showSearch: false },
            showTotal: (total) => `Total ${total} organisations`,
            onChange: (page, pageSize) => fetchOrganizations(page, pageSize),
          }}
        />
      </Card>

      {/* ── Organisation Detail Drawer ── */}
      <Drawer
        title={
          drawerOrg ? (
            <Space>
              <span>{drawerOrg.name}</span>
              <Tag color={drawerOrg.source === "self_registered" ? "geekblue" : "green"} style={{ fontSize: 11 }}>
                {drawerOrg.source === "self_registered" ? "Self-Registered" : "Admin Created"}
              </Tag>
              <Tag color={drawerOrg.isActive ? "success" : "error"}>
                {drawerOrg.isActive ? "Active" : "Suspended"}
              </Tag>
            </Space>
          ) : "Organisation Details"
        }
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDrawerOrg(null); }}
        width={720}
        loading={drawerLoading}
        extra={
          drawerOrg && drawerOrg.isActive !== false ? (
            <Button type="primary" icon={<KeyOutlined />} onClick={openUpdatePlan}>
              Update Plan
            </Button>
          ) : null
        }
      >
        {drawerOrg && (
          <Tabs
            defaultActiveKey="overview"
            items={[
              {
                key: "overview",
                label: <><InfoCircleOutlined /> Overview</>,
                // Admin-created orgs get the full overview; self-registered orgs
                // keep their stats-only panel.
                children: isAdminCreated
                  ? <AdminOrgOverview org={drawerOrg} planOptions={planOptions} />
                  : <SelfRegisteredPanel org={drawerOrg} planOptions={planOptions} />,
              },
              // Users tab (with read-only "View as") is available for every org.
              {
                key: "users",
                label: <><TeamOutlined /> Users ({drawerOrg._count?.users || 0})</>,
                children: <OrgUsersTab orgId={drawerOrg.id} />,
              },
              // Document contents stay private for self-registered orgs.
              ...(isAdminCreated
                ? [{
                    key: "documents",
                    label: <><FileOutlined /> Documents ({drawerOrg._count?.documents || 0})</>,
                    children: <OrgDocumentsTab orgId={drawerOrg.id} />,
                  }]
                : []),
            ]}
          />
        )}
      </Drawer>

      {/* ── Update Plan Modal (manual activation, no payment) ── */}
      <Modal
        title={`Update Plan — ${drawerOrg?.name || ""}`}
        open={updatePlanOpen}
        onCancel={() => { setUpdatePlanOpen(false); planForm.resetFields(); }}
        footer={null}
        width={420}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Manual activation"
          description="This sets the plan directly and marks the subscription active — no payment is taken. Use it while paid checkout is unavailable."
        />
        <Form form={planForm} layout="vertical" onFinish={handleUpdatePlan}>
          <Form.Item
            name="plan"
            label="Select Plan"
            rules={[{ required: true, message: "Please select a plan" }]}
          >
            <Select showSearch optionFilterProp="children" placeholder="Select Plan">
              {planOptions.map((p) => (
                <Select.Option key={p.key} value={p.key}>{p.name}</Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item name="billingCycle" label="Billing Cycle" initialValue="monthly">
            <Select>
              <Select.Option value="monthly">Monthly</Select.Option>
              <Select.Option value="yearly">Yearly</Select.Option>
            </Select>
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Space>
              <Button type="primary" htmlType="submit" loading={updatePlanLoading}>
                Activate Plan
              </Button>
              <Button onClick={() => { setUpdatePlanOpen(false); planForm.resetFields(); }}>
                Cancel
              </Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>

      {/* ── Impersonation Confirmation Modal ── */}
      <ImpersonateModal
        open={!!impersonateTarget}
        target={impersonateTarget}
        loading={impersonating}
        onConfirm={confirmImpersonate}
        onCancel={() => setImpersonateTarget(null)}
      />

      {/* ── Create Organisation Modal ── */}
      <Modal
        title="Create New Organisation"
        open={createModalOpen}
        onCancel={() => { setCreateModalOpen(false); form.resetFields(); }}
        footer={null}
        width={500}
        centered
        styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}
      >
        <Form form={form} layout="vertical" onFinish={handleCreate}>
          <Form.Item name="orgName" label="Organisation Name" rules={rules.orgName()} validateFirst required>
            <Input placeholder="Enter Organisation Name" maxLength={50} showCount={inputCharCount} />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="adminFirstName" label="Admin First Name" rules={rules.firstName("Admin First Name")} validateFirst>
                <Input placeholder="Enter Admin First Name" maxLength={50} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="adminLastName" label="Admin Last Name" rules={rules.lastName("Admin Last Name")} validateFirst>
                <Input placeholder="Enter Admin Last Name" maxLength={50} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="adminEmail" label="Admin Email ID" rules={rules.email("Admin Email ID")}>
            <Input placeholder="Enter Admin Email ID" maxLength={100} />
          </Form.Item>

          <Form.Item name="adminPhone" label="Admin Contact Number (Optional)" rules={rules.phone()}>
            <Input placeholder="Enter Admin Contact Number" maxLength={13} />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="subscriptionPlan"
                label="Plan"
                initialValue="free"
                rules={[{ required: true, message: "Please select a plan" }]}
                required
              >
                {/* Dynamic plan list (core tiers + any plan created in Plan
                    Management) so a newly-created plan is selectable here too
                    (bug 0008191). */}
                <Select placeholder="Select Plan">
                  {planOptions.map((p) => (
                    <Select.Option key={p.key} value={p.key}>{p.name}</Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="billingCycle"
                label="Billing Cycle"
                initialValue="monthly"
                rules={[{ required: true, message: "Please select a billing cycle" }]}
                required
              >
                <Select placeholder="Select Billing Cycle">
                  <Select.Option value="monthly">Monthly</Select.Option>
                  <Select.Option value="yearly">Yearly</Select.Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Text type="secondary" style={{ display: "block", marginBottom: 16 }}>
            A random password will be generated and sent to the admin email along with log in credentials.
          </Text>

          <Form.Item>
            <Space>
              <Button type="primary" htmlType="submit" loading={createLoading}>Create Organisation</Button>
              <Button onClick={() => { setCreateModalOpen(false); form.resetFields(); }}>Cancel</Button>
            </Space>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default OrganizationList;
