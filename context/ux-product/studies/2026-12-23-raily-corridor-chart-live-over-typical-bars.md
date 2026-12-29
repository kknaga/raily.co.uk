---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Live services in the raily.co.uk corridor time bar chart now render a green live-capacity bar (--live-ink) overlaid on a gray typical/historical baseline bar (--text-muted); non-live services keep gray-only bars. Commit a6e75b4 on main. Tests 194 pass, typecheck clean, lint 0 errors (1 pre-existing warning). Not pushed/deployed."
tags: [raily, corridor-timeline, chart, ux, accessibility, aria, forced-colors, live-trips]
commits: [a6e75b4]
conversation_id: aa3f432a-0947-47ae-8a88-42c5823b028b
portfolio_ref: null
---
# Raily corridor chart: green live bar over gray typical baseline

**Bottom Line:** Live services in the raily.co.uk corridor time bar chart now render a green live-capacity bar (--live-ink) overlaid on a gray typical/historical baseline bar (--text-muted); non-live services keep gray-only bars. Commit a6e75b4 on main. Tests 194 pass, typecheck clean, lint 0 errors (1 pre-existing warning). Not pushed/deployed.

# Raily corridor chart: green live bar over gray typical baseline

**Scope:** site (raily) · **Subject:** ux-product · **Commit:** a6e75b4 (main, not pushed/deployed)

## Bottom line
Live services in the raily.co.uk corridor time bar chart now render a green live-capacity bar (`--live-ink`) overlaid on a gray typical/historical baseline bar (`--text-muted`). Non-live services keep gray-only bars.

## Verification
- Tests: 194 pass, 0 fail
- Typecheck (`tsc --noEmit`): passed (exit 0)
- Lint (`eslint .`): 0 errors, 1 pre-existing warning (`src/components/FeedbackWidget.tsx:35`)
- Not pushed or deployed; visual browser check left to owner.

## Changes
| File | Change |
|---|---|
| `src/lib/queries/live-trips.ts` | Include `snapshot.status === "live"` in the `histTargets` batch lookup inside `getCorridorLiveOnlyTrips` so live departures carry their cached historical baseline. `resolveLiveTripsBatch` / `getLiveTripByRidOrUid` unchanged. |
| `src/lib/corridor-timeline.ts` | Added `liveMaxCapacityPct` and `typicalMaxCapacityPct` to `CorridorTimeBar`; extracted `getMaxLoadingPct`; exported `getTripLiveMaxCapacityPct` and `getTripTypicalMaxCapacityPct`; aggregated both independently in `buildCorridorTimeBars` while preserving `getTripMaxCapacityPct` / `maxCapacityPct` semantics. |
| `src/components/CorridorTimeBarChart.tsx` | Added `formatBarHeightPct`; rendered green live bar over gray typical bar (full `inset-x-0` width for narrow 1-minute slots, flat top inside a taller typical bar, `1.5px` baseline notch when live exceeds typical by >=4% and typical >=6%, ring highlight when selected); updated compact readout and button `aria-label` to announce both live and typical percentages. |
| `src/lib/corridor-timeline.test.ts` | Added unit tests for `getTripLiveMaxCapacityPct`, `getTripTypicalMaxCapacityPct`, and `buildCorridorTimeBars` across live/typical combinations, same-minute mixed trips, and non-live statuses. |

## Durable patterns
- Overlay a live-value bar on top of a historical/typical baseline rather than replacing it, so current and typical capacity are both visible in one visual.
- Pair color-only encoding with a non-color readout and ARIA labels announcing both values.
- Provide Forced Colors Mode fallbacks when color distinguishes data series.
- Live rows must carry their cached historical baseline through the batch lookup, otherwise the typical bar cannot render for live services.

## Open / follow-up
- Push and deploy pending owner approval.
- Visual browser verification not yet performed.

## Timeless Invariants
- Overlay a live-value bar on top of a historical/typical baseline bar rather than replacing it, so users see both current and typical capacity in one visual.
- Pair color-only encoding with a non-color readout and ARIA labels announcing both live and typical percentages for accessibility.
- Provide Forced Colors Mode fallbacks when using color to distinguish data series.
