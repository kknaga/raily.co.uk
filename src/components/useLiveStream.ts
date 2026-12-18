"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

export interface UseLiveStreamResult<T> {
  data: T;
  connected: boolean;
  paused: boolean;
  nowMs: number;
}

/**
 * Frugal SSE live-stream hook:
 * - Only opens an EventSource when `enabled` is true AND the user is actively watching
 *   (tab visible, online, and container near/within viewport).
 * - Immediately disconnects when backgrounded or scrolled out of view.
 * - Sends `&v=<lastHash>` on reconnect so unchanged data costs 0 redundant payload.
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
    baseHash: string;
    value: T;
    latestHash: string;
  } | null>(null);
  const [connectedForUrl, setConnectedForUrl] = useState<string | null>(null);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible",
  );
  const [inView, setInView] = useState(true);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastHashRef = useRef(initialHash);

  const activeStreamed =
    streamed && streamed.baseHash === initialHash ? streamed : null;
  const data = activeStreamed ? activeStreamed.value : initialData;

  useEffect(() => {
    lastHashRef.current = activeStreamed?.latestHash ?? initialHash;
  }, [activeStreamed?.latestHash, initialHash]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = () => {
      setTabVisible(document.visibilityState === "visible");
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Pause stream when container is far off-screen or skipped by content-visibility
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
  }, [containerRef]);

  const isWatching = enabled && Boolean(url) && tabVisible && inView && isOnline;

  useEffect(() => {
    if (!isWatching || !url) {
      return;
    }

    const sep = url.includes("?") ? "&" : "?";
    const fullUrl = lastHashRef.current
      ? `${url}${sep}v=${encodeURIComponent(lastHashRef.current)}`
      : url;
    const es = new EventSource(fullUrl);

    es.onopen = () => {
      setConnectedForUrl(url);
    };

    const handleUpdate = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as T & { hash?: string };
        const nextHash =
          parsed && typeof parsed === "object" && "hash" in parsed && parsed.hash
            ? String(parsed.hash)
            : lastHashRef.current;
        lastHashRef.current = nextHash;
        setStreamed({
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
      try {
        const parsed = JSON.parse(ev.data) as { hash?: string };
        if (parsed?.hash) lastHashRef.current = parsed.hash;
      } catch {
        // Ignore
      }
      setConnectedForUrl(url);
    };

    es.addEventListener("update", handleUpdate as EventListener);
    es.addEventListener("ready", handleReady as EventListener);
    es.onerror = () => {
      setConnectedForUrl((prev) => (prev === url ? null : prev));
    };

    return () => {
      es.removeEventListener("update", handleUpdate as EventListener);
      es.removeEventListener("ready", handleReady as EventListener);
      es.close();
    };
  }, [initialHash, isWatching, url]);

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
    connected: isWatching && Boolean(url) && connectedForUrl === url,
    paused: enabled && !isWatching,
    nowMs,
  };
}
