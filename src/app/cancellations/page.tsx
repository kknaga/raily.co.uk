import type { Metadata } from "next";
import {
  OperatorLeaderboardTable,
  RouteLeaderboardTable,
} from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getOperatorLeaderboard,
  getReasonBreakdown,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Most Cancelled UK Rail Routes & Operators",
  description:
    "UK train cancellation rates by route and train operating company, including National Rail Darwin cancellation and delay reason codes.",
};

export default async function CancellationsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, operators, cancelReasons, lateReasons] = await Promise.all([
    getRouteLeaderboard(window, "cancelled", 40),
    getOperatorLeaderboard(window, "cancelled"),
    getReasonBreakdown(window, "cancel", 10),
    getReasonBreakdown(window, "late", 10),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Most Cancelled Routes &amp; Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Full and part cancellations across UK routes and operators,
            alongside the main reported disruption causes.
          </p>
        </div>
        <WindowTabs basePath="/cancellations" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Operators by Cancellation Rate
        </h2>
        <OperatorLeaderboardTable
          caption="Train operating companies ranked by cancellation rate"
          rows={operators}
          initialSortKey="cancelled"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Routes by Cancellation Rate
        </h2>
        <RouteLeaderboardTable
          caption="UK rail routes ranked by cancellation rate"
          rows={routes}
          mode="cancellations"
        />
      </section>

      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h2 className="text-base font-semibold">Top Cancellation Reasons</h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {cancelReasons.length === 0 ? (
              <li className="py-4 text-[var(--text-muted)]">
                No cancellation reasons recorded yet.
              </li>
            ) : (
              cancelReasons.map((r) => (
                <li
                  key={r.code}
                  className="flex items-center justify-between gap-4 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate">{r.description}</span>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded-full bg-[#C8102E] dark:bg-[#F87171]"
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {r.occurrences} ({r.sharePct}%)
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h2 className="text-base font-semibold">Top Delay Reasons</h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {lateReasons.length === 0 ? (
              <li className="py-4 text-[var(--text-muted)]">
                No delay reasons recorded yet.
              </li>
            ) : (
              lateReasons.map((r) => (
                <li
                  key={r.code}
                  className="flex items-center justify-between gap-4 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate">{r.description}</span>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{ width: `${Math.min(100, r.sharePct)}%` }}
                      />
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {r.occurrences} ({r.sharePct}%)
                  </span>
                </li>
              ))
            )}
          </ul>
        </div>
      </section>
    </div>
  );
}
