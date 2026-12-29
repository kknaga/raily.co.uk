---
date: 2026-12-23
site: raily
subject: audits
status: current
superseded_by: null
bottom_line: "Raily's post-pivot crowding pages were cohesive but ~half the site still carried pre-pivot v1 layout, stale copy, and duplicate corridor URLs. A 7-phase cleanup (4 tiered commits) unified all 28 routes to a monochrome max-w-4xl design, moved secondary content into truly-lazy in-page tabs (zero default JS/SSR bloat), fixed SEO/nav/sitemap/robots/llms.txt, and deleted 9 unused components + dead API routes (-3,088 lines). Final state: typecheck 0 errors, 200/200 tests pass, clean build with all 17 static/SSG routes prerendered."
tags: [raily, audit, seo, architecture, ux-product, performance, nextjs, dead-code]
commits: [10fc41b, 42cc038, b674114, dcdf687]
conversation_id: 4795fbac-7064-4752-9885-4b80615ab4ce
portfolio_ref: null
---
# Raily Full Site Cleanup: Lazy Tabs, Design Unification, Dead-Code Sweep

**Bottom Line:** Raily's post-pivot crowding pages were cohesive but ~half the site still carried pre-pivot v1 layout, stale copy, and duplicate corridor URLs. A 7-phase cleanup (4 tiered commits) unified all 28 routes to a monochrome max-w-4xl design, moved secondary content into truly-lazy in-page tabs (zero default JS/SSR bloat), fixed SEO/nav/sitemap/robots/llms.txt, and deleted 9 unused components + dead API routes (-3,088 lines). Final state: typecheck 0 errors, 200/200 tests pass, clean build with all 17 static/SSG routes prerendered.

# Raily Full Site Cleanup: Lazy Tabs, Design Unification, Dead-Code Sweep

**Scope:** raily.co.uk (Next.js App Router, 28 page routes)
**Commits:** `10fc41b` (SEO/content), `42cc038` (lazy tabs), `b674114` (design unification), `dcdf687` (dead-code sweep, -3,088 lines)

## Bottom Line
After the crowding pivot, raily.co.uk "felt like two different sites stitched together." Core crowding pages were cohesive (quiet monochrome, max-w-3xl/4xl, borderless dividers, `--train-ink` + live green) but ~half the site still carried pre-pivot v1 layout, stale copy, and duplicate corridor URLs. A 7-phase cleanup unified all routes, moved secondary content into truly-lazy in-page tabs, fixed SEO/nav, and deleted dead code.

## Key Findings
- **Duplicate corridor URLs fragmented SEO:** `/crowding/[slug]` (new canonical), `/route/[slug]` (legacy max-w-6xl, also rendering CorridorLivePicker), and `/journey` (also rendering CorridorLivePicker) competed for the same station pairs. Sitemap indexed up to 400 `/route` + 300 `/crowding` + 300 `/crowding/history` for identical pairs.
- **Stale internal links:** nav/footer/breadcrumbs/sitemap/robots/llms.txt still pointed at legacy 308 routes (`/stations`, `/operators`, `/punctuality`) instead of consolidated `/reliability?tab=...` and `/crowding`.
- **Dead code:** 9 unused components (incl. `TimeScrubber.tsx`, caught only in final gap audit); `SectionExplorers.tsx` had 5 of 6 explorers dead; unused `/api/search`, `/api/commute/busiest-now`, `.rail-stripe` CSS.

## Changes Made (7 phases)
1. **SEO/nav:** repointed all internal links off 308 routes; added `/stats` to footer.
2. **Content accuracy:** rewrote `/about` (live vs historical crowding, RDM + TfL NUMBAT attribution), `/privacy` (full localStorage/cookie disclosure), `/terms`; added 2 crowding guides.
3. **Truly-lazy tabs:** `CorridorReliabilityPanel` (via `/api/corridor-reliability`) + `StationTimetablePanel` (via `?includeProfile=1` on `/api/station-board`), both `next/dynamic({ssr:false})`, loaded only on click — zero default JS/SSR bloat.
4. **Design unification:** all pages/skeletons → `max-w-4xl`, `text-2xl sm:text-3xl`, borderless dividers, monochrome `--train-ink`; eliminated `--rail-blue`, `border-l-4`, `border-t-2`, hover scale/translate.
5. **Dedup:** `noindex, follow` on `/route/[slug]` and `/journey`; removed duplicate CorridorLivePicker; CitySelector parity on `/journey`, `/delay-repay`, `/random-ride`.
6. **Dead code:** deleted 9 components, trimmed SectionExplorers to TrainsExplorer, removed unused API routes/search module/CSS (-3,088 lines).
7. **Verification:** typecheck 0 errors, 200/200 tests pass, clean build (17 static/SSG routes prerendered), grep gap audit clean.

## Timeless Invariants
- After a pivot, the new core pages are the canonical source of truth; merge old "nice-to-have" content into hidden in-page tabs rather than deleting or giving new URLs.
- Duplicate/overlapping URLs for the same entity fragment SEO — pick one canonical, noindex/follow the rest.
- Hidden-by-default tabs via `next/dynamic({ssr:false})` keep content reachable by users while staying out of default JS/SSR bundles and crawler surface.
- A tracked checklist + final grep gap audit is the reliable way to guarantee a "full cleanup" covers everything.

## Negative Knowledge
- Full `npm run lint` still flags 3 pre-existing issues in untouched files (`AdSlot.tsx`, `useLiveStream.ts`, `FeedbackWidget.tsx`) — left alone intentionally.
- Stale `.next/types` cache caused phantom typecheck errors — clear it after refactors.
- `TimeScrubber.tsx` survived first-pass dead-code identification; only caught in final gap audit.
- Pre-existing PostCSS warning on `:interest-source` in globals.css (untouched).

## Timeless Invariants
- When a site pivots, the new core pages become the canonical source of truth; old 'nice-to-have' content should be merged into hidden in-page tabs rather than deleted or given new URLs.
- Duplicate/overlapping URLs for the same entity (e.g. /route/[slug] vs /crowding/[slug] vs /journey) fragment SEO and confuse users — pick one canonical and noindex/follow the rest.
- Hidden-by-default tabs loaded via next/dynamic({ssr:false}) keep secondary content reachable by users while staying out of default JS/SSR bundles and out of agent/crawler surface.
- A tracked checklist file updated as you go, plus a final grep gap audit, is the reliable way to guarantee a 'full cleanup' actually covers everything.

## Failed / Reverted / Do-Not-Repeat
- **Full `npm run lint` reports 3 pre-existing errors/warnings in untouched files (AdSlot.tsx, useLiveStream.ts, FeedbackWidget.tsx).** — These predate the cleanup and were intentionally left alone; scoped eslint on new files passes clean. *(Revisit: Fix when doing a dedicated lint-hygiene pass.)*
- **Stale `.next/types` cache caused false typecheck errors.** — Next.js type cache not invalidated after route/component changes. *(Revisit: Clear .next/types whenever typecheck reports phantom errors after refactors.)*
- **TimeScrubber.tsx (unused component) survived the initial dead-code identification.** — Only surfaced during the final grep gap audit, not the first pass. *(Revisit: Always run a final grep-based gap audit; first-pass dead-code lists are incomplete.)*
- **Pre-existing PostCSS warning on `:interest-source` in globals.css.** — Untouched by this cleanup; not introduced here. *(Revisit: Investigate the invalid selector when auditing CSS.)*
