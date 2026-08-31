/**
 * SoftwareWatch — Phase 3/5: discovery, generated FROM the registry.
 *
 * /capabilities — software, contract version, attribution block, all domains
 *                 with derived status/coverage/resources/gaps.
 * /health       — liveness.
 * /schema/:domain — per resource: scope, params, self-describing fields. The
 *                 field list is derived from Object.keys(serialize({})) so the
 *                 schema can never over-declare a field the serializer won't ship.
 */
import prisma from '../config/database.js';
import { CONTRACT_VERSION, SCHEMA_VERSION, SOFTWARE } from './contract.js';
import { buildDomains } from './registry.js';
import { RESOURCES, AGGREGATES } from './resources.js';

const IDENTITY_FIELDS = [
  'name', 'slug', 'website', 'legal_name', 'registration_no', 'tax_id',
  'primary_email_domain', 'email', 'country',
];

const PII_FIELDS = new Set(['email', 'first_name', 'last_name', 'phone']);

const REFERENCES = {
  tenant_id: 'identity-directory/tenants',
  referred_tenant_id: 'identity-directory/tenants',
  plan_id: 'plans-catalog/plans',
  document_id: 'content-documents/documents',
  uploaded_by: 'user-accounts/users',
  opened_by: 'user-accounts/users',
  requested_by: 'user-accounts/users',
  signer_user_id: 'user-accounts/users',
  actor_user_id: 'user-accounts/users',
};

const humanize = (n) => n.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function inferType(name, sample) {
  if (sample && typeof sample === 'object' && 'amount' in sample && 'currency' in sample) return 'money';
  if (/(_at|_date)$/.test(name) || name === 'occurred_at' || name === 'computed_at') return 'datetime';
  if (name === 'id' || /_id$|_by$/.test(name)) return 'id';
  if (/^is_|^converted$|_active$/.test(name)) return 'boolean';
  if (/(count|seats|value|_days_granted|_bytes|max_|_gb)/.test(name)) return 'number';
  return 'string';
}

/** Build the self-describing field list for a serializer (or explicit list). */
function describeFields(sampleRow) {
  return Object.keys(sampleRow).map((name) => {
    const val = sampleRow[name];
    const type = inferType(name, val);
    return {
      name,
      type,
      label: humanize(name),
      unit: type === 'money' ? (val?.currency || 'USD') : null,
      enum_values: null,
      references: REFERENCES[name] || null,
      pii: PII_FIELDS.has(name),
      redacted: false, // secrets are ABSENT, never shipped-then-redacted
    };
  });
}

function resourcesForDomain(domain) {
  const list = [];
  for (const def of Object.values(RESOURCES)) if (def.domain === domain) list.push(def);
  for (const def of Object.values(AGGREGATES)) if (def.domain === domain) list.push(def);
  return list;
}

export async function buildCapabilities() {
  const domains = buildDomains();
  const tenantCount = await prisma.organization.count().catch(() => null);
  return {
    software: SOFTWARE,
    contract_version: CONTRACT_VERSION,
    schema_version: SCHEMA_VERSION,
    attribution: {
      mode: 'multi_tenant',
      tenant_id_field: 'tenant_id',
      tenant_directory: { domain: 'identity-directory', resource: 'tenants', count: tenantCount },
      identity_fields: IDENTITY_FIELDS,
      company_ref_field: 'company_ref',
      // MRR / subscriptions / customers / trials all have a ?tenant_id= variant;
      // the revenue waterfall is the one metric that can't be per-tenant → partial.
      per_tenant_metrics: 'partial',
    },
    domains,
  };
}

export function buildHealth() {
  return { status: 'ok', software: SOFTWARE.key, contract_version: CONTRACT_VERSION, time: new Date().toISOString() };
}

export function buildSchema(domain) {
  const defs = resourcesForDomain(domain);
  if (!defs.length) return null; // → 404 domain_not_supported
  return {
    domain,
    resources: defs.map((def) => {
      const sampleRow = def.serialize ? def.serialize({}) : Object.fromEntries((def.fields?.() || []).map((f) => [f, null]));
      return {
        resource: def.resource,
        scope: def.scope,
        kind: def.aggregate ? 'aggregate' : 'list',
        pii: !!def.pii,
        params: (def.params || []).map((p) => ({ name: p.name, enum_values: p.enum || null })),
        fields: describeFields(sampleRow),
      };
    }),
  };
}
