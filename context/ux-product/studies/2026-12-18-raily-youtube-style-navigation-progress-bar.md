---
date: 2026-12-18
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Added a fixed 2.5px gradient progress bar (rail-blue → signal-crimson) at the top of the viewport for route navigations and searches on raily. Implemented as a client component that auto-detects same-origin <a>/<Link> clicks and popstate events, advances to 90% during load, completes to 100% on pathname/searchParams change, with a 12s safety timeout. Programmatic router.push() calls in 5 components were wired to startNavigationProgress(). Deployed and verified byte-for-byte on 192.168.0.162."
tags: [ux, loading-indicator, nextjs, navigation, raily, progress-bar]
commits: [8d22ced, d876b69]
conversation_id: a69dd4e1-e497-4737-88b3-7c58e0bae9cd
portfolio_ref: null
---
# Raily Adds YouTube-Style Top Navigation Progress Bar

**Bottom Line:** Added a fixed 2.5px gradient progress bar (rail-blue → signal-crimson) at the top of the viewport for route navigations and searches on raily. Implemented as a client component that auto-detects same-origin <a>/<Link> clicks and popstate events, advances to 90% during load, completes to 100% on pathname/searchParams change, with a 12s safety timeout. Programmatic router.push() calls in 5 components were wired to startNavigationProgress(). Deployed and verified byte-for-byte on 192.168.0.162.

## Raily: YouTube-Style Navigation Progress Bar

**Date:** 2026-12-18 | **Commit:** `8d22ced` | **Site:** raily

### Problem
No visual loading indicator during route navigations or searches — pages appeared to hang until fully loaded.

### Solution
Added a fixed 2.5px progress bar at the top of the viewport using the site's `--rail-blue` → `--signal-crimson` gradient.

### Implementation Details
- **NavigationProgress.tsx**: Client component that:
  - Auto-detects same-origin `<a>` / `<Link>` clicks (ignores modifier clicks, new-tab, downloads, `#` hashes, `mailto:`, `tel:`, same-URL links)
  - Listens for browser `popstate` (back/forward) events
  - Advances smoothly toward 90% during load
  - Completes to 100% and fades out when `usePathname()` / `useSearchParams()` updates
  - 12-second safety timeout for stalled/cancelled navigations
  - Respects `prefers-reduced-motion`
  - Exports `startNavigationProgress(targetHref?)` for programmatic use

### Programmatic Wiring
`startNavigationProgress(href)` added before `router.push(href)` in:
- `CommuterHomeDashboard.tsx`
- `UnifiedLookupCard.tsx`
- `HomeFinderHero.tsx`
- `DelayRepayChecker.tsx`
- `TimetableDateBar.tsx`

### Deployment Verification
- All 7 files verified byte-for-byte via `sha256sum` on `192.168.0.162:/home/kkmet/raily`
- Build ID timestamp confirmed after source update
- PM2 process online, HTTP 200 confirmed

## Timeless Invariants
- YouTube-style top progress bars need a safety timeout (12s used here) to handle stalled or cancelled navigations
- Auto-detection of <a>/<Link> clicks must ignore modifier clicks, new-tab targets, downloads, # hashes, mailto:, tel:, and same-URL links
- Programmatic router.push() calls need explicit startNavigationProgress() wiring — they won't be caught by DOM click listeners
- prefers-reduced-motion should be respected for any animated loading indicator
