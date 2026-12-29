# raily.co.uk — security-bots

## Current Truth & Invariants
- Backfilled from historical conversations; verify live code/metrics before assuming invariants are still current.

## Studies & Decisions Log
| Date | Bottom Line | Outcome / Action | Commit(s) | Study |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-12 | No bot-specific Disallow rules in robots.txt | Backfilled | — | [kktrace-vs-robots-txt-bot-blocking-gap](studies/2026-12-12-kktrace-vs-robots-txt-bot-blocking-gap.md) |
| 2026-12-19 | AI crawler clauses removed from Cloudflare WAF; bot_preference_sync disabled. | Backfilled | eb2abf51 | [cloudflare-ai-crawl-unblock-portfolio](studies/2026-12-19-cloudflare-ai-crawl-unblock-portfolio.md) |

## Failed / Reverted / Do-Not-Repeat
- **Blocking Claude/ChatGPT for a few days caused them to stop visiting entirely; unblocking required edge-level changes, not origin changes.** — Cloudflare WAF + Managed robots.txt were the actual blockers; origin robots.txt/rules.json already allowed them, so editing origin had no effect.
- **block_forged_headers kktrace rule 403s Claude Desktop's in-app browser UA.** — Claude Desktop UA (Claude/x Chrome/y) trips the forged-header heuristic.
- **First request after PM2 restart hit a brief 502.** — Mid-restart timing during build-and-swap; immediate follow-up succeeded.
- **Relying solely on kktrace for bot blocking without mirroring named User-Agent blocks in robots.txt** — Compliant bots read robots.txt to understand crawl policy; absence means they have no formal signal to self-politize, and search engines may index bot traffic as legitimate

## Open Questions & Revisit Triggers
- None recorded yet.
