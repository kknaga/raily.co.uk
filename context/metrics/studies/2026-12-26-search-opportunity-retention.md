---
date: 2026-12-26
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "Only new programmatic site rebounding after Dec 9-15 honeymoon cliff (442 -> 1,118 impr/day, 23.3% true human bounce); active React #418 hydration errors (22 hits) and 60% homepage bounce."
tags: [metrics, gsc, ga4, kktrace, retention, raily]
commits: []
conversation_id: null
portfolio_ref: kknaga:context/metrics/studies/2026-12-26-search-opportunity-retention.md
---
# Raily (`raily.co.uk`) — Search Opportunity & Retention Slice (Dec 26, 2026)

Extracted from portfolio study: `kknaga:context/metrics/studies/2026-12-26-search-opportunity-retention.md`.

- **Quadrant:** 1. Scaling Winner (only new standalone site rebounding post-cliff)
- **GSC 28d:** 62,206 impr | 323 clicks | 0.52% CTR | pos 21.3 | Weekly: `36 → 43` ↑
- **GA4 Organic 28d:** 244 sess | 47.5% bounce *(overstated due to UK Consent Mode v2)* | 35.7s eng | 2.48 v/s | 13.5% returning (14.3% share)
- **`kktrace` Verified Humans (Dec 9–25):** 86 visits (75 uniq) | **16.3% strict / 23.3% GA4-style bounce** | **43.0% multi-pg** | 81.4% interacted | 61.6% scroll ≥50% | **43.8s med / 81.4s avg** | 8.08 clicks | 8.1% JS errors (22 `React #418` hits) | 1,190ms LCP
- **Honeymoon Cliff Trajectory:** Peaked 7,441 impr/day (Dec 5) → trough 442 (Dec 15) → **rebounded to 1,118 impr/day & 12 clicks/day (Dec 21–23)**. Dec 25–26 dipped for Christmas/Boxing Day UK rail shutdown.
- **Top Sections:** `/crowding` (13.6% bnc, 56.8s med), `/train/*` (23.1% bnc, 69.2% multi-pg, 67.9s med), `/route/*` (16.7% bnc), `/reliability` (63.8s med). Homepage `/` bounces at 60%.

## Priority Backlog
1. Fix active `React #418` hydration errors (22 human hits).
2. Improve `/` homepage retention (60% bounce vs 13.6% on `/crowding`).
