/** Emit a committed capabilities.json snapshot (DB-independent; count = null). */
import fs from 'fs';
import path from 'path';
import { buildDomains, coverageStats } from '../src/softwareWatch/registry.js';
import { CONTRACT_VERSION, SCHEMA_VERSION, SOFTWARE } from '../src/softwareWatch/contract.js';

const snapshot = {
  software: SOFTWARE,
  contract_version: CONTRACT_VERSION,
  schema_version: SCHEMA_VERSION,
  attribution: {
    mode: 'multi_tenant',
    tenant_id_field: 'tenant_id',
    tenant_directory: { domain: 'identity-directory', resource: 'tenants', count: null },
    identity_fields: ['name', 'slug', 'website', 'legal_name', 'registration_no', 'tax_id', 'primary_email_domain', 'email', 'country'],
    company_ref_field: 'company_ref',
    per_tenant_metrics: 'partial',
  },
  coverage: coverageStats(),
  domains: buildDomains(),
};

const out = path.resolve('docs/software-watch/capabilities.json');
fs.writeFileSync(out, JSON.stringify(snapshot, null, 2));
console.log('wrote', out);
console.log('coverage:', JSON.stringify(coverageStats()));
for (const d of buildDomains()) console.log(`  ${d.status.padEnd(7)} ${d.name}${d.resources.length ? '  [' + d.resources.join(', ') + ']' : ''}`);
