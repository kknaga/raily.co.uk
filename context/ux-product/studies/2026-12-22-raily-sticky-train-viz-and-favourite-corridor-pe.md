---
date: 2026-12-22
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Two UX improvements shipped to raily.co.uk (commit 5832d3f): (1) sticky train/carriage visualisation on /train/[id] using CSS container scroll-state with IntersectionObserver fallback for Safari/Firefox, zero layout shift via constant-height sticky wrapper; (2) persisted last-selected favourite corridor via localStorage + cookie sync so users return to their last-viewed route instead of always the first."
tags: [raily, sticky-positioning, scroll-state, localstorage, cookie-sync, mobile-ux, layout-shift, intersection-observer]
commits: [5832d3f, 66511b9]
conversation_id: 3811a8e6-c013-45e7-a3de-3967bf96f6ec
portfolio_ref: null
---
# Raily Sticky Train Visualisation and Favourite Corridor Persistence

**Bottom Line:** Two UX improvements shipped to raily.co.uk (commit 5832d3f): (1) sticky train/carriage visualisation on /train/[id] using CSS container scroll-state with IntersectionObserver fallback for Safari/Firefox, zero layout shift via constant-height sticky wrapper; (2) persisted last-selected favourite corridor via localStorage + cookie sync so users return to their last-viewed route instead of always the first.

# Raily Sticky Train Visualisation and Favourite Corridor Persistence

**Commit:** `5832d3f` (pushed from `66511b9`) | **Date:** 2026-12-22 | **Site:** raily.co.uk

## Changes

### 1. Sticky Train & Carriage Visualisation (`/train/[id]`)
- **CSS:** Scoped `overflow-anchor: none` to `.raily-sticky-train-scope` (direct parent of sticky bar, not `html`/`body`) to prevent scroll-anchoring jitter.
- **Zero layout shift:** Constant height, padding, and 1px transparent bottom border on `.raily-sticky-train-inner`; only paint-only `border-bottom-color` and `box-shadow` change when stuck.
- **Stuck detection:** `@container scroll-state(stuck: top)` with `.is-stuck` IntersectionObserver fallback for Safari/Firefox.
- **Touch fix:** Calling-point hover handlers switched to mouse-only `onPointerEnter`/`onPointerLeave`.
- **Delay Repay banner** kept outside sticky region so it stays compact on mobile.

### 2. Favourite Corridor Persistence
- **Storage:** `SELECTED_CORRIDOR_STORAGE_KEY` in localStorage, mirrored to `raily_selected_corridor` cookie for SSR.
- **SSR hydration:** `page.tsx` reads cookie during SSR, resolves via `resolveSelectedHomeCorridor()`, passes `initialSelectedCorridorKey` to `<CommuterHomeDashboard />`.
- **Cleanup:** Stale keys cleared on `removeVisitedRailItem()`, `removeSavedRailItem()`, `toggleSavedRailItem()` unsave.
- **In-memory fallback** when localStorage is blocked.

## Verification
- 181/181 tests passing (3 new), typecheck clean, build clean.
- PM2 `raily-web`: online, restarts: 13, unstable restarts: 0, Ready in 167ms.
- Health endpoint: `ok: true`, both `consist` and `darwin` feeds healthy.

## Key Patterns
- `overflow-anchor: none` must be scoped to sticky parent, not global.
- CSS `scroll-state(stuck: top)` needs IntersectionObserver fallback for Safari/Firefox.
- localStorage UI state should mirror to cookie for SSR; snapshot references must be stable for `useSyncExternalStore`.

## Timeless Invariants
- CSS container scroll-state(stuck: top) is the modern way to style sticky elements without JS, but requires an IntersectionObserver fallback for Safari/Firefox which lack support.
- overflow-anchor: none must be scoped to the sticky element's direct parent, not html/body, to avoid scroll-anchoring jitter.
- Zero-layout-shift sticky requires keeping height, padding, and border-width constant; only paint-only properties (border-bottom-color, box-shadow) should change on stuck state.
- localStorage-backed UI state should be mirrored to a cookie for SSR hydration and have an in-memory fallback when localStorage is blocked.
- useSyncExternalStore snapshot references must remain stable across renders to avoid infinite re-render loops.

## Failed / Reverted / Do-Not-Repeat
- **CSS container scroll-state(stuck: top) is not supported in Safari or Firefox.** — Browser support gap for the scroll-state container query feature. *(Revisit: Revisit when Safari/Firefox ship container scroll-state support; remove IntersectionObserver fallback.)*
- **Applying overflow-anchor: none globally on html/body causes scroll-anchoring jitter.** — Global overflow-anchor suppression interferes with browser scroll restoration. *(Revisit: If sticky behaviour regresses, verify overflow-anchor is scoped only to .raily-sticky-train-scope.)*
