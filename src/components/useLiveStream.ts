"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  buildSnapshotUrl,
  buildStreamUrl,
  computeReconnectDelayMs,
  isStreamStale,
  LIVE_STREAM_WATCHDOG_MS,
  shouldReconnectOnFocus,
} from "@/lib/live-stream-helpers";

export interface UseLiveStreamResult<T> {
  data: T;
  connected: boolean;
  paused: boolean;
  refreshing: boolean;
  nowMs: number;
  refresh: () => Promise<void>;
}

/**
 * Frugal SSE live-stream hook:
 * - Only opens an EventSource when `enabled` is true AND the user is actively watching
 *   (tab visible, not bfcache-hidden/frozen, online, and container near/within viewport).
 * - Cleanly disconnects on leave/background and force-reconnects on return
 *   (`visibilitychange`, `pageshow`, `resume`, `focus`, `online`).
 * - Monitors observable server `ping` events via a watchdog to recover from half-open
 *   sockets, `EventSource.CLOSED` states, and stalled handshakes.
 * - Sends `&v=<lastHash>` on reconnect so unchanged data costs 0 redundant payload,
 *   and exposes `refresh()` for a one-shot JSON snapshot fallback + stream recycle.
 */
export function useLiveStream<T>({
  url,
  initialData,
  initialHash,
  enabled,
  containerRef,
}: {
  url: string | null;
  initialData: T;
  initialHash: string;
  enabled: boolean;
  containerRef?: RefObject<HTMLElement | null>;
}): UseLiveStreamResult<T> {
  const [streamed, setStreamed] = useState<{
    url: string;
    baseHash: string;
    value: T;
    latestHash: string;
  } | null>(null);
  const [connState, setConnState] = useState<{
    url: string;
    gen: number;
    status: "open" | "error";
  } | null>(null);
  const [streamGen, setStreamGen] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible",
  );
  const [pageHidden, setPageHidden] = useState(false);
  const [inView, setInView] = useState(true);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  const lastHashRef = useRef(initialHash);
  const esRef = useRef<EventSource | null>(null);
  const lastActivityAtRef = useRef(0);
  const lastResumeAtRef = useRef(0);
  const reconnectAttemptRef = useRef(0);
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef(0);

  const activeStreamed =
    streamed && streamed.url === url && streamed.baseHash === initialHash
      ? streamed
      : null;
  const data = activeStreamed ? activeStreamed.value : initialData;

  useEffect(() => {
    lastHashRef.current = activeStreamed?.latestHash ?? initialHash;
  }, [activeStreamed?.latestHash, initialHash]);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;

    const triggerResume = () => {
      const now = Date.now();
      reconnectAttemptRef.current = 0;
      lastResumeAtRef.current = now;
      setStreamGen((g) => g + 1);
      setNowMs(now);
    };

    const onVisibility = () => {
      const visible = document.visibilityState === "visible";
      setTabVisible(visible);
      if (visible) {
        setPageHidden(false);
        setIsOnline(navigator.onLine);
        triggerResume();
      }
    };

    const onPageHide = () => {
      setPageHidden(true);
    };

    const onPageShow = (ev: PageTransitionEvent) => {
      setPageHidden(false);
      setTabVisible(document.visibilityState === "visible");
      setIsOnline(navigator.onLine);
      if (ev.persisted) {
        triggerResume();
      }
    };

    const onFreeze = () => {
      setPageHidden(true);
    };

    const onResume = () => {
      setPageHidden(false);
      setTabVisible(document.visibilityState === "visible");
      setIsOnline(navigator.onLine);
      triggerResume();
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
        triggerResume();
      }
    };

    const onOnline = () => {
      setIsOnline(true);
      triggerResume();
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
  }, []);

  // Re-observe container when conditional UI mounts/switches or page returns from background
  useEffect(() => {
    const el = containerRef?.current;
    if (!el || typeof window === "undefined") return;

    const onContentVis = (ev: Event) => {
      const skipped = (ev as Event & { skipped?: boolean }).skipped;
      if (typeof skipped === "boolean") {
        setInView(!skipped);
      }
    };
    el.addEventListener("contentvisibilityautostatechange", onContentVis);

    const observer =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries.at(-1);
              if (entry) setInView(entry.isIntersecting);
            },
            { rootMargin: "200px" },
          )
        : null;
    observer?.observe(el);

    return () => {
      el.removeEventListener("contentvisibilityautostatechange", onContentVis);
      observer?.disconnect();
    };
  }, [containerRef, enabled, pageHidden, streamGen, tabVisible, url]);

  const isWatching =
    enabled && Boolean(url) && tabVisible && !pageHidden && inView && isOnline;

  useEffect(() => {
    if (!isWatching || !url) {
      return;
    }

    let disposed = false;
    let currentEs: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let connectStartedAt = Date.now();

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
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

    const markActivity = () => {
      lastActivityAtRef.current = Date.now();
      reconnectAttemptRef.current = 0;
      setConnState({ url, gen: streamGen, status: "open" });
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
        markActivity();
        try {
          const parsed = JSON.parse(ev.data) as T & { hash?: string };
          const nextHash =
            parsed &&
            typeof parsed === "object" &&
            "hash" in parsed &&
            parsed.hash
              ? String(parsed.hash)
              : lastHashRef.current;
          lastHashRef.current = nextHash;
          setStreamed({
            url,
            baseHash: initialHash,
            value: parsed,
            latestHash: nextHash,
          });
          setNowMs(Date.now());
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
        markActivity();
        setNowMs(Date.now());
      };

      const handlePing = () => {
        if (disposed || currentEs !== es) return;
        markActivity();
      };

      es.onopen = () => {
        if (disposed || currentEs !== es) return;
        markActivity();
      };

      es.addEventListener("update", handleUpdate as EventListener);
      es.addEventListener("ready", handleReady as EventListener);
      es.addEventListener("ping", handlePing as EventListener);

      es.onerror = () => {
        if (disposed || currentEs !== es) return;
        closeCurrentEs();
        setConnState({ url, gen: streamGen, status: "error" });
        const attempt = Math.min(reconnectAttemptRef.current, 5);
        reconnectAttemptRef.current = Math.min(attempt + 1, 5);
        scheduleReconnect(computeReconnectDelayMs(attempt, false));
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

      closeCurrentEs();
      setConnState({ url, gen: streamGen, status: "error" });
      if (staleReason === "connect_timeout") {
        const attempt = Math.min(reconnectAttemptRef.current, 5);
        reconnectAttemptRef.current = Math.min(attempt + 1, 5);
        scheduleReconnect(computeReconnectDelayMs(attempt, false));
      } else {
        scheduleReconnect(computeReconnectDelayMs(0, true));
      }
    }, LIVE_STREAM_WATCHDOG_MS);

    return () => {
      disposed = true;
      clearReconnectTimer();
      window.clearInterval(watchdog);
      closeCurrentEs();
    };
  }, [initialHash, isWatching, streamGen, url]);

  const refresh = useCallback(async () => {
    if (!url) return;
    refreshAbortRef.current?.abort();
    const ac = new AbortController();
    refreshAbortRef.current = ac;
    const seq = ++refreshSeqRef.current;

    setRefreshing(true);
    reconnectAttemptRef.current = 0;

    try {
      const res = await fetch(buildSnapshotUrl(url, Date.now()), {
        cache: "no-store",
        signal: ac.signal,
      });
      if (res.ok && !ac.signal.aborted && seq === refreshSeqRef.current) {
        const parsed = (await res.json()) as T & { hash?: string };
        if (ac.signal.aborted || seq !== refreshSeqRef.current) return;
        const nextHash =
          parsed &&
          typeof parsed === "object" &&
          "hash" in parsed &&
          parsed.hash
            ? String(parsed.hash)
            : lastHashRef.current;
        lastHashRef.current = nextHash;
        setStreamed({
          url,
          baseHash: initialHash,
          value: parsed,
          latestHash: nextHash,
        });
        setNowMs(Date.now());
        setIsOnline(true);
        setPageHidden(false);
        if (typeof document !== "undefined") {
          setTabVisible(document.visibilityState === "visible");
        }
        setInView(true);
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
  }, [enabled, initialHash, url]);

  // Lightweight 30s tick while visible so "Updated Xm ago" stays fresh with 0 network calls
  useEffect(() => {
    if (!tabVisible) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [tabVisible]);

  return {
    data,
    connected:
      isWatching &&
      Boolean(url) &&
      connState?.url === url &&
      connState?.gen === streamGen &&
      connState?.status === "open",
    paused: enabled && !isWatching,
    refreshing,
    nowMs,
    refresh,
  };
}
