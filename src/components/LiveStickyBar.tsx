"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { formatLiveFreshness } from "@/lib/live-stream-helpers";
import { computeScrollAnchorDelta } from "@/lib/live-trip-display";
import { LiveRefreshButton } from "./LiveRefreshButton";

export function LiveStatusReadout({
  streaming,
  connected,
  polling,
  paused,
  refreshing,
  lastCheckedAtMs,
  lastUpdatedAtMs,
  nowMs,
  idleLabel,
  activeLabel = "Live",
  activeTone = "live",
}: {
  streaming: boolean;
  connected: boolean;
  polling: boolean;
  paused: boolean;
  refreshing: boolean;
  lastCheckedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  nowMs: number;
  idleLabel?: string | null;
  activeLabel?: string | null;
  activeTone?: "live" | "muted";
}) {
  const freshness = formatLiveFreshness({
    lastCheckedAtMs,
    lastUpdatedAtMs,
    nowMs,
  });

  if (streaming && (connected || polling)) {
    const statusPart = refreshing ? "Refreshing…" : freshness;
    const showDot = Boolean(activeLabel) && activeTone === "live";
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] tabular-nums">
        {showDot ? (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--live-ink)]"
            aria-hidden="true"
          />
        ) : null}
        {activeLabel ? (
          <span
            className={`shrink-0 font-medium ${
              activeTone === "live"
                ? "text-[var(--live-ink)]"
                : "text-[var(--text-muted)]"
            }`}
          >
            {activeLabel}
          </span>
        ) : null}
        {activeLabel && statusPart ? (
          <span aria-hidden="true" className="text-[var(--text-muted)]">
            ·
          </span>
        ) : null}
        {statusPart ? (
          <span className="truncate text-[var(--text-muted)]">
            {statusPart}
          </span>
        ) : null}
      </span>
    );
  }

  if (streaming && paused) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
        <span className="truncate">
          Paused{freshness ? ` · ${freshness}` : ""}
        </span>
      </span>
    );
  }

  if (streaming) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]/55"
          aria-hidden="true"
        />
        <span className="truncate">
          {refreshing ? "Refreshing…" : "Reconnecting…"}
        </span>
      </span>
    );
  }

  const parts = [idleLabel, refreshing ? "Refreshing…" : freshness].filter(
    (part): part is string => Boolean(part),
  );
  if (parts.length === 0) return null;

  return (
    <span className="inline-flex min-w-0 items-center font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
      <span className="truncate">{parts.join(" · ")}</span>
    </span>
  );
}

/**
 * Quiet single-row sticky bar for live status, freshness, and manual refresh.
 * Uses CSS `container-type: scroll-state` with an IntersectionObserver `.is-stuck`
 * fallback for Firefox and Safari.
 */
export function LiveStickyBar({
  streaming,
  connected,
  polling,
  paused,
  refreshing,
  lastCheckedAtMs,
  lastUpdatedAtMs,
  nowMs,
  idleLabel,
  onRefresh,
  refreshLabel = "Refresh live updates",
  contextSlot,
  rightExtra,
  barRef,
  className = "",
}: {
  streaming: boolean;
  connected: boolean;
  polling: boolean;
  paused: boolean;
  refreshing: boolean;
  lastCheckedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  nowMs: number;
  idleLabel?: string | null;
  onRefresh: () => void | Promise<void>;
  refreshLabel?: string;
  contextSlot?: ReactNode;
  rightExtra?: ReactNode;
  barRef?: RefObject<HTMLDivElement | null>;
  className?: string;
}) {
  const localRef = useRef<HTMLDivElement | null>(null);

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      if (barRef) {
        barRef.current = node;
      }
    },
    [barRef],
  );

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    if (
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("container-type: scroll-state")
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const stuck =
          entry.intersectionRatio < 1 && entry.boundingClientRect.top <= 2;
        el.classList.toggle("is-stuck", stuck);
      },
      { threshold: [0, 1], rootMargin: "-1px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.classList.remove("is-stuck");
    };
  }, []);

  return (
    <div ref={setRefs} className={`raily-sticky-bar -mx-4 sm:-mx-6 ${className}`}>
      <div className="raily-sticky-bar-inner flex items-center justify-between gap-2 px-4 py-2 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] sm:px-6">
        <div className="flex min-w-0 items-center gap-1.5">
          <LiveStatusReadout
            streaming={streaming}
            connected={connected}
            polling={polling}
            paused={paused}
            refreshing={refreshing}
            lastCheckedAtMs={lastCheckedAtMs}
            lastUpdatedAtMs={lastUpdatedAtMs}
            nowMs={nowMs}
            idleLabel={idleLabel}
          />
          {contextSlot}
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          {rightExtra}
          <LiveRefreshButton
            refreshing={refreshing}
            onRefresh={onRefresh}
            label={refreshLabel}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Keeps the topmost visible train card locked to its viewport Y position when
 * a manual refresh or live update adds/removes earlier trains above it.
 */
export function useTripListScrollAnchor({
  listRef,
  stickyBarRef,
  listSignature,
}: {
  listRef: RefObject<HTMLElement | null>;
  stickyBarRef: RefObject<HTMLElement | null>;
  listSignature: string;
}): {
  captureNow: () => void;
  skipNextAdjustment: () => void;
} {
  const anchorRef = useRef<{ id: string; top: number } | null>(null);
  const skipNextRef = useRef(false);
  const prevSigRef = useRef(listSignature);

  const captureNow = useCallback(() => {
    if (typeof window === "undefined") return;
    const container = listRef.current;
    if (!container) {
      anchorRef.current = null;
      return;
    }

    const minTop = Math.max(
      0,
      stickyBarRef.current?.getBoundingClientRect().bottom ?? 0,
    );
    const listTop = container.getBoundingClientRect().top;
    if (window.scrollY <= 40 || listTop >= minTop - 8) {
      anchorRef.current = null;
      return;
    }

    const cards = container.querySelectorAll<HTMLElement>("[data-trip-anchor]");
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      if (rect.bottom > minTop + 12) {
        const id = card.dataset.tripAnchor;
        if (id) {
          anchorRef.current = { id, top: rect.top };
          return;
        }
      }
    }
    anchorRef.current = null;
  }, [listRef, stickyBarRef]);

  const skipNextAdjustment = useCallback(() => {
    skipNextRef.current = true;
    anchorRef.current = null;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        captureNow();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [captureNow]);

  useLayoutEffect(() => {
    if (prevSigRef.current === listSignature) return;
    prevSigRef.current = listSignature;

    if (skipNextRef.current) {
      skipNextRef.current = false;
      captureNow();
      return;
    }

    const anchor = anchorRef.current;
    const container = listRef.current;
    if (anchor && container && typeof window !== "undefined" && window.scrollY > 40) {
      const cards =
        container.querySelectorAll<HTMLElement>("[data-trip-anchor]");
      for (const card of cards) {
        if (card.dataset.tripAnchor === anchor.id) {
          const delta = computeScrollAnchorDelta(
            anchor.top,
            card.getBoundingClientRect().top,
          );
          if (delta !== 0) {
            window.scrollBy(0, delta);
          }
          break;
        }
      }
    }

    captureNow();
  }, [captureNow, listRef, listSignature]);

  return { captureNow, skipNextAdjustment };
}
