/**
 * SoftwareWatch — Phase 3: the domain registry (single source of truth).
 *
 * The full universal domain taxonomy so /capabilities is complete. Each domain's
 * STATUS is DERIVED from what's actually wired in resources.js:
 *   full    — applicable, has resources, no declared gaps
 *   partial — applicable, has resources but with declared gaps
 *   gap     — applicable to this product, but no data captured yet
 *   none    — not applicable to a document-management product (with reason)
 *
 * Resources per domain are read from RESOURCES/AGGREGATES so the registry can
 * never drift from what's served.
 */
import { RESOURCES, AGGREGATES } from './resources.js';

// Which resource names are wired for each domain (derived from resources.js).
const wiredByDomain = {};
for (const def of [...Object.values(RESOURCES), ...Object.values(AGGREGATES)]) {
  (wiredByDomain[def.domain] ||= []).push(def.resource);
}

// Domain declarations. `applicable` + optional `reason`/`gaps` drive status.
// gaps = honest, named holes for an applicable+wired domain (→ partial).
const DECLARED = [
  // ---- wired (applicable, backed) ----
  { name: 'identity-directory', label: 'Company / tenant directory', applicable: true },
  { name: 'user-accounts', label: 'User accounts', applicable: true },
  { name: 'usage-activity', label: 'Usage & active users', applicable: true },
  { name: 'plans-catalog', label: 'Plan catalog', applicable: true },
  { name: 'subscription-lifecycle', label: 'Subscriptions & churn', applicable: true,
    gaps: ['churn reason / voluntary flag not captured (null)'] },
  { name: 'billing-revenue', label: 'Billing & recurring revenue', applicable: true,
    gaps: ['revenue waterfall (new/expansion/contraction) not tracked (null)'] },
  { name: 'customer-org-master', label: 'Customer master (org + MRR + seats)', applicable: true },
  { name: 'acquisition-funnel', label: 'Acquisition funnel', applicable: true,
    gaps: ['only trial starts/ends captured; no lead/visit funnel stages'] },
  { name: 'content-documents', label: 'Documents (core object)', applicable: true },
  { name: 'esignature', label: 'E-signature workflow', applicable: true },
  { name: 'issues-incidents', label: 'Support incidents', applicable: true,
    gaps: ['support tickets only; no root-cause / corrective-action model'] },
  { name: 'growth-referrals', label: 'Referrals', applicable: true },
  { name: 'activity-audit', label: 'Activity audit log', applicable: true },
  { name: 'watcher-meta', label: 'Rollup history (gateway meta)', applicable: true },

  // ---- applicable but NOT captured (gap) ----
  { name: 'cost-licensing', label: 'Cost & licensing spend', applicable: true,
    gaps: ['infrastructure / licensing cost is billed off-platform — not recorded'] },
  { name: 'integrations', label: 'Connected apps / integrations', applicable: true,
    gaps: ['SMTP/email config exists but is not exposed as connected-app metadata'] },
  { name: 'sentiment-voc', label: 'Sentiment / voice-of-customer', applicable: true,
    gaps: ['contact messages exist but are unscored — no NPS/CSAT'] },
  { name: 'api-automation', label: 'Automated actions', applicable: true,
    gaps: ['no unified automated-action ledger; system emails are not classified as actions'] },

  // ---- not applicable to a document-management product (none) ----
  { name: 'ecommerce-orders', label: 'E-commerce orders', applicable: false, reason: 'ODMS is not an e-commerce product.' },
  { name: 'inventory-stock', label: 'Inventory & stock', applicable: false, reason: 'No physical inventory.' },
  { name: 'shipping-logistics', label: 'Shipping & logistics', applicable: false, reason: 'No fulfilment.' },
  { name: 'marketing-campaigns', label: 'Marketing campaigns', applicable: false, reason: 'No campaign engine.' },
  { name: 'ads-spend', label: 'Ad spend', applicable: false, reason: 'No advertising platform.' },
  { name: 'crm-deals', label: 'CRM deals / pipeline', applicable: false, reason: 'No CRM/sales pipeline.' },
  { name: 'hr-payroll', label: 'HR & payroll', applicable: false, reason: 'No payroll module.' },
  { name: 'project-tasks', label: 'Projects & tasks', applicable: false, reason: 'No project management.' },
  { name: 'time-tracking', label: 'Time tracking', applicable: false, reason: 'No timesheets.' },
  { name: 'iot-telemetry', label: 'IoT telemetry', applicable: false, reason: 'No devices.' },
  { name: 'fleet-geolocation', label: 'Fleet / geolocation', applicable: false, reason: 'No fleet tracking.' },
  { name: 'media-streaming', label: 'Media streaming', applicable: false, reason: 'No media delivery.' },
  { name: 'gaming-sessions', label: 'Gaming sessions', applicable: false, reason: 'Not a game.' },
  { name: 'real-estate-listings', label: 'Real-estate listings', applicable: false, reason: 'No listings.' },
  { name: 'appointments-scheduling', label: 'Appointments & scheduling', applicable: false, reason: 'No booking engine.' },
  { name: 'learning-courses', label: 'Learning / courses', applicable: false, reason: 'No LMS.' },
  { name: 'healthcare-clinical', label: 'Healthcare / clinical', applicable: false, reason: 'No clinical records.' },
];

function statusOf(d) {
  const resources = wiredByDomain[d.name] || [];
  if (!d.applicable) return 'none';
  if (resources.length && (d.gaps?.length)) return 'partial';
  if (resources.length) return 'full';
  return 'gap';
}

/** All domains with derived status + resources + gaps, for /capabilities. */
export function buildDomains() {
  return DECLARED.map((d) => {
    const resources = wiredByDomain[d.name] || [];
    const status = statusOf(d);
    return {
      name: d.name,
      label: d.label,
      status,
      coverage: status === 'full' ? 1 : status === 'partial' ? 0.5 : 0,
      resources,
      gaps: d.gaps || [],
      reason: d.applicable ? undefined : d.reason,
    };
  });
}

/** Coverage stats for the capability matrix. */
export function coverageStats() {
  const domains = buildDomains();
  const applicable = domains.filter((d) => d.status !== 'none');
  const full = applicable.filter((d) => d.status === 'full').length;
  const partial = applicable.filter((d) => d.status === 'partial').length;
  const gap = applicable.filter((d) => d.status === 'gap').length;
  const pct = applicable.length ? Math.round(((full + partial * 0.5) / applicable.length) * 100) : 0;
  return { total: domains.length, applicable: applicable.length, full, partial, gap, none: domains.length - applicable.length, coverage_pct: pct };
}

export const DOMAIN_NAMES = DECLARED.map((d) => d.name);
