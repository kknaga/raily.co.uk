---
date: 2026-12-14
site: raily
subject: monetization
status: current
superseded_by: null
bottom_line: "raily.co.uk was rejected by AdSense for 'Low value content' due to thin programmatic pages (~1,400+ DB-generated route/station/class pages with tables but no prose), missing trust pages, and www/apex duplication. Remediation shipped in commit f52d909: www→apex 301 redirect, indexable privacy page, new /contact /terms /guides pages, data-driven editorial summaries on programmatic pages, and sitemap quality thresholds. Wait 2-4 weeks for GSC recrawl before re-applying."
tags: [adsense, raily, seo, content-quality, trust-pages, canonicalization, sitemap, nextjs]
commits: [f52d909]
conversation_id: 0a8e25e2-e6f1-40c5-8759-ecd6143dd10d
portfolio_ref: null
---
# Raily AdSense Low-Value-Content Remediation Playbook

**Bottom Line:** raily.co.uk was rejected by AdSense for 'Low value content' due to thin programmatic pages (~1,400+ DB-generated route/station/class pages with tables but no prose), missing trust pages, and www/apex duplication. Remediation shipped in commit f52d909: www→apex 301 redirect, indexable privacy page, new /contact /terms /guides pages, data-driven editorial summaries on programmatic pages, and sitemap quality thresholds. Wait 2-4 weeks for GSC recrawl before re-applying.

# Raily AdSense 'Low Value Content' Remediation

**Site:** raily.co.uk · **Commit:** f52d909 · **Deployed:** raily-web @ 192.168.0.162

## Root Cause
AdSense rejected raily for **Low value content**. Three compounding causes:
1. **Thin programmatic pages** — sitemap.ts exposed ~1,400+ DB-generated pages (1,000 routes, 300 stations, 100 train classes) that were tables/badges/metric cards with almost no original prose.
2. **Missing/non-indexable trust pages** — no /contact, /terms; /privacy was `noindex`.
3. **www/apex duplication** — GSC showed both `raily.co.uk` and `www.raily.co.uk` indexed for the same paths, splitting authority.

## Data Signals (GSC/GA4 90d)
| Page | Users | Avg time | Engagement |
|---|---|---|---|
| `/` | 51 | 10.5s | 28.8% |
| `/journey` | 34 | 184s | 57.8% |
| `/delay-repay` | 7 | 109s | 87.5% |
| `/route/...` | — | 54–288s | ~100% |

Top GSC pages had only **1–6 clicks over 90 days**. Real search intent clustered around: route disruptions/reliability, Delay Repay, train classes (class 376 = 57 impressions), operator punctuality (/operator/SW 311 impr, /operator/SE 160 impr).

## Changes Shipped
- **Canonicalization:** `next.config.ts` permanent 301 `www.raily.co.uk/:path*` → `raily.co.uk/:path*`; staticCache headers for /contact, /terms, /guides.
- **Trust pages:** removed `noindex` on /privacy; added /contact (contact@raily.co.uk), /terms (informational-only + OGL3 attribution); humanized /about with 'who runs the site'.
- **Original content:** new /guides index + /guides/[slug] UK rail guides; expanded /delay-repay editorial section.
- **Data-driven prose:** `editorial.ts` generates plain-English 2-paragraph summaries from live PostgreSQL on route/operator/train-class pages.
- **Sitemap tuning:** added guides/contact/privacy/terms; tightened programmatic inclusion (`HAVING SUM(d.total_runs) >= 50`, LIMIT 400 routes, LIMIT 200 stations).

## Verification
`npm test` 93/93 passing, typecheck/lint/build clean. Live HTTP 200 on all new pages; HTTP 308 from www→apex confirmed.

## Do-Not-Repeat / Timing
- **Do not re-apply to AdSense immediately.** With 1–6 clicks/page over 90 days, instant re-application is the top cause of repeat rejection. Wait **2–4 weeks** for GSC recrawl of the updated sitemap and consolidated canonicals.
- Programmatic/directory sites need original prose per page, not just tables — low text-to-UI ratio is the automated reviewer's thin-content trigger.

## Timeless Invariants
- AdSense 'Low value content' rejection on programmatic/directory sites is driven by low text-to-UI ratio: DB-generated pages with tables/badges but no original prose read as thin to automated reviewers.
- Trust pages (About, Contact, Privacy, Terms) must be indexable and linked in footer — a noindex on /privacy is a red flag to reviewers.
- www vs apex duplication splits link authority; a permanent 301 from www to apex is required before re-applying to AdSense.
- Re-applying to AdSense immediately after fixes, while organic clicks are still 1-6/page over 90 days, is the most common cause of repeat rejection — wait 2-4 weeks for recrawl.
