"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  buildSnapshotUrl,
  buildStreamUrl,
  computeReconnectDelayMs,
  isStreamStale,
  LIVE_STREAM_FALLBACK_POLL_MS,
  LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS,
  LIVE_STREAM_TICK_MS,
  LIVE_STREAM_WATCHDOG_MS,
  shouldEnterFallbackPolling,
  shouldFetchSnapshotOnResume,
  shouldReconnectOnFocus,
} from "@/lib/live-stream-helpers";

export interface UseLiveStreamResult<T> {
  data: T;
  connected: boolean;
  polling: boolean;
  paused: boolean;
  refreshing: boolean;
  nowMs: number;
  lastCheckedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  refresh: () => Promise<void>;
}

/**
 * Resilient SSE live-stream hook:
 * - Opens an EventSource whenever `enabled` is true and the tab is visible,
 *   not bfcache-hidden/frozen, and online (independent of viewport scroll).
 * - Cleanly disconnects on leave/background and force-reconnects on return
 *   (`visibilitychange`, `pageshow`, `resume`, `focus`, `online`), firing an
 *   immediate snapshot refresh if backgrounded/stale.
 * - Tracks confirmed server frames (`ready`, `update`, `ping`) separately from
 *   transport `open` so a flushed `: open` followed by `stream_error` cannot mask
 *   failures. Falls back to periodic JSON snapshot polling after consecutive SSE
 *   failures while continuing to retry SSE in the background.
 */
export function useLiveStream<T>({
  url,
  initialData,
  initialHash,
  enabled,
  initialNowMs,
  containerRef,
}: {
  url: string | null;
  initialData: T;
  initialHash: string;
  enabled: boolean;
  initialNowMs?: number;
  containerRef?: RefObject<HTMLElement | null>;
}): UseLiveStreamResult<T> {
  void containerRef;

  const [streamed, setStreamed] = useState<{
    url: string;
    baseHash: string;
    value: T;
    latestHash: string;
  } | null>(null);
  const [freshnessState, setFreshnessState] = useState<{
    url: string;
    baseHash: string;
    checkedAtMs: number;
    updatedAtMs: number | null;
  } | null>(null);
  const [connState, setConnState] = useState<{
    url: string;
    gen: number;
    status: "open" | "error";
  } | null>(null);
  const [pollingState, setPollingState] = useState<{
    url: string;
    gen: number;
    healthy: boolean;
  } | null>(null);
  const [streamGen, setStreamGen] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const [pageHidden, setPageHidden] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [nowMs, setNowMs] = useState(() =>
    initialNowMs != null && Number.isFinite(initialNowMs)
      ? initialNowMs
      : Date.now(),
  );

  const lastHashRef = useRef(initialHash);
  const esRef = useRef<EventSource | null>(null);
  const lastActivityAtRef = useRef(0);
  const lastDataAtRef = useRef(0);
  const hiddenAtRef = useRef(0);
  const lastResumeAtRef = useRef(0);
  const reconnectAttemptRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const bgSnapshotAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);
  const bgSnapshotSeqRef = useRef(0);

  const activeStreamed =
    streamed && streamed.url === url && streamed.baseHash === initialHash
      ? streamed
      : null;
  const data = activeStreamed ? activeStreamed.value : initialData;

  useEffect(() => {
    lastHashRef.current = activeStreamed?.latestHash ?? initialHash;
  }, [activeStreamed?.latestHash, initialHash]);

  useEffect(() => {
    if (lastDataAtRef.current === 0) {
      lastDataAtRef.current = Date.now();
    }
    if (lastActivityAtRef.current === 0) {
      lastActivityAtRef.current = Date.now();
    }
  }, []);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
      bgSnapshotAbortRef.current?.abort();
      bgSnapshotAbortRef.current = null;
    };
  }, []);

  const recordFreshness = useCallback(
    (targetUrl: string, atMs: number, dataChanged: boolean) => {
      setFreshnessState((prev) => {
        const sameScope =
          prev != null &&
          prev.url === targetUrl &&
          prev.baseHash === initialHash;
        return {
          url: targetUrl,
          baseHash: initialHash,
          checkedAtMs: atMs,
          updatedAtMs: dataChanged
            ? atMs
            : sameScope
              ? prev.updatedAtMs
              : null,
        };
      });
    },
    [initialHash],
  );

  const fetchSnapshotQuiet = useCallback(
    async (targetUrl: string): Promise<boolean> => {
      bgSnapshotAbortRef.current?.abort();
      const ac = new AbortController();
      bgSnapshotAbortRef.current = ac;
      const seq = ++bgSnapshotSeqRef.current;

      try {
        const res = await fetch(buildSnapshotUrl(targetUrl, Date.now()), {
          cache: "no-store",
          signal: ac.signal,
        });
        if (!res.ok || ac.signal.aborted || seq !== bgSnapshotSeqRef.current) {
          return false;
        }
        const parsed = (await res.json()) as T & { hash?: string };
        if (ac.signal.aborted || seq !== bgSnapshotSeqRef.current) {
          return false;
        }
        const now = Date.now();
        const prevHash = lastHashRef.current;
        const nextHash =
          parsed &&
          typeof parsed === "object" &&
          "hash" in parsed &&
          parsed.hash
            ? String(parsed.hash)
            : prevHash;
        const dataChanged = nextHash !== prevHash;
        lastHashRef.current = nextHash;
        lastDataAtRef.current = now;
        lastActivityAtRef.current = now;
        setStreamed({
          url: targetUrl,
          baseHash: initialHash,
          value: parsed,
          latestHash: nextHash,
        });
        recordFreshness(targetUrl, now, dataChanged);
        setNowMs(now);
        return true;
      } catch {
        return false;
      } finally {
        if (seq === bgSnapshotSeqRef.current) {
          bgSnapshotAbortRef.current = null;
        }
      }
    },
    [initialHash, recordFreshness],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;

    // Sync browser visibility/online state after hydration so SSR and initial
    // client render never diverge on background/prerendered tabs or offline load.
    const initialVisible = document.visibilityState === "visible";
    if (!initialVisible) {
      hiddenAtRef.current = Date.now();
      setTabVisible(false);
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsOnline(false);
    }

    const triggerResume = (checkSnapshot: boolean) => {
      const now = Date.now();
      const hiddenDurationMs =
        hiddenAtRef.current > 0 ? now - hiddenAtRef.current : 0;
      const lastActivityAgeMs =
        lastDataAtRef.current > 0
          ? now - lastDataAtRef.current
          : Number.POSITIVE_INFINITY;
      hiddenAtRef.current = 0;
      reconnectAttemptRef.current = 0;
      consecutiveErrorsRef.current = 0;
      lastResumeAtRef.current = now;
      setStreamGen((g) => g + 1);
      setNowMs(now);
      if (
        checkSnapshot &&
        enabled &&
        url &&
        shouldFetchSnapshotOnResume({ hiddenDurationMs, lastActivityAgeMs })
      ) {
        void fetchSnapshotQuiet(url);
      }
    };

    const onVisibility = () => {
      const visible = document.visibilityState === "visible";
      setTabVisible(visible);
      if (visible) {
        setPageHidden(false);
        setIsOnline(navigator.onLine);
        triggerResume(true);
      } else {
        hiddenAtRef.current = Date.now();
      }
    };

    const onPageHide = () => {
      hiddenAtRef.current = Date.now();
      setPageHidden(true);
    };

    const onPageShow = (ev: PageTransitionEvent) => {
      setPageHidden(false);
      setTabVisible(document.visibilityState === "visible");
      setIsOnline(navigator.onLine);
      if (ev.persisted) {
        triggerResume(true);
      }
    };

    const onFreeze = () => {
      hiddenAtRef.current = Date.now();
      setPageHidden(true);
    };

    const onResume = () => {
      setPageHidden(false);
      setTabVisible(document.visibilityState === "visible");
      setIsOnline(navigator.onLine);
      triggerResume(true);
    };

    const onFocus = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      setNowMs(now);
      if (navigator.onLine) {
        setIsOnline(true);
      }
      if (
        shouldReconnectOnFocus({
          nowMs: now,
          lastResumeAtMs: lastResumeAtRef.current,
          lastActivityAtMs: lastActivityAtRef.current,
          readyState: esRef.current?.readyState ?? null,
        })
      ) {
        triggerResume(false);
      }
    };

    const onOnline = () => {
      setIsOnline(true);
      triggerResume(true);
    };

    const onOffline = () => {
      setIsOnline(false);
    };

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("freeze", onFreeze);
    document.addEventListener("resume", onResume);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("freeze", onFreeze);
      document.removeEventListener("resume", onResume);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [enabled, fetchSnapshotQuiet, url]);

  const isWatching =
    enabled && Boolean(url) && tabVisible && !pageHidden && isOnline;

  useEffect(() => {
    if (!isWatching || !url) {
      return;
    }

    let disposed = false;
    let currentEs: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackPollTimer: ReturnType<typeof setInterval> | null = null;
    let connectStartedAt = Date.now();

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const stopFallbackTimer = () => {
      if (fallbackPollTimer !== null) {
        clearInterval(fallbackPollTimer);
        fallbackPollTimer = null;
      }
    };

    const closeCurrentEs = () => {
      if (currentEs) {
        currentEs.onopen = null;
        currentEs.onerror = null;
        currentEs.close();
        if (esRef.current === currentEs) {
          esRef.current = null;
        }
        currentEs = null;
      }
    };

    let openStream: () => void = () => {};

    const scheduleReconnect = (delayMs: number) => {
      if (disposed || reconnectTimer !== null) return;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!disposed) {
          openStream();
        }
      }, delayMs);
    };

    const runFallbackPoll = async () => {
      const ok = await fetchSnapshotQuiet(url);
      if (!disposed) {
        setPollingState({ url, gen: streamGen, healthy: ok });
      }
    };

    const ensureFallbackPolling = () => {
      if (disposed || fallbackPollTimer !== null) return;
      void runFallbackPoll();
      fallbackPollTimer = setInterval(() => {
        if (!disposed) {
          void runFallbackPoll();
        }
      }, LIVE_STREAM_FALLBACK_POLL_MS);
    };

    const markConfirmed = () => {
      lastActivityAtRef.current = Date.now();
      reconnectAttemptRef.current = 0;
      consecutiveErrorsRef.current = 0;
      stopFallbackTimer();
      setPollingState(null);
      setConnState({ url, gen: streamGen, status: "open" });
    };

    const handleFailure = (immediateDelay: boolean) => {
      if (disposed) return;
      closeCurrentEs();
      setConnState({ url, gen: streamGen, status: "error" });
      consecutiveErrorsRef.current += 1;
      const errs = consecutiveErrorsRef.current;
      if (
        errs === 1 &&
        Date.now() - lastDataAtRef.current > LIVE_STREAM_RESUME_SNAPSHOT_AGE_MS
      ) {
        void fetchSnapshotQuiet(url);
      }
      if (shouldEnterFallbackPolling(errs)) {
        ensureFallbackPolling();
      }
      const attempt = Math.min(reconnectAttemptRef.current, 5);
      reconnectAttemptRef.current = Math.min(attempt + 1, 5);
      scheduleReconnect(computeReconnectDelayMs(attempt, immediateDelay));
    };

    openStream = () => {
      if (disposed) return;
      clearReconnectTimer();
      closeCurrentEs();

      const now = Date.now();
      connectStartedAt = now;
      lastActivityAtRef.current = now;

      const fullUrl = buildStreamUrl(url, lastHashRef.current);
      const es = new EventSource(fullUrl);
      currentEs = es;
      esRef.current = es;

      const handleUpdate = (ev: MessageEvent) => {
        if (disposed || currentEs !== es) return;
        const ts = Date.now();
        lastDataAtRef.current = ts;
        markConfirmed();
        try {
          const parsed = JSON.parse(ev.data) as T & { hash?: string };
          const prevHash = lastHashRef.current;
          const nextHash =
            parsed &&
            typeof parsed === "object" &&
            "hash" in parsed &&
            parsed.hash
              ? String(parsed.hash)
              : prevHash;
          const dataChanged = nextHash !== prevHash;
          lastHashRef.current = nextHash;
          setStreamed({
            url,
            baseHash: initialHash,
            value: parsed,
            latestHash: nextHash,
          });
          recordFreshness(url, ts, dataChanged);
          setNowMs(ts);
        } catch {
          // Ignore malformed frame
        }
      };

      const handleReady = (ev: MessageEvent) => {
        if (disposed || currentEs !== es) return;
        try {
          const parsed = JSON.parse(ev.data) as { hash?: string };
          if (parsed?.hash) lastHashRef.current = parsed.hash;
        } catch {
          // Ignore
        }
        const ts = Date.now();
        lastDataAtRef.current = ts;
        markConfirmed();
        recordFreshness(url, ts, false);
        setNowMs(ts);
      };

      const handlePing = () => {
        if (disposed || currentEs !== es) return;
        const ts = Date.now();
        markConfirmed();
        recordFreshness(url, ts, false);
        setNowMs(ts);
      };

      const handleStreamError = () => {
        if (disposed || currentEs !== es) return;
        handleFailure(false);
      };

      // Transport open updates UI activity only; error counter & fallback polling
      // stay armed until a confirmed server frame (`ready`, `update`, `ping`) arrives.
      es.onopen = () => {
        if (disposed || currentEs !== es) return;
        lastActivityAtRef.current = Date.now();
        setConnState({ url, gen: streamGen, status: "open" });
      };

      es.addEventListener("update", handleUpdate as EventListener);
      es.addEventListener("ready", handleReady as EventListener);
      es.addEventListener("ping", handlePing as EventListener);
      es.addEventListener("stream_error", handleStreamError as EventListener);

      es.onerror = () => {
        if (disposed || currentEs !== es) return;
        handleFailure(false);
      };
    };

    openStream();

    const watchdog = window.setInterval(() => {
      if (disposed || reconnectTimer !== null) return;
      const staleReason = isStreamStale({
        readyState: esRef.current?.readyState ?? null,
        nowMs: Date.now(),
        connectStartedAtMs: connectStartedAt,
        lastActivityAtMs: lastActivityAtRef.current,
      });
      if (!staleReason) return;
      handleFailure(staleReason !== "connect_timeout");
    }, LIVE_STREAM_WATCHDOG_MS);

    return () => {
      disposed = true;
      clearReconnectTimer();
      stopFallbackTimer();
      window.clearInterval(watchdog);
      closeCurrentEs();
    };
  }, [fetchSnapshotQuiet, initialHash, isWatching, recordFreshness, streamGen, url]);

  const refresh = useCallback(async () => {
    if (!url) return;
    refreshAbortRef.current?.abort();
    const ac = new AbortController();
    refreshAbortRef.current = ac;
    const seq = ++refreshSeqRef.current;

    setRefreshing(true);
    reconnectAttemptRef.current = 0;
    consecutiveErrorsRef.current = 0;

    try {
      const res = await fetch(buildSnapshotUrl(url, Date.now()), {
        cache: "no-store",
        signal: ac.signal,
      });
      if (res.ok && !ac.signal.aborted && seq === refreshSeqRef.current) {
        const parsed = (await res.json()) as T & { hash?: string };
        if (ac.signal.aborted || seq !== refreshSeqRef.current) return;
        const now = Date.now();
        const prevHash = lastHashRef.current;
        const nextHash =
          parsed &&
          typeof parsed === "object" &&
          "hash" in parsed &&
          parsed.hash
            ? String(parsed.hash)
            : prevHash;
        const dataChanged = nextHash !== prevHash;
        lastHashRef.current = nextHash;
        lastDataAtRef.current = now;
        lastActivityAtRef.current = now;
        setStreamed({
          url,
          baseHash: initialHash,
          value: parsed,
          latestHash: nextHash,
        });
        recordFreshness(url, now, dataChanged);
        setNowMs(now);
        setIsOnline(true);
        setPageHidden(false);
        if (typeof document !== "undefined") {
          setTabVisible(document.visibilityState === "visible");
        }
      }
    } catch {
      // Ignore abort or transient network errors; stream recycle still runs below
    } finally {
      if (seq === refreshSeqRef.current) {
        setRefreshing(false);
        refreshAbortRef.current = null;
        if (enabled) {
          lastResumeAtRef.current = Date.now();
          setStreamGen((g) => g + 1);
        }
      }
    }
  }, [enabled, initialHash, recordFreshness, url]);

  // Lightweight 15s tick while visible so countdowns & freshness labels stay fresh with 0 network calls
  useEffect(() => {
    if (!tabVisible) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, LIVE_STREAM_TICK_MS);
    return () => window.clearInterval(timer);
  }, [tabVisible]);

  const connected =
    isWatching &&
    Boolean(url) &&
    connState?.url === url &&
    connState?.gen === streamGen &&
    connState?.status === "open";
  const polling =
    isWatching &&
    Boolean(url) &&
    !connected &&
    pollingState?.url === url &&
    pollingState?.gen === streamGen &&
    pollingState?.healthy === true;

  const activeFreshness =
    freshnessState &&
    freshnessState.url === url &&
    freshnessState.baseHash === initialHash
      ? freshnessState
      : null;
  const lastCheckedAtMs =
    activeFreshness?.checkedAtMs ??
    (initialNowMs != null && Number.isFinite(initialNowMs)
      ? initialNowMs
      : null);
  const lastUpdatedAtMs = activeFreshness?.updatedAtMs ?? null;

  return {
    data,
    connected,
    polling,
    paused: enabled && !isWatching,
    refreshing,
    nowMs,
    lastCheckedAtMs,
    lastUpdatedAtMs,
    refresh,
  };
}
