---
date: 2026-12-19
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Added a snapshot-only 'Busiest trains right now' section to raily.co.uk /stats: up to 6 active crowding-reporting trains in a compact 2-row grid, city-filterable with London default, no live updates (single fetch on load)."
tags: [raily, ux-product, crowding, stats-page, caching, snapshot-ui]
commits: [acf9e90]
conversation_id: 39aac392-b607-43f5-96ae-9ae3ebf20c60
portfolio_ref: null
---
# Raily Stats Page Snapshot Busiest Trains Grid

**Bottom Line:** Added a snapshot-only 'Busiest trains right now' section to raily.co.uk /stats: up to 6 active crowding-reporting trains in a compact 2-row grid, city-filterable with London default, no live updates (single fetch on load).

# Raily Stats Page — Snapshot Busiest Trains Grid

**Commit:** `acf9e90` — *Add snapshot busiest trains section by city on stats page*

## What was built
A snapshot-only **Busiest trains right now** section at the top of `/stats`, showing up to 6 active crowding-reporting trains in a compact 2-row grid (3 columns on desktop), filterable by city with **London** as the default. No live updates — data is fetched once on page load.

## Key architectural decisions

| Decision | Detail |
|---|---|
| Snapshot-only (no SSE/polling) | Reduces server load; acceptable for a secondary stats page |
| Cache policy | 30s fresh / 60s SWR on `getBusiestTrainsNow` |
| Query scope | Active, non-cancelled, non-completed runs from last 30 min with `live_loading_pct IS NOT NULL` |
| Sort order | Highest loading first; per-coach readings prioritized |
| City allowlist | `CROWDING_CITIES` — 15 cities (London default + Brighton, Reading, Cambridge, Oxford, Canterbury, Ashford, Dover, Hastings, Luton, Bedford, Peterborough, Gatwick Airport, Heathrow Airport, Birmingham) |
| Card structure | `<Link><article>…</article></Link>` per Modern Web Guidance; color/border-only hover (no transforms) |

## Files changed
- `src/lib/rail/cities.ts` + `cities.test.ts` — `CROWDING_CITIES`, `resolveCrowdingCity`, memoized `getCityTiplocs`
- `src/lib/queries/busiest-now.ts` — `getBusiestTrainsNow(cityId, limit=6)`
- `src/app/api/commute/busiest-now/route.ts` — new `GET /api/commute/busiest-now?city=...`
- `src/components/BusiestTrainsNowSection.tsx` — compact client section with city `<select>`, snapshot timestamp, clickable cards
- `src/app/stats/page.tsx` + `PageSkeletons.tsx` — wired in parallel with `getNetworkCrowdingStats()`

## Verification
- `npm run typecheck` — passed
- `npm test` — 118/118 passed
- `npm run lint` — 0 errors (1 pre-existing warning in `FeedbackWidget.tsx`)
- `npm run build` — succeeded cleanly

## Timeless Invariants
- Snapshot-only UI sections (no SSE/polling) are a valid pattern for secondary pages where live data isn't essential — reduces server load and client complexity.
- Crowding data is only available for a subset of cities; UI filters must be driven by an explicit allowlist (CROWDING_CITIES) rather than the full city list.
- Compact card grids on secondary pages should reuse the same card structure as the homepage but drop extra context (no live update, fewer fields) to keep the page scannable.

## Failed / Reverted / Do-Not-Repeat
- **N/A — no failed approaches recorded in this conversation.** —
