---
date: 2026-12-18
site: raily
subject: performance
status: current
superseded_by: null
bottom_line: "Raily's perceived slowness had two independent root causes: (1) NavigationProgress.tsx attached its document click listener in the bubble phase and early-returned on event.defaultPrevented, which skipped every Next.js <Link> click because React's delegated listener calls preventDefault() first — so no loading feedback ever appeared; (2) server-side DB queries on crowding_stop_rollups (16.29M rows) were doing full scans with uncollapsed GROUP BY coach_sum_pct, observed at 2s–13.9s before fixes. Fixes: capture-phase listener, added loading.tsx boundaries, enabled experimental.staleTimes in next.config.ts, wrapped profiles.ts queries in cachedQuery(), removed unused getCorridorCrowdingHistory() calls, lowered SSR limits to 12, and added crowding profile tables (0010 migration). Verified: typecheck/lint pass, 104/104 tests, clean build."
tags: [raily, performance, nextjs, navigation-progress, loading-state, database, crowding, cachedquery]
commits: [76d1e96]
conversation_id: 1a073689-d472-41ce-bdd6-840409b0e669
portfolio_ref: null
---
# Raily Slow Page Loading: NavigationProgress Bug and DB Bottlenecks

**Bottom Line:** Raily's perceived slowness had two independent root causes: (1) NavigationProgress.tsx attached its document click listener in the bubble phase and early-returned on event.defaultPrevented, which skipped every Next.js <Link> click because React's delegated listener calls preventDefault() first — so no loading feedback ever appeared; (2) server-side DB queries on crowding_stop_rollups (16.29M rows) were doing full scans with uncollapsed GROUP BY coach_sum_pct, observed at 2s–13.9s before fixes. Fixes: capture-phase listener, added loading.tsx boundaries, enabled experimental.staleTimes in next.config.ts, wrapped profiles.ts queries in cachedQuery(), removed unused getCorridorCrowdingHistory() calls, lowered SSR limits to 12, and added crowding profile tables (0010 migration). Verified: typecheck/lint pass, 104/104 tests, clean build.

# Raily Slow Page Loading: NavigationProgress Bug and DB Bottlenecks

**Date:** 2026-12-18 | **Commit:** `76d1e96` | **Site:** raily

## Root Causes

### 1. Broken Loading Feedback (Client-Side)
- **NavigationProgress.tsx** attached its document click listener in the **bubble phase** and returned early when `event.defaultPrevented` was true. React's delegated listener calls `preventDefault()` first on every `<Link>` click, so **every Next.js navigation was silently skipped** — no loading indicator ever appeared.
- **No `loading.tsx` boundaries** existed in `src/app/`, so `force-dynamic` routes froze on the previous page until full SSR render completed.
- **`next.config.ts`** omitted `experimental.staleTimes`, leaving dynamic route client cache TTL at `0`.
- **HomeLineRow** in `CommuterHomeDashboard.tsx` initialized `loading` to `false`, flashing "No upcoming departures" before client fetches finished.

### 2. Slow Database Queries (Server-Side)
- `crowding_stop_rollups` (**16.29M rows**) was full-scanned by `getCrowdingHubData()` and queried with uncollapsed `GROUP BY coach_sum_pct` in 4+ functions.
- **Observed query times: 2s–13.9s** before fixes.
- `profiles.ts` did not use `cachedQuery()`, causing `generateMetadata` + page renders to **double-query**.
- `getStationProfile()` ran an unused 30-day `service_stops` query (`recentCalls`).
- `journey/page.tsx` and `route/[slug]/page.tsx` computed `getCorridorCrowdingHistory()` even though `CorridorCrowdingExplorer` **ignored** `initialHistory`.

## Fixes Applied

| Area | Change |
|------|--------|
| NavigationProgress.tsx | Capture-phase listener, removed defaultPrevented skip |
| src/app/ | Added `loading.tsx` boundaries |
| next.config.ts | Enabled `experimental.staleTimes` |
| profiles.ts | Wrapped all 5 functions in `cachedQuery()`, removed unused `recentCalls` |
| crowding.ts | Read `hub_operators`, use profile tables, stabilize `:now:` cache keys, push time filters into CTEs, 4-day window first |
| board.ts | Cached 30-day baselines |
| journey/page.tsx, route/[slug]/page.tsx | Removed unused `getCorridorCrowdingHistory()` calls |
| station/[code]/page.tsx, crowding/[slug]/page.tsx, journey/page.tsx | Lowered initial SSR limit to 12 |
| DB migration | Added `0010_crowding_profile_tables.sql` |
| Tests | Added unit tests for `buildMonthRangeBounds`, `mapHubOperatorSnapshotRows` |

## Verification
- `npm run typecheck`: ✅ passed
- `npm run lint`: ✅ passed (0 errors, 1 pre-existing warning in FeedbackWidget.tsx)
- `npm test`: ✅ 104/104 passed
- `npm run build`: ✅ succeeded

## Deploy Commands (when on home network)
```bash
sudo -u postgres psql -d raily -f /home/kkmet/raily/drizzle/0010_crowding_profile_tables.sql
cd /home/kkmet/raily && npx tsx scripts/build-network-stats.ts
cd /home/kkmet/raily && npm run build
sudo pm2 restart raily-web raily-worker
```

## Negative Knowledge
- **Do not** use bubble-phase document click listeners with `defaultPrevented` checks for Next.js navigation — React's delegated listener always calls `preventDefault()` first.
- **Do not** run uncollapsed `GROUP BY` on high-cardinality columns against 16M+ row tables without proper indexes.
- **Do not** compute data in page components if the consuming component ignores the prop.

## Timeless Invariants
- React's delegated event listener calls preventDefault() on <Link> clicks before the event bubbles to a document-level listener — any document click listener checking event.defaultPrevented will silently skip all Next.js navigation. Use capture phase or check event.target instead.
- Next.js force-dynamic routes freeze on the previous page with no visual feedback unless loading.tsx boundaries exist in src/app/.
- next.config.ts experimental.staleTimes controls dynamic route client cache TTL; omitting it leaves TTL at 0, forcing full SSR on every navigation.
- Large rollup tables (crowding_stop_rollups at 16.29M rows) need targeted indexes and collapsed GROUP BY queries; uncollapsed GROUP BY on high-cardinality columns causes multi-second scans.
- generateMetadata + page render double-querying is avoided by wrapping queries in cachedQuery() — without it, every page load runs the same query twice.
- Initializing a loading state to false in a component that fetches on mount causes a flash of empty-state content (e.g., 'No upcoming departures') before client fetches complete.

## Failed / Reverted / Do-Not-Repeat
- **NavigationProgress.tsx bubble-phase click listener with defaultPrevented early-return** — React's delegated listener calls preventDefault() on <Link> clicks before the event reaches the document bubble-phase listener, so every Next.js navigation was silently skipped *(Revisit: Any Next.js app using a document-level click listener for navigation progress — always use capture phase or avoid defaultPrevented checks)*
- **Uncollapsed GROUP BY coach_sum_pct on crowding_stop_rollups (16.29M rows)** — Full table scan with uncollapsed GROUP BY on a high-cardinality column caused 2s–13.9s query times *(Revisit: Any query touching crowding_stop_rollups — ensure proper indexes and collapsed aggregations)*
- **Computing getCorridorCrowdingHistory() in journey/page.tsx and route/[slug]/page.tsx** — CorridorCrowdingExplorer component ignored the initialHistory prop, so the computation was wasted work on every page load *(Revisit: If CorridorCrowdingExplorer is updated to accept initialHistory, these calls become useful again)*
