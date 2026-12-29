---
date: 2026-12-21
site: raily
subject: architecture
status: current
superseded_by: null
bottom_line: "SSE streams stalled after tab/page return because browsers suspend EventSource and half-open sockets survive invisibly. Fix: shared reconnect/backoff/staleness helpers, observable ping keepalives under Nginx's 60s proxy_read_timeout, multi-signal lifecycle listeners (visibilitychange, pagehide/pageshow, freeze/resume, focus, online/offline), a 15s client watchdog, and a one-shot JSON snapshot fallback that bypasses the subscriber cap. All 138 tests pass; committed bf77609, not yet deployed."
tags: [sse, eventsource, reconnect, backoff, watchdog, bfcache, nginx, keepalive]
commits: [bf77609]
conversation_id: 66b1f245-9a3b-4feb-ace7-dfac7350559c
portfolio_ref: null
---
# Raily SSE stall-on-return fix with refresh fallback

**Bottom Line:** SSE streams stalled after tab/page return because browsers suspend EventSource and half-open sockets survive invisibly. Fix: shared reconnect/backoff/staleness helpers, observable ping keepalives under Nginx's 60s proxy_read_timeout, multi-signal lifecycle listeners (visibilitychange, pagehide/pageshow, freeze/resume, focus, online/offline), a 15s client watchdog, and a one-shot JSON snapshot fallback that bypasses the subscriber cap. All 138 tests pass; committed bf77609, not yet deployed.

# Raily SSE Stall-on-Return Fix + Refresh Fallback

**Scope:** raily | **Commit:** `bf77609` (local `main`, not pushed/deployed to 192.168.0.162)

## Problem
SSE streams got stuck when the user left a page/tab and came back. Browsers suspend `EventSource` on lifecycle transitions and half-open sockets survive invisibly, so the client believed it was still connected.

## Root Cause
No explicit reconnect on browser lifecycle events, no client-side staleness detection, and silent (comment-only) keepalives gave the client nothing to watchdog against.

## Fix Architecture (4 layers)

### 1. Shared helpers — `src/lib/live-stream-helpers.ts`
- `buildStreamUrl`, `buildSnapshotUrl`
- `computeReconnectDelayMs` — bounded exponential backoff
- `isStreamStale` — watchdog staleness detection
- `shouldReconnectOnFocus` — focus reconnect debouncing
- `LIVE_STREAM_KEEPALIVE_MS = 25s` — deliberately well under Nginx's 60s `proxy_read_timeout`

### 2. Server hub & stream route — `live-stream.ts`, `api/live/stream/route.ts`
- Iterate topic/subscriber **snapshots** on keepalive ticks so closing dead subscribers cannot disrupt iteration
- Emit observable `event: ping` keepalives + `retry: 3000` instead of silent comments
- `snapshot=1` JSON fallback that **bypasses the subscriber cap**
- `Cache-Control: no-store, no-cache, no-transform`
- Guard against aborts during initial DB fetch; remove abort listener in `cancel()`

### 3. Client hook — `useLiveStream.ts`
- Listens to `visibilitychange`, `pagehide`/`pageshow` (bfcache), `freeze`/`resume`, `focus`, `online`/`offline` — clean disconnect on leave, force-reconnect on return
- 15s watchdog against ping/activity timestamps recovers from `EventSource.CLOSED`, stalled handshakes, half-open sockets
- Re-observes conditional `containerRef` targets on mount/switch/resume
- Keys streamed data by `url` + `initialHash`
- Exposes `refreshing` and `refresh()` (one-shot JSON snapshot fetch + stream recycle)

### 4. UI — `LiveRefreshButton.tsx` + live surfaces
- 24×24px icon-only `RefreshCw` button; opacity/color hover feedback only, no hover transforms, reduced-motion-safe spin
- Wired into `CorridorLivePicker`, `TripLiveAndHistoryView`, `CommuterHomeDashboard` (corridor + saved-departures-only layouts)
- Muted `Live` / `Paused` / `Reconnecting…` states when disconnected
- `role="tablist"` scoped strictly around tab buttons

## Verification
| Check | Result |
|---|---|
| typecheck | passed |
| lint | 0 errors (1 pre-existing warning, `FeedbackWidget.tsx`) |
| tests | 138/138 passed (6 new in `live-stream.test.ts`) |
| build | passed |

## Durable Lessons
- EventSource does not survive tab/page suspension — reconnect must be explicit, not assumed.
- Half-open sockets are invisible to the client; a client-side activity-timestamp watchdog is mandatory.
- Server keepalive interval must sit safely below the reverse proxy's `proxy_read_timeout`.
- Observable keepalives (`event: ping`) beat silent SSE comments — they give the client something to watchdog.
- A JSON snapshot endpoint bypassing the subscriber cap is a valuable escape hatch when streaming is saturated.
- Low-emphasis refresh affordances: opacity/color only, no transforms, honor `prefers-reduced-motion`.

## Open
Not pushed, not deployed to 192.168.0.162; browser/visual verification pending.

## Timeless Invariants
- EventSource does not survive tab/page suspension; any live view must explicitly reconnect on return rather than assume the socket is alive.
- Half-open sockets are invisible to the client — a client-side staleness watchdog keyed on last-activity timestamps is required to detect them.
- Server keepalive interval must be safely below the reverse proxy's proxy_read_timeout (Nginx 60s here) or the proxy will kill idle streams.
- Observable keepalives (event: ping) beat silent SSE comment lines because they give the client a timestamp to watchdog against.
- A JSON snapshot endpoint that bypasses the subscriber cap is a useful escape hatch when the streaming path is saturated or stalled.
- Low-emphasis refresh affordances should be opacity/color-only with no hover transforms and must respect prefers-reduced-motion.
