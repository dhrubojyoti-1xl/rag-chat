import { useState, useEffect } from 'react';
import {
  Card, Row, Col, Button, Modal, Form, Input, InputNumber,
  Switch, Tag, Typography, message, Spin, Space, Divider, Badge, Popconfirm, Tooltip, Checkbox,
} from 'antd';
import {
  EditOutlined, PlusOutlined, CloseOutlined, AppstoreOutlined, CrownOutlined,
  DeleteOutlined, DownOutlined, UpOutlined, CheckOutlined,
} from '@ant-design/icons';
import PageHeader from '../../components/common/PageHeader.jsx';
import PlanCountryPricing from '../../components/superadmin/PlanCountryPricing.jsx';
import superadminService from '../../services/superadmin.service.js';
import { getPlanHex } from '../../utils/planColors.js';
import PlanTag from '../../components/common/PlanTag.jsx';

const { Title, Text } = Typography;

// Shared, app-wide plan colours: fixed for core tiers, deterministic-unique
// for any custom plan — identical to every other Super Admin section.
const getMetaColor = (key) => ({
  color: getPlanHex(key),
});

const isPricedPlan = (key) => key !== 'free' && key !== 'enterprise';

// Monthly/Yearly price validation: reject negative or non-numeric values with an
// inline error and block Save — instead of the old min={0} that silently clamped
// a typed "-50" back to $0 on blur with no feedback. An empty value is allowed
// (it defaults to $0) so free/enterprise plans with disabled price fields pass.
const PRICE_RULES = [
  {
    validator: (_, value) => {
      if (value === undefined || value === null || value === '') return Promise.resolve();
      if (typeof value !== 'number' || Number.isNaN(value)) {
        return Promise.reject(new Error('Please enter a valid price.'));
      }
      if (value < 0) return Promise.reject(new Error('Price cannot be negative.'));
      return Promise.resolve();
    },
  },
];

// Common capability features — shown as quick select/deselect checkboxes.
// Plan-specific items (e.g. "Up to 25 Users", "200 GB Storage") can still be
// added via the custom field below.
const PREDEFINED_FEATURES = [
  'Basic Document Management',
  'Folder Organisation',
  'Email Notifications',
  'Email Support',
  'Priority Support',
  '24/7 Dedicated Support',
  'E-Signatures',
  'Expiry & Renewal Tracking',
  'Role-Based Access',
  'Advanced Roles & Permissions',
  'Audit Logs',
  '2FA Security',
  'Document Watermarking',
  'Reports & Analytics',
  'Approval Workflows',
  'Dedicated Account Manager',
  'Everything in Starter',
  'Everything in Professional',
  'SSO Integration',
  'Custom Integrations (API)',
  'SLA Agreement',
  'On-Premise Option',
  'Unlimited Users',
  'Unlimited Storage',
];

// ─── Reusable Plan Form ───────────────────────────────────────────────────────

function PlanForm({ form, planKey, features, setFeatures, newFeature, setNewFeature, isCreate, countryEnabled, setCountryEnabled, countryRows, setCountryRows }) {
  const addFeature = () => {
    const trimmed = newFeature.trim();
    if (!trimmed) return;
    if (features.includes(trimmed)) { message.warning('This feature has already been added.'); return; }
    setFeatures([...features, trimmed]);
    setNewFeature('');
  };
  const removeFeature = (feat) => setFeatures(features.filter((f) => f !== feat));
  const priced = isCreate ? isPricedPlan(planKey) : isPricedPlan(planKey);
  // Live USD prices drive the pinned "Default (any country)" row.
  const usdMonthly = Form.useWatch('monthlyPriceUSD', form);
  const usdYearly = Form.useWatch('yearlyPriceUSD', form);

  return (
    <Form form={form} layout="vertical" size="middle" style={{ marginTop: 8 }}>
      <Row gutter={16}>
        {isCreate && (
          <Col span={12}>
            <Form.Item
              name="key"
              label="Plan Key (unique)"
              rules={[
                { required: true, message: 'Plan key is required.' },
                { pattern: /^[a-z0-9_]+$/, message: 'Only lowercase letters, numbers, underscore.' },
              ]}
            >
              <Input placeholder="e.g. basic" />
            </Form.Item>
          </Col>
        )}
        <Col span={isCreate ? 12 : 12}>
          <Form.Item name="name" label="Plan Name" rules={[{ required: true, message: 'Plan Name is required.' }]}>
            <Input placeholder="e.g. Professional" />
          </Form.Item>
        </Col>
        {!isCreate && (
          <Col span={12}>
            <Form.Item name="ctaLabel" label="CTA Button Label">
              <Input placeholder="e.g. Start Free Trial" />
            </Form.Item>
          </Col>
        )}
        {isCreate && (
          <Col span={12}>
            <Form.Item name="ctaLabel" label="CTA Button Label">
              <Input placeholder="e.g. Get Started" />
            </Form.Item>
          </Col>
        )}
      </Row>

      <Form.Item name="description" label="Description">
        <Input.TextArea rows={2} placeholder="Short plan description" />
      </Form.Item>

      <Divider orientation="left" orientationMargin={0} style={{ fontSize: 13, color: '#888' }}>Pricing (USD)</Divider>
      <Row gutter={16}>
        <Col span={6}>
          <Form.Item label="Currency">
            <Input
              value="$ USD"
              disabled
              suffix={<span style={{ color: '#bbb', fontSize: 12 }}>default</span>}
            />
          </Form.Item>
        </Col>
        <Col span={6}>
          <Form.Item name="monthlyPriceUSD" label="Monthly Price ($)" rules={PRICE_RULES} validateFirst>
            <InputNumber style={{ width: '100%' }} prefix="$" disabled={!priced} />
          </Form.Item>
        </Col>
        <Col span={6}>
          <Form.Item name="yearlyPriceUSD" label="Yearly Price ($)" rules={PRICE_RULES} validateFirst>
            <InputNumber style={{ width: '100%' }} prefix="$" disabled={!priced} />
          </Form.Item>
        </Col>
        <Col span={6}>
          <Form.Item name="sortOrder" label="Sort Order" tooltip="Lower numbers appear first on the pricing page">
            <InputNumber min={0} style={{ width: '100%' }} placeholder="0" />
          </Form.Item>
        </Col>
      </Row>

      <PlanCountryPricing
        enabled={countryEnabled}
        onEnabledChange={setCountryEnabled}
        rows={countryRows}
        onRowsChange={setCountryRows}
        defaultMonthly={usdMonthly || 0}
        defaultYearly={usdYearly || 0}
        onDefaultMonthlyChange={(v) => form.setFieldsValue({ monthlyPriceUSD: v })}
        onDefaultYearlyChange={(v) => form.setFieldsValue({ yearlyPriceUSD: v })}
      />

      <Divider orientation="left" orientationMargin={0} style={{ fontSize: 13, color: '#888' }}>Limits</Divider>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="maxUsers" label="Max Users (blank = unlimited)">
            <InputNumber min={1} style={{ width: '100%' }} placeholder="e.g. 100" />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="maxStorageGB" label="Max Storage GB (blank = unlimited)">
            <InputNumber min={1} style={{ width: '100%' }} placeholder="e.g. 200" />
          </Form.Item>
        </Col>
      </Row>

      <Divider orientation="left" orientationMargin={0} style={{ fontSize: 13, color: '#888' }}>Flags</Divider>
      <Row gutter={16}>
        <Col span={12}>
          <Form.Item name="isPopular" label="Mark as Popular" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Col>
        <Col span={12}>
          <Form.Item name="isActive" label="Active" valuePropName="checked" initialValue={true}>
            <Switch defaultChecked />
          </Form.Item>
        </Col>
      </Row>

      <Divider orientation="left" orientationMargin={0} style={{ fontSize: 13, color: '#888' }}>Features</Divider>

      {/* Common features — quick select / deselect */}
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
        Tick the common features to include in this plan:
      </Text>
      <Checkbox.Group
        style={{ width: '100%', marginBottom: 16 }}
        value={features.filter((f) => PREDEFINED_FEATURES.includes(f))}
        onChange={(checked) => {
          // Preserve any custom (non-predefined) features and re-order the
          // predefined ones by their canonical list order.
          const custom = features.filter((f) => !PREDEFINED_FEATURES.includes(f));
          const orderedPredefined = PREDEFINED_FEATURES.filter((f) => checked.includes(f));
          setFeatures([...orderedPredefined, ...custom]);
        }}
      >
        <Row gutter={[8, 8]}>
          {PREDEFINED_FEATURES.map((feat) => (
            <Col xs={24} sm={12} key={feat}>
              <Checkbox value={feat} style={{ fontSize: 13 }}>{feat}</Checkbox>
            </Col>
          ))}
        </Row>
      </Checkbox.Group>

      {/* Custom / plan-specific features (e.g. "Up to 25 Users", "200 GB Storage") */}
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 8 }}>
        Add custom features (limits, etc.) not in the list above:
      </Text>
      {features.filter((f) => !PREDEFINED_FEATURES.includes(f)).length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <Space wrap>
            {features
              .filter((f) => !PREDEFINED_FEATURES.includes(f))
              .map((feat) => (
                <Tag
                  key={feat}
                  closable
                  color="blue"
                  onClose={() => removeFeature(feat)}
                  closeIcon={<CloseOutlined style={{ fontSize: 10 }} />}
                  style={{ marginBottom: 4, fontSize: 12 }}
                >
                  {feat}
                </Tag>
              ))}
          </Space>
        </div>
      )}
      <Space.Compact style={{ width: '100%' }}>
        <Input
          placeholder="e.g. Up to 25 Users, 50 GB Storage"
          value={newFeature}
          onChange={(e) => setNewFeature(e.target.value)}
          onPressEnter={addFeature}
        />
        <Button type="default" icon={<PlusOutlined />} onClick={addFeature}>Add</Button>
      </Space.Compact>
    </Form>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

// Currency code → display symbol. Used by the card's per-country price
// line so each country's row reads naturally (e.g. "CA$25" instead of
// "CAD 25"). Falls back to the raw ISO code when a currency isn't in
// the table — keeps the card honest about new currencies instead of
// silently dropping them.
const CURRENCY_SYMBOL = {
  USD: '$',
  INR: '₹',
  GBP: '£',
  EUR: '€',
  JPY: '¥',
  CAD: 'CA$',
  AUD: 'A$',
  AED: 'AED ',
  SGD: 'S$',
  BRL: 'R$',
  MXN: 'MX$',
  ZAR: 'R',
};
const formatPrice = (amount, currency) => {
  const symbol = CURRENCY_SYMBOL[currency] || `${currency} `;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${symbol}${Number(amount || 0).toLocaleString(locale)}`;
};

const PlanManagement = () => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  // All country packages — loaded once alongside plans so the cards can
  // render every per-country price the admin has configured, not just
  // the hardcoded USD + INR pair that existed before. Each plan card
  // looks up its own slice by plan.key via getCountryPricesFor() below.
  const [countryPackages, setCountryPackages] = useState([]);

  // Edit modal
  const [editModal, setEditModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState(null);
  const [saving, setSaving] = useState(false);
  const [editFeatures, setEditFeatures] = useState([]);
  const [editNewFeature, setEditNewFeature] = useState('');
  const [editForm] = Form.useForm();
  const [editCountryEnabled, setEditCountryEnabled] = useState(false);
  const [editCountryRows, setEditCountryRows] = useState([]);

  // Create modal
  const [createModal, setCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createFeatures, setCreateFeatures] = useState([]);
  const [createNewFeature, setCreateNewFeature] = useState('');
  const [createKey, setCreateKey] = useState('');
  const [createForm] = Form.useForm();
  const [createCountryEnabled, setCreateCountryEnabled] = useState(false);
  const [createCountryRows, setCreateCountryRows] = useState([]);

  // Build per-country rows for a plan key from the country_packages collection.
  const loadCountryRows = async (planKey) => {
    try {
      const res = await superadminService.getCountryPackages();
      const pkgs = res.data?.data || [];
      return pkgs
        .filter((p) => !p.isDefault && p.prices && p.prices[planKey])
        .map((p) => ({
          countryCode: p.countryCode,
          countryName: p.countryName,
          currency: p.currency,
          monthly: p.prices[planKey]?.monthly ?? 0,
          yearly: p.prices[planKey]?.yearly ?? 0,
        }));
    } catch {
      return [];
    }
  };

  // Merge this plan's per-country prices into country_packages without wiping
  // other plans' prices already stored on each country row.
  const syncCountryPackages = async (planKey, enabled, rows) => {
    if (!enabled) return;
    let existing = [];
    try {
      existing = (await superadminService.getCountryPackages()).data?.data || [];
    } catch {
      existing = [];
    }
    const byCode = {};
    existing.forEach((p) => { byCode[p.countryCode] = p; });
    for (const r of rows) {
      const code = (r.countryCode || '').trim().toUpperCase();
      if (!code) continue;
      const prev = byCode[code];
      await superadminService.upsertCountryPackage({
        countryCode: code,
        countryName: r.countryName || prev?.countryName || code,
        currency: (r.currency || prev?.currency || 'USD').toUpperCase(),
        isDefault: prev?.isDefault || false,
        isActive: prev?.isActive ?? true,
        prices: { ...(prev?.prices || {}), [planKey]: { monthly: Number(r.monthly) || 0, yearly: Number(r.yearly) || 0 } },
      });
    }
  };

  // Expanded features per card
  const [expandedCards, setExpandedCards] = useState({});

  const loadPlans = async () => {
    setLoading(true);
    try {
      // Parallel fetch — plans and country packages are independent, so
      // there's no reason to wait on one before starting the other. Even
      // if /country-packages fails (e.g. endpoint not yet shipped), the
      // plans list still renders correctly thanks to the catch below.
      const [plansRes, pkgsRes] = await Promise.all([
        superadminService.getAdminPlans(),
        superadminService.getCountryPackages().catch(() => ({ data: { data: [] } })),
      ]);
      setPlans(plansRes.data.data.plans || []);
      setCountryPackages(pkgsRes.data?.data || []);
    } catch (err) {
      const status = err?.response?.status;
      const msg = err?.response?.data?.message || err?.message || 'Unknown error';
      message.error(`Failed to load plans: ${status ? `[${status}] ` : ''}${msg}`);
    } finally {
      setLoading(false);
    }
  };

  // Pull the per-country price rows for a given plan key out of the
  // shared countryPackages state. Returns one entry per country that
  // has a non-zero price configured for this plan — countries with
  // every price at 0 are skipped so the card stays compact and only
  // shows currencies the admin actually priced.
  const getCountryPricesFor = (planKey) =>
    countryPackages
      .filter((p) => !p.isDefault && p.prices && p.prices[planKey])
      .map((p) => ({
        countryCode: p.countryCode,
        currency: (p.currency || '').toUpperCase(),
        monthly: p.prices[planKey]?.monthly ?? 0,
        yearly: p.prices[planKey]?.yearly ?? 0,
      }))
      .filter((row) => row.monthly > 0 || row.yearly > 0);

  useEffect(() => { loadPlans(); }, []);

  // ── Edit ────────────────────────────────────────────────────────────────────
  const openEdit = async (plan) => {
    setEditingPlan(plan);
    setEditFeatures(Array.isArray(plan.features) ? [...plan.features] : []);
    setEditNewFeature('');
    const rows = await loadCountryRows(plan.key);
    setEditCountryRows(rows);
    setEditCountryEnabled(rows.length > 0);
    editForm.setFieldsValue({
      name: plan.name,
      description: plan.description,
      monthlyPriceINR: plan.monthlyPriceINR,
      yearlyPriceINR: plan.yearlyPriceINR,
      monthlyPriceUSD: plan.monthlyPriceUSD,
      yearlyPriceUSD: plan.yearlyPriceUSD,
      sortOrder: plan.sortOrder,
      maxUsers: plan.maxUsers,
      maxStorageGB: plan.maxStorageGB,
      ctaLabel: plan.ctaLabel,
      isPopular: plan.isPopular,
      isActive: plan.isActive,
    });
    setEditModal(true);
  };

  const handleSave = async () => {
    try {
      const values = await editForm.validateFields();
      setSaving(true);
      await superadminService.updatePlan(editingPlan.key, {
        ...values,
        features: editFeatures,
        maxUsers: values.maxUsers || null,
        maxStorageGB: values.maxStorageGB || null,
      });
      await syncCountryPackages(editingPlan.key, editCountryEnabled, editCountryRows);
      message.success(`${editingPlan.name} plan updated successfully`);
      setEditModal(false);
      loadPlans();
    } catch (err) {
      if (err?.response?.data?.message) message.error(err.response.data.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Create ──────────────────────────────────────────────────────────────────
  const openCreate = () => {
    createForm.resetFields();
    setCreateFeatures([]);
    setCreateNewFeature('');
    setCreateKey('');
    setCreateCountryRows([]);
    setCreateCountryEnabled(false);
    setCreateModal(true);
  };

  const handleCreate = async () => {
    try {
      const values = await createForm.validateFields();
      setCreating(true);
      await superadminService.createPlan({
        ...values,
        features: createFeatures,
        maxUsers: values.maxUsers || null,
        maxStorageGB: values.maxStorageGB || null,
        isActive: values.isActive ?? true,
        isPopular: values.isPopular ?? false,
      });
      await syncCountryPackages(values.slug || values.key, createCountryEnabled, createCountryRows);
      message.success(`${values.name} plan created successfully`);
      setCreateModal(false);
      loadPlans();
    } catch (err) {
      if (err?.response?.data?.message) message.error(err.response.data.message);
    } finally {
      setCreating(false);
    }
  };

  // ── Delete ──────────────────────────────────────────────────────────────────
  const handleDelete = async (key, name) => {
    try {
      await superadminService.deletePlan(key);
      message.success(`${name} plan deleted`);
      loadPlans();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to delete plan.');
    }
  };

  // ── Toggle expand features ──────────────────────────────────────────────────
  const toggleExpand = (key) => {
    setExpandedCards((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;
  }

  return (
    <div style={{ padding: '0 0 40px' }}>
      <PageHeader
        title="Plan Management"
        subtitle="Edit pricing, features, and limits for each plan. Changes apply immediately to the public pricing page and registration flow."
        breadcrumbs={[{ label: 'Super Admin' }, { label: 'Plan Management' }]}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            Add Plan
          </Button>
        }
      />

      <Row gutter={[16, 16]}>
        {plans.map((plan) => {
          const meta = getMetaColor(plan.key);
          const isExpanded = expandedCards[plan.key];
          // Guard against a plan record with a missing/null features array or
          // prices (seen on the test DB). Without this, plan.features.slice() or
          // price.toLocaleString() on a single bad record throws and the whole
          // page renders the "Something went wrong" error boundary.
          const features = Array.isArray(plan.features) ? plan.features : [];
          const monthlyUSD = Number(plan.monthlyPriceUSD) || 0;
          const yearlyUSD = Number(plan.yearlyPriceUSD) || 0;
          const displayedFeatures = isExpanded ? features : features.slice(0, 5);
          const extraCount = features.length - 5;

          return (
            <Col xs={24} sm={12} lg={6} key={plan.key}>
              <Card
                style={{
                  borderRadius: 12,
                  border: `1px solid ${meta.color}30`,
                  position: 'relative',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                }}
                bodyStyle={{ padding: 20, display: 'flex', flexDirection: 'column', height: '100%' }}
              >
                {/* Popular badge */}
                {plan.isPopular && (
                  <div style={{
                    position: 'absolute', top: -1, left: 16,
                    background: meta.color, color: '#fff',
                    fontSize: 10, padding: '2px 10px',
                    borderRadius: '0 0 8px 8px', fontWeight: 700,
                    letterSpacing: 1, textTransform: 'uppercase',
                  }}>
                    POPULAR
                  </div>
                )}

                {/* Header — plan name tag + active/inactive badge */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10, marginTop: plan.isPopular ? 10 : 0 }}>
                  <PlanTag plan={plan.key} style={{ fontWeight: 600, fontSize: 13, padding: '2px 10px' }}>
                    {plan.name}
                  </PlanTag>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge
                      status={plan.isActive ? 'success' : 'default'}
                      text={<Text style={{ fontSize: 11 }}>{plan.isActive ? 'Active' : 'Inactive'}</Text>}
                    />
                    {plan.key === 'professional' && (
                      <CrownOutlined style={{ color: meta.color, fontSize: 16 }} />
                    )}
                  </div>
                </div>

                {/* Price — big coloured number in USD (default currency) */}
                <div style={{ marginBottom: 6 }}>
                  {plan.key !== 'free' && plan.key !== 'enterprise' ? (
                    <>
                      <span style={{ fontSize: 26, fontWeight: 700, color: meta.color }}>
                        ${monthlyUSD.toLocaleString('en-US')}
                      </span>
                      <span style={{ fontSize: 13, color: '#888', marginLeft: 4 }}>/month</span>
                    </>
                  ) : plan.key === 'free' ? (
                    <>
                      <span style={{ fontSize: 26, fontWeight: 700, color: meta.color }}>$0</span>
                      <span style={{ fontSize: 13, color: '#888', marginLeft: 4 }}>forever</span>
                    </>
                  ) : (
                    <span style={{ fontSize: 22, fontWeight: 700, color: meta.color }}>Custom</span>
                  )}
                </div>

                {/* Secondary price line — USD yearly first (universal
                    fallback the big number is derived from), then one
                    short row per country the admin has configured. The
                    per-country rows are pulled from countryPackages so
                    a newly-added Canada (CAD) / UK (GBP) / etc. entry
                    shows up the moment it's saved — previously this
                    line was hardcoded to render only INR, which is why
                    the user's reported Canada-added-but-not-displayed
                    bug existed. */}
                {plan.key !== 'free' && plan.key !== 'enterprise' && (
                  <div style={{ fontSize: 11, color: '#888', marginBottom: 8, lineHeight: 1.6 }}>
                    <div>Yearly ${yearlyUSD.toLocaleString('en-US')} (USD)</div>
                    {getCountryPricesFor(plan.key).map((row) => (
                      <div key={row.countryCode}>
                        <span style={{ color: '#aaa', marginRight: 4 }}>{row.countryCode}:</span>
                        Monthly {formatPrice(row.monthly, row.currency)}
                        {' / '}
                        Yearly {formatPrice(row.yearly, row.currency)}
                      </div>
                    ))}
                  </div>
                )}

                <Divider style={{ margin: '10px 0' }} />

                {/* Limits — admin-relevant info, styled subtly */}
                <div style={{ marginBottom: 10, fontSize: 12, color: '#555' }}>
                  <div>
                    <Text strong style={{ fontSize: 12 }}>Users:</Text>{' '}
                    {plan.maxUsers ? `Up to ${plan.maxUsers}` : 'Unlimited'}
                  </div>
                  <div>
                    <Text strong style={{ fontSize: 12 }}>Storage:</Text>{' '}
                    {plan.maxStorageGB ? `${plan.maxStorageGB} GB` : 'Unlimited'}
                  </div>
                </div>

                {/* Features — checkmark style matches the public registration page.
                    Falls back to an explicit empty state so a plan with no features
                    reads as "none assigned" rather than a blank/broken card. */}
                {features.length === 0 ? (
                  <div style={{ flex: 1, fontSize: 12, color: '#bfbfbf', fontStyle: 'italic', paddingTop: 4 }}>
                    No features added yet — use Edit Plan to list what this plan includes.
                  </div>
                ) : (
                  <ul style={{ listStyle: 'none', padding: 0, margin: 0, flex: 1 }}>
                    {displayedFeatures.map((f) => (
                      <li
                        key={f}
                        style={{
                          fontSize: 12,
                          color: '#555',
                          marginBottom: 6,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <CheckOutlined style={{ color: meta.color, fontSize: 11 }} />
                        {f}
                      </li>
                    ))}
                  </ul>
                )}
                {features.length > 5 && (
                  <Button
                    type="link"
                    size="small"
                    icon={isExpanded ? <UpOutlined /> : <DownOutlined />}
                    onClick={() => toggleExpand(plan.key)}
                    style={{ padding: 0, fontSize: 12, color: meta.color, height: 'auto', marginBottom: 8 }}
                  >
                    {isExpanded ? 'Show less' : `...and ${extraCount} more`}
                  </Button>
                )}

                {/* Action Buttons */}
                <Space style={{ marginTop: 8 }}>
                  <Button
                    type="default"
                    icon={<EditOutlined />}
                    onClick={() => openEdit(plan)}
                    style={{ borderColor: meta.color, color: meta.color, flex: 1 }}
                    block
                  >
                    Edit Plan
                  </Button>
                  <Popconfirm
                    title={`Delete "${plan.name}" plan?`}
                    description="This will permanently remove this plan. Existing subscribers won't be affected."
                    onConfirm={() => handleDelete(plan.key, plan.name)}
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                  >
                    <Tooltip title="Delete Plan">
                      <Button danger icon={<DeleteOutlined />} />
                    </Tooltip>
                  </Popconfirm>
                </Space>
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* ── Edit Modal ── */}
      <Modal
        title={editingPlan ? `Edit ${editingPlan.name} Plan` : 'Edit Plan'}
        open={editModal}
        onCancel={() => setEditModal(false)}
        onOk={handleSave}
        confirmLoading={saving}
        okText="Save Changes"
        width={700}
        destroyOnClose
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        {editingPlan && (
          <PlanForm
            form={editForm}
            planKey={editingPlan.key}
            features={editFeatures}
            setFeatures={setEditFeatures}
            newFeature={editNewFeature}
            setNewFeature={setEditNewFeature}
            isCreate={false}
            countryEnabled={editCountryEnabled}
            setCountryEnabled={setEditCountryEnabled}
            countryRows={editCountryRows}
            setCountryRows={setEditCountryRows}
          />
        )}
      </Modal>

      {/* ── Create Modal ── */}
      <Modal
        title="Add New Plan"
        open={createModal}
        onCancel={() => setCreateModal(false)}
        onOk={handleCreate}
        confirmLoading={creating}
        okText="Create Plan"
        width={700}
        destroyOnClose
        centered
        styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
      >
        <PlanForm
          form={createForm}
          planKey={createKey}
          features={createFeatures}
          setFeatures={setCreateFeatures}
          newFeature={createNewFeature}
          setNewFeature={setCreateNewFeature}
          isCreate={true}
          countryEnabled={createCountryEnabled}
          setCountryEnabled={setCreateCountryEnabled}
          countryRows={createCountryRows}
          setCountryRows={setCreateCountryRows}
        />
      </Modal>
    </div>
  );
};

export default PlanManagement;
