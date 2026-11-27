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
      ? "text-emerald-700 dark:text-emerald-300"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : tone === "bad"
          ? "text-[#C8102E] dark:text-[#F87171]"
          : "text-[var(--text-primary)]";

  const barTone =
    tone === "good"
      ? "bg-emerald-600 dark:bg-emerald-400"
      : tone === "warn"
        ? "bg-amber-500"
        : tone === "bad"
          ? "bg-[#C8102E] dark:bg-[#F87171]"
          : "bg-[#003875] dark:bg-[#60A5FA]";

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </p>
        <p
          className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl ${valueTone}`}
        >
          {value}
        </p>
        {subtext ? (
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">{subtext}</p>
        ) : null}
      </div>
      {barPct != null ? (
        <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className={`h-full rounded-full ${barTone}`}
            style={{ width: `${Math.max(0, Math.min(100, barPct))}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}
