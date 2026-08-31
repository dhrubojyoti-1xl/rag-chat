import { useState, useEffect } from 'react';
import {
  Card, Typography, Tag, Progress, Button, Modal, Radio,
  message, Divider, Row, Col, Statistic, Alert, Spin, Space,
  Input, Timeline, Empty, Badge, theme as antdTheme,
} from 'antd';
import {
  CrownOutlined, CheckOutlined, RiseOutlined, SafetyCertificateOutlined,
  CalendarOutlined, TeamOutlined, DatabaseOutlined, TagOutlined,
  CloseCircleOutlined, MailOutlined, PhoneOutlined, FileTextOutlined,
  ClockCircleOutlined, CheckCircleOutlined, StarOutlined,
  DownOutlined, UpOutlined,
} from '@ant-design/icons';
import billingService from '../../services/billing.service.js';
import DemoCheckoutModal from '../../components/billing/DemoCheckoutModal.jsx';
import InvoiceReceiptModal, { money } from '../../components/billing/InvoiceReceiptModal.jsx';
import planService from '../../services/plan.service.js';
import couponService from '../../services/coupon.service.js';
import PageHeader from '../../components/common/PageHeader.jsx';
import { getPlanColorName, getPlanHex } from '../../utils/planColors.js';
import PlanTag from '../../components/common/PlanTag.jsx';

const { Title, Text } = Typography;
const { Option } = Radio;

const PLAN_ORDER = ['free', 'starter', 'professional', 'enterprise'];

const PLAN_INFO = {
  free:         { label: 'Free',         color: '#52c41a', tagColor: 'green'  },
  starter:      { label: 'Starter',      color: '#1890ff', tagColor: 'blue'   },
  professional: { label: 'Professional', color: '#722ed1', tagColor: 'purple' },
  enterprise:   { label: 'Enterprise',   color: '#fa8c16', tagColor: 'gold'   },
};

const STATUS_COLORS = {
  trial:     'blue',
  active:    'green',
  past_due:  'red',
  suspended: 'red',
  cancelled: 'default',
};

const STATUS_LABELS = {
  trial:     'Trial',
  active:    'Active',
  past_due:  'Past Due',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
};

const formatBytes = (bytes) => {
  if (bytes === null || bytes === undefined) return 'Unlimited';
  if (!bytes || bytes === '0') return '0 GB';
  const gb = Number(bytes) / (1024 * 1024 * 1024);
  // 2 decimals (e.g. "71.82 MB") to match the Dashboard / Storage Usage pages,
  // instead of a rounded "72 MB".
  return gb >= 1 ? `${gb.toFixed(2)} GB` : `${(Number(bytes) / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDate = (date) =>
  date ? new Date(date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';

// Currency → display symbol. Used by the per-country breakdown rendered
// under each plan card in the upgrade modal so each line reads naturally
// (e.g. "CA$100" instead of "CAD 100"). Falls back to the raw ISO code
// when a currency isn't in the table — keeps the UI honest about new
// currencies instead of silently dropping them.
const CURRENCY_SYMBOL = {
  USD: '$', INR: '₹', GBP: '£', EUR: '€', JPY: '¥',
  CAD: 'CA$', AUD: 'A$', AED: 'AED ', SGD: 'S$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', NZD: 'NZ$',
};
const formatPriceWithSymbol = (amount, currency) => {
  const symbol = CURRENCY_SYMBOL[currency] || `${currency} `;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${symbol}${Number(amount || 0).toLocaleString(locale)}`;
};

// Fallback prices & features if API unavailable
const FALLBACK_PRICES = {
  starter:      { INR: { monthly: 999,  yearly: 799  }, USD: { monthly: 12, yearly: 10 } },
  professional: { INR: { monthly: 2999, yearly: 2399 }, USD: { monthly: 35, yearly: 28 } },
  enterprise:   null,
};

const FALLBACK_FEATURES = {
  free:         ['Up to 5 Users', '10 GB Storage', 'Basic Document Management', 'Email Support'],
  starter:      ['Up to 25 Users', '50 GB Storage', 'E-Signatures', 'Expiry Tracking', 'Reports & Analytics', 'Priority Support'],
  professional: ['Up to 100 Users', '200 GB Storage', 'Audit Logs', 'Advanced Roles', 'Watermarking', 'Approval Workflows', 'Dedicated Manager'],
  enterprise:   ['Unlimited Users', 'Unlimited Storage', 'Everything in Professional', 'SSO Integration', 'Custom API', 'On-Premise Option', '24/7 Support'],
};

const BillingPage = () => {
  // Dashboard colour picked in the header. Used below as `accent` — see the
  // note where it's defined.
  const { token } = antdTheme.useToken();

  const [info, setInfo]                   = useState(null);
  const [loading, setLoading]             = useState(true);
  const [upgradeModal, setUpgradeModal]   = useState(false);
  const [demoModal, setDemoModal]         = useState(false);
  const [selectedPlan, setSelectedPlan]   = useState('professional');
  const [billingCycle, setBillingCycle]   = useState('monthly');
  // Currency defaults to USD (the universal pricing currency). It is then
  // overridden by the backend's geo-resolved currency (the /public/plans
  // response carries `currency` from countryPackage resolution against
  // CF-IPCountry / ?country=) when a country package exists. The manual
  // currency toggle was removed — pricing is USD-by-default with per-country
  // overrides handled server-side.
  const [currency, setCurrency]           = useState('USD');
  const [currencyManuallyPicked, setCurrencyManuallyPicked] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [prices, setPrices]               = useState(FALLBACK_PRICES);
  const [upgradeFeatures, setUpgradeFeatures] = useState(FALLBACK_FEATURES);
  // Full plan list from API (sorted by sortOrder). This is the source of truth
  // for what plans exist — including super-admin-created custom plans.
  // Every plan (core + custom from Plan Management) so the upgrade modal can
  // list them all, not just the four hardcoded tiers.
  const [allPlans, setAllPlans]           = useState([]);
  // Country packages — full list of active per-country pricing rows.
  // Used by the Upgrade Plan modal to render a small breakdown under
  // each plan card (e.g. "CA: Monthly CA$100 / Yearly CA$100"). Same
  // data the admin Plan Management page uses, exposed via the public
  // /plans endpoint so the dashboard's upgrade flow doesn't need a
  // separate admin-only call.
  const [countryPackages, setCountryPackages] = useState([]);
  const [couponInput, setCouponInput]     = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [invoices, setInvoices] = useState([]);
  const [invoiceReceipt, setInvoiceReceipt] = useState(null);
  // Which upgrade-modal plan cards have their full feature list expanded (keyed
  // by plan key). The cards show the first few features by default; this lets
  // the org admin reveal the rest — mirroring the Master Admin Plan Management
  // cards so an informed upgrade decision doesn't require leaving the modal.
  const [expandedFeatureCards, setExpandedFeatureCards] = useState({});
  const toggleFeatureCard = (key) =>
    setExpandedFeatureCards((prev) => ({ ...prev, [key]: !prev[key] }));
  const [planHistory, setPlanHistory] = useState([]);

  // This org's invoices (Billing → Payment History). Best-effort — an empty
  // list just shows the "no payments yet" state.
  const fetchInvoices = () =>
    billingService.getInvoices()
      .then((r) => setInvoices(r.data?.data?.invoices || []))
      .catch(() => {});

  // Plan-change history (payments + referral bonuses). Best-effort.
  const fetchPlanHistory = () =>
    billingService.getPlanHistory()
      .then((r) => setPlanHistory(r.data?.data || []))
      .catch(() => {});

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [billingRes, plansRes] = await Promise.allSettled([
          billingService.getBillingInfo(),
          planService.getPublicPlans(),
        ]);

        if (billingRes.status === 'fulfilled') {
          setInfo(billingRes.value.data.data);
        } else {
          message.error('Unable to load billing info. Please try again.');
        }

        if (plansRes.status === 'fulfilled') {
          const apiPlans = plansRes.value.data.data.plans || [];
          // `packages` was added to the public/plans response so the
          // upgrade modal can render a per-country price breakdown
          // under each plan card. Empty array is the correct fallback
          // when no packages are configured (the breakdown just doesn't
          // render at all in that case).
          setCountryPackages(plansRes.value.data.data.packages || []);
          // Auto-pick currency from the backend's geo-resolved country.
          // Skip when the user has already manually toggled — their
          // explicit choice always wins. Only INR/USD are mapped here
          // because that's all the toggle currently supports; if the
          // resolver returns EUR/GBP we leave the default INR alone
          // rather than render a value the toggle can't switch back
          // to. Once the toggle gains more currencies, extend this.
          if (!currencyManuallyPicked) {
            const resolvedCurrency = String(plansRes.value.data.data.currency || '').toUpperCase();
            if (resolvedCurrency === 'INR') setCurrency('INR');
            else if (resolvedCurrency === 'USD') setCurrency('USD');
          }
          if (apiPlans.length > 0) {
            setAllPlans(apiPlans.map((p) => ({ key: p.key, name: p.name })));
            const builtPrices = {};
            const builtFeatures = {};
            apiPlans.forEach((plan) => {
              // Only Enterprise is true "Custom" (Contact Sales). Every other
              // plan gets a concrete price entry — even a $0 one renders as "$0"
              // (not "Custom"), and crucially this also lets the per-country
              // price breakdown below show for plans whose USD base is 0 but
              // that DO have country-specific prices configured.
              const isEnterpriseCustom = plan.key === 'enterprise';
              builtPrices[plan.key] = isEnterpriseCustom ? null : {
                INR: { monthly: plan.monthlyPriceINR || 0, yearly: plan.yearlyPriceINR || 0 },
                USD: { monthly: plan.monthlyPriceUSD || 0, yearly: plan.yearlyPriceUSD || 0 },
              };
              builtFeatures[plan.key] = plan.features;
            });
            setPrices(builtPrices);
            setUpgradeFeatures(builtFeatures);
          }
        }
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
    fetchInvoices();
    fetchPlanHistory();
  }, []);

  // Derive a display label/color/tagColor for a plan, preferring API data and
  // falling back to the hardcoded PLAN_INFO for the built-in plan keys.
  const getPlanMeta = (planKey) => {
    const apiPlan = allPlans.find((p) => p.key === planKey);
    const fallback = PLAN_INFO[planKey];
    return {
      label: apiPlan?.name || fallback?.label || planKey,
      color: fallback?.color || '#1890ff',
      tagColor: fallback?.tagColor || 'blue',
    };
  };

  const handlePlanChange    = (plan) => { setSelectedPlan(plan); setAppliedCoupon(null); setCouponInput(''); };
  const handleCycleChange   = (e) => { setBillingCycle(e.target.value); setAppliedCoupon(null); };

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setCouponLoading(true);
    try {
      const res = await couponService.validateCoupon(couponInput.trim(), selectedPlan, currency);
      setAppliedCoupon(res.data.data);
      message.success(res.data.message || 'Coupon applied!');
    } catch (err) {
      message.error(err?.response?.data?.message || 'Invalid coupon code.');
      setAppliedCoupon(null);
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => { setAppliedCoupon(null); setCouponInput(''); };

  const getDiscountAmount = () => {
    if (!appliedCoupon || !prices[selectedPlan]) return 0;
    const original = prices[selectedPlan]?.[currency]?.[billingCycle] || 0;
    if (appliedCoupon.discountType === 'percentage')
      return Math.round((original * appliedCoupon.discountValue) / 100 * 100) / 100;
    if (appliedCoupon.discountType === 'fixed_inr' && currency === 'INR')
      return Math.min(appliedCoupon.discountValue, original);
    if (appliedCoupon.discountType === 'fixed_usd' && currency === 'USD')
      return Math.min(appliedCoupon.discountValue, original);
    return 0;
  };

  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) return resolve();
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = reject;
      document.body.appendChild(s);
    });

  const handleUpgrade = async () => {
    if (selectedPlan === 'enterprise') {
      setUpgradeModal(false);
      window.open('mailto:sales@odms.io?subject=Enterprise Plan Enquiry', '_blank');
      return;
    }
    // No real gateway configured → run the simulated checkout instead of hitting
    // Stripe/Razorpay. The real flow below is untouched and resumes automatically
    // once payment keys are set.
    if (info?.demoMode) {
      setUpgradeModal(false);
      setDemoModal(true);
      return;
    }
    setPaymentLoading(true);
    try {
      const res = await billingService.createOrder({
        plan: selectedPlan, billingCycle, currency,
        couponCode: appliedCoupon?.code || undefined,
      });
      const orderData = res.data.data;

      if (orderData.gateway === 'stripe') {
        await loadScript('https://js.stripe.com/v3/');
        const stripe = window.Stripe(orderData.publishableKey);
        const { error, paymentIntent } = await stripe.confirmCardPayment(orderData.clientSecret, {
          payment_method: { card: {} },
        });
        if (error) { message.error(error.message || 'Stripe payment failed.'); return; }
        if (paymentIntent.status === 'succeeded') {
          await billingService.verifyStripePayment({
            paymentIntentId: paymentIntent.id, plan: selectedPlan,
            billingCycle, currency, couponCode: appliedCoupon?.code || undefined,
          });
          message.success('Payment successful! Your plan has been upgraded.');
          setUpgradeModal(false);
          billingService.getBillingInfo().then(r => setInfo(r.data.data));
        }
      } else {
        await loadScript('https://checkout.razorpay.com/v1/checkout.js');
        const options = {
          key: orderData.keyId,
          amount: orderData.amount * 100,
          currency: 'INR',
          name: 'Dizola',
          description: `${planMetaFor(selectedPlan).label} Plan – ${billingCycle === 'yearly' ? 'Annual' : 'Monthly'}`,
          order_id: orderData.orderId,
          prefill: { email: orderData.orgEmail },
          theme: { color: '#722ed1' },
          handler: async (response) => {
            try {
              await billingService.verifyRazorpayPayment({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
                plan: selectedPlan, billingCycle, currency,
                couponCode: appliedCoupon?.code || undefined,
              });
              message.success('Payment successful! Your plan has been upgraded.');
              setUpgradeModal(false);
              billingService.getBillingInfo().then(r => setInfo(r.data.data));
            } catch (err) {
              message.error(err?.response?.data?.message || 'Payment verification failed.');
            }
          },
        };
        new window.Razorpay(options).open();
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to initiate payment.');
    } finally {
      setPaymentLoading(false);
    }
  };

  if (loading) return <div style={{ textAlign: 'center', padding: 80 }}><Spin size="large" /></div>;

  const storageUsedBytes  = Number(info?.storageUsed || 0);
  const isUnlimitedStorage = info?.storageLimit === null || info?.storageLimit === undefined;
  const storageLimitBytes = isUnlimitedStorage ? null : Number(info?.storageLimit);
  const storagePercent    = isUnlimitedStorage || !storageLimitBytes
    ? 0
    : Math.min(100, (storageUsedBytes / storageLimitBytes) * 100);

  const trialDaysLeft = info?.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(info.trialEndsAt) - new Date()) / (1000 * 60 * 60 * 24)))
    : null;

  // Resolve display meta for ANY plan key — core tiers from the fixed
  // PLAN_INFO, custom plans from the live plan list + the shared colour util.
  const planMetaFor = (key) =>
    PLAN_INFO[key] || {
      label:
        allPlans.find((p) => p.key === key)?.name ||
        (key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Free'),
      color: getPlanHex(key),
      tagColor: getPlanColorName(key),
    };

  // Show EVERY plan (core + custom) in the upgrade modal, not just core tiers
  // above the current one. Core tiers stay in canonical order, custom plans
  // follow. The org's current plan is excluded (nothing to "upgrade" to).
  //
  // Source of truth is ONLY the plans returned by the API (Plan Management).
  // There is deliberately NO hardcoded fallback here: if the plans fetch fails
  // or returns empty, we'd rather show nothing than display phantom tiers that
  // don't actually exist in Plan Management (the cause of the old defect).
  const planKeys = allPlans.map((p) => p.key);
  const upgradePlans = planKeys
    .filter((k) => k && k !== info?.plan)
    .sort((a, b) => {
      const ai = PLAN_ORDER.indexOf(a);
      const bi = PLAN_ORDER.indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return 0;
    });
  // Plans actually offered in the upgrade modal — every real plan except the
  // current one and the free tier (you don't "upgrade" to free).
  const upgradeOptions = upgradePlans.filter((p) => p !== 'free');

  const planMeta = planMetaFor(info?.plan);

  // Accent for the CURRENT-PLAN surfaces (plan heading, crown/star/check
  // icons, storage bar, usage figures).
  //
  // Follows the dashboard colour chosen in the header, in BOTH light and dark
  // mode. AntD derives `colorPrimary` through the active algorithm, so this is
  // already the mode-appropriate shade of the selected colour — no branching
  // on mode needed. The per-tier plan colour (Enterprise orange, Pro purple, …)
  // no longer drives these surfaces.
  //
  // Deliberately NOT applied to the plan-comparison cards or the checkout
  // modal further down — those show several plans side by side and rely on
  // each tier keeping its OWN colour to stay tellable apart. Forcing one
  // accent across them would flatten the comparison into a single hue.
  const accent = token.colorPrimary;
  const planFeatures     = upgradeFeatures[info?.plan] || FALLBACK_FEATURES[info?.plan] || [];

  return (
    <div>
      <PageHeader
        title="Billing & Subscription"
        subtitle="Manage your plan, usage, and payment details"
        breadcrumbs={[{ label: 'Billing' }]}
        extra={
          upgradePlans.length > 0 && (
            <Button type="primary" icon={<RiseOutlined />} onClick={() => setUpgradeModal(true)}>
              Upgrade Plan
            </Button>
          )
        }
      />

      {/* Trial banner */}
      {info?.status === 'trial' && trialDaysLeft !== null && (
        <Alert
          type={trialDaysLeft <= 3 ? 'error' : trialDaysLeft <= 7 ? 'warning' : 'info'}
          showIcon
          icon={<ClockCircleOutlined />}
          message={
            trialDaysLeft === 0
              ? 'Your trial has expired. Upgrade now to continue using Dizola.'
              : `Your trial ends in ${trialDaysLeft} day${trialDaysLeft > 1 ? 's' : ''} — ${formatDate(info.trialEndsAt)}`
          }
          action={
            upgradePlans.length > 0 && (
              <Button type="primary" size="small" onClick={() => setUpgradeModal(true)}>
                Upgrade Now
              </Button>
            )
          }
          style={{ marginBottom: 20 }}
        />
      )}

      {/* Past due banner */}
      {info?.status === 'past_due' && (
        <Alert
          type="error" showIcon
          message="Payment required. Your trial has ended. Please complete payment to continue."
          action={
            <Button type="primary" size="small" danger onClick={() => setUpgradeModal(true)}>
              Pay Now
            </Button>
          }
          style={{ marginBottom: 20 }}
        />
      )}

      <Row gutter={[20, 20]} align="stretch">

        {/* ── Left Column ─────────────────────────────────────────────── */}
        <Col xs={24} lg={14} style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, width: '100%', flex: 1, height: '100%' }}>

          {/* Current Plan Card */}
          <Card style={{ borderRadius: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <Text type="secondary" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 1 }}>
                  Current Plan
                </Text>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                  <Title level={2} style={{ margin: 0, color: accent }}>{planMeta.label}</Title>
                  <Tag color={STATUS_COLORS[info?.status] || 'blue'}>
                    {STATUS_LABELS[info?.status] || info?.status}
                  </Tag>
                </div>
              </div>
              <div style={{
                width: 56, height: 56, borderRadius: '50%',
                background: `${accent}18`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <CrownOutlined style={{ fontSize: 26, color: accent }} />
              </div>
            </div>

            <Divider style={{ margin: '16px 0' }} />

            <Row gutter={[16, 12]}>
              {info?.billingCycle && (
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Billing Cycle</Text>
                  <div>
                    <Text strong style={{ textTransform: 'capitalize' }}>{info.billingCycle}</Text>
                  </div>
                </Col>
              )}
              {info?.status === 'trial' && info?.trialEndsAt && (
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Trial Ends</Text>
                  <div>
                    <Text strong>{formatDate(info.trialEndsAt)}</Text>
                  </div>
                </Col>
              )}
              {info?.status === 'active' && info?.currentPeriodStart && (
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Current Period</Text>
                  <div>
                    <Text strong>{formatDate(info.currentPeriodStart)}</Text>
                  </div>
                </Col>
              )}
              {info?.status === 'active' && info?.currentPeriodEnd && (
                <Col span={12}>
                  <Text type="secondary" style={{ fontSize: 12 }}>Next Renewal</Text>
                  <div>
                    <Text strong>{formatDate(info.currentPeriodEnd)}</Text>
                  </div>
                </Col>
              )}
            </Row>

            {/* No upgrade button here — the single primary "Upgrade Plan" entry
                lives in the page header (top-right). Repeating the same action
                across the Current Plan card, the features banner and the empty
                payment-history state was redundant (tester-reported). */}

            {info?.plan === 'enterprise' && (
              <>
                <Divider style={{ margin: '16px 0' }} />
                <Space>
                  <Button icon={<MailOutlined />}
                    onClick={() => window.open('mailto:support@odms.io', '_blank')}>
                    Contact Support
                  </Button>
                  <Button icon={<PhoneOutlined />}
                    onClick={() => { window.location.href = 'tel:+919876543210'; }}>
                    Talk to Sales
                  </Button>
                </Space>
              </>
            )}
          </Card>

          {/* Plan Features Card */}
          <Card
            title={
              <Space>
                <StarOutlined style={{ color: accent }} />
                What's Included in {planMeta.label}
              </Space>
            }
            style={{ borderRadius: 12, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}
            bodyStyle={{ flex: '1 1 auto', minHeight: 0 }}
          >
            <Row gutter={[12, 10]}>
              {planFeatures.map((feature, i) => (
                <Col xs={24} sm={12} key={i}>
                  <Space>
                    <CheckCircleOutlined style={{ color: accent }} />
                    <Text>{feature}</Text>
                  </Space>
                </Col>
              ))}
            </Row>
          </Card>
          </div>
        </Col>

        {/* ── Right Column ─────────────────────────────────────────────── */}
        <Col xs={24} lg={10} style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, width: '100%', flex: 1, height: '100%' }}>

          {/* Usage Card */}
          <Card
            title={<Space><DatabaseOutlined />Usage Overview</Space>}
            style={{ borderRadius: 12 }}
          >
            {/* Scope hint — this card reflects THIS organisation's usage, not
                the platform-wide totals shown in Super Admin → Platform
                Analytics ("Across all organisations"). Prevents the two being
                mistaken for the same number. */}
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
              Usage for this organisation
            </Text>

            {/* Storage */}
            <div style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text strong>Storage</Text>
                <Text type="secondary">
                  {formatBytes(info?.storageUsed)} / {isUnlimitedStorage ? 'Unlimited' : formatBytes(storageLimitBytes)}
                </Text>
              </div>
              {isUnlimitedStorage ? (
                <Progress percent={100} strokeColor={accent} format={() => '∞ Unlimited'} />
              ) : (
                <Progress
                  percent={Math.min(storagePercent, 100)}
                  format={() => (storagePercent === 0
                    ? '0%'
                    : storagePercent < 0.1 ? '<0.1%' : `${storagePercent.toFixed(1)}%`)}
                  status={storagePercent >= 90 ? 'exception' : 'active'}
                  strokeColor={
                    storagePercent >= 90 ? '#ff4d4f'
                    : storagePercent >= 70 ? '#fa8c16'
                    : accent
                  }
                />
              )}
              {!isUnlimitedStorage && storagePercent >= 80 && (
                <Text type="danger" style={{ fontSize: 12 }}>
                  Storage almost full — consider upgrading your plan
                </Text>
              )}
            </div>

            <Divider style={{ margin: '0 0 16px' }} />

            <Row gutter={16}>
              <Col span={12}>
                <Statistic
                  title={<Space size={4}><TeamOutlined /><span>Users</span></Space>}
                  value={info?.userCount || 0}
                  formatter={(value) => {
                    // Compose value + "/limit" as one string so AntD doesn't
                    // insert whitespace between them like it does with the
                    // separate `suffix` prop (which rendered "4  / 25").
                    let limit = '';
                    if (info?.plan === 'enterprise') {
                      limit = '/∞';
                    } else if (info?.plan && PLAN_ORDER.indexOf(info.plan) < 3) {
                      limit = `/${[5, 25, 100][PLAN_ORDER.indexOf(info.plan)]}`;
                    }
                    return `${value}${limit}`;
                  }}
                  valueStyle={{ color: accent }}
                />
              </Col>
              <Col span={12}>
                <Statistic
                  title={<Space size={4}><FileTextOutlined /><span>Documents</span></Space>}
                  value={info?.documentCount || 0}
                  valueStyle={{ color: accent }}
                />
              </Col>
            </Row>
          </Card>

          {/* Plan History Card — one timeline of everything that changed the
              plan: payments (from invoices, with receipts) AND non-payment
              extensions like referral bonuses (from plan history). Merged and
              sorted newest-first so the renewal date is fully explained.
              Plan-history rows with reason 'payment' are skipped here to avoid
              duplicating the invoice rows that already represent those payments. */}
          {(() => {
            const events = [
              ...invoices.map((inv) => ({
                kind: 'payment',
                key: `inv-${inv.id}`,
                at: inv.createdAt,
                invoice: inv,
              })),
              ...planHistory
                .filter((h) => h.reason !== 'payment')
                .map((h) => ({ kind: 'change', key: `ph-${h.id}`, at: h.createdAt, h })),
            ].sort((a, b) => new Date(b.at) - new Date(a.at));

            return (
              <Card
                title={<Space><CalendarOutlined />Plan History</Space>}
                style={{ borderRadius: 12, flex: '1 1 auto', display: 'flex', flexDirection: 'column', minHeight: 0 }}
                bodyStyle={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', minHeight: 0 }}
              >
                {events.length > 0 ? (
                  <Timeline
                    items={events.map((e) =>
                      e.kind === 'payment'
                        ? {
                            color: 'blue',
                            children: (
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                <div>
                                  <Space size={6} wrap>
                                    <Text strong>Payment</Text>
                                    <Tag>{planMetaFor(e.invoice.plan).label}</Tag>
                                  </Space>
                                  <div>
                                    <Text type="secondary" style={{ fontSize: 12, fontFamily: 'monospace' }}>{e.invoice.invoiceNumber}</Text>
                                  </div>
                                  <div><Text type="secondary" style={{ fontSize: 12 }}>{formatDate(e.invoice.createdAt)}</Text></div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                  <Text strong>{money(e.invoice.amount, e.invoice.currency)}</Text>
                                  <br />
                                  <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => setInvoiceReceipt(e.invoice)}>
                                    View receipt
                                  </Button>
                                </div>
                              </div>
                            ),
                          }
                        : {
                            color: e.h.reason === 'referral_bonus' ? 'green' : 'gold',
                            children: (
                              <div>
                                <Space size={6} wrap>
                                  <Text strong style={{ textTransform: 'capitalize' }}>{e.h.action}</Text>
                                  {e.h.reason === 'referral_bonus' && <Tag color="green">Referral bonus</Tag>}
                                  {typeof e.h.days === 'number' && e.h.days > 0 && <Tag color="blue">+{e.h.days} days</Tag>}
                                </Space>
                                {e.h.note && <div><Text type="secondary" style={{ fontSize: 12 }}>{e.h.note}</Text></div>}
                                <div>
                                  <Text type="secondary" style={{ fontSize: 12 }}>
                                    {formatDate(e.h.createdAt)}
                                    {e.h.toDate && <> · renews {formatDate(e.h.toDate)}</>}
                                  </Text>
                                </div>
                              </div>
                            ),
                          },
                    )}
                  />
                ) : (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      info?.status === 'trial'
                        ? 'No plan changes yet — you are on a free trial'
                        : 'No plan history available'
                    }
                  >
                    {upgradePlans.length > 0 && (
                      <Button type="primary" size="small" onClick={() => setUpgradeModal(true)}>
                        Upgrade Now
                      </Button>
                    )}
                  </Empty>
                )}
              </Card>
            );
          })()}
          </div>
        </Col>
      </Row>

      {/* ── Upgrade Modal ──────────────────────────────────────────────── */}
      <Modal
        title={
          <Space>
            <RiseOutlined style={{ color: '#722ed1' }} />
            Upgrade Your Plan
          </Space>
        }
        open={upgradeModal}
        onCancel={() => setUpgradeModal(false)}
        footer={null}
        width={720}
      >
        {/* Plan selector */}
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          Choose the plan that fits your team:
        </Text>
        {/* Original box-grid design — all plans (core + custom) shown as
            boxes that wrap onto new rows (grows vertically, no horizontal
            scroll). */}
        {upgradeOptions.length === 0 && (
          <Empty
            description="No upgrade plans are available right now. Please refresh or try again."
            style={{ margin: '24px 0' }}
          />
        )}
        <Row gutter={[12, 12]} style={{ marginBottom: 20 }}>
          {upgradeOptions.map(plan => {
            const meta = planMetaFor(plan);
            return (
              <Col xs={24} sm={8} key={plan}>
                <Card
                  hoverable
                  onClick={() => handlePlanChange(plan)}
                  style={{
                    cursor: 'pointer',
                    border: selectedPlan === plan
                      ? `2px solid ${meta.color}`
                      : '1px solid #f0f0f0',
                    borderRadius: 10,
                    transition: 'all 0.2s',
                  }}
                  bodyStyle={{ padding: 16 }}
                >
                  {selectedPlan === plan && (
                    <div style={{
                      position: 'absolute', top: 8, right: 8,
                      background: meta.color, borderRadius: '50%',
                      width: 20, height: 20,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      <CheckOutlined style={{ color: '#fff', fontSize: 11 }} />
                    </div>
                  )}
                  <PlanTag plan={plan} style={{ marginBottom: 8 }}>
                    {meta.label}
                  </PlanTag>
                  {prices[plan] ? (
                    <div style={{ fontSize: 20, fontWeight: 700, color: meta.color, marginBottom: 6 }}>
                      {/* Use ?? not || so a genuine $0 price (a free/zero-priced
                          custom plan the Master Admin configured) renders as "$0"
                          — with || the falsy 0 fell through to the dash/blank. */}
                      {currency === 'INR' ? '₹' : '$'}{prices[plan]?.[currency]?.[billingCycle] ?? '—'}
                      <span style={{ fontSize: 12, color: '#888', fontWeight: 400 }}>
                        {billingCycle === 'yearly' ? '/yr' : '/mo'}
                      </span>
                    </div>
                  ) : (
                    <div style={{ fontSize: 20, fontWeight: 700, color: meta.color, marginBottom: 6 }}>
                      Custom
                    </div>
                  )}

                  {/* Per-country price breakdown — iterates the country
                      packages list returned by /public/plans and renders
                      one short line per country that has a non-zero price
                      configured for THIS plan key. So a Canada (CAD) or
                      New Zealand (NZD) entry the admin adds in Plan
                      Management appears here automatically. Hidden for
                      Custom (Enterprise) plans and for plans with no
                      country-specific prices. Mirrors the secondary
                      price line on the admin Plan Management cards. */}
                  {prices[plan] && (() => {
                    const rows = (countryPackages || [])
                      .filter((pkg) => !pkg.isDefault && pkg.prices && pkg.prices[plan])
                      .map((pkg) => ({
                        countryCode: pkg.countryCode,
                        currency: (pkg.currency || '').toUpperCase(),
                        monthly: pkg.prices[plan]?.monthly ?? 0,
                        yearly: pkg.prices[plan]?.yearly ?? 0,
                      }))
                      .filter((r) => r.monthly > 0 || r.yearly > 0);
                    if (rows.length === 0) return null;
                    return (
                      <div style={{ fontSize: 10, color: '#999', marginBottom: 8, lineHeight: 1.6 }}>
                        {rows.map((r) => (
                          <div key={r.countryCode}>
                            <span style={{ color: '#bbb', marginRight: 4 }}>{r.countryCode}:</span>
                            Monthly <strong style={{ color: '#555' }}>{formatPriceWithSymbol(r.monthly, r.currency)}</strong>
                            {r.yearly > 0 && (
                              <>
                                {' / '}Yearly <strong style={{ color: '#555' }}>{formatPriceWithSymbol(r.yearly, r.currency)}</strong>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  {(() => {
                    const featureList = upgradeFeatures[plan] || FALLBACK_FEATURES[plan] || [];
                    const isExpanded = expandedFeatureCards[plan];
                    const shown = isExpanded ? featureList : featureList.slice(0, 3);
                    const extra = featureList.length - 3;
                    return (
                      <>
                        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                          {shown.map(f => (
                            // align-items:flex-start (not center) so a long
                            // feature that wraps to multiple lines keeps its tick
                            // at the top-left next to the first line — instead of
                            // the tick floating in the vertical middle of the
                            // wrapped text, which looked inconsistent next to the
                            // short single-line features on other cards.
                            <li key={f} style={{ fontSize: 11, color: '#555', marginBottom: 3, display: 'flex', alignItems: 'flex-start', gap: 4 }}>
                              <CheckOutlined style={{ color: meta.color, fontSize: 10, marginTop: 2, flexShrink: 0 }} />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                        {featureList.length > 3 && (
                          <Button
                            type="link"
                            size="small"
                            icon={isExpanded ? <UpOutlined /> : <DownOutlined />}
                            // Stop the click from bubbling to the card, so
                            // expanding features doesn't also switch the
                            // selected plan.
                            onClick={(e) => { e.stopPropagation(); toggleFeatureCard(plan); }}
                            style={{ padding: 0, height: 'auto', fontSize: 11, color: meta.color, marginTop: 4 }}
                          >
                            {isExpanded ? 'Show less' : `...and ${extra} more`}
                          </Button>
                        )}
                      </>
                    );
                  })()}
                </Card>
              </Col>
            );
          })}
        </Row>

        {selectedPlan !== 'enterprise' && prices[selectedPlan] && (
          <>
            <Divider />
            <Row gutter={16} style={{ marginBottom: 16 }}>
              <Col span={24}>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>Billing Cycle</Text>
                <Radio.Group value={billingCycle} onChange={handleCycleChange} buttonStyle="solid">
                  <Radio.Button value="monthly">Monthly</Radio.Button>
                  <Radio.Button value="yearly">
                    Yearly <Tag color="green" style={{ margin: '0 0 0 4px', fontSize: 10 }}>Save ~20%</Tag>
                  </Radio.Button>
                </Radio.Group>
              </Col>
            </Row>

            {/* Coupon */}
            <div style={{ marginBottom: 16 }}>
              <Text strong style={{ display: 'block', marginBottom: 8 }}>
                <TagOutlined style={{ marginRight: 6 }} />Coupon Code
              </Text>
              {appliedCoupon ? (
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  background: '#f6ffed', border: '1px solid #b7eb8f',
                  borderRadius: 8, padding: '8px 12px',
                }}>
                  <TagOutlined style={{ color: '#52c41a' }} />
                  <Text style={{ color: '#52c41a', flex: 1 }}>
                    <strong>{appliedCoupon.code}</strong> — {appliedCoupon.description || (
                      appliedCoupon.discountType === 'percentage'
                        ? `${appliedCoupon.discountValue}% off`
                        // Symbol comes from the COUPON's currency, not the
                        // plan's — otherwise an INR-priced coupon rendered as
                        // "$10 off" on a USD plan while giving 0 discount.
                        : `${appliedCoupon.discountType === 'fixed_inr' ? '₹' : '$'}${appliedCoupon.discountValue} off`
                    )}
                  </Text>
                  <CloseCircleOutlined
                    style={{ color: '#ff4d4f', cursor: 'pointer' }}
                    onClick={handleRemoveCoupon}
                  />
                </div>
              ) : (
                <Input.Search
                  placeholder="Enter coupon code"
                  value={couponInput}
                  onChange={e => setCouponInput(e.target.value.toUpperCase())}
                  onSearch={handleApplyCoupon}
                  enterButton="Apply"
                  loading={couponLoading}
                  style={{ maxWidth: 320 }}
                />
              )}
            </div>

            {/* Price summary */}
            <div style={{ background: '#f9f9f9', padding: 16, borderRadius: 10, marginBottom: 20 }}>
              {appliedCoupon && getDiscountAmount() > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <Text type="secondary">Original Price</Text>
                    <Text type="secondary" style={{ textDecoration: 'line-through' }}>
                      {currency === 'INR' ? '₹' : '$'}{prices[selectedPlan]?.[currency]?.[billingCycle]}
                    </Text>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <Text style={{ color: '#52c41a' }}>Coupon Discount ({appliedCoupon.code})</Text>
                    <Text style={{ color: '#52c41a' }}>
                      − {currency === 'INR' ? '₹' : '$'}{getDiscountAmount()}
                    </Text>
                  </div>
                  <Divider style={{ margin: '8px 0' }} />
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text strong>Total ({billingCycle === 'yearly' ? 'Annual' : 'Monthly'})</Text>
                <Text strong style={{ fontSize: 22, color: planMetaFor(selectedPlan).color }}>
                  {currency === 'INR' ? '₹' : '$'}
                  {appliedCoupon && getDiscountAmount() > 0
                    ? Math.max(0, (prices[selectedPlan]?.[currency]?.[billingCycle] || 0) - getDiscountAmount())
                    : prices[selectedPlan]?.[currency]?.[billingCycle]}
                  <span style={{ fontSize: 13, color: '#888', fontWeight: 400 }}>
                    {billingCycle === 'yearly' ? '/yr' : '/mo'}
                  </span>
                </Text>
              </div>
              {billingCycle === 'yearly' && (() => {
                // `yearly` is the total annual price; the equivalent monthly-plan
                // cost for a year is monthly × 12. Only surface the savings badge
                // when the annual plan is genuinely cheaper (guards against a
                // misconfigured plan where yearly ≥ 12× monthly showing a
                // nonsensical negative "saving").
                const monthly = prices[selectedPlan]?.[currency]?.monthly || 0;
                const yearly = prices[selectedPlan]?.[currency]?.yearly || 0;
                if (monthly <= 0 || yearly <= 0) return null;
                const annualIfMonthly = monthly * 12;
                const pct = Math.round(((annualIfMonthly - yearly) / annualIfMonthly) * 100);
                if (pct <= 0) return null;
                return (
                  <Tag color="green" style={{ marginTop: 8 }}>
                    Save {pct}% with annual billing
                  </Tag>
                );
              })()}
            </div>
          </>
        )}

        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={() => setUpgradeModal(false)}>Cancel</Button>
          <Button
            type="primary"
            loading={paymentLoading}
            onClick={handleUpgrade}
            icon={<SafetyCertificateOutlined />}
            style={
              selectedPlan !== 'enterprise'
                ? { background: planMetaFor(selectedPlan).color, borderColor: planMetaFor(selectedPlan).color }
                : {}
            }
          >
            {selectedPlan === 'enterprise' ? 'Contact Sales' : 'Pay & Upgrade'}
          </Button>
        </Space>
      </Modal>

      {/* Simulated checkout — only opened when the backend reports demoMode
          (no real gateway configured). The real Stripe/Razorpay flow above is
          used whenever payment keys are set. */}
      <DemoCheckoutModal
        open={demoModal}
        onClose={() => setDemoModal(false)}
        onSuccess={() => {
          setDemoModal(false);
          billingService.getBillingInfo().then((r) => setInfo(r.data.data));
          fetchInvoices();
        }}
        plan={selectedPlan}
        planLabel={planMetaFor(selectedPlan).label}
        cycleLabel={billingCycle === 'yearly' ? 'Yearly' : 'Monthly'}
        currency={currency}
        couponCode={appliedCoupon?.code}
        amountLabel={formatPriceWithSymbol(
          appliedCoupon && getDiscountAmount() > 0
            ? Math.max(0, (prices[selectedPlan]?.[currency]?.[billingCycle] || 0) - getDiscountAmount())
            : (prices[selectedPlan]?.[currency]?.[billingCycle] || 0),
          currency,
        )}
        perLabel={billingCycle === 'yearly' ? '/yr' : '/mo'}
        color={planMetaFor(selectedPlan).color}
      />

      <InvoiceReceiptModal
        open={!!invoiceReceipt}
        invoice={invoiceReceipt}
        showOrg={false}
        onClose={() => setInvoiceReceipt(null)}
      />
    </div>
  );
};

export default BillingPage;
