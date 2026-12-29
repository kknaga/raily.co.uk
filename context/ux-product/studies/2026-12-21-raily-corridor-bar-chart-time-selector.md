---
date: 2026-12-21
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Replaced the top time selector in raily.co.uk's two-station corridor view with a clickable grey bar chart showing every service in an adaptive time block. Each bar represents a minute-grouped departure window, sized to the strict maximum carriage capacity (not average). Clicking a bar filters the train list below to that bar's services. Committed as aea591a, deployed to 192.168.0.162 with health check passing."
tags: [raily, corridor-view, bar-chart, time-selector, capacity, accessibility, sse, block-window]
commits: [aea591a, 7fa271c]
conversation_id: afe31f99-e253-4672-8410-f566d2a85d47
portfolio_ref: null
---
# Raily Corridor View Bar Chart Time Selector Redesign

**Bottom Line:** Replaced the top time selector in raily.co.uk's two-station corridor view with a clickable grey bar chart showing every service in an adaptive time block. Each bar represents a minute-grouped departure window, sized to the strict maximum carriage capacity (not average). Clicking a bar filters the train list below to that bar's services. Committed as aea591a, deployed to 192.168.0.162 with health check passing.

# Raily Corridor View Bar Chart Time Selector Redesign

## Summary
Replaced the top time selector in raily.co.uk's two-station corridor view with a clickable grey bar chart. Each bar represents a minute-grouped departure window, sized to the strict maximum carriage capacity (not average). Clicking a bar filters the train list below to that bar's services.

## Architecture Decisions

### Capacity Metric
- **Strict maximum** carriage capacity across all carriages — never average
- Same-minute departures grouped into one bar using the highest capacity across all trains in that minute

### Block-Window Query
- New `selectCorridorBlockWindow` in `live-trips.ts` with `windowMode: "block"` and `blockAnchor: "center" | "before" | "after"`
- Homepage keeps `"upcoming"` mode; corridor/route/journey pages use `"block"` mode
- UK midnight normalization (`24:xx` → `00:xx`) required for correct time-block computation

### SSE Stream Isolation
- Corridor block pages use isolated `corridor-block:FROM:TO` stream topic keys
- Prevents collision with homepage upcoming previews

### Accessibility
- Native `<button>` bars with `aria-pressed` and accessible names starting with `HH:MM`
- `ArrowLeft`/`ArrowRight` focus navigation
- Explicit `<label>` associations, unclipped `:focus-visible` outlines, forced-colors styling
- Horizontal scrolling with `min-w-[28px]` hit targets using `scrollLeft` auto-centering (not `scrollIntoView`)

### Layout Stability
- `CorridorLiveSkeleton` updated to `h-36` to match bar chart container height and avoid layout shift

## Verification
- **Tests:** 156/156 passed
- **Typecheck:** `tsc --noEmit` exited 0
- **Lint:** 0 errors (1 pre-existing warning in FeedbackWidget.tsx)
- **Build:** `next build` completed cleanly
- **Deploy:** Pushed `7fa271c..aea591a` to origin/main, pulled on 192.168.0.162, health check returned `{"ok":true,"database":"connected"}` with consist and darwin feeds healthy

## Negative Knowledge
- **Do not use average capacity** for bar chart sizing — it understates peak crowding for mixed-formation trains
- **Do not use `scrollIntoView`** for horizontal bar chart scrolling — it causes unwanted vertical page scroll; use `scrollLeft` auto-centering instead

## Timeless Invariants
- Strict maximum carriage capacity (not average) is the correct metric for corridor bar chart sizing
- Same-minute departures should be grouped into one bar using the highest capacity across all trains in that minute
- Block-mode corridor pages must use isolated SSE stream topic keys (corridor-block:FROM:TO) to avoid collision with homepage upcoming previews
- UK midnight normalization (24:xx → 00:xx) is required for correct time-block computation
- Native <button> elements with aria-pressed and accessible names starting with HH:MM provide accessible bar chart interaction
- scrollLeft auto-centering is preferred over scrollIntoView for horizontal bar chart scrolling on narrow viewports
- Skeleton height must match the bar chart container (h-36) to avoid layout shift

## Failed / Reverted / Do-Not-Repeat
- **Using average carriage capacity for bar chart sizing would misrepresent crowding** — The user explicitly required maximum capacity across all carriages, not average — average would understate peak crowding for services with mixed-formation trains *(Revisit: If capacity display is ever changed to show average, it would need a separate visual treatment to avoid confusion)*
- **Using scrollIntoView for horizontal bar chart scrolling on narrow viewports** — scrollIntoView can cause unwanted vertical page scroll; scrollLeft auto-centering keeps the selected bar visible without vertical displacement *(Revisit: If the bar chart is ever embedded in a vertically scrollable container, scroll behavior may need re-evaluation)*
