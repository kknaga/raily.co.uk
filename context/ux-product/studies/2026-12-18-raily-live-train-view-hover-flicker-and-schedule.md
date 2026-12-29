---
date: 2026-12-18
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's live train view had an infinite hover flicker loop caused by layout shift: hovering a stop whose status was 'scheduled' changed the rendered height of the carriage diagram, which moved the hovered element out from under the cursor, re-triggering hover. Fix was to reserve identical vertical space (min-h-[16px] status row, fixed-height carriage boxes) across all three states (live, scheduled, preview) so hover never shifts layout. Also established a consistent visual language: filled dots + solid line for completed segments, dotted line for upcoming, muted-gray empty carriages for scheduled trips, green only for genuinely live/running status."
tags: [raily, hover-flicker, layout-shift, live-train-view, scheduled-state, ux, pm2-deploy]
commits: [f4ebecd]
conversation_id: 79e4d1b0-908d-435e-8635-10872eda8f29
portfolio_ref: null
---
# Raily live train view: hover flicker root cause and scheduled-state design

**Bottom Line:** Raily's live train view had an infinite hover flicker loop caused by layout shift: hovering a stop whose status was 'scheduled' changed the rendered height of the carriage diagram, which moved the hovered element out from under the cursor, re-triggering hover. Fix was to reserve identical vertical space (min-h-[16px] status row, fixed-height carriage boxes) across all three states (live, scheduled, preview) so hover never shifts layout. Also established a consistent visual language: filled dots + solid line for completed segments, dotted line for upcoming, muted-gray empty carriages for scheduled trips, green only for genuinely live/running status.

# Raily live train view: hover flicker root cause and scheduled-state design

**Scope:** raily · **Subject:** ux-product · **Date:** 2026-12-18 · **Commit:** `f4ebecd`

## Bottom line
Raily's live train view had an **infinite hover flicker loop**. Hovering a stop whose status was `scheduled` rendered a shorter carriage diagram than the live state, which shifted page length, moved the hovered element out from under the cursor, re-fired hover, and looped forever. Fix: reserve **identical vertical space across all three states** (live, scheduled, preview) so hover never changes layout.

## Root cause (durable)
> Any hover-driven state preview that changes rendered height will cause infinite flicker. The element moves out from under the cursor → hover exits → state resets → element moves back → loop.

**Fix pattern:** render an `EmptyCarriagesDiagram` at the exact same box model as the live diagram (`min-h-[16px]` status row, direction row, coach label row, carriage boxes, `h-[14px] pt-0.5` bottom row). Also keep `LiveLocationFooter` at `min-h-[16px]` even when empty.

## Coach-count fallback chain
`resolveEmptyCoaches`: `liveCoaches` → `carriageCount` → hardcoded 4-coach fallback. Guarantees a diagram always renders at consistent height.

## Visual language established
| State | Rendering |
|---|---|
| Live / running | green `● Live` badge, green-filled carriages |
| Scheduled | muted-gray empty carriages, `—` per coach, `Scheduled · Departs ...` |
| Preview (hover a stop) | same height as live, non-positional color feedback |
| Passed stop | filled dot, solid vertical line |
| Upcoming stop | ringed dot, dotted vertical line |
| Train between stations | inline train icon row, `Between stations · Next: ...` |
| Train at station | ringed green dot + `At station` badge |

## Other findings
- **Copy:** "no sensor data" reads as an error. Use "train has not reached this stop yet".
- **Affordance:** route-history / live-train toggles were not perceivable as clickable until made into real buttons placed next to the save option.
- **Navigation:** collapsed history into the live view — one click target on the train, history reachable from within, no separate links.
- **Weather widget** showing a single duplicated percentage was pointless; needs per-carriage progression or removal.
- **Green highlight** removed from "quietest coach" label; fill level shown without the superlative wording; station name moved to the top rather than the side.

## Deploy
`f4ebecd` → `192.168.0.162`, path `/home/kkmet/raily`. `npm run build` clean; `raily-web` and `raily-worker` restarted via PM2, both `online`. Typecheck: `npx tsc --noEmit` 0 errors.

## Timeless Invariants
- Any hover-driven state preview that changes rendered height will cause infinite flicker: the element moves out from under the cursor, hover exits, state resets, element moves back. Reserve identical height across all states.
- Empty/placeholder states should reuse the exact same box model (min-heights, padding, row heights) as the populated state, not a shorter variant.
- Color should encode state, not position: use non-positional color feedback for hover so it never implies a layout change.

## Failed / Reverted / Do-Not-Repeat
- **Hover preview that changed page height** — caused infinite flicker loop *(Revisit: any future hover-to-preview interaction)*
- **Labeling the live view 'live SSE'** — meaningless to users *(Revisit: never)*
- **Weather widget showing one duplicated percentage** — pointless, no carriage-level progression *(Revisit: if real per-carriage weather data exists)*
- **Separate links for history vs live view** — user wanted a single click target into live view with history reachable from within *(Revisit: n/a)*
