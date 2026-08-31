import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Card, Button, Typography, Tag, Divider, message, Spin, Row, Col, Radio } from 'antd';
import { CheckOutlined, CrownOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import billingService from '../../services/billing.service.js';
import api from '../../services/api.js';
import Logo from '../../components/common/Logo.jsx';

const { Title, Text } = Typography;

const PLAN_INFO = {
  free:         { label: 'Free',         color: 'green',  INR: { monthly: 0,    yearly: 0    }, USD: { monthly: 0,  yearly: 0  } },
  starter:      { label: 'Starter',      color: 'blue',   INR: { monthly: 999,  yearly: 799  }, USD: { monthly: 12, yearly: 10 } },
  professional: { label: 'Professional', color: 'purple', INR: { monthly: 2999, yearly: 2399 }, USD: { monthly: 35, yearly: 28 } },
  enterprise:   { label: 'Enterprise',   color: 'gold',   INR: null, USD: null },
};

const FEATURES = {
  starter:      ['Up to 25 Users', '50 GB Storage', 'E-Signatures', 'Expiry & Renewal Tracking', 'Priority Support'],
  professional: ['Up to 100 Users', '200 GB Storage', 'Everything in Starter', 'Advanced Roles', 'Audit Logs', '2FA Security', 'Watermarking'],
};

const PaymentPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const orgSlug = searchParams.get('org');
  const planParam = searchParams.get('plan') || 'starter';

  const [billingCycle, setBillingCycle] = useState('monthly');
  const [currency, setCurrency] = useState('INR');
  const [loading, setLoading] = useState(false);
  const [orgId, setOrgId] = useState(null);

  // Get org ID from slug
  useEffect(() => {
    if (orgSlug) {
      api.get(`/public/org-info?slug=${orgSlug}`)
        .then(res => setOrgId(res.data.data?.id))
        .catch(() => {});
    }
  }, [orgSlug]);

  const planInfo = PLAN_INFO[planParam] || PLAN_INFO.starter;
  const priceData = planInfo[currency];
  const amount = priceData?.[billingCycle] || 0;
  const yearlyPrice = priceData?.yearly || 0;
  const monthlyPrice = priceData?.monthly || 0;
  const savePct = billingCycle === 'yearly' && monthlyPrice > 0
    ? Math.round(((monthlyPrice - yearlyPrice) / monthlyPrice) * 100)
    : 0;

  const handlePay = async () => {
    if (!orgId) {
      message.error('Organisation not found. Please register again.');
      return;
    }

    setLoading(true);
    try {
      // Need to login first to create order — use stored temp credentials
      // For now, we use the public endpoint
      const res = await api.post('/public/create-payment-order', {
        orgSlug,
        billingCycle,
        currency,
      });
      const { orderId, keyId, orgName, orgEmail } = res.data.data;

      // Load Razorpay script dynamically
      if (!window.Razorpay) {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          script.onload = resolve;
          script.onerror = reject;
          document.body.appendChild(script);
        });
      }

      const options = {
        key: keyId,
        amount: amount * 100,
        currency,
        name: 'Dizola',
        description: `${planInfo.label} Plan - ${billingCycle === 'yearly' ? 'Annual' : 'Monthly'}`,
        order_id: orderId,
        prefill: { email: orgEmail },
        theme: { color: '#1890ff' },
        handler: async (response) => {
          try {
            await api.post('/public/verify-payment', {
              orgSlug,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              billingCycle,
              currency,
            });
            message.success('Payment successful! Your account is now active.');
            navigate('/login', { state: { paymentSuccess: true } });
          } catch (err) {
            message.error(err?.response?.data?.message || 'Payment verification failed.');
          }
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Failed to initiate payment.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#f0f2f5', padding: '40px 16px' }}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <Logo size="lg" framed />
          <div style={{ marginTop: 8 }}>
            <Text type="secondary">Complete your registration to activate your account</Text>
          </div>
        </div>

        <Row gutter={24}>
          {/* Plan Summary */}
          <Col xs={24} md={12}>
            <Card style={{ borderRadius: 12, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <CrownOutlined style={{ color: '#722ed1', fontSize: 20 }} />
                <Title level={4} style={{ margin: 0 }}>Your Plan</Title>
              </div>
              <Tag color={planInfo.color} style={{ fontSize: 14, padding: '4px 12px', marginBottom: 16 }}>
                {planInfo.label}
              </Tag>
              <ul style={{ listStyle: 'none', padding: 0 }}>
                {(FEATURES[planParam] || FEATURES.starter).map(f => (
                  <li key={f} style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CheckOutlined style={{ color: '#52c41a' }} />
                    <Text>{f}</Text>
                  </li>
                ))}
              </ul>
            </Card>
          </Col>

          {/* Payment Options */}
          <Col xs={24} md={12}>
            <Card style={{ borderRadius: 12 }}>
              <Title level={4} style={{ marginBottom: 20 }}>Complete Payment</Title>

              {/* Billing Cycle */}
              <div style={{ marginBottom: 16 }}>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>Billing Cycle</Text>
                <Radio.Group value={billingCycle} onChange={e => setBillingCycle(e.target.value)} buttonStyle="solid">
                  <Radio.Button value="monthly">Monthly</Radio.Button>
                  <Radio.Button value="yearly">
                    Yearly {savePct > 0 && <Tag color="green" style={{ marginLeft: 4, fontSize: 10 }}>Save {savePct}%</Tag>}
                  </Radio.Button>
                </Radio.Group>
              </div>

              {/* Currency */}
              <div style={{ marginBottom: 20 }}>
                <Text strong style={{ display: 'block', marginBottom: 8 }}>Currency</Text>
                <Radio.Group value={currency} onChange={e => setCurrency(e.target.value)} buttonStyle="solid">
                  <Radio.Button value="INR">₹ INR</Radio.Button>
                  <Radio.Button value="USD">$ USD</Radio.Button>
                </Radio.Group>
              </div>

              <Divider />

              {/* Price */}
              <div style={{ textAlign: 'center', marginBottom: 20 }}>
                <div style={{ fontSize: 36, fontWeight: 700, color: '#1890ff' }}>
                  {currency === 'INR' ? '₹' : '$'}{amount}
                  <span style={{ fontSize: 14, color: '#888', fontWeight: 400 }}>/mo</span>
                </div>
                {billingCycle === 'yearly' && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Billed as {currency === 'INR' ? '₹' : '$'}{amount * 12}/year
                  </Text>
                )}
                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                  Includes 14-day free trial
                </Text>
              </div>

              <Button
                type="primary"
                size="large"
                block
                loading={loading}
                onClick={handlePay}
                style={{ height: 48, fontSize: 16, fontWeight: 600 }}
              >
                Pay Now & Activate Account
              </Button>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 }}>
                <SafetyCertificateOutlined style={{ color: '#52c41a' }} />
                <Text type="secondary" style={{ fontSize: 12 }}>Secured by Razorpay</Text>
              </div>
            </Card>
          </Col>
        </Row>

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Have questions? <a href="mailto:support@odms.io">Contact support</a>
          </Text>
        </div>
      </div>
    </div>
  );
};

export default PaymentPage;
