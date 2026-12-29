---
date: 2026-12-22
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Both polymonk-worker and raily-worker crash alerts on 2026-12-22 were caused by Ubuntu unattended-upgrade restarting PostgreSQL (~3.2s downtime), not by app bugs or OOM. Workers exited on 57P03 errors during the brief DB outage. Fix: added transient PostgreSQL error retry logic in both workers (commits b5949f0, b7212d7) and excluded postgresql from needrestart auto-restarts."
tags: [postgresql, unattended-upgrade, needrestart, worker-crash, 57p03, pm2, kkmet-server, transient-error-retry]
commits: [b5949f0, b7212d7]
conversation_id: 0dbee3ec-2c0e-4f28-96ad-47205df628d1
portfolio_ref: null
---
# Unattended PostgreSQL Upgrade Crashes Workers — Root Cause & Fix

**Bottom Line:** Both polymonk-worker and raily-worker crash alerts on 2026-12-22 were caused by Ubuntu unattended-upgrade restarting PostgreSQL (~3.2s downtime), not by app bugs or OOM. Workers exited on 57P03 errors during the brief DB outage. Fix: added transient PostgreSQL error retry logic in both workers (commits b5949f0, b7212d7) and excluded postgresql from needrestart auto-restarts.

# Unattended PostgreSQL Upgrade Crashes Workers — Root Cause & Fix

## Incident Summary
On 2026-12-22, both `polymonk-worker` and `raily-worker` crashed simultaneously on `kkmet-server` (192.168.0.162). Alerts fired for crash restarts but the root cause was **not** an application bug.

## Root Cause
Ubuntu `unattended-upgrade` upgraded Kerberos libraries (`libkrb5-3`, `libgssapi-krb5-2`, `libk5crypto3`, `libkrb5support0`, `krb5-locales`). This triggered `needrestart` to restart `postgresql@18-main.service`, causing ~3.2 seconds of DB downtime.

### Timeline (UTC)
| Time | Event |
|------|-------|
| 06:42:07–06:42:09 | `apt-daily-upgrade.service` upgraded Kerberos libs |
| 06:42:13–06:42:16 | `needrestart` restarted PostgreSQL (~3.2s downtime) |
| 06:42:13 | `polymonk-worker` hit `57P03` in `runStatsSync` (src/worker/index.ts:155), exited once |
| 06:42:16 | `raily-worker` hit `57P03` twice in `updateHeartbeat` (src/worker/index.ts:189), exited twice |

## Fix Applied
1. **polymonk `b5949f0`**: Added transient PostgreSQL error retry logic (57P03/57P01)
2. **raily `b7212d7`**: Added transient PostgreSQL error retry logic (57P03/57P01)
3. **needrestart exclusion**: Configured to exclude `postgresql` from automatic restarts on kkmet-server

## Key Takeaways
- **57P03** (database system shutting down) and **57P01** (admin shutdown) are transient — workers should retry, not crash
- PM2 auto-restart masks infrastructure root causes; always correlate crash alerts with system maintenance windows
- Unattended upgrades on shared servers can cause cascading worker failures across all connected services
- Excluding PostgreSQL from `needrestart` prevents future unattended-upgrade-induced downtime but means security patches require manual DB restarts

## Timeless Invariants
- Ubuntu unattended-upgrade can restart PostgreSQL via needrestart, causing brief DB downtime that crashes any connected workers
- PostgreSQL error codes 57P03 (system shutting down) and 57P01 (admin shutdown) are transient and should be retried, not treated as fatal
- PM2 auto-restart masks the root cause of transient DB outages — alerts fire but the real issue is infrastructure, not application code

## Failed / Reverted / Do-Not-Repeat
- **Worker crash alerts fired as if application bugs, but root cause was infrastructure (unattended PostgreSQL restart)** — No retry logic for transient DB connection errors meant workers treated 57P03 as fatal *(Revisit: If new crash alerts appear, check whether they correlate with system package upgrades before investigating app code)*
- **PM2 auto-restart silently recovered workers, masking the infrastructure root cause** — PM2 restarts on any exit without distinguishing transient vs permanent failures *(Revisit: If PM2 restart counts are high, correlate with system maintenance windows)*
