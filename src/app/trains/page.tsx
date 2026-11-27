import type { Metadata } from "next";
import {
  FleetReliabilityTable,
  TrainSizeTable,
} from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getFleetReliabilityLeaderboard,
  getTrainSizeLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Train Size, Seating Capacity & Rolling Stock Reliability",
  description:
    "Biggest and smallest UK passenger trains by carriage count and seating capacity, plus rolling stock class reliability and defect telemetry from Network Rail Consist.",
};

export default async function TrainsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [biggest, smallest, fleet] = await Promise.all([
    getTrainSizeLeaderboard(window, "biggest", 20),
    getTrainSizeLeaderboard(window, "smallest", 20),
    getFleetReliabilityLeaderboard(window),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Train Size, Rolling Stock &amp; Fleet Reliability
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Carriage counts, seating capacities, physical lengths, and unit
            defects derived from Network Rail Consist allocations joined with
            Darwin running performance.
          </p>
        </div>
        <WindowTabs basePath="/trains" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Rolling Stock Class Reliability
        </h2>
        <FleetReliabilityTable
          caption="UK rolling stock classes ranked by runs and reliability"
          rows={fleet}
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Biggest Trains (Carriages &amp; Seating Capacity)
        </h2>
        <TrainSizeTable
          caption="Biggest UK passenger trains by carriage count and seating capacity"
          rows={biggest}
          initialDirection="descending"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Smallest Trains
        </h2>
        <TrainSizeTable
          caption="Smallest UK passenger trains by carriage count and seating capacity"
          rows={smallest}
          initialDirection="ascending"
        />
      </section>
    </div>
  );
}
