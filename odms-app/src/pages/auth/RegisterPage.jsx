import { useState, useEffect } from 'react';
import {
  Card, Form, Input, Button, Typography, message,
  Layout, Flex, Steps, Tag, Divider, Row, Col, Spin, Select, Tooltip,
} from 'antd';
import {
  BankOutlined, UserOutlined, MailOutlined, PhoneOutlined,
  CheckOutlined, ArrowLeftOutlined, CrownOutlined, DownOutlined,
} from '@ant-design/icons';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../services/api.js';
import planService from '../../services/plan.service.js';
import Logo from '../../components/common/Logo.jsx';
import { rules } from '../../utils/validation.js';
import { getPlanColorName, getPlanHex } from '../../utils/planColors.js';
import PlanTag from '../../components/common/PlanTag.jsx';

const { Title, Text, Content } = Typography;

// Common country dialing codes for the contact-number selector.
// `value` is the dial code, `iso` is the ISO-2 country code used to render the
// flag. We use flag IMAGES (flagcdn) instead of emoji flags because Windows
// does not render emoji flags — they fall back to plain "IN"/"US" letters.
const COUNTRY_CODES = [
  { value: '+91', iso: 'in', name: 'India' },
  { value: '+1', iso: 'us', name: 'United States / Canada' },
  { value: '+44', iso: 'gb', name: 'United Kingdom' },
  { value: '+61', iso: 'au', name: 'Australia' },
  { value: '+971', iso: 'ae', name: 'UAE' },
  { value: '+65', iso: 'sg', name: 'Singapore' },
  { value: '+49', iso: 'de', name: 'Germany' },
  { value: '+33', iso: 'fr', name: 'France' },
  { value: '+81', iso: 'jp', name: 'Japan' },
  { value: '+86', iso: 'cn', name: 'China' },
  { value: '+880', iso: 'bd', name: 'Bangladesh' },
  { value: '+92', iso: 'pk', name: 'Pakistan' },
  { value: '+94', iso: 'lk', name: 'Sri Lanka' },
  { value: '+977', iso: 'np', name: 'Nepal' },
];

// Flag image + dial code — renders consistently on every OS/browser.
const flagLabel = (c) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
    <img
      src={`https://flagcdn.com/20x15/${c.iso}.png`}
      srcSet={`https://flagcdn.com/40x30/${c.iso}.png 2x`}
      width={20}
      height={15}
      alt=""
      style={{ display: 'block', borderRadius: 2, flexShrink: 0 }}
    />
    {c.value}
  </span>
);

// National (local) number length [min, max] per dial code — phone lengths vary
// by country, so we validate against the SELECTED country instead of a fixed 10.
const PHONE_LENGTHS = {
  '+91': [10, 10],   // India
  '+1': [10, 10],    // US / Canada
  '+44': [9, 10],    // United Kingdom
  '+61': [9, 9],     // Australia
  '+971': [8, 9],    // UAE
  '+65': [8, 8],     // Singapore
  '+49': [10, 11],   // Germany
  '+33': [9, 9],     // France
  '+81': [10, 10],   // Japan
  '+86': [11, 11],   // China
  '+880': [10, 10],  // Bangladesh
  '+92': [10, 10],   // Pakistan
  '+94': [9, 9],     // Sri Lanka
  '+977': [10, 10],  // Nepal
};

// Fallback plans in case the API is unavailable
const FALLBACK_PLANS = [
  {
    key: 'free',
    label: 'Free',
    price: '$0',
    period: 'forever',
    color: '#52c41a',
    tagColor: 'green',
    features: ['5 Users', '10 GB Storage', 'Basic Documents', 'Email Support'],
    popular: false,
    ctaLabel: 'Get Started Free',
  },
  {
    key: 'starter',
    label: 'Starter',
    price: '$12',
    period: '/month',
    color: '#1890ff',
    tagColor: 'blue',
    features: ['25 Users', '50 GB Storage', 'E-Signatures', 'Expiry Tracking', 'Priority Support'],
    popular: false,
    ctaLabel: 'Start Free Trial',
  },
  {
    key: 'professional',
    label: 'Professional',
    price: '$35',
    period: '/month',
    color: '#722ed1',
    tagColor: 'purple',
    features: ['100 Users', '200 GB Storage', 'All Starter Features', 'Advanced Roles', 'Audit Logs', '2FA Security'],
    popular: true,
    ctaLabel: 'Start Free Trial',
  },
  {
    key: 'enterprise',
    label: 'Enterprise',
    price: 'Custom',
    period: '',
    color: '#fa8c16',
    tagColor: 'gold',
    features: ['Unlimited Users', 'Unlimited Storage', 'All Pro Features', 'SSO Integration', 'Dedicated Support', 'SLA Agreement'],
    popular: false,
    ctaLabel: 'Contact Sales',
  },
];

// Map an API plan object to display format
const mapApiPlan = (plan) => {
  // Shared, app-wide plan colours: fixed for core tiers, deterministic-unique
  // for any custom plan — identical to every Super Admin section.
  const meta = {
    color: getPlanHex(plan.key),
    tagColor: getPlanColorName(plan.key),
  };
  const isCustom = plan.key === 'enterprise' || (plan.monthlyPriceUSD === 0 && plan.key !== 'free');
  return {
    key: plan.key,
    label: plan.name,
    price: isCustom && plan.key === 'enterprise'
      ? 'Custom'
      : plan.monthlyPriceUSD === 0
        ? '$0'
        : `$${plan.monthlyPriceUSD.toLocaleString('en-US')}`,
    period: plan.key === 'free' ? 'forever' : plan.key === 'enterprise' ? '' : '/month',
    color: meta.color,
    tagColor: meta.tagColor,
    features: plan.features,
    popular: plan.isPopular,
    ctaLabel: plan.ctaLabel,
    maxUsers: plan.maxUsers,
    maxStorageGB: plan.maxStorageGB,
  };
};

// Currency → symbol for the per-country price lines on each plan card.
const CURRENCY_SYMBOL = {
  USD: '$', INR: '₹', GBP: '£', EUR: '€', JPY: '¥',
  CAD: 'CA$', AUD: 'A$', AED: 'AED ', SGD: 'S$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', NZD: 'NZ$', NZ: 'NZ$',
};
const fmtPrice = (amount, currency) => {
  const sym = CURRENCY_SYMBOL[currency] || `${currency} `;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${sym}${Number(amount || 0).toLocaleString(locale)}`;
};

const RegisterPage = () => {
  const [loading, setLoading] = useState(false);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [packages, setPackages] = useState([]);
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [orgData, setOrgData] = useState(null);
  // No plan is pre-selected — the user must explicitly choose one before they
  // can create the organisation (validated on submit + disabled button).
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [countryCode, setCountryCode] = useState('+91');
  const [form] = Form.useForm();

  useEffect(() => {
    planService.getPublicPlans()
      .then((res) => {
        const apiPlans = res.data.data.plans || [];
        setPackages(Array.isArray(res.data.data.packages) ? res.data.data.packages : []);
        if (apiPlans.length > 0) {
          setPlans(apiPlans.map(mapApiPlan));
        } else {
          setPlans(FALLBACK_PLANS);
        }
      })
      .catch(() => {
        // API unavailable — use fallback
        setPlans(FALLBACK_PLANS);
      })
      .finally(() => setPlansLoading(false));
  }, []);

  const handleStep1 = async () => {
    try {
      const values = await form.validateFields();
      // Prepend the selected country code to the phone number (the input
      // field holds only the local digits — the code is chosen separately).
      const combinedPhone = values.adminPhone && values.adminPhone.trim()
        ? `${countryCode} ${values.adminPhone.trim()}`
        : null;

      // Pre-check email & contact number availability BEFORE moving to plan
      // selection, so duplicates surface here instead of after picking a plan.
      // (The /public/register call still enforces uniqueness server-side.)
      try {
        const res = await api.post('/public/check-availability', {
          email: values.adminEmail,
          phone: combinedPhone,
        });
        // One email may own multiple organisations, so an already-registered
        // email no longer blocks — the server links it to the existing identity.
        // Only the contact number stays unique per account.
        const { phoneTaken } = res.data?.data || {};
        if (phoneTaken) {
          form.setFields([{ name: 'adminPhone', errors: ['This contact number is already registered. Please use a different number.'] }]);
          return;
        }
      } catch {
        // If the availability check fails (e.g. network), don't block — the
        // final registration call still rejects duplicates on the server.
      }

      if (combinedPhone) values.adminPhone = combinedPhone;
      setOrgData(values);
      setStep(1);
    } catch {
      // validation errors shown inline
    }
  };

  const handleSubmit = async () => {
    // Block creation until a plan is explicitly selected.
    if (!selectedPlan) {
      message.error('Please select a plan to continue.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/public/register', {
        orgName: orgData.orgName,
        adminFirstName: orgData.adminFirstName,
        adminLastName: orgData.adminLastName,
        adminEmail: orgData.adminEmail,
        adminPhone: orgData.adminPhone || null,
        subscriptionPlan: selectedPlan,
        // Referral attribution: /register?ref=<code> links this signup to the
        // referring organisation. Read from the URL at submit time so it
        // survives the multi-step form. Ignored by the API when absent/unknown.
        ...(new URLSearchParams(window.location.search).get('ref')
          ? { ref: new URLSearchParams(window.location.search).get('ref') }
          : {}),
      });
      // Email verification is skipped — the account is active immediately and
      // login credentials are emailed separately. Send the user straight to
      // login with a success note instead of the pending-verification page.
      message.success('Registration successful! Check your email for login credentials, then sign in.');
      navigate('/login', { state: { email: orgData.adminEmail } });
    } catch (err) {
      // Surface the REAL reason instead of a generic message:
      //  1) the API's error message (e.g. "email already exists"),
      //  2) a Joi validation error from the `errors[]` array,
      //  3) a clear "server unreachable" hint when there's no response at all.
      let msg;
      const res = err?.response?.data;
      const detail = Array.isArray(res?.errors) && res.errors.length
        ? res.errors.map((e) => e?.message || e).filter(Boolean).join(' ')
        : '';
      if (!err?.response) {
        msg = 'Cannot reach the server. Please check that the backend is running and try again.';
      } else if (detail && (!res?.message || /validation error/i.test(res.message))) {
        // The API returns a generic "Validation error" message but puts the
        // specific field reason(s) in `errors[]` — show those instead.
        msg = detail;
      } else {
        msg = res?.message || detail;
      }
      message.error(msg || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout style={{ minHeight: '100vh', background: '#0B0F19' }}>
      <Layout.Content
        style={{
          minHeight: '100vh',
          background: `
            radial-gradient(circle at 50% -5%, rgba(99,102,241,0.20), transparent 50%),
            radial-gradient(circle at 1px 1px, rgba(255,255,255,0.04) 1px, transparent 0),
            linear-gradient(180deg, #0B0F19 0%, #0E1225 50%, #0B0F19 100%)
          `,
          backgroundSize: 'auto, 22px 22px, auto',
        }}
      >
        <Flex justify="center" align="center" style={{ minHeight: '100vh', padding: '24px 16px' }}>
          <div style={{ width: '100%', maxWidth: step === 0 ? 500 : 860 }}>
            {/* Logo */}
            <Flex vertical justify="center" align="center" gap={8} style={{ marginBottom: 28 }}>
              <Logo size="xl" />
              <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 13, letterSpacing: 0.2 }}>
                Office Document Management System
              </Text>
            </Flex>

            {/* Steps */}
            <div className="auth-steps-dark">
              <Steps
                current={step}
                size="small"
                style={{ marginBottom: 24, maxWidth: 400, margin: '0 auto 24px' }}
                items={[
                  { title: 'Organisation Details' },
                  { title: 'Choose Plan' },
                ]}
              />
            </div>

            {/* Step 0: Org & Admin Info */}
            {step === 0 && (
              <Card>
                <Title level={4} style={{ textAlign: 'center', marginBottom: 6 }}>
                  Register Your Organisation
                </Title>
                <Text type="secondary" style={{ display: 'block', textAlign: 'center', marginBottom: 12 }}>
                  Create your account and get started in minutes
                </Text>

                <Form form={form} layout="vertical" size="large" autoComplete="off" className="register-compact-form">
                  <Form.Item
                    name="orgName"
                    label="Organisation Name"
                    rules={[
                      { required: true, whitespace: true, message: 'Organisation Name is required.' },
                      {
                        // One consolidated message (instead of stacking min/max/
                        // pattern/letter errors). Requires 2–50 chars, only
                        // letters/numbers/spaces, and at least one letter.
                        validator(_, value) {
                          if (!value) return Promise.resolve();
                          const trimmed = value.trim();
                          if (
                            trimmed.length < 2 ||
                            trimmed.length > 50 ||
                            !/^[a-zA-Z0-9\s]+$/.test(trimmed) ||
                            !/[a-zA-Z]/.test(trimmed)
                          ) {
                            return Promise.reject(
                              new Error('Please enter a valid Organisation Name (2–50 characters, letters, numbers, and spaces, with at least one letter).'),
                            );
                          }
                          return Promise.resolve();
                        },
                      },
                    ]}
                  >
                    <Input
                      prefix={<BankOutlined style={{ color: 'var(--app-color-primary)' }} />}
                      placeholder="Enter Organisation Name"
                      maxLength={50}
                    />
                  </Form.Item>

                  <Flex gap={12}>
                    <Form.Item
                      name="adminFirstName"
                      label="First Name"
                      style={{ flex: 1 }}
                      rules={rules.firstName()} validateFirst
                    >
                      <Input
                        prefix={<UserOutlined style={{ color: 'var(--app-color-primary)' }} />}
                        placeholder="Enter First Name"
                        maxLength={50}
                      />
                    </Form.Item>
                    <Form.Item
                      name="adminLastName"
                      label="Last Name"
                      style={{ flex: 1 }}
                      rules={rules.lastName()} validateFirst
                    >
                      <Input
                        prefix={<UserOutlined style={{ color: 'var(--app-color-primary)' }} />}
                        placeholder="Enter Last Name"
                        maxLength={50}
                      />
                    </Form.Item>
                  </Flex>

                  <Form.Item
                    name="adminEmail"
                    label="Email ID"
                    rules={rules.email('Email ID')}
                    normalize={(v) => (typeof v === 'string' ? v.trim() : v)}
                  >
                    <Input
                      prefix={<MailOutlined style={{ color: 'var(--app-color-primary)' }} />}
                      placeholder="Enter Email ID"
                      maxLength={100}
                    />
                  </Form.Item>

                  <Form.Item
                    name="adminPhone"
                    label="Contact Number (Optional)"
                    // Strip everything except digits — the country code is chosen
                    // from the dropdown, so it must NOT be typed here (prevents a
                    // duplicate "+971..." country code in the number).
                    normalize={(v) => (typeof v === 'string' ? v.replace(/\D/g, '') : v)}
                    rules={[
                      {
                        validator(_, value) {
                          if (!value || !value.trim()) return Promise.resolve(); // optional
                          const digits = value.replace(/\D/g, '');
                          const [min, max] = PHONE_LENGTHS[countryCode] || [7, 15];
                          if (digits.length < min || digits.length > max) {
                            const range = min === max ? `${min}` : `${min}–${max}`;
                            return Promise.reject(
                              new Error(
                                `Contact Number must be ${range} digits for ${countryCode} (do not include the country code).`,
                              ),
                            );
                          }
                          return Promise.resolve();
                        },
                      },
                    ]}
                  >
                    <Input
                      prefix={<PhoneOutlined style={{ transform: 'scaleX(-1)', color: 'var(--app-color-primary)' }} />}
                      placeholder="Enter Contact Number"
                      maxLength={15}
                      inputMode="numeric"
                      addonBefore={
                        <Select
                          value={countryCode}
                          onChange={setCountryCode}
                          style={{ width: 110 }}
                          showSearch
                          suffixIcon={<DownOutlined style={{ fontSize: 11, color: '#bfbfbf' }} />}
                          optionFilterProp="searchLabel"
                          options={COUNTRY_CODES.map((c) => ({
                            value: c.value,
                            label: flagLabel(c),
                            searchLabel: `${c.name} ${c.value}`,
                          }))}
                        />
                      }
                    />
                  </Form.Item>

                  <Form.Item style={{ marginBottom: 8 }}>
                    <Button type="primary" onClick={handleStep1} block>
                      Continue to Plan Selection →
                    </Button>
                  </Form.Item>

                  <Text type="secondary" style={{ display: 'block', textAlign: 'center', fontSize: 13 }}>
                    Already have an account? <Link to="/login">Sign In</Link>
                  </Text>
                </Form>
              </Card>
            )}

            {/* Step 1: Plan Selection */}
            {step === 1 && (
              <div>
                <div style={{ textAlign: 'center', marginBottom: 24 }}>
                  <Title level={4} style={{ marginBottom: 4, color: '#fff' }}>Choose Your Plan</Title>
                  <Text style={{ color: 'rgba(255,255,255,0.6)' }}>Select the plan that best fits your organisation&apos;s needs</Text>
                </div>

                {plansLoading ? (
                  <div style={{ textAlign: 'center', padding: 40 }}>
                    <Spin size="large" />
                  </div>
                ) : (
                  <Row gutter={[16, 16]} align="stretch">
                    {plans.map((plan) => (
                      <Col xs={24} sm={12} md={6} key={plan.key} style={{ display: 'flex' }}>
                        <Card
                          hoverable
                          onClick={() => setSelectedPlan(plan.key)}
                          style={{
                            borderRadius: 12,
                            border: selectedPlan === plan.key
                              ? `2px solid ${plan.color}`
                              : '1px solid #f0f0f0',
                            cursor: 'pointer',
                            position: 'relative',
                            transition: 'all 0.2s',
                            width: '100%',
                            boxShadow: selectedPlan === plan.key
                              ? `0 4px 20px ${plan.color}30`
                              : undefined,
                          }}
                          bodyStyle={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', height: '100%' }}
                        >
                          {plan.popular && (
                            <div style={{
                              position: 'absolute', top: -1, left: 16,
                              background: plan.color, color: '#fff',
                              fontSize: 11, padding: '2px 10px',
                              borderRadius: '0 0 8px 8px', fontWeight: 600,
                              zIndex: 1,
                            }}>
                              POPULAR
                            </div>
                          )}

                          {selectedPlan === plan.key && (
                            <div style={{
                              position: 'absolute', top: 10, right: 12,
                              background: plan.color, borderRadius: '50%',
                              width: 22, height: 22,
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}>
                              <CheckOutlined style={{ color: '#fff', fontSize: 12 }} />
                            </div>
                          )}

                          <PlanTag plan={plan.key} style={{ marginBottom: 8, marginTop: plan.popular ? 18 : 0, alignSelf: 'flex-start' }}>
                            {plan.label}
                          </PlanTag>

                          <div style={{ marginBottom: 8 }}>
                            <span style={{ fontSize: 24, fontWeight: 700, color: plan.color }}>
                              {plan.price}
                            </span>
                            {plan.period && (
                              <span style={{ fontSize: 13, color: '#888', marginLeft: 4 }}>{plan.period}</span>
                            )}
                          </div>

                          {/* Per-country price lines (from country packages) */}
                          {(() => {
                            const lines = (packages || [])
                              .filter((pkg) => !pkg.isDefault && pkg.prices && pkg.prices[plan.key])
                              .map((pkg) => ({
                                code: pkg.countryCode,
                                currency: (pkg.currency || '').toUpperCase(),
                                monthly: pkg.prices[plan.key]?.monthly ?? 0,
                                yearly: pkg.prices[plan.key]?.yearly ?? 0,
                              }))
                              .filter((r) => r.monthly > 0 || r.yearly > 0);
                            if (lines.length === 0) return null;
                            return (
                              <div style={{ fontSize: 10, color: '#999', marginBottom: 8, lineHeight: 1.6 }}>
                                {lines.map((r) => (
                                  <div key={r.code}>
                                    <span style={{ color: '#bbb', marginRight: 4 }}>{r.code}:</span>
                                    Monthly <strong style={{ color: '#555' }}>{fmtPrice(r.monthly, r.currency)}</strong>
                                    {r.yearly > 0 && <> / Yearly <strong style={{ color: '#555' }}>{fmtPrice(r.yearly, r.currency)}</strong></>}
                                  </div>
                                ))}
                              </div>
                            );
                          })()}

                          {/* Limits */}
                          <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>
                            <div><strong style={{ fontSize: 12 }}>Users:</strong> {plan.maxUsers ? `Up to ${plan.maxUsers}` : 'Unlimited'}</div>
                            <div><strong style={{ fontSize: 12 }}>Storage:</strong> {plan.maxStorageGB ? `${plan.maxStorageGB} GB` : 'Unlimited'}</div>
                          </div>

                          <Divider style={{ margin: '10px 0' }} />

                          <ul style={{ listStyle: 'none', padding: 0, margin: 0, flex: 1 }}>
                            {plan.features.map((f) => (
                              <li key={f} style={{ fontSize: 12, color: '#555', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                                <CheckOutlined style={{ color: plan.color, fontSize: 11 }} />
                                {f}
                              </li>
                            ))}
                          </ul>
                        </Card>
                      </Col>
                    ))}
                  </Row>
                )}

                {selectedPlan === 'enterprise' && (
                  <Card style={{ marginTop: 16, background: '#fffbe6', border: '1px solid #ffe58f' }}>
                    <Flex align="center" gap={8}>
                      <CrownOutlined style={{ color: '#fa8c16', fontSize: 18 }} />
                      <Text>
                        <strong>Enterprise Plan:</strong> Our team will contact you within 24 hours to set up your custom plan after registration.
                      </Text>
                    </Flex>
                  </Card>
                )}

                <Flex gap={12} style={{ marginTop: 24 }} justify="space-between">
                  <Button
                    icon={<ArrowLeftOutlined />}
                    onClick={() => setStep(0)}
                    size="large"
                  >
                    Back
                  </Button>
                  {selectedPlan ? (
                    <Button
                      type="primary"
                      size="large"
                      loading={loading}
                      onClick={handleSubmit}
                      style={{ flex: 1 }}
                    >
                      Create Organisation with {plans.find(p => p.key === selectedPlan)?.label} Plan
                    </Button>
                  ) : (
                    // No plan chosen yet: keep the button visible with readable
                    // text on the dark background, show a not-allowed cursor, and
                    // surface a tooltip explaining why it's disabled.
                    <Tooltip title="Please select a plan to continue">
                      <span style={{ flex: 1, display: 'inline-block', cursor: 'not-allowed' }}>
                        <Button
                          type="primary"
                          size="large"
                          disabled
                          style={{
                            width: '100%',
                            pointerEvents: 'none',
                            background: 'rgba(255,255,255,0.12)',
                            borderColor: 'rgba(255,255,255,0.25)',
                            color: 'rgba(255,255,255,0.75)',
                          }}
                        >
                          Select a Plan to Continue
                        </Button>
                      </span>
                    </Tooltip>
                  )}
                </Flex>

                <Text style={{ display: 'block', textAlign: 'center', fontSize: 12, marginTop: 12, color: 'rgba(255,255,255,0.5)' }}>
                  You can upgrade or change your plan anytime after registration.
                </Text>
              </div>
            )}
          </div>
        </Flex>
      </Layout.Content>
    </Layout>
  );
};

export default RegisterPage;
