# raily (`raily.co.uk`) — Knowledge Library

Optional on-demand reference. **Do not read upfront** — query via `kb search "<q>" --site raily` or open only the subject you need. Cross-site studies live in `~/kkops/context/` (`kknaga`).

| Subject | What's Inside | Studies | Updated |
| :--- | :--- | ---: | :--- |
| [metrics](metrics/README.md) | GSC, GA4, `kktrace` retention & opportunity baseline | 1 | 2026-12-26 |
| [performance](performance/README.md) | Worker OOM spikes, PM2 flags, PG partial indexes & web payload perf | 1 | 2026-12-29 |

## Key Do-Not-Repeat
- Do not trust GA4 bounce (47.5%) over `kktrace` verified humans (23.3%)** — 93% UK traffic defaults `analytics_storage: denied` under Consent Mode v2.
- Never use PM2 `node_args` when `script` is `/usr/bin/node` (put V8 flags in `args`); never drop `consist_allocations_pkey` (`scripts/repair-data.ts` uses `id`).

## Quick Search
`kb search "<topic>" --site raily` · `kb negative --site raily` · `kb check --site raily`
