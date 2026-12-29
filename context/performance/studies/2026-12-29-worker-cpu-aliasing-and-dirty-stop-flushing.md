---
date: 2026-12-29
site: raily
subject: performance
status: current
superseded_by: null
bottom_line: "raily-worker's '85.9% sustained CPU' alert was caused by KKOPS pidusage micro-window aliasing (true CPU 3.4%) colliding with raily-worker's 15s flush bursts. Added field-level diffing & per-stop dirty tracking in TrainStateStore/flusher (cutting service_stops writes 93.2%: 15,133 -> 1,027 rows/min and 1s peak burst 68% -> 17%) and moved KKOPS to /proc/<pid>/stat tick deltas."
tags: [performance, cpu, raily-worker, postgres, flusher, pm2]
commits: [15d797f, e4be264]
portfolio_ref: kkops/context/performance/studies/2026-12-29-pm2-pidusage-cpu-aliasing-and-raily-dirty-stop-flushing.md
---
# raily.co.uk — Worker CPU Aliasing & Dirty-Stop Flush Optimization (2026-12-29)

- **Trigger:** KKOPS Critical alert `raily-worker has sustained high CPU over the last 30m: avg 85.9% (now 86%)`.
- **Canonical cross-site study:** `kkops/context/performance/studies/2026-12-29-pm2-pidusage-cpu-aliasing-and-raily-dirty-stop-flushing.md`.
- **Commits:** `raily.co.uk` `15d797f`, KKOPS `e4be264`.

## Raily-Specific Findings & Fixes
1. **No-op Darwin TS flushes:** `TrainStateStore.applyTrainStatus()` previously ran `recomputeServiceMetrics()` and added `svc.rid` to `dirtyRids` on every forecast-only (`et`) Darwin TS message, even though neither `ActiveStopState` nor PostgreSQL stores `et`. Darwin's minute-boundary `:00` forecast burst caused ~540 runs / ~8,200 stops to flush every 60s at `:14.5`, colliding with KKOPS's `:14.7–:15.4` `pm2 jlist` snapshot window.
2. **Full-stop write amplification:** `flushBatchToDb()` upserted every stop (15–30 rows) of every dirty train regardless of which stops actually changed, producing `15,133` `service_stops` updates/min (`16.5M` in 22h) and 540–900 ms CPU bursts.
3. **Fix (`15d797f`):**
   - Diffed stored fields in `applyTrainStatus()`, `formations`, `typicalLoadings`, and completed-run `loadings` before marking dirty; kept active-run `liveLoadingUpdatedAt` refreshes intact so live crowding freshness (`<=30m`) never degrades.
   - Tracked `dirtyStopsByRid: Map<string, Set<number> | "all">` in `TrainStateStore` and added `collectStopRowsForFlush()` in `flusher.ts` so only changed, sanitized, or schedule-replaced stops are upserted (with legacy callers omitting `dirtyStopSeqsByRid` still flushing all stops).
   - Added unit tests in `src/worker/state-store.test.ts` and `src/worker/flusher.test.ts`.

## Before / After Live Verification
- `service_stops` updates/min: **`15,133` → `1,027` (-93.2%)** (`8,214` peak flush → `386–492`).
- `service_runs` flushed per 15s cycle: **`178–546` → `98–326` (-40%)**.
- Peak 1s CPU during 60s flush: **`67.9%–117.9%` → `17.0%`**; KKOPS `/proc/<pid>/stat` live probe reads `cpu: 1.9%`, `avgCpu30m: 3.4%`, `sustainedHighCpu: false`.

## Failed / Reverted / Do-Not-Repeat
- **Never clear `svc.stopsReplaced` before deciding which stops to flush** — capture `replacedRids` before `svc.stopsReplaced = false` in `flushBatchToDb()`, otherwise schedule-replacement stop rows would be skipped.
- **Never suppress `liveLoadingUpdatedAt` updates when live loading repeats the same percentage** — live crowding queries enforce a 30m `LIVE_FRESH_MAX_MS` freshness gate on `live_loading_updated_at`.
