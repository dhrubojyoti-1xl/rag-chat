import crypto from 'crypto';
import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { escapeRegex } from '../utils/escapeRegex.js';

// Invoicing: one immutable row per subscription activation (real payment,
// manual super-admin activation, or demo checkout). Created best-effort at the
// activation choke points so a logging failure never breaks a payment.
class InvoiceService {
  _generateNumber() {
    const d = new Date();
    const ym = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
    return `INV-${ym}-${suffix}`;
  }

  /**
   * Create an invoice. Non-throwing by default (returns null on failure) so it
   * can be called from inside the payment flow without risking the activation.
   * Retries once on the (rare) invoice-number collision.
   */
  async createInvoice(data = {}, { throwOnError = false } = {}) {
    const payload = {
      orgId: data.orgId,
      orgName: data.orgName || 'Organisation',
      plan: data.plan,
      planName: data.planName || null,
      billingCycle: data.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      amount: Number(data.amount) || 0,
      // Coupon breakdown (optional): originalAmount is the pre-discount list
      // price, discount is the amount removed, couponCode is the code used.
      originalAmount: data.originalAmount != null ? Number(data.originalAmount) : null,
      discount: Number(data.discount) || 0,
      couponCode: data.couponCode ? String(data.couponCode).toUpperCase() : null,
      currency: (data.currency || 'USD').toUpperCase(),
      provider: data.provider || 'manual', // razorpay | stripe | manual | demo
      status: data.status || 'paid',
      periodStart: data.periodStart || null,
      periodEnd: data.periodEnd || null,
      razorpayOrderId: data.razorpayOrderId || null,
      razorpayPaymentId: data.razorpayPaymentId || null,
      stripePaymentIntentId: data.stripePaymentIntentId || null,
      notes: data.notes || null,
    };

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await prisma.invoice.create({
          data: { ...payload, invoiceNumber: this._generateNumber() },
        });
      } catch (err) {
        // Unique collision on invoiceNumber → retry with a fresh number once.
        if (attempt === 0 && err?.code === 'P2002') continue;
        if (throwOnError) throw err;
        console.error('[Invoice] Failed to create invoice:', err?.message);
        return null;
      }
    }
    return null;
  }

  // ─── Org-scoped list (Billing → Payment History) ─────────────────────────────
  async getOrgInvoices(orgId, { page = 1, limit = 20 } = {}) {
    const skip = (Number(page) - 1) * Number(limit);
    const where = { orgId };
    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: Number(limit) }),
      prisma.invoice.count({ where }),
    ]);
    return { invoices, pagination: { page: Number(page), limit: Number(limit), total } };
  }

  // ─── Platform-wide list + summary (Super Admin Invoices page) ────────────────
  _buildFilter({ search, orgId, provider, status, from, to } = {}) {
    const where = {};
    if (orgId) where.orgId = orgId;
    if (provider) where.provider = provider;
    if (status) where.status = status;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) {
        // Inclusive end-of-day for a date-only "to" value.
        const end = new Date(to);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    if (search && search.trim()) {
      const rx = { contains: escapeRegex(search.trim()), mode: 'insensitive' };
      where.OR = [
        { invoiceNumber: rx },
        { orgName: rx },
        { plan: rx },
        { planName: rx },
        { provider: rx },
      ];
    }
    return where;
  }

  async getAllInvoices(filters = {}) {
    const page = Number(filters.page) || 1;
    const limit = Number(filters.limit) || 25;
    const where = this._buildFilter(filters);

    const [invoices, total, paidCount, paidSums] = await Promise.all([
      prisma.invoice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.invoice.count({ where }),
      prisma.invoice.count({ where: { ...where, status: 'paid' } }),
      prisma.invoice.groupBy({
        by: ['currency'],
        where: { ...where, status: 'paid' },
        _sum: { amount: true },
      }),
    ]);

    const totalPaidByCurrency = paidSums
      .map((r) => ({ currency: r.currency, amount: Math.round((r._sum.amount || 0) * 100) / 100 }))
      .sort((a, b) => b.amount - a.amount);

    return {
      invoices,
      pagination: { page, limit, total },
      summary: { total, paid: paidCount, totalPaidByCurrency },
    };
  }

  async getInvoiceById(id, orgId = null) {
    const where = orgId ? { id, orgId } : { id };
    const invoice = await prisma.invoice.findFirst({ where });
    if (!invoice) throw new ApiError(404, 'Invoice not found');
    return invoice;
  }

  // Flat rows for CSV export (respects the same filters, no pagination).
  async getInvoicesForExport(filters = {}) {
    const where = this._buildFilter(filters);
    return prisma.invoice.findMany({ where, orderBy: { createdAt: 'desc' } });
  }
}

export default new InvoiceService();
