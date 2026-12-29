---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Full continuity audit of raily.co.uk across 12 routes found systemic in-session resets (WindowTabs dropping query params + scroll-to-top on 5 routes, station timetable remounting crowding charts, pinned-trip blanking, form wipes on Back) and broken cross-person/share continuity (filters/tabs absent from URL on /reliability, /stats, /trains, /random-ride, /crowding history). All fixes shipped in 4 tiered commits (b773c2b..0c39219) and deployed; typecheck 0 errors, 217/217 tests passing, build clean, live smoke checks 200."
tags: [continuity, ux, state-management, url-state, nextjs, raily, scroll-restoration, back-navigation]
commits: [b773c2b, ffd4a33, 0c39219, a93989d]
conversation_id: 408b7869-7962-4056-b0d2-6fd14473956c
portfolio_ref: null
---
# Raily continuity audit: in-session, cross-session, cross-person state

**Bottom Line:** Full continuity audit of raily.co.uk across 12 routes found systemic in-session resets (WindowTabs dropping query params + scroll-to-top on 5 routes, station timetable remounting crowding charts, pinned-trip blanking, form wipes on Back) and broken cross-person/share continuity (filters/tabs absent from URL on /reliability, /stats, /trains, /random-ride, /crowding history). All fixes shipped in 4 tiered commits (b773c2b..0c39219) and deployed; typecheck 0 errors, 217/217 tests passing, build clean, live smoke checks 200.

# Raily Continuity Audit — In-Session, Cross-Session, Cross-Person

## Scope
Full continuity audit of **raily.co.uk** across 12 routes, evaluating three axes: in-session flow (no resets/scroll-jumps/blanking), cross-session resumption (hours/days later), and cross-person share continuity (URL reflects state).

## Baseline
Commit `a93989d` established a strong continuity pattern on live corridors: history-keyed snapshots + scroll restoration (`corridor-view-state.ts`), `patchCorridorTripsInPlace` (live updates never drop viewed rows), and `useTripListScrollAnchor` (anchoring cards on refresh). Most gaps were where the rest of the site hadn't caught up.

## Route Scorecard (summary)
| Surface | In-session | Cross-session | Cross-person |
|---|---|---|---|
| Home | Partial | Partial | N/A |
| Live Corridor | Strong(Live)/Weak(Reliability) | Weak | Partial |
| Corridor History | Weak | Weak | Broken |
| Train Detail | Partial | Weak | Broken |
| Station | Weak | Weak | Partial |
| Journey | Weak | Partial | Partial |
| Delay Repay | Weak | Partial | Partial |
| Reliability | Broken | Weak | Broken |
| Network Stats | Weak | Weak | Broken |
| Trains & Fleet | Weak | Weak | Broken |
| Route | Partial | Partial | Partial |
| Random Ride | Weak | Partial | Broken |

## P0 Findings (16 issues)
1. **WindowTabs** dropped query params + scroll-to-top on 5 routes; `scroll={false}` used zero times in src/.
2. **Station timetable** hijacked scroll, remounted crowding charts, collapsed `<details>` on Back.
3. **Pinned-trip blanking** on pin/unpin; `MAX_COOKIE_TRIPS` misaligned.
4. **Journey/Delay Repay** form stale on Reverse/date-click/Back.
5. **StationCombobox** blur/clear timer race.
6. **FeedbackWidget** draft wipe on light-dismiss.
7. **CorridorShell** Reverse dropped tab/date/at; Reliability tab unmounted silently.
8. **Crowding chart** hover vs locked selection conflated; optimistic filter desync on fetch error.
9. **City scope** cookie-only with no `?city=` URL override for shared links.
10. **URL state absent** on /reliability, /stats, /trains, /crowding history, /random-ride.
11. **Random Ride** address bar never updated; shared links non-deterministic.
12. **Stale Now tab** on /crowding after hours away.
13. **Home selectedCorridor** overrode time-of-day frecency for 1 year.
14. **Frozen mountTimeMs** stalled overnight/early-morning SSE.
15. **Past-run /train/[rid]** offered no direct jump to today's UID run.
16. **Offline navigation** dropped to static /offline.html instead of keeping last-good data.

## Design Decisions
- City scope stays cookie-driven; optional non-mutating `?city=` override for shared links.
- Returning users get a one-tap "Jump to now" cue, not an auto-jump.
- Home route selection expires to time-of-day frecency after a few hours.

## Implementation (4 tiered commits)
- **Tier 1 (b773c2b):** WindowTabs param preservation + scroll={false}; station timetable in-place fetch; pinned-trip blanking fix; MAX_COOKIE_TRIPS→12; StationCombobox race fix; FeedbackWidget draft preservation.
- **Tier 2:** Live vs Reliability param isolation; History→Live handoff; stale SSR preservedParams fix; useSearchParams in TimetableDateBar; crawler-safe query-param noindex.
- **Tier 3:** Cross-session resumption (isNowMode advance, time-slot Home, unfrozen mountTimeMs, UID link on past-run).

## Verification
- `tsc --noEmit`: 0 errors
- `npm test`: 217/217 passing
- `eslint` (50 touched files): 0 errors (pre-existing errors in AdSlot.tsx, useLiveStream.ts remain)
- `npm run build`: clean, 17/17 static pages

## Deploy
- Pushed `main` (ffd4a33..0c39219), built on server, `pm2 restart raily-web` (ready 163ms, 0 error log lines).
- Live smoke checks: 200 on /api/health, /, /crowding/*, /stats, /reliability, /trains, /delay-repay, /station/PAD, /random-ride.

## Timeless Invariants
- Continuity has three distinct axes that must be audited separately: in-session (no mid-task resets), cross-session (return hours/days later to the least-surprising starting point), and cross-person (shared URL lands recipient on the intended state).
- A component that builds href from only its own param (e.g. `${basePath}?window=${id}`) silently drops every other query param on the page — param preservation must be explicit, not assumed.
- Keying a container by a value that changes on user interaction (e.g. `<Suspense key={`${cityId}:${window}`}>`) forces a full remount and wipes all child state; avoid keying on values that also live in URL/state.
- Navigation without `scroll={false}` snaps the user to Y=0; on long pages with content below the fold this is a direct interruption of flow.
- Cookie-driven scope (city) is the right default for continuity — a shared link should not break the recipient's site; offer an optional non-mutating `?city=` override rather than auto-overwriting their cookie.
- Do not auto-jump a returning user to 'now'; show a one-tap 'Jump to now' cue so nothing moves unexpectedly.
- A frozen `mountTimeMs` used to gate live-stream eligibility stalls overnight/early-morning updates — derive time-of-day gating from a ticking clock, not a mount-time constant.
- Past-run identifiers (single-day RID) should offer a direct link to today's run via the stable UID, not just a corridor-level fallback.

## Failed / Reverted / Do-Not-Repeat
- **Keying Suspense/filter containers on values that change with user interaction (window, cityId, validDate) caused full remounts wiping search, operator, carriage-size, and fault filters.** — React treats a changed key as a new element and discards all child state. *(Revisit: Any component whose key includes a user-controllable value that also exists in URL/state.)*
- **Navigation links built without scroll={false} or param preservation silently dropped filters and snapped to top.** — Next.js <Link> defaults to scroll restoration; href built from only the component's own param drops siblings. *(Revisit: Any new tab/filter component that builds href from a subset of current searchParams.)*
- **Pre-existing eslint errors in AdSlot.tsx and useLiveStream.ts remained untouched.** — Out of scope for continuity fixes; flagged but not addressed. *(Revisit: Next lint-cleanup pass.)*
