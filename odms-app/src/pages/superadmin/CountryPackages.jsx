import { useState, useEffect, useCallback } from 'react';
import {
  Card, Table, Button, Modal, Form, Input, Switch, Space, Tag, Typography,
  message, Row, Col, InputNumber, Popconfirm, Tooltip, Alert,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, GlobalOutlined, ReloadOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import superadminService from '../../services/superadmin.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Text } = Typography;

// Country-wise packages: per-country PRICE + CURRENCY. Features/limits never
// change by country (they come from Plan Management). Missing country → USD
// default is used automatically.
const CountryPackages = () => {
  const [packages, setPackages] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pkgRes, planRes] = await Promise.all([
        superadminService.getCountryPackages(),
        superadminService.getAdminPlans(),
      ]);
      setPackages(pkgRes.data?.data || []);
      setPlans(planRes.data?.data?.plans || planRes.data?.data || []);
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to load country packages'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openModal = (record) => {
    setEditing(record || null);
    if (record) {
      const priceFields = {};
      (plans || []).forEach((p) => {
        const o = record.prices?.[p.key] || {};
        priceFields[`m_${p.key}`] = o.monthly ?? 0;
        priceFields[`y_${p.key}`] = o.yearly ?? 0;
      });
      form.setFieldsValue({
        countryCode: record.countryCode,
        countryName: record.countryName,
        currency: record.currency,
        isDefault: record.isDefault,
        isActive: record.isActive,
        ...priceFields,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ currency: 'USD', isActive: true, isDefault: false });
    }
    setModalOpen(true);
  };

  const handleSave = async (values) => {
    const prices = {};
    (plans || []).forEach((p) => {
      prices[p.key] = {
        monthly: Number(values[`m_${p.key}`] || 0),
        yearly: Number(values[`y_${p.key}`] || 0),
      };
    });
    try {
      await superadminService.upsertCountryPackage({
        countryCode: values.countryCode,
        countryName: values.countryName,
        currency: values.currency,
        isDefault: values.isDefault,
        isActive: values.isActive,
        prices,
      });
      message.success('Country package saved');
      setModalOpen(false);
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to save package'));
    }
  };

  const handleDelete = async (code) => {
    try {
      await superadminService.deleteCountryPackage(code);
      message.success('Package deleted');
      load();
    } catch (err) {
      message.error(getErrorMessage(err, 'Failed to delete package'));
    }
  };

  const columns = [
    {
      title: 'Country',
      key: 'country',
      render: (_, r) => (
        <Space>
          <GlobalOutlined />
          <Text strong>{r.countryName}</Text>
          <Tag>{r.countryCode}</Tag>
          {r.isDefault && <Tag color="blue">Default (USD fallback)</Tag>}
        </Space>
      ),
    },
    { title: 'Currency', dataIndex: 'currency', width: 110, render: (c) => <Tag color="green">{c}</Tag> },
    {
      title: 'Active', dataIndex: 'isActive', width: 90,
      render: (a) => <Tag color={a ? 'success' : 'default'}>{a ? 'Active' : 'Inactive'}</Tag>,
    },
    {
      title: 'Actions', key: 'actions', width: 120, align: 'center',
      render: (_, r) => (
        <Space>
          <Tooltip title="Edit prices">
            <Button size="small" icon={<EditOutlined />} onClick={() => openModal(r)} />
          </Tooltip>
          <Popconfirm
            title={r.isDefault ? 'The default package cannot be deleted' : 'Delete this country package?'}
            onConfirm={() => handleDelete(r.countryCode)}
            okText="Delete"
            okButtonProps={{ danger: true, disabled: r.isDefault }}
            disabled={r.isDefault}
          >
            <Tooltip title={r.isDefault ? 'Default cannot be deleted' : 'Delete'}>
              <Button size="small" danger icon={<DeleteOutlined />} disabled={r.isDefault} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Country Packages"
        subtitle="Per-country pricing & currency. Features stay the same everywhere."
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Country Packages' }]}
      />

      <Card>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Only price and currency vary by country."
          description="The feature set and limits always come from Plan Management — they never change per country. If a customer's country has no package, the default (USD) package is used automatically."
        />

        <Row justify="space-between" style={{ marginBottom: 16 }}>
          <Col><Button icon={<ReloadOutlined />} onClick={load}>Refresh</Button></Col>
          <Col>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openModal(null)}>
              Add Country Package
            </Button>
          </Col>
        </Row>

        <Table
          columns={columns}
          dataSource={packages}
          rowKey="countryCode"
          loading={loading}
          pagination={false}
        />
      </Card>

      <Modal
        title={editing ? `Edit package — ${editing.countryName}` : 'Add Country Package'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText="Save package"
        width={620}
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                name="countryCode"
                label="Country code (ISO-2)"
                rules={[{ required: true, message: 'e.g. IN, US, AE' }]}
              >
                <Input placeholder="IN" maxLength={8} disabled={!!editing} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="countryName" label="Country name" rules={[{ required: true }]}>
                <Input placeholder="India" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item name="currency" label="Currency" rules={[{ required: true }]}>
                <Input placeholder="INR" maxLength={3} />
              </Form.Item>
            </Col>
          </Row>

          <Space size="large" style={{ marginBottom: 12 }}>
            <Form.Item name="isDefault" label="Default (USD fallback)" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch />
            </Form.Item>
            <Form.Item name="isActive" label="Active" valuePropName="checked" style={{ marginBottom: 0 }}>
              <Switch />
            </Form.Item>
          </Space>

          <Text strong style={{ display: 'block', margin: '8px 0' }}>Per-plan pricing</Text>
          {(plans || []).map((p) => (
            <Row gutter={16} key={p.key} align="middle" style={{ marginBottom: 4 }}>
              <Col span={8}><Text>{p.name || p.key}</Text></Col>
              <Col span={8}>
                <Form.Item name={`m_${p.key}`} label="Monthly" style={{ marginBottom: 8 }}>
                  <InputNumber min={0} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name={`y_${p.key}`} label="Yearly" style={{ marginBottom: 8 }}>
                  <InputNumber min={0} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
          ))}
        </Form>
      </Modal>
    </div>
  );
};

export default CountryPackages;
