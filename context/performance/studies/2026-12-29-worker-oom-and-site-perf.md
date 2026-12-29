---
date: 2026-12-29
site: raily
subject: performance
status: current
superseded_by: null
bottom_line: "Kept raily-worker 1800M cap; fixed PM2 node_args drop, bounded PPTimetable hydration to [-6h,+6h], partitioned crowding rollups by TOC with singleton Intl formatter, added 3 Postgres partial indexes, and cut /journey (-50%) and /trains (-32%) HTML payloads."
tags: [performance, oom, pm2, postgres, raily-worker]
commits: [00f9c81, 2ca8543]
portfolio_ref: null
---
# raily.co.uk — Worker OOM Spikes & Site Performance Audit (2026-12-29)

- **Scope:** `raily-web`, `raily-worker`, and PostgreSQL `raily` DB on `kkmet-big`.
- **Decision:** Keep `raily-worker` `max_memory_restart` at `1800M` (do not relax); fix root-cause memory spikes, PM2 `node_args` drop, Postgres partial indexes, and web metadata/payload bottlenecks.
- **Commits:** `00f9c81`, `2ca8543`

## Key Root Causes & Fixes
1. **PM2 dropped `node_args`:** `/home/kkmet/ecosystem.config.js` had `script: "/usr/bin/node"` with `node_args: "--max-old-space-size=1280"`, so `/proc/<pid>/cmdline` omitted the flag. Moved into `args` and raised `kill_timeout` to `15000`.
2. **`PPTimetable` hydration spike (`03:35:13Z`, `1,859 MiB`, `SIGKILL`):** Daily ingest hydrated all ~42,487 journeys into `TrainStateStore` (`active` jumped `21,229 -> 43,307`). Added `isJourneyInActiveHydrationWindow()` (`[-6h, +6h]`).
3. **`refreshCrowdingRollups()` heap spike (`05:36:13Z`, `1,802 MiB`, `SIGINT`):** Loaded 624K–711K stops into memory, duplicated `uidMap` into `uidRows`, constructed `new Intl.DateTimeFormat` per row, and defeated `service_stops_loading_date_idx`. Hoisted singleton `UK_DATETIME_FMT`, partitioned rollups by TOC, stream-flushed/deleted `uidMap` entries in 300-row batches, added `shouldAbort`, and created `service_stops_loading_any_date_idx`.
4. **Flusher & `pendingTsByRid`:** Tightened `pendingTsByRid` (`8k` RIDs, `10` events, `25m` TTL), added persistent `RouteIdCache`, throttled `backfillConsistAllocations()` (on consist batches or every `3m`), added `consist_allocations_unlinked_date_idx`, and dropped unused `consist_allocations_date_headcode_idx`. Kept `consist_allocations_pkey` (`scripts/repair-data.ts` uses `consistAllocations.id`).
5. **Web metadata, queries, & payloads:**
   - `/train/[id]`: `generateMetadata()` switched to `getTrainHeaderById(id)`; custom global Maps replaced by `cachedQuery`.
   - `/train-class/[slug]`: Added `getTrainClassMetadataSummary()`, matched `TrainClassBodySkeleton` height for CLS, and created `consist_allocations_class_defects_idx` (`253.702 ms / 76,113 buffers -> 0.051 ms / 2 buffers`).
   - `/crowding/[slug]`: Cached `getCorridorLiveOnlyTrips()` (`ttl=10s`, `swr=20s`) and narrowed `blockMode` `serviceDates`.
   - `/journey` & `/trains`: Skipped duplicate `aggRes` self-join in `loadJourneyLookup()` for `<500` day rows; added `SortableTable` `startTransition` + `initialLimit` (`40` on `/journey`, `30` on `/trains`) and `useDeferredValue` on `/trains`.

## Before / After Live Verification
- `raily-worker`: `cmdline` contains `--max-old-space-size=1280`, `kill_timeout: 15000`, `VmRSS=265 MiB` post-boot (`VmSwap=0`), `darwin`/`consist` heartbeats `healthy`.
- `/train-class/class-377`: `268 ms -> 61 ms` cold (`17 ms` warm).
- `/train-class/class-700`: `72 ms -> 36 ms` cold (`13 ms` warm).
- `/journey?from=PAD&to=RDG`: `1,324 KB -> 666 KB` (-50%), `33 ms` warm.
- `/trains`: `869 KB -> 590 KB` (-32%), `29 ms` warm.
- `/crowding/clapham-junction-to-watford-junction`: `120 ms` cold / `16 ms` warm.
