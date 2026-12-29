---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's corridor live-departure list appeared to skip from 08:53 back to 07:01 because the 'Now' mode used a symmetric 50/50 time block window around the current time, causing the earlier half of the block to render below the last upcoming train. Fixed by shifting to a 25% past / 75% future forward-biased window, collapsing the 'Earlier in this block' section, and adding a 'Later departures' loader."
tags: [raily, corridor-timeline, block-window, ux-product, forward-bias, cross-midnight]
commits: [dafff33]
conversation_id: 6ef05774-fe0e-4a72-b9f1-f24c20620c4d
portfolio_ref: null
---
# Raily Corridor Block Window Forward-Bias Fix

**Bottom Line:** Raily's corridor live-departure list appeared to skip from 08:53 back to 07:01 because the 'Now' mode used a symmetric 50/50 time block window around the current time, causing the earlier half of the block to render below the last upcoming train. Fixed by shifting to a 25% past / 75% future forward-biased window, collapsing the 'Earlier in this block' section, and adding a 'Later departures' loader.

# Raily Corridor Block Window Forward-Bias Fix

## Problem
Raily's corridor live-departure list appeared to skip from `08:53` back to `07:01` instead of continuing to `09:xx`. Root cause: the 'Now' mode used a **symmetric 50/50 time block window** around the current time, and the earlier half of the block rendered below the last upcoming train.

## Root Cause
- `selectCorridorBlockWindow` picks the widest span from `[360,240,180,120,60,30]` minutes fitting `maxBars=20` departure times and `maxTrips=36` trains.
- At `08:01`, a **120-minute** block (`~07:01–09:01`) was selected; `08:53` was the last train in the fetched block.
- `selectVisibleBlockTrips` splits the block at `now-5m` into upcoming (`>=07:56`) and earlier (`<07:56`) halves; the earlier half rendered below upcoming, causing the jump-back.

## Fix (commit `dafff33`)
1. **Forward-biased `center` block window (25% past / 75% future)** in `live-trips.ts` — updated `selectCorridorBlockWindow` and SQL bounds (`searchStart`/`searchEnd`) from 50/50 to 25/75 (e.g. `120m` → `-30m/+90m`, `360m` → `-90m/+270m`); returned `targetIso` on block results.
2. **Chronological ordering + collapsed 'Earlier in this block' + seamless 'Later departures' loading** in `CorridorLivePicker.tsx` — moved 'Earlier in this block' above upcoming as a collapsed disclosure (auto-expanded only when no upcoming departures); added a 'Later departures (from …)' action with up to one automatic follow-up fetch across empty gaps (e.g. overnight); kept `targetMs` anchored to `nowMs` or `activeCorridor.targetIso`.
3. **Shared helpers** in `corridor-timeline.ts` — exported `formatCorridorDayPrefix` and `mergeCorridorTrips` (prefers `baseTrips` on overlaps, preserves cross-midnight same-UID trips across dates, drops aged-out extra trips before `minDepMs`, sorts chronologically); updated `regularTrips` deduping to include `serviceDate`.
4. **Bar chart scroll centering** in `CorridorTimeBarChart.tsx` — reused `formatCorridorDayPrefix` and centered initial scroll on `referenceSlotRatio` when `nowSlotRatio` is outside the window.
5. **Unit tests** in `live-trips.test.ts` and `corridor-timeline.test.ts` — coverage for 25/75 `center` bounds (`360m`, `180m`, `120m`, `60m`), `formatCorridorDayPrefix`, and `mergeCorridorTrips`.

## Verification
- `npm test`: **183/183 passed**
- `npm run typecheck`: 0 errors
- `npx eslint` on all 6 modified files: 0 errors/warnings
- `git status -s`: clean after committing `dafff33`

## Negative Knowledge
- **Symmetric 50/50 block window** caused a chronological discontinuity (jump from last upcoming back to block start). Forward-bias (25/75) fixes it but may hide too many past departures if users need recently-departed trains.
- **Deduping regularTrips by UID alone** masked cross-midnight trips sharing a UID; needed `serviceDate` in the dedup key.

## Timeless Invariants
- Symmetric time-block windows around 'now' cause a chronological discontinuity: scrolling past the last upcoming train jumps back to the start of the earlier half of the block.
- Forward-biasing the block window (25% past / 75% future) keeps the departure list chronologically forward and avoids the jump-back.
- Cross-midnight trips with the same UID need serviceDate-aware deduping to avoid being masked by pinned services.

## Failed / Reverted / Do-Not-Repeat
- **Symmetric 50/50 'center' block window around current time** — Caused the departure list to jump from the last upcoming train (08:53) back to the start of the earlier half (07:01), breaking chronological flow. *(Revisit: If forward-bias causes too few past departures to be visible for users who need to check recently-departed trains.)*
- **Deduping regularTrips by UID alone** — Cross-midnight trips sharing a UID were masked by pinned services; needed serviceDate in the dedup key. *(Revisit: If cross-midnight trip handling changes or serviceDate becomes unavailable.)*
