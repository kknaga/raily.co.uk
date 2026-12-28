# raily.co.uk — Metrics & Retention

## Current Truth & Invariants
- **28d baseline (Nov 27 launch):** 62,206 GSC impr, 323 clicks (0.52% CTR, pos 21.3), weekly clicks `36 -> 43` ↑. 5,000+ pages w/ impr, 271 w/ clicks.
- **Verified humans (`kktrace`, Dec 9-25):** 86 Google visits (75 uniq), 16.3% strict / **23.3% GA4-style bounce**, 43.0% multi-page, 61.6% scrolled >=50%, 43.8s med / 81.4s avg dwell, 8.08 clicks, 1,190ms LCP. Googlebot 48h: 376 hits (86.2% OK).
- **Top engaged sections:** `/crowding` (13.6% bnc, 56.8s med), `/train/*` (23.1% bnc, 69.2% multi-pg, 67.9s med), `/route/*` (16.7% bnc), `/reliability` (63.8s med).
- **Active issues:** 22 human `React #418` hydration hits (8.1% JS error rate); `/` homepage bounces at 60%.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-26 | Only new programmatic site rebounding after Dec 9-15 honeymoon cliff (442 -> 1,118 impr/day, 23.3% true human bounce); active React #418 hydration errors (22 hits) and 60% homepage bounce. | Baseline captured; see backlog | — | [search-opportunity-retention](studies/2026-12-26-search-opportunity-retention.md) |

## Failed / Reverted / Do-Not-Repeat
- **Do not trust GA4 bounce (47.5%) over `kktrace` verified humans (23.3%)** — 93% UK traffic defaults `analytics_storage: denied` under Consent Mode v2.
- **Do not blame bot blocks for the Dec 5-15 dip (7,441 -> 442 impr/day)** — Googlebot stayed 86.2% 200 OK; it was Google's post-honeymoon re-evaluation.

## Open Questions & Revisit Triggers
- Re-check React #418 human error count after hydration fixes.
- Re-evaluate Dec 25-26 dip separately (Christmas/Boxing Day UK rail shutdown).
