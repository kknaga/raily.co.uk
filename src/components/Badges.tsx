export function DelayRepayBadge({
  tier,
  eligible,
  thresholdMin,
  isCancelled,
  isFuture,
  isRunning,
  isUnconfirmed,
}: {
  tier: string;
  eligible: boolean;
  thresholdMin?: number;
  isCancelled?: boolean;
  isFuture?: boolean;
  isRunning?: boolean;
  isUnconfirmed?: boolean;
}) {
  if (isFuture) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums">
        {isCancelled ? "Pre-cancelled" : "Not yet run"}
      </span>
    );
  }

  if (isRunning && !eligible && !isCancelled) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums">
        In progress
      </span>
    );
  }

  if (isUnconfirmed && !eligible && !isCancelled) {
    return (
      <span
        title="Live arrival data was not reported for this service"
        className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums"
      >
        Unconfirmed
      </span>
    );
  }

  if (!eligible || tier === "none") {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums">
        No DR{thresholdMin ? ` (${thresholdMin}m+)` : ""}
      </span>
    );
  }

  if (isCancelled || tier === "cancelled") {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-crimson)] tabular-nums">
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
      ? "border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] text-[var(--signal-crimson)]"
      : "border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] text-[var(--signal-amber)]";

  return (
    <span
      className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight tabular-nums ${tone}`}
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
      <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-crimson)] tabular-nums">
        Cancelled
      </span>
    );
  }
  if (isPartCancelled) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-amber)] tabular-nums">
        Part-cancelled
      </span>
    );
  }
  if (delayMin == null) {
    if (status === "running") {
      if (latestDelayMin != null && latestDelayMin > 2) {
        const tone =
          latestDelayMin >= 15
            ? "border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] text-[var(--signal-crimson)]"
            : "border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] text-[var(--signal-amber)]";
        return (
          <span
            className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight tabular-nums ${tone}`}
          >
            Running (+{latestDelayMin}m)
          </span>
        );
      }
      return (
        <span className="inline-flex items-center rounded-[2px] border border-[var(--rail-blue)]/30 bg-[var(--rail-blue-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--rail-blue)] tabular-nums">
          In progress
        </span>
      );
    }
    if (status === "unconfirmed") {
      return (
        <span
          title="Live tracking data was not reported for this service"
          className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums"
        >
          No live data
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium tracking-tight text-[var(--text-muted)] tabular-nums">
        Scheduled
      </span>
    );
  }
  if (delayMin <= 2) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-green)]/30 bg-[var(--signal-green-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-green)] tabular-nums">
        {delayMin <= 0 ? "On time" : `+${delayMin}m`}
      </span>
    );
  }
  if (delayMin < 15) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-amber)] tabular-nums">
        +{delayMin}m
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-[2px] border border-[var(--signal-crimson)]/30 bg-[var(--signal-crimson-tint)] px-2 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-crimson)] tabular-nums">
      +{delayMin}m
    </span>
  );
}

export function TocBadge({ code, label }: { code: string; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
      <span className="font-mono text-[var(--text-primary)]">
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
      ? "bg-[var(--signal-crimson)]"
      : pct >= 60
        ? "bg-[var(--signal-amber)]"
        : "bg-[var(--signal-green)]";

  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 w-20 overflow-hidden bg-[var(--bg-subtle)]">
        <div
          className={`h-full ${color}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
        {pct}%
      </span>
    </div>
  );
}

export function FormationBadge({
  carriageCount,
  usualCarriages,
  delta,
}: {
  carriageCount: number | null | undefined;
  usualCarriages?: number | null;
  delta?: "short" | "strengthened" | "normal" | null;
}) {
  if (carriageCount == null || carriageCount <= 0) {
    return null;
  }

  if (delta === "short" && usualCarriages != null && usualCarriages > carriageCount) {
    return (
      <span
        title={`Short-formed: ${carriageCount} carriages (30-day median: ${usualCarriages})`}
        className="inline-flex items-center rounded-[2px] border border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] px-1.5 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--signal-amber)] tabular-nums"
      >
        Short {carriageCount}/{usualCarriages}
      </span>
    );
  }

  if (delta === "strengthened" && usualCarriages != null && carriageCount > usualCarriages) {
    return (
      <span
        title={`Strengthened: ${carriageCount} carriages (30-day median: ${usualCarriages})`}
        className="inline-flex items-center rounded-[2px] border border-[var(--rail-blue)]/30 bg-[var(--rail-blue-tint)] px-1.5 py-0.5 text-[11px] font-semibold tracking-tight text-[var(--rail-blue)] tabular-nums"
      >
        {carriageCount}/{usualCarriages} cars
      </span>
    );
  }

  return (
    <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
      {carriageCount} {carriageCount === 1 ? "car" : "cars"}
    </span>
  );
}

export function PlatformTag({
  platform,
  source,
}: {
  platform: string | null | undefined;
  source?: "live" | "scheduled" | null;
}) {
  if (!platform) {
    return <span className="font-mono text-xs text-[var(--text-muted)]">-</span>;
  }

  if (source === "scheduled") {
    return (
      <span
        title="Scheduled timetable platform (awaiting live confirmation)"
        className="font-mono text-xs text-[var(--text-muted)]"
      >
        Sched. {platform}
      </span>
    );
  }

  return (
    <span
      title={source === "live" ? "Live platform" : undefined}
      className="font-mono text-xs font-semibold text-[var(--text-primary)]"
    >
      {platform}
    </span>
  );
}
