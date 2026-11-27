import type { Metadata } from "next";
import { JourneyDurationTable } from "@/components/LeaderboardTables";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getJourneyDurationLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Longest & Shortest UK Rail Journeys",
  description:
    "Longest and shortest direct UK passenger train journeys measured by scheduled and actual end-to-end duration.",
};

export default async function JourneysPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [longest, shortest] = await Promise.all([
    getJourneyDurationLeaderboard(window, "longest", 25),
    getJourneyDurationLeaderboard(window, "shortest", 25),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">
            Longest &amp; Shortest UK Rail Journeys
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Direct end-to-end passenger train routes ranked by average,
            fastest, and longest observed journey duration.
          </p>
        </div>
        <WindowTabs basePath="/journeys" current={window} />
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Longest Direct Rail Journeys
        </h2>
        <JourneyDurationTable
          caption="Longest UK rail journeys by duration"
          rows={longest}
          initialDirection="descending"
        />
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">
          Shortest Direct Rail Journeys
        </h2>
        <JourneyDurationTable
          caption="Shortest UK rail journeys by duration"
          rows={shortest}
          initialDirection="ascending"
        />
      </section>
    </div>
  );
}
