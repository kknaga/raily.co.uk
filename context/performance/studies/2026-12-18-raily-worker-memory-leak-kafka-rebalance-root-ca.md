---
date: 2026-12-18
site: raily
subject: performance
status: current
superseded_by: null
bottom_line: "raily-worker's 1.95 GB RSS / CPU saturation / constant Kafka rebalances traced to refreshCrowdingRollups() pulling a full month + 90 days of service_stops into Node heap in single synchronous queries every 5 min, spiking past PM2's 1G max_memory_restart. Fixed by chunking the query, tightening startup hydration (44k→9k runs), per-TOC partitioning of the 90-day crowding uidMap, and raising max_memory_restart to 1500M — worker settled at ~306–364 MB / 0% CPU / 0 restarts / 0 Kafka errors."
tags: [raily, performance, memory-leak, kafka, pm2, node-heap, postgres, audit]
commits: [8e15a77, bf5d85b, d628b5a, a50004f, 3d36b9d]
conversation_id: b401afd9-8ca2-44f5-8f0f-61e378423a8c
portfolio_ref: null
---
# Raily Worker Memory Leak Root Cause and Kafka Rebalance Fix

**Bottom Line:** raily-worker's 1.95 GB RSS / CPU saturation / constant Kafka rebalances traced to refreshCrowdingRollups() pulling a full month + 90 days of service_stops into Node heap in single synchronous queries every 5 min, spiking past PM2's 1G max_memory_restart. Fixed by chunking the query, tightening startup hydration (44k→9k runs), per-TOC partitioning of the 90-day crowding uidMap, and raising max_memory_restart to 1500M — worker settled at ~306–364 MB / 0% CPU / 0 restarts / 0 Kafka errors.

# Raily Worker Memory Leak / Kafka Rebalance Root Cause

**Bottom line:** raily-worker's 1.95 GB RSS, CPU saturation, and constant Kafka group rebalances were caused by `refreshCrowdingRollups()` pulling a full month + 90 days of `service_stops` into Node heap in single synchronous queries every 5 min, spiking past PM2's `max_memory_restart: 1G`. Fixed via query chunking, tighter startup hydration, per-TOC partitioning, and raising the limit to 1500M.

## Root Cause Chain
1. **PM2 hid the leak** — monitoring the `tsx` wrapper PID (31.8 MB) instead of the real child Node process (1.95 GB).
2. **`refreshCrowdingRollups()`** ran at t=20s + every 5 min, single synchronous full-month + 90-day `service_stops` pull → 1.2–1.95 GB spikes, 100% CPU, restarts under 1G.
3. **Second-order:** hourly `doCrowdingAggregate()` at t=180s pushed RSS to 1,085–1,117 MB — just 11–44 MB over the 1,073 MB (1G) limit → PM2 killed at 07:02:44 / 07:06:14.

## Fixes (commits)
| Commit | Change |
|---|---|
| `d628b5a` | Core audit fixes: worker monitoring/eviction/Kafka timeouts, through-train actualDeparture, stuck-running finalization, outage-day filtering, TIPLOC filtering, publishesLoading + Paddington crowding fallback, early-arrival guard |
| `8e15a77` | Tightened startup hydration in `flusher.ts` (44k → ~9k runs; chunk service_stops by RID) |
| `bf5d85b` | Decoupled + chunked `refreshCrowdingRollups` (`index.ts`, `aggregator.ts`) |
| `3d36b9d` | Per-TOC partitioning of 90-day crowding_uid_profiles + `max_memory_restart` 1G → 1500M |

Also: `ecosystem.config.cjs` runs `node --import tsx src/worker/index.ts` directly (uid/gid 1000, user kkmet, pm2 save); `evictStale()` 4h/36h → 90m/12h; Kafka sessionTimeout 60s / heartbeat 5s.

## Live Verification (post-deploy)
- raily-worker: ~306–364 MB steady, 1.2 GB during concurrent NWR timetable ingest + crowding rollup; **0 restarts, 0% CPU, 0 Kafka coordinator/rebalance errors**.
- `activeInMemory` 30,328 → 9,294; darwin healthy (6,002 msgs), consist healthy (61 msgs), database connected.
- PostgreSQL cleanups: 1,513 stuck `running` rows finalized, 13 non-passenger routes deleted, 1 `-66m` outlier nulled.

## Data Audit (healthy-day accuracy confirmed)
- All 28 probed pages/APIs HTTP 200; live train RIDs matched TfL Elizabeth line platforms/schedules/9-car formations.
- Crowding matched TfL Live API (Waterloo 19% DB vs 0.1858 TfL; Paddington 7% vs 0.0642).
- KPIs: On-Time 53–59%, Within 3m 70–77%, PPM 80–86%, Cancellations 4.6–5.3% — aligned with ORR benchmarks.
- Consist coverage 96–100% across 27/29 TOCs (LO 0.2%, CS 0.0% lack NR Consist XML).
- DB ~8.5 GB: crowding_stop_rollups 4.19 GB/16.4M rows, station_crowding_profiles 1.40 GB/6.4M, service_stops 1.15 GB; disk 19% used (176 GB free).

## Negative Knowledge / Left Unfixed
- `publishesLoading` flags wrong: GW/LMR/SWR marked true have 0 rows; NT (8.36M)/LE (1.82M)/XC (1.01M) marked false have millions of historical crowding samples → split into `publishesLiveLoading` vs `hasHistoricalCrowding`.
- Next.js streaming `loading.tsx` before `notFound()` yields soft-404 (HTTP 200) on missing `/route/*`.
- Heavy SSR payloads: `/reliability` 1.44 MB HTML (2.76s TTFB), `/trains` 862 KB (0.85s), crowding history 2.31s.
- `robots.txt` trailing `\r` on `User-Agent: AhrefsBot` line.
- Server `/home/kkmet/raily` had rebased history (`a50004f`) + no GitHub SSH key → 15 files synced via rsync.

## Durable Lessons
- PM2 metrics on a tsx wrapper are misleading; run the real node process under PM2.
- Never set `max_memory_restart` below a legitimate periodic workload's peak RSS.
- Chunk large fact-table reads by key and yield between chunks; partition in-memory aggregation maps by a natural key and free each partition.

## Timeless Invariants
- PM2 monitoring a tsx wrapper PID reports the wrapper's tiny RSS (31.8 MB), not the real child Node process — always run the actual node process under PM2 (node --import tsx ...) so memory/CPU/restart metrics are truthful.
- A max_memory_restart threshold set below a legitimate periodic workload's peak RSS causes silent restart loops that look like a leak; measure the real peak before setting the limit.
- Loading a full month + 90 days of a large fact table into a single synchronous Node query is a heap/CPU spike generator; chunk by key and yield (setImmediate) between chunks.
- In-memory aggregation maps (uidMap) scale with cardinality; partition by a natural key (per-TOC) and free each partition before the next to bound peak RSS.

## Failed / Reverted / Do-Not-Repeat
- **PM2 memory/CPU metrics reading 31.8 MB / 0% while worker was actually at 1.95 GB / 100% CPU** — PM2 was monitoring the tsx wrapper PID, not the child Node process *(Revisit: any PM2-managed tsx/tsx-loader process)*
- **max_memory_restart 1G caused restart loops at 07:02:44 and 07:06:14** — legitimate hourly 90-day crowding aggregation peaked at 1,085–1,117 MB, only 11–44 MB over the 1,073 MB limit *(Revisit: setting memory restart thresholds without measuring real periodic-workload peak)*
- **publishesLoading operator flags were wrong** — GW/LMR/SWR marked publishesLoading:true have 0 rows in service_stops/crowding_stop_rollups, while NT (8.36M), LE (1.82M), XC (1.01M) marked false have millions of historical crowding samples *(Revisit: split into publishesLiveLoading (8 active Darwin TOCs) vs hasHistoricalCrowding)*
- **Next.js streaming loading.tsx before notFound() returns HTTP 200 for missing routes (soft-404)** — streaming shell commits 200 before the notFound() boundary renders *(Revisit: SEO/indexing of /route/* not-found pages — left unchanged)*
- **Heavy SSR payloads left unfixed** — /reliability is 1.44 MB HTML (2.76s TTFB), /trains 862 KB (0.85s), crowding history page 2.31s — noted but not in fix plan *(Revisit: CWV/LCP work on /reliability and /trains)*
- **robots.txt trailing \r on 'User-Agent: AhrefsBot' line left unfixed** — not part of the fix plan *(Revisit: any robots.txt cleanup pass)*
