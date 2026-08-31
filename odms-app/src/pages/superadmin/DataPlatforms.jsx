import { useEffect, useState } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Select, Switch, Tag, Typography,
  Space, Alert, Tooltip, Popconfirm, message, Empty, Spin,
} from 'antd';
import {
  ApiOutlined, PlusOutlined, KeyOutlined, CopyOutlined, DeleteOutlined,
  StopOutlined, ReloadOutlined,
} from '@ant-design/icons';
import dataPlatformService from '../../services/dataPlatform.service.js';
import { getErrorMessage } from '../../utils/validation.js';
import { formatDateTime } from '../../utils/helpers.js';

const { Title, Text, Paragraph } = Typography;

/**
 * Master Admin → Data Platforms. Manage external consumers (e.g. SoftwareWatch)
 * and their scoped API keys for the read-only cross-tenant gateway. Raw keys are
 * shown exactly once at creation and can never be retrieved again.
 */
const DataPlatforms = () => {
  const [loading, setLoading] = useState(true);
  const [consumers, setConsumers] = useState([]);
  const [scopes, setScopes] = useState(['*']);

  const [createOpen, setCreateOpen] = useState(false);
  const [keyModal, setKeyModal] = useState(null); // { consumerId } → add-key modal
  const [revealed, setRevealed] = useState(null); // { name, raw } → reveal-once
  const [submitting, setSubmitting] = useState(false);

  const [createForm] = Form.useForm();
  const [keyForm] = Form.useForm();

  const load = async () => {
    setLoading(true);
    try {
      const [c, cat] = await Promise.all([
        dataPlatformService.listConsumers(),
        dataPlatformService.getCatalog(),
      ]);
      setConsumers(c.data?.data || []);
      setScopes(cat.data?.data?.scopes || ['*']);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load data platforms.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const scopeOptions = scopes.map((s) => ({ label: s, value: s }));

  const copy = (text) => {
    navigator.clipboard?.writeText(text).then(
      () => message.success('Key copied to clipboard.'),
      () => message.error('Could not copy — select the key and copy manually.'),
    );
  };

  const submitCreate = async () => {
    const v = await createForm.validateFields();
    setSubmitting(true);
    try {
      const res = await dataPlatformService.createConsumer({
        name: v.name,
        key: { label: v.label || 'default', scopes: v.scopes, allowedIps: splitIps(v.allowedIps) },
      });
      setCreateOpen(false);
      createForm.resetFields();
      setRevealed({ name: v.name, raw: res.data?.data?.raw_key });
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to create data platform.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitAddKey = async () => {
    const v = await keyForm.validateFields();
    setSubmitting(true);
    try {
      const res = await dataPlatformService.addKey(keyModal.consumerId, {
        label: v.label || 'key', scopes: v.scopes, allowedIps: splitIps(v.allowedIps),
      });
      setKeyModal(null);
      keyForm.resetFields();
      setRevealed({ name: keyModal.name, raw: res.data?.data?.raw_key });
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to create key.'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleConsumer = async (c) => {
    try {
      await dataPlatformService.updateConsumer(c.id, { enabled: !c.enabled });
      message.success(c.enabled ? 'Data platform disabled.' : 'Data platform enabled.');
      load();
    } catch (err) { message.error(getErrorMessage(err, 'Failed to update.')); }
  };

  const revokeKey = async (consumerId, keyId) => {
    try {
      await dataPlatformService.revokeKey(consumerId, keyId);
      message.success('Key revoked.');
      load();
    } catch (err) { message.error(getErrorMessage(err, 'Failed to revoke key.')); }
  };

  const deleteConsumer = async (id) => {
    try {
      await dataPlatformService.deleteConsumer(id);
      message.success('Data platform deleted.');
      load();
    } catch (err) { message.error(getErrorMessage(err, 'Failed to delete.')); }
  };

  const keyColumns = (c) => [
    { title: 'Label', dataIndex: 'label', key: 'label', render: (t) => <Text strong>{t}</Text> },
    {
      title: 'Key', key: 'key',
      render: (_, k) => <Text code>{k.keyPrefix}…{k.last4}</Text>,
    },
    {
      title: 'Scopes', dataIndex: 'scopes', key: 'scopes',
      render: (s) => (s || []).map((x) => <Tag key={x} color="blue">{x}</Tag>),
    },
    {
      title: 'Status', key: 'status',
      render: (_, k) => (k.revokedAt
        ? <Tag color="red">Revoked</Tag>
        : k.enabled ? <Tag color="green">Active</Tag> : <Tag>Disabled</Tag>),
    },
    { title: 'Last Used', dataIndex: 'lastUsedAt', key: 'lastUsedAt', render: (d) => (d ? formatDateTime(d) : '—') },
    { title: 'Uses', dataIndex: 'usageCount', key: 'usageCount', align: 'center' },
    {
      title: 'Action', key: 'action', align: 'center',
      render: (_, k) => (!k.revokedAt ? (
        <Popconfirm
          title="Revoke this key?"
          description="Any collector using this key will immediately stop working."
          okText="Revoke" okButtonProps={{ danger: true }}
          onConfirm={() => revokeKey(c.id, k.id)}
        >
          <Tooltip title="Revoke key"><Button size="small" danger icon={<StopOutlined />} /></Tooltip>
        </Popconfirm>
      ) : <Text type="secondary" style={{ fontSize: 12 }}>revoked</Text>),
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <Title level={3} style={{ marginBottom: 2 }}>
            <ApiOutlined style={{ marginRight: 8 }} />Data Platforms
          </Title>
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            External platforms allowed to pull this product&apos;s data through the read-only
            cross-tenant gateway. Each holds one or more scoped API keys.
          </Paragraph>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>Refresh</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            Add Data Platform
          </Button>
        </Space>
      </div>

      <Alert
        style={{ margin: '16px 0' }}
        type="info" showIcon
        message="Keys are shown once."
        description="A raw key is revealed only at the moment it is created — copy it immediately. Only its hash is stored, so it can never be retrieved again. Lost a key? Add a new one and revoke the old."
      />

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
      ) : consumers.length === 0 ? (
        <Card><Empty description="No data platforms yet. Add one to issue an API key." /></Card>
      ) : (
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {consumers.map((c) => (
            <Card
              key={c.id}
              title={(
                <Space>
                  <Text strong>{c.name}</Text>
                  {c.enabled ? <Tag color="green">Enabled</Tag> : <Tag>Disabled</Tag>}
                </Space>
              )}
              extra={(
                <Space>
                  <Tooltip title={c.enabled ? 'Disable platform' : 'Enable platform'}>
                    <Switch checked={c.enabled} onChange={() => toggleConsumer(c)} />
                  </Tooltip>
                  <Button size="small" icon={<KeyOutlined />} onClick={() => setKeyModal({ consumerId: c.id, name: c.name })}>
                    Add Key
                  </Button>
                  <Popconfirm
                    title={`Delete "${c.name}"?`}
                    description="This permanently deletes the platform and ALL its keys. This cannot be undone."
                    okText="Delete" okButtonProps={{ danger: true }}
                    onConfirm={() => deleteConsumer(c.id)}
                  >
                    <Tooltip title="Delete platform"><Button size="small" danger icon={<DeleteOutlined />} /></Tooltip>
                  </Popconfirm>
                </Space>
              )}
            >
              <Table
                rowKey="id"
                size="small"
                columns={keyColumns(c)}
                dataSource={c.keys || []}
                pagination={false}
                locale={{ emptyText: 'No keys — add one to let this platform connect.' }}
                scroll={{ x: 'max-content' }}
              />
            </Card>
          ))}
        </Space>
      )}

      {/* Create platform + first key */}
      <Modal
        title="Add Data Platform"
        open={createOpen}
        onCancel={() => { setCreateOpen(false); createForm.resetFields(); }}
        onOk={submitCreate}
        okText="Create"
        confirmLoading={submitting}
      >
        <Form form={createForm} layout="vertical" initialValues={{ scopes: ['*'], label: 'default' }}>
          <Form.Item name="name" label="Platform Name" rules={[{ required: true, message: 'Platform Name is required.' }, { max: 60 }]}>
            <Input placeholder="Enter Platform Name" maxLength={60} />
          </Form.Item>
          <Form.Item name="label" label="Key Label" rules={[{ max: 40 }]}>
            <Input placeholder="Enter Key Label" maxLength={40} />
          </Form.Item>
          <Form.Item name="scopes" label="Scopes" rules={[{ required: true, message: 'Select at least one scope.' }]}>
            <Select mode="multiple" options={scopeOptions} placeholder="Select scopes (＊ = full access)" allowClear showSearch />
          </Form.Item>
          <Form.Item name="allowedIps" label="Allowed IPs / CIDRs (optional)" help="Comma-separated. Leave blank to allow any IP.">
            <Input placeholder="e.g. 203.0.113.5, 10.0.0.0/24" maxLength={400} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Add key to an existing platform */}
      <Modal
        title={`Add Key — ${keyModal?.name || ''}`}
        open={!!keyModal}
        onCancel={() => { setKeyModal(null); keyForm.resetFields(); }}
        onOk={submitAddKey}
        okText="Create Key"
        confirmLoading={submitting}
      >
        <Form form={keyForm} layout="vertical" initialValues={{ scopes: ['*'], label: 'key' }}>
          <Form.Item name="label" label="Key Label" rules={[{ max: 40 }]}>
            <Input placeholder="Enter Key Label" maxLength={40} />
          </Form.Item>
          <Form.Item name="scopes" label="Scopes" rules={[{ required: true, message: 'Select at least one scope.' }]}>
            <Select mode="multiple" options={scopeOptions} placeholder="Select scopes" allowClear showSearch />
          </Form.Item>
          <Form.Item name="allowedIps" label="Allowed IPs / CIDRs (optional)" help="Comma-separated. Leave blank to allow any IP.">
            <Input placeholder="e.g. 203.0.113.5, 10.0.0.0/24" maxLength={400} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Reveal-once */}
      <Modal
        title="Copy this key now"
        open={!!revealed}
        onCancel={() => setRevealed(null)}
        footer={[<Button key="done" type="primary" onClick={() => setRevealed(null)}>Done</Button>]}
      >
        <Alert
          type="warning" showIcon style={{ marginBottom: 12 }}
          message="This key will not be shown again."
          description="Store it securely and paste it into the collector now. Only its hash is kept on the server."
        />
        <Text strong style={{ display: 'block', marginBottom: 6 }}>{revealed?.name}</Text>
        <Space.Compact style={{ width: '100%' }}>
          <Input readOnly value={revealed?.raw} style={{ fontFamily: 'monospace' }} />
          <Button type="primary" icon={<CopyOutlined />} onClick={() => copy(revealed?.raw)}>Copy</Button>
        </Space.Compact>
      </Modal>
    </div>
  );
};

// "a, b ,c" → ["a","b","c"]; blank → []
const splitIps = (raw) => (raw || '').split(',').map((s) => s.trim()).filter(Boolean);

export default DataPlatforms;
