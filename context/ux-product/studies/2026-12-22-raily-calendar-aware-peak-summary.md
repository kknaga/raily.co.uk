---
date: 2026-12-22
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Added a subtle, single-line, calendar-aware peak crowding summary to raily.co.uk route/crowding/journey pages. The feature uses UK bank holiday calendars (Scotland vs England & Wales), deterministic school holidays, and special-day intelligence to tell users which departure windows to avoid and how often trains run close to full. Implemented with Empirical Bayes blending, weekday pooling, and gap bridging for robust peak detection. 175/175 tests pass, deployed at 66511b9."
tags: [raily, peak-crowding, uk-calendar, empirical-bayes, ux, historical-data, bank-holidays, school-holidays]
commits: [66511b9, 6691424]
conversation_id: 672d069b-8445-410d-b59b-cb96dc3c58b9
portfolio_ref: null
---
# Raily Calendar-Aware Route Peak Crowding Summary Feature

**Bottom Line:** Added a subtle, single-line, calendar-aware peak crowding summary to raily.co.uk route/crowding/journey pages. The feature uses UK bank holiday calendars (Scotland vs England & Wales), deterministic school holidays, and special-day intelligence to tell users which departure windows to avoid and how often trains run close to full. Implemented with Empirical Bayes blending, weekday pooling, and gap bridging for robust peak detection. 175/175 tests pass, deployed at 66511b9.

# Raily Calendar-Aware Route Peak Crowding Summary

## What Was Built
A subtle, single-line, calendar-aware peak crowding summary added to `/crowding/[slug]`, `/route/[slug]`, and `/journey` pages on raily.co.uk. Tells users which departure windows to avoid and how often trains run close to full, adapting to UK bank holidays, school vacations, and special days.

## Architecture
- **`uk-calendar.ts`** — Pure logic module: Scotland vs England & Wales bank holiday calendars, deterministic school holidays & half-terms, getaway days, Mother's Day, Black Friday, pre-Christmas, Twixmas, festive shutdowns. Exports `describeUkTravelDay()` and `formatPeakSummaryDayHeading()`.
- **`corridor-peak-summary.ts`** — Peak detection using Empirical Bayes blending, weekday pooling, gap bridging, mega-span trimming.
- **`CorridorLivePicker.tsx`** — Attaches `dayPeakSummary` in block mode only; runs in parallel with stop fetching; catches errors so it never breaks live departures.

## Key Design Decisions
- Plain muted typographic text with underlined inline jump buttons — no wrapper box/card/border.
- Pure calendar logic kept server-side to prevent `pg` leaking into client bundles.
- Scotland has distinct bank holidays (2nd January, Scottish August BH, no Easter Monday) — never assume single UK calendar.
- Getaway days checked BEFORE school holidays to prevent masking.

## Bug Found During Verification
`isEasterHolidayWeekday()` had `daysAfterEm >= 1` instead of `>= 0`, causing Easter Monday in Scotland to return `'normal'` instead of `'easter_holiday'`. Caught by new unit tests.

## Live Spot-Check Results (2026-12-22)
| Route | Date | Pattern | Peak Avg | Busy (70%+) | Close to Full (85%+) | Samples |
|-------|------|---------|----------|-------------|----------------------|---------|
| STL→LST | Dec 22 (Christmas week) | quiet | 44% | 11% | 5% | 8,486 |
| STL→LST | Oct 20 (normal Tue) | busy | 61% | 31% | 22% | 8,486 |
| LBG→CHX | Dec 22 (Christmas week) | moderate | 45% | 7% | 5% | 14,162 |
| PAD→RDG | Dec 22 (Christmas week) | busy | 61% | 38% | 4% | 3,337 |

## Verification
- 175/175 tests passed, typecheck clean, eslint clean, build succeeded.
- Deployed at `66511b9` (includes `6691424`), PM2 online, health endpoint 200, SSR confirmed.

## Negative Knowledge
- Off-by-one boundary bug (`>= 1` vs `>= 0`) in calendar logic — always test exact boundary dates.
- Live DB unreachable from dev inspection script — verified via unit tests instead.

## Timeless Invariants
- Keep pure logic (calendar, peak detection) in server-side modules so client components never pull in `pg` or DB drivers.
- Run new feature queries in parallel with existing data fetching and wrap in try/catch so a new feature can never break the primary page render.
- Use Empirical Bayes blending for sparse historical crowding data to avoid overfitting on low-sample routes/days.
- Check bank-holiday getaway days BEFORE school holidays in calendar logic, otherwise getaway surges get masked by the school-holiday classification.
- Scotland has a distinct bank holiday calendar (2nd January, Scottish August BH, no Easter Monday) — never assume a single UK calendar.

## Failed / Reverted / Do-Not-Repeat
- **Easter Monday in Scotland was misclassified as 'normal' instead of 'easter_holiday'** — Off-by-one in `isEasterHolidayWeekday()`: used `daysAfterEm >= 1` instead of `>= 0`, excluding Easter Monday itself from the holiday window. *(Revisit: Any future calendar boundary logic should be tested at exact boundary dates (day 0, last day).)*
- **Live database was unreachable from the one-off inspection script during development** — Network/environment constraint, not a code bug — SQL query verified via TypeScript/build checks and unit tests instead. *(Revisit: If DB connectivity becomes a recurring issue, investigate network config or use a local test DB.)*
