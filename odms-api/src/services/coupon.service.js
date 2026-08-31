import prisma from '../config/database.js';
import ApiError from '../utils/ApiError.js';
import { randomBytes } from 'crypto';

// ─── Helpers ─────────────────────────────────────────────────────────────────

const parseMongoDate = (d) => {
  if (!d) return null;
  if (d instanceof Date) return d;
  if (typeof d === 'string') return new Date(d);
  if (d.$date) {
    if (typeof d.$date === 'string') return new Date(d.$date);
    if (d.$date.$numberLong) return new Date(parseInt(d.$date.$numberLong, 10));
    return new Date(d.$date);
  }
  return null;
};

const parseMongoNumber = (n) => {
  if (n === null || n === undefined) return null;
  if (typeof n === 'number') return n;
  if (n.$numberDouble) return parseFloat(n.$numberDouble);
  if (n.$numberInt) return parseInt(n.$numberInt, 10);
  if (n.$numberLong) return parseInt(n.$numberLong, 10);
  return Number(n);
};

const normalizeCoupon = (doc) => {
  if (!doc) return null;
  return {
    id: doc._id?.$oid || String(doc._id),
    code: doc.code,
    description: doc.description || '',
    discountType: doc.discountType,
    discountValue: parseMongoNumber(doc.discountValue),
    maxUses: doc.maxUses !== null && doc.maxUses !== undefined ? parseMongoNumber(doc.maxUses) : null,
    usedCount: parseMongoNumber(doc.usedCount) || 0,
    validFrom: parseMongoDate(doc.validFrom),
    validUntil: doc.validUntil ? parseMongoDate(doc.validUntil) : null,
    isActive: doc.isActive !== false,
    applicablePlans: doc.applicablePlans || [],
    createdAt: parseMongoDate(doc.createdAt),
    updatedAt: parseMongoDate(doc.updatedAt),
  };
};

// ─── CouponService ────────────────────────────────────────────────────────────

class CouponService {
  // ─── Read ────────────────────────────────────────────────────────────────

  async getAllCoupons() {
    const result = await prisma.$runCommandRaw({
      find: 'coupons',
      filter: {},
      sort: { createdAt: -1 },
    });
    return (result.cursor?.firstBatch || []).map(normalizeCoupon);
  }

  async getCouponByCode(code) {
    const result = await prisma.$runCommandRaw({
      find: 'coupons',
      filter: { code: code.toUpperCase().trim() },
      limit: 1,
    });
    return normalizeCoupon(result.cursor?.firstBatch?.[0] || null);
  }

  // ─── Validate (public — used before payment) ─────────────────────────────

  async validateCoupon(code, plan, currency) {
    const coupon = await this.getCouponByCode(code);
    if (!coupon) throw new ApiError(404, 'Invalid coupon code');
    if (!coupon.isActive) throw new ApiError(400, 'This coupon is no longer active');

    const now = new Date();
    if (coupon.validFrom && coupon.validFrom > now) {
      throw new ApiError(400, 'This coupon is not yet active');
    }
    if (coupon.validUntil && coupon.validUntil < now) {
      throw new ApiError(400, 'This coupon has expired');
    }
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
      throw new ApiError(400, 'This coupon has reached its usage limit');
    }
    if (coupon.applicablePlans?.length > 0 && plan && !coupon.applicablePlans.includes(plan)) {
      throw new ApiError(400, `This coupon is not valid for the ${plan} plan`);
    }
    // Currency compatibility for fixed-amount coupons. Without this check the
    // coupon looks accepted but calculateDiscount() silently returns 0
    // (see line 108), so the total never changes — very confusing for the
    // user. Percentage coupons work across currencies and are unaffected.
    if (currency) {
      if (coupon.discountType === 'fixed_inr' && currency !== 'INR') {
        throw new ApiError(
          400,
          'This coupon is priced in INR and cannot be applied to a plan billed in a different currency.',
        );
      }
      if (coupon.discountType === 'fixed_usd' && currency !== 'USD') {
        throw new ApiError(
          400,
          'This coupon is priced in USD and cannot be applied to a plan billed in a different currency.',
        );
      }
    }

    return coupon;
  }

  // ─── Calculate discount amount ────────────────────────────────────────────

  calculateDiscount(coupon, originalAmount, currency) {
    if (!coupon) return 0;
    if (coupon.discountType === 'percentage') {
      const discount = (originalAmount * coupon.discountValue) / 100;
      return Math.round(discount * 100) / 100;
    }
    if (coupon.discountType === 'fixed_inr' && currency === 'INR') {
      return Math.min(coupon.discountValue, originalAmount);
    }
    if (coupon.discountType === 'fixed_usd' && currency === 'USD') {
      return Math.min(coupon.discountValue, originalAmount);
    }
    // Cross-currency fixed coupons don't apply
    return 0;
  }

  // ─── CRUD (Super Admin) ───────────────────────────────────────────────────

  async createCoupon(data) {
    // Normalise + trim BEFORE the fallback check so a whitespace-only code
    // (e.g. "   ") doesn't slip through as truthy and then trim down to "".
    // An empty code breaks the code-keyed delete/deactivate routes, leaving an
    // un-removable coupon (bug 0013716). Blank/whitespace → auto-generate.
    const provided = (data.code || '').trim().toUpperCase();
    const code = provided || this._generateCode();
    const existing = await this.getCouponByCode(code);
    if (existing) throw new ApiError(400, `Coupon code "${code}" already exists`);

    if (!data.discountType || !['percentage', 'fixed_inr', 'fixed_usd'].includes(data.discountType)) {
      throw new ApiError(400, 'discountType must be percentage, fixed_inr, or fixed_usd');
    }
    if (!data.discountValue || Number(data.discountValue) <= 0) {
      throw new ApiError(400, 'discountValue must be a positive number');
    }
    if (data.discountType === 'percentage' && Number(data.discountValue) > 100) {
      throw new ApiError(400, 'Percentage discount cannot exceed 100%');
    }

    const now = new Date();
    const validFrom = data.validFrom ? new Date(data.validFrom) : now;
    const validUntil = data.validUntil ? new Date(data.validUntil) : null;
    if (validUntil && validUntil <= validFrom) {
      throw new ApiError(400, 'Valid Until must be after Valid From.');
    }
    await prisma.$runCommandRaw({
      insert: 'coupons',
      documents: [{
        code,
        description: data.description || '',
        discountType: data.discountType,
        discountValue: Number(data.discountValue),
        maxUses: data.maxUses !== undefined && data.maxUses !== '' && data.maxUses !== null
          ? Number(data.maxUses)
          : null,
        usedCount: 0,
        validFrom,
        validUntil,
        isActive: data.isActive !== false,
        applicablePlans: Array.isArray(data.applicablePlans) ? data.applicablePlans : [],
        createdAt: now,
        updatedAt: now,
      }],
    });

    return this.getCouponByCode(code);
  }

  async updateCoupon(code, data) {
    const existing = await this.getCouponByCode(code);
    if (!existing) throw new ApiError(404, `Coupon "${code}" not found`);

    const setFields = { updatedAt: new Date() };
    if (data.description !== undefined) setFields.description = data.description;
    if (data.discountType !== undefined) setFields.discountType = data.discountType;
    if (data.discountValue !== undefined) setFields.discountValue = Number(data.discountValue);
    if (data.maxUses !== undefined) {
      setFields.maxUses = (data.maxUses !== null && data.maxUses !== '')
        ? Number(data.maxUses)
        : null;
    }
    if (data.validFrom !== undefined) setFields.validFrom = data.validFrom ? new Date(data.validFrom) : null;
    if (data.validUntil !== undefined) setFields.validUntil = data.validUntil ? new Date(data.validUntil) : null;
    if (data.isActive !== undefined) setFields.isActive = Boolean(data.isActive);
    if (data.applicablePlans !== undefined) setFields.applicablePlans = data.applicablePlans;

    // Guard the validity window against the effective (new-or-existing) dates,
    // so a partial edit can't leave Valid Until on/before Valid From.
    const effFrom = setFields.validFrom !== undefined ? setFields.validFrom : existing.validFrom;
    const effUntil = setFields.validUntil !== undefined ? setFields.validUntil : existing.validUntil;
    if (effFrom && effUntil && new Date(effUntil) <= new Date(effFrom)) {
      throw new ApiError(400, 'Valid Until must be after Valid From.');
    }

    await prisma.$runCommandRaw({
      update: 'coupons',
      updates: [{ q: { code: code.toUpperCase() }, u: { $set: setFields } }],
    });

    return this.getCouponByCode(code);
  }

  async deleteCoupon(code) {
    const existing = await this.getCouponByCode(code);
    if (!existing) throw new ApiError(404, `Coupon "${code}" not found`);

    await prisma.$runCommandRaw({
      delete: 'coupons',
      deletes: [{ q: { code: code.toUpperCase() }, limit: 1 }],
    });

    return { success: true };
  }

  // ─── Increment usage after successful payment ─────────────────────────────

  async incrementUsage(code) {
    if (!code) return;
    try {
      await prisma.$runCommandRaw({
        update: 'coupons',
        updates: [{
          q: { code: code.toUpperCase() },
          u: { $inc: { usedCount: 1 }, $set: { updatedAt: new Date() } },
        }],
      });
    } catch (err) {
      // Non-critical — log but don't fail payment
      console.error('Failed to increment coupon usage:', err.message);
    }
  }

  // ─── Private ──────────────────────────────────────────────────────────────

  _generateCode() {
    return randomBytes(4).toString('hex').toUpperCase();
  }
}

export default new CouponService();
