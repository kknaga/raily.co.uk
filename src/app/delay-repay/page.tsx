import type { Metadata } from "next";
import {
  OperatorLeaderboardTable,
  RouteLeaderboardTable,
} from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getOperatorLeaderboard,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Most Claimable Delay Repay Routes in the UK",
  description:
    "UK rail routes generating the most Delay Repay 15+, 30+, and 60+ minute compensation claims based on each operator's official threshold.",
};

export default async function DelayRepayPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, operators] = await Promise.all([
    getRouteLeaderboard(window, "delay_repay", 50),
    getOperatorLeaderboard(window, "delay_repay"),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Most Claimable Delay Repay Routes
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Tracks 15+, 30+, and 60+ minute delays alongside operator-specific
            Delay Repay eligibility thresholds (DR15, DR30, or DR60).
          </p>
        </div>
        <WindowTabs basePath="/delay-repay" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Routes by Delay Repay Eligible Services
        </h2>
        <RouteLeaderboardTable
          caption="Routes ranked by Delay Repay eligible services"
          rows={routes}
          mode="delay_repay"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Operators by Eligible Claims
        </h2>
        <OperatorLeaderboardTable
          caption="Operators ranked by Delay Repay eligible runs"
          rows={operators}
          initialSortKey="drEligible"
        />
      </section>
    </div>
  );
}
