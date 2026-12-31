"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type AdPlacement, getAdSenseClient } from "@/lib/adsense";
import {
  INITIAL_SCROLL_GATE_PX,
  LAZY_INTERSECTION_SETTLE_MS,
  getInitialViewportVisibilityRatio,
  isSlotEligibleForPush,
  resolveLazyRootMargin,
} from "./adViewability";

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>> & { loaded?: boolean };
    __railyAdsDeferred?: boolean;
  }
}

interface AdSlotProps {
  id: string;
  placement?: AdPlacement;
  slotId?: string;
  variant?: "horizontal" | "rectangle";
  lazy?: boolean;
  rootMargin?: string;
  className?: string;
}

function getEnvSlotId(placement: AdPlacement): string | undefined {
  switch (placement) {
    case "top":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_TOP;
    case "bottom":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_BOTTOM;
    case "mid":
      return process.env.NEXT_PUBLIC_ADSENSE_SLOT_MID;
  }
}

const MOBILE_QUERY = "(max-width: 768px)";
const emptySubscribe = () => () => {};
const subscribeMobile = (onStoreChange: () => void) => {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
};
const getMobileSnapshot = () =>
  typeof window !== "undefined" ? window.matchMedia(MOBILE_QUERY).matches : false;
const getMobileServerSnapshot = () => false;

function ensureAdSenseScriptLoaded(clientId: string): void {
  if (
    process.env.NODE_ENV !== "production" ||
    typeof document === "undefined" ||
    !clientId
  ) {
    return;
  }
  const ds = document.documentElement.dataset;
  if (ds.adsenseLoaded === "true" || ds.adsenseBlocked === "true") return;
  if (document.querySelector('script[src*="adsbygoogle.js"]')) return;

  ds.adsenseRequested = "true";
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`;
  s.crossOrigin = "anonymous";
  s.onload = () => {
    document.documentElement.dataset.adsenseLoaded = "true";
  };
  s.onerror = () => {
    document.documentElement.dataset.adsenseBlocked = "true";
  };
  document.head.appendChild(s);
}

/**
 * CLS-safe, viewability-hardened Google AdSense responsive ad unit.
 * Renders nothing unless a valid client ID and manual ad slot ID are configured.
 * Reserves container height without collapsing filled ads, gates off-screen pushes
 * with asymmetric rootMargin (top=0px) and 120ms flick-scroll settle, and defers
 * mounting `<ins>` until after hydration so adsbygoogle/adblockers cannot cause React #418.
 */
export function AdSlot({
  id,
  placement = "mid",
  slotId,
  variant = "horizontal",
  lazy = true,
  rootMargin,
  className = "",
}: AdSlotProps) {
  const pathname = usePathname();
  const asideRef = useRef<HTMLElement>(null);
  const insRef = useRef<HTMLModElement>(null);

  const client = getAdSenseClient();
  const resolvedSlot = (slotId?.trim() || getEnvSlotId(placement)?.trim()) ?? "";

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getMobileSnapshot,
    getMobileServerSnapshot,
  );
  const { rootMargin: effectiveRootMargin, bottomLookaheadPx } =
    resolveLazyRootMargin({
      isMobile,
      slotPosition: placement,
      rootMargin,
    });

  useEffect(() => {
    if (!mounted || !client || !resolvedSlot) return;
    const aside = asideRef.current;
    const ins = insRef.current;
    if (!aside || !ins) return;
    if (
      ins.dataset.pushed === "true" ||
      ins.getAttribute("data-adsbygoogle-status")
    ) {
      return;
    }

    let cancelled = false;
    let pushed = false;
    let settleTimer: number | null = null;
    let pushIntersectionObserver: IntersectionObserver | null = null;
    let adsReadyObserver: MutationObserver | null = null;
    let scrollUpgradeHandler: (() => void) | null = null;
    let onVisibilityChange: (() => void) | null = null;
    let pushRaf = 0;

    const clearSettle = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const cleanupPushWatchers = () => {
      clearSettle();
      pushIntersectionObserver?.disconnect();
      pushIntersectionObserver = null;
      adsReadyObserver?.disconnect();
      adsReadyObserver = null;
      if (scrollUpgradeHandler) {
        window.removeEventListener("scroll", scrollUpgradeHandler);
        scrollUpgradeHandler = null;
      }
      if (onVisibilityChange) {
        document.removeEventListener("visibilitychange", onVisibilityChange);
        onVisibilityChange = null;
      }
      if (pushRaf) {
        window.cancelAnimationFrame(pushRaf);
        pushRaf = 0;
      }
    };

    const tryPush = (): boolean => {
      if (cancelled || pushed) return true;
      if (
        ins.dataset.pushed === "true" ||
        ins.getAttribute("data-adsbygoogle-status")
      ) {
        pushed = true;
        return true;
      }
      if (!aside.isConnected || !ins.isConnected) return false;
      if (document.visibilityState === "hidden") return false;
      if (document.documentElement.dataset.adsenseBlocked === "true") {
        pushed = true;
        return true;
      }

      const adsWin = window.adsbygoogle;
      if (
        !adsWin?.loaded &&
        document.documentElement.dataset.adsenseLoaded !== "true"
      ) {
        if (!window.__railyAdsDeferred) {
          ensureAdSenseScriptLoaded(client);
        }
        return false;
      }

      const rect = aside.getBoundingClientRect();
      if (
        !isSlotEligibleForPush({
          rect,
          viewportHeight: window.innerHeight || 0,
          scrollY: window.scrollY || 0,
          isLazy: lazy,
          bottomLookaheadPx,
        })
      ) {
        return false;
      }

      try {
        pushed = true;
        ins.dataset.pushed = "true";
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // Ignore AdSense initialization errors when blocked by ad blockers
      }
      return true;
    };

    const scheduleDelayedPush = () => {
      if (cancelled || pushRaf || pushed) return;
      pushRaf = window.requestAnimationFrame(() => {
        pushRaf = 0;
        if (tryPush()) {
          cleanupPushWatchers();
        }
      });
    };

    const attachIntersectionObserver = () => {
      if (cancelled || pushed || typeof IntersectionObserver === "undefined") {
        return;
      }
      pushIntersectionObserver?.disconnect();
      clearSettle();
      pushIntersectionObserver = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) {
            clearSettle();
            return;
          }
          const rect = aside.getBoundingClientRect();
          if (rect.bottom <= 0) {
            clearSettle();
            return;
          }
          const winH = window.innerHeight || 0;
          if (
            winH > 0 &&
            getInitialViewportVisibilityRatio(rect, winH) >= 0.5
          ) {
            clearSettle();
            scheduleDelayedPush();
            return;
          }
          if (settleTimer === null) {
            settleTimer = window.setTimeout(() => {
              settleTimer = null;
              if (cancelled || !aside.isConnected) return;
              const latestRect = aside.getBoundingClientRect();
              const latestWinH = window.innerHeight || 0;
              if (
                latestRect.bottom > 0 &&
                (latestWinH <= 0 ||
                  latestRect.top <= latestWinH + bottomLookaheadPx)
              ) {
                scheduleDelayedPush();
              }
            }, LAZY_INTERSECTION_SETTLE_MS);
          }
        },
        {
          rootMargin: lazy
            ? effectiveRootMargin
            : `0px 0px ${Math.max(bottomLookaheadPx, 200)}px 0px`,
          threshold: [0, 0.5],
        },
      );
      pushIntersectionObserver.observe(aside);
    };

    if (!tryPush()) {
      if (typeof IntersectionObserver !== "undefined") {
        if (lazy && (window.scrollY || 0) < INITIAL_SCROLL_GATE_PX) {
          pushIntersectionObserver = new IntersectionObserver(
            (entries) => {
              if (!entries.some((entry) => entry.isIntersecting)) return;
              const latestRect = aside.getBoundingClientRect();
              const latestWinH = window.innerHeight || 0;
              if (
                latestWinH > 0 &&
                getInitialViewportVisibilityRatio(latestRect, latestWinH) >= 0.5
              ) {
                scheduleDelayedPush();
              }
            },
            { rootMargin: "0px 0px 0px 0px", threshold: [0, 0.5] },
          );
          pushIntersectionObserver.observe(aside);

          scrollUpgradeHandler = () => {
            if ((window.scrollY || 0) < 16) return;
            if (scrollUpgradeHandler) {
              window.removeEventListener("scroll", scrollUpgradeHandler);
              scrollUpgradeHandler = null;
            }
            attachIntersectionObserver();
          };
          window.addEventListener("scroll", scrollUpgradeHandler, {
            passive: true,
          });
        } else {
          attachIntersectionObserver();
        }
      }

      if (typeof MutationObserver !== "undefined") {
        adsReadyObserver = new MutationObserver(scheduleDelayedPush);
        adsReadyObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-adsense-loaded", "data-adsense-blocked"],
        });
      }

      onVisibilityChange = () => {
        if (document.visibilityState !== "hidden") {
          scheduleDelayedPush();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    return () => {
      cancelled = true;
      cleanupPushWatchers();
    };
  }, [mounted, client, resolvedSlot, pathname, lazy, effectiveRootMargin, bottomLookaheadPx]);

  if (!client || !resolvedSlot) {
    return null;
  }

  if (!mounted) {
    return (
      <div
        aria-hidden="true"
        className={`max-w-full overflow-x-clip rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-3 ${className}`}
      >
        <div id={`raily-ad-${id}`} data-ad-variant={variant}>
          <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Advertisement
          </span>
        </div>
      </div>
    );
  }

  return (
    <aside
      ref={asideRef}
      aria-label="Advertisement"
      className={`max-w-full overflow-hidden overflow-x-clip rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-3 ${className}`}
    >
      <div id={`raily-ad-${id}`} data-ad-variant={variant}>
        <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          Advertisement
        </span>
        <ins
          key={`${pathname}-${id}-${resolvedSlot}`}
          ref={insRef}
          className="adsbygoogle"
          style={{ display: "block", width: "100%", textAlign: "center" }}
          data-ad-client={client}
          data-ad-slot={resolvedSlot}
          data-ad-format="auto"
          data-full-width-responsive={isMobile ? "false" : "true"}
        />
      </div>
    </aside>
  );
}
