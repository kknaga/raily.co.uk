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
      className="grid w-full grid-cols-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 sm:inline-flex sm:w-auto"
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
                ? "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-full bg-[#003875] px-2 py-1 text-xs font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:min-h-8 sm:px-3.5 dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
                : "inline-flex min-h-10 items-center justify-center whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:min-h-8 sm:px-3.5 dark:focus-visible:outline-[#60A5FA]"
            }
          >
            {w.label}
          </Link>
        );
      })}
    </nav>
  );
}
