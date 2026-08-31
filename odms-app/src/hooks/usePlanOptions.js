import { useState, useEffect } from 'react';
import superadminService from '../services/superadmin.service.js';

// The four built-in tiers. Used as the fallback if the plans endpoint is
// unavailable so plan filters are never empty.
const CORE_PLANS = [
  { key: 'free', name: 'Free' },
  { key: 'starter', name: 'Starter' },
  { key: 'professional', name: 'Professional' },
  { key: 'enterprise', name: 'Enterprise' },
];

/**
 * Returns the real platform plan list (core tiers + any plans created in
 * Plan Management) for use in Super Admin "filter by plan" controls.
 *
 * Shape: [{ key, name }] — map to whatever each control needs
 * ({ value, label } / { text, value } / Select.Option).
 *
 * `includeFree=false` drops the Free tier (e.g. coupons never target Free).
 * Falls back to CORE_PLANS on any failure so a control is never empty.
 */
export function usePlanOptions({ includeFree = true } = {}) {
  const [planOptions, setPlanOptions] = useState(
    includeFree ? CORE_PLANS : CORE_PLANS.filter((p) => p.key !== 'free'),
  );

  useEffect(() => {
    let cancelled = false;
    superadminService
      .getAdminPlans()
      .then((res) => {
        if (cancelled) return;
        const plans = res.data?.data?.plans || res.data?.data || [];
        if (Array.isArray(plans) && plans.length) {
          const mapped = plans
            .filter((p) => p && p.key && (includeFree || p.key !== 'free'))
            .map((p) => ({ key: p.key, name: p.name || p.key }));
          if (mapped.length) setPlanOptions(mapped);
        }
      })
      .catch(() => {
        // keep the core-tier fallback already in state
      });
    return () => {
      cancelled = true;
    };
  }, [includeFree]);

  return planOptions;
}
