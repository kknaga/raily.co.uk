import type { Metadata } from "next";
import { JourneyFinderForm } from "@/components/HomeFinderHero";
import { JourneysExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getJourneyDurationLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const JOURNEYS_TITLE = "Longest & Shortest UK Rail Journeys";
const JOURNEYS_DESCRIPTION =
  "Longest and shortest direct UK passenger train journeys measured by scheduled and actual end-to-end duration.";

export const metadata: Metadata = {
  title: JOURNEYS_TITLE,
  description: JOURNEYS_DESCRIPTION,
  alternates: { canonical: "/journeys" },
  ...buildSocialMetadata({
    title: JOURNEYS_TITLE,
    description: JOURNEYS_DESCRIPTION,
    url: "/journeys",
  }),
};

export default async function JourneysPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [longest, shortest, archiveCoverage] = await Promise.all([
    getJourneyDurationLeaderboard(window, "longest", 25),
    getJourneyDurationLeaderboard(window, "shortest", 25),
    getArchiveCoverage(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Longest &amp; Shortest UK Rail Journeys
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Direct end-to-end passenger train routes ranked by average,
            fastest, and longest observed journey duration.
          </p>
        </div>
        <WindowTabs
          basePath="/journeys"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <JourneyFinderForm
        variant="compact"
        heading="Check a specific station-to-station journey"
        subtitle="Look up direct trains, actual journey durations, and Delay Repay eligibility between any two stations."
      />

      <JourneysExplorer longest={longest} shortest={shortest} />
    </div>
  );
}
