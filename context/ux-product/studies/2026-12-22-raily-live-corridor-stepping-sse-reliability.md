---
date: 2026-12-22
site: raily
subject: ux-product
status: current
superseded_by: null
bottom_line: "Three coupled fixes shipped in raily commit c6d97c5: slot-by-slot corridor time stepping (no 4-hour block jumps), an always-available understated Reload button, and hardened SSE with fallback polling. All 162 unit tests, typecheck, lint, and build pass clean."
tags: [raily, sse, live-stream, ux, corridor, fallback-polling, scroll-anchoring]
commits: [c6d97c5]
conversation_id: 6b0e18ea-4b4a-4518-8661-44f1923c60ca
portfolio_ref: null
---
# Raily corridor time stepping and SSE reliability fixes

**Bottom Line:** Three coupled fixes shipped in raily commit c6d97c5: slot-by-slot corridor time stepping (no 4-hour block jumps), an always-available understated Reload button, and hardened SSE with fallback polling. All 162 unit tests, typecheck, lint, and build pass clean.

# Raily: Corridor Time Stepping & SSE Reliability Fixes

**Commit:** `c6d97c5` (main, not yet pushed/deployed) · **Date:** 2026-12-22

## Bottom line
Three coupled fixes shipped together: slot-by-slot corridor time stepping (no 4-hour block jumps), an always-available understated Reload button, and hardened SSE with client fallback polling. All 162 unit tests, typecheck, lint, and build pass clean.

## Root causes
- **4-hour jumps:** corridor navigation operated at block granularity instead of per-departure-bar. Fixed with `resolveCorridorStep` so `<`/`>` moves to the immediately previous/next departure bar, fetching an adjacent block only when crossing the left/right edge (auto-selecting last/first bar, incl. aged-out fallback bars and midnight rollover).
- **Unreliable SSE:** stale thresholds too loose and transport `open` conflated with confirmed server frames.

## Key changes
| Area | Change |
|------|--------|
| Time stepping | `resolveCorridorStep` in `corridor-timeline.ts` (+ tests); wired `referenceMs`, `autoSelectBar`, horizontal-only `scrollLeft` tracking in `CorridorTimeBarChart.tsx` / `CorridorLivePicker.tsx` |
| Reload button | `LiveRefreshButton.tsx` → understated bordered secondary button, visible "Refresh" label, compact option, reduced-motion spin, accessible aria; removed `isNowMode` gate |
| SSE server | `route.ts` flushes HTTP 200 + `retry: 3000\n: open\n\n` before DB queries; emits `stream_error`; sets `no-store, no-cache, must-revalidate, no-transform` + `X-Accel-Buffering: no` |
| SSE client | `useLiveStream.ts`: removed IntersectionObserver/contentvisibilityautostatechange pauses; separated transport open from confirmed frames; 20s fallback JSON polling after 2 consecutive errors |
| Stream helpers | `live-stream-helpers.ts`: `shouldEnterFallbackPolling` / `shouldFetchSnapshotOnResume` (+ tests) |
| live-stream.ts | 5s fresh-bucket caching, single-flight coalescing (`getTopicPayload`), `worker_heartbeats` checks (darwin + consist), per-bucket 45s max-age refresh, bounded concurrency (4), per-subscriber error isolation |

## Tuned thresholds
- SSE keepalive **15s**, stale **40s**, connect/watchdog **10s**, focus stale **20s**.
- Fallback JSON polling **20s** after 2 consecutive SSE errors.
- Per-bucket max-age refresh **45s**; fresh-bucket cache **5s**; bounded concurrency **4**.

## Verification
- `npm test`: **162/162 passed**
- `npm run typecheck`: exit 0
- `npm run lint`: exit 0 (1 pre-existing warning in untouched `FeedbackWidget.tsx`)
- `npm run build`: clean (1 pre-existing CSS warning on `:interest-source` in `globals.css`)

## Durable patterns
- Flush an initial SSE frame before awaiting DB work so clients see an open stream immediately.
- Never clear selected state before an async edge fetch resolves (avoids flash on failure).
- Use horizontal-only scroll tracking for chart anchoring; vertical scrollIntoView breaks live-update anchoring.
- Treat transport `open` and confirmed server frames as distinct liveness signals.

## Timeless Invariants
- SSE route handlers should flush HTTP 200 with an initial `retry: 3000\n: open\n\n` frame BEFORE awaiting DB queries so the client sees an open stream immediately.
- SSE responses need `no-store, no-cache, must-revalidate, no-transform` plus `X-Accel-Buffering: no` to prevent proxy/buffering stalls.
- Separate transport-level `open` from confirmed server frames (`ready`/`update`/`ping`) when deciding stream health; do not treat a raw connection open as liveness.
- Provide a client-side fallback JSON polling path (e.g. after 2 consecutive SSE errors) that retries SSE in the background rather than giving up.
- Use horizontal-only scrollLeft tracking for chart scroll anchoring; avoid vertical scrollIntoView jumps that break live-update anchoring.
- Do not clear selected state before an async edge fetch completes, or a failed request causes a visible flash.
