export function MetricCard({
  label,
  value,
  subtext,
  tone = "default",
  barPct,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: "default" | "good" | "warn" | "bad";
  barPct?: number;
}) {
  const valueTone =
    tone === "good"
      ? "text-[var(--signal-green)]"
      : tone === "warn"
        ? "text-[var(--signal-amber)]"
        : tone === "bad"
          ? "text-[var(--signal-crimson)]"
          : "text-[var(--text-primary)]";

  const barTone =
    tone === "good"
      ? "bg-[var(--signal-green)]"
      : tone === "warn"
        ? "bg-[var(--signal-amber)]"
        : tone === "bad"
          ? "bg-[var(--signal-crimson)]"
          : "bg-[var(--train-ink)]";

  return (
    <div className="flex min-w-0 flex-col justify-between rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 sm:p-4">
      <div>
        <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
        <p
          className={`metric-figure mt-1.5 text-xl font-semibold leading-tight sm:text-2xl ${valueTone}`}
        >
          {value}
        </p>
        {subtext ? (
          <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)] sm:mt-1.5 sm:text-xs">
            {subtext}
          </p>
        ) : null}
      </div>
      {barPct != null ? (
        <div className="mt-3 h-[3px] w-full overflow-hidden bg-[var(--bg-subtle)]">
          <div
            className={`h-full ${barTone}`}
            style={{ width: `${Math.max(0, Math.min(100, barPct))}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
