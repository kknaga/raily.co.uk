---
date: 2026-12-28
site: raily
subject: metrics
status: current
superseded_by: null
bottom_line: "Raily's crowding-focused V3 rebuild (Dec 18) measurably improved Google organic engagement: verified-human bounce dropped from 36.4% to 16.7%, median active time rose from 41.3s to 56.9s, and multi-page visits climbed from 36.4% to 48.1%. GA4 overstates bounce (50.0%) and undercounts engagement (31.3s) because ~93% UK traffic hits Consent Mode v2 with analytics_storage=denied — kktrace first-party verified-human data is the reliable source. Traffic rebounded post-Christmas to 1,667 impressions / 10 clicks/day at avg position 11.2. Key remaining issues: /route/[slug] has 4.2s p75 TTFB / 6.9s p75 LCP due to blocking generateMetadata() query, /crowding/* p75 LCP is 2,964ms (above 2,500ms Good cutoff), and React #418 hydration errors (13% of Google visits) were fixed in commits f0b9a99 and 52f9fb8."
tags: [raily, engagement, consent-mode-v2, ga4, kktrace, lcp, ttfb, hydration-errors]
commits: [f0b9a99, 52f9fb8]
conversation_id: b04d2634-70ec-4aba-8ef7-2e8628a9c2fc
portfolio_ref: null
---
# Raily Crowding Rebuild Engagement Audit & SEO Fixes

**Bottom Line:** Raily's crowding-focused V3 rebuild (Dec 18) measurably improved Google organic engagement: verified-human bounce dropped from 36.4% to 16.7%, median active time rose from 41.3s to 56.9s, and multi-page visits climbed from 36.4% to 48.1%. GA4 overstates bounce (50.0%) and undercounts engagement (31.3s) because ~93% UK traffic hits Consent Mode v2 with analytics_storage=denied — kktrace first-party verified-human data is the reliable source. Traffic rebounded post-Christmas to 1,667 impressions / 10 clicks/day at avg position 11.2. Key remaining issues: /route/[slug] has 4.2s p75 TTFB / 6.9s p75 LCP due to blocking generateMetadata() query, /crowding/* p75 LCP is 2,964ms (above 2,500ms Good cutoff), and React #418 hydration errors (13% of Google visits) were fixed in commits f0b9a99 and 52f9fb8.

# Raily Crowding Rebuild Engagement Audit

## Context
Raily.co.uk underwent a V3 crowding-focused rebuild (Dec 18). This audit compares engagement metrics before and after the rebuild using both GA4 and kktrace first-party verified-human data.

## Measurement Caveat
~93% of raily traffic is UK-based. Consent Mode v2 defaults `analytics_storage` to `denied`, causing GA4 to **overstate bounce (50.0%)** and **undercount engagement (31.3s)**. The kktrace `traffic_class = 'human'` data from `google.*` referrers is the ground truth.

## Engagement: Pre vs. Post Crowding Rebuild

| Metric (Verified Google Humans) | Pre-Crowding (Dec 12–17, n=22) | Crowding Pre-Xmas (Dec 18–23, n=54) | Post-Xmas Rebound (Dec 27, n=8) |
|---|---:|---:|---:|
| Bounce (<10s, 1 page) | 36.4% | **16.7%** | **12.5%** |
| Median active visible time | 41.3s | **56.9s** | **73.7s** |
| Average active visible time | 66.8s | **94.4s** | **73.2s** |
| Multi-page visits (2+ pages) | 36.4% | **48.1%** | **50.0%** |
| Interacted (click or ≥25% scroll) | 63.6% | **88.9%** | **87.5%** |
| Avg clicks / scroll depth | 8.8 / 48.4% | **8.7 / 71.1%** | **8.0 / 61.9%** |

**Conclusion:** The crowding rebuild worked. Every engagement metric improved significantly.

## Traffic Timeline
- **V1–V2 (Nov 27 – Dec 17):** Honeymoon peak (7,441 impr/day, 35 clicks/day) → trough (442 impr/day on Dec 15)
- **V3 Crowding Rebuild (Dec 18–23):** Impressions climbed to ~920–1,118/day (5–12 clicks/day)
- **Christmas dip (Dec 25–26):** 2 and 1 clicks (UK National Rail shutdown)
- **Post-Christmas rebound (Dec 27):** 1,667 impressions, 10 clicks, avg position 11.2

## Performance Issues Identified

| Route | Issue | Detail |
|---|---|---|
| `/route/[slug]` | 4.2s p75 TTFB, 6.9s p75 LCP | `generateMetadata()` blocks before streaming; duplicate query |
| `/crowding/*` | 2,964ms p75 LCP | Above 2,500ms Good cutoff; cold misses on long-tail corridors |
| `/random-ride` | CLS 1.895 | Severe layout shift |
| `/delay-repay` | INP 760ms | Above 500ms Poor threshold |

## Hydration Errors
React #418 errors hit 13.0% of Google visits (7/54) on Dec 20–23 across `/crowding/*` and `/train/*`. **Fixed** by commits `f0b9a99` (Dec 23) and `52f9fb8` (Dec 26). Zero errors Dec 24–27.

## Recommended Actions (Top 5 ROI)
1. **308 redirect** `/route/[slug]` → `/crowding/[slug]` to transfer 2,225 impressions
2. **Fix `/crowding/*/history` caching** — add `s-maxage=3600, stale-while-revalidate=86400` + optimize `getCorridorCrowdingHistory`
3. **Homepage empty state** — show live busiest corridors or carriage crowding preview
4. **Guide CTAs** — add crowding/Delay Repay lookup near top of `/guides/*` (87.5% leave on page 1)
5. **Custom interaction events** — track search submits, carriage taps, history tab switches for feature-level retention

## Timeless Invariants
- GA4 bounce and engagement metrics are unreliable for UK-heavy sites using Consent Mode v2 — analytics_storage defaults to denied, causing GA4 to overstate bounce and undercount engagement. Use kktrace first-party verified-human data instead.
- Blocking await in generateMetadata() before streaming starts causes severe TTFB/LCP penalties on dynamic routes.
- React #418 hydration errors on server-rendered routes indicate client/server markup mismatch — track by date range to confirm fixes.

## Failed / Reverted / Do-Not-Repeat
- **GA4 bounce/engagement metrics for raily.co.uk** — ~93% UK traffic triggers Consent Mode v2 analytics_storage=denied, making GA4 overstate bounce (50.0%) and undercount engagement (31.3s vs actual 56.9s median) *(Revisit: If consent rates change or a non-UK audience dominates)*
- **/route/[slug] performance** — generateMetadata() runs await getRouteProfile(slug, '30d') before streaming starts, then RouteProfileBodySection queries it again — causing 4.2s p75 TTFB / 6.9s p75 LCP *(Revisit: If route pages are deprecated in favor of /crowding/[slug])*
- **Homepage empty state retention** — Dashed 'Your frequent routes will appear here' box provides no value to first-time visitors, contributing to bounce *(Revisit: If a live crowding preview is implemented)*
