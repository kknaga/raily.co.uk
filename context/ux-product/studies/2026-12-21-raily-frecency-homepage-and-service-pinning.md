---
date: 2026-12-21
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Raily's home page now ranks non-saved routes by an exponential-decay frecency score (7-day half-life) with a 15-minute visit cooldown and UK time-of-day affinity, so outbound/return corridors swap automatically without the user saving anything. Service pinning lets a user lock an exact train operator to a route. All 144 unit tests, typecheck, lint, and the Next.js 16.4.6 Turbopack production build pass; commit 73be839 sits on top of bf77609 and cf20131 and is not yet pushed."
tags: [raily, frecency, ranking, ssr, cookies, ux, nextjs, time-affinity]
commits: [73be839, bf77609, cf20131]
conversation_id: daf276f4-9e3e-421d-8c97-62d678dcc32a
portfolio_ref: null
---
# Raily Frecency Homepage Scoring and Service Pinning

**Bottom Line:** Raily's home page now ranks non-saved routes by an exponential-decay frecency score (7-day half-life) with a 15-minute visit cooldown and UK time-of-day affinity, so outbound/return corridors swap automatically without the user saving anything. Service pinning lets a user lock an exact train operator to a route. All 144 unit tests, typecheck, lint, and the Next.js 16.4.6 Turbopack production build pass; commit 73be839 sits on top of bf77609 and cf20131 and is not yet pushed.

# Raily Frecency Homepage Scoring and Service Pinning

**Scope:** raily | **Date:** 2026-12-21 | **Commits:** 73be839 (on top of bf77609, cf20131)

## What shipped
A frecency-ranked home page for non-saved routes plus the ability to pin an exact service (train operator) to a route.

## Scoring model (`src/lib/saved-rail.ts`)
| Parameter | Value | Purpose |
|---|---|---|
| `FRECENCY_HALF_LIFE_MS` | 7d | Exponential decay of visit weight |
| `VISIT_COOLDOWN_MS` | 15 min | Prevents count inflation during Live/History/Train browsing |
| `MAX_VISITED_JOURNEYS` | 12 | Balanced retention budget |
| `MAX_VISITED_STATIONS` | 12 | Balanced retention budget (separate, so stations never evict routes) |

UK time-of-day affinity uses 4 slots — morning `05:00-10:59`, midday `11:00-15:59`, evening `16:00-21:59`, night `22:00-04:59` — so outbound/return corridors swap automatically.

## Ranking tiers
`rankHomeCorridors` orders: saved routes -> non-saved routes with pinned services -> non-saved frecency routes, capped at 6.

## Cookie design
- `raily_frecency` is new; `raily_commute` is retained for backwards compatibility.
- `slotCounts` is serialized with `-` as its internal delimiter because `,` is the entry delimiter — a `,` collision was caught by the test suite during `raily_frecency` parsing.
- Cookie round-trip and a 6-entry cap are covered by tests.

## Identity change from service pinning
Pinning an operator means a route is no longer identified by origin+destination alone. `isTripSaved`, `removeSavedTrip`, and `toggleSavedTrip` all had to become `tripKey`-aware, and `filterTripsForCorridor` was added to scope trips to a corridor.

## SSR/client consistency
`useSyncExternalStore` with `subscribeSavedStore`, `getClientSavedStateSnapshot`, and `getServerSavedStateSnapshot` keeps saved state consistent between server render and hydration. The home page server-renders top non-saved frecency routes and resolves station names synchronously in `buildInitialHomeState`; client mount backfills `raily_frecency` from existing `localStorage` history so returning visitors are not ranked cold.

## Verification
- `npm run typecheck` — 0 errors
- `npm run lint` — 0 errors (1 pre-existing warning in `FeedbackWidget.tsx`)
- `npm test` — 144/144 passing
- `npm run build` — Next.js 16.4.6 Turbopack production build passed

## Open items
- `main` is 3 commits ahead of `origin/main` and was not pushed.
- Visual/browser verification was left to the user.

## Timeless Invariants
- Frecency ranking needs a visit cooldown (here 15 min) or rapid navigation between Live/History/Train views inflates counts and corrupts the ranking.
- Cookie-serialized structured state must use a sub-delimiter that cannot collide with the entry delimiter; here `-` was used for slotCounts because `,` separates entries.
- Balanced retention caps (separate budgets for journeys vs stations) prevent one entity class from evicting the other.
