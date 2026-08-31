import { useState } from 'react';
import { Modal, Button, Input, Row, Col, Typography, Alert, message } from 'antd';
import {
  CreditCardOutlined, ArrowRightOutlined, LockOutlined, ThunderboltOutlined,
} from '@ant-design/icons';
import billingService from '../../services/billing.service.js';
import { getErrorMessage } from '../../utils/validation.js';

const { Text, Title } = Typography;

// A demo (simulated) checkout used ONLY when the backend reports demoMode
// (no real payment gateway configured). It mirrors a real 2-step checkout
// — Review Order → Payment Details → Pay — but hits /billing/demo-checkout,
// which activates the plan without charging anything. Card fields are purely
// cosmetic and never leave the browser.
export default function DemoCheckoutModal({
  open,
  onClose,
  onSuccess,
  plan,
  planLabel,
  cycleLabel,
  currency,
  couponCode,
  amountLabel,
  perLabel = '/mo',
  color = '#722ed1',
}) {
  const [step, setStep] = useState(1); // 1 = review, 2 = payment
  const [loading, setLoading] = useState(false);
  const [card, setCard] = useState({ number: '', expiry: '', cvv: '', name: '' });

  const reset = () => {
    setStep(1);
    setCard({ number: '', expiry: '', cvv: '', name: '' });
    setLoading(false);
  };

  const close = () => {
    reset();
    onClose();
  };

  const useTestCard = () =>
    setCard({ number: '4242 4242 4242 4242', expiry: '12/28', cvv: '123', name: 'Demo User' });

  const cardFilled =
    card.number.trim() && card.expiry.trim() && card.cvv.trim() && card.name.trim();

  const handlePay = async () => {
    setLoading(true);
    try {
      const res = await billingService.demoCheckout({
        plan,
        billingCycle: cycleLabel?.toLowerCase() === 'yearly' ? 'yearly' : 'monthly',
        currency,
        couponCode: couponCode || undefined,
      });
      message.success(res.data?.message || 'Demo checkout complete — your subscription is now active.');
      reset();
      onSuccess?.();
    } catch (error) {
      message.error(getErrorMessage(error, 'Demo checkout failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  // Progress dashes at the top (4 segments — review, payment, and two "done"
  // placeholders — matching the reference flow).
  const Progress = () => (
    <div style={{ display: 'flex', gap: 6, justifyContent: 'center', margin: '4px 0 20px' }}>
      {[1, 2, 3, 4].map((i) => (
        <span
          key={i}
          style={{
            width: 40, height: 4, borderRadius: 2,
            background: i <= step ? color : '#f0f0f0',
          }}
        />
      ))}
    </div>
  );

  const header = (icon, title, subtitle) => (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <div style={{
        width: 40, height: 40, borderRadius: 10, flexShrink: 0,
        background: `${color}1a`, color,
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
      }}>
        {icon}
      </div>
      <div>
        <Title level={5} style={{ margin: 0 }}>{title}</Title>
        <Text type="secondary" style={{ fontSize: 13 }}>{subtitle}</Text>
      </div>
    </div>
  );

  return (
    <Modal
      open={open}
      onCancel={close}
      footer={null}
      width={480}
      maskClosable={false}
      destroyOnClose
      title={step === 1
        ? header(<CreditCardOutlined />, 'Review Your Order', "Confirm the plan you're subscribing to.")
        : header(<CreditCardOutlined />, 'Payment Details', 'Enter your card details to complete checkout.')}
    >
      <Progress />

      {step === 1 && (
        <>
          <div style={{ background: '#fafafa', borderRadius: 10, padding: 16, marginBottom: 16 }}>
            <Row justify="space-between" style={{ marginBottom: 8 }}>
              <Text type="secondary">Plan</Text>
              <Text strong>{planLabel}</Text>
            </Row>
            <Row justify="space-between" style={{ marginBottom: 8 }}>
              <Text type="secondary">Billing Cycle</Text>
              <Text strong>{cycleLabel}</Text>
            </Row>
            {couponCode && (
              <Row justify="space-between" style={{ marginBottom: 8 }}>
                <Text type="secondary">Coupon</Text>
                <Text strong style={{ color: '#52c41a' }}>{couponCode}</Text>
              </Row>
            )}
            <div style={{ borderTop: '1px solid #f0f0f0', margin: '10px 0' }} />
            <Row justify="space-between" align="middle">
              <Text strong>TOTAL</Text>
              <Text strong style={{ fontSize: 20, color }}>
                {amountLabel}<Text type="secondary" style={{ fontSize: 13 }}> {perLabel}</Text>
              </Text>
            </Row>
          </div>

          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            message={<span><strong>Demo mode:</strong> This is a simulated checkout. No real payment will be processed.</span>}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={close}>Cancel</Button>
            <Button
              type="primary"
              onClick={() => setStep(2)}
              icon={<ArrowRightOutlined />}
              style={{ background: color, borderColor: color }}
            >
              Continue to Payment
            </Button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <div style={{
            background: '#fafafa', borderRadius: 8, padding: '10px 14px', marginBottom: 14,
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <Text type="secondary">{planLabel} · {cycleLabel}</Text>
            <Text strong>{amountLabel}<Text type="secondary" style={{ fontSize: 12 }}>{perLabel}</Text></Text>
          </div>

          <Button
            block
            icon={<ThunderboltOutlined />}
            onClick={useTestCard}
            style={{ marginBottom: 14, color, borderColor: `${color}55`, background: `${color}0d` }}
          >
            Use Card
          </Button>

          <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Card Number</Text>
          <Input
            prefix={<CreditCardOutlined style={{ color: '#bbb' }} />}
            placeholder="1234 5678 9012 3456"
            value={card.number}
            maxLength={19}
            onChange={(e) => setCard({ ...card, number: e.target.value })}
            style={{ marginBottom: 12 }}
          />
          <Row gutter={12}>
            <Col span={12}>
              <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Expiry</Text>
              <Input
                placeholder="MM/YY"
                value={card.expiry}
                maxLength={5}
                onChange={(e) => setCard({ ...card, expiry: e.target.value })}
                style={{ marginBottom: 12 }}
              />
            </Col>
            <Col span={12}>
              <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>CVV</Text>
              <Input
                placeholder="123"
                value={card.cvv}
                maxLength={4}
                onChange={(e) => setCard({ ...card, cvv: e.target.value })}
                style={{ marginBottom: 12 }}
              />
            </Col>
          </Row>
          <Text strong style={{ display: 'block', marginBottom: 4, fontSize: 13 }}>Name on Card</Text>
          <Input
            placeholder="John Doe"
            value={card.name}
            onChange={(e) => setCard({ ...card, name: e.target.value })}
            style={{ marginBottom: 12 }}
          />

          <div style={{ textAlign: 'center', marginBottom: 14 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              <LockOutlined /> Demo checkout — your card details are not stored or transmitted
            </Text>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <Button onClick={() => setStep(1)} disabled={loading}>Back</Button>
            <Button
              type="primary"
              loading={loading}
              disabled={!cardFilled}
              onClick={handlePay}
              icon={<LockOutlined />}
              style={{ background: color, borderColor: color }}
            >
              Pay {amountLabel}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
