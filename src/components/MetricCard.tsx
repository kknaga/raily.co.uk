export function MetricCard({
  label,
  value,
  subtext,
}: {
  label: string;
  value: string;
  subtext?: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
      <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)] sm:text-3xl">
        {value}
      </p>
      {subtext ? (
        <p className="mt-1.5 text-xs text-[var(--text-muted)]">{subtext}</p>
      ) : null}
    </div>
  );
}

export interface HeartbeatView {
  feedName: string;
  status: string;
  lastMessageAt: string | null;
  messagesProcessed: number;
  activeInMemory: number;
}

export function FeedHealthBanner({
  heartbeats,
}: {
  heartbeats: HeartbeatView[];
}) {
  const darwin = heartbeats.find((h) => h.feedName === "darwin");
  const consist = heartbeats.find((h) => h.feedName === "consist");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-muted)]">
      <div className="flex flex-wrap items-center gap-4">
        <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
          <span
            className={`h-2 w-2 rounded-full ${
              darwin
                ? "bg-emerald-600 dark:bg-emerald-400"
                : "bg-amber-500"
            }`}
          />
          Darwin PushPort v18
          <span className="font-normal text-[var(--text-muted)]">
            {darwin
              ? `${darwin.messagesProcessed.toLocaleString()} msgs`
              : "awaiting worker"}
          </span>
        </span>
        <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
          <span
            className={`h-2 w-2 rounded-full ${
              consist
                ? "bg-emerald-600 dark:bg-emerald-400"
                : "bg-amber-500"
            }`}
          />
          NWR Consist v1.0
          <span className="font-normal text-[var(--text-muted)]">
            {consist
              ? `${consist.messagesProcessed.toLocaleString()} msgs`
              : "awaiting worker"}
          </span>
        </span>
      </div>
      {darwin?.activeInMemory ? (
        <span className="tabular-nums">
          {darwin.activeInMemory.toLocaleString()} active trains tracked
        </span>
      ) : null}
    </div>
  );
}
