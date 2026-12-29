# raily.co.uk — Metrics & Retention

## Current Truth & Invariants
- **28d baseline (Nov 27 launch):** 62,206 GSC impr, 323 clicks (0.52% CTR, pos 21.3), weekly clicks `36 -> 43` ↑. 5,000+ pages w/ impr, 271 w/ clicks.
- **Verified humans (`kktrace`, Dec 9-25):** 86 Google visits (75 uniq), 16.3% strict / **23.3% GA4-style bounce**, 43.0% multi-page, 61.6% scrolled >=50%, 43.8s med / 81.4s avg dwell, 8.08 clicks, 1,190ms LCP. Googlebot 48h: 376 hits (86.2% OK).
- **Top engaged sections:** `/crowding` (13.6% bnc, 56.8s med), `/train/*` (23.1% bnc, 69.2% multi-pg, 67.9s med), `/route/*` (16.7% bnc), `/reliability` (63.8s med).
- **Active issues:** 22 human `React #418` hydration hits (8.1% JS error rate); `/` homepage bounces at 60%.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-23 | Raily's GCS bucket (dns-hole-data-landing, project dns-hole, us-central1) is comfortably within Google Cloud Always Free tier on all four di | Backfilled | — | [raily-gcp-gcs-free-tier-usage-audit](studies/2026-12-23-raily-gcp-gcs-free-tier-usage-audit.md) |
| 2026-12-25 | raily.co.uk surged to 53k HTML reqs/24h with 87% blocked by block_same_origin_proxy_scraper. Distributed proxy scrapers from Claro BR, Artne | Backfilled | — | [christmas-day-traffic-ad-revenue-lift-diagnosis](studies/2026-12-25-christmas-day-traffic-ad-revenue-lift-diagnosis.md) |
| 2026-12-23 | raily.co.uk GA4 engagement drop (80.4%→51.5%) is a bot-traffic artifact — GA4 is 60%+ China bot traffic while kktrace real humans grew to 21 | Backfilled | 26e2a926, bbd82d8a | [portfolio-adsense-ga4-anomaly-audit-dec-2026](studies/2026-12-23-portfolio-adsense-ga4-anomaly-audit-dec-2026.md) |
| 2026-12-28 | Raily's crowding-focused V3 rebuild (Dec 18) measurably improved Google organic engagement: verified-human bounce dropped from 36.4% to 16.7 | Backfilled | f0b9a99, 52f9fb8 | [raily-crowding-rebuild-engagement-audit](studies/2026-12-28-raily-crowding-rebuild-engagement-audit.md) |
| 2026-12-26 | Only new standalone site that survived Google's honeymoon cliff. 62,206 impressions, 323 clicks, 23.3% true human bounce, 43% multi-page. Ha | Backfilled | 292c0bdf, a5cdfe22, 52f9fb8, 7f08c1b | [new-sites-vs-established-domain-google-traffic-r](studies/2026-12-26-new-sites-vs-established-domain-google-traffic-r.md) |
| 2026-12-26 | Only new programmatic site rebounding after Dec 9-15 honeymoon cliff (442 -> 1,118 impr/day, 23.3% true human bounce); active React #418 hydration errors (22 hits) and 60% homepage bounce. | Baseline captured; see backlog | — | [search-opportunity-retention](studies/2026-12-26-search-opportunity-retention.md) |

## Failed / Reverted / Do-Not-Repeat
- **Do not trust GA4 bounce (47.5%) over `kktrace` verified humans (23.3%)** — 93% UK traffic defaults `analytics_storage: denied` under Consent Mode v2.
- **Do not blame bot blocks for the Dec 5-15 dip (7,441 -> 442 impr/day)** — Googlebot stayed 86.2% 200 OK; it was Google's post-honeymoon re-evaluation.
- **Vibe-coded standalone sites (insiderarchive, polymonk, kkmeds, kkval) without deep user understanding** — User explicitly stated: 'I completely vibe-coded them, so they are not really a good match.' Without understanding what users are looking for, features don't work regardless of prompt quality. These sites show collapsed traffic post-honeymoon cliff with weak retention.
- **SkinSite /compare numeric pair URLs matching unrelated queries** — Old numeric URLs (/compare/25081/98040) returning 410 Gone were still draining from Google's index, and locale titles said '3D Skin Comparison' with zero mention of 'LoL' or 'League of Legends'. Google classified 'compare skin' as skincare product comparison.
- **KKMET 3D Champion Randomizer blocking roll cadence** — 75–80% of users toggle 3D back to 2D immediately. Randomizer users spam-roll like a slot machine; waiting on WebGL load breaks the cadence. Only 3.0 rolls/user in 3D vs 12.7 in 2D.
- **kkjax.com removing dynamic summoner profiles from sitemap** — Intentionally removed to avoid sitemap bloat, but this left only ~21 locale homepages competing against massive incumbents (op.gg, u.gg, leagueofgraphs), killing Google Search surface entirely (258 impr/28d).
- **GA4 bounce/engagement metrics for raily.co.uk** — ~93% UK traffic triggers Consent Mode v2 analytics_storage=denied, making GA4 overstate bounce (50.0%) and undercount engagement (31.3s vs actual 56.9s median)
- **/route/[slug] performance** — generateMetadata() runs await getRouteProfile(slug, '30d') before streaming starts, then RouteProfileBodySection queries it again — causing 4.2s p75 TTFB / 6.9s p75 LCP
- **Homepage empty state retention** — Dashed 'Your frequent routes will appear here' box provides no value to first-time visitors, contributing to bounce
- **Hard pm2 restart skindb deploys** — Causes 1,200+ 502s/day bursts that hit Googlebot and users; needs graceful/zero-downtime reload instead.
- **block_forged_f529_non_cross_site rule (kktrace/rules.json)** — Blocks legitimate Android Chrome/156 Verizon mobile users (false positives); needs mobile Chrome exemption.
- **thecarpicker.com Cloudflare caching after NUC migration** — Cache hit rate collapsed to 4–6%, driving the -37.4% revenue drop; carpicker_bottom placement viewability fell 42% → 27.5%.
- **GA4 Enhanced Measurement page-change tracking** — Inflates GA4 views on kkmet.com (G-EB78L0M70T) and lolskin.info (G-3KXCRRNPG3) because replaceState filter changes fire as pageviews.
- **Assuming a traffic/revenue increase was caused by Google** — Google organic was actually flat-to-down day-over-day on Christmas Day (-11% to -33% across sites). The lift came from direct/returning visitors, Bing, and embed traffic.
- **Singapore headless bot inflating kkmet.com GA4 users** — kkmet.com is on Cloudflare Workers outside kktrace, so bot traffic registers in GA4 as direct/(none) with 0% engagement, 0-1s duration, 1.0 pv/user — inflating user counts without real value.
- **N/A — no failed approach, but a latent risk was identified.** — If Rail Data Marketplace continuously pushes ~3.5–4+ GiB of crowding files within every 8-day window, sustained storage could approach the 5 GiB-month free tier ceiling.

## Open Questions & Revisit Triggers
- Re-check React #418 human error count after hydration fixes.
- Re-evaluate Dec 25-26 dip separately (Christmas/Boxing Day UK rail shutdown).
