import couponService from '../services/coupon.service.js';
import catchAsync from '../utils/catchAsync.js';
import ApiResponse from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';

// ─── Public ───────────────────────────────────────────────────────────────────

/**
 * POST /public/coupons/validate
 * Validates a coupon code and returns discount info (no auth required)
 */
export const validateCoupon = catchAsync(async (req, res) => {
  const { code, plan, currency = 'INR' } = req.body;
  if (!code) throw new ApiError(400, 'Coupon code is required');

  const coupon = await couponService.validateCoupon(code, plan, currency);

  res.json(new ApiResponse(200, {
    code: coupon.code,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    applicablePlans: coupon.applicablePlans,
    validUntil: coupon.validUntil,
  }, 'Coupon is valid! Discount applied.'));
});

// ─── Super Admin CRUD ─────────────────────────────────────────────────────────

export const getAllCoupons = catchAsync(async (req, res) => {
  const coupons = await couponService.getAllCoupons();
  res.json(new ApiResponse(200, { coupons }, 'Coupons retrieved'));
});

export const createCoupon = catchAsync(async (req, res) => {
  const coupon = await couponService.createCoupon(req.body);
  res.status(201).json(new ApiResponse(201, { coupon }, 'Coupon created successfully'));
});

export const updateCoupon = catchAsync(async (req, res) => {
  const { code } = req.params;
  const coupon = await couponService.updateCoupon(code, req.body);
  res.json(new ApiResponse(200, { coupon }, 'Coupon updated successfully'));
});

export const deleteCoupon = catchAsync(async (req, res) => {
  const { code } = req.params;
  await couponService.deleteCoupon(code);
  res.json(new ApiResponse(200, null, 'Coupon deleted successfully'));
});
