import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Card, Typography, Row, Col, Switch, Select, InputNumber, Input,
  Button, Tag, Space, message, Spin, Tooltip, Table, Popconfirm, Alert,
} from 'antd';
import {
  LockOutlined, FileProtectOutlined, LinkOutlined,
  KeyOutlined, CopyOutlined,
  DeleteOutlined, CheckCircleOutlined, CloseCircleOutlined,EyeOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import orgSettingsService from '../../services/orgSettings.service.js';
import documentService from '../../services/document.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { getErrorMessage, toastMessages } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';
import { useNavigate } from 'react-router-dom';

const { Text } = Typography;

// Style for setting row
const settingRowStyle = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '14px 0',
  borderBottom: '1px solid #f5f5f5',
};

const settingLabelStyle = {
  display: 'flex',
  flexDirection: 'column',
};

// A document is expired when it's flagged 'expired' or its expiry date has
// passed. Expired documents shouldn't get new time-bound secure links, so they
// are excluded from the generator's Document picker. Mirrors the backend's
// withEffectiveStatus() reconciliation so the check is correct even if the
// stored status hasn't been reconciled yet.
const isDocumentExpired = (doc) => {
  if (!doc) return false;
  if (doc.status === 'expired') return true;
  return !!doc.expiryDate && Date.now() > new Date(doc.expiryDate).getTime();
};

const OrgSettings = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [documents, setDocuments] = useState([]);

  // Authentication settings
  const [require2fa, setRequire2fa] = useState(true);
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [sessionTimeout, setSessionTimeout] = useState(30);

  // Document Security settings
  const [fileWatermark, setFileWatermark] = useState(false);
  const [downloadRestriction, setDownloadRestriction] = useState(false);
  const [printRestriction, setPrintRestriction] = useState(false);
  const [copyProtection, setCopyProtection] = useState(false);

  // Secure Link Generator
  const [linkDocumentId, setLinkDocumentId] = useState(null);
  // Default 24h — kept consistent with the Generate Link popup on the
  // Document Detail page (DocumentDetail.jsx initialValues.expiryHours).
  const [linkExpiry, setLinkExpiry] = useState(24);
  const [linkAccess, setLinkAccess] = useState('view');
  const [linkPassword, setLinkPassword] = useState('');
  const [linkPasswordEnabled, setLinkPasswordEnabled] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState([]);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [activeLinks, setActiveLinks] = useState([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  // Controlled pagination for the Active Secure Links table. Keeping page +
  // size in state makes the rows-per-page selector survive the frequent
  // re-renders of this settings page (a fresh inline `pageSize` would
  // otherwise reset the size back to 10 on every re-render).
  const [linkPage, setLinkPage] = useState({ current: 1, pageSize: 10 });

  const { selectedOrgId } = useOrgContextStore();

  const navigate = useNavigate();

  // Password Policy
  const [minLength, setMinLength] = useState(8);
  const [requireUppercase, setRequireUppercase] = useState(true);
  const [requireNumbers, setRequireNumbers] = useState(true);
  const [requireSpecialChars, setRequireSpecialChars] = useState(false);
  // Debounces the Min Length save so holding/clicking the stepper doesn't fire
  // a save (and a success toast) on every single increment.
  const policySaveTimer = useRef(null);

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await orgSettingsService.getAll();
      const data = res.data?.data?.settings || res.data?.data || {};

      // Authentication
      if (data.authentication) {
        setRequire2fa(data.authentication.require2fa ?? true);
        setSsoEnabled(data.authentication.ssoEnabled ?? false);
        setSessionTimeout(data.authentication.sessionTimeout ?? 30);
      }

      // Document Security
      if (data.documentSecurity) {
        setFileWatermark(data.documentSecurity.fileWatermark ?? false);
        setDownloadRestriction(data.documentSecurity.downloadRestriction ?? false);
        setPrintRestriction(data.documentSecurity.printRestriction ?? false);
        setCopyProtection(data.documentSecurity.copyProtection ?? false);
      }

      // Password Policy
      if (data.passwordPolicy) {
        setMinLength(data.passwordPolicy.minLength ?? 8);
        setRequireUppercase(data.passwordPolicy.requireUppercase ?? true);
        setRequireNumbers(data.passwordPolicy.requireNumbers ?? true);
        setRequireSpecialChars(data.passwordPolicy.requireSpecialChars ?? false);
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId]);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await documentService.getAll({ limit: 100 });
      const data = res.data?.data || res.data;
      setDocuments(data.data || []);
    } catch {
      setDocuments([]);
    }
  }, [selectedOrgId]);

  const fetchActiveLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await orgSettingsService.getSecureLinks();
      setActiveLinks(res.data?.data?.links || []);
    } catch {
      setActiveLinks([]);
    } finally {
      setLoadingLinks(false);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    fetchSettings();
    fetchDocuments();
    fetchActiveLinks();
  }, [fetchSettings, fetchDocuments, fetchActiveLinks]);

  // Drop any pending Min Length save if the page unmounts mid-adjustment.
  useEffect(() => () => { if (policySaveTimer.current) clearTimeout(policySaveTimer.current); }, []);

  const handleSaveSettings = async (section, values) => {
    setSaving(true);
    try {
      await orgSettingsService.updateAll({ [section]: values });
      message.success(toastMessages.settingsUpdated);
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  // Auto-save handlers for each section
  const saveAuthentication = (overrides = {}) => {
    handleSaveSettings('authentication', {
      require2fa, ssoEnabled, sessionTimeout, ...overrides,
    });
  };

  const saveDocumentSecurity = (overrides = {}) => {
    handleSaveSettings('documentSecurity', {
      fileWatermark, downloadRestriction, printRestriction, copyProtection, ...overrides,
    });
  };

  const savePasswordPolicy = (overrides = {}) => {
    // Any explicit save supersedes a pending debounced Min Length save, so a
    // toggle right after nudging the stepper doesn't cause a second toast.
    if (policySaveTimer.current) { clearTimeout(policySaveTimer.current); policySaveTimer.current = null; }
    handleSaveSettings('passwordPolicy', {
      minLength, requireUppercase, requireNumbers, requireSpecialChars, ...overrides,
    });
  };

  // Min Length: reflect the new value instantly, but debounce the actual save so
  // the "Settings updated" toast shows once — after the user stops adjusting —
  // instead of on every arrow click.
  const handleMinLengthChange = (val) => {
    if (!val) return;
    setMinLength(val);
    if (policySaveTimer.current) clearTimeout(policySaveTimer.current);
    policySaveTimer.current = setTimeout(() => {
      policySaveTimer.current = null;
      savePasswordPolicy({ minLength: val });
    }, 700);
  };

  // Validate password against the current password policy
  const validateLinkPassword = (pwd) => {
    if (!pwd) return [];
    const errors = [];
    if (pwd.length < minLength) errors.push(`At least ${minLength} characters.`);
    if (requireUppercase && !/[A-Z]/.test(pwd)) errors.push('At least one uppercase letter.');
    if (requireNumbers && !/\d/.test(pwd)) errors.push('At least one number.');
    if (requireSpecialChars && !/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(pwd)) errors.push('At least one special character.');
    return errors;
  };

  const handleLinkPasswordChange = (val) => {
    setLinkPassword(val);
    setPasswordErrors(validateLinkPassword(val));
  };

  const handleGenerateLink = async () => {
    if (!linkDocumentId) {
      message.warning('Please select a document to continue.');
      return;
    }
    // Validate password if enabled
    if (linkPasswordEnabled && linkPassword) {
      const errors = validateLinkPassword(linkPassword);
      if (errors.length > 0) {
        setPasswordErrors(errors);
        message.warning('Your password does not meet the required policy.');
        return;
      }
    }
    setGeneratingLink(true);
    try {
      const payload = {
        documentId: linkDocumentId,
        expiryHours: linkExpiry,
        accessLevel: linkAccess,
      };
      if (linkPasswordEnabled && linkPassword) {
        payload.password = linkPassword;
      }
      const res = await orgSettingsService.generateSecureLink(payload);
      const link = res.data?.data?.link;
      if (link?.token) {
        const url = `${window.location.origin}/share/${link.token}`;
        setGeneratedUrl(url);
        await navigator.clipboard.writeText(url);
        message.success(toastMessages.shareLinkCreated);
        setLinkPassword('');
        setLinkPasswordEnabled(false);
        setPasswordErrors([]);
        fetchActiveLinks();
      } else {
        message.success(toastMessages.shareLinkCreated);
      }
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to generate link'));
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleRevokeLink = async (id) => {
    try {
      await orgSettingsService.revokeSecureLink(id);
      message.success(toastMessages.shareLinkDeleted);
      fetchActiveLinks();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to delete link'));
    }
  };

  const handleCopyUrl = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      message.success('Link copied to clipboard.');
    } catch {
      message.error('Unable to copy to clipboard.');
    }
  };

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: 80 }}>
        <Spin size="large" />
      </div>
    );
  }

  // Active links table columns
  const linkColumns = [
    {
      title: 'Document Name',
      dataIndex: ['document', 'title'],
      key: 'doc',
      ellipsis: true,
    },
    {
      title: 'Access',
      dataIndex: 'permissions',
      key: 'access',
      width: 200,
      render: (v, record) => (
        <Space size={6} style={{ whiteSpace: 'nowrap' }}>
          <Tag color={v === 'download' ? 'blue' : 'green'} style={{ margin: 0 }}>
            {v === 'download' ? 'View and Download' : 'View'}
          </Tag>
          {record.passwordHash && (
            <Tooltip title="Password Protected">
              <LockOutlined style={{ color: '#faad14', fontSize: 13 }} />
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: 'Expiry',
      dataIndex: 'expiresAt',
      key: 'expires',
      width: 170,
      // Sort by expiry timestamp. Links with no expiry (never expire) are
      // treated as the furthest-future date so they sort last in ascending.
      sorter: (a, b) => {
        const ta = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
        const tb = b.expiresAt ? new Date(b.expiresAt).getTime() : Infinity;
        return ta - tb;
      },
      // Filter to quickly see which links are still usable vs expired.
      filters: [
        { text: 'Active', value: 'active' },
        { text: 'Expired', value: 'expired' },
      ],
      onFilter: (value, record) => {
        const exp = record.expiresAt ? new Date(record.expiresAt) : null;
        const isExpired = exp ? exp < new Date() : false;
        return value === 'expired' ? isExpired : !isExpired;
      },
      render: (d) => {
        if (!d) return <Text type="secondary" style={{ fontSize: 12 }}>Never</Text>;
        const exp = new Date(d);
        const now = new Date();
        const isExpired = exp < now;
        return (
          <Text type={isExpired ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
            {isExpired ? 'Expired' : formatDateTime(exp)}
          </Text>
        );
      },
    },
    {
      title: 'Views',
      dataIndex: 'accessCount',
      key: 'views',
      width: 60,
      align: 'center',
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 95,
      render: (_, record) => (
        <Space size="small">
           <Tooltip title="View">
            <Button
              type="text"
              size="small"
              icon={<EyeOutlined style={{ color: "#8c8c8c" }} />}
              onClick={() => navigate(`/admin/document/${record.documentId}`)}
            />
          </Tooltip>
          <Tooltip title="Copy Link">
            <Button
              type="text"
              size="small"
              icon={<CopyOutlined style={{ color: '#1890ff' }} />}
              onClick={() => handleCopyUrl(`${window.location.origin}/share/${record.token}`)}
            />
          </Tooltip>
          <Popconfirm
            title="Delete this secure link?"
            description="The link will stop working immediately and cannot be undone."
            okText="Delete"
            cancelText="Cancel"
            okButtonProps={{ danger: true }}
            placement="left"
            onConfirm={() => handleRevokeLink(record.id)}
          >
            <Button
              type="text"
              size="small"
              title="Delete"
              icon={<DeleteOutlined style={{ color: '#ff4d4f' }} />}
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Security Settings"
        subtitle="Configure organisation security policies and preferences"
        breadcrumbs={[{ label: 'Administration' }, { label: 'Security Settings' }]}
      />

      {/* Row 1: Authentication + Document Security */}
      <Row gutter={[20, 20]}>
        <Col xs={24} lg={12}>
          <Card
            title={<Space><LockOutlined style={{ color: '#1890ff' }} /><span>Authentication</span></Space>}
            style={{ borderRadius: 12, height: '100%' }}
            bodyStyle={{ padding: '8px 24px 16px' }}
          >
            <div style={settingRowStyle}>
              <div style={settingLabelStyle}>
                <Text strong>Two-Factor Authentication</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>Require 2FA for all users</Text>
              </div>
              <Switch
                checked={require2fa}
                onChange={(val) => { setRequire2fa(val); saveAuthentication({ require2fa: val }); }}
              />
            </div>

            <div style={{ ...settingRowStyle, borderBottom: 'none' }}>
              <div style={settingLabelStyle}>
                <Text strong>Session Timeout</Text>
              </div>
              <Select
                value={sessionTimeout}
                onChange={(val) => { setSessionTimeout(val); saveAuthentication({ sessionTimeout: val }); }}
                style={{ width: 120 }}
                options={[
                  { value: 15, label: '15 min' },
                  { value: 30, label: '30 min' },
                  { value: 60, label: '1 hour' },
                  { value: 120, label: '2 hours' },
                  { value: 480, label: '8 hours' },
                ]}
              />
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            title={<Space><FileProtectOutlined style={{ color: '#52c41a' }} /><span>Document Security</span></Space>}
            style={{ borderRadius: 12, height: '100%' }}
            bodyStyle={{ padding: '8px 24px 16px' }}
          >
            <div style={settingRowStyle}>
              <div style={settingLabelStyle}>
                <Text strong>File Watermark</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>Add watermarks to documents</Text>
              </div>
              <Switch
                checked={fileWatermark}
                onChange={(val) => { setFileWatermark(val); saveDocumentSecurity({ fileWatermark: val }); }}
              />
            </div>

            <div style={settingRowStyle}>
              <div style={settingLabelStyle}>
                <Text strong>Download Restriction</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>Restrict downloads by role</Text>
              </div>
              <Switch
                checked={downloadRestriction}
                onChange={(val) => { setDownloadRestriction(val); saveDocumentSecurity({ downloadRestriction: val }); }}
              />
            </div>

            <div style={settingRowStyle}>
              <div style={settingLabelStyle}>
                <Text strong>Print Restriction</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Discourages printing inside the document viewer. Cannot prevent screenshots,
                  downloads, or printing from an external application.
                </Text>
              </div>
              <Switch
                checked={printRestriction}
                onChange={(val) => { setPrintRestriction(val); saveDocumentSecurity({ printRestriction: val }); }}
              />
            </div>

            <div style={{ ...settingRowStyle, borderBottom: 'none' }}>
              <div style={settingLabelStyle}>
                <Text strong>Copy Protection</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Discourages text selection and copying inside the document viewer. Cannot prevent
                  screenshots or copying from a downloaded file.
                </Text>
              </div>
              <Switch
                checked={copyProtection}
                onChange={(val) => { setCopyProtection(val); saveDocumentSecurity({ copyProtection: val }); }}
              />
            </div>

            <Alert
              type="info"
              showIcon
              style={{ marginTop: 12 }}
              message="For guaranteed protection, use File Watermark and Download Restriction — those are enforced on the server. Print and Copy protection are viewer-only deterrents."
            />
          </Card>
        </Col>
      </Row>

      {/* Row 2: Time-Bound Secure Link Generator */}
      <Card
        title={<Space><LinkOutlined style={{ color: '#722ed1' }} /><span>Time-Bound Secure Link Generator</span></Space>}
        style={{ borderRadius: 12, marginTop: 20 }}
        bodyStyle={{ padding: '16px 24px' }}
      >
        <Row gutter={16} align="top">
          <Col xs={24} md={6}>
            <div style={{ marginBottom: 8, height: 22, display: 'flex', alignItems: 'center' }}>
              <Text strong style={{ fontSize: 12, textTransform: 'uppercase', color: '#8c8c8c' }}>Document</Text>
            </div>
            <Select
              placeholder="Select Document..."
              value={linkDocumentId}
              onChange={setLinkDocumentId}
              style={{ width: '100%' }}
              showSearch
              optionFilterProp="label"
              allowClear
              options={documents
                .filter((d) => !isDocumentExpired(d))
                .map((d) => ({ value: d.id, label: d.title }))}
            />
          </Col>
          <Col xs={24} md={4}>
            <div style={{ marginBottom: 8, height: 22, display: 'flex', alignItems: 'center' }}>
              <Text strong style={{ fontSize: 12, textTransform: 'uppercase', color: '#8c8c8c' }}>Expiry</Text>
            </div>
            <Select
              value={linkExpiry}
              onChange={setLinkExpiry}
              style={{ width: '100%' }}
              options={[
                { value: 1, label: '1 hour' },
                { value: 6, label: '6 hours' },
                { value: 24, label: '24 hours' },
                { value: 72, label: '3 days' },
                { value: 168, label: '7 days' },
                { value: 720, label: '30 days' },
              ]}
            />
          </Col>
          <Col xs={24} md={4}>
            <div style={{ marginBottom: 8, height: 22, display: 'flex', alignItems: 'center' }}>
              <Text strong style={{ fontSize: 12, textTransform: 'uppercase', color: '#8c8c8c' }}>Access</Text>
            </div>
            <Select
              value={linkAccess}
              onChange={setLinkAccess}
              style={{ width: '100%' }}
              options={[
                { value: 'view', label: 'View Only' },
                { value: 'download', label: 'View & Download' },
              ]}
            />
          </Col>
          <Col xs={24} md={5}>
            <div style={{ marginBottom: 8, height: 22, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text strong style={{ fontSize: 12, textTransform: 'uppercase', color: '#8c8c8c' }}>Password</Text>
              <Switch
                size="small"
                checked={linkPasswordEnabled}
                onChange={(val) => {
                  setLinkPasswordEnabled(val);
                  if (!val) { setLinkPassword(''); setPasswordErrors([]); }
                }}
              />
            </div>
            <Input.Password
              placeholder={linkPasswordEnabled ? 'Set password...' : 'No password'}
              value={linkPassword}
              onChange={(e) => handleLinkPasswordChange(e.target.value)}
              disabled={!linkPasswordEnabled}
              style={{ width: '100%' }}
            />
            {/* Password policy validation errors — shown under the password field */}
            {linkPasswordEnabled && passwordErrors.length > 0 && (
              <div style={{ marginTop: 6 }}>
                {passwordErrors.map((err, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                    <CloseCircleOutlined style={{ color: '#ff4d4f', fontSize: 12 }} />
                    <Text type="danger" style={{ fontSize: 12 }}>{err}</Text>
                  </div>
                ))}
              </div>
            )}
            {linkPasswordEnabled && linkPassword && passwordErrors.length === 0 && (
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircleOutlined style={{ color: '#52c41a', fontSize: 12 }} />
                <Text type="success" style={{ fontSize: 12, color: '#52c41a' }}>Password meets policy requirements.</Text>
              </div>
            )}
          </Col>
          <Col xs={24} md={5}>
            {/* Invisible label spacer to align the button with the other inputs */}
            <div style={{ marginBottom: 8, height: 22 }} aria-hidden="true" />
            <Button
              type="primary"
              icon={<LinkOutlined />}
              onClick={handleGenerateLink}
              loading={generatingLink}
              style={{
                background: '#722ed1',
                borderColor: '#722ed1',
                borderRadius: 6,
                width: '100%',
              }}
            >
              Generate Link
            </Button>
          </Col>
        </Row>

        {/* Generated link display */}
        {generatedUrl && (
          <div style={{
            marginTop: 16,
            padding: '10px 14px',
            background: '#f6ffed',
            border: '1px solid #b7eb8f',
            borderRadius: 8,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}>
            <CheckCircleOutlined style={{ color: '#52c41a', fontSize: 16 }} />
            <Text copyable style={{ flex: 1, fontSize: 13, fontFamily: 'monospace', wordBreak: 'break-all' }}>
              {generatedUrl}
            </Text>
          </div>
        )}

        {/* Active links table */}
        {activeLinks.length > 0 && (
          <div style={{ marginTop: 20 }}>
            <Text strong style={{ fontSize: 14, display: 'block', marginBottom: 10 }}>
              Active Secure Links ({activeLinks.length})
            </Text>
            <Table
              columns={linkColumns}
              dataSource={activeLinks}
              rowKey="id"
              loading={loadingLinks}
              size="small"
              showSorterTooltip={{ target: 'sorter-icon' }}
              // Always render pagination (with the rows-per-page dropdown) so
              // this table is consistent with every other table in the app —
              // previously it was hidden entirely when there were <= 10 rows.
              // Controlled via `linkPage` state so the chosen page size isn't
              // reset by this page's frequent re-renders.
              pagination={{
                current: linkPage.current,
                pageSize: linkPage.pageSize,
                showSizeChanger: { showSearch: false },
                showTotal: (t) => `Total ${t} links`,
                pageSizeOptions: ['10', '20', '50', '100'],
                onChange: (current, pageSize) => setLinkPage({ current, pageSize }),
                onShowSizeChange: (_current, pageSize) => setLinkPage({ current: 1, pageSize }),
              }}
              scroll={linkPage.pageSize > 10 || activeLinks.length > 10 ? { y: 400 } : undefined}
              style={{ fontSize: 13 }}
            />
          </div>
        )}
      </Card>

      {/* Row 3: Password Policy — full-width horizontal layout */}
      <Card
        title={<Space><KeyOutlined style={{ color: '#f5222d' }} /><span>Password Policy</span></Space>}
        extra={<Text type="secondary" style={{ fontSize: 11 }}>Applied to secure link passwords</Text>}
        style={{ borderRadius: 12, marginTop: 20 }}
        bodyStyle={{ padding: '16px 24px' }}
      >
        <Row gutter={[32, 16]} align="middle">
          <Col xs={24} sm={12} lg={6}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fafafa', borderRadius: 8 }}>
              <div>
                <Text strong style={{ display: 'block' }}>Min Length</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>Character count</Text>
              </div>
              <InputNumber
                min={6}
                max={32}
                value={minLength}
                onChange={handleMinLengthChange}
                style={{ width: 60 }}
              />
            </div>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fafafa', borderRadius: 8 }}>
              <div>
                <Text strong style={{ display: 'block' }}>Uppercase</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>A-Z required</Text>
              </div>
              <Switch
                checked={requireUppercase}
                onChange={(val) => { setRequireUppercase(val); savePasswordPolicy({ requireUppercase: val }); }}
              />
            </div>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fafafa', borderRadius: 8 }}>
              <div>
                <Text strong style={{ display: 'block' }}>Numbers</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>0-9 required</Text>
              </div>
              <Switch
                checked={requireNumbers}
                onChange={(val) => { setRequireNumbers(val); savePasswordPolicy({ requireNumbers: val }); }}
              />
            </div>
          </Col>
          <Col xs={24} sm={12} lg={6}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fafafa', borderRadius: 8 }}>
              <div>
                <Text strong style={{ display: 'block' }}>Special Chars</Text>
                <Text type="secondary" style={{ fontSize: 11 }}>!@#$ required</Text>
              </div>
              <Switch
                checked={requireSpecialChars}
                onChange={(val) => { setRequireSpecialChars(val); savePasswordPolicy({ requireSpecialChars: val }); }}
              />
            </div>
          </Col>
        </Row>
      </Card>
    </div>
  );
};

export default OrgSettings;
