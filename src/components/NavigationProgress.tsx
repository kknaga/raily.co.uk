"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const NAVIGATION_START_EVENT = "raily:navigation-start";

function isDifferentSameOriginTarget(href: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const target = new URL(href, window.location.href);
    if (target.origin !== window.location.origin) return false;
    const currentPath = `${window.location.pathname}${window.location.search}`;
    const nextPath = `${target.pathname}${target.search}`;
    return nextPath !== currentPath;
  } catch {
    return false;
  }
}

/**
 * Signal that a programmatic client navigation is starting so the top progress
 * bar begins animating immediately. No-ops when `targetHref` matches the
 * current URL or when called outside a browser.
 */
export function startNavigationProgress(targetHref?: string): void {
  if (typeof window === "undefined") return;
  if (targetHref !== undefined && !isDifferentSameOriginTarget(targetHref)) {
    return;
  }
  window.dispatchEvent(new CustomEvent(NAVIGATION_START_EVENT));
}

function NavigationProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const routeKey = search ? `${pathname}?${search}` : pathname;

  const [visible, setVisible] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");

  const activeRef = useRef(false);
  const prevRouteKeyRef = useRef(routeKey);
  const lastStatusRef = useRef("");
  const trickleTimerRef = useRef<number | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  const finishProgress = useCallback(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();

    setStatusMessage("");
    setProgress(100);
    setFinishing(true);

    fadeTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      resetTimerRef.current = window.setTimeout(() => {
        setProgress(0);
        setFinishing(false);
      }, 220);
    }, 180);
  }, [clearTimers]);

  const startProgress = useCallback(() => {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setFinishing(false);
    setProgress((current) => (current > 14 && current < 90 ? current : 14));

    statusTimerRef.current = window.setTimeout(() => {
      if (!activeRef.current) return;
      let msg = "Loading page…";
      if (msg === lastStatusRef.current) {
        msg += "\u00A0";
      }
      lastStatusRef.current = msg;
      setStatusMessage(msg);
    }, 150);

    trickleTimerRef.current = window.setInterval(() => {
      setProgress((current) => {
        if (current >= 90) return current;
        const remaining = 90 - current;
        const step = Math.max(1.2, remaining * 0.18);
        return Math.min(90, Math.round((current + step) * 10) / 10);
      });
    }, 220);

    safetyTimerRef.current = window.setTimeout(() => {
      finishProgress();
    }, 12_000);
  }, [clearTimers, finishProgress]);

  useEffect(() => {
    const handleCustomStart = () => {
      startProgress();
    };

    const handlePopState = () => {
      startProgress();
    };

    const handleDocumentClick = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;

      const interactive = target.closest(
        "button, input, select, textarea, summary, [role='button'], [role='tab']",
      );
      if (interactive && anchor.contains(interactive)) return;

      const targetAttr = anchor.getAttribute("target");
      if (targetAttr && targetAttr !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:")
      ) {
        return;
      }

      if (isDifferentSameOriginTarget(anchor.href)) {
        startProgress();
      }
    };

    window.addEventListener(NAVIGATION_START_EVENT, handleCustomStart);
    window.addEventListener("popstate", handlePopState);
    // Capture phase runs before React's delegated document listener calls preventDefault() on <Link>
    document.addEventListener("click", handleDocumentClick, { capture: true });

    return () => {
      window.removeEventListener(NAVIGATION_START_EVENT, handleCustomStart);
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleDocumentClick, {
        capture: true,
      });
      clearTimers();
    };
  }, [clearTimers, startProgress]);

  useEffect(() => {
    if (prevRouteKeyRef.current === routeKey) return;
    prevRouteKeyRef.current = routeKey;
    if (!activeRef.current) return;

    const timer = window.setTimeout(() => {
      finishProgress();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [routeKey, finishProgress]);

  return (
    <>
      <p className="sr-only" role="status">
        {statusMessage}
      </p>
      {visible || progress > 0 ? (
        <progress
          aria-hidden="true"
          value={progress}
          max={100}
          className={`raily-nav-progress pointer-events-none fixed inset-x-0 top-0 z-[100] transition-opacity duration-200 motion-reduce:transition-none ${
            visible ? "opacity-100" : "opacity-0"
          }`}
          style={{
            boxShadow: finishing
              ? "none"
              : "0 0 8px color-mix(in srgb, var(--rail-blue) 40%, transparent)",
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Top navigation progress bar shown immediately on link clicks, history changes,
 * and programmatic search navigations.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  );
}
