# SoftwareWatch Gateway — Connection Guide

Read-only, GET-only cross-tenant data gateway for Dizola/ODMS.

- **Base URL:** `https://<host>/api/software-watch/v1`
- **Admin (platform-admin only):** `https://<host>/api/v1/platform/data-platforms`
- **Contract:** 2.0 · **Schema:** 2.0 · **Attribution:** multi_tenant

## Authentication

DB-managed scoped keys — **no env key**. Send the key as either header:

```
Authorization: Bearer sw_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
X-SoftwareWatch-Key: sw_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Fail closed: any missing/unknown/disabled/revoked/expired key — or a disabled
consumer, or an IP outside a key's allow-list — returns a generic `401` (or `403
forbidden_ip`) that never reveals which keys exist. Discovery routes
(`/capabilities`, `/health`, `/schema/:domain`) need a valid key but **no scope**.

## Key management (admin)

| Method | Path | Action |
|---|---|---|
| GET | `/catalog` | domains + valid scope strings for the picker |
| GET | `/` | list consumers + their keys (hash never returned) |
| POST | `/` | create consumer + first key — **raw key revealed once** |
| POST | `/:id/keys` | add a key — **raw key revealed once** |
| PATCH | `/:id` | rename / enable / disable a consumer |
| PATCH | `/:id/keys/:keyId` | update scopes / IPs / enabled / expiry / label |
| DELETE | `/:id/keys/:keyId` | revoke a key (kept for audit) |
| DELETE | `/:id` | hard-delete consumer + all its keys |

Keys store **SHA-256 only**; the raw `sw_live_…` value is shown once and cannot be
retrieved again. `scopes`: `["*"]` = all, `["billing-revenue"]` = whole domain,
`["billing-revenue/payments"]` = one resource.

## Querying resources

```
GET /api/software-watch/v1/billing-revenue/payments?limit=100&updated_since=2026-07-01T00:00:00Z
GET /api/software-watch/v1/subscription-lifecycle/subscriptions?tenant_id=<orgId>
GET /api/software-watch/v1/billing-revenue/revenue-metrics?tenant_id=<orgId>
```

- **Pagination:** opaque `_id` cursor. `?limit=` default 100, max 500. Response
  `meta.page.next_cursor` → pass as `?cursor=` for the next page; `has_more`
  signals more.
- **Incremental:** every per-record resource supports `?updated_since=<ISO8601>`.
- **Filters:** `?tenant_id=`, plus per-resource `status`/`provider`/`priority`/…
  (see `/schema/:domain`). Enum mismatches → `422 invalid_param`.
- **Envelope:** `{ data:[…], meta:{…}, warnings:[…] }`. `data` is always an array.
  Errors: `{ error:{ code, message } }` — never 200-with-error.

## Formulas

- **MRR** (per tenant, USD): active + paying (`subscriptionStatus=active`, plan ≠
  free). monthly plan → `monthlyPriceUSD`; yearly → `yearlyPriceUSD ÷ 12`. 0 for
  trial/churned/free. **Platform MRR = Σ per-tenant MRR.**
- **ARR** = MRR × 12.
- **primary_email_domain** = most-frequent corporate (non-free-provider) email
  domain among a tenant's users; `null` if only gmail/yahoo/etc.
- **seats** = count of `active` users in the tenant.

## PII map

| Resource | PII fields |
|---|---|
| user-accounts/users | `email`, `first_name`, `last_name` |
| identity-directory/tenants | `email`, `phone` |

Audit events deliberately **exclude** IP address and user-agent. `/schema` marks
every PII field `pii:true`.

## Join paths

- `subscriptions[].plan_id` = `plans[].id` = `payments[].plan_id` (plan **slug**).
- every scoped row's `tenant_id` = `tenants[].tenant_id` (org id).
- `users[].tenant_id`, `documents[].uploaded_by` → `users[].id`.

## Limitations

- Money normalised to **USD** (no cross-currency FX).
- Strong identity keys (website/legal_name/tax_id/registration_no) ship `null` —
  not captured by the product (see DEFERRED.md).
- 4 domains are declared **gap**, 17 are **none** (N/A). See CAPABILITY-MATRIX.md.
- `company_ref` is a reserved, read-only, always-null slot — never written through
  the gateway.

## Deploy notes

1. `npx prisma db push` (adds `sw_consumers`, `sw_keys`, `sw_access_log`,
   `sw_rollups` — additive, no data migration).
2. In the admin UI, issue the central platform's key (scope `*`) and paste it into
   the collector. **There is no env key** — the first collector sync before a key
   is issued will `401`, which is correct.
3. The rollup cron (daily 03:00) starts accruing `watcher-meta/rollups` history.
