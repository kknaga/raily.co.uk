import Link from "next/link";
import type { TimeWindow } from "@/lib/queries/leaderboards";

const WINDOWS: Array<{ id: TimeWindow; label: string }> = [
  { id: "24h", label: "24 hours" },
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
      className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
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
                ? "rounded-full bg-[#003875] px-3.5 py-1 text-xs font-semibold text-white dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                : "rounded-full px-3.5 py-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            }
          >
            {w.label}
          </Link>
        );
      })}
    </nav>
  );
}
