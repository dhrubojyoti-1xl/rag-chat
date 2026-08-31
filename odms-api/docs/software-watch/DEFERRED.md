# SoftwareWatch — Deferred & Declared Gaps

Every hole is declared here and in `/capabilities` (`gaps[]` / domain `status`).
Nothing is faked: a value that can't be honestly computed ships as `null`, never a
zero or invented history.

## Domain gaps (applicable, not captured → `gap`)

| Domain | Why deferred | To wire it later |
|---|---|---|
| cost-licensing | Infrastructure & licensing cost is billed **off-platform**; the product records no `$cost`. Metered volumes (storage bytes) exist but unit cost doesn't. | Ingest infra billing, or expose metered volumes with `cost=null`. |
| integrations | `SmtpConfig` / email-provider config exists but isn't modelled as connected-app metadata; exposing it risks leaking endpoints/secrets. | Add a metadata-only serializer (name/type/status — never secret/webhook URL). |
| sentiment-voc | `ContactMessage` captures inbound messages but they are **unscored** — no NPS/CSAT. | Add scoring, then a feedback resource with `score=null` until then. |
| api-automation | No unified ledger of automated actions; system emails live in `email_logs` but aren't classified as actions, and "minutes saved" isn't recorded. | Add an automated-action log (action×tenant×month, count successes only, honest minutes-saved, **never money**). |

## Partial-domain gaps (served, with a named hole)

| Domain / resource | Gap (ships as null) |
|---|---|
| subscription-lifecycle / churn-events | `reason`, `voluntary` — not captured; only occurred-at / MRR-lost derivable. |
| billing-revenue / revenue-metrics | `revenue_waterfall` (new/expansion/contraction/churn split) — not tracked. |
| acquisition-funnel / trials | Only trial start/end; no lead or visit funnel stages. |
| issues-incidents / incidents | No root-cause / corrective-action model beyond the ticket. |

## Identity fields that ship `null` (not fabricated)

`Organization` has no `website`, `legal_name`, `registration_no`, or `tax_id`
columns, so those strong keys ship as explicit `null`. The one derivable strong-ish
key, `primary_email_domain`, is computed from users' corporate email domains (null
when only free providers are present).

## Money normalisation note

MRR/ARR are normalised to **USD** using each plan's USD price (the schema stores
dual INR/USD prices). Per-tenant MRR uses the same rule; the platform total is the
sum of per-tenant parts. Cross-currency FX is **not** applied — declared here.
