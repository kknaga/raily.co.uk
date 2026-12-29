---
date: 2026-12-17
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Raily pivoted from a general UK rail site to a crowding-first product. Key discovery: 30k–41k live stop loading readings/weekday were already arriving via Darwin Push Port but being discarded by flusher.ts (wiped to NULL on train completion) and service_stops (single aggregate only). After fixing the pipeline, adding TfL NUMBAT 2025 baselines (84,509 slots, 206 TIPLOCs), and building crowding_stop_rollups, the database reached 8,868 MB with 16.3M rollup rows. The biggest UX lesson: separating live vs. historical mental models into distinct views was the highest-leverage fix, and showing expected-at-arrival crowding (not just live-now) is a genuine differentiator for commuters on long approaches like Heathrow→Southall."
tags: [crowding, data-pipeline, postgres, ux, tfl, darwin-push-port, rdm, numbat]
commits: [b69675a, 8874d31]
conversation_id: 27cf98f0-4549-4fbf-ad10-50c06bf61433
portfolio_ref: null
---
# Raily Crowding Data Pipeline, Storage & UX Architecture

**Bottom Line:** Raily pivoted from a general UK rail site to a crowding-first product. Key discovery: 30k–41k live stop loading readings/weekday were already arriving via Darwin Push Port but being discarded by flusher.ts (wiped to NULL on train completion) and service_stops (single aggregate only). After fixing the pipeline, adding TfL NUMBAT 2025 baselines (84,509 slots, 206 TIPLOCs), and building crowding_stop_rollups, the database reached 8,868 MB with 16.3M rollup rows. The biggest UX lesson: separating live vs. historical mental models into distinct views was the highest-leverage fix, and showing expected-at-arrival crowding (not just live-now) is a genuine differentiator for commuters on long approaches like Heathrow→Southall.

# Raily Crowding Data Pipeline, Storage & UX Architecture

## Bottom Line
Raily pivoted to crowding-first. 30k–41k live stop loading readings/weekday were already arriving but being discarded. After fixing the pipeline and adding TfL NUMBAT 2025 baselines, the DB reached 8,868 MB with 16.3M rollup rows. Separating live vs. historical views was the highest-leverage UX fix.

## Data Sources & Volumes

| Source | Type | Volume | Per-Carriage? |
|--------|------|--------|---------------|
| Darwin Push Port v18 (XR/Elizabeth line) | Live Kafka push | ~43k stop readings/wk | Yes (9 coaches) |
| Darwin Push Port v18 (SE/Southeastern) | Live Kafka push | ~53k stop readings/wk | Yes (4/8/12 coaches) |
| Darwin Push Port v18 (SN/LO/TL/GN/CH/GX) | Live Kafka push | ~55k stop readings/wk | No (whole-train only) |
| TfL Crowding API | Live REST (500 req/min) | 46 TIPLOCs | No (station-level) |
| TfL NUMBAT 2025 | Static S3 files | 84,509 slots, 206 TIPLOCs | No (station-level) |
| RDM GCS (219 files ingested) | Historical CSV/XLSX | EL FLU, Northern, SE, GA, XC, GTR | Varies |

## Database Footprint (post-deploy)

| Table | Rows | Size |
|-------|------|------|
| crowding_stop_rollups | 16,288,985 | 4,185 MB total / 1,947 MB heap |
| station_crowding_profiles | 6.23M+ | 1,284 MB total |
| planned_schedule_stops | — | 1,077 MB |
| service_stops | — | 1,066 MB |
| **Total raily DB** | — | **8,868 MB** |

## Key Architectural Decisions

1. **SeqScan HashAgg for rollup aggregations**: `work_mem=128MB`, `enable_indexscan=off`, `enable_bitmapscan=off` for 4 large aggregations in stats-builder.ts. Normal index paths kept for routes/service_runs/service_stops.
2. **5-hour snapshot freshness guard**: Prevents redundant rebuilds on worker restart.
3. **Saved-rail v2**: localStorage + `raily_commute` cookie for instant SSR with no flash.
4. **URL structure**: `/crowding` hub + `/crowding/[from]-to-[to]` canonical corridors + `/crowding/[slug]/history` sub-routes.

## Performance

| Route | Warm TTFB | Cold TTFB |
|-------|-----------|----------|
| `/` | 0.086s | 0.147s |
| `/crowding` | 0.123s | 4.875s |
| `/crowding/southall-to-london-liverpool-street` | 0.108s | 10.806s |
| `/crowding/southall-to-london-liverpool-street/history` | 0.098s | 5.843s |

Cold TTFB on deep corridor pages is a significant concern (up to 10.8s).

## Negative Knowledge

- **flusher.ts wiped per-carriage data to NULL** on train completion — destroyed all history. Fix: persist to rollup tables.
- **service_stops stored only aggregate loading_pct** — schema didn't account for per-carriage arrays.
- **First UX iteration was terrible** — too much visual noise, abstracted thresholds without exact values, mixed live/historical mental models.
- **7 overlapping day-of-week lines = spaghetti chart** — use small-multiple rows or focus+context.
- **SWR Passenger Loadings (23 files) excluded** via BLOCKED_FILE_RE — review if needed for Southern corridors.

## Action Items
- Monitor cold TTFB on deep corridor pages (up to 10.8s); consider ISR or pre-rendering.
- Review SWR Passenger Loadings exclusion.
- DB at 8,868 MB — monitor growth as more operators feed per-carriage data.
- Consider partitioning crowding_stop_rollups by date for query performance.

## Timeless Invariants
- Separating live vs. historical crowding into distinct views/tabs is the single highest-leverage UX fix for commuter products — they serve fundamentally different mental models (urgency vs. analysis).
- Showing only live-now crowding is misleading for long-approach routes (e.g. Heathrow→Southall); commuters need both live-now AND expected-at-their-station values.
- 7 overlapping day-of-week lines in one chart is a classic spaghetti-chart trap; use small-multiple rows or focus+context instead.
- Always show exact numeric values alongside color bands — never abstract into 4 bands alone.
- Ultra-clean header (logo + theme toggle + 1-click menu) outperforms exposed nav bars for commuter-first products.

## Failed / Reverted / Do-Not-Repeat
- **Original flusher.ts wiped live_loading_coaches and live_loading_pct to NULL on train completion** — Code treated completed trains as needing cleanup, but this destroyed all per-carriage history *(Revisit: Never wipe crowding data on train completion; always persist to rollup tables)*
- **service_stops stored only single aggregate loading_pct** — Schema design didn't account for per-carriage arrays; per-carriage data was available but discarded at every stop *(Revisit: Always store full per-carriage arrays; derive aggregates at query time)*
- **First UX iteration was 'absolutely terrible' — too much visual noise, eyebrows, abstracted thresholds** — Too many competing elements (eyebrows, station typical %, abstracted 4-band colors without exact values); mixed live and historical mental models on same screen *(Revisit: Always separate live vs. historical into distinct views; show exact values; keep header minimal)*
- **7 overlapping day-of-week lines in one chart (spaghetti chart trap)** — Monday–Thursday rush hours overlap creating unreadable tangle, especially in monochrome/minimal palette *(Revisit: Use small-multiple rows or focus+context pattern instead of 7-line overlay)*
- **SWR Passenger Loadings (23 xlsx files) not ingested** — Explicitly excluded by BLOCKED_FILE_RE in import-rdm-crowding.ts *(Revisit: Review if SWR APC data adds value for Southern corridor crowding views)*
