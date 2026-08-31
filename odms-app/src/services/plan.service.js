import api from './api.js';

const planService = {
  getPublicPlans: () => api.get('/public/plans'),
};

export default planService;
