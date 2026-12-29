---
date: 2026-12-23
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Replaced monolithic full-page loading.tsx skeletons with atomic, streaming <Suspense> boundaries and shared route shells across raily.co.uk so already-known UI (headings, station/operator links, breadcrumbs, tabs, window/date controls, forms, static tables/guides) renders and becomes interactive immediately while only pending data regions show skeletons. Deployed to production (192.168.0.162) with all verification passing."
tags: [ux-product, performance, loading-states, suspense, streaming, nextjs, raily]
commits: [28dfab2, dcdf687, b674114, 42cc038, 10fc41b]
conversation_id: 480899b8-d1ce-41b2-b6fb-01d1ddfebbc4
portfolio_ref: null
---
# Raily Atomic Suspense Loading States Replace Full-Page Skeletons

**Bottom Line:** Replaced monolithic full-page loading.tsx skeletons with atomic, streaming <Suspense> boundaries and shared route shells across raily.co.uk so already-known UI (headings, station/operator links, breadcrumbs, tabs, window/date controls, forms, static tables/guides) renders and becomes interactive immediately while only pending data regions show skeletons. Deployed to production (192.168.0.162) with all verification passing.

# Raily Atomic Suspense Loading States Replace Full-Page Skeletons

## Bottom Line
Replaced monolithic full-page `loading.tsx` skeletons with atomic, streaming `<Suspense>` boundaries and shared route shells across raily.co.uk so already-known UI renders and becomes interactive immediately while only pending data regions show skeletons.

## Key Changes

### Shared Corridor Shell
- **`src/app/crowding/[slug]/layout.tsx`** + **`CorridorShell.tsx`**: Resolves corridor synchronously from `stations.json`, rendering header, clickable station links, reverse/pin controls, and tabs with zero DB calls. Returns HTTP 404 before streaming for invalid slugs.
- Both `/crowding/[slug]/loading.tsx` and `/crowding/[slug]/history/loading.tsx` now render body-only skeletons so switching tabs keeps header and nav mounted.

### Atomic Skeleton Components (`PageSkeletons.tsx`)
- `KpiGridSkeleton`, `TripListSkeleton`, `TableBodySkeleton`, per-section body skeletons, `HomeReturningSkeleton`
- All follow accessibility rules: `aria-busy="true"`, `aria-hidden="true"`, `inert`, `raily-skeleton`, `raily-skeleton-surface`

### Fast Header Helpers (`profiles.ts`)
- Cached `getRouteHeaderBySlug`, `getTrainHeaderById`, `resolveTrainClassSlug` for immediate 404 validation and header streaming

### Streaming Suspense Boundaries
Applied across 14+ routes: `/`, `/crowding`, `/crowding/[slug]`, `/crowding/[slug]/history`, `/station/[code]`, `/stats`, `/operator/[toc]`, `/trains`, `/reliability`, `/delay-repay`, `/journey`, `/random-ride`, `/route/[slug]`, `/train/[id]`, `/train-class/[slug]`

### Lazy Tab Loading
- `/train/[id]`: `TripLiveAndHistoryView.tsx` shows History & carriages tab immediately, lazily fetches `/api/commute/trip-history` on selection
- `/delay-repay`, `/journey`: static content renders immediately with zero DB waits
- `/station/[code]`: station header renders immediately; crowding and timetable stream independently

## Verification
- `npm run typecheck`: 0 errors
- `npx eslint` on 26 touched files: 0 errors, 0 warnings
- `npm test`: 200/200 passed
- `npm run build`: succeeded (Next.js 16.4.6 Turbopack)
- Production deploy: PM2 `raily-web` online, health checks HTTP 200

## Commits Deployed
- `28dfab2` — perf(loading): replace full-page skeletons with atomic streaming Suspense shells
- `dcdf687` — chore: remove unused legacy components, dead API routes, obsolete CSS
- `b674114` — style: unify legacy pages to max-w-4xl monochrome design system
- `42cc038` — perf(crowding,station): move secondary timetable/reliability panels to lazy in-page tabs
- `10fc41b` — chore(seo,content): fix redirect links, update trust/data disclosures, add crowding guides

## Negative Knowledge
- Full-page loading skeletons block interaction with already-known UI — always use atomic per-region Suspense boundaries
- Pre-existing lint errors in `AdSlot.tsx`, `useLiveStream.ts`, `FeedbackWidget.tsx` remain unaddressed

## Timeless Invariants
- Full-page loading skeletons block interaction with already-known UI; atomic per-region Suspense boundaries let static/shared content render and become clickable immediately while only pending data regions show skeletons.
- Shared route shells (layout.tsx) that resolve synchronously from static data (e.g. stations.json) can render headers, nav, and tabs with zero DB calls, returning 404 before streaming for invalid slugs.
- Cached fast-header helpers (getRouteHeaderBySlug, getTrainHeaderById, resolveTrainClassSlug) let detail pages validate 404s and stream full headers immediately before heavier queries.
- Lazy in-page tabs (e.g. TripLiveAndHistoryView) should show the tab immediately and lazily fetch data on selection rather than blocking the whole page.
- Skeleton components must follow accessibility/surface rules: aria-busy, aria-hidden, inert, and dedicated skeleton CSS classes.

## Failed / Reverted / Do-Not-Repeat
- **Full-page loading.tsx skeletons blocked all interaction while waiting for all data to load, even for already-known static content.** — Monolithic loading states treated the entire page as pending, hiding headings, nav, tabs, and forms that could have been rendered immediately from static data. *(Revisit: If new routes are added, ensure they use atomic Suspense boundaries rather than full-page loading skeletons.)*
- **Pre-existing lint errors in AdSlot.tsx, useLiveStream.ts, FeedbackWidget.tsx (3 errors, 1 warning) were not addressed in this change.** — These were pre-existing issues in untouched files; the atomic loading state work did not introduce them but also did not fix them. *(Revisit: When touching these files for other reasons, fix the pre-existing lint errors.)*
