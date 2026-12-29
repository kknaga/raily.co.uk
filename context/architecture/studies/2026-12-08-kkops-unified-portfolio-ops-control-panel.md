---
date: 2026-12-08
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "raily migrated to Desktop Server; duplicate web+worker decommissioned; web capped 1G, worker 512M."
tags: [kkops, pm2, server-telemetry, decommission, swap, brute-force-auth, cloudflare-tunnel, nextjs]
commits: [047eca9f, 6bd01c51, 1e811eb377fe, 671e7891, fce67b258a96]
conversation_id: a42c1b4f-1b07-4d03-b3a9-7abfcd862458
portfolio_ref: kknaga:context/architecture/studies/2026-12-08-kkops-unified-portfolio-ops-control-panel.md
---
# kkops Unified Ops Panel: Server Telemetry, Auth, Decommission (raily slice)

Extracted from portfolio study: `kknaga:context/architecture/studies/2026-12-08-kkops-unified-portfolio-ops-control-panel.md`.

raily.co.uk points to big-server tunnel. Duplicate raily-web and raily-worker deleted from NUC (raily-worker logged 128 KB/day polling external APIs on NUC before removal). Desktop caps: web 1024 MB (~435 MB normal), worker 512 MB. raily-web saw 1 memory-limit restart in 7d.
