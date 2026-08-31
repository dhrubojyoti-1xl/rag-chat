# SoftwareWatch — Phase 0 Discovery

Census of the Dizola/ODMS backend (`odms-api`, Express + Prisma + MongoDB) for the
read-only cross-tenant data gateway mounted at `/api/software-watch/v1`.

## Attribution mode — `multi_tenant`

Detected from code: every business model carries an `orgId` (`@db.ObjectId`) and
all queries are org-scoped (`tenant.middleware.js`, `req.orgId`). There is one
`super_admin` "platform" org and many tenant organisations. → **multi_tenant**.

- `tenant_id_field`: **`tenant_id`** (contract name) ← backed by `orgId`.
- Tenant entity: **`Organization`** (collection `organizations`).

## Tenant entity & identity columns

`Organization` fields available for company identity:

| Contract identity field | Source column | Present? |
|---|---|---|
| name | `name` | ✅ always |
| slug | `slug` (unique) | ✅ always |
| email | `email` | ⚠️ optional |
| country | `country` (ISO-2) | ⚠️ optional |
| currency | `currency` | ⚠️ optional |
| phone | `phone` | ⚠️ optional |
| address | `address` | ⚠️ optional |
| **website** | — | ❌ not captured → ships `null` |
| **legal_name** | — | ❌ not captured → ships `null` |
| **registration_no** | — | ❌ not captured → ships `null` |
| **tax_id** | — | ❌ not captured → ships `null` |
| **primary_email_domain** | *derived* from users' emails | ⚙️ computed (non-free domain), else `null` |

> Prime directive honoured: the strong keys (website/legal_name/registration_no/
> tax_id) genuinely do not exist in the schema, so they are shipped as explicit
> `null` with a declared gap — **never fabricated**. `primary_email_domain` is the
> one derivable strong-ish key (most-frequent corporate email domain per tenant).

## Subscription model — lives ON the Organization

There is **no separate `Subscription` collection**. Subscription state is columns
on `Organization`: `subscriptionPlan`, `subscriptionStatus` (trial|active|past_due|
suspended|cancelled), `billingCycle` (monthly|yearly), `trialEndsAt`,
`currentPeriodStart`, `currentPeriodEnd`. → the `subscriptions` resource is
**derived one-row-per-org** from these columns; `plan_id` = the plan slug
(`subscriptionPlan`), byte-identical to `plans[].id`.

## Source map (resource → backing model → key fields)

| Resource | Model / collection | Scope | Notes |
|---|---|---|---|
| tenants | `Organization` / organizations | platform-directory | id space every `tenant_id` references |
| users | `User` / users | tenant | `lastLogin`→`last_login_at`; no `deleted_at` col (hard-delete → `null`) |
| plans | `Plan` / plans | platform | prices split INR/USD × monthly/yearly; normalise to monthly |
| subscriptions | `Organization` columns | tenant | one row/org; `plan_id` = plan slug |
| payments / invoices | `Invoice` / invoices | tenant | `amount`+`currency`, `provider`, `status`, period |
| documents | `Document` / documents | tenant | core business object |
| signature-requests | `SignatureRequest` | tenant | e-sign workflow |
| incidents | `SupportTicket` / support_tickets | tenant | closest incident/CA model |
| referrals | `Referral` / referrals | tenant (referrer) | growth/attribution |
| audit-events | `AuditLog` / audit_logs | tenant (nullable) | activity |
| feedback | `ContactMessage` | platform/none | inbound messages (not per-tenant VoC) |

## Secrets present in schema (MUST never serialize)

`User.password`, `User.twofaSecret`, `User.twofaPendingSecret`,
`Organization.emailVerifyToken`, `Organization.razorpay*`, `SharedLink.token`,
`SmtpConfig` credentials, `Invoice.razorpay*`/`stripePaymentIntentId`. → the
whitelist serializers name only safe fields, so these can never leak even if a new
secret column is added later.

## Scheduler

`node-cron` in `src/jobs/index.js` (e.g. `cron.schedule('0 8 * * *', …)`). The
SoftwareWatch rollup job reuses this: a daily `cron.schedule` that UPSERTs
per-tenant + platform metric snapshots into `sw_rollups`.

## Platform-admin guard (for admin routes)

`authenticate` (JWT) + `isSuperAdmin` (`src/middleware/rbac.middleware.js`). Admin
routes mount under `/api/v1/platform/data-platforms` behind this guard. Routes
register via `src/routes/index.js` (mounted at `/api`); the gateway itself mounts
in `app.js` with its **own** DB-key auth, independent of the JWT auth path.

## Additivity

Four new self-contained collections (`sw_consumers`, `sw_keys`, `sw_access_log`,
`sw_rollups`) with **no relations into existing models** — the gateway can be added
or removed without touching any existing model, route, or auth path. Only two
mount lines are added (gateway router in `app.js`, admin router in
`routes/index.js`) plus one cron registration.
