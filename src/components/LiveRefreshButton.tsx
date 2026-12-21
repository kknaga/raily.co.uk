"use client";

import { RefreshCw } from "lucide-react";

export function LiveRefreshButton({
  refreshing,
  onRefresh,
  label = "Refresh live updates",
  className = "",
}: {
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        if (!refreshing) {
          void onRefresh();
        }
      }}
      aria-label={refreshing ? "Refreshing live updates" : label}
      title={label}
      aria-busy={refreshing}
      aria-disabled={refreshing || undefined}
      className={`inline-flex h-6 w-6 min-h-6 min-w-6 shrink-0 cursor-pointer items-center justify-center rounded-[3px] text-[var(--text-muted)] opacity-65 transition-[color,background-color,opacity] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] aria-disabled:cursor-default aria-disabled:opacity-85 ${className}`}
    >
      <RefreshCw
        className={`h-3 w-3 ${refreshing ? "motion-safe:animate-spin" : ""}`}
        aria-hidden="true"
      />
    </button>
  );
}
