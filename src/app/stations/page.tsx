import type { Metadata } from "next";
import { StationQuickJumpForm } from "@/components/HomeFinderHero";
import { StationsExplorer } from "@/components/SectionExplorers";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getStationFrequencyLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const STATIONS_TITLE = "Busiest & Quietest UK Railway Stations by Train Frequency";
const STATIONS_DESCRIPTION =
  "UK railway stations ranked by daily calling passenger trains, origin/destination starts, average delay, and cancelled calls.";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; q?: string }>;
}): Promise<Metadata> {
  const { window: rawWindow, q } = await searchParams;
  const shouldNoindex = Boolean(rawWindow || q?.trim());
  return {
    title: STATIONS_TITLE,
    description: STATIONS_DESCRIPTION,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: "/stations" },
    ...buildSocialMetadata({
      title: STATIONS_TITLE,
      description: STATIONS_DESCRIPTION,
      url: "/stations",
    }),
  };
}

export default async function StationsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; q?: string }>;
}) {
  const { window: rawWindow, q } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [busiest, quietest, archiveCoverage] = await Promise.all([
    getStationFrequencyLeaderboard(window, "busiest", 60),
    getStationFrequencyLeaderboard(window, "quietest", 40),
    getArchiveCoverage(),
  ]);

  const popularStations = busiest.slice(0, 6).map((s) => ({
    code: s.crs ?? s.tiploc,
    name: s.stationName,
    crs: s.crs,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2">
          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            Busiest &amp; Quietest Stations
          </h1>
          <p className="max-w-2xl text-sm text-[var(--text-muted)]">
            Passenger train frequency per day across Great Britain stations.
            Jump straight to any station or filter the tables below.
          </p>
        </div>
        <WindowTabs
          basePath="/stations"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <StationQuickJumpForm
        variant="compact"
        initialQuery={q?.trim() ?? ""}
        popularStations={popularStations}
        heading="Jump to any UK station"
        subtitle="Search over 2,500 National Rail stations by name or 3-letter CRS code to view departures, routes, and delays."
      />

      <StationsExplorer
        busiest={busiest}
        quietest={quietest}
        initialQuery={q?.trim() ?? ""}
      />
    </div>
  );
}
