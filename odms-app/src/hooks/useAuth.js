import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { message } from 'antd';
import { useAuthStore } from '../store/authStore.js';
import { useOrgContextStore } from '../store/orgContextStore.js';
import authService from '../services/auth.service.js';
import { toastMessages } from '../utils/validation.js';

const getRedirectPath = (data) => {
  // When the account belongs to more than one company, land on the login-time
  // company picker so the user chooses which organisation to open. Single-
  // company accounts (the vast majority) go straight to the dashboard.
  if (Array.isArray(data?.memberships) && data.memberships.length > 1) {
    return '/select-company';
  }
  return '/dashboard';
};

export const useAuth = () => {
  const navigate = useNavigate();
  const {
    user,
    isAuthenticated,
    tempToken,
    requires2FA,
    requires2FASetup,
    memberships,
    activeOrgId,
    setLoginResponse,
    setUser,
    setUserContext,
    logout: clearAuth,
  } = useAuthStore();

  const login = useCallback(async (values) => {
    try {
      const response = await authService.login(values);
      const data = response.data.data;
      setLoginResponse(data);

      if (data.requires2FA) {
        navigate('/2fa/verify');
      } else if (data.requires2FASetup) {
        navigate('/2fa/setup');
      } else {
        message.success('You have been signed in.');
        navigate(getRedirectPath(data));
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'Sign in failed.');
      throw error;
    }
  }, [navigate, setLoginResponse]);

  const verify2FA = useCallback(async (code) => {
    try {
      const response = await authService.verify2FA({ tempToken, code });
      const data = response.data.data;
      setLoginResponse(data);
      message.success('You have been signed in.');
      navigate(getRedirectPath(data));
    } catch (error) {
      const errMsg = error.response?.data?.message || 'Invalid verification code. Please try again.';
      message.error(errMsg);
      // If session expired, redirect to login
      if (error.response?.status === 401 && errMsg.toLowerCase().includes('expired')) {
        setTimeout(() => {
          clearAuth();
          navigate('/login');
        }, 2000);
      }
      throw error;
    }
  }, [tempToken, navigate, setLoginResponse, clearAuth]);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch (error) {
      // Ignore logout errors
    } finally {
      clearAuth();
      useOrgContextStore.getState().clearSelectedOrg();
      message.success(toastMessages.logoutSuccess);
      navigate('/login');
    }
  }, [clearAuth, navigate]);

  const fetchUser = useCallback(async () => {
    try {
      const response = await authService.getMe();
      const { user: me, activeOrgId: active, memberships: mems } = response.data.data;
      setUserContext({ user: me, activeOrgId: active, memberships: mems });
    } catch (error) {
      clearAuth();
    }
  }, [setUserContext, clearAuth]);

  // Move the session into another company the user belongs to. New tokens are
  // scoped to that org; a full reload guarantees every store/query refetches
  // under the new company rather than showing stale data from the previous one.
  const switchCompany = useCallback(async (orgId) => {
    if (!orgId || orgId === activeOrgId) return;
    try {
      const response = await authService.switchOrg(orgId);
      setLoginResponse(response.data.data);
      useOrgContextStore.getState().clearSelectedOrg();
      const name = response.data.data.user?.organization?.name;
      message.success(name ? `Switched to ${name}.` : 'Company switched.');
      window.location.assign('/dashboard');
    } catch (error) {
      message.error(error.response?.data?.message || 'Could not switch company.');
      throw error;
    }
  }, [activeOrgId, setLoginResponse]);

  return {
    user,
    isAuthenticated,
    tempToken,
    requires2FA,
    requires2FASetup,
    memberships,
    activeOrgId,
    login,
    verify2FA,
    logout,
    fetchUser,
    switchCompany,
  };
};
