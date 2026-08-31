# SoftwareWatch — Capability Matrix

Contract 2.0 · schema 2.0 · attribution **multi_tenant** (tenant = Organization).

**Coverage: 65%** across 17 applicable domains — 9 full, 4 partial, 4 gap.
(34 domains total; 17 not applicable to a document-management product.)

| Domain | Status | Resources | Coverage | Notes / gaps |
|---|---|---|---|---|
| identity-directory | ✅ full | tenants | 100% | company directory; strong keys (website/legal_name/tax_id) null (not captured) |
| user-accounts | ✅ full | users | 100% | email/name are PII |
| plans-catalog | ✅ full | plans | 100% | id = slug (join key) |
| subscription-lifecycle | 🟡 partial | subscriptions, churn-events | 50% | churn reason/voluntary not captured |
| billing-revenue | 🟡 partial | payments, revenue-metrics | 50% | revenue waterfall not tracked |
| customer-org-master | ✅ full | customers | 100% | tenants + per-tenant MRR + seats |
| acquisition-funnel | 🟡 partial | trials | 50% | trial starts/ends only; no lead/visit funnel |
| content-documents | ✅ full | documents | 100% | core business object |
| esignature | ✅ full | signature-requests | 100% | |
| issues-incidents | ✅ full* | incidents | — | support tickets; no root-cause model (see gaps) |
| growth-referrals | ✅ full | referrals | 100% | |
| activity-audit | ✅ full | audit-events | 100% | IP/user-agent excluded (privacy) |
| watcher-meta | ✅ full | rollups | 100% | durable history |
| cost-licensing | ⚪ gap | — | 0% | infra/licensing billed off-platform |
| integrations | ⚪ gap | — | 0% | SMTP/email config not exposed as connected-apps |
| sentiment-voc | ⚪ gap | — | 0% | contact messages unscored (no NPS/CSAT) |
| api-automation | ⚪ gap | — | 0% | no unified automated-action ledger |
| *(17 more)* | ⬛ none | — | n/a | not applicable to a document-management product |

\* issues-incidents is shown `partial` in `/capabilities` because it carries a declared gap (root-cause/corrective-action not modelled), even though the incidents resource itself is fully served.

The machine-readable source of truth is [`capabilities.json`](./capabilities.json),
generated from the registry (`src/softwareWatch/registry.js`). Regenerate with
`node scripts/gen-sw-capabilities.js`.
