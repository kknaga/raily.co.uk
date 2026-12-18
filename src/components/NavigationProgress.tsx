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

  const activeRef = useRef(false);
  const prevRouteKeyRef = useRef(routeKey);
  const trickleTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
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
    setProgress((current) => (current > 12 && current < 90 ? current : 12));

    trickleTimerRef.current = window.setInterval(() => {
      setProgress((current) => {
        if (current >= 90) return current;
        const remaining = 90 - current;
        const step = Math.max(0.8, remaining * 0.16);
        return Math.min(90, Math.round((current + step) * 10) / 10);
      });
    }, 240);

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
        event.defaultPrevented ||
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
    document.addEventListener("click", handleDocumentClick);

    return () => {
      window.removeEventListener(NAVIGATION_START_EVENT, handleCustomStart);
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleDocumentClick);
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

  if (!visible && progress === 0) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-[100] h-[2.5px] transition-opacity duration-200 motion-reduce:transition-none ${
        visible ? "opacity-100" : "opacity-0"
      }`}
    >
      <div
        className="h-full origin-left transition-[width] duration-200 ease-out motion-reduce:transition-none"
        style={{
          width: `${progress}%`,
          background:
            "linear-gradient(to right, var(--rail-blue), var(--signal-crimson))",
          boxShadow: finishing
            ? "none"
            : "0 0 8px color-mix(in srgb, var(--signal-crimson) 45%, transparent)",
        }}
      />
    </div>
  );
}

/**
 * Subtle top progress bar shown during client-side route transitions and
 * programmatic search navigations.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  );
}
