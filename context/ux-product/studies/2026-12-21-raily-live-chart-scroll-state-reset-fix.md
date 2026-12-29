---
date: 2026-12-21
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Live SSE updates were resetting the horizontal scroll position and dropping focus/hover on the CorridorTimeBarChart because a reactive centering useEffect re-ran whenever the sliding Now window shifted, and inconsistent Fragment/button wrapping caused bar buttons to remount. Fix: gate centering behind an explicit scrollResetSeq prop, anchor scrollLeft across live updates, and wrap all bars consistently."
tags: [react, useeffect, uselayouteffect, scroll-state, sse, live-updates, raily, state-preservation]
commits: [de79d0f, 3ede4e0]
conversation_id: 2eef6300-1ffb-43e7-a498-49506959be94
portfolio_ref: null
---
# Raily Live Chart Scroll State Reset Root Cause & Fix

**Bottom Line:** Live SSE updates were resetting the horizontal scroll position and dropping focus/hover on the CorridorTimeBarChart because a reactive centering useEffect re-ran whenever the sliding Now window shifted, and inconsistent Fragment/button wrapping caused bar buttons to remount. Fix: gate centering behind an explicit scrollResetSeq prop, anchor scrollLeft across live updates, and wrap all bars consistently.

# Raily Live Chart Scroll State Reset Root Cause & Fix

## Problem
When a live SSE update arrived while the user was scrolling through the CorridorTimeBarChart (showing every train and its busyness), the chart's horizontal scroll position and focus/hover state were reset.

## Root Causes
1. **Reactive centering effect**: `useEffect` in `CorridorTimeBarChart.tsx` depended on `[windowStartIso, windowEndIso, bars.length, nowDividerIdx]`. Every SSE update shifted the sliding `Now` window or the 30-second clock tick moved the `Now` divider, re-triggering the effect and snapping `scrollLeft` back to `Now`.
2. **Inconsistent element wrapping**: Moving the `Now` divider toggled between a `<button>` and a `<Fragment key="wrap-...">` wrapper, causing React to unmount/remount bar buttons and drop focus/hover.
3. **Selected bar disappearing**: A bar selected near the left edge could vanish if the live window slid past it.

## Fix (commit `de79d0f`)
- **`CorridorTimeBarChart.tsx`**: Replaced reactive centering with `useLayoutEffect` keyed to an explicit `scrollResetSeq` prop (only incremented on user-initiated navigation). Added `computeAnchoredScrollLeft` to anchor `scrollLeft` across live updates. Wrapped every bar consistently in `<Fragment key={bar.key}>`.
- **`CorridorLivePicker.tsx`**: Added `scrollResetSeq` (incremented only on explicit block navigation). Added `mergeSelectedBarIfMissing` to preserve the selected bar across live window shifts.
- **`corridor-timeline.ts` & tests**: Added `computeAnchoredScrollLeft` and `mergeSelectedBarIfMissing` with unit tests.

## Verification
- 159/159 tests passed
- typecheck, lint, build all clean
- Deployed to `raily.co.uk` (`192.168.0.162`), health check OK, PM2 logs clean

## Timeless Lessons
- **Never key a scroll-centering effect to live-updating values.** Use an explicit sequence counter that only increments on user-initiated actions.
- **Never conditionally change wrapper element types in a list.** React will unmount/remount, destroying focus, hover, and scroll state.
- **Provide a merge/preserve helper** when a live sliding window can push user-selected items out of view.

## Timeless Invariants
- Reactive effects keyed to live-updating values (sliding time windows, clock ticks) will fire on every tick and clobber user scroll/focus state; gate scroll-centering behind an explicit sequence counter that only increments on user-initiated navigation.
- Inconsistent conditional wrapping (e.g., toggling between <button> and <Fragment key=...>) causes React to unmount/remount children, dropping focus, hover, and scroll position. Always use a consistent wrapper element/key strategy.
- When a live sliding window can push a user-selected item out of view, provide a merge/preserve helper (mergeSelectedBarIfMissing) so the selection survives window shifts.

## Failed / Reverted / Do-Not-Repeat
- **Reactive useEffect for scroll centering keyed to live-updating values** — Every SSE update or clock tick shifted the Now window, re-triggering the effect and snapping scrollLeft back to Now, destroying user scroll position. *(Revisit: Any live-updating chart or list that auto-scrolls to a moving element)*
- **Conditional wrapping (button vs Fragment) around bar elements** — React treats different element types as different components, unmounting/remounting and dropping focus, hover, and scroll state. *(Revisit: Any list where items conditionally change their wrapper element type)*
