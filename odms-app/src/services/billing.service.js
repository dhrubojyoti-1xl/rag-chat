import api from './api.js';

const billingService = {
  getBillingInfo: () => api.get('/billing/info'),

  // Creates Razorpay order (INR) or Stripe PaymentIntent (USD)
  createOrder: (data) => api.post('/billing/create-order', data),

  // Verify Razorpay payment (INR)
  verifyRazorpayPayment: (data) => api.post('/billing/verify/razorpay', data),

  // Verify Stripe payment (USD)
  verifyStripePayment: (data) => api.post('/billing/verify/stripe', data),

  // Demo/simulated checkout — used when no real gateway keys are configured.
  demoCheckout: (data) => api.post('/billing/demo-checkout', data),

  // This org's invoices (Billing → Payment History) + single receipt.
  getInvoices: (params) => api.get('/billing/invoices', { params }),
  getInvoice: (id) => api.get(`/billing/invoices/${id}`),

  // Plan-change timeline (payments + referral bonuses) — explains renewal moves.
  getPlanHistory: () => api.get('/billing/plan-history'),
};

export default billingService;
