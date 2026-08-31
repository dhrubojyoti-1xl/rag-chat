import api from './api.js';

const couponService = {
  // Public — no auth required
  validateCoupon: (code, plan, currency) =>
    api.post('/public/coupons/validate', { code, plan, currency }),

  // Super Admin CRUD
  getAllCoupons: () => api.get('/superadmin/coupons'),
  createCoupon: (data) => api.post('/superadmin/coupons', data),
  updateCoupon: (code, data) => api.put(`/superadmin/coupons/${code}`, data),
  deleteCoupon: (code) => api.delete(`/superadmin/coupons/${code}`),
};

export default couponService;
