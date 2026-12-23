export const LIVE_STREAM_KEEPALIVE_MS = 15_000;
export const LIVE_STREAM_TICK_MS = 15_000;
export const LIVE_STREAM_HEARTBEAT_STALE_MS = 40_000;
export const LIVE_STREAM_CONNECT_TIMEOUT_MS = 10_000;
export const LIVE_STREAM_FOCUS_STALE_MS = 20_000;
export const LIVE_STREAM_WATCHDOG_MS = 10_000;
export const LIVE_STREAM_RESUME_DEBOUNCE_MS = 2_000;
export const LIVE_STREAM_FALLBACK_POLL_MS = 20_000;
export const LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS = 15_000;
export const LIVE_STREAM_FALLBACK_THRESHOLD = 2;

export const EVENT_SOURCE_CONNECTING = 0;
export const EVENT_SOURCE_OPEN = 1;
export const EVENT_SOURCE_CLOSED = 2;

export function buildStreamUrl(url: string, versionHash?: string | null): string {
  if (!versionHash) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${encodeURIComponent(versionHash)}`;
}

export function buildSnapshotUrl(url: string, cacheBustMs: number): string {
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}snapshot=1&_=${encodeURIComponent(String(cacheBustMs))}`;
}

export function computeReconnectDelayMs(
  attempt: number,
  immediate: boolean,
  jitterRatio = Math.random(),
): number {
  const jitter = Math.min(
    Math.max(0, Number.isFinite(jitterRatio) ? jitterRatio : 0),
    0.999999,
  );
  if (immediate) {
    return 250 + Math.floor(jitter * 250);
  }
  const safeAttempt = Math.min(Math.max(0, attempt), 4);
  const base = Math.min(15_000, 1000 * 2 ** safeAttempt);
  return base + Math.floor(jitter * 300);
}

export function isStreamStale({
  readyState,
  nowMs,
  connectStartedAtMs,
  lastActivityAtMs,
}: {
  readyState: number | null;
  nowMs: number;
  connectStartedAtMs: number;
  lastActivityAtMs: number;
}): "closed" | "connect_timeout" | "heartbeat_stale" | null {
  if (readyState === null || readyState === EVENT_SOURCE_CLOSED) {
    return "closed";
  }
  if (
    readyState === EVENT_SOURCE_CONNECTING &&
    nowMs - connectStartedAtMs > LIVE_STREAM_CONNECT_TIMEOUT_MS
  ) {
    return "connect_timeout";
  }
  if (nowMs - lastActivityAtMs > LIVE_STREAM_HEARTBEAT_STALE_MS) {
    return "heartbeat_stale";
  }
  return null;
}

export function shouldReconnectOnFocus({
  nowMs,
  lastResumeAtMs,
  lastActivityAtMs,
  readyState,
}: {
  nowMs: number;
  lastResumeAtMs: number;
  lastActivityAtMs: number;
  readyState: number | null;
}): boolean {
  if (nowMs - lastResumeAtMs < LIVE_STREAM_RESUME_DEBOUNCE_MS) {
    return false;
  }
  if (readyState !== EVENT_SOURCE_OPEN) {
    return true;
  }
  return nowMs - lastActivityAtMs > LIVE_STREAM_FOCUS_STALE_MS;
}

export function shouldEnterFallbackPolling(consecutiveErrors: number): boolean {
  return consecutiveErrors >= LIVE_STREAM_FALLBACK_THRESHOLD;
}

export function shouldFetchSnapshotOnResume({
  hiddenDurationMs,
  lastActivityAgeMs,
}: {
  hiddenDurationMs: number;
  lastActivityAgeMs: number;
}): boolean {
  return (
    hiddenDurationMs >= LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS ||
    lastActivityAgeMs >= LIVE_STREAM_FOCUS_STALE_MS
  );
}

/**
 * Formats a quiet freshness readout for the sticky live bar.
 * Confirms recent data updates ("Updated just now") for 45s after a real change,
 * otherwise confirms when the feed was last checked ("Checked just now" / "Checked 2m ago").
 */
export function formatLiveFreshness({
  lastCheckedAtMs,
  lastUpdatedAtMs,
  nowMs,
}: {
  lastCheckedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  nowMs: number;
}): string | null {
  if (!Number.isFinite(nowMs)) return null;
  const hasChecked =
    lastCheckedAtMs != null && Number.isFinite(lastCheckedAtMs);
  const hasUpdated =
    lastUpdatedAtMs != null && Number.isFinite(lastUpdatedAtMs);
  if (!hasChecked && !hasUpdated) return null;

  if (hasUpdated) {
    const updatedAgeSec = Math.max(
      0,
      Math.round((nowMs - lastUpdatedAtMs!) / 1000),
    );
    if (updatedAgeSec < 45) {
      return "Updated just now";
    }
  }

  const refMs =
    hasChecked && hasUpdated
      ? Math.max(lastCheckedAtMs!, lastUpdatedAtMs!)
      : hasChecked
        ? lastCheckedAtMs!
        : lastUpdatedAtMs!;
  const checkedAgeSec = Math.max(0, Math.round((nowMs - refMs) / 1000));
  if (checkedAgeSec < 45) {
    return "Checked just now";
  }
  const diffMin = Math.round(checkedAgeSec / 60);
  if (diffMin < 60) {
    return `Checked ${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  return `Checked ${diffHr}h ago`;
}
