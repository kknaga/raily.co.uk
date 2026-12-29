---
date: 2026-12-18
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's home screen was redesigned around exact-trip bookmarking and a strictly live-only view (per-carriage diagram, no single aggregate crowding %), backed by a frugal SSE stream that emits zero timers when no watchers are connected and gates 15s ticks on heartbeat + snapshot-hash diffs. The /stats page dropped confusing coach-spread and 4-station drop-off metrics in favour of news-style league tables. All 111 tests pass on a clean Next.js 16.4.6 production build (commit 3a5fbdd)."
tags: [raily, ux-product, sse, live-data, nextjs, crowding, localstorage, intersection-observer]
commits: [3a5fbdd]
conversation_id: 21815520-572d-4a6a-bf3a-99d0bc95d4e9
portfolio_ref: null
---
# Raily Live-Only Trip UX Overhaul With Frugal SSE

**Bottom Line:** Raily's home screen was redesigned around exact-trip bookmarking and a strictly live-only view (per-carriage diagram, no single aggregate crowding %), backed by a frugal SSE stream that emits zero timers when no watchers are connected and gates 15s ticks on heartbeat + snapshot-hash diffs. The /stats page dropped confusing coach-spread and 4-station drop-off metrics in favour of news-style league tables. All 111 tests pass on a clean Next.js 16.4.6 production build (commit 3a5fbdd).

# Raily Live-Only Trip UX Overhaul With Frugal SSE

**Scope:** raily · **Commit:** `3a5fbdd` · **Stack:** Next.js 16.4.6

## Bottom line
Home screen rebuilt around exact-trip bookmarking and a strictly live-only view (per-carriage diagram, no aggregate crowding %), backed by a frugal SSE stream that runs zero timers when no watchers are connected and gates 15s ticks on heartbeat + snapshot-hash diffs. `/stats` dropped derived spread/drop-off metrics for news-style league tables. 111/111 tests pass, clean production build.

## Architecture
| Concern | Implementation |
|---|---|
| Saved trips | `localStorage` key `raily:saved-trips:v1`, mirrored to `raily_trips` cookie for SSR hydration |
| Live push | SSE at `/api/live/stream`, `gzip: false` + `no-transform` |
| Tick gating | 15s tick gated by `worker_heartbeats.last_flush_at` + snapshot hash diff |
| Backpressure | Auto-pause on hidden tab, offline, offscreen (`IntersectionObserver` + `contentvisibilityautostatechange`) |
| Live card | Per-carriage 4-band fill; quietest-coach marker only when spread >= 10%; else unified whole-train bar |
| Status | Explicit `Scheduled` / `Running` / `Cancelled` / `Part-cancelled` / `Completed` / `Not running` when telemetry absent |

## Page-level changes
- **`/`** — live-only saved-trip cards, live train location, relative `Updated ... ago` footer.
- **`/train/[id]`** — live status plus historical crowding per day and per time; carriages section retained.
- **`/station/[code]`** — station-only crowding: time-of-day, day-of-week (Mon–Sun summary + 1-click weekday pills), monthly seasonality. **No carriage data.**
- **`/stats`** — removed coach-spread and 4-station drop-off; added top 10 most overcrowded trains, crunch-hour vs off-peak gap, Tue–Thu TWaT commuter gap, Sunday vs weekday cancellation gap, 30-day operator reliability + short-forming league table, most disrupted major hubs (>= 100 trains/day).

## Verification
- `npm run typecheck`: 0 errors
- `npm test`: 111/111 passing (new tests in `saved-rail.test.ts`, `live-trips.test.ts`, `stats.test.ts`)
- `npm run lint`: 0 errors, 1 pre-existing warning (`FeedbackWidget.tsx`)
- `npm run build`: clean Next.js 16.4.6 production build

## Negative knowledge
1. **Single overall crowding %** — hides which coach to board; replaced by per-carriage bands.
2. **Coach-spread / 4-station drop-off on /stats** — not actionable; removed.
3. **Compressed SSE** — gzip/transform buffers the stream; must disable.
4. **Carriage data on station pages** — misleading; station crowding is not per-coach.

## Timeless invariants
- Live views show only live data with an explicit staleness footer and explicit status when telemetry is absent.
- SSE must be frugal: zero timers when unwatched, emit only on real change.
- Client-persisted state should be mirrored to a cookie so SSR can hydrate without a flash.
- Aggregate stats pages should expose comparative headline metrics, not derived spread metrics.

## Timeless Invariants
- Live views should show only live data with an explicit 'Updated ... ago' footer and an explicit status bar (Scheduled / Running / Cancelled / Part-cancelled / Completed / Not running) when telemetry is absent — never silently render stale numbers as if live.
- Per-carriage crowding should use a 4-band fill diagram with a quietest-coach marker only when the spread across coaches is >= 10%; below that threshold a unified whole-train bar is the honest representation.
- Server-sent-event streams must be frugal: zero timers when zero watchers are connected, ticks gated by a server-side heartbeat timestamp and a snapshot hash diff so nothing is pushed unless something actually changed.
- Client streams should auto-pause on hidden tabs, offline state, and offscreen boards (IntersectionObserver + contentvisibilityautostatechange) — visibility is the cheapest backpressure signal available.
- Client-side saved state should be persisted in localStorage AND mirrored to a cookie so the server route can SSR-hydrate the same state on first paint, avoiding a hydration flash.
- Aggregate stats pages should expose comparative, headline-style metrics (top-N most overcrowded, crunch-hour vs off-peak gap, day-of-week gaps, operator reliability league table) rather than derived spread/drop-off metrics that users cannot act on.

## Failed / Reverted / Do-Not-Repeat
- **A single overall crowding percentage on the live home view** — It hides the actionable signal — which coach to board. Replaced by a per-carriage 4-band diagram, falling back to a unified whole-train bar only when the coach spread is < 10%. *(Revisit: Only if per-carriage telemetry becomes unavailable for a large share of services.)*
- **Derived coach-spread and 4-station drop-off metrics on the /stats page** — Users could not act on them; they read as noise next to headline comparisons. Removed in favour of top-N overcrowded trains, crunch-hour vs off-peak gap, day-of-week gaps, and operator reliability league tables. *(Revisit: If a downstream consumer (API or partner) depends on the removed fields.)*
- **Compressed / transformed SSE responses** — gzip and intermediate transforms buffer the event stream, defeating incremental push. Must set gzip: false and no-transform. *(Revisit: Never for text/event-stream routes.)*
- **Carriage data on station pages** — Station crowding is not per-coach; showing carriages there is misleading. Station view is deliberately time-of-day / day-of-week / seasonality only. *(Revisit: If per-coach boarding-at-station telemetry becomes available.)*
