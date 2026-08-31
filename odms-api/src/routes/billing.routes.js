import { Router } from 'express';
import express from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  getBillingInfo,
  createOrder,
  verifyRazorpayPayment,
  verifyStripePayment,
  demoCheckout,
  getInvoices,
  getInvoice,
  handleRazorpayWebhook,
  handleStripeWebhook,
} from '../controllers/billing.controller.js';

const router = Router();

// ─── Webhooks (no auth, raw body needed for Stripe) ───────────────────────────
router.post('/webhook/razorpay', express.json(), handleRazorpayWebhook);
router.post('/webhook/stripe', express.raw({ type: 'application/json' }), handleStripeWebhook);

// ─── Authenticated routes ──────────────────────────────────────────────────────
router.use(authenticate);

router.get('/info', getBillingInfo);
router.post('/create-order', createOrder);

// Razorpay: verify with order/payment/signature
router.post('/verify/razorpay', verifyRazorpayPayment);

// Stripe: verify with paymentIntentId
router.post('/verify/stripe', verifyStripePayment);

// Demo/simulated checkout (active only when no real gateway keys are configured)
router.post('/demo-checkout', demoCheckout);

// This org's invoices + single receipt
router.get('/invoices', getInvoices);
router.get('/invoices/:id', getInvoice);

export default router;
