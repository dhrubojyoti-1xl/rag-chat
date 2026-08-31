import billingService from '../services/billing.service.js';
import invoiceService from '../services/invoice.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';

export const getBillingInfo = catchAsync(async (req, res) => {
  const info = await billingService.getBillingInfo(req.user.orgId);
  res.json(new ApiResponse(200, info, 'Billing info retrieved'));
});

// Creates either a Razorpay order (INR) or Stripe PaymentIntent (USD)
export const createOrder = catchAsync(async (req, res) => {
  const { plan, billingCycle, currency, couponCode } = req.body;
  const order = await billingService.createOrder(req.user.orgId, { plan, billingCycle, currency, couponCode });
  res.json(new ApiResponse(200, order, 'Order created'));
});

// Verify Razorpay payment (INR)
export const verifyRazorpayPayment = catchAsync(async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, plan, billingCycle, currency, couponCode } = req.body;
  const result = await billingService.verifyRazorpayPayment(req.user.orgId, {
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    plan,
    billingCycle,
    currency,
    couponCode,
  });
  res.json(new ApiResponse(200, result, result.message));
});

// Verify Stripe payment (USD)
export const verifyStripePayment = catchAsync(async (req, res) => {
  const { paymentIntentId, plan, billingCycle, currency, couponCode } = req.body;
  const result = await billingService.verifyStripePayment(req.user.orgId, {
    paymentIntentId,
    plan,
    billingCycle,
    currency,
    couponCode,
  });
  res.json(new ApiResponse(200, result, result.message));
});

// Demo (simulated) checkout — only works when no real gateway is configured.
export const demoCheckout = catchAsync(async (req, res) => {
  const { plan, billingCycle, currency, couponCode } = req.body;
  const result = await billingService.demoCheckout(req.user.orgId, { plan, billingCycle, currency, couponCode });
  res.json(new ApiResponse(200, result, result.message));
});

// This org's invoices (Billing → Payment History)
export const getInvoices = catchAsync(async (req, res) => {
  const result = await invoiceService.getOrgInvoices(req.user.orgId, req.query);
  res.json(new ApiResponse(200, result, 'Invoices retrieved'));
});

// A single invoice (receipt) — scoped to the caller's org.
export const getInvoice = catchAsync(async (req, res) => {
  const invoice = await invoiceService.getInvoiceById(req.params.id, req.user.orgId);
  res.json(new ApiResponse(200, invoice, 'Invoice retrieved'));
});

// Razorpay webhook
export const handleRazorpayWebhook = catchAsync(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const result = await billingService.handleRazorpayWebhook(req.body, signature);
  res.json(result);
});

// Stripe webhook (needs raw body)
export const handleStripeWebhook = catchAsync(async (req, res) => {
  const signature = req.headers['stripe-signature'];
  const result = await billingService.handleStripeWebhook(req.body, signature);
  res.json(result);
});
