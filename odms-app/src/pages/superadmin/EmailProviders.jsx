import { useState, useEffect } from 'react';
import {
  Card, Table, Tag, Button, Space, Typography, Modal, Form, Input, InputNumber,
  Select, Switch, Popconfirm, message, Alert, Tooltip, Spin,
} from 'antd';
import {
  MailOutlined, PlusOutlined, DeleteOutlined, CheckCircleOutlined, CloseCircleOutlined,
  ReloadOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import { formatDateTime } from '../../utils/helpers.js';
import { getErrorMessage } from '../../utils/validation.js';
import {
  listEmailProviders, createEmailProvider, updateEmailProvider,
  deleteEmailProvider, verifyEmailProvider,
} from '../../services/emailProvider.service.js';

const { Title, Text, Paragraph } = Typography;

const EmailProviders = () => {
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState([]);
  const [presets, setPresets] = useState({});
  const [types, setTypes] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [verifyingId, setVerifyingId] = useState(null);
  const [form] = Form.useForm();
  const watchType = Form.useWatch('type', form);

  const load = async () => {
    setLoading(true);
    try {
      const res = await listEmailProviders();
      const d = res.data?.data || {};
      setProviders(d.providers || []);
      setPresets(d.presets || {});
      setTypes(d.types || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load email providers'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Apply host/port preset when the type changes during creation.
  useEffect(() => {
    if (!editing && watchType && presets[watchType]) {
      const p = presets[watchType];
      form.setFieldsValue({ host: p.host, port: p.port, secure: p.secure });
    }
  }, [watchType]); // eslint-disable-line react-hooks/exhaustive-deps

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ type: 'smtp', port: 587, secure: false, priority: 100, enabled: true });
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    form.setFieldsValue({ ...p, password: undefined }); // never prefill the secret
    setModalOpen(true);
  };

  const submit = async (values) => {
    try {
      if (editing) {
        await updateEmailProvider(editing.id, values);
        message.success('Provider updated');
      } else {
        await createEmailProvider(values);
        message.success('Provider added');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save provider'));
    }
  };

  const toggle = async (p, enabled) => {
    try { await updateEmailProvider(p.id, { enabled }); load(); }
    catch (err) { message.error(getErrorMessage(err, 'Failed to update')); }
  };

  const remove = async (id) => {
    try { await deleteEmailProvider(id); message.success('Provider deleted'); load(); }
    catch (err) { message.error(getErrorMessage(err, 'Failed to delete')); }
  };

  const verify = async (id) => {
    setVerifyingId(id);
    try {
      const res = await verifyEmailProvider(id);
      const ok = res.data?.data?.ok;
      ok ? message.success('Connection successful') : message.error(res.data?.data?.message || 'Verification failed');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Verification failed'));
    } finally {
      setVerifyingId(null);
    }
  };

  const columns = [
    {
      title: '#',
      dataIndex: 'priority',
      key: 'priority',
      width: 60,
      render: (n) => <Tag>{n}</Tag>,
    },
    {
      title: 'Provider',
      key: 'name',
      render: (_, p) => (
        <div>
          <Text strong>{p.name}</Text>
          <div><Tag color="blue">{presets[p.type]?.label || p.type}</Tag></div>
        </div>
      ),
    },
    {
      title: 'Host',
      key: 'host',
      render: (_, p) => <Text style={{ fontFamily: 'monospace', fontSize: 12 }}>{p.host}:{p.port}</Text>,
    },
    {
      title: 'Health',
      key: 'health',
      render: (_, p) => {
        if (p.lastError) {
          return (
            <Tooltip title={`${p.lastError} (${p.lastErrorAt ? formatDateTime(p.lastErrorAt) : ''})`}>
              <Tag icon={<CloseCircleOutlined />} color="error">Error</Tag>
            </Tooltip>
          );
        }
        if (p.lastVerifiedAt || p.sentCount > 0) {
          return <Tag icon={<CheckCircleOutlined />} color="success">Healthy</Tag>;
        }
        return <Tag>Untested</Tag>;
      },
    },
    {
      title: 'Sent / Fail',
      key: 'counts',
      render: (_, p) => <Text type="secondary" style={{ fontSize: 12 }}>{p.sentCount} / {p.failCount}</Text>,
    },
    {
      title: 'Enabled',
      key: 'enabled',
      render: (_, p) => <Switch size="small" checked={p.enabled} onChange={(v) => toggle(p, v)} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, p) => (
        <Space>
          <Button size="small" loading={verifyingId === p.id} onClick={() => verify(p.id)}>Verify</Button>
          <Button size="small" type="link" onClick={() => openEdit(p)}>Edit</Button>
          <Popconfirm title="Delete this provider?" okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => remove(p.id)}>
            <Button size="small" type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const activePreset = presets[watchType] || {};

  if (loading && providers.length === 0) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }

  return (
    <div>
      <Title level={3} style={{ marginBottom: 2 }}>
        <MailOutlined style={{ marginRight: 8 }} />Email Providers
      </Title>
      <Paragraph type="secondary" style={{ marginBottom: 16 }}>
        Add multiple sending providers. Mail is sent through them in priority order — if one is down,
        the next takes over automatically, so outbound email never silently stops.
      </Paragraph>

      <Alert
        type="info"
        showIcon
        icon={<ThunderboltOutlined />}
        style={{ marginBottom: 16 }}
        message="How failover works"
        description={
          <span>
            Lower priority number = tried first. When no providers are enabled here, the platform falls
            back to the legacy SMTP settings. All providers send over SMTP — pick the type for the right
            host preset (Brevo, Postmark, Amazon SES, SendGrid) or “Custom SMTP” for anything else.
          </span>
        }
      />

      <Space style={{ marginBottom: 16 }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Add provider</Button>
        <Button icon={<ReloadOutlined />} onClick={load}>Refresh</Button>
      </Space>

      <Card>
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={providers}
          pagination={false}
          scroll={{ x: 'max-content' }}
          locale={{ emptyText: 'No providers yet — add one, or the platform keeps using the legacy SMTP settings.' }}
        />
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit email provider' : 'Add email provider'}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText={editing ? 'Save' : 'Add'}
        width={560}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
          <Form.Item name="type" label="Provider type" rules={[{ required: true }]}>
            <Select
              disabled={!!editing}
              options={types.map((t) => ({ value: t, label: presets[t]?.label || t }))}
            />
          </Form.Item>
          <Form.Item name="name" label="Name" rules={[{ required: true, message: 'Give it a name.' }]} extra="For your reference, e.g. “Brevo – primary”.">
            <Input placeholder="Brevo – primary" maxLength={80} />
          </Form.Item>

          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="host" label="SMTP host" rules={[{ required: true, message: 'Host is required.' }]} style={{ flex: 1 }}>
              <Input placeholder="smtp-relay.brevo.com" style={{ fontFamily: 'monospace' }} />
            </Form.Item>
            <Form.Item name="port" label="Port" style={{ width: 100 }}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="secure" label="SSL" valuePropName="checked" tooltip="On for port 465, off for 587/STARTTLS.">
              <Switch />
            </Form.Item>
          </Space>

          <Form.Item name="username" label="Username" extra={activePreset.userHint}>
            <Input placeholder={activePreset.userHint || 'SMTP username'} autoComplete="off" />
          </Form.Item>
          <Form.Item name="password" label="Password / API key" extra={editing ? 'Leave blank to keep the current one.' : activePreset.passHint}>
            <Input.Password placeholder={activePreset.passHint || 'SMTP password'} autoComplete="new-password" />
          </Form.Item>

          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="fromEmail" label="From email" style={{ flex: 1 }} extra="Optional — falls back to the platform default.">
              <Input placeholder="noreply@yourdomain.com" />
            </Form.Item>
            <Form.Item name="fromName" label="From name" style={{ flex: 1 }}>
              <Input placeholder="Dizola" />
            </Form.Item>
          </Space>

          <Space style={{ display: 'flex' }} align="start">
            <Form.Item name="priority" label="Priority" tooltip="Lower = tried first." style={{ width: 120 }}>
              <InputNumber min={1} max={999} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="enabled" label="Enabled" valuePropName="checked">
              <Switch />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
    </div>
  );
};

export default EmailProviders;
