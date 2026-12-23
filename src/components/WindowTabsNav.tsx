"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { TimeWindow } from "@/lib/queries/leaderboards";

const WINDOWS: Array<{ id: TimeWindow; label: string }> = [
  { id: "24h", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
];

export function WindowTabsNav({
  basePath,
  current,
  preservedParams,
}: {
  basePath: string;
  current: TimeWindow;
  preservedParams?: Record<string, string | undefined>;
}) {
  const searchParams = useSearchParams();

  const buildHref = (nextWindow: TimeWindow) => {
    const sp = new URLSearchParams(searchParams.toString());
    if (preservedParams) {
      for (const [k, v] of Object.entries(preservedParams)) {
        if (k === "window") continue;
        if (!sp.has(k) && v !== undefined && v !== "") {
          sp.set(k, v);
        }
      }
    }
    sp.set("window", nextWindow);
    return `${basePath}?${sp.toString()}`;
  };

  return (
    <nav
      aria-label="Time window"
      className="grid w-full grid-cols-4 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 sm:inline-flex sm:w-auto"
    >
      {WINDOWS.map((w) => {
        const active = w.id === current;
        return (
          <Link
            key={w.id}
            rel="nofollow"
            scroll={false}
            href={buildHref(w.id)}
            aria-current={active ? "page" : undefined}
            className={
              active
                ? "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-[2px] bg-[var(--train-ink)] px-2.5 py-1 text-xs font-semibold text-[var(--bg-page)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-7 sm:px-3"
                : "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-[2px] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-7 sm:px-3"
            }
          >
            {w.label}
          </Link>
        );
      })}
    </nav>
  );
}
