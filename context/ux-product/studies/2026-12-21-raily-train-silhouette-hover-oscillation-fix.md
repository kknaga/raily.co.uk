---
date: 2026-12-21
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Hovering a calling station on raily.co.uk caused an infinite oscillation: the hover title added a line, shifted layout, pushed the cursor off the station, removed the title, and repeated. Root cause was unreserved vertical space for hover-only labels plus inconsistent train diagram components. Fix: a single shared `TrainSilhouette` component with locked per-size geometry and a fixed-height status bar, eliminating all layout shift on hover. Net -238 lines (781 ins / 1019 del across 3 files)."
tags: [raily, hover-oscillation, layout-shift, shared-component, trainsilhouette, cls, pm2-deploy]
commits: [3b9439f, de79d0f]
conversation_id: 954865ad-8545-4abf-9149-6bf474617b09
portfolio_ref: null
---
# Raily Train Hover Oscillation Fixed via Shared Component

**Bottom Line:** Hovering a calling station on raily.co.uk caused an infinite oscillation: the hover title added a line, shifted layout, pushed the cursor off the station, removed the title, and repeated. Root cause was unreserved vertical space for hover-only labels plus inconsistent train diagram components. Fix: a single shared `TrainSilhouette` component with locked per-size geometry and a fixed-height status bar, eliminating all layout shift on hover. Net -238 lines (781 ins / 1019 del across 3 files).

# Raily Train Hover Oscillation Fixed via Shared Component

**Date:** 2026-12-21 | **Commit:** `3b9439f` | **Site:** raily.co.uk

## Problem
Hovering a calling station caused infinite oscillation: hover title added a line → layout shifted → cursor left the station → title removed → cursor returned → loop.

## Root Cause
Unreserved vertical space for hover-only labels. Each hover state conditionally inserted a DOM element that changed layout height, moving the target element out from under the cursor.

## Fix
1. **Shared `TrainSilhouette` component** — consolidated 5+ duplicate train diagram components into one parameterised component (`palette`, `size`, optional labels). Locked vertical geometry per size variant: always reserving direction row (`h-3`), coach/top label row (`h-3.5`), track area, and footer row (`h-4 pt-0.5`).
2. **Fixed-height `TrainStatusBar`** (`h-4`, single-line truncated) placed consistently above `TrainSilhouette` across all states (live, preview, scheduled, running, completed, cancelled).
3. **Removed duplicates** from `LiveTrainView.tsx` and `BusiestTrainsNowSection.tsx`.

## Metrics
- 3 files changed, 781 insertions, 1019 deletions (net -238 lines)
- TypeScript: 0 errors | Lint: 0 errors | Tests: 159/159 | Build: clean
- PM2 `raily-web` (id 19): 144.8MB RAM, pid 1663397
- Health: `consist` and `darwin` feeds healthy

## Durable Pattern
> Any hover interaction that conditionally inserts a layout-affecting element must pre-reserve that space unconditionally. Otherwise the insertion shifts the element out from under the cursor, creating an infinite oscillation loop.

## Component API
`TrainSilhouette`: `palette` (`monochrome|capacity|muted`), `size` (`xs|sm|md`), optional `topLabel`/`footerLabel`/`pctPrefix`/`tooltipSuffix`, `loadingPct: null` for empty coach outlines. Exports `getCapacityTone` and `TrainSilhouetteCoach`.

## Timeless Invariants
- Any hover interaction that conditionally inserts a DOM element (title, label, tooltip) into the layout flow will oscillate if the insertion shifts the element out from under the cursor. Always reserve the space unconditionally.
- Duplicate visual components (train diagrams rendered differently in live view vs busiest-trains section) drift apart and multiply bugs; consolidate into one parameterised component with palette/size props.

## Failed / Reverted / Do-Not-Repeat
- **Conditional rendering of hover titles caused infinite oscillation loop** — The title insertion added vertical space, shifting the hovered element away from the cursor, which removed the title, which shifted back — infinite loop. *(Revisit: Any new hover interaction that conditionally renders layout-affecting elements must pre-reserve space.)*
