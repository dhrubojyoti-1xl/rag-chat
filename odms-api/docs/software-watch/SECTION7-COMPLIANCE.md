# SoftwareWatch — Section 7 Compliance

## Per-resource served / absent

| Domain / resource | Served? | Backing |
|---|---|---|
| identity-directory/tenants | ✅ 200 | Organization |
| user-accounts/users | ✅ 200 | User |
| plans-catalog/plans | ✅ 200 | Plan |
| subscription-lifecycle/subscriptions | ✅ 200 | Organization (derived) |
| subscription-lifecycle/churn-events | ✅ 200 | Organization where cancelled |
| billing-revenue/payments | ✅ 200 | Invoice |
| billing-revenue/revenue-metrics | ✅ 200 (aggregate) | Organization + Plan |
| customer-org-master/customers | ✅ 200 | Organization + metrics |
| acquisition-funnel/trials | ✅ 200 | Organization where trialEndsAt≠null |
| content-documents/documents | ✅ 200 | Document |
| esignature/signature-requests | ✅ 200 | SignatureRequest |
| issues-incidents/incidents | ✅ 200 | SupportTicket |
| growth-referrals/referrals | ✅ 200 | Referral |
| activity-audit/audit-events | ✅ 200 | AuditLog |
| watcher-meta/rollups | ✅ 200 | SwRollup |
| cost-licensing/* | ⛔ 404 resource_not_supported | infra billing off-platform |
| integrations/* | ⛔ 404 | connected-app metadata not exposed |
| sentiment-voc/* | ⛔ 404 | messages unscored |
| api-automation/* | ⛔ 404 | no automated-action ledger |

## Prime-directive compliance

- **Read-only** — the gateway router rejects every non-GET verb structurally; no
  write endpoints exist. A full crawl causes zero mutations.
- **No secrets** — every resource ships through a whitelist `serialize()`; the
  no-secrets scan (self-test #14 below) confirms 0 secret-shaped fields/values.
- **Never fabricate** — unknowable values (strong identity keys, revenue
  waterfall, churn reason) ship `null` with a declared gap.
- **Fail closed** — missing/unknown/disabled/revoked/expired key or disabled
  consumer ⇒ generic `401`; zero enabled keys ⇒ everything `401`.
- **Tenant-tagged** — every per-record row carries `tenant_id` (self-test #9).

## Structural + security self-test (run now)

`node scripts/software-watch-selftest.js` — **60 passed, 0 failed.** Covers:
registry completeness (34 domains, valid statuses, `none` reasons), serializer
null-safety, tenant_id on every scoped row, `deleted_at` always present, the
**no-secrets whitelist scan** (poison doc → 0 leaks), schema field labels + PII
flags + no over-declaration, the `plan_id`↔`plans.id` join key, aggregate
per-tenant capability, unbiased key generation + SHA-256 hashing, and scope logic.

## DB-integration self-test (run at deploy against a seeded fixture)

The spec's data-backed assertions require a live DB. Runbook:

1. Boot against a test DB; seed a deterministic fixture — one tenant with
   corporate-email users, a plan, an **active** + a **cancelled** subscription, a
   few automated-action rows.
2. Issue a `*` key and a single-domain key via the admin API.
3. Assert: (1) every wired resource → 200, a declared-absent → 404; (2)
   `/capabilities` lists every served resource + truthful attribution; (3) join —
   every `subscriptions[].plan_id ∈ plans[].id`, 0 orphans; (4) every plan priced
   + currency; (5) users carry `tenant_id`/`last_login_at`/`created_at`/
   `deleted_at`; (6) active subs carry non-zero seats; (7) aggregates return
   arrays; (8) `/health` ok + pagination advertised; (9) L1: no null `tenant_id`
   on scoped rows; (10) L2: every user's tenant resolves in the directory; (11)
   L3: every schema field has a label, PII flagged; (12) `?tenant_id=` filters
   exactly + ≥1 tenant has a non-null `primary_email_domain`; (13) scoped key →
   its domain 200, other domain 403 forbidden_scope, `/capabilities` 200; revoke →
   401; zero keys → 401; IP miss → 403; (14) full-crawl secret scan → 0 hits.
4. Clean the fixture up by id. Ship only when all green.

> Status: structural/security suite green now; DB-integration suite to be run on
> the deploy target after `prisma db push` (it is intentionally not run against the
> live odms-test data to avoid seeding/deleting production-test rows).
