import Link from "next/link";
import type { ArchiveCoverage, TimeWindow } from "@/lib/queries/leaderboards";

const WINDOWS: Array<{ id: TimeWindow; label: string; days: number }> = [
  { id: "24h", label: "Today", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
];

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

export function WindowTabs({
  basePath,
  current,
  archiveCoverage,
}: {
  basePath: string;
  current: TimeWindow;
  archiveCoverage?: ArchiveCoverage | null;
}) {
  const coverageNote = formatArchiveCoverageNote(current, archiveCoverage);

  return (
    <div className="flex w-full flex-col items-start gap-1.5 sm:w-auto sm:items-end">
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
              href={`${basePath}?window=${w.id}`}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-[2px] bg-[var(--rail-blue)] px-2.5 py-1 text-xs font-semibold text-[var(--on-rail-blue)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-7 sm:px-3"
                  : "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-[2px] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-7 sm:px-3"
              }
            >
              {w.label}
            </Link>
          );
        })}
      </nav>
      {coverageNote ? (
        <p className="font-mono text-[11px] text-[var(--text-muted)]">
          {coverageNote}
        </p>
      ) : null}
    </div>
  );
}
