---
date: 2026-12-21
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Per-carriage (formationLoading) data in Darwin is only published by two UK operators: Elizabeth line (XR, 38,344 stops) and Southeastern (SE, 23,960 stops, Classes 375/376/377/707 only). All other operators (SN, LO, TL, CH, GN, GX) publish only whole-train serviceLoading. A sudden dropout of per-carriage data is almost always an upstream Darwin feed change/outage, not a raily bug — verify by checking worker uptime and parser code stability before investigating locally."
tags: [raily, darwin, formationloading, serviceloading, per-carriage, feed-outage, xr, se]
commits: []
conversation_id: ec503621-fe3a-4f6c-bd30-25e5b726ef67
portfolio_ref: null
---
# Raily Darwin Per-Carriage Feed Coverage & Dropout Diagnosis

**Bottom Line:** Per-carriage (formationLoading) data in Darwin is only published by two UK operators: Elizabeth line (XR, 38,344 stops) and Southeastern (SE, 23,960 stops, Classes 375/376/377/707 only). All other operators (SN, LO, TL, CH, GN, GX) publish only whole-train serviceLoading. A sudden dropout of per-carriage data is almost always an upstream Darwin feed change/outage, not a raily bug — verify by checking worker uptime and parser code stability before investigating locally.

# Raily Darwin Per-Carriage Feed Coverage & Dropout Diagnosis

## Key Discovery: Darwin Per-Carriage Feed Coverage

Only **two UK operators** publish per-carriage `formationLoading` in Darwin:

| Operator | Stops with per-carriage data | Notes |
|----------|----------------------------|-------|
| Elizabeth line (XR) | 38,344 | Full network coverage |
| Southeastern (SE) | 23,960 | Classes 375, 376, 377, 707 only |

All other operators (SN, LO, TL, CH, GN, GX) publish **only whole-train `serviceLoading`** — never per-carriage.

## Two Separate Darwin Loading Feeds

- **`formationLoading`**: Per-carriage live on-train weighing as the train runs
- **`serviceLoading`**: Whole-train `loadingPercentage` sent across all stops including upcoming ones

These can drop independently. When `formationLoading` stops but `serviceLoading` continues, trains fall back to `live_loading_source = 'train'` with no per-coach array.

## Incident: Elizabeth Line Dropout (21 Dec 2026)

- **21:41 UTC**: `formationLoading` for XR dropped instantaneously to zero (61/67 → 0/150+)
- **15:50–16:09 UTC**: Shorter ~15-min dropout earlier the same day, then recovered
- **Root cause**: Upstream Darwin feed change/outage, not a raily bug
- **Verification**: `raily-worker` ran 2 days with zero restarts, unchanged `darwin-parser.ts`

## Secondary Issue: Worker Stall

- Kafka broker timeout on `b0-pkc-z3p1v0` at 21:52 UTC
- Worker began flushing `0 runs, 0 stops` from ~22:14 UTC despite heartbeats still marking `darwin` healthy
- Fix: `sudo pm2 restart raily-worker` if live updates freeze for more than a few minutes

## Diagnostic Checklist for Per-Carriage Data Issues

1. Check worker uptime and restart count
2. Verify parser code hasn't changed
3. Query database for `coach_loadings` coverage by operator and time window
4. Distinguish between `formationLoading` and `serviceLoading` dropouts
5. Check Kafka broker health if worker stalls follow feed changes

## Timeless Invariants
- Darwin publishes two separate loading feeds: per-carriage formationLoading (live on-train weighing) and whole-train serviceLoading (loadingPercentage across all stops including upcoming). They can drop independently.
- Only XR and SE ever publish per-carriage formationLoading in Darwin; all other UK operators publish only whole-train serviceLoading.
- SE per-carriage data is limited to Classes 375, 376, 377, and 707 — never Class 465 or 395.
- When formationLoading drops but serviceLoading continues, trains fall back to live_loading_source = 'train' with no per-coach array.

## Failed / Reverted / Do-Not-Repeat
- **Expecting per-carriage data for operators other than XR and SE** — Darwin simply does not publish formationLoading for any other UK operator — SN, LO, TL, CH, GN, GX only send whole-train serviceLoading. *(Revisit: If Darwin adds formationLoading for additional operators, this constraint would change.)*
- **Assuming a per-carriage data dropout is a raily bug** — The root cause was an upstream Darwin feed change/outage. Worker uptime and parser code stability should be checked first to rule out local issues. *(Revisit: If worker restarts correlate with data loss, it may be a local issue.)*
