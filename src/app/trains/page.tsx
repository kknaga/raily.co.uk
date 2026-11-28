import type { Metadata } from "next";
import { TrainsExplorer } from "@/components/SectionExplorers";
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
            Carriage counts, seating capacity, train length, logged faults, and
            punctuality across UK passenger rolling stock classes.
          </p>
        </div>
        <WindowTabs basePath="/trains" current={window} />
      </div>

      <TrainsExplorer fleet={fleet} biggest={biggest} smallest={smallest} />
    </div>
  );
}
