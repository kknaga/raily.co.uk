# raily.co.uk — audits

## Current Truth & Invariants
- Backfilled from historical conversations; verify live code/metrics before assuming invariants are still current.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-23 | Raily's post-pivot crowding pages were cohesive but ~half the site still carried pre-pivot v1 layout, stale copy, and duplicate corridor URL | Backfilled | 10fc41b, 42cc038, b674114, dcdf687 | [raily-full-site-cleanup-unification-audit](studies/2026-12-23-raily-full-site-cleanup-unification-audit.md) |

## Failed / Reverted / Do-Not-Repeat
- **Full `npm run lint` reports 3 pre-existing errors/warnings in untouched files (AdSlot.tsx, useLiveStream.ts, FeedbackWidget.tsx).** — These predate the cleanup and were intentionally left alone; scoped eslint on new files passes clean.
- **Stale `.next/types` cache caused false typecheck errors.** — Next.js type cache not invalidated after route/component changes.
- **TimeScrubber.tsx (unused component) survived the initial dead-code identification.** — Only surfaced during the final grep gap audit, not the first pass.
- **Pre-existing PostCSS warning on `:interest-source` in globals.css.** — Untouched by this cleanup; not introduced here.

## Open Questions & Revisit Triggers
- None recorded yet.
