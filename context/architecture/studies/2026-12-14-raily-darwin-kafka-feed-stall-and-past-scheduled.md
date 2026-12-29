---
date: 2026-12-14
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "Earlier-today trains on raily.co.uk showed 'Scheduled' due to two independent causes: (1) the Rail Data Marketplace converted-JSON Darwin Kafka topic silently stopped emitting on 2026-12-12 02:04 UTC, and (2) resolveDisplayRunStatus() only converted stale 'running' services to 'unconfirmed', leaving past 'scheduled' rows untouched. Fix: switched to the primary PushPort v18 topic, added base64/XML/gzip payload decoding, added stale-feed detection in worker_heartbeats, and expanded past-run status resolution. Commit 4cc0c2d; 90/90 tests pass; health endpoint shows darwin healthy with 71,543+ live messages."
tags: [raily, darwin, kafka, pushport, feed-stall, status-resolution, rail-data-marketplace]
commits: [4cc0c2d]
conversation_id: e57913a9-fe27-47c4-b482-aa7355b68b98
portfolio_ref: null
---
# Raily Darwin Kafka Feed Stall and Past-Scheduled Status Fix

**Bottom Line:** Earlier-today trains on raily.co.uk showed 'Scheduled' due to two independent causes: (1) the Rail Data Marketplace converted-JSON Darwin Kafka topic silently stopped emitting on 2026-12-12 02:04 UTC, and (2) resolveDisplayRunStatus() only converted stale 'running' services to 'unconfirmed', leaving past 'scheduled' rows untouched. Fix: switched to the primary PushPort v18 topic, added base64/XML/gzip payload decoding, added stale-feed detection in worker_heartbeats, and expanded past-run status resolution. Commit 4cc0c2d; 90/90 tests pass; health endpoint shows darwin healthy with 71,543+ live messages.

# Raily Darwin Kafka Feed Stall and Past-Scheduled Status Fix

**Date:** 2026-12-14 | **Commit:** `4cc0c2d` | **Site:** raily.co.uk

## Problem
Earlier-today trains on route pages displayed **Scheduled** status despite having already run.

## Root Causes

### 1. Darwin Kafka Feed Stall
- **Converted JSON topic** (`prod-1010-Darwin-Train-Information-Push-Port-IIII2_0-JSON`) stopped emitting on **2026-12-12 02:04 UTC**.
- Worker reported `healthy` at 0 messages — no alert fired.
- **Primary topic** (`prod-1010-...-IIII2_0`) was still actively streaming PushPort v18 updates as JSON envelopes with base64-encoded XML.

### 2. Status Resolution Gap
- `resolveDisplayRunStatus()` in `profiles.ts` only converted stale `running` → `unconfirmed`.
- Past `scheduled` services (from feed gaps or non-reporting trains) were never converted.

## Fix

| Change | File(s) | Detail |
|--------|---------|--------|
| Multi-format payload decoding | `darwin-parser.ts` | Decode base64-XML, raw XML, gzipped XML alongside JSON |
| Stale-feed detection | `worker/index.ts`, `.env.example` | Mark feeds `stale` when 0 messages arrive; backfill from retention window |
| Past-scheduled → unconfirmed | `profiles.ts` | Convert `scheduled` to `unconfirmed` when arrival passed or departure >15min past |
| Status propagation | 8 files across queries + components | Display **No live data** / **Unconfirmed** for past runs |
| Topic switch | `192.168.0.162` env | `DARWIN_KAFKA_TOPIC` → primary PushPort topic |

## Verification
- `npm test`: 90/90 pass
- `/api/health`: darwin `healthy`, 71,543+ live messages
- Route page: 0 earlier-today trains show `Scheduled`; recent runs show live outcomes; runs older than ~75m retention show `No live data`/`Unconfirmed`

## Key Takeaways
- **Monitor message counts, not just connection state** — a connected-but-silent feed is invisible without thresholds.
- **PushPort v18 primary topic uses base64-encoded XML** inside JSON envelopes; parsers must handle all encoding variants.
- **Time-based status resolution** must cover all stale states (`scheduled`, `running`, etc.), not just one.

## Timeless Invariants
- Rail Data Marketplace converted topics (JSON/XML/AVRO) can silently stop emitting while the primary PushPort topic continues streaming — always monitor message counts, not just connection state.
- PushPort v18 payloads on the primary topic arrive as JSON envelopes with base64-encoded XML in a 'bytes' field; parsers must handle base64, raw XML, and gzipped XML alongside plain JSON.
- Worker heartbeat health checks must report 'stale' when 0 messages arrive, not 'healthy' — a connected-but-silent feed is indistinguishable from a healthy one without message-count thresholds.
- Past timetable rows from nightly GCS ingest will display as 'Scheduled' indefinitely if no live feed updates them; display-layer status resolution must account for elapsed time against scheduled timestamps.

## Failed / Reverted / Do-Not-Repeat
- **Rail Data Marketplace converted-JSON topic silently stopped emitting** — Upstream issue on 2026-12-12 02:04 UTC; no alert fired because worker reported 'healthy' at 0 messages *(Revisit: If switching to primary topic introduces higher latency or payload parsing issues)*
- **resolveDisplayRunStatus() left past 'scheduled' services displaying as 'Scheduled'** — Function only converted stale 'running' services; 'scheduled' was an unhandled state for elapsed runs *(Revisit: If new feed states (e.g., 'cancelled', 'diverted') need similar time-based resolution)*
