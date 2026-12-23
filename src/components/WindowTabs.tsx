import { Suspense } from "react";
import Link from "next/link";
import type { ArchiveCoverage, TimeWindow } from "@/lib/queries/leaderboards";
import { WindowTabsNav } from "./WindowTabsNav";

const WINDOWS: Array<{ id: TimeWindow; label: string; days: number }> = [
  { id: "24h", label: "Today", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
];

function buildFallbackHref(
  basePath: string,
  nextWindow: TimeWindow,
  preservedParams?: Record<string, string | undefined>,
): string {
  const sp = new URLSearchParams();
  if (preservedParams) {
    for (const [k, v] of Object.entries(preservedParams)) {
      if (k !== "window" && v !== undefined && v !== "") {
        sp.set(k, v);
      }
    }
  }
  sp.set("window", nextWindow);
  return `${basePath}?${sp.toString()}`;
}

function formatShortUkDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

export function formatArchiveCoverageNote(
  current: TimeWindow,
  archiveCoverage?: ArchiveCoverage | null,
): string | null {
  const currentDays = WINDOWS.find((w) => w.id === current)?.days ?? 7;
  if (
    !archiveCoverage ||
    !archiveCoverage.earliestDate ||
    !archiveCoverage.latestDate ||
    archiveCoverage.activeDays <= 0 ||
    currentDays <= archiveCoverage.activeDays
  ) {
    return null;
  }
  const dayWord = archiveCoverage.activeDays === 1 ? "day" : "days";
  return `Archive covers ${formatShortUkDate(archiveCoverage.earliestDate)} – ${formatShortUkDate(archiveCoverage.latestDate)} (${archiveCoverage.activeDays} ${dayWord} live)`;
}

function WindowTabsFallback({
  basePath,
  current,
  preservedParams,
}: {
  basePath: string;
  current: TimeWindow;
  preservedParams?: Record<string, string | undefined>;
}) {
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
            href={buildFallbackHref(basePath, w.id, preservedParams)}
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

export function WindowTabs({
  basePath,
  current,
  archiveCoverage,
  preservedParams,
}: {
  basePath: string;
  current: TimeWindow;
  archiveCoverage?: ArchiveCoverage | null;
  preservedParams?: Record<string, string | undefined>;
}) {
  const coverageNote = formatArchiveCoverageNote(current, archiveCoverage);

  return (
    <div className="flex w-full flex-col items-start gap-1.5 sm:w-auto sm:items-end">
      <Suspense
        fallback={
          <WindowTabsFallback
            basePath={basePath}
            current={current}
            preservedParams={preservedParams}
          />
        }
      >
        <WindowTabsNav
          basePath={basePath}
          current={current}
          preservedParams={preservedParams}
        />
      </Suspense>
      {coverageNote ? (
        <p className="font-mono text-[11px] text-[var(--text-muted)]">
          {coverageNote}
        </p>
      ) : null}
    </div>
  );
}
