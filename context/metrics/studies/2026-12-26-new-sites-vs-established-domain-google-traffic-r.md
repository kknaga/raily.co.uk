---
date: 2026-12-26
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "Only new standalone site that survived Google's honeymoon cliff. 62,206 impressions, 323 clicks, 23.3% true human bounce, 43% multi-page. Had React #418 hydration errors (22 human hits) — fixed. Homepage bounce at 60% vs 13.6% on /crowding needs attention."
tags: [metrics, seo, ga4, gsc, kktrace, retention, bounce-rate, domain-authority]
commits: [292c0bdf, a5cdfe22, 52f9fb8, 7f08c1b, f0b9a99]
conversation_id: eedf91bc-51bd-42d3-8207-daff3b994c24
portfolio_ref: kknaga:context/metrics/studies/2026-12-26-new-sites-vs-established-domain-google-traffic-r.md
---
# New Standalone Sites vs Established-Domain Features: Google Traffic & Retention (raily slice)

Extracted from portfolio study: `kknaga:context/metrics/studies/2026-12-26-new-sites-vs-established-domain-google-traffic-r.md`.

## Raily (raily.co.uk) — The Surviving New Site

### Key Metrics
- **GSC:** 62,206 impressions, 323 clicks, 0.52% CTR, avg position 21.3
- **GA4 organic:** 244 sessions, 47.5% bounce, 35.7s engagement, 2.48 views/session
- **kktrace:** 23.3% true human bounce, 43% multi-page
- **Weekly clicks:** 36 → 43 (rebounding post-cliff)

### Hydration Fix (commit 52f9fb8)
- Replaced invalid div-in-span nesting in SaveTripButton
- Deferred adsbygoogle.js via afterInteractive strategy
- Removed implicit Date.now() fallbacks in LiveTrainView/CadenceStrip
- 222/222 tests passing

### Opportunity
/crowding, /route, /train, /delay-repay long-tail pages performing well. Homepage bounce at 60% vs 13.6% on /crowding.
