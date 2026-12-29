# raily.co.uk — seo

## Current Truth & Invariants
- Backfilled from historical conversations; verify live code/metrics before assuming invariants are still current.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-19 | Raily's live sitemap (https://raily.co.uk/sitemap.xml) is dynamically generated from src/app/sitemap.ts and was verified at 1,322 URLs (179  | Backfilled | 357257b | [raily-sitemap-gsc-bing-audit](studies/2026-12-19-raily-sitemap-gsc-bing-audit.md) |
| 2026-12-18 | Updated llms.txt with station codes (PAD, EUS, KGX, RDG) and sitemap.xml reference | Backfilled | 038cf78d, c3f25fb2, 4a37220, 2ff8211 | [llms-txt-portfolio-standardization-agent-readine](studies/2026-12-18-llms-txt-portfolio-standardization-agent-readine.md) |
| 2026-12-19 | raily.co.uk had /robots.txt redirect and /journey query rules flagged in the audit. Already downloaded cleanly in GSC on 2026-12-19 with 0 e | Backfilled | c3c3a9b, 7978e86f, 51a81cb, e4d1999 | [portfolio-indexing-crawler-audit-48h](studies/2026-12-19-portfolio-indexing-crawler-audit-48h.md) |

## Failed / Reverted / Do-Not-Repeat
- **thecarpicker.com had a bogus robots.txt entry submitted as a sitemap in GSC since Oct 2023, causing only 822 URLs to be discovered.** — A robots.txt file was mistakenly submitted as a sitemap entry in GSC, which likely suppressed proper sitemap discovery for years.
- **lolskin.info had 3,696 Googlebot-Image 404 hits on /lol-game-data/assets/ paths.** — Embedded CommunityDragon JSON strings in page content reference raw asset URLs that don't exist on the site; proxying them would burn crawl budget.
- **Google Search does not use llms.txt for any ranking purpose** — Google Search Central explicitly states it is ignored; AI Overviews/AI Mode rely on crawlability, content quality, and robots.txt
- **kkops directory is not a git repository** — llms.txt changes to kkops/public/llms.txt exist on disk only with no version control or push capability
- **Self-hosted sites cannot be deployed from current network** — SSH to 192.168.0.85 / 192.168.0.162 timed out; server build + PM2 restart needed on home LAN
- **Bing Webmaster Tools discovered only 719 of 1,322 URLs (~600 fewer), roughly matching the /crowding/[slug] and /crowding/[slug]/history set.** — Bing had not re-read the full sitemap since its last crawl (Dec 17); it lags GSC in discovering newly added URL sets.
- **/random-ride was indexable (canonical: /random-ride) but absent from the sitemap.** — It was not listed in staticPaths in sitemap.ts; the other excluded routes were permanent redirects to /reliability, so only /random-ride was a genuine omission.
- **Transient HTTP 502 on the public sitemap immediately after pm2 restart.** — Expected brief downtime during the raily-web restart; resolved on its own to HTTP/2 200.

## Open Questions & Revisit Triggers
- None recorded yet.
