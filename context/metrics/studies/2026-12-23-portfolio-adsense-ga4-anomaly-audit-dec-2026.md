---
date: 2026-12-23
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "raily.co.uk GA4 engagement drop (80.4%→51.5%) is a bot-traffic artifact — GA4 is 60%+ China bot traffic while kktrace real humans grew to 21–32/day Dec 20–22."
tags: [adsense, ga4, gsc, kktrace, bot-traffic, caching, react-hydration, metrics]
commits: [26e2a926, bbd82d8a]
conversation_id: 80b98b0d-0b70-47cd-954c-bf5fc82b4a7b
portfolio_ref: kknaga:context/metrics/studies/2026-12-23-portfolio-adsense-ga4-anomaly-audit-dec-2026.md
---
# Portfolio AdSense/GA4 anomaly audit and bot-traffic root causes (raily slice)

Extracted from portfolio study: `kknaga:context/metrics/studies/2026-12-23-portfolio-adsense-ga4-anomaly-audit-dec-2026.md`.

raily.co.uk: GA4 engagement 80.4%→51.5% is bot artifact; GA4 is 60%+ China bot traffic while kktrace real humans grew to 21–32/day. React #418 hydration errors present.
