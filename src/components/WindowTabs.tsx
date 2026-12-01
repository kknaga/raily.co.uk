import Link from "next/link";
import type { TimeWindow } from "@/lib/queries/leaderboards";

const WINDOWS: Array<{ id: TimeWindow; label: string }> = [
  { id: "24h", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
];

export function WindowTabs({
  basePath,
  current,
}: {
  basePath: string;
  current: TimeWindow;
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
  );
}
