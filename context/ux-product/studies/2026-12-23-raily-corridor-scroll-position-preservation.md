---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Three UX fixes for raily corridor view: (1) preserve scroll/position state when navigating into a trip and back, (2) stop jumping to live trains on return, (3) add continuous bidirectional scroll loading alongside pagination. All committed in a93989d with 212/212 tests passing."
tags: [ux-product, scroll-preservation, pagination, state-management, raily, corridor-view]
commits: [a93989d]
conversation_id: a526b1c0-f8a3-49e8-bafb-baf20c3515f3
portfolio_ref: null
---
# Raily Corridor Scroll Position Preservation & Continuous Loading

**Bottom Line:** Three UX fixes for raily corridor view: (1) preserve scroll/position state when navigating into a trip and back, (2) stop jumping to live trains on return, (3) add continuous bidirectional scroll loading alongside pagination. All committed in a93989d with 212/212 tests passing.

# Raily Corridor Scroll Position Preservation & Continuous Loading

**Commit:** `a93989d` | **Date:** 2026-12-23 | **Tests:** 212/212 passed

## Problem
Three UX issues with raily corridor view:
1. Scroll position reset when navigating into a trip and back
2. View jumped to live trains on return after a delay
3. Chart only supported discrete pagination, no continuous scroll loading

## Solution Architecture

### 1. View State Preservation
- **New module:** `corridor-view-state.ts` — history-keyed LRU snapshot store
  - Memory: 12 entries
  - sessionStorage: 6 entries, 12h TTL, quota-safe
  - Next.js 16-safe `history.replaceState` helpers stripping `__NA`/`_N`/`__PRIVATE_NEXTJS_INTERNALS_TREE`
- **CorridorShell.tsx:** preserves custom `history.state` when switching between Live trains and Timetable views
- **CorridorLivePicker.tsx:** hydrate-safely restores corridor view model (loaded blocks, cursors, selected bar, `visibleCount`, `showEarlier`, anchored target time), exact chart `scrollTop`, and window scroll position
  - Scroll state captured on: link clicks (`onClickCapture`), debounced scroll, `pagehide`, hidden visibility
  - Does NOT read live `window.scrollY` on unmount (unreliable)

### 2. Preventing Unwanted Jumps
- **Root cause:** sliding `minDepMs` pruning moved forward with wall-clock time, re-anchoring to current time on return
- **Fix:** freeze `anchorTargetMs`, remove sliding pruning, patch live SSE and manual refresh results strictly in-place within `[windowStartMs, windowEndMs)`
- **New functions:** `patchCorridorTripsInPlace`, `isTimeWithinWindow` in `corridor-timeline.ts`
- Disable `isNowMode` once `nowMs` passes outside the viewed window

### 3. Continuous Bidirectional Scroll Loading
- Raised `MAX_TIME_SLOTS` from 720 (12h) to 1440 (24h)
- Scaled multi-block timeline height linearly via `VERTICAL_COMFORT_BAR_PITCH_PX = 28`
- Fixed-height (`h-9`) top/bottom edge controls with direction-aware, cooldown-guarded auto-loading
- Relative scroll anchoring keeps visible rows pinned when prepending earlier rows
- Auto-scroll cap: 12h span / 120 bars, pause on empty results
- Scroll-state container queries with scroll-driven animation fallback for edge shadows

## Key Files Modified
| File | Change |
|------|--------|
| `corridor-view-state.ts` | New — LRU snapshot store + history helpers |
| `corridor-view-state.test.ts` | New — unit tests |
| `CorridorShell.tsx` | Preserve history.state on view switch |
| `CorridorLivePicker.tsx` | Hydrate-safely restore view, freeze anchor, in-place patching |
| `corridor-timeline.ts` | `patchCorridorTripsInPlace`, `isTimeWithinWindow`, MAX_TIME_SLOTS 720→1440 |
| `corridor-timeline.test.ts` | New — unit tests |
| `CorridorTimeBarChart.tsx` | Continuous scroll loading, edge controls, scroll anchoring |
| `globals.css` | Scroll-state container queries, edge shadows |

## Negative Knowledge
- **Sliding `minDepMs` pruning** caused unwanted jumps — must freeze anchor window and patch in-place
- **Reading `window.scrollY` on unmount** is unreliable — capture scroll state on explicit events instead

## Verification
- `npm test`: 212/212 passed
- `npm run typecheck`: 0 errors
- `eslint` on 7 modified files: 0 errors, 0 warnings
- `npm run build`: succeeded cleanly

## Timeless Invariants
- When users navigate away and back, scroll position and view state must be preserved — use history-keyed LRU snapshot stores backed by memory + sessionStorage with TTL and quota safety
- Sliding-window pruning (e.g., minDepMs) causes unwanted jumps on return; freeze the anchor time window and patch data in-place instead
- Continuous scroll loading should coexist with explicit pagination controls, not replace them
- Scroll anchoring for prepended content requires relative anchoring to keep visible rows pinned when earlier items load above

## Failed / Reverted / Do-Not-Repeat
- **Sliding minDepMs pruning caused unwanted jumps to live trains when returning to corridor view** — The pruning window moved forward with wall-clock time, so returning after a delay would re-anchor to current time instead of the user's viewed window *(Revisit: If in-place patching still causes drift, consider persisting the full viewed time window to sessionStorage)*
- **Reading live window.scrollY on unmount is unreliable** — Component unmount timing doesn't guarantee scroll position is still valid; must capture scroll state on link clicks, debounced scroll, pagehide, and visibility change events instead *(Revisit: If scroll restoration still fails on some browsers, investigate pagehide vs beforeunload reliability)*
