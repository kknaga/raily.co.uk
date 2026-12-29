---
date: 2026-12-25
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "raily.co.uk surged to 53k HTML reqs/24h with 87% blocked by block_same_origin_proxy_scraper. Distributed proxy scrapers from Claro BR, Artnet PL, Scalaxy, Leaseweb, M247 targeting /train, /route, /journey paths."
tags: [metrics, ga4, gsc, adsense, rpm, kktrace, scraper-blocking, holiday-traffic]
commits: []
conversation_id: 7962238c-b7ec-4761-84da-3b1238c5f999
portfolio_ref: kknaga:context/metrics/studies/2026-12-25-christmas-day-traffic-ad-revenue-lift-diagnosis.md
---
# Christmas Day Traffic & Ad Revenue Lift Diagnosis (raily slice)

Extracted from portfolio study: `kknaga:context/metrics/studies/2026-12-25-christmas-day-traffic-ad-revenue-lift-diagnosis.md`.

## raily.co.uk

- **HTML reqs:** 53k in 24h, 87% blocked (46,047 / 53,025)
- **Blocked:** block_same_origin_proxy_scraper — distributed proxy/VPS scrapers (Claro BR, Artnet PL, Scalaxy US/FI/NL, WaveCom EE, Leaseweb DE, M247 ES/NO)
- **Target paths:** /train/..., /route/..., /journey
- **Allowed:** Bingbot (3.9k), Baiduspider (~700)
- **Day-over-day:** 32,291 vs 5,817 (+26,474 blocked)
