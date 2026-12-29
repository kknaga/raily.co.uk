---
date: 2026-12-19
site: raily
subject: seo
status: current
superseded_by: null
bottom_line: "Raily's live sitemap (https://raily.co.uk/sitemap.xml) is dynamically generated from src/app/sitemap.ts and was verified at 1,322 URLs (179 KB). Google Search Console (sc-domain:raily.co.uk) had discovered all 1,322 pages with 0 errors/warnings; Bing Webmaster Tools lagged at 719 discovered URLs (~600 fewer, roughly the /crowding/[slug] and /crowding/[slug]/history set). Audit found /random-ride was an indexable page (canonical: /random-ride) missing from staticPaths; it was added, committed (357257b), and deployed, bringing the sitemap to 1,323 URLs. No GSC/Bing resubmit was triggered per user instruction."
tags: [sitemap, google-search-console, bing-webmaster-tools, indexing, raily, nextjs, deploy]
commits: [357257b]
conversation_id: 0e194e85-d968-4972-844f-53cd8ab94c83
portfolio_ref: null
---
# Raily Sitemap Audit: GSC vs Bing Discovery Gap

**Bottom Line:** Raily's live sitemap (https://raily.co.uk/sitemap.xml) is dynamically generated from src/app/sitemap.ts and was verified at 1,322 URLs (179 KB). Google Search Console (sc-domain:raily.co.uk) had discovered all 1,322 pages with 0 errors/warnings; Bing Webmaster Tools lagged at 719 discovered URLs (~600 fewer, roughly the /crowding/[slug] and /crowding/[slug]/history set). Audit found /random-ride was an indexable page (canonical: /random-ride) missing from staticPaths; it was added, committed (357257b), and deployed, bringing the sitemap to 1,323 URLs. No GSC/Bing resubmit was triggered per user instruction.

# Raily Sitemap Audit: GSC vs Bing Discovery Gap

**Scope:** site (raily) · **Subject:** seo · **Date:** 2026-12-19 · **Commit:** 357257b

## Bottom line
Raily's live sitemap (`https://raily.co.uk/sitemap.xml`) is dynamically generated from `src/app/sitemap.ts` and was verified at **1,322 URLs (179 KB)**. Google Search Console had discovered all 1,322 pages (0 errors/warnings); Bing Webmaster Tools lagged at **719** discovered URLs (~600 fewer, roughly the `/crowding/[slug]` and `/crowding/[slug]/history` set). Audit found `/random-ride` was an indexable page (canonical: `/random-ride`) missing from `staticPaths`; it was added, committed, and deployed, bringing the sitemap to **1,323** URLs. No GSC/Bing resubmit was triggered per user instruction.

## Search engine status

| Property | Submitted sitemap | Status | Last submitted | Last read/crawl | Discovered |
|---|---|---|---|---|---|
| GSC `sc-domain:raily.co.uk` | `https://raily.co.uk/sitemap.xml` | Success (0 err, 0 warn) | Nov 27 2026 | Dec 19 2026 | **1,322** (exact match) |
| Bing Webmaster Tools | `https://raily.co.uk/sitemap.xml` | Success (0 err, 0 warn) | Nov 28 2026 | Dec 17 2026 | **719** (~600 behind) |

## Live sitemap composition (1,322 URLs, 179 KB)
- 13 static pages (`/`, `/crowding`, `/stats`, `/stations`, `/journey`, `/delay-repay`, `/reliability`, `/trains`, `/guides`, `/about`, `/contact`, `/privacy`, `/terms`)
- 6 guides (all in `src/lib/rail/guides.ts`)
- 29 operators (`/operator/[toc]`)
- 600 crowding pages (300 `/crowding/[slug]` + 300 `/crowding/[slug]/history`)
- 400 routes (`/route/[slug]`)
- 200 stations (`/station/[code]`)
- 74 train classes (`/train-class/[slug]`)

## Gaps found
- `/random-ride` (`src/app/random-ride/page.tsx`) is indexable with `canonical: /random-ride` but was **missing** from `staticPaths` in `sitemap.ts`. (Other excluded routes — `/cancellations`, `/delays`, `/journeys`, `/operators`, `/punctuality` — are permanent redirects to `/reliability`, so correctly omitted.)
- No entries include `<lastmod>` (optional, but helpful for crawl prioritization).

## Changes & deploy
- Added `{ path: "/random-ride", priority: 0.8 }` to `staticPaths` in `src/app/sitemap.ts` (after `/guides`, before `/about`).
- `npm run typecheck` passed (exit 0). Committed on `main` as `357257b` ("Add /random-ride to sitemap").
- Synced only `src/app/sitemap.ts` via `scp` to `192.168.0.162:/home/kkmet/raily/src/app/sitemap.ts` to avoid overwriting server working-tree edits.
- Rebuilt (`npm run build`) and restarted `raily-web` (`sudo pm2 restart raily-web`); `raily-worker` left untouched.

## Verification
- Origin `http://127.0.0.1:3007/sitemap.xml`: 1 match for `https://raily.co.uk/random-ride`, **1,323** total `<loc>` entries.
- `sudo pm2 list`: `raily-web` and `raily-worker` both `online`.
- Public `https://raily.co.uk/sitemap.xml`: HTTP/2 200 (after a transient 502 right after restart), 1 match for `/random-ride`, **1,323** total `<loc>` entries.
- No browser session or sitemap resubmission was performed.

## Negative knowledge / do-not-repeat
- **Bing lags GSC** in discovering new URL sets (~600 URLs behind here). A manual Bing resubmit would prompt a full re-read; not done per user instruction.
- **Indexable pages with self-referencing canonicals must be in `staticPaths`** or they silently fall out of the sitemap (`/random-ride` was the omission).
- **Transient 502** on the public sitemap immediately after `pm2 restart` is expected brief downtime; resolves on its own.

## Timeless invariants
- `sitemap.ts` is the single source of truth; the deployed server file must match the local file or the live sitemap diverges.
- GSC discovers new URLs faster than Bing Webmaster Tools.
- Routes that are permanent redirects to `/reliability` are correctly excluded from the sitemap.

## Timeless Invariants
- A dynamically generated Next.js sitemap.ts is the single source of truth; the deployed server file must match the local file or the live sitemap diverges.
- GSC discovers new URLs faster than Bing Webmaster Tools; Bing can lag hundreds of URLs behind without a manual resubmit.
- Indexable pages with a self-referencing canonical must be listed in staticPaths or they silently fall out of the sitemap.
- Routes that are permanent redirects (e.g. /cancellations, /delays, /journeys, /operators, /punctuality -> /reliability) are correctly excluded from the sitemap.

## Failed / Reverted / Do-Not-Repeat
- **Bing Webmaster Tools discovered only 719 of 1,322 URLs (~600 fewer), roughly matching the /crowding/[slug] and /crowding/[slug]/history set.** — Bing had not re-read the full sitemap since its last crawl (Dec 17); it lags GSC in discovering newly added URL sets. *(Revisit: A manual resubmit in Bing Webmaster Tools would prompt it to re-read the full 1,322 URLs; not done per user instruction.)*
- **/random-ride was indexable (canonical: /random-ride) but absent from the sitemap.** — It was not listed in staticPaths in sitemap.ts; the other excluded routes were permanent redirects to /reliability, so only /random-ride was a genuine omission. *(Revisit: Fixed by adding /random-ride to staticPaths; verify future indexable pages are enumerated in staticPaths.)*
- **Transient HTTP 502 on the public sitemap immediately after pm2 restart.** — Expected brief downtime during the raily-web restart; resolved on its own to HTTP/2 200. *(Revisit: None — transient; no action needed.)*
