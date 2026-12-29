---
date: 2026-12-22
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's corridor trains bar chart was redesigned so the X-axis is a linear 1-minute time grid (capped at 720 slots / 12h) rather than evenly-packed departure bars. Horizontal spacing between bars now reflects real elapsed time between departures; bars are narrower (min-w-[4px] sm:min-w-[5px], max-w-[16px]) with empty non-interactive slots for quiet minutes. Deployed to 192.168.0.162 (b7212d7..66511b9); raily-web online at 148.6mb RAM, raily-worker at 547.4mb RAM, health endpoint reports both consist and darwin feeds healthy."
tags: [raily, ux-product, data-viz, time-series, chart, deploy, pm2]
commits: [66511b9, b7212d7, c6d97c5]
conversation_id: 70e06650-7b6d-4afd-bc8f-12b0fc9af954
portfolio_ref: null
---
# Raily Corridor Bar Chart Uses Linear 1-Minute Time Slots

**Bottom Line:** Raily's corridor trains bar chart was redesigned so the X-axis is a linear 1-minute time grid (capped at 720 slots / 12h) rather than evenly-packed departure bars. Horizontal spacing between bars now reflects real elapsed time between departures; bars are narrower (min-w-[4px] sm:min-w-[5px], max-w-[16px]) with empty non-interactive slots for quiet minutes. Deployed to 192.168.0.162 (b7212d7..66511b9); raily-web online at 148.6mb RAM, raily-worker at 547.4mb RAM, health endpoint reports both consist and darwin feeds healthy.

# Raily Corridor Bar Chart — Linear 1-Minute Time Slots

**Date:** 2026-12-22 | **Commits:** 66511b9, b7212d7, c6d97c5 | **Site:** raily.co.uk

## Problem
The corridor trains bar chart used evenly-packed departure bars — horizontal spacing reflected bar count, not real elapsed time. A 10-minute gap between departures looked identical to a 1-minute gap.

## Solution
Switched to a **linear 1-minute time grid** on the X-axis. Empty slots render as non-interactive, so quiet periods are visually empty and bar spacing encodes actual time between departures.

### Key Design Decisions
| Decision | Detail |
|---|---|
| Slot granularity | 1 minute per slot, capped at 720 slots (12 hours) |
| Bar width | `min-w-[4px] sm:min-w-[5px]`, capped at `max-w-[16px]` |
| Now hairline | Percentage-positioned via `findNowSlotRatio` (linear [0,1]) |
| X-axis ticks | Clock-aligned 5/10/15/30-min ticks; suppresses colliding neighbors; edge-aligned near 0%/100% |
| Keyboard nav | ArrowLeft/ArrowRight step directly between train bars (skip empty slots) |
| Scroll anchoring | Preserved on live updates |

### Files Changed
- `src/lib/corridor-timeline.ts` — `CorridorTimeSlot`, `CorridorTimeSlotTick`, `buildCorridorTimeSlots`, `findNowSlotRatio`, `computeTimeSlotTicks`
- `src/components/CorridorTimeBarChart.tsx` — rendering switched to linear slot track
- `src/lib/corridor-timeline.test.ts` — 11 tests (all passing)

## Deploy
- Pushed `main` (b7212d7..66511b9) to origin, pulled on `192.168.0.162`
- `npm run build` succeeded: TypeScript 10.4s, 15/15 static pages
- `sudo pm2 restart raily-web`; raily-worker left untouched
- Post-deploy: raily-web online (148.6mb RAM), raily-worker online (547.4mb RAM)
- Health check: `{"ok":true,"database":"connected"}` — both consist and darwin feeds healthy

## Negative Knowledge
- **Pre-existing CSS warning** on `.raily-pin-trigger:is(:interest-source, .interest-source)` in `globals.css` — persists across builds, not introduced by this change. Should be cleaned up.
- **Dense grid risk:** 720 slots at 4-5px min-width could produce a very wide scrollable area on long windows. If this becomes a UX issue, consider adaptive slot granularity (e.g. 5-min slots beyond 6h).

## Timeless Invariants
- Time-series bar charts should use a linear time axis so horizontal gaps encode real elapsed time, not just bar count.
- Cap the slot grid (e.g. 720 slots = 12h) to bound DOM node count and keep rendering cheap.
- Clock-aligned tick generation must suppress colliding neighbor labels and edge-align ticks near 0%/100%.

## Failed / Reverted / Do-Not-Repeat
- **Evenly-packed departure bar chart (pre-change) misrepresented time between departures.** — Bars were laid out by index, not by timestamp, so a 10-minute quiet gap looked identical to a 1-minute gap. *(Revisit: If the 1-minute grid becomes too dense on wide time windows, consider adaptive slot granularity (e.g. 5-min slots beyond 6h).)*
- **Pre-existing CSS warning on .raily-pin-trigger:is(:interest-source, .interest-source) in globals.css persists across builds.** — Unknown selector in :is() — likely a stale or malformed selector; not blocking but noisy in every build. *(Revisit: Clean up globals.css selector to silence the build warning.)*
