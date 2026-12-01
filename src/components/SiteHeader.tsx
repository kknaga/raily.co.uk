"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dices, Menu, Route, X } from "lucide-react";
import { RailyLogo } from "./RailyLogo";
import { ThemeToggle } from "./ThemeToggle";

const NAV_ITEMS: Array<{ href: string; label: string; isFun?: boolean }> = [
  { href: "/delays", label: "Delays" },
  { href: "/cancellations", label: "Cancellations" },
  { href: "/delay-repay", label: "Delay Repay" },
  { href: "/operators", label: "Operators" },
  { href: "/journeys", label: "Journeys" },
  { href: "/trains", label: "Trains" },
  { href: "/crowding", label: "Crowding" },
  { href: "/stations", label: "Stations" },
  { href: "/random-ride", label: "Random Ride", isFun: true },
];

const DRAWER_GROUPS: Array<{
  title: string;
  items: Array<{ href: string; label: string; isFun?: boolean }>;
}> = [
  {
    title: "Check & Alerts",
    items: [
      { href: "/", label: "Home" },
      { href: "/journey", label: "Journey & Delay Repay" },
      { href: "/delays", label: "Delays" },
      { href: "/cancellations", label: "Cancellations" },
      { href: "/delay-repay", label: "Delay Repay" },
      { href: "/punctuality", label: "Punctuality" },
    ],
  },
  {
    title: "Explore Network",
    items: [
      { href: "/punctuality", label: "Punctuality" },
      { href: "/operators", label: "Operators" },
      { href: "/stations", label: "Stations" },
      { href: "/journeys", label: "Journeys" },
      { href: "/trains", label: "Fleet & Trains" },
      { href: "/crowding", label: "Live Crowding" },
    ],
  },
  {
    title: "Fun",
    items: [{ href: "/random-ride", label: "Random Ride", isFun: true }],
  },
  {
    title: "About",
    items: [
      { href: "/about", label: "Methodology & Licences" },
      { href: "/privacy", label: "Privacy Policy" },
    ],
  },
];

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SiteHeader() {
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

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

  return (
    <>
      <div className="border-b border-white/10 bg-[#14181F] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] pt-[env(safe-area-inset-top,0px)] text-[#E6E2D8] dark:bg-[#090B0F]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-1.5 text-[11px] leading-tight sm:px-6">
          <p className="min-w-0 truncate text-[#C9CFD8]">
            <span className="font-medium text-[#F2EFE9]">
              Independent UK rail performance archive
            </span>
            <span className="hidden md:inline">
              {" "}
              · Live National Rail Darwin &amp; Network Rail Consist data
            </span>
          </p>
          <nav
            aria-label="About and methodology"
            className="flex shrink-0 items-center gap-3 font-medium text-[#D6DCE5]"
          >
            <Link
              href="/about"
              className="transition-colors hover:text-white hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              About
            </Link>
            <span aria-hidden="true" className="h-2.5 w-px bg-white/20" />
            <Link
              href="/about#methodology"
              className="transition-colors hover:text-white hover:underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Methodology
            </Link>
          </nav>
        </div>
      </div>

      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
      <div className="rail-stripe" aria-hidden="true" />
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-14 sm:gap-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <Link
            href="/"
            aria-label="raily.co.uk — Home"
            aria-current={pathname === "/" ? "page" : undefined}
            className="inline-flex shrink-0 items-center rounded-[2px] py-0.5 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rail-blue)]"
          >
            <RailyLogo
              variant="full"
              size="md"
              decorative
              className="h-7 w-auto sm:h-7"
            />
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 lg:flex"
          >
            {NAV_ITEMS.map((item) => {
              const active = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-4 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                    active
                      ? "border-[var(--signal-crimson)] font-semibold text-[var(--text-primary)]"
                      : item.isFun
                        ? "border-transparent font-medium text-[var(--rail-blue)] hover:border-[var(--rail-blue)]/40"
                        : "border-transparent font-medium text-[var(--text-muted)] hover:border-[var(--border-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {item.isFun ? (
                    <Dices className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : null}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />

          <button
            type="button"
            onClick={openDrawer}
            aria-expanded={drawerOpen}
            aria-controls="mobile-nav-drawer"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] lg:hidden"
          >
            <Menu className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Menu</span>
          </button>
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
                aria-label="raily.co.uk — Home"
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

            <div className="space-y-5 overflow-y-auto px-4 py-4">
              <Link
                href="/journey"
                onClick={() => dialogRef.current?.close()}
                aria-current={
                  isRouteActive(pathname, "/journey") ? "page" : undefined
                }
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[3px] bg-[var(--rail-blue)] px-4 text-sm font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
              >
                <Route className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Check a Journey</span>
              </Link>

              {DRAWER_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="editorial-kicker px-2 pb-1">
                    {group.title}
                  </p>
                  <ul className="space-y-1">
                    {group.items.map((item) => {
                      const active = isRouteActive(pathname, item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={() => dialogRef.current?.close()}
                            aria-current={active ? "page" : undefined}
                            className={`flex min-h-11 items-center justify-between gap-3 rounded-[3px] px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                              active
                                ? "border-l-2 border-l-[var(--signal-crimson)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]"
                                : item.isFun
                                  ? "font-semibold text-[var(--rail-blue)] hover:bg-[var(--rail-blue-tint)]"
                                  : "font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2">
                              {item.isFun ? (
                                <Dices
                                  className="h-4 w-4 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : null}
                              <span>{item.label}</span>
                            </span>
                            {active ? (
                              <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                Current
                              </span>
                            ) : null}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>
        </div>
      </dialog>
    </header>
    </>
  );
}
