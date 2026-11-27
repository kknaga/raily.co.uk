import type { Metadata } from "next";
import { StationFrequencyTable } from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getStationFrequencyLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Busiest & Quietest UK Railway Stations by Train Frequency",
  description:
    "UK railway stations ranked by daily calling passenger trains, origin/destination starts, average delay, and cancelled calls.",
};

export default async function StationsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; q?: string }>;
}) {
  const { window: rawWindow, q } = await searchParams;
  const window = parseTimeWindow(rawWindow);
  const query = q?.trim().toLowerCase() ?? "";

  const [busiest, quietest] = await Promise.all([
    getStationFrequencyLeaderboard(window, "busiest", 60),
    getStationFrequencyLeaderboard(window, "quietest", 40),
  ]);

  const filterRows = <T extends { stationName: string; crs: string | null; tiploc: string }>(
    list: T[],
  ) =>
    query
      ? list.filter(
          (r) =>
            r.stationName.toLowerCase().includes(query) ||
            (r.crs?.toLowerCase().includes(query) ?? false) ||
            r.tiploc.toLowerCase().includes(query),
        )
      : list;

  const filteredBusiest = filterRows(busiest);
  const filteredQuietest = filterRows(quietest);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Busiest &amp; Quietest Stations
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Passenger train frequency per day across Great Britain stations.
            Click any station to view its departures, routes, and delays.
            {query ? ` Filtered by "${q}".` : ""}
          </p>
        </div>
        <WindowTabs basePath="/stations" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Busiest Stations (Trains per Day)
        </h2>
        <StationFrequencyTable
          caption="Busiest UK stations by passenger train frequency"
          rows={filteredBusiest}
          initialDirection="descending"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Quietest Tracked Stations
        </h2>
        <StationFrequencyTable
          caption="Quietest UK stations by passenger train frequency"
          rows={filteredQuietest}
          initialDirection="ascending"
        />
      </section>
    </div>
  );
}
