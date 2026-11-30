export function DelayRepayBadge({
  tier,
  eligible,
  thresholdMin,
  isCancelled,
  isFuture,
  isRunning,
}: {
  tier: string;
  eligible: boolean;
  thresholdMin?: number;
  isCancelled?: boolean;
  isFuture?: boolean;
  isRunning?: boolean;
}) {
  if (isFuture) {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
        {isCancelled ? "Pre-cancelled" : "Not yet run"}
      </span>
    );
  }

  if (isRunning && !eligible && !isCancelled) {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
        In progress
      </span>
    );
  }

  if (!eligible || tier === "none") {
    return (
      <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
        No DR{thresholdMin ? ` (${thresholdMin}m+)` : ""}
      </span>
    );
  }

  if (isCancelled || tier === "cancelled") {
    return (
      <span className="inline-flex items-center rounded-full bg-[#C8102E]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#C8102E] dark:bg-[#F87171]/15 dark:text-[#F87171]">
        {isCancelled ? "DR (Cancelled)" : "Cancelled"}
      </span>
    );
  }

  const label =
    tier === "120"
      ? "DR 120+"
      : tier === "60"
        ? "DR 60+"
        : tier === "30"
          ? "DR 30+"
          : "DR 15+";

  const tone =
    tier === "60" || tier === "120"
      ? "bg-[#C8102E]/10 text-[#C8102E] dark:bg-[#F87171]/15 dark:text-[#F87171]"
      : "bg-amber-500/12 text-amber-700 dark:text-amber-300";

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${tone}`}
    >
      {label}
    </span>
  );
}

export function StatusBadge({
  delayMin,
  isCancelled,
  isPartCancelled,
  status,
  latestDelayMin,
}: {
  delayMin: number | null;
  isCancelled: boolean;
  isPartCancelled?: boolean;
  status?: string;
  latestDelayMin?: number | null;
}) {
  if (isCancelled) {
    return (
      <span className="inline-flex items-center rounded-full bg-[#C8102E]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#C8102E] dark:bg-[#F87171]/15 dark:text-[#F87171]">
        Cancelled
      </span>
    );
  }
  if (isPartCancelled) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
        Part-cancelled
      </span>
    );
  }
  if (delayMin == null) {
    if (status === "running") {
      if (latestDelayMin != null && latestDelayMin > 2) {
        const tone =
          latestDelayMin >= 15
            ? "bg-[#C8102E]/12 text-[#C8102E] dark:bg-[#F87171]/15 dark:text-[#F87171]"
            : "bg-amber-500/12 text-amber-700 dark:text-amber-300";
        return (
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${tone}`}
          >
            Running (+{latestDelayMin}m)
          </span>
        );
      }
      return (
        <span className="inline-flex items-center rounded-full bg-[#003875]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#003875] dark:bg-[#60A5FA]/15 dark:text-[#60A5FA]">
          In progress
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
        Scheduled
      </span>
    );
  }
  if (delayMin <= 2) {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-600/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums dark:bg-emerald-400/15 dark:text-emerald-300">
        {delayMin <= 0 ? "On time" : `+${delayMin}m`}
      </span>
    );
  }
  if (delayMin < 15) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 tabular-nums dark:text-amber-300">
        +{delayMin}m
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-[#C8102E]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#C8102E] tabular-nums dark:bg-[#F87171]/15 dark:text-[#F87171]">
      +{delayMin}m
    </span>
  );
}

export function TocBadge({ code, label }: { code: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
      <span className="font-mono text-[#003875] dark:text-[#60A5FA]">
        {code}
      </span>
      {label ? (
        <span className="font-medium text-[var(--text-muted)]">{label}</span>
      ) : null}
    </span>
  );
}

export function LoadingBar({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const color =
    pct >= 85
      ? "bg-[#C8102E] dark:bg-[#F87171]"
      : pct >= 60
        ? "bg-amber-500"
        : "bg-emerald-600 dark:bg-emerald-400";

  return (
    <div className="flex items-center gap-2.5">
      <div className="h-2 w-20 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
        {pct}%
      </span>
    </div>
  );
}
