---
date: 2026-12-11
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Raily's GCS timetable ingestion stalled after 2026-12-07 due to a missing service account key file on the production host (192.168.0.162), and Darwin/NWR split-station TIPLOCs were creating duplicate stations, routes, and leaking operational timing points into service_stops. Both issues were fixed in commit 5b765e6, deployed, and verified with a full db:repair pass that cleaned hundreds of thousands of rows."
tags: [raily, data-quality, gcs-ingestion, tiploc, station-splits, db-repair, production-deploy]
commits: [5b765e6]
conversation_id: e98e7547-f5a7-4331-be9a-66f24b1965fc
portfolio_ref: null
---
# Raily Data Quality Audit: GCS Ingestion Stall and Station Split Fixes

**Bottom Line:** Raily's GCS timetable ingestion stalled after 2026-12-07 due to a missing service account key file on the production host (192.168.0.162), and Darwin/NWR split-station TIPLOCs were creating duplicate stations, routes, and leaking operational timing points into service_stops. Both issues were fixed in commit 5b765e6, deployed, and verified with a full db:repair pass that cleaned hundreds of thousands of rows.

# Raily Data Quality Audit: GCS Ingestion Stall and Station Split Fixes

**Date:** 2026-12-11 | **Commit:** `5b765e6` | **Host:** `192.168.0.162`

## Root Causes

1. **GCS ingestion stalled after 2026-12-07** — Service account key file (`dns-hole-b8f81ed285ca.json`) was missing on production, causing silent `ENOENT` poll errors. Restoring the key (chmod 600) immediately resumed ingestion of 43,170 passenger journeys.
2. **Split-station TIPLOCs** — 17 Darwin/NWR split TIPLOCs (WDON, STFORDI, EBSFLTI, ASHFKI, MORFNL, LVRPLSL, etc.) created duplicate stations/routes. WDON resolved as `"South West"` with `crs: null`. Operational timing points (WATRLWC, PRNCSTG, etc.) leaked into `service_stops`.

## Fixes Applied

- Unified all 17 split TIPLOCs via `PRIMARY_TIPLOC_BY_CRS` / `CRS_ALIASES` in `stations.ts` and `build-stations.mjs`.
- Expanded `OPERATIONAL_NON_STATION_RE` + `OPERATIONAL_NON_STATION_TIPLOCS` to filter timing points.
- Updated `flusher.ts` (`backfillStoredStationNames`) to rename legacy split-terminal slugs.
- Merged sibling `route_id`s and canonicalized route slugs.

## db:repair --apply Results

| Category | Rows Affected |
|---|---|
| Implausible consist_allocations cleared | 35 |
| Time-mismatched consists unlinked | 6 |
| Class-mismatched consists | 68 |
| Defect counts recomputed | 142 |
| Partial GEMINI seat rows cleared | 547 |
| LHC/S rows normalized | 317 |
| Stale/future loading leaks cleared | 442 |
| Operational non-station stops deleted | 134 |
| Trailing stops deleted | 242 |
| OR arrivals / DT departures / IP arrivals cleared | 16 / 20 / 21 |
| service_runs recomputed | 234,881 |
| Empty routes removed | 1,721 |
| Route metadata updated | 41 |
| Daily rollups rebuilt | 15 dates |

## Post-Deploy Verification

- `daily_station_stats`: 0 `"South West"` entries; all split TIPLOCs resolved to correct CRS codes.
- `service_runs` / `service_stops`: 0 banned operational non-station stops, 0 stale running runs, 0 stale live_loading_pct.
- `/api/health`: `{"ok":true,"database":"connected"}` with both feeds healthy.
- All HTTP route checks returned 200.

## Timeless Invariants

- Missing GCS credentials cause **silent** ingestion stalls — monitor freshness, not just process liveness.
- Split-station TIPLOCs require explicit unification mapping or they create duplicate entities.
- Operational timing points must be filtered from passenger-facing station data.
- Always stop the worker before running `db:repair --apply` to avoid concurrent-write corruption.

## Timeless Invariants
- A missing GCS service account key file causes silent ingestion stalls (ENOENT poll errors) rather than loud failures — monitor ingestion freshness, not just process liveness.
- Darwin/NWR split-station TIPLOCs must be unified via a PRIMARY_TIPLOC_BY_CRS / CRS_ALIASES mapping or they create duplicate stations and routes.
- Operational timing points (non-station TIPLOCs) must be filtered out of service_stops via OPERATIONAL_NON_STATION_RE / OPERATIONAL_NON_STATION_TIPLOCS.
- Run db:repair with the worker stopped to avoid concurrent-write corruption during bulk row recomputation.

## Failed / Reverted / Do-Not-Repeat
- **GCS timetable ingestion silently stalled after 2026-12-07** — Service account key file was missing on production host, causing ENOENT poll errors that were not surfaced as alerts. *(Revisit: Any time ingestion freshness drops or worker logs show ENOENT on credential paths.)*
- **Split-station TIPLOCs created duplicate stations and routes with ugly slugs** — Darwin/NWR split-station TIPLOCs were not unified, and operational timing points were not filtered from service_stops. *(Revisit: When new TIPLOC data sources are added or Darwin timetable changes introduce new split stations.)*
