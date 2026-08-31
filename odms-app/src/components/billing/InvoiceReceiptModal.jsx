import { Modal, Button, Row, Col, Typography, Tag, Divider } from 'antd';
import { PrinterOutlined, FileTextOutlined } from '@ant-design/icons';
import { formatDateTime } from '../../utils/helpers.js';

const { Text, Title } = Typography;

const CURRENCY_SYMBOL = {
  USD: '$', INR: '₹', GBP: '£', EUR: '€', JPY: '¥',
  CAD: 'CA$', AUD: 'A$', AED: 'AED ', SGD: 'S$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', NZD: 'NZ$',
};
export const money = (amount, currency) => {
  const sym = CURRENCY_SYMBOL[currency] || `${currency || ''} `;
  return `${sym}${Number(amount || 0).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const STATUS_COLOR = { paid: 'green', refunded: 'orange', failed: 'red' };
const PROVIDER_LABEL = { razorpay: 'Razorpay', stripe: 'Stripe', manual: 'Direct (Manual)', demo: 'Demo (Simulated)' };
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

// Escape any value before it is interpolated into the printable HTML string
// below. Invoice fields like orgName and notes are user/admin-controlled, so
// without this a value such as `<img src=x onerror=...>` would execute in the
// print window (stored XSS). Every dynamic value in printReceipt() goes through
// this.
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]),
  );

// A printable receipt for a single invoice. Shared by the Super Admin Invoices
// page and each org's Billing → Payment History.
export default function InvoiceReceiptModal({ open, onClose, invoice, showOrg = true }) {
  if (!invoice) return null;

  // Coupon breakdown. `amount` is the charged total; when a coupon was applied
  // we also show Subtotal (list price) and the Discount removed. Fall back
  // gracefully for older invoices that predate these fields.
  const discountVal = Number(invoice.discount) || 0;
  const subtotal = invoice.originalAmount != null
    ? Number(invoice.originalAmount)
    : (Number(invoice.amount) || 0) + discountVal;
  const hasDiscount = discountVal > 0;

  const printReceipt = () => {
    const w = window.open('', '_blank', 'width=720,height=900');
    if (!w) return;
    const row = (label, val) =>
      `<tr><td style="padding:6px 0;color:#666">${label}</td><td style="padding:6px 0;text-align:right;font-weight:600">${val}</td></tr>`;
    w.document.write(`
      <html><head><title>${esc(invoice.invoiceNumber)}</title>
      <style>body{font-family:Arial,Helvetica,sans-serif;padding:40px;color:#222}
      h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}
      .total{border-top:2px solid #eee;font-size:18px}</style></head><body>
      <h1>Invoice ${esc(invoice.invoiceNumber)}</h1>
      <div style="color:#888">${esc(formatDateTime(invoice.createdAt))}</div>
      <table>
        ${showOrg ? row('Organisation', esc(invoice.orgName || '')) : ''}
        ${row('Plan', esc(cap(invoice.planName || invoice.plan)))}
        ${row('Billing Cycle', esc(cap(invoice.billingCycle)))}
        ${row('Provider', esc(PROVIDER_LABEL[invoice.provider] || invoice.provider))}
        ${row('Status', esc(cap(invoice.status)))}
        ${invoice.periodStart ? row('Period', esc(`${formatDateTime(invoice.periodStart)} → ${formatDateTime(invoice.periodEnd)}`)) : ''}
        ${hasDiscount ? row('Subtotal', esc(money(subtotal, invoice.currency))) : ''}
        ${invoice.couponCode ? row('Coupon', esc(invoice.couponCode)) : ''}
        ${hasDiscount ? row('Discount', `&minus;${esc(money(discountVal, invoice.currency))}`) : ''}
        <tr class="total"><td style="padding:12px 0">Total</td><td style="padding:12px 0;text-align:right;font-weight:700">${esc(money(invoice.amount, invoice.currency))}</td></tr>
      </table>
      ${invoice.notes ? `<p style="color:#888;margin-top:16px">${esc(invoice.notes)}</p>` : ''}
      </body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  const line = (label, value) => (
    <Row justify="space-between" style={{ marginBottom: 10 }}>
      <Col><Text type="secondary">{label}</Text></Col>
      <Col><Text strong>{value}</Text></Col>
    </Row>
  );

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={480}
      title={<span><FileTextOutlined style={{ marginRight: 8 }} />Invoice {invoice.invoiceNumber}</span>}
      footer={[
        <Button key="close" onClick={onClose}>Close</Button>,
        <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={printReceipt}>Print / Save PDF</Button>,
      ]}
    >
      <Text type="secondary">{formatDateTime(invoice.createdAt)}</Text>
      <div style={{ background: '#fafafa', borderRadius: 10, padding: 16, marginTop: 12 }}>
        {showOrg && line('Organisation', invoice.orgName)}
        {line('Plan', cap(invoice.planName || invoice.plan))}
        {line('Billing Cycle', cap(invoice.billingCycle))}
        {line('Provider', PROVIDER_LABEL[invoice.provider] || invoice.provider)}
        {line('Status', <Tag color={STATUS_COLOR[invoice.status] || 'default'}>{cap(invoice.status)}</Tag>)}
        {invoice.periodStart && line('Period',
          <Text style={{ fontSize: 12 }}>{formatDateTime(invoice.periodStart)} → {formatDateTime(invoice.periodEnd)}</Text>)}
        {hasDiscount && line('Subtotal', money(subtotal, invoice.currency))}
        {invoice.couponCode && line('Coupon', <Tag color="green" style={{ marginInlineEnd: 0 }}>{invoice.couponCode}</Tag>)}
        {hasDiscount && line('Discount', <Text style={{ color: '#52c41a' }}>−{money(discountVal, invoice.currency)}</Text>)}
        <Divider style={{ margin: '10px 0' }} />
        <Row justify="space-between" align="middle">
          <Col><Title level={5} style={{ margin: 0 }}>Total</Title></Col>
          <Col><Title level={4} style={{ margin: 0 }}>{money(invoice.amount, invoice.currency)}</Title></Col>
        </Row>
      </div>
      {invoice.notes && <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>{invoice.notes}</Text>}
    </Modal>
  );
}
