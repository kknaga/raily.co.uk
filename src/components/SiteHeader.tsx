"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Compass, MapPin, Menu, X } from "lucide-react";
import {
  ALL_UK_CITY_ID,
  getSiteCityById,
  readSiteCityId,
  requestOpenCityPicker,
  subscribeSiteCity,
  writeSiteCityId,
} from "@/lib/rail/city-catalog";
import { CitySelector } from "./CitySelector";
import { openFeedbackDialog } from "./FeedbackWidget";
import { RailyLogo } from "./RailyLogo";
import { ThemeToggle } from "./ThemeToggle";

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  matchPrefixes: string[];
}> = [
  {
    href: "/",
    label: "Commute",
    matchPrefixes: ["/"],
  },
  {
    href: "/crowding",
    label: "Crowding Hub",
    matchPrefixes: ["/crowding", "/journey", "/route/"],
  },
  {
    href: "/stats",
    label: "Network Stats",
    matchPrefixes: ["/stats"],
  },
  {
    href: "/reliability?tab=stations",
    label: "Stations",
    matchPrefixes: ["/station/"],
  },
  {
    href: "/delay-repay",
    label: "Delay Repay",
    matchPrefixes: ["/delay-repay"],
  },
  {
    href: "/reliability",
    label: "Reliability",
    matchPrefixes: ["/reliability", "/operator/"],
  },
  {
    href: "/trains",
    label: "Trains & Fleet",
    matchPrefixes: ["/trains", "/train-class/", "/train/"],
  },
  {
    href: "/guides",
    label: "Guides",
    matchPrefixes: ["/guides"],
  },
];

const SECONDARY_LINKS: Array<{ href: string; label: string }> = [
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

function isNavItemActive(
  pathname: string,
  item: (typeof NAV_ITEMS)[number],
): boolean {
  for (const prefix of item.matchPrefixes) {
    if (prefix === "/") {
      if (pathname === "/") return true;
      continue;
    }
    if (prefix.endsWith("/")) {
      if (pathname.startsWith(prefix)) return true;
    } else if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeCityId = useSyncExternalStore(
    subscribeSiteCity,
    readSiteCityId,
    () => ALL_UK_CITY_ID,
  );
  const activeCity = getSiteCityById(activeCityId);

  const closeDrawer = useCallback(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    if (!dialog?.open) return;
    if (!scroller) {
      dialog.close();
      setDrawerOpen(false);
      return;
    }
    scroller.scrollTo({ left: scroller.offsetWidth, behavior: "auto" });
  }, []);

  const openDrawer = useCallback(async () => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    if (!dialog || dialog.open) return;

    dialog.showModal();
    setDrawerOpen(true);

    if (!scroller) return;

    if (!CSS.supports("scroll-initial-target", "nearest")) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: "instant" });
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
    }

    if (dialog.open) {
      scroller.scrollTo({ left: 0, behavior: "auto" });
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    const scroller = scrollerRef.current;
    const sheet = sheetRef.current;
    if (!dialog || !scroller || !sheet) return;

    const visibleThreshold = 1 / Math.max(window.innerWidth, 1);
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio < visibleThreshold && dialog.open) {
          dialog.close();
          setDrawerOpen(false);
        } else if (entry.intersectionRatio === 1) {
          setDrawerOpen(true);
        }
      },
      { root: dialog, threshold: [visibleThreshold, 1] },
    );
    observer.observe(sheet);

    const supportsScrollTimeline = CSS.supports("animation-timeline: scroll()");
    const handleScroll = () => {
      const sheetWidth = sheet.offsetWidth;
      if (sheetWidth <= 0) return;
      const ratio = Math.max(
        0,
        Math.min(1, 1 - scroller.scrollLeft / sheetWidth),
      );
      dialog.style.setProperty("--drawer-backdrop", String(ratio));
    };

    if (!supportsScrollTimeline) {
      scroller.addEventListener("scroll", handleScroll, { passive: true });
    }

    return () => {
      observer.disconnect();
      if (!supportsScrollTimeline) {
        scroller.removeEventListener("scroll", handleScroll);
      }
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
  }, [pathname]);

  const isHome = pathname === "/";

  return (
    <header className="w-full bg-transparent pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] pt-[env(safe-area-inset-top,0px)]">
      <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={openDrawer}
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            aria-label="Open navigation menu"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[3px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
          >
            <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>

          {!isHome ? (
            <Link
              href="/"
              aria-label="raily.co.uk"
              className="inline-flex shrink-0 items-center rounded-[2px] py-0.5 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--train-ink)]"
            >
              <RailyLogo
                variant="full"
                size="sm"
                decorative
              />
            </Link>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <CitySelector />
          <ThemeToggle />
        </div>
      </div>

      <dialog
        ref={dialogRef}
        id="mobile-nav-drawer"
        aria-label="Site navigation"
        onClose={() => setDrawerOpen(false)}
        onCancel={(e) => {
          if (e.cancelable) {
            e.preventDefault();
            closeDrawer();
          }
        }}
        onClick={(e) => {
          const sheet = sheetRef.current;
          if (sheet && !sheet.contains(e.target as Node)) {
            closeDrawer();
          }
        }}
        className="raily-drawer"
      >
        <div ref={scrollerRef} className="raily-drawer-scroller">
          <nav
            ref={sheetRef}
            aria-label="Mobile navigation"
            className="raily-drawer-sheet border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <Link
                href="/"
                onClick={() => dialogRef.current?.close()}
                aria-label="raily.co.uk"
                className="inline-flex items-center rounded-[2px] py-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rail-blue)]"
              >
                <RailyLogo variant="full" size="sm" decorative />
              </Link>
              <button
                type="button"
                autoFocus
                onClick={closeDrawer}
                aria-label="Close menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto px-4 py-4">
              <div className="space-y-1 border-b border-[var(--border-subtle)] pb-3">
                <div className="flex items-center justify-between gap-2 px-3">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                    Network scope
                  </span>
                  {activeCity ? (
                    <button
                      type="button"
                      onClick={() => {
                        writeSiteCityId(ALL_UK_CITY_ID);
                        dialogRef.current?.close();
                        router.refresh();
                      }}
                      className="cursor-pointer text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                    >
                      All UK
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    dialogRef.current?.close();
                    requestOpenCityPicker();
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[3px] px-3 text-left transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {activeCity ? (
                      <MapPin
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-primary)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Compass
                        className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {activeCity ? activeCity.label : "All UK"}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--text-muted)]">
                    Change
                  </span>
                </button>
              </div>

              <ul className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const active = isNavItemActive(pathname, item);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => dialogRef.current?.close()}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 items-center justify-between gap-3 rounded-[3px] px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
                          active
                            ? "border-l-2 border-l-[var(--train-ink)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                            : "font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <div className="border-t border-[var(--border-subtle)] pt-3">
                <ul className="space-y-1">
                  {SECONDARY_LINKS.map((item) => {
                    const active = pathname === item.href;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => dialogRef.current?.close()}
                          aria-current={active ? "page" : undefined}
                          className={`flex min-h-11 items-center rounded-[3px] px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
                            active
                              ? "border-l-2 border-l-[var(--train-ink)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                              : "font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {item.label}
                        </Link>
                      </li>
                    );
                  })}
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        dialogRef.current?.close();
                        openFeedbackDialog();
                      }}
                      aria-label="Send feedback"
                      className="flex min-h-11 w-full cursor-pointer items-center rounded-[3px] px-3 text-left text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                    >
                      Send feedback
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </nav>
        </div>
      </dialog>
    </header>
  );
}
