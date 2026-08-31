import Razorpay from 'razorpay';
import Stripe from 'stripe';
import crypto from 'crypto';
import config from '../config/index.js';
import ApiError from '../utils/ApiError.js';
import organizationService from './organization.service.js';
import emailService from './email.service.js';
import prisma from '../config/database.js';
import { PLAN_PRICES, PLAN_LIMITS } from '../utils/constants.js';
import couponService from './coupon.service.js';
import planService from './plan.service.js';
import invoiceService from './invoice.service.js';
import { rewardReferralOnActivation } from './referral.service.js';

// Gateway selection:
//   currency === 'INR'  → Razorpay
//   currency === 'USD'  → Stripe

class BillingService {
  // ─── Gateway configuration ───────────────────────────────────────────────────
  // Real credentials present? (placeholder values in the sample .env don't count.)
  _razorpayConfigured() {
    const keyId = config.razorpay?.keyId;
    const keySecret = config.razorpay?.keySecret;
    return !(
      !keyId || keyId === '' || keyId.startsWith('rzp_test_your') ||
      !keySecret || keySecret.startsWith('your_razorpay')
    );
  }

  _stripeConfigured() {
    const secretKey = config.stripe?.secretKey;
    return !(!secretKey || secretKey.startsWith('sk_test_your') || secretKey === '');
  }

  // Demo (simulated) checkout is ON when NEITHER real gateway is configured.
  // Adding real Stripe or Razorpay keys later automatically switches checkout
  // back to live payments — no other change needed. This keeps the real payment
  // flow completely intact; demo is only a fallback when there's nothing to
  // charge with.
  isDemoMode() {
    return !this._stripeConfigured() && !this._razorpayConfigured();
  }

  // ─── Razorpay ───────────────────────────────────────────────────────────────
  getRazorpay() {
    if (!this._razorpayConfigured()) {
      // Log the technical detail for the platform admin / devops, but show
      // end users a friendly message they can actually act on.
      console.error(
        '[Billing] Razorpay credentials missing or invalid. ' +
        'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in the server environment to enable INR payments.',
      );
      throw new ApiError(
        503,
        'Online payments are temporarily unavailable. Please try again later or contact support to upgrade your plan.',
      );
    }
    return new Razorpay({ key_id: config.razorpay.keyId, key_secret: config.razorpay.keySecret });
  }

  // ─── Stripe ─────────────────────────────────────────────────────────────────
  getStripe() {
    if (!this._stripeConfigured()) {
      console.error(
        '[Billing] Stripe credentials missing or invalid. ' +
        'Set STRIPE_SECRET_KEY in the server environment to enable USD payments.',
      );
      throw new ApiError(
        503,
        'Online payments are temporarily unavailable. Please try again later or contact support to upgrade your plan.',
      );
    }
    return new Stripe(config.stripe.secretKey, { apiVersion: '2024-11-20.acacia' });
  }

  // ─── Shared helpers ─────────────────────────────────────────────────────────
  /**
   * Look up the price for a plan in the given currency + billing cycle.
   *
   * Source priority:
   *   1. Plans collection in MongoDB (created/edited via Super Admin → Plan
   *      Management). This is the source of truth and supports custom plans.
   *   2. Legacy hardcoded `PLAN_PRICES` in constants.js — fallback only for
   *      installations that haven't seeded the `plans` collection yet.
   *
   * The earlier implementation only consulted the hardcoded constants, so any
   * custom plan key (or even renamed built-in plan) failed with
   * "Enterprise/Custom plans require manual activation".
   */
  async _getPlanAmount(targetPlan, currency, billingCycle) {
    if (!targetPlan || targetPlan === 'free') {
      throw new ApiError(400, 'Free plan does not require payment.');
    }

    const cycleKey = billingCycle === 'yearly' ? 'yearly' : 'monthly';
    const cur = (currency || 'INR').toUpperCase();

    // 1. Try the Plans collection first
    let dbPlan = null;
    try {
      dbPlan = await planService.getPlanByKey(targetPlan);
    } catch {
      // Plan not in DB — fall through to legacy hardcoded prices
    }

    if (dbPlan) {
      // Enterprise / custom plans are marked by zero pricing — treat as manual
      const monthly =
        cur === 'USD' ? Number(dbPlan.monthlyPriceUSD) : Number(dbPlan.monthlyPriceINR);
      const yearly =
        cur === 'USD' ? Number(dbPlan.yearlyPriceUSD) : Number(dbPlan.yearlyPriceINR);
      const amount = cycleKey === 'yearly' ? yearly : monthly;
      if (!amount || amount === 0) {
        throw new ApiError(
          400,
          `The "${dbPlan.name || targetPlan}" plan requires manual activation. Please contact sales.`,
        );
      }
      return amount;
    }

    // 2. Legacy fallback
    const planPrices = PLAN_PRICES[targetPlan];
    if (!planPrices) {
      throw new ApiError(
        400,
        'This plan requires manual activation. Please contact sales.',
      );
    }
    const priceInfo = planPrices[cur];
    if (!priceInfo) throw new ApiError(400, `Unsupported currency: ${currency}`);
    const amount = cycleKey === 'yearly' ? priceInfo.yearly : priceInfo.monthly;
    if (!amount || amount === 0) throw new ApiError(400, 'Invalid plan amount.');
    return amount;
  }

  // ─── Create Order ────────────────────────────────────────────────────────────
  /**
   * INR  → Creates a Razorpay order  → returns { gateway: 'razorpay', orderId, keyId, ... }
   * USD  → Creates a Stripe PaymentIntent → returns { gateway: 'stripe', clientSecret, publishableKey, ... }
   * couponCode (optional) → applies discount to amount
   */
  async createOrder(orgId, { plan, billingCycle = 'monthly', currency = 'INR', couponCode } = {}) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    const targetPlan = plan || org.subscriptionPlan;
    const originalAmount = await this._getPlanAmount(targetPlan, currency, billingCycle);

    // ── Coupon validation & discount ─────────────────────────────────────────
    let discount = 0;
    let coupon = null;
    if (couponCode) {
      coupon = await couponService.validateCoupon(couponCode, targetPlan, currency);
      discount = couponService.calculateDiscount(coupon, originalAmount, currency);
    }
    const finalAmount = Math.max(0, originalAmount - discount);

    if (currency === 'USD') {
      // ── Stripe ──────────────────────────────────────────────────────────────
      const stripe = this.getStripe();

      const paymentIntent = await stripe.paymentIntents.create({
        amount: Math.round(finalAmount * 100), // cents
        currency: 'usd',
        metadata: {
          orgId,
          orgName: org.name,
          plan: targetPlan,
          billingCycle,
          couponCode: couponCode || '',
        },
        description: `Dizola ${targetPlan} plan (${billingCycle})${couponCode ? ` — coupon: ${couponCode}` : ''}`,
      });

      return {
        gateway: 'stripe',
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        publishableKey: config.stripe.publishableKey,
        originalAmount,
        discount,
        amount: finalAmount,
        currency,
        plan: targetPlan,
        billingCycle,
        couponCode: couponCode || null,
        orgName: org.name,
        orgEmail: org.email,
      };
    } else {
      // ── Razorpay ─────────────────────────────────────────────────────────────
      const razorpay = this.getRazorpay();

      const order = await razorpay.orders.create({
        amount: Math.round(finalAmount * 100), // paise
        currency: 'INR',
        receipt: `odms_${orgId}_${Date.now()}`,
        notes: {
          orgId,
          orgName: org.name,
          plan: targetPlan,
          billingCycle,
          couponCode: couponCode || '',
        },
      });

      return {
        gateway: 'razorpay',
        orderId: order.id,
        keyId: config.razorpay.keyId,
        originalAmount,
        discount,
        amount: finalAmount,
        currency,
        plan: targetPlan,
        billingCycle,
        couponCode: couponCode || null,
        orgName: org.name,
        orgEmail: org.email,
      };
    }
  }

  // ─── Verify Razorpay Payment ─────────────────────────────────────────────────
  async verifyRazorpayPayment(orgId, { razorpayOrderId, razorpayPaymentId, razorpaySignature, plan, billingCycle = 'monthly', currency = 'INR', couponCode }) {
    // Verify HMAC signature
    const expectedSignature = crypto
      .createHmac('sha256', config.razorpay.keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    if (expectedSignature !== razorpaySignature) {
      throw new ApiError(400, 'Invalid payment signature. Payment verification failed.');
    }

    return this._activateAndNotify(orgId, {
      plan,
      billingCycle,
      currency,
      couponCode,
      razorpayOrderId,
      razorpayPaymentId,
    });
  }

  // ─── Verify Stripe Payment ────────────────────────────────────────────────────
  async verifyStripePayment(orgId, { paymentIntentId, plan, billingCycle = 'monthly', currency = 'USD', couponCode }) {
    const stripe = this.getStripe();

    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (paymentIntent.status !== 'succeeded') {
      throw new ApiError(400, `Stripe payment not completed. Status: ${paymentIntent.status}`);
    }

    return this._activateAndNotify(orgId, {
      plan,
      billingCycle,
      currency,
      couponCode,
      stripePaymentIntentId: paymentIntentId,
    });
  }

  // ─── Demo (simulated) checkout ───────────────────────────────────────────────
  /**
   * Simulated checkout used ONLY when no real payment gateway is configured
   * (see isDemoMode). Validates the plan + coupon exactly like a real order
   * (so the same rules apply), then activates the subscription without charging
   * anything. No gateway is called, no card data is stored, and the coupon's
   * real redemption count is left untouched so testing doesn't burn a coupon.
   */
  async demoCheckout(orgId, { plan, billingCycle = 'monthly', currency = 'USD', couponCode } = {}) {
    if (!this.isDemoMode()) {
      // Never allow a $0 self-activation when real payments ARE configured.
      throw new ApiError(400, 'Demo checkout is disabled because live payments are configured.');
    }

    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    const targetPlan = plan || org.subscriptionPlan;

    // Same validation as a real order: payable plan + valid coupon.
    const originalAmount = await this._getPlanAmount(targetPlan, currency, billingCycle);
    let discount = 0;
    if (couponCode) {
      const coupon = await couponService.validateCoupon(couponCode, targetPlan, currency);
      discount = couponService.calculateDiscount(coupon, originalAmount, currency);
    }
    const finalAmount = Math.max(0, originalAmount - discount);

    const result = await this._activateAndNotify(orgId, {
      plan: targetPlan,
      billingCycle,
      currency,
      couponCode,
      demo: true,
    });

    return { ...result, demo: true, amount: finalAmount, currency };
  }

  // ─── Shared: activate org + send email ───────────────────────────────────────
  async _activateAndNotify(orgId, { plan, billingCycle, currency, couponCode, razorpayOrderId, razorpayPaymentId, stripePaymentIntentId, demo = false }) {
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw new ApiError(404, 'Organisation not found');

    const targetPlan = plan || org.subscriptionPlan;

    await organizationService.activateSubscription(orgId, {
      plan: targetPlan,
      billingCycle,
      razorpayOrderId: razorpayOrderId || null,
      // Tag demo activations so they're distinguishable from real payments in
      // the org record; real payments carry the gateway's own id.
      razorpayPaymentId: razorpayPaymentId || stripePaymentIntentId || (demo ? 'DEMO_CHECKOUT' : null),
    });

    // Referral reward — a company that signed up through someone's referral
    // link has now paid, so credit the referrer with bonus days.
    //
    // Real payments only. A DEMO checkout is simulated and costs nothing, so
    // rewarding it would let anyone mint unlimited free subscription days by
    // referring themselves through demo signups. This is also why the reward
    // does NOT live in organizationService.activateSubscription(): a Master
    // Admin manually activating a plan must never hand out bonus days either.
    //
    // Fire-and-forget: it swallows its own errors, and a referral bonus must
    // never break a payment the customer has already made.
    if (!demo) {
      rewardReferralOnActivation(orgId).catch(() => {});
    }

    // Price the plan the same way order creation did, so custom plans (not in
    // PLAN_PRICES) report the correct amount.
    let originalAmount;
    try {
      originalAmount = await this._getPlanAmount(targetPlan, currency, billingCycle);
    } catch {
      // Best-effort: if the plan can't be priced (deleted?), fall back to legacy table
      const planPrices = PLAN_PRICES[targetPlan];
      const priceInfo = planPrices?.[currency];
      originalAmount = billingCycle === 'yearly' ? priceInfo?.yearly : priceInfo?.monthly;
    }
    originalAmount = Number(originalAmount) || 0;

    // Re-derive the coupon discount so the invoice records what was actually
    // charged (list price − discount) and which code was used. Best-effort: a
    // coupon that only just expired between order creation and this activation
    // must NOT fail an already-completed payment, so we keep the code and fall
    // back to a zero discount. Runs BEFORE incrementUsage below, so the usage
    // check sees the same count it saw at order creation.
    let discount = 0;
    if (couponCode) {
      try {
        const coupon = await couponService.validateCoupon(couponCode, targetPlan, currency);
        discount = couponService.calculateDiscount(coupon, originalAmount, currency);
      } catch {
        discount = 0;
      }
    }
    const chargedAmount = Math.max(0, originalAmount - discount);

    const periodStart = new Date();
    const periodEnd = new Date(periodStart);
    if (billingCycle === 'yearly') periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    else periodEnd.setMonth(periodEnd.getMonth() + 1);

    // Record the invoice (best-effort — never break activation on a log failure).
    const provider = demo ? 'demo' : (stripePaymentIntentId ? 'stripe' : 'razorpay');
    await invoiceService.createInvoice({
      orgId,
      orgName: org.name,
      plan: targetPlan,
      billingCycle,
      amount: chargedAmount,
      originalAmount,
      discount,
      couponCode: couponCode || null,
      currency,
      provider,
      status: 'paid',
      periodStart,
      periodEnd,
      razorpayOrderId: razorpayOrderId || null,
      razorpayPaymentId: razorpayPaymentId || null,
      stripePaymentIntentId: stripePaymentIntentId || null,
      notes: demo ? 'Demo checkout — no charge' : null,
    });

    const adminUser = await prisma.user.findFirst({
      where: { orgId },
      orderBy: { createdAt: 'asc' },
    });

    // Skip the "payment received" email for demo checkouts — nothing was
    // charged, so a receipt would be misleading.
    if (adminUser && !demo) {
      await emailService.sendPaymentSuccess({
        to: adminUser.email,
        firstName: adminUser.firstName,
        orgName: org.name,
        plan: targetPlan,
        billingCycle,
        amount: chargedAmount,
        currency,
        periodEnd,
      }).catch(err => console.error('Payment success email failed:', err.message));
    }

    // Increment coupon usage (non-critical — don't fail payment if this errors).
    // Demo checkouts don't consume a real redemption so testing can't exhaust a
    // limited coupon.
    if (couponCode && !demo) {
      await couponService.incrementUsage(couponCode);
    }

    return {
      success: true,
      message: demo
        ? 'Demo checkout complete — your subscription is now active.'
        : 'Payment verified. Your subscription is now active!',
    };
  }

  // ─── Get Billing Info ─────────────────────────────────────────────────────────
  async getBillingInfo(orgId) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        subscriptionPlan: true,
        subscriptionStatus: true,
        billingCycle: true,
        trialEndsAt: true,
        currentPeriodStart: true,
        currentPeriodEnd: true,
        storageLimit: true,
        razorpayOrderId: true,
        razorpayPaymentId: true,
        _count: { select: { users: true, documents: true } },
      },
    });

    if (!org) throw new ApiError(404, 'Organisation not found');

    const storageUsed = await prisma.document.aggregate({
      where: { orgId },
      _sum: { fileSize: true },
    });

    return {
      plan: org.subscriptionPlan,
      status: org.subscriptionStatus,
      billingCycle: org.billingCycle,
      trialEndsAt: org.trialEndsAt,
      currentPeriodStart: org.currentPeriodStart,
      currentPeriodEnd: org.currentPeriodEnd,
      // null = unlimited (built-in enterprise OR any custom plan with unlimited
      // storage) so the frontend shows "Unlimited" instead of a huge sentinel.
      storageLimit: await planService.resolveStorageLimitBytes(org.subscriptionPlan, org.storageLimit),
      storageUsed: storageUsed._sum.fileSize || 0,
      userCount: org._count.users,
      documentCount: org._count.documents,
      prices: PLAN_PRICES,
      // Tells the client to use the simulated checkout (no real gateway keys).
      demoMode: this.isDemoMode(),
    };
  }

  // ─── Webhooks ─────────────────────────────────────────────────────────────────
  async handleRazorpayWebhook(body, signature) {
    const webhookSecret = config.razorpay.webhookSecret;
    if (webhookSecret && !webhookSecret.startsWith('your_webhook')) {
      const expectedSignature = crypto
        .createHmac('sha256', webhookSecret)
        .update(JSON.stringify(body))
        .digest('hex');
      if (expectedSignature !== signature) {
        throw new ApiError(400, 'Invalid Razorpay webhook signature');
      }
    }
    const { event } = body;
    console.log('Razorpay webhook event:', event);
    return { received: true };
  }

  async handleStripeWebhook(rawBody, signature) {
    const webhookSecret = config.stripe.webhookSecret;
    if (!webhookSecret || webhookSecret.startsWith('whsec_your')) {
      console.warn('Stripe webhook secret not configured — skipping signature verification');
      return { received: true };
    }
    const stripe = this.getStripe();
    let event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (err) {
      throw new ApiError(400, `Stripe webhook signature verification failed: ${err.message}`);
    }
    console.log('Stripe webhook event:', event.type);
    // Future: handle payment_intent.succeeded, invoice.payment_failed, etc.
    return { received: true };
  }
}

export default new BillingService();
