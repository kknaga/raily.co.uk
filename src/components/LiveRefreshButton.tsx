"use client";

import { RefreshCw } from "lucide-react";

export function LiveRefreshButton({
  refreshing,
  onRefresh,
  label = "Refresh live updates",
  text = "Refresh",
  compact = false,
  className = "",
}: {
  refreshing: boolean;
  onRefresh: () => void | Promise<void>;
  label?: string;
  text?: string;
  compact?: boolean;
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
      aria-label={label}
      title={label}
      aria-busy={refreshing}
      aria-disabled={refreshing || undefined}
      className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] aria-disabled:cursor-default aria-disabled:opacity-75 sm:min-h-7 ${
        compact ? "min-w-9 px-0 sm:min-w-7" : "px-2.5 sm:px-2"
      } ${className}`}
    >
      <RefreshCw
        className={`h-3 w-3 shrink-0 ${refreshing ? "motion-safe:animate-spin" : ""}`}
        aria-hidden="true"
      />
      {!compact ? <span>{text}</span> : null}
    </button>
  );
}
