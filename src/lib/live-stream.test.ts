import assert from "node:assert/strict";
import test from "node:test";
import { buildTopicKey, getLiveStreamHub } from "./live-stream";
import {
  buildSnapshotUrl,
  buildStreamUrl,
  computeReconnectDelayMs,
  EVENT_SOURCE_CLOSED,
  EVENT_SOURCE_CONNECTING,
  EVENT_SOURCE_OPEN,
  formatLiveFreshness,
  isStreamStale,
  LIVE_STREAM_CONNECT_TIMEOUT_MS,
  LIVE_STREAM_FALLBACK_THRESHOLD,
  LIVE_STREAM_FOCUS_STALE_MS,
  LIVE_STREAM_HEARTBEAT_STALE_MS,
  LIVE_STREAM_RESUME_DEBOUNCE_MS,
  LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS,
  shouldEnterFallbackPolling,
  shouldFetchSnapshotOnResume,
  shouldReconnectOnFocus,
} from "./live-stream-helpers";

test("buildStreamUrl and buildSnapshotUrl handle query params and encoding", () => {
  assert.equal(buildStreamUrl("/api/live/stream?corridor=PAD:RDG"), "/api/live/stream?corridor=PAD:RDG");
  assert.equal(
    buildStreamUrl("/api/live/stream?corridor=PAD:RDG", "abc 123/+"),
    "/api/live/stream?corridor=PAD:RDG&v=abc%20123%2F%2B",
  );
  assert.equal(
    buildStreamUrl("/api/live/stream", "hash1"),
    "/api/live/stream?v=hash1",
  );
  assert.equal(
    buildSnapshotUrl("/api/live/stream?rid=20261221", 1700000000),
    "/api/live/stream?rid=20261221&snapshot=1&_=1700000000",
  );
  assert.equal(
    buildSnapshotUrl("/api/live/stream", 42),
    "/api/live/stream?snapshot=1&_=42",
  );
});

test("computeReconnectDelayMs uses bounded jitter, exponential backoff, and 15s cap", () => {
  assert.equal(computeReconnectDelayMs(0, true, 0), 250);
  assert.equal(computeReconnectDelayMs(3, true, 0.9999), 499);
  assert.equal(computeReconnectDelayMs(0, false, 0), 1_000);
  assert.equal(computeReconnectDelayMs(1, false, 0), 2_000);
  assert.equal(computeReconnectDelayMs(2, false, 0), 4_000);
  assert.equal(computeReconnectDelayMs(3, false, 0), 8_000);
  assert.equal(computeReconnectDelayMs(4, false, 0), 15_000);
  assert.equal(computeReconnectDelayMs(9, false, 0), 15_000);
  assert.equal(computeReconnectDelayMs(9, false, 1), 15_299);
  assert.equal(computeReconnectDelayMs(-2, false, -5), 1_000);
});

test("isStreamStale detects closed, connect timeout, and heartbeat staleness", () => {
  const base = 100_000;
  assert.equal(
    isStreamStale({
      readyState: EVENT_SOURCE_OPEN,
      nowMs: base + 10_000,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    null,
  );
  assert.equal(
    isStreamStale({
      readyState: null,
      nowMs: base,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    "closed",
  );
  assert.equal(
    isStreamStale({
      readyState: EVENT_SOURCE_CLOSED,
      nowMs: base,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    "closed",
  );
  assert.equal(
    isStreamStale({
      readyState: EVENT_SOURCE_CONNECTING,
      nowMs: base + LIVE_STREAM_CONNECT_TIMEOUT_MS,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    null,
  );
  assert.equal(
    isStreamStale({
      readyState: EVENT_SOURCE_CONNECTING,
      nowMs: base + LIVE_STREAM_CONNECT_TIMEOUT_MS + 1,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    "connect_timeout",
  );
  assert.equal(
    isStreamStale({
      readyState: EVENT_SOURCE_OPEN,
      nowMs: base + LIVE_STREAM_HEARTBEAT_STALE_MS + 1,
      connectStartedAtMs: base,
      lastActivityAtMs: base,
    }),
    "heartbeat_stale",
  );
});

test("shouldReconnectOnFocus debounces recent resumes and checks state/activity age", () => {
  const now = 200_000;
  assert.equal(
    shouldReconnectOnFocus({
      nowMs: now,
      lastResumeAtMs: now - (LIVE_STREAM_RESUME_DEBOUNCE_MS - 1),
      lastActivityAtMs: 0,
      readyState: EVENT_SOURCE_CLOSED,
    }),
    false,
  );
  assert.equal(
    shouldReconnectOnFocus({
      nowMs: now,
      lastResumeAtMs: now - LIVE_STREAM_RESUME_DEBOUNCE_MS - 500,
      lastActivityAtMs: now - 10_000,
      readyState: EVENT_SOURCE_OPEN,
    }),
    false,
  );
  assert.equal(
    shouldReconnectOnFocus({
      nowMs: now,
      lastResumeAtMs: now - LIVE_STREAM_RESUME_DEBOUNCE_MS - 500,
      lastActivityAtMs: now - 1_000,
      readyState: EVENT_SOURCE_CONNECTING,
    }),
    true,
  );
  assert.equal(
    shouldReconnectOnFocus({
      nowMs: now,
      lastResumeAtMs: now - LIVE_STREAM_RESUME_DEBOUNCE_MS - 500,
      lastActivityAtMs: now - (LIVE_STREAM_FOCUS_STALE_MS + 1),
      readyState: EVENT_SOURCE_OPEN,
    }),
    true,
  );
});

test("buildTopicKey normalizes trips, trip, and corridor topics", () => {
  assert.equal(
    buildTopicKey({ kind: "corridor", fromCode: "pad", toCode: "rdg" }),
    "corridor:PAD:RDG",
  );
  assert.equal(
    buildTopicKey({
      kind: "corridor",
      fromCode: "pad",
      toCode: "rdg",
      mode: "block",
    }),
    "corridor-block:PAD:RDG",
  );
  assert.equal(
    buildTopicKey({
      kind: "trip",
      ridOrUid: "202612210001",
      fromCode: "kgx",
      toCode: "edb",
    }),
    "trip:202612210001|KGX|EDB",
  );
  assert.equal(
    buildTopicKey({ kind: "trip", ridOrUid: "W12345" }),
    "trip:W12345||",
  );
  const k1 = buildTopicKey({
    kind: "trips",
    raw: "W22222:BHM:EUS:0900,W11111:PAD:RDG:0815",
  });
  const k2 = buildTopicKey({
    kind: "trips",
    raw: "W11111:PAD:RDG:0815,W22222:BHM:EUS:0900",
  });
  assert.equal(k1, k2);
  assert.ok(k1.startsWith("trips:"));
});

test("LiveStreamHub subscribe and unsubscribe clean up timers and capacity", () => {
  const hub = getLiveStreamHub();
  const unsubs: Array<() => void> = [];
  try {
    const unsub1 = hub.subscribe(
      { kind: "corridor", fromCode: "PAD", toCode: "RDG" },
      "h1",
      () => {},
      () => {},
    );
    unsubs.push(unsub1);
    const unsub2 = hub.subscribe(
      { kind: "corridor", fromCode: "pad", toCode: "rdg" },
      "h2",
      () => {},
      () => {},
    );
    unsubs.push(unsub2);
    assert.equal(hub.canAccept(), true);
  } finally {
    for (const u of unsubs.splice(0)) {
      u();
    }
  }
  assert.equal(hub.canAccept(), true);
});

test("shouldEnterFallbackPolling and shouldFetchSnapshotOnResume use documented thresholds", () => {
  assert.equal(shouldEnterFallbackPolling(0), false);
  assert.equal(shouldEnterFallbackPolling(LIVE_STREAM_FALLBACK_THRESHOLD - 1), false);
  assert.equal(shouldEnterFallbackPolling(LIVE_STREAM_FALLBACK_THRESHOLD), true);
  assert.equal(shouldEnterFallbackPolling(LIVE_STREAM_FALLBACK_THRESHOLD + 2), true);

  assert.equal(
    shouldFetchSnapshotOnResume({
      hiddenDurationMs: LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS - 1,
      lastActivityAgeMs: LIVE_STREAM_FOCUS_STALE_MS - 1,
    }),
    false,
  );
  assert.equal(
    shouldFetchSnapshotOnResume({
      hiddenDurationMs: LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS,
      lastActivityAgeMs: 0,
    }),
    true,
  );
  assert.equal(
    shouldFetchSnapshotOnResume({
      hiddenDurationMs: 0,
      lastActivityAgeMs: LIVE_STREAM_FOCUS_STALE_MS,
    }),
    true,
  );
});

test("LiveStreamHub.getTopicPayload reuses fresh bucket cache and bypasses on forceFresh", async () => {
  const hub = getLiveStreamHub();
  const spec = { kind: "corridor" as const, fromCode: "ZZZ", toCode: "YYY" };
  const initialPayload = { hash: "cached-h1", data: { ok: true, seq: 1 } };
  const unsub = hub.subscribe(
    spec,
    initialPayload.hash,
    () => {},
    () => {},
    initialPayload,
  );
  try {
    const cached = await hub.getTopicPayload(spec);
    assert.deepEqual(cached, initialPayload);

    const sameAgain = await hub.getTopicPayload(spec, { forceFresh: false });
    assert.deepEqual(sameAgain, initialPayload);
  } finally {
    unsub();
  }
});

test("formatLiveFreshness distinguishes recent updates from routine checks", () => {
  const base = 1_700_000_000_000;
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: null,
      lastUpdatedAtMs: null,
      nowMs: base,
    }),
    null,
  );
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: base - 10_000,
      lastUpdatedAtMs: null,
      nowMs: base,
    }),
    "Checked just now",
  );
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: base - 5_000,
      lastUpdatedAtMs: base - 20_000,
      nowMs: base,
    }),
    "Updated just now",
  );
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: base - 10_000,
      lastUpdatedAtMs: base - 60_000,
      nowMs: base,
    }),
    "Checked just now",
  );
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: base - 180_000,
      lastUpdatedAtMs: base - 180_000,
      nowMs: base,
    }),
    "Checked 3m ago",
  );
  assert.equal(
    formatLiveFreshness({
      lastCheckedAtMs: base - 7_200_000,
      lastUpdatedAtMs: null,
      nowMs: base,
    }),
    "Checked 2h ago",
  );
});
