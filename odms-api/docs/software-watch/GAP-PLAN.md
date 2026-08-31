# SoftwareWatch — Gap Plan

Prioritised plan to raise coverage from **65%**. Each item is additive (new
serializer + registry entry) and honours the prime directives.

## Priority 1 — cheap, high value (data already exists)

1. **integrations / connected-apps** — expose `SmtpConfig` + email-provider config
   as **metadata only** (provider name, type, enabled, last-used). Structurally
   omit host/user/password/webhook URL via the whitelist. → moves integrations
   `gap → full`.
2. **sentiment-voc / feedback** — serve `ContactMessage` rows with `score=null`
   (NPS/CSAT unscored). Honest partial. → `gap → partial`.
3. **subscription-lifecycle** — enrich churn-events with `mrr_lost` (from the
   tenant's last price snapshot) and `tenure` (createdAt→cancelledAt). Keeps
   `reason`/`voluntary` = null. → richer partial.

## Priority 2 — needs a small new record

4. **api-automation / automated-actions** — add a lightweight action log written
   where the product already acts automatically (signature dispatch, generated
   policy docs, system emails). Group action×tenant×month; count successes only;
   ship an honest per-action "minutes saved"; **never** money. → `gap → partial`.
5. **billing-revenue / revenue-metrics** — compute a real `revenue_waterfall`
   (new/expansion/contraction/churn) from `Invoice` deltas period-over-period.
   → billing-revenue `partial → full`.

## Priority 3 — needs upstream data

6. **cost-licensing / license-spend** — ingest infrastructure billing (S3, email
   sends) to attach `$cost`; until then expose metered volumes with `cost=null`.
7. **acquisition-funnel** — add lead/visit stages if a marketing funnel is ever
   captured (`VisitorLog` could seed a visits stage).

## Not planned (none)

The 17 `none` domains (e-commerce, inventory, CRM, payroll, IoT, …) are genuinely
N/A to a document-management product and are intentionally left `none` with a
reason in `/capabilities`.
