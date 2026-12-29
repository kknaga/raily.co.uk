# raily.co.uk — Performance & Worker Memory

## Current Truth & Invariants
- **`raily-worker` PM2 config:** `script: "/usr/bin/node"` causes PM2 to ignore `node_args`; always put `--max-old-space-size=1280` directly inside `args`. `kill_timeout: 15000`, `max_memory_restart: "1800M"`.
- **Active RAM window:** Daily `PPTimetable` ingest persists all ~42k journeys to Postgres but only hydrates `[-6h, +6h]` (~7.6k–9.1k) into `TrainStateStore`.
- **Crowding rollups:** `refreshCrowdingRollups()` uses a singleton `Intl.DateTimeFormat`, partitions `crowding_stop_rollups` by TOC, and stream-flushes/deletes `uidMap` entries in 300-row batches with `shouldAbort` support.
- **Hot Postgres partial indexes:** `service_stops_loading_any_date_idx`, `consist_allocations_class_defects_idx` (`253.7 ms -> 0.051 ms`), and `consist_allocations_unlinked_date_idx`.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-29 | Do not relax `raily-worker` `1800M` cap; PM2 dropped `node_args`, `PPTimetable` hydrated ~42k journeys, and `refreshCrowdingRollups()` duplicated heap + allocated ~1.3M `Intl.DateTimeFormat`/hr. Fixed worker + added 3 partial indexes + cut `/journey` (-50%) and `/trains` (-32%) HTML payloads. | Shipped & verified live (`VmRSS=265 MiB`, Class 377 defects `253.7 -> 0.051 ms`) | `00f9c81`, `2ca8543` | [worker-oom-and-site-perf](studies/2026-12-29-worker-oom-and-site-perf.md) |

## Failed / Reverted / Do-Not-Repeat
- **Never use `node_args` in PM2 when `script` is `/usr/bin/node`** — PM2 sets `exec_interpreter: "none"` and silently drops `node_args` (put V8 flags in `args`).
- **Never drop `consist_allocations_pkey`** even if `pg_stat_user_indexes.idx_scan = 0` — `scripts/repair-data.ts` reads/updates by `consistAllocations.id`.
- **Do not relax `max_memory_restart` to mask `refreshCrowdingRollups()` or `PPTimetable` spikes** — `service_stops` grows toward 90d retention (~2.5× current 35d).

## Open Questions & Revisit Triggers
- Re-check `raily-worker` `VmHWM` after the next hourly `refreshCrowdingRollups()` and 03:35 UTC `PPTimetable` ingest.
- Monitor real-user `/train-class/[slug]` CLS and `/trains` INP in `kktrace` over the next 7 days.
