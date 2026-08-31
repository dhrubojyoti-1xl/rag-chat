import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Layout, Menu, ConfigProvider, Tooltip, Badge, theme } from "antd";
import {
  DashboardOutlined,
  FileOutlined,
  FileSearchOutlined,
  FileAddOutlined,
  EditOutlined,
  FormOutlined,
  SendOutlined,
  UserOutlined,
  SettingOutlined,
  GoogleOutlined,
  GiftOutlined,
  ContactsOutlined,
  ApiOutlined,
  BarChartOutlined,
  PieChartOutlined,
  AuditOutlined,
  WarningOutlined,
  TeamOutlined,
  SafetyCertificateOutlined,
  FolderOutlined,
  TagsOutlined,
  LockOutlined,
  BankOutlined,
  CrownOutlined,
  CloudUploadOutlined,
  ClockCircleOutlined,
  InboxOutlined,
  ApartmentOutlined,
  HddOutlined,
  FileDoneOutlined,
  CreditCardOutlined,
  DollarOutlined,
  NotificationOutlined,
  AppstoreOutlined,
  TagOutlined,
  FileProtectOutlined,
  ReadOutlined,
  FileTextOutlined,
  MailOutlined,
  CustomerServiceOutlined,
  EyeOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import { useUIStore } from "../../store/uiStore.js";
import { useAuthStore } from "../../store/authStore.js";
import { useOrgContextStore } from "../../store/orgContextStore.js";
import { getUnseenUpdateCount } from "../../services/productUpdate.service.js";
import {
  isOrgAdmin,
  isHROrAdmin,
  isManager,
  isSuperAdmin,
  hasRole,
  hasPermission,
} from "../../utils/permissions.js";
import { ROLES } from "../../utils/constants.js";
import Logo from "../common/Logo.jsx";

const { Sider } = Layout;

const Sidebar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { sidebarCollapsed, toggleSidebar } = useUIStore();
  const { user } = useAuthStore();
  const { selectedOrgId } = useOrgContextStore();
  // Live accent from the header's dashboard-colour picker, via the app-level
  // ConfigProvider. Used for the selected menu item below.
  const { token } = theme.useToken();

  const isSuperAdminUser = isSuperAdmin(user);
  const isAdminUser = isOrgAdmin(user);
  const canManageUsersFlag = isHROrAdmin(user);
  const isManagerUser = isManager(user);

  // Super admin sees org-scoped sections only when an org is selected
  const superAdminHasOrg = isSuperAdminUser && !!selectedOrgId;
  const showOrgSections = isSuperAdminUser ? superAdminHasOrg : true;
  // Admin sub-item visibility — driven purely by the granular permission so any
  // custom role that is granted a permission can see (and reach) that module.
  // hasPermission() already auto-grants super_admin & org_admin, so they keep
  // full visibility. The matching route guards in App.jsx use the same
  // permission, so a visible link never 403s on click.
  const canViewUsers = hasPermission(user, 'users:read');
  const canViewDepartments = hasPermission(user, 'departments:read');
  const canViewRoles = hasPermission(user, 'roles:read');
  const canViewFolders = hasPermission(user, 'folders:read');
  const canViewCategories = hasPermission(user, 'categories:read');
  const canViewSettings = hasPermission(user, 'settings:read');
  const canViewReports = hasPermission(user, 'reports:read');
  const canViewAuditLogs = hasPermission(user, 'audit:read');

  const showAdministration = isSuperAdminUser
    ? superAdminHasOrg
    : canViewUsers || canViewRoles || canViewDepartments || canViewFolders || canViewCategories || canViewSettings;
  const showReports = isSuperAdminUser
    ? superAdminHasOrg
    : isAdminUser || canManageUsersFlag || isManagerUser || canViewReports || canViewAuditLogs;

  // Controlled open keys — all submenus closed by default,
  // user manually opens/closes them by clicking
  const [openKeys, setOpenKeys] = useState([]);

  // Unseen Latest Updates count for the sidebar badge. Refreshed whenever the
  // route changes so opening the page (which marks them seen) clears it without
  // needing a reload. Failure is swallowed — the badge is decoration, and a
  // count error must never break navigation.
  const [unseenUpdates, setUnseenUpdates] = useState(0);
  useEffect(() => {
    getUnseenUpdateCount()
      .then((res) => setUnseenUpdates(res.data?.data?.count || 0))
      .catch(() => setUnseenUpdates(0));
  }, [location.pathname]);

  // Handle submenu open/close — only allow one submenu open at a time
  const handleOpenChange = (keys) => {
    // Get the latest opened key (the one that was just clicked)
    const latestOpenKey = keys.find((key) => !openKeys.includes(key));
    const submenuKeys = [
      "superadmin",
      "documents",
      "signatures",
      "admin",
      "reports",
    ];

    if (latestOpenKey && submenuKeys.includes(latestOpenKey)) {
      // Close all other submenus, open only the clicked one
      setOpenKeys([latestOpenKey]);
    } else {
      // Closing a submenu
      setOpenKeys(keys);
    }
  };

  const menuItems = [
    // Super Admin section — only visible to super_admin users
    ...(isSuperAdminUser
      ? [
          {
            key: "superadmin",
            icon: <CrownOutlined />,
            label: "Master Admin",
            children: [
              {
                key: "/superadmin/organizations",
                icon: <BankOutlined />,
                label: "Organisations",
              },
              {
                key: "/superadmin/analytics",
                icon: <BarChartOutlined />,
                label: "Platform Analytics",
              },
              {
                key: "/superadmin/revenue",
                icon: <DollarOutlined />,
                label: "Revenue Dashboard",
              },
              {
                key: "/superadmin/all-users",
                icon: <TeamOutlined />,
                label: "All Users",
              },
              {
                key: "/superadmin/subscriptions",
                icon: <CreditCardOutlined />,
                label: "Subscriptions",
              },
              {
                key: "/superadmin/invoices",
                icon: <FileTextOutlined />,
                label: "Invoices",
              },
              {
                key: "/superadmin/trials",
                icon: <ClockCircleOutlined />,
                label: "Trial Management",
              },
              {
                key: "/superadmin/broadcast",
                icon: <NotificationOutlined />,
                label: "Broadcast",
              },
              {
                key: "/superadmin/platform-audit-logs",
                icon: <AuditOutlined />,
                label: "Platform Audit Logs",
              },
              {
                key: "/superadmin/system-settings",
                icon: <SettingOutlined />,
                label: "System Settings",
              },
              {
                key: "/superadmin/google-sso",
                icon: <GoogleOutlined />,
                label: "Google SSO",
              },
              {
                key: "/superadmin/referrals",
                icon: <GiftOutlined />,
                label: "Referrals",
              },
              {
                key: "/superadmin/plans",
                icon: <AppstoreOutlined />,
                label: "Plan Management",
              },
              {
                key: "/superadmin/coupons",
                icon: <TagOutlined />,
                label: "Coupon Management",
              },
              {
                key: "/superadmin/policy-templates",
                icon: <FileProtectOutlined />,
                label: "Policy Templates",
              },
              {
                key: "/superadmin/leads",
                icon: <ContactsOutlined />,
                label: "Leads",
              },
              {
                key: "/superadmin/contact-messages",
                icon: <MailOutlined />,
                label: "Contact Messages",
              },
              {
                key: "/superadmin/support-tickets",
                icon: <CustomerServiceOutlined />,
                label: "Support Tickets",
              },
              {
                key: "/superadmin/email-providers",
                icon: <MailOutlined />,
                label: "Email Providers",
              },
              {
                key: "/superadmin/data-platforms",
                icon: <ApiOutlined />,
                label: "Data Platforms",
              },
              {
                key: "/superadmin/updates",
                icon: <NotificationOutlined />,
                label: "Latest Updates",
              },
              {
                key: "/superadmin/email-logs",
                icon: <MailOutlined />,
                label: "Email Logs",
              },
              {
                key: "/superadmin/visitor-logs",
                icon: <EyeOutlined />,
                label: "Visitor Logs",
              },
            ],
          },
          {
            type: "divider",
          },
        ]
      : []),
    {
      key: "/dashboard",
      icon: <DashboardOutlined />,
      label: "Dashboard",
    },
    // Read-only "Latest Updates" feed — for everyone EXCEPT the Master Admin,
    // who already manages the same content from the Master Admin → Latest
    // Updates page (which shows drafts too). Showing both to a super admin put
    // the identical label in the menu twice.
    ...(!isSuperAdminUser
      ? [
          {
            key: "/updates",
            icon: <NotificationOutlined />,
            // Badge = published updates this user hasn't opened yet. Cosmetic;
            // a failed count just shows 0.
            label: (
              <span>
                Latest Updates
                {unseenUpdates > 0 && (
                  <Badge count={unseenUpdates} size="small" style={{ marginLeft: 8 }} overflowCount={99} />
                )}
              </span>
            ),
          },
        ]
      : []),
    // Company Assistant — ask questions about approved company documents.
    // Shown to any org member who can read documents (the same gate as the
    // route in App.jsx), so a visible link never 403s on click.
    ...(showOrgSections && hasPermission(user, 'documents:read')
      ? [{ key: "/assistant", icon: <RobotOutlined />, label: "Company Assistant" }]
      : []),
    // Employee Handbook — curated company info for every org member.
    ...(showOrgSections
      ? [{ key: "/handbook", icon: <ReadOutlined />, label: "Employee Handbook" }]
      : []),
    // Policies — read-only company-policy library for non-admin roles that the
    // Org Admin has granted `policies:read`. Org & super admins reach the same
    // page WITH management controls via Administration → Policy Documents, so
    // it's hidden here for them (isAdminUser) to avoid a duplicate entry.
    ...(showOrgSections && !isAdminUser && hasPermission(user, 'policies:read')
      ? [
          {
            key: "/admin/policy-documents",
            icon: <FileProtectOutlined />,
            label: "Policies",
          },
        ]
      : []),
    // Administration section — visible when super admin has org selected, or for Org Admin/HR
    ...(showAdministration
      ? [
          {
            key: "admin",
            icon: <SettingOutlined />,
            label: "Administration",
            children: [
              ...(canViewUsers
                ? [{ key: "/admin/users", icon: <TeamOutlined />, label: "Users" }]
                : []),
              ...(canViewRoles
                ? [{
                    key: "/admin/roles",
                    icon: <SafetyCertificateOutlined />,
                    label: "Roles",
                  }]
                : []),
              ...(canViewDepartments
                ? [{
                    key: "/admin/departments",
                    icon: <ApartmentOutlined />,
                    label: "Departments",
                  }]
                : []),
              ...(canViewFolders
                ? [{
                    key: "/admin/folders",
                    icon: <FolderOutlined />,
                    label: "Folders",
                  }]
                : []),
              ...(canViewCategories
                ? [{
                    key: "/admin/categories",
                    icon: <TagsOutlined />,
                    label: "Categories",
                  }]
                : []),
              ...(canViewSettings
                ? [{
                    key: "/admin/settings",
                    icon: <LockOutlined />,
                    label: "Security Settings",
                  }]
                : []),
              ...(isAdminUser
                ? [{
                    key: "/admin/policy-documents",
                    icon: <FileProtectOutlined />,
                    label: "Policy Documents",
                  }]
                : []),
            ],
          },
        ]
      : []),
    // Org-scoped sections hidden for super admin without org selected
    ...(showOrgSections
      ? [
          {
            key: "documents",
            icon: <FileOutlined />,
            label: "Documents",
            children: [
              {
                key: "/documents",
                icon: <FileSearchOutlined />,
                label: "All Documents",
              },
              {
                key: "/documents/upload",
                icon: <CloudUploadOutlined />,
                label: "Upload",
              },
              {
                key: "/documents/expiring",
                icon: <ClockCircleOutlined />,
                label: "Expiring Soon",
              },
              {
                key: "/documents/forms-templates",
                icon: <FormOutlined />,
                label: "Forms & Templates",
              },
              ...(hasPermission(user, 'documents:delete')
                ? [{
                    key: "/documents/archived",
                    icon: <InboxOutlined />,
                    label: "Archived",
                  }]
                : []),
            ],
          },
          {
            key: "signatures",
            icon: <EditOutlined />,
            label: "E-Signatures",
            children: [
              {
                key: "/signatures",
                icon: <FormOutlined />,
                label: "My Signatures",
              },
              {
                key: "/signatures/requests",
                icon: <SendOutlined />,
                label: "Signature Requests",
              },
            ],
          },
        ]
      : []),
    // Reports section — visible when super admin has org selected, or for Admin/HR/Manager
    ...(showReports
      ? [
          {
            key: "reports",
            icon: <PieChartOutlined />,
            label: "Reports",
            children: [
              ...(canViewReports || isAdminUser || canManageUsersFlag || isManagerUser
                ? [
                    {
                      key: "/reports/document-usage",
                      icon: <FileDoneOutlined />,
                      label: "Document Usage",
                    },
                    {
                      key: "/reports/expiry",
                      icon: <WarningOutlined />,
                      label: "Expiry Report",
                    },
                  ]
                : []),
              ...(isAdminUser || canViewReports
                ? [{
                    key: "/reports/storage",
                    icon: <HddOutlined />,
                    label: "Storage Usage",
                  }]
                : []),
              ...(isAdminUser || canViewAuditLogs
                ? [{
                    key: "/reports/audit-logs",
                    icon: <AuditOutlined />,
                    label: "Audit Logs",
                  }]
                : []),
              // Handbook compliance — HR + admins (policies:create).
              ...(hasPermission(user, 'policies:create')
                ? [{
                    key: "/admin/handbook-report",
                    icon: <ReadOutlined />,
                    label: "Handbook Compliance",
                  }]
                : []),
            ],
          },
        ]
      : []),
    // Billing - visible to org_admin only
    ...(isAdminUser
      ? [
          {
            key: "/billing",
            icon: <CreditCardOutlined />,
            label: "Billing",
          },
          {
            key: "/billing/refer",
            icon: <GiftOutlined />,
            label: "Refer & Earn",
          },
        ]
      : []),
    // Support Tickets - available to EVERY org role (employee/hr/manager/org
    // admin) so any user can raise a ticket to the support team. Admins/HR see
    // the whole org's tickets; others are scoped to their own (enforced in the
    // API). Excluded for master admin — they have their own under the Master
    // Admin section, so gating here on !isSuperAdminUser avoids showing it twice.
    ...(!isSuperAdminUser
      ? [
          {
            key: "/admin/support-tickets",
            icon: <CustomerServiceOutlined />,
            label: "Support Tickets",
          },
        ]
      : []),
    // Our Other Products - external products feed, visible to EVERY role
    // (unconditional). The feed itself filters public vs in-house per viewer.
    {
      key: "/our-other-products",
      icon: <AppstoreOutlined />,
      label: "Our Other Products",
    },
    // Settings - visible to all users
    {
      type: "divider",
    },
    {
      key: "/settings/profile",
      icon: <UserOutlined />,
      label: "My Profile",
    },
  ];

  // Determine active menu key based on current path
  const getSelectedKey = () => {
    const path = location.pathname;
    // Exact matches first
    if (path === "/documents/upload") return "/documents/upload";
    if (path === "/documents/expiring") return "/documents/expiring";
    if (path === "/documents/archived") return "/documents/archived";
    // Document detail pages (e.g., /documents/69b...) → highlight "All Documents"
    if (path.startsWith("/documents")) return "/documents";
    // Signature detail pages
    if (path.startsWith("/signatures/requests")) return "/signatures/requests";
    if (path.startsWith("/signatures/sign")) return "/signatures/requests";
    if (path.startsWith("/signatures")) return "/signatures";
    // Admin sub-pages
    if (path.startsWith("/admin/users")) return "/admin/users";
    if (path.startsWith("/admin/roles")) return "/admin/roles";
    if (path.startsWith("/admin/departments")) return "/admin/departments";
    if (path.startsWith("/admin/folders")) return "/admin/folders";
    if (path.startsWith("/admin/categories")) return "/admin/categories";
    if (path.startsWith("/admin/settings")) return "/admin/settings";
    // Reports
    if (path.startsWith("/reports/document-usage"))
      return "/reports/document-usage";
    if (path.startsWith("/reports/expiry")) return "/reports/expiry";
    if (path.startsWith("/reports/storage")) return "/reports/storage";
    if (path.startsWith("/reports/audit-logs")) return "/reports/audit-logs";
    // Super admin
    if (path.startsWith("/superadmin/organizations"))
      return "/superadmin/organizations";
    if (path.startsWith("/superadmin/analytics"))
      return "/superadmin/analytics";
    if (path.startsWith("/superadmin/revenue"))
      return "/superadmin/revenue";
    if (path.startsWith("/superadmin/all-users"))
      return "/superadmin/all-users";
    if (path.startsWith("/superadmin/subscriptions"))
      return "/superadmin/subscriptions";
    if (path.startsWith("/superadmin/trials"))
      return "/superadmin/trials";
    if (path.startsWith("/superadmin/broadcast"))
      return "/superadmin/broadcast";
    if (path.startsWith("/superadmin/platform-audit-logs"))
      return "/superadmin/platform-audit-logs";
    if (path.startsWith("/superadmin/system-settings"))
      return "/superadmin/system-settings";
    if (path.startsWith("/superadmin/plans"))
      return "/superadmin/plans";
    if (path.startsWith("/superadmin/coupons"))
      return "/superadmin/coupons";
    if (path.startsWith("/superadmin/policy-templates"))
      return "/superadmin/policy-templates";
    if (path.startsWith("/superadmin/contact-messages"))
      return "/superadmin/contact-messages";
    if (path.startsWith("/superadmin/support-tickets"))
      return "/superadmin/support-tickets";
    if (path.startsWith("/superadmin/email-logs"))
      return "/superadmin/email-logs";
    if (path.startsWith("/superadmin/visitor-logs"))
      return "/superadmin/visitor-logs";
    if (path.startsWith("/admin/policy-documents"))
      return "/admin/policy-documents";
    if (path.startsWith("/admin/support-tickets"))
      return "/admin/support-tickets";
    return path;
  };

  const selectedKey = getSelectedKey();

  return (
    <Sider
      collapsible
      collapsed={sidebarCollapsed}
      onCollapse={toggleSidebar}
      style={{
        overflow: "auto",
        height: "100vh",
        position: "fixed",
        left: 0,
        top: 0,
        bottom: 0,
        background: "var(--app-sidebar-bg)",
        borderRight: "1px solid var(--app-sidebar-bg)",
      }}
      theme="dark"
      width={240}
    >
      <div
        style={{
          height: 64,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--app-sidebar-bg)",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          cursor: "pointer",
          // Clip anything wider than the current sider width — without this,
          // during the collapse animation (or any momentary state mismatch
          // between AntD's Sider and our `sidebarCollapsed` store), the full
          // wordmark image can extend past the sider's right edge and bleed
          // into the page content, which the tester reported as "logo cut
          // off".
          overflow: "hidden",
          padding: "0 8px",
        }}
        onClick={() => navigate("/dashboard")}
      >
        {sidebarCollapsed ? (
          <Tooltip title="Dizola" placement="right">
            <span style={{ display: "inline-flex" }}>
              <Logo size="md" iconOnly />
            </span>
          </Tooltip>
        ) : (
          // Cap the wordmark's width to the container so a stale-state render
          // or sub-pixel transition can't push it past the sider edge.
          // `position: relative` + `left` nudges the wordmark 10px left of the
          // container's centre without changing layout, so the clipping and the
          // collapse animation above are unaffected.
          <div style={{ maxWidth: "100%", overflow: "hidden", display: "inline-flex", position: "relative", left: -10 }}>
            <Logo size="lg" />
          </div>
        )}
      </div>

      <ConfigProvider
        theme={{
          components: {
            Menu: {
              // Uniform background for top-level items, expanded sub-menus,
              // and collapsed-mode popups — no more two-tone effect.
              darkItemBg: "var(--app-sidebar-bg)",
              darkSubMenuItemBg: "var(--app-sidebar-bg)",
              darkPopupBg: "var(--app-sidebar-bg)",
              // Selected item highlight + hover. The selected background follows
              // the dashboard colour chosen in the header rather than a
              // hardcoded blue — otherwise picking Violet/Amber repainted every
              // button in the app but left the sidebar's active item blue.
              darkItemSelectedBg: token.colorPrimary,
              darkItemHoverBg: "rgba(255,255,255,0.08)",
            },
          },
        }}
      >
        <Menu
          className="sidebar-menu"
          mode="inline"
          theme="dark"
          selectedKeys={[selectedKey]}
          openKeys={openKeys}
          onOpenChange={handleOpenChange}
          items={menuItems}
          onClick={({ key }) => navigate(key)}
          style={{ borderRight: 0, marginTop: 8, background: "var(--app-sidebar-bg)" }}
        />
      </ConfigProvider>
    </Sider>
  );
};

export default Sidebar;
