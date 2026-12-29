# raily.co.uk — Performance & Worker Memory

## Current Truth & Invariants
- **`raily-worker` PM2 config:** `script: "/usr/bin/node"` causes PM2 to ignore `node_args`; always put `--max-old-space-size=1280` directly inside `args`. `kill_timeout: 15000`, `max_memory_restart: "1800M"`.
- **Active RAM window:** Daily `PPTimetable` ingest persists all ~42k journeys to Postgres but only hydrates `[-6h, +6h]` (~7.6k–9.1k) into `TrainStateStore`.
- **Crowding rollups:** `refreshCrowdingRollups()` uses a singleton `Intl.DateTimeFormat`, partitions `crowding_stop_rollups` by TOC, and stream-flushes/deletes `uidMap` entries in 300-row batches with `shouldAbort` support.
- **Hot Postgres partial indexes:** `service_stops_loading_any_date_idx`, `consist_allocations_class_defects_idx` (`253.7 ms -> 0.051 ms`), and `consist_allocations_unlinked_date_idx`.
- **Dirty-stop flushing:** `TrainStateStore` diffs Darwin TS/formation/loading updates before marking dirty and tracks per-RID `dirtyStopSeqs` so `flushBatchToDb()` upserts only mutated/sanitized/replaced stops (`service_stops` writes `-93.2%`, `15,133 -> 1,027 rows/min`).

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-18 | raily-worker's 1.95 GB RSS / CPU saturation / constant Kafka rebalances traced to refreshCrowdingRollups() pulling a full month + 90 days of | Backfilled | 8e15a77, bf5d85b, d628b5a, a50004f | [raily-worker-memory-leak-kafka-rebalance-root-ca](studies/2026-12-18-raily-worker-memory-leak-kafka-rebalance-root-ca.md) |
| 2026-12-18 | Raily's perceived slowness had two independent root causes: (1) NavigationProgress.tsx attached its document click listener in the bubble ph | Backfilled | 76d1e96 | [raily-slow-page-loading-db-bottlenecks](studies/2026-12-18-raily-slow-page-loading-db-bottlenecks.md) |
| 2026-12-22 | 5xx 4→0; 56 #418 hydration beacons in 13h (6 in last 2h); raily-worker TimeoutNegativeWarning from past timestamp in setTimeout. | Backfilled | b0979715, 0e8edcfa6dc6, e110cb52, ca1e444f9bdd | [skindb-portfolio-posture-and-prompting-meta-audi](studies/2026-12-22-skindb-portfolio-posture-and-prompting-meta-audi.md) |
| 2026-12-29 | Do not relax `raily-worker` `1800M` cap; PM2 dropped `node_args`, `PPTimetable` hydrated ~42k journeys, and `refreshCrowdingRollups()` duplicated heap + allocated ~1.3M `Intl.DateTimeFormat`/hr. Fixed worker + added 3 partial indexes + cut `/journey` (-50%) and `/trains` (-32%) HTML payloads. | Shipped & verified live (`VmRSS=265 MiB`, Class 377 defects `253.7 -> 0.051 ms`) | `00f9c81`, `2ca8543` | [worker-oom-and-site-perf](studies/2026-12-29-worker-oom-and-site-perf.md) |
| 2026-12-29 | `raily-worker` '85.9% sustained CPU' alert was KKOPS `pidusage` micro-window aliasing (true CPU 3.4%) colliding with 15s full-stop flushes. Added field diffing + dirty-stop tracking in `raily-worker` (`service_stops` writes `-93.2%`) and moved KKOPS to `/proc/<pid>/stat` tick deltas. | Shipped & verified live (`15,133 -> 1,027 stops/min`, peak flush `68% -> 17%`, KKOPS `avgCpu30m=3.4%`) | `15d797f`, `e4be264` | [worker-cpu-aliasing-and-dirty-stop-flushing](studies/2026-12-29-worker-cpu-aliasing-and-dirty-stop-flushing.md) |

## Failed / Reverted / Do-Not-Repeat
- **Never use `node_args` in PM2 when `script` is `/usr/bin/node`** — PM2 sets `exec_interpreter: "none"` and silently drops `node_args` (put V8 flags in `args`).
- **Never drop `consist_allocations_pkey`** even if `pg_stat_user_indexes.idx_scan = 0` — `scripts/repair-data.ts` reads/updates by `consistAllocations.id`.
- **Do not relax `max_memory_restart` to mask `refreshCrowdingRollups()` or `PPTimetable` spikes** — `service_stops` grows toward 90d retention (~2.5× current 35d).
- **Never mark `TrainStateStore` dirty on forecast-only (`et`) Darwin TS updates or re-upsert unchanged stops** — `service_stops` does not store `et`, and full-stop rewrites create 15k+ rows/min write amplification and 540–900 ms CPU bursts.
- **skindb NUC build OOM-killed repeatedly** — Missing /*turbopackIgnore: true*/ on CACHE_ROOT and AUDIO_CACHE_ROOT made Turbopack trace the 11GB / 36k-file data/lol3d-cache directory.
- **kkrev 16 HTTP 500s on /vehicles/... pages (up from 2)** — DYNAMIC_SERVER_USAGE thrown during Server Component render.
- **React #418 hydration mismatches persist on sibling sites** — toLocaleString() without fixed locale; raily 56, insiderarchive 30, kkjax 15, skindb 10 beacons in 13h.
- **skindb /logo.webp image errors (945 beacons) despite origin returning 200 OK** — Unknown — possibly Service Worker / Cloudflare / adblock / broken image tag.
- **NavigationProgress.tsx bubble-phase click listener with defaultPrevented early-return** — React's delegated listener calls preventDefault() on <Link> clicks before the event reaches the document bubble-phase listener, so every Next.js navigation was silently skipped
- **Uncollapsed GROUP BY coach_sum_pct on crowding_stop_rollups (16.29M rows)** — Full table scan with uncollapsed GROUP BY on a high-cardinality column caused 2s–13.9s query times
- **Computing getCorridorCrowdingHistory() in journey/page.tsx and route/[slug]/page.tsx** — CorridorCrowdingExplorer component ignored the initialHistory prop, so the computation was wasted work on every page load
- **PM2 memory/CPU metrics reading 31.8 MB / 0% while worker was actually at 1.95 GB / 100% CPU** — PM2 was monitoring the tsx wrapper PID, not the child Node process
- **max_memory_restart 1G caused restart loops at 07:02:44 and 07:06:14** — legitimate hourly 90-day crowding aggregation peaked at 1,085–1,117 MB, only 11–44 MB over the 1,073 MB limit
- **publishesLoading operator flags were wrong** — GW/LMR/SWR marked publishesLoading:true have 0 rows in service_stops/crowding_stop_rollups, while NT (8.36M), LE (1.82M), XC (1.01M) marked false have millions of historical crowding samples
- **Next.js streaming loading.tsx before notFound() returns HTTP 200 for missing routes (soft-404)** — streaming shell commits 200 before the notFound() boundary renders
- **Heavy SSR payloads left unfixed** — /reliability is 1.44 MB HTML (2.76s TTFB), /trains 862 KB (0.85s), crowding history page 2.31s — noted but not in fix plan

## Open Questions & Revisit Triggers
- Re-check `raily-worker` `VmHWM` after the next hourly `refreshCrowdingRollups()` and 03:35 UTC `PPTimetable` ingest.
- Monitor real-user `/train-class/[slug]` CLS and `/trains` INP in `kktrace` over the next 7 days.
