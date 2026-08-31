import { useAuthStore } from '../store/authStore.js';

/**
 * Plan feature matrix — which features are available per plan
 */
const PLAN_FEATURES = {
  free: {
    esignatures: false,
    expiry_tracking: false,
    audit_logs: false,
    advanced_roles: false,
    watermarking: false,
    reports: false,
    workflows: false,
  },
  starter: {
    esignatures: true,
    expiry_tracking: true,
    audit_logs: false,
    advanced_roles: false,
    watermarking: false,
    reports: true,
    workflows: false,
  },
  professional: {
    esignatures: true,
    expiry_tracking: true,
    audit_logs: true,
    advanced_roles: true,
    watermarking: true,
    reports: true,
    workflows: true,
  },
  enterprise: {
    esignatures: true,
    expiry_tracking: true,
    audit_logs: true,
    advanced_roles: true,
    watermarking: true,
    reports: true,
    workflows: true,
  },
};

/**
 * Plan display info
 */
export const PLAN_INFO = {
  free: { label: 'Free', color: '#52c41a', order: 0 },
  starter: { label: 'Starter', color: '#1890ff', order: 1 },
  professional: { label: 'Professional', color: '#722ed1', order: 2 },
  enterprise: { label: 'Enterprise', color: '#fa8c16', order: 3 },
};

/**
 * Which plan first unlocks a feature
 */
export const FEATURE_REQUIRED_PLAN = {
  esignatures: 'starter',
  expiry_tracking: 'starter',
  reports: 'starter',
  audit_logs: 'professional',
  advanced_roles: 'professional',
  watermarking: 'professional',
  workflows: 'professional',
};

/**
 * usePlanFeature hook
 * Returns whether a feature is available on the current org's plan
 *
 * Usage:
 *   const { hasFeature, plan, requiredPlan } = usePlanFeature('esignatures');
 */
export const usePlanFeature = (featureKey) => {
  const user = useAuthStore((state) => state.user);

  // Super admin always has all features
  if (user?.role?.name === 'super_admin' || user?.isSuperAdmin) {
    return {
      hasFeature: true,
      plan: 'enterprise',
      planLabel: 'Enterprise',
      requiredPlan: null,
      requiredPlanLabel: null,
    };
  }

  const plan = user?.organization?.subscriptionPlan || user?.subscriptionPlan || 'free';

  // Capabilities are now driven by the plan's selected features (set by the
  // super admin in Plan Management) and delivered on the user object from the
  // backend. Falls back to the legacy tier matrix only if not present.
  const capabilities = user?.planCapabilities;
  const hasFeature = Array.isArray(capabilities)
    ? capabilities.includes(featureKey)
    : ((PLAN_FEATURES[plan] || PLAN_FEATURES.free)[featureKey] ?? true);

  const requiredPlan = FEATURE_REQUIRED_PLAN[featureKey] || null;
  const requiredPlanLabel = requiredPlan ? PLAN_INFO[requiredPlan]?.label : null;

  return {
    hasFeature,
    plan,
    planLabel: PLAN_INFO[plan]?.label || plan,
    requiredPlan,
    requiredPlanLabel,
  };
};
