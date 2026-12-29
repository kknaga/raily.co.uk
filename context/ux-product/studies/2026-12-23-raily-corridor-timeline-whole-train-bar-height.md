---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Trains without per-carriage data rendered at a visibly shorter row height in the horizontal corridor timeline chart. Fix: remove the centering wrapper and use `h-full` on whole-train and no-capacity rows so they match the per-carriage row height (`VERTICAL_BAR_HEIGHT_PX`, 10px). Cancelled rows intentionally remain `h-[5px]`. Legend swatches updated to match. Deployed as `ffd4a33` to raily.co.uk; build clean (4.4s compile, 17/17 static pages), health check OK."
tags: [raily, corridor-timeline, chart-height, css, deploy, ux]
commits: [ffd4a33, e2109b0]
conversation_id: 0be2b9a0-2d02-4733-945b-06cd2e5493d7
portfolio_ref: null
---
# Raily Corridor Timeline Whole-Train Bar Height Fix

**Bottom Line:** Trains without per-carriage data rendered at a visibly shorter row height in the horizontal corridor timeline chart. Fix: remove the centering wrapper and use `h-full` on whole-train and no-capacity rows so they match the per-carriage row height (`VERTICAL_BAR_HEIGHT_PX`, 10px). Cancelled rows intentionally remain `h-[5px]`. Legend swatches updated to match. Deployed as `ffd4a33` to raily.co.uk; build clean (4.4s compile, 17/17 static pages), health check OK.

# Raily Corridor Timeline Whole-Train Bar Height Fix

## Problem
Trains without per-carriage data rendered at a visibly shorter row height in the horizontal corridor timeline chart compared to trains with per-carriage data.

## Root Cause
Whole-train and no-capacity rows used fixed small pixel heights (`h-[6px]`, `h-[8px]`) with a centering wrapper, while per-carriage rows used the full `VERTICAL_BAR_HEIGHT_PX` (10px). The fixed heights didn't scale to match the row container.

## Fix
- **CorridorTimeBarChart.tsx**: Removed centering wrappers; changed whole-train rows from `h-[6px] rounded-full` to `h-full w-full rounded-[1.5px]`; changed no-capacity rows from `h-[8px]` to `h-full`. Cancelled rows intentionally remain `h-[5px]`.
- **CorridorTimeBarChart.tsx legend**: Updated whole-train swatch from `h-[5px] w-3 rounded-full` to `h-2 w-4 rounded-[1px]`.
- **CrowdingLegendPopover.tsx**: Updated swatch and copy from "slim single bar" to "single unbroken bar".

## Deploy
- Commit `ffd4a33` pushed to `origin/main`, deployed to `192.168.0.162:/home/kkmet/raily`.
- Build: 4.4s compile, TypeScript 4.6s, 17/17 static pages.
- Only `raily-web` restarted; `raily-worker` left untouched.
- Health check: `ok:true`, both `consist` and `darwin` feeds healthy.

## Key Takeaway
When chart rows have variable content density, use `h-full` on the row container rather than fixed pixel heights to ensure consistent visual height across all data states. Always sync legend swatches with chart row dimensions.

## Timeless Invariants
- When a chart row has variable-height content (e.g., per-carriage bars vs. a single bar), always use `h-full` on the row container rather than fixed pixel heights to ensure consistent row height across all data states.
- Cancelled rows are intentionally kept at a smaller height (`h-[5px]`) to visually distinguish them from active rows — this is a deliberate design choice, not a bug.
- Legend swatches must be kept in sync with the actual chart row heights; update both the chart component and the legend popover when changing row dimensions.

## Failed / Reverted / Do-Not-Repeat
- **Fixed pixel heights on chart rows caused inconsistent row heights when per-carriage data was absent.** — The centering wrapper + fixed height approach didn't account for rows with no carriage breakdown, making them visually shorter than rows with carriage data. *(Revisit: If new row types are added to the corridor timeline, ensure they also use `h-full` or explicitly match `VERTICAL_BAR_HEIGHT_PX`.)*
