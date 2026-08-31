/**
 * SoftwareWatch self-test (Phase 8).
 *
 * STRUCTURAL + SECURITY checks run with NO database (pure logic): registry
 * completeness, serializer null-safety, whitelist/no-secrets scan, schema field
 * metadata, key generation, scope logic. Exit non-zero on any failure.
 *
 * The DB-integration assertions from the spec (endpoint 200/404, join check,
 * per-tenant filtering, auth revoke → 401, etc.) run against a seeded fixture at
 * deploy time — see docs/software-watch/SECTION7-COMPLIANCE.md for that runbook.
 *
 * Usage:  node scripts/software-watch-selftest.js
 */
import * as S from '../src/softwareWatch/serializers.js';
import { RESOURCES, AGGREGATES } from '../src/softwareWatch/resources.js';
import { buildDomains, coverageStats } from '../src/softwareWatch/registry.js';
import { buildSchema } from '../src/softwareWatch/discovery.js';
import { generateKey, sha256, hasScope } from '../src/softwareWatch/auth.js';

let pass = 0;
let fail = 0;
const ok = (name, cond) => { if (cond) { pass += 1; console.log(`  PASS  ${name}`); } else { fail += 1; console.log(`  FAIL  ${name}`); } };

console.log('SoftwareWatch self-test (structural + security)\n');

// 1. Registry completeness — full universal domain list.
const domains = buildDomains();
ok('registry lists 34 domains', domains.length === 34);
ok('every domain has a valid status', domains.every((d) => ['full', 'partial', 'gap', 'none'].includes(d.status)));
ok('every "none" domain declares a reason', domains.filter((d) => d.status === 'none').every((d) => d.reason));
ok('coverage stats computed', coverageStats().applicable > 0);

// 2. Serializers are null-safe and carry the right shape.
const listDefs = Object.values(RESOURCES);
for (const def of listDefs) {
  let row;
  try { row = def.serialize({}); } catch { row = null; }
  ok(`serialize(${def.domain}/${def.resource}) is null-safe`, row && typeof row === 'object');
  if (def.scope === 'tenant') ok(`  tenant-scoped ${def.resource} carries tenant_id`, row && 'tenant_id' in row);
  ok(`  ${def.resource} declares deleted_at`, row && 'deleted_at' in row);
}

// 3. NO-SECRETS: feed every serializer a doc poisoned with secret-shaped fields
//    and assert none leak into the output.
const SECRET_KEYS = /password|secret|token|hash|razorpay|stripe|apikey|api_key|webhook|otp|twofa/i;
const poison = {
  id: 'x', orgId: 'o1', referrerOrgId: 'o1', referredOrgId: 'o2',
  password: 'HASHED', twofaSecret: 'TOTPSECRET', twofaPendingSecret: 'PENDING',
  emailVerifyToken: 'VTOKEN', razorpayPaymentId: 'pay_123', razorpayOrderId: 'ord_1',
  stripePaymentIntentId: 'pi_1', token: 'sharelink', apiKey: 'ak_live', webhookSecret: 'whsec',
  key: 'free', name: 'Acme', email: 'a@acme.com', firstName: 'A', lastName: 'B',
  amount: 100, currency: 'USD', subscriptionPlan: 'starter', subscriptionStatus: 'active',
};
const allSerializers = [...listDefs.map((d) => d.serialize), S.customer, S.trial, S.rollup];
let leaked = false;
for (const ser of allSerializers) {
  const out = JSON.stringify(ser(poison) || {});
  for (const k of Object.keys(ser(poison) || {})) {
    if (SECRET_KEYS.test(k)) leaked = true;
  }
  if (/HASHED|TOTPSECRET|pay_123|pi_1|whsec|ak_live|VTOKEN|sharelink|PENDING/.test(out)) leaked = true;
}
ok('no secret-shaped field or value in any serialized row', !leaked);

// 4. Schema metadata — every field has a label; PII fields flagged.
const wiredDomains = [...new Set(listDefs.map((d) => d.domain))];
let schemaOk = true;
let piiOk = true;
for (const dom of wiredDomains) {
  const sc = buildSchema(dom);
  if (!sc) { schemaOk = false; continue; }
  for (const r of sc.resources) {
    for (const f of r.fields) {
      if (!f.label) schemaOk = false;
      if (['email', 'first_name', 'last_name'].includes(f.name) && !f.pii) piiOk = false;
    }
  }
}
ok('every schema field has a label', schemaOk);
ok('PII fields (email/first_name/last_name) marked pii', piiOk);
ok('schema derives from serializer keys (no over-declaration)', (() => {
  const sc = buildSchema('user-accounts');
  const declared = sc.resources[0].fields.map((f) => f.name).sort();
  const actual = Object.keys(S.user({})).sort();
  return JSON.stringify(declared) === JSON.stringify(actual);
})());

// 5. Join key: subscriptions[].plan_id space === plans[].id space (both = slug).
ok('subscription.plan_id and plan.id use the same slug space', (() => {
  const sub = S.subscription({ subscriptionPlan: 'starter' }, {});
  const plan = S.plan({ key: 'starter' });
  return sub.plan_id === 'starter' && plan.id === 'starter';
})());

// 6. Aggregates declare fields + are per-tenant capable.
for (const def of Object.values(AGGREGATES)) {
  ok(`aggregate ${def.resource} declares fields`, Array.isArray(def.fields?.()) && def.fields().includes('tenant_id'));
  ok(`aggregate ${def.resource} supports ?tenant_id`, (def.params || []).some((p) => p.name === 'tenant_id'));
}

// 7. Key generation — format + unbiased base62 + hash.
const k = generateKey();
ok('key has sw_live_ prefix + 43-char body', k.raw.startsWith('sw_live_') && k.raw.length === 8 + 43);
ok('key body is base62 only', /^[0-9a-zA-Z]{43}$/.test(k.raw.slice(8)));
ok('keyHash is sha256 of raw', k.keyHash === sha256(k.raw) && k.keyHash.length === 64);
ok('last4 matches raw', k.last4 === k.raw.slice(-4));
ok('two keys differ', generateKey().raw !== generateKey().raw);

// 8. Scope logic.
ok("scope '*' grants everything", hasScope(['*'], 'billing-revenue', 'payments'));
ok('domain scope grants whole domain', hasScope(['billing-revenue'], 'billing-revenue', 'payments'));
ok('resource scope grants one resource', hasScope(['billing-revenue/payments'], 'billing-revenue', 'payments'));
ok('unrelated scope denied', !hasScope(['user-accounts'], 'billing-revenue', 'payments'));
ok('empty scope denied', !hasScope([], 'billing-revenue', 'payments'));

console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail === 0 ? 0 : 1);
