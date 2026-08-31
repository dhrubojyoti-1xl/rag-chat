import { useState, useEffect, useCallback, useMemo } from 'react';
import UpgradeGate from '../../components/common/UpgradeGate.jsx';
import {
  Card, Table, Button, Tag, Space, message, Typography,
  Tabs, Modal, Input, Tooltip, Empty, Select, DatePicker,
} from 'antd';
import {
  CheckCircleOutlined, CloseCircleOutlined, ClockCircleOutlined,
  FileTextOutlined, SendOutlined, LoginOutlined,
  DownloadOutlined, ForwardOutlined, SearchOutlined, DownOutlined, FilterFilled,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader.jsx';
import signatureService from '../../services/signature.service.js';
import { useOrgContextStore } from '../../store/orgContextStore.js';
import { getErrorMessage, toastMessages } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';
import { getStoredPageSize, storePageSize } from '../../utils/pageSize.js';

const { Text } = Typography;
const { TextArea } = Input;

// localStorage key for this table's persisted page size.
const PAGE_SIZE_KEY = 'signatureRequests';

const extractArray = (resData) => {
  const d = resData?.data?.data;
  if (!d) return [];
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    // Check for nested arrays (e.g. { signatureRequests: [...] })
    const arr = Object.values(d).find((v) => Array.isArray(v));
    if (arr) return arr;
  }
  return [];
};

const STATUS_CONFIG = {
  pending: { color: 'processing', icon: <ClockCircleOutlined />, label: 'Pending' },
  signed: { color: 'success', icon: <CheckCircleOutlined />, label: 'Signed' },
  declined: { color: 'error', icon: <CloseCircleOutlined />, label: 'Declined' },
  expired: { color: 'warning', icon: <ClockCircleOutlined />, label: 'Expired' },
  forwarded: { color: 'blue', icon: <ForwardOutlined />, label: 'Forwarded' },
};

const SignatureRequests = () => {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('received');
  const [searchText, setSearchText] = useState('');
  // Controlled pagination — survives this page's re-renders (tab switch,
  // search typing) so the rows-per-page selection isn't reset.
  const [tablePage, setTablePage] = useState({ current: 1, pageSize: getStoredPageSize(PAGE_SIZE_KEY) });
  const [declineModal, setDeclineModal] = useState({ open: false, requestId: null });
  const [declineReason, setDeclineReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const { selectedOrgId } = useOrgContextStore();

  // Forward modal state
  const [forwardModal, setForwardModal] = useState({ open: false, requestId: null });
  const [forwardSignerId, setForwardSignerId] = useState(undefined);
  const [forwardNote, setForwardNote] = useState('');
  const [forwardLoading, setForwardLoading] = useState(false);
  const [eligibleSigners, setEligibleSigners] = useState([]);
  const [signersLoading, setSignersLoading] = useState(false);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const params = { type: activeTab };
      const res = await signatureService.getRequests(params);
      setRequests(extractArray(res));
    } catch {
      message.error('Unable to load signature requests. Please try again.');
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, selectedOrgId]);

  useEffect(() => { fetchRequests(); }, [fetchRequests]);

  const handleDownloadSigned = async (requestId, docTitle) => {
    try {
      message.loading({ content: 'Downloading signed document...', key: 'download' });
      const res = await signatureService.downloadSigned(requestId);
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${docTitle || 'document'} (signed).pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      message.success({ content: 'Signature downloaded successfully.', key: 'download' });
    } catch (error) {
      message.error({ content: getErrorMessage(error, 'Failed to download signed document.'), key: 'download' });
    }
  };

  const handleDecline = async () => {
    if (!declineModal.requestId) return;
    setActionLoading(true);
    try {
      await signatureService.declineSignature(declineModal.requestId, { reason: declineReason });
      message.success(toastMessages.signatureDeclined);
      setDeclineModal({ open: false, requestId: null });
      setDeclineReason('');
      fetchRequests();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to decline.'));
    } finally {
      setActionLoading(false);
    }
  };

  // Forward handlers
  const handleOpenForwardModal = async (requestId) => {
    // Capture the original requester so we can exclude them from the signer
    // list — a request should only move to a *different* authority, never loop
    // back to the person who created it (bug 0014087).
    const req = requests.find((x) => x.id === requestId);
    const requesterId = req?.requester?.id || req?.requestedBy || null;
    setForwardModal({ open: true, requestId, requesterId });
    setForwardSignerId(undefined);
    setForwardNote('');
    setSignersLoading(true);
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
      setEligibleSigners(users);
    } catch {
      message.error('Unable to load eligible signers. Please try again.');
      setEligibleSigners([]);
    } finally {
      setSignersLoading(false);
    }
  };

  const handleForward = async () => {
    if (!forwardModal.requestId || !forwardSignerId) {
      message.warning('Please select a signer to forward to.');
      return;
    }
    setForwardLoading(true);
    try {
      await signatureService.forwardRequest(forwardModal.requestId, {
        signerUserId: forwardSignerId,
        note: forwardNote || undefined,
      });
      message.success('Signature request forwarded successfully.');
      setForwardModal({ open: false, requestId: null });
      setForwardSignerId(undefined);
      setForwardNote('');
      fetchRequests();
    } catch (error) {
      message.error(getErrorMessage(error, 'Failed to forward request.'));
    } finally {
      setForwardLoading(false);
    }
  };

  // Memoized so its reference is stable across the page's frequent re-renders
  // (socket notifications, org-context updates). An unstable dataSource forces
  // the Table — and its open page-size popup — to reconcile and close mid-click.
  const filteredRequests = useMemo(() => requests.filter((r) => {
    if (!searchText.trim()) return true;
    const search = searchText.toLowerCase();
    const docName = (r.document?.title || '').toLowerCase();
    const person = activeTab === 'received' ? r.requester : r.signer;
    const personName = person ? `${person.firstName} ${person.lastName}`.toLowerCase() : '';
    const status = (r.status || '').toLowerCase();
    return docName.includes(search) || personName.includes(search) || status.includes(search);
  }), [requests, searchText, activeTab]);

  // Distinct requesters/signers (for the current tab) → person column filter.
  const personFilters = useMemo(() => {
    const names = new Set();
    requests.forEach((r) => {
      const p = activeTab === 'received' ? r.requester : r.signer;
      if (p) names.add(`${p.firstName} ${p.lastName}`.trim());
    });
    return Array.from(names).sort().map((n) => ({ text: n, value: n }));
  }, [requests, activeTab]);

  const columns = [
    {
      title: 'Sr. No.',
      key: 'srNo',
      width: 70,
      align: 'center',
      render: (_, __, index) =>
        (tablePage.current - 1) * tablePage.pageSize + index + 1,
    },
    {
      title: 'Document Name', key: 'document', sorter: (a, b) => (a.document?.title || '').localeCompare(b.document?.title || ''),
      render: (_, r) => (
        <Space>
          <FileTextOutlined style={{ color: '#1890ff' }} />
          <Text strong>{r.document?.title || 'Unknown'}</Text>
        </Space>
      ),
    },
    {
      title: activeTab === 'received' ? 'Requested By' : 'Signer',
      key: 'person',
      filters: personFilters,
      filterSearch: true,
      onFilter: (value, r) => {
        const p = activeTab === 'received' ? r.requester : r.signer;
        return !!p && `${p.firstName} ${p.lastName}`.trim() === value;
      },
      render: (_, r) => {
        const person = activeTab === 'received' ? r.requester : r.signer;
        return person ? `${person.firstName} ${person.lastName}` : 'Unknown';
      },
    },
    {
      title: 'Status', key: 'status', width: 120,
      // Filter only — alphabetic sort on a status string is not meaningful
      // ("declined" < "pending" < "signed" tells the user nothing), and
      // showing both a sort caret AND a filter funnel on the same column
      // looked inconsistent with every other column in the table.
      filters: [
        { text: 'Pending', value: 'pending' },
        { text: 'Signed', value: 'signed' },
        { text: 'Declined', value: 'declined' },
        { text: 'Forwarded', value: 'forwarded' },
        { text: 'Expired', value: 'expired' },
      ],
      onFilter: (value, record) => record.status === value,
      render: (_, r) => {
        const cfg = STATUS_CONFIG[r.status] || STATUS_CONFIG.pending;
        // Forwarded rows whose downstream chain has reached a terminal state
        // (signed / declined / expired) get a secondary tag, so users can
        // see the actual outcome at a glance instead of forever-"Forwarded".
        const chainStatus = r.forwardedChain?.terminalStatus;
        if (r.status === 'forwarded' && chainStatus && chainStatus !== 'pending') {
          const chainCfg = STATUS_CONFIG[chainStatus] || STATUS_CONFIG.pending;
          const tooltip = r.forwardedChain?.terminalSignerName
            ? `${chainCfg.label} by ${r.forwardedChain.terminalSignerName}`
            : chainCfg.label;
          return (
            <Space size={4} wrap>
              <Tag color={cfg.color} icon={cfg.icon}>{cfg.label}</Tag>
              <Tooltip title={tooltip}>
                <Tag color={chainCfg.color} icon={chainCfg.icon}>{chainCfg.label}</Tag>
              </Tooltip>
            </Space>
          );
        }
        return <Tag color={cfg.color} icon={cfg.icon}>{cfg.label}</Tag>;
      },
    },
    {
      // Sort-only. Previously showed BOTH a sort caret AND a filter funnel,
      // and to a user scanning the header the two icons read as "double
      // filter". Sort covers the common need (see newest / oldest first);
      // filtering by a specific day was low-value here because the search
      // box above already narrows the visible list.
      title: 'Requested At', dataIndex: 'createdAt', key: 'createdAt', width: 170, sorter: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
      render: (d) => formatDateTime(d),
    },
    {
      title: 'Signed At', dataIndex: 'signedAt', key: 'signedAt', width: 170, sorter: (a, b) => new Date(a.signedAt || 0) - new Date(b.signedAt || 0),
      render: (d) => formatDateTime(d),
    },
    {
      title: 'Reason', key: 'reason', width: 160,
      render: (_, r) => {
        // Prefer the reason the requester entered when creating the request.
        // Fall back to the signer's decline reason / forward note so the column
        // still conveys context for requests created before reasons existed.
        const value =
          r.reason
          || (r.status === 'declined' ? r.declineReason : null)
          || (r.status === 'forwarded' ? r.forwardNote : null);
        if (!value) return <Text type="secondary">-</Text>;
        const truncated = value.length > 30 ? `${value.substring(0, 30)}...` : value;
        return (
          <Tooltip title={value}>
            <Text type="secondary" style={{ fontSize: 12 }}>{truncated}</Text>
          </Tooltip>
        );
      },
    },
    {
      title: 'Actions', key: 'actions', width: 220, align: 'center',
      render: (_, r) => {
        if (activeTab === 'received' && r.status === 'pending') {
          return (
            <Space size="small">
              <Button type="primary" size="small" onClick={() => navigate(`/signatures/sign/${r.id}`)}>
                Sign
              </Button>
              <Tooltip title="Forward to another signer">
                <Button size="small" icon={<ForwardOutlined />} onClick={() => handleOpenForwardModal(r.id)}>
                  Forward
                </Button>
              </Tooltip>
              <Button danger size="small" onClick={() => setDeclineModal({ open: true, requestId: r.id })}>
                Decline
              </Button>
            </Space>
          );
        }
        if (r.status === 'signed') {
          return (
            <Tooltip title="Download Signed Document">
              <Button
                type="text"
                size="small"
                icon={<DownloadOutlined style={{ color: '#52c41a' }} />}
                onClick={() => handleDownloadSigned(r.id, r.document?.title)}
              />
            </Tooltip>
          );
        }
        // If a user forwarded a request and the downstream signer eventually
        // signed it, surface the signed PDF here too — otherwise the
        // forwarder has no way to verify the document was completed.
        if (
          r.status === 'forwarded' &&
          r.forwardedChain?.terminalStatus === 'signed' &&
          r.forwardedChain?.terminalRequestId
        ) {
          return (
            <Tooltip title="Download Signed Document">
              <Button
                type="text"
                size="small"
                icon={<DownloadOutlined style={{ color: '#52c41a' }} />}
                onClick={() => handleDownloadSigned(r.forwardedChain.terminalRequestId, r.document?.title)}
              />
            </Tooltip>
          );
        }
        return <Text type="secondary">-</Text>;
      },
    },
  ];

  return (
    <UpgradeGate feature="esignatures" mode="page">
    <div>
      <PageHeader
        title="Signature Requests"
        subtitle="Manage incoming and outgoing signature requests"
        breadcrumbs={[{ label: 'E-Signatures' }, { label: 'Signature Requests' }]}
      />

      <Card>
        <Tabs
          activeKey={activeTab}
          onChange={(key) => {
            // Clear the current rows immediately on tab switch. The person column
            // renders requester vs signer based on activeTab, so keeping the
            // previous tab's rows while the new fetch is in flight showed
            // mismatched (lagging) names for a frame (bug 0013600). Flip the
            // loading flag in the same batch so the table shows its spinner
            // right away instead of a brief "No data" flash before the fetch.
            setRequests([]);
            setLoading(true);
            setActiveTab(key);
            setSearchText('');
          }}
          items={[
            { key: 'received', label: <Space><LoginOutlined />Received</Space> },
            { key: 'sent', label: <Space><SendOutlined />Sent</Space> },
          ]}
          tabBarExtraContent={
            <Input
              placeholder="Search..."
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              allowClear
              maxLength={100}
              style={{ width: 250 }}
            />
          }
        />

        <Table
          columns={columns}
          dataSource={filteredRequests}
          rowKey="id"
          loading={loading}
          showSorterTooltip={{ target: 'sorter-icon' }}
          pagination={{
            current: tablePage.current,
            pageSize: tablePage.pageSize,
            showSizeChanger: { showSearch: false },
            showTotal: (t) => `Total ${t} requests`,
            pageSizeOptions: ['10', '20', '50', '100'],
            onChange: (current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current, pageSize }); },
            onShowSizeChange: (_current, pageSize) => { storePageSize(PAGE_SIZE_KEY, pageSize); setTablePage({ current: 1, pageSize }); },
          }}
          locale={{
            emptyText: (
              <Empty
                description={
                  searchText ? (
                    <span style={{ display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                      No results matching &quot;{searchText.length > 40 ? `${searchText.slice(0, 40)}…` : searchText}&quot;.
                    </span>
                  ) : (
                    `No ${activeTab} signature requests.`
                  )
                }
              />
            ),
          }}
        />
      </Card>

      {/* Decline Modal */}
      <Modal
        title="Decline Signature Request"
        open={declineModal.open}
        onCancel={() => { setDeclineModal({ open: false, requestId: null }); setDeclineReason(''); }}
        onOk={handleDecline}
        okText="Decline"
        okButtonProps={{ danger: true, loading: actionLoading }}
      >
        <Text>Are you sure you want to decline this signature request?</Text>
        <TextArea
          style={{ marginTop: 12, minHeight: 80, maxHeight: 200, resize: 'vertical' }}
          placeholder="Reason for Declining (Optional)"
          value={declineReason}
          onChange={(e) => setDeclineReason(e.target.value)}
          rows={3}
          maxLength={500}
        />
      </Modal>

      {/* Forward Modal */}
      <Modal
        title={<><ForwardOutlined style={{ marginInlineEnd: 6 }} />Forward Signature Request</>}
        open={forwardModal.open}
        onCancel={() => { setForwardModal({ open: false, requestId: null }); setForwardSignerId(undefined); setForwardNote(''); }}
        onOk={handleForward}
        okText="Forward"
        confirmLoading={forwardLoading}
        okButtonProps={{ disabled: !forwardSignerId }}
      >
        <Text style={{ display: 'block', marginBottom: 16 }}>
          Forward this signature request to another user for signing.
        </Text>
        <Text strong style={{ display: 'block', marginBottom: 4 }}>Select Signer<span style={{ color: '#ff4d4f' }}> *</span></Text>
        <Select
          placeholder="Search and select a signer..."
          showSearch
          // Pin the dropdown caret as the suffix so antd doesn't swap in the
          // SearchOutlined magnifier while the search box is focused/typing.
          suffixIcon={<DownOutlined />}
          optionFilterProp="label"
          loading={signersLoading}
          value={forwardSignerId}
          onChange={setForwardSignerId}
          style={{ width: '100%', marginBottom: 16 }}
          options={eligibleSigners
            .filter((u) => u.id !== forwardModal.requesterId)
            .map((u) => ({
              value: u.id,
              label: `${u.firstName} ${u.lastName} (${u.email})${u.role?.name ? ` - ${u.role.name}` : ''}`,
            }))}
        />
        <Text strong style={{ display: 'block', marginBottom: 4 }}>Note (Optional)</Text>
        <TextArea
          placeholder="Add a note for the new signer..."
          value={forwardNote}
          onChange={(e) => setForwardNote(e.target.value)}
          rows={3}
          maxLength={500}
        />
      </Modal>
    </div>
    </UpgradeGate>
  );
};

export default SignatureRequests;
