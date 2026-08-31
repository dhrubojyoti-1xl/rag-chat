// Central config — all env vars in one place
// Import this wherever you need URLs

const config = {
  apiUrl:       process.env.NEXT_PUBLIC_API_URL       || 'http://localhost:5002/api',
  dashboardUrl: process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:5173',
  loginUrl:     process.env.NEXT_PUBLIC_LOGIN_URL     || 'http://localhost:5173/login',
  registerUrl:  process.env.NEXT_PUBLIC_REGISTER_URL  || 'http://localhost:5173/register',
};

export default config;
