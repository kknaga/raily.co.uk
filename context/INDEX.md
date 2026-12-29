# raily (`raily.co.uk`) — Knowledge Library

Optional on-demand reference. **Do not read upfront** — query via `kb search "<q>" --site raily` or open only the subject you need. Cross-site studies live in `~/kkops/context/` (`kknaga`).

| Subject | What's Inside | Studies | Updated |
| :--- | :--- | ---: | :--- |
| [metrics](metrics/README.md) | GSC, GA4, `kktrace` retention & opportunity baseline | 6 | 2026-12-28 |
| [performance](performance/README.md) | Worker OOM spikes, PM2 flags, PG partial indexes & web payload perf | 4 | 2026-12-29 |
| [ux-product](ux-product/README.md) | Backfilled research, decisions & dead ends | 24 | 2026-12-23 |
| [audits](audits/README.md) | Backfilled research, decisions & dead ends | 1 | 2026-12-23 |
| [architecture](architecture/README.md) | Backfilled research, decisions & dead ends | 9 | 2026-12-23 |
| [security-bots](security-bots/README.md) | Backfilled research, decisions & dead ends | 2 | 2026-12-19 |
| [seo](seo/README.md) | Backfilled research, decisions & dead ends | 3 | 2026-12-19 |
| [monetization](monetization/README.md) | Backfilled research, decisions & dead ends | 1 | 2026-12-14 |

## Key Do-Not-Repeat
- Do not trust GA4 bounce (47.5%) over `kktrace` verified humans (23.3%)** — 93% UK traffic defaults `analytics_storage: denied` under Consent Mode v2.
- Never use PM2 `node_args` when `script` is `/usr/bin/node` (put V8 flags in `args`); never drop `consist_allocations_pkey` (`scripts/repair-data.ts` uses `id`).

## Quick Search
`kb search "<topic>" --site raily` · `kb negative --site raily` · `kb check --site raily`
