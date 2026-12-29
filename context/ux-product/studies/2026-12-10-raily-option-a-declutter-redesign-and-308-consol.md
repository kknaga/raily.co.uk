---
date: 2026-12-10
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "raily.co.uk's homepage stacked 9 sections and 3 search bars behind a 9-link nav, and GA4 showed the symptom: `/` averaged 11s per visit while `/journey` averaged 185s and `/route/...` pages 90-288s. Users wanted to look up their own train, not browse national PPM leaderboards. The Option A redesign cut nav 9 links -> 4 (Departures, Delay Repay, Reliability, Trains) and homepage 9 sections/3 search bars -> 3 focused blocks, keeping the existing palette/type (Source Serif 4, IBM Plex Sans/Mono) and stripping all `.editorial-kicker` eyebrow labels and promotional copy. Consolidated legacy crawled routes were moved to permanent HTTP 308 (not 307) with query params preserved, and Cloudflare zone cache purged."
tags: [raily, ux-product, seo, redirects, 308, ga4, nextjs, pm2]
commits: [b8f81ed285ca, c786dd8, f259038]
conversation_id: 321df311-1478-45a2-b252-930a8db43183
portfolio_ref: null
---
# Raily Option A declutter redesign and 308 route consolidation

**Bottom Line:** raily.co.uk's homepage stacked 9 sections and 3 search bars behind a 9-link nav, and GA4 showed the symptom: `/` averaged 11s per visit while `/journey` averaged 185s and `/route/...` pages 90-288s. Users wanted to look up their own train, not browse national PPM leaderboards. The Option A redesign cut nav 9 links -> 4 (Departures, Delay Repay, Reliability, Trains) and homepage 9 sections/3 search bars -> 3 focused blocks, keeping the existing palette/type (Source Serif 4, IBM Plex Sans/Mono) and stripping all `.editorial-kicker` eyebrow labels and promotional copy. Consolidated legacy crawled routes were moved to permanent HTTP 308 (not 307) with query params preserved, and Cloudflare zone cache purged.

# Raily Option A Declutter Redesign + 308 Route Consolidation

**Scope:** raily.co.uk (Next.js on 192.168.0.162, PM2 `raily-web` / `raily-worker`, PostgreSQL, Cloudflare)
**Commits:** `c786dd8` (redesign, 46 files), `f259038` (308 upgrade)

## Diagnosis (data-backed)

| Signal | Value |
| :--- | :--- |
| GA4 dwell on `/` | ~11s (instant bounce) |
| GA4 dwell on `/journey` | ~185s |
| GA4 dwell on `/route/...` | 90-288s |
| Top-level nav items | 9 (`/journey` missing from desktop bar, `/punctuality` duplicated in mobile drawer) |
| Homepage sections / search bars | 9 sections, 3 search bars |

Conclusion: the front door was answering the wrong question. Users want *their* train, not national PPM leaderboards.

## Data asset coverage (last 7 days, 122,997 service runs)

| Asset | Coverage | Where it lived |
| :--- | :--- | :--- |
| Platforms (Darwin) | 99.8% (22,161/22,215 on Dec 8) | buried in sub-tables, never predicted ahead |
| Carriage count (Consist) | 89.4% (109,908) | secondary text, never compared to usual length |
| Train class + unit IDs | 86.6% (106,509) | hidden in `<TechnicalDetails>` |
| Exact seat counts | 81.6% | unused |

GSC long-tail already showed rolling-stock demand: `class 376`, `139 train`, `150 train`, `158 train`.

## Changes shipped (Option A)

- Nav 9 -> 4 links: Departures, Delay Repay, Reliability, Trains; `aria-current="page"` underline; announcement bar removed.
- All `.editorial-kicker` eyebrows and promotional copy removed (`grep` = 0 matches); objective, low-text, scientific tone retained; palette/type unchanged (Source Serif 4, IBM Plex Sans/Mono).
- `intelligence.ts`: `classifyFormationDelta` (30-day UID median, `samples >= 3`), `computeDelayRepayEstimate` (DR15/DR30/DR60, single/return %, GBP), `buildClaimSummaryText`.
- `board.ts`: `getStationBoard` (planned_schedules fallback + consist_allocations enrichment), `getUidEnrichmentMap` (30-day UID PPM, mean delay, median carriages, platform for CIS-suppressed stations), `getShortFormedServices`.
- `journey.ts`: `JourneyServiceRow` += usualCarriages, formationDelta, uidPpmPct, uidAvgDelayMin, uidEvaluatedRuns, depPlatformSource.
- `profiles.ts`: graceful empty station fallback when local DB offline.

## Verification

- typecheck 0 errors; tests 82/82 (3 new); lint 0 errors (1 pre-existing warning in untouched `FeedbackWidget.tsx`); build clean.
- Live 200 + `editorial-kicker=0` on `/`, `/station/EUS`, `/station/BHM`, `/journey?from=PAD&to=RDG`, `/delay-repay`, `/reliability`, `/trains`.

## Route consolidation -> permanent 308

| Old crawled route | Status | Target | Params preserved |
| :--- | :--- | :--- | :--- |
| `/delays` | 308 | `/reliability?tab=routes` | window |
| `/cancellations` | 308 | `/reliability?tab=routes&sort=cancellations` | window |
| `/punctuality` | 308 | `/reliability?tab=operators` | window |
| `/operators` | 308 | `/reliability?tab=operators` | window |
| `/stations` | 308 | `/reliability?tab=stations` | window, q |
| `/journeys` | 308 | `/reliability?tab=routes&sort=duration` | window |
| `/crowding` | 308 | `/trains` | - |

Redirect targets kept indexable (`/reliability?tab=routes` = 0 noindex tags); Cloudflare zone cache purged after the status change.

## Open issues / negative knowledge

1. **Darwin Kafka: 0 messages processed.** Heartbeats reported `healthy` with 0 errors while `service_runs` had no Darwin updates since 2026-12-09 07:43 UTC. Likely upstream RDM subscription/producer pause or consumer-group offset. Boards fall back to `planned_schedules` + `consist_allocations`. **Lesson: heartbeat health != data flow; check `messages_processed` and last ingest timestamp.**
2. **GCS timetable poller broken:** `/home/kkmet/.config/raily/dns-hole-b8f81ed285ca.json` missing on 192.168.0.162 (ENOENT in `raily-worker-error.log`), so nightly NWR/Darwin snapshot updates are skipped.
3. **307 first, 308 later:** temporary redirects were shipped for already-indexed URLs and had to be reworked to `permanentRedirect`. Go straight to 308 for consolidation.
4. **Three competing search bars** on the homepage were the root cause of the 11s dwell; one universal entry point per page is the rule.

## Timeless Invariants
- Engagement time per route is a fast triage signal for information overload: a near-zero dwell homepage next to high-dwell deep pages means the front door is answering the wrong question.
- When consolidating already-crawled routes, use permanent 308 (not temporary 307) and preserve query params, so equity transfers and crawlers don't log them as errors.
- Redirect targets must stay indexable (no noindex) or the consolidation silently destroys the ranking the old URLs held.
- Purge the CDN/edge cache after changing redirect status codes, otherwise verification reads stale 307s.

## Failed / Reverted / Do-Not-Repeat
- **Darwin Kafka stream produced 0 messages after worker restart** — Upstream RDM subscription/producer pause or consumer group offset issue; heartbeats reported `healthy` with 0 errors while `service_runs` had no Darwin updates since 2026-12-09 07:43 UTC. *(Revisit: Healthy heartbeats with 0 errors do NOT prove data is flowing - check messages_processed and last service_runs timestamp, not just heartbeat status.)*
- **GCS timetable landing poller skipped nightly NWR/Darwin snapshot updates** — Credential file `/home/kkmet/.config/raily/dns-hole-b8f81ed285ca.json` does not exist on 192.168.0.162 (ENOENT in raily-worker-error.log). *(Revisit: Provision the GCS key on the server or disable the poller; error log is the only signal.)*
- **Temporary 307 redirects were shipped first for consolidated routes** — 307 signals temporariness to crawlers and does not consolidate link equity; had to be reworked to permanentRedirect (308) in f259038. *(Revisit: Any route consolidation of already-indexed URLs should go straight to 308.)*
- **Too many competing search entry points on the homepage** — Three search bars (Check a Journey, Check a Station, generic SearchBar) plus 9 nav items produced an 11s dwell / instant bounce. *(Revisit: One universal search entry point per page, above the fold.)*
