---
date: 2026-12-18
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily homepage now shows 3 upcoming live trains around the current time for the user's active corridor (expandable to 6), fetched server-side in parallel with saved trips, with a 1-click direction reverse and deduplication against saved departures. Typecheck/lint clean, 111/111 tests pass (commit 2c20acd)."
tags: [raily, homepage, live-departures, ssr, corridor, ux, deduplication, crowding]
commits: [2c20acd]
conversation_id: 579408de-2b4e-49a3-ba0c-092d618bd368
portfolio_ref: null
---
# Raily Homepage Live Corridor Board Design

**Bottom Line:** Raily homepage now shows 3 upcoming live trains around the current time for the user's active corridor (expandable to 6), fetched server-side in parallel with saved trips, with a 1-click direction reverse and deduplication against saved departures. Typecheck/lint clean, 111/111 tests pass (commit 2c20acd).

# Raily Homepage Live Corridor Board Design

**Date:** 2026-12-18 · **Commit:** `2c20acd` (main) · **Site:** raily

## Bottom line
The Raily homepage now shows **3 upcoming live trains around the current time** for the user's active corridor (expandable to 6), fetched server-side in parallel with saved trips, with a 1-click direction reverse and deduplication against saved departures. Typecheck and lint pass with 0 errors; 111/111 tests pass.

## Problem / request evolution
- Original ask: show crowding data + the saved homepage item for **only one specific train per day** (e.g. the 8:30).
- Judged **not enough / not very useful** — a single fixed departure is unhelpful when actual arrival times vary.
- Desired: see trains **around the current time** on the same line / same direction, without cluttering the page.
- Resolution: a middle-ground live corridor board (time-relative window, not a fixed train).

## Implementation
| File | Change |
|---|---|
| `src/app/page.tsx` | SSR corridor preloading — resolves primary corridor from `raily_trips` (first saved trip) or `raily_commute` (pinned corridor) cookie; fetches next 6 live departures server-side in parallel with saved trips. |
| `src/components/CommuterHomeDashboard.tsx` | Live corridor board: 3 live trains around now (expandable to 6 via "Show 3 more"), live carriage crowding via `useLiveStream` → `/api/live/stream?corridor=...`, 1-click **Reverse** direction button, conditional corridor switcher pills, saved departures deduplicated against the live list. |

## Design decisions worth reusing
- **SSR first paint:** resolve corridor identity and fetch live departures on the server, in parallel with other homepage fetches.
- **Deduplication:** saved departures are filtered against the live corridor list so the same service never appears twice.
- **Transient direction flip:** Reverse is a UI action, not a new saved corridor — avoids duplicate-corridor sprawl.
- **Progressive disclosure:** switcher pills only render when >1 corridor is saved/pinned; live list starts collapsed at 3.

## Verification
- `npm run typecheck`: 0 errors
- `npm run lint`: 0 errors (1 pre-existing warning in `FeedbackWidget.tsx`)
- `npm test`: 111/111 passed

## Negative knowledge
- **Do not revert** to a single-fixed-train-per-day homepage board; the time-relative window around the current time is what made it useful.

## Timeless Invariants
- Homepage live data should be resolved server-side (SSR) in parallel with other homepage fetches rather than client-only, so the board is populated on first paint.
- When surfacing live/near-real-time data alongside user-saved data, deduplicate so the same service never appears twice on the page.
- Direction reversal should be a transient UI action (1-click Reverse) rather than forcing users to save a duplicate corridor.

## Failed / Reverted / Do-Not-Repeat
- **Showing crowding data + saved item for only a single fixed train per day (e.g. the 8:30 train)** — User judged it not enough and not very useful — a single fixed departure does not help when the user's actual arrival time varies. *(Revisit: Do not revert to a single-train-only homepage board; keep the time-relative window around the current time.)*
