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

  const topRuleTone =
    tone === "good"
      ? "border-t-[var(--signal-green)]"
      : tone === "warn"
        ? "border-t-[var(--signal-amber)]"
        : tone === "bad"
          ? "border-t-[var(--signal-crimson)]"
          : "border-t-[var(--border-strong)]";

  const barTone =
    tone === "good"
      ? "bg-[var(--signal-green)]"
      : tone === "warn"
        ? "bg-[var(--signal-amber)]"
        : tone === "bad"
          ? "bg-[var(--signal-crimson)]"
          : "bg-[var(--rail-blue)]";

  return (
    <div
      className={`flex min-w-0 flex-col justify-between rounded-[3px] border border-[var(--border-subtle)] border-t-2 bg-[var(--bg-surface)] p-3.5 sm:p-5 ${topRuleTone}`}
    >
      <div>
        <p className="text-xs font-medium text-[var(--text-muted)]">
          {label}
        </p>
        <p
          className={`metric-figure mt-1.5 text-2xl font-semibold leading-tight sm:mt-2 sm:text-[2rem] ${valueTone}`}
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
        <div className="mt-3 h-[3px] w-full overflow-hidden bg-[var(--bg-subtle)] sm:mt-4">
          <div
            className={`h-full ${barTone}`}
            style={{ width: `${Math.max(0, Math.min(100, barPct))}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
