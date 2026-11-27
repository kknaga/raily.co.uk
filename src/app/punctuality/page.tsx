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
  title: "Most Punctual UK Rail Routes & Operators",
  description:
    "Best-performing UK railway routes and train operators ranked by On Time (within 3 minutes) and Public Performance Measure (within 5 minutes).",
};

export default async function PunctualityPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [operators, routes] = await Promise.all([
    getOperatorLeaderboard(window, "punctual"),
    getRouteLeaderboard(window, "punctual", 50),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Most Punctual Routes &amp; Operators
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Punctuality measured using the UK rail standard On Time metric
            (arrival within 3 minutes of scheduled time) and PPM (within 5
            minutes).
          </p>
        </div>
        <WindowTabs basePath="/punctuality" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Operators by On-Time Performance
        </h2>
        <OperatorLeaderboardTable
          caption="Train operating companies ranked by on-time punctuality"
          rows={operators}
          initialSortKey="onTime3m"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Most Punctual Routes
        </h2>
        <RouteLeaderboardTable
          caption="Most punctual UK rail routes"
          rows={routes}
          mode="punctuality"
        />
      </section>
    </div>
  );
}
