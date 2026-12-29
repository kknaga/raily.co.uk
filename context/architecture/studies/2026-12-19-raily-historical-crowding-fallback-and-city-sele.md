---
date: 2026-12-19
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Raily now fills empty non-live train pages with calendar-aware historical crowding rendered in muted gray (green = live, gray = historical), and adds a site-wide UK city selector. Key discovery: ~11 of ~19 UK rail operators publish crowding data; SW, LNER, GWR, Avanti, EMR, ScotRail, TfW, TPE, c2c publish none, so historical fallback is impossible for those routes and the UI must degrade gracefully rather than invent numbers."
tags: [raily, historical-crowding, empirical-bayes, uk-calendar, city-selector, deploy, negative-knowledge]
commits: [d8dbba6, 1e93577, a50004f]
conversation_id: 73c841aa-fc03-461b-8b66-0061e8ca7537
portfolio_ref: null
---
# Raily Historical Crowding Fallback and City Selector

**Bottom Line:** Raily now fills empty non-live train pages with calendar-aware historical crowding rendered in muted gray (green = live, gray = historical), and adds a site-wide UK city selector. Key discovery: ~11 of ~19 UK rail operators publish crowding data; SW, LNER, GWR, Avanti, EMR, ScotRail, TfW, TPE, c2c publish none, so historical fallback is impossible for those routes and the UI must degrade gracefully rather than invent numbers.

# Raily: Historical Crowding Fallback + Site-Wide City Selector

**Date:** 2026-12-19 · **Site:** raily.co.uk · **Commits:** d8dbba6, 1e93577 (server HEAD lagged at a50004f)

## Bottom line
Non-live trains now show **calendar-aware historical crowding in muted gray** (green = live, gray = historical, no extra text lines). A site-wide **UK city selector** (default All UK) scopes stats/reliability/crowding/trains/homepage. Critical discovery: **only ~11 of ~19 UK operators publish crowding data** — the rest can never show historical fallback.

## Operators WITH crowding data (11)
`XR, SE, SN, TL, GN, GX, LO, CH, NT, XC, LE`

## Operators with ZERO crowding data (negative knowledge)
`SW, LNER, GWR, Avanti, EMR, ScotRail, TfW, TPE, c2c` — publish no loading/crowding rows in Darwin or RDM. Example: `london-waterloo-to-exeter-st-davids` (SW) = 139 service_runs, **0** with loading, **0** crowding_stop_rollups, **0** crowding_uid_profiles. UI must degrade to empty outline, never invent numbers.

## Historical crowding resolver (empirical Bayes)
- Blends same-calendar-month rows (`crowding_stop_rollups`) with all-year rows (`crowding_slot_profiles`), **K = 6** credibility weighting.
- Cached: `ttlSec 600`, `swrSec 1800`.
- **Fallback priority:** exact `route_id` -> same-direction `corridorRouteIds` -> neighbor `slot_30m ±1` -> Saturday (×0.85) on bank holidays -> `crowding_uid_profiles` (only if `allowUidProfile`) -> station-level.
- Coach counts isolated so different-length formations are never averaged; preserves `coachClass`/`toiletType`.

## UK calendar demand context (uk-calendar.ts)
- Year-agnostic England & Wales bank holidays (Gregorian Easter + Christmas/Boxing/New Year substitute rules).
- **Suppresses** historical estimates entirely on Christmas Day (12-25) & Boxing Day (12-26).
- Bank Holidays -> Sunday pattern (`effectiveDow=6`) with scaled demand; blocks weekday UID profile leakage.
- Christmas Eve tapers to 0.55 after 18:00; handles NYE, Twixmas (12-27–12-30), pre-Christmas (12-18–12-23), post-New-Year (01-02–01-03), Easter & August school holidays, within-month payday cycles (days 25–31 / 1–3 boost, 12–21 dip).

## City selector (1e93577)
- 37 verified UK cities/airports (12 featured hubs + 25 regional), all mapped to verified CRS codes/TIPLOCs. Fixed Brighton `PRT` -> `PRP` (Preston Park) typo.
- Persisted via `raily_city` cookie + `localStorage` (`raily:city:v1`), cross-tab sync, live client subscription.
- `getServerSiteCityId()` only called inside `force-dynamic` pages — static pages stay prerendered.
- Native `<dialog>` hub atlas with instant search; destination-plate pill in header + nav drawer scope card.

## Deploy / infra notes
- Server `192.168.0.162` (`/home/kkmet/raily`) synced via rsync; `raily-web` online 198.9mb, `raily-worker` online 280.8mb; health ok, consist+darwin feeds healthy.
- **Server git HEAD lags origin/main** (no GitHub SSH key for `git fetch`); rsync of committed files makes `git status` show spurious 'modified' files — not a caching bug.

## Verification
- Tests 130 -> 132 passing; typecheck/lint/build clean (1 pre-existing warning in FeedbackWidget.tsx).

## Action items / open questions
- Consider hiding empty carriage diagram box entirely on `/route/[slug]` for zero-data operators (SW etc.) instead of showing empty `—` boxes.

## Timeless Invariants
- Color semantics: green/colored = live, muted gray = historical. No explanatory text lines added to main views; the muted-gray legend lives only inside the collapsed '?' help popover.
- Historical fallback must never fabricate numbers when an operator publishes zero crowding rows — fall back to empty outline, not invented data.
- Static pages must stay statically prerendered; getServerSiteCityId() is only called inside force-dynamic pages.

## Failed / Reverted / Do-Not-Repeat
- **Expecting historical crowding to appear on SW-operated routes (e.g. london-waterloo-to-exeter-st-davids).** — SW publishes zero loading/crowding rows in Darwin/RDM; no historical source exists to fall back on. *(Revisit: Only if SW begins publishing crowding data, or a third-party crowding source is added.)*
- **Treating empty non-live route pages as a caching bug.** — Root cause was missing operator crowding data, not cache; server git HEAD also lags origin/main due to no SSH key for git fetch. *(Revisit: n/a — resolved by understanding data availability.)*
- **Naive day-of-week historical averaging.** — Holidays (Christmas/Boxing Day), school holidays, Easter, and within-month payday cycles distort normal traffic; must be suppressed or scaled. *(Revisit: n/a — handled by uk-calendar.ts.)*
