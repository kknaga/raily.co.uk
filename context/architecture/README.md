# raily.co.uk — architecture

## Current Truth & Invariants
- Backfilled from historical conversations; verify live code/metrics before assuming invariants are still current.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-22 | Both polymonk-worker and raily-worker crash alerts on 2026-12-22 were caused by Ubuntu unattended-upgrade restarting PostgreSQL (~3.2s downt | Backfilled | b5949f0, b7212d7 | [postgres-unattended-upgrade-worker-crash-root-ca](studies/2026-12-22-postgres-unattended-upgrade-worker-crash-root-ca.md) |
| 2026-12-14 | Earlier-today trains on raily.co.uk showed 'Scheduled' due to two independent causes: (1) the Rail Data Marketplace converted-JSON Darwin Ka | Backfilled | 4cc0c2d | [raily-darwin-kafka-feed-stall-and-past-scheduled](studies/2026-12-14-raily-darwin-kafka-feed-stall-and-past-scheduled.md) |
| 2026-12-19 | Raily now fills empty non-live train pages with calendar-aware historical crowding rendered in muted gray (green = live, gray = historical), | Backfilled | d8dbba6, 1e93577, a50004f | [raily-historical-crowding-fallback-and-city-sele](studies/2026-12-19-raily-historical-crowding-fallback-and-city-sele.md) |
| 2026-12-11 | Raily's GCS timetable ingestion stalled after 2026-12-07 due to a missing service account key file on the production host (192.168.0.162), a | Backfilled | 5b765e6 | [raily-data-quality-audit-gcs-station-splits](studies/2026-12-11-raily-data-quality-audit-gcs-station-splits.md) |
| 2026-12-21 | Per-carriage (formationLoading) data in Darwin is only published by two UK operators: Elizabeth line (XR, 38,344 stops) and Southeastern (SE | Backfilled | — | [raily-darwin-per-carriage-feed-coverage](studies/2026-12-21-raily-darwin-per-carriage-feed-coverage.md) |
| 2026-12-21 | SSE streams stalled after tab/page return because browsers suspend EventSource and half-open sockets survive invisibly. Fix: shared reconnec | Backfilled | bf77609 | [raily-sse-resume-stall-fix-and-refresh-fallback](studies/2026-12-21-raily-sse-resume-stall-fix-and-refresh-fallback.md) |
| 2026-12-23 | Two root causes silently dropped per-carriage crowding data on raily.co.uk: (1) aggregator.ts rollup buckets initialized coach arrays as nul | Backfilled | bcbfae7, dafff33, 5832d3f | [raily-per-carriage-crowding-rollup-fallback-fix](studies/2026-12-23-raily-per-carriage-crowding-rollup-fallback-fix.md) |
| 2026-12-17 | Raily pivoted from a general UK rail site to a crowding-first product. Key discovery: 30k–41k live stop loading readings/weekday were alread | Backfilled | b69675a, 8874d31 | [raily-crowding-data-pipeline-and-ux](studies/2026-12-17-raily-crowding-data-pipeline-and-ux.md) |
| 2026-12-08 | raily migrated to Desktop Server; duplicate web+worker decommissioned; web capped 1G, worker 512M. | Backfilled | 047eca9f, 6bd01c51, 1e811eb377fe, 671e7891 | [kkops-unified-portfolio-ops-control-panel](studies/2026-12-08-kkops-unified-portfolio-ops-control-panel.md) |

## Failed / Reverted / Do-Not-Repeat
- **kkstake-web was repeatedly restarting due to hitting its PM2 max_memory_restart limit (18x in 7 days).** — The cap was set too tight (768M) relative to the app's normal footprint, causing unnecessary restarts that dropped in-flight work.
- **High swap usage (3.6 GiB NUC, 810 MB Desktop) looked like a memory incident but was not.** — Stale paged-out memory from earlier pressure, not active swapping — vmstat showed so=0 and both servers had 4-10 GiB free RAM. Treating it as low RAM would have led to an unnecessary upgrade.
- **Desktop Server apps had no max_memory_restart set (undefined), leaving the 7.1 GiB box unprotected.** — Without caps, a slow memory leak in any Next.js server or worker grows unbounded until the host swaps heavily or the kernel OOM-kills a random process (possibly Postgres).
- **Decommissioning duplicate PM2 apps triggered a flood of PM2 monitoring offline notifications.** — PM2+ (PM2 I/O) agent on both servers kept reporting the deleted apps as offline; the alerts were noise, not real outages.
- **Exposing a 'stop' control in the ops UI was rejected as too disruptive.** — Stopping services from a web panel is too risky for routine ops; only pull-rebase-rebuild-redeploy is safe as a single action.
- **Original flusher.ts wiped live_loading_coaches and live_loading_pct to NULL on train completion** — Code treated completed trains as needing cleanup, but this destroyed all per-carriage history
- **service_stops stored only single aggregate loading_pct** — Schema design didn't account for per-carriage arrays; per-carriage data was available but discarded at every stop
- **First UX iteration was 'absolutely terrible' — too much visual noise, eyebrows, abstracted thresholds** — Too many competing elements (eyebrows, station typical %, abstracted 4-band colors without exact values); mixed live and historical mental models on same screen
- **7 overlapping day-of-week lines in one chart (spaghetti chart trap)** — Monday–Thursday rush hours overlap creating unreadable tangle, especially in monochrome/minimal palette
- **SWR Passenger Loadings (23 xlsx files) not ingested** — Explicitly excluded by BLOCKED_FILE_RE in import-rdm-crowding.ts
- **Rollup buckets initialized coachSumPct/coachSampleCnt/coachHighCnt/coachLists to null/[] on first sample and never re-initialized when valid per-carriage arrays arrived later** — Dec 1–17 samples had coach_loadings=NULL (per-carriage saving only started Dec 17); Dec 18+ samples with full 9-coach arrays were silently dropped because the bucket was already 'initialized' as null
- **computeBlendedHistoricalEstimate returned early on sample_count=1 with no coach data, never reaching scopes with 236+ samples that had per-carriage breakdowns** — Early return condition was sample_count > 0 without checking whether coach arrays were populated
- **Expecting per-carriage data for operators other than XR and SE** — Darwin simply does not publish formationLoading for any other UK operator — SN, LO, TL, CH, GN, GX only send whole-train serviceLoading.
- **Assuming a per-carriage data dropout is a raily bug** — The root cause was an upstream Darwin feed change/outage. Worker uptime and parser code stability should be checked first to rule out local issues.
- **GCS timetable ingestion silently stalled after 2026-12-07** — Service account key file was missing on production host, causing ENOENT poll errors that were not surfaced as alerts.
- **Split-station TIPLOCs created duplicate stations and routes with ugly slugs** — Darwin/NWR split-station TIPLOCs were not unified, and operational timing points were not filtered from service_stops.
- **Expecting historical crowding to appear on SW-operated routes (e.g. london-waterloo-to-exeter-st-davids).** — SW publishes zero loading/crowding rows in Darwin/RDM; no historical source exists to fall back on.
- **Treating empty non-live route pages as a caching bug.** — Root cause was missing operator crowding data, not cache; server git HEAD also lags origin/main due to no SSH key for git fetch.
- **Naive day-of-week historical averaging.** — Holidays (Christmas/Boxing Day), school holidays, Easter, and within-month payday cycles distort normal traffic; must be suppressed or scaled.
- **Rail Data Marketplace converted-JSON topic silently stopped emitting** — Upstream issue on 2026-12-12 02:04 UTC; no alert fired because worker reported 'healthy' at 0 messages
- **resolveDisplayRunStatus() left past 'scheduled' services displaying as 'Scheduled'** — Function only converted stale 'running' services; 'scheduled' was an unhandled state for elapsed runs
- **Worker crash alerts fired as if application bugs, but root cause was infrastructure (unattended PostgreSQL restart)** — No retry logic for transient DB connection errors meant workers treated 57P03 as fatal
- **PM2 auto-restart silently recovered workers, masking the infrastructure root cause** — PM2 restarts on any exit without distinguishing transient vs permanent failures

## Open Questions & Revisit Triggers
- None recorded yet.
