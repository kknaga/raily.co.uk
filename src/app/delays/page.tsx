import type { Metadata } from "next";
import { AdSlot } from "@/components/AdSlot";
import {
  DelayedServicesTable,
  RouteLeaderboardTable,
} from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getMostDelayedServices,
  getRouteLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Most Delayed UK Rail Routes & Trains",
  description:
    "Live UK railway delay leaderboards: most delayed routes by frequency and total minutes late, plus the latest delayed individual train services.",
};

export default async function DelaysPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [routes, services] = await Promise.all([
    getRouteLeaderboard(window, "delayed_count", 50),
    getMostDelayedServices(window, 30),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Most Delayed Routes &amp; Services
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Routes ranked by delayed train count and total minutes late,
            measured at final destination.
          </p>
        </div>
        <WindowTabs basePath="/delays" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Most Delayed Routes
        </h2>
        <RouteLeaderboardTable
          caption="Most delayed UK rail routes"
          rows={routes}
          mode="delays"
        />
      </section>

      <AdSlot id="delays-mid" placement="mid" />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Highest Single-Service Delays
        </h2>
        <DelayedServicesTable
          caption="Most delayed individual UK train services"
          rows={services}
        />
      </section>
    </div>
  );
}
