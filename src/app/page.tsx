import type { Metadata } from "next";
import { AdSlot } from "@/components/AdSlot";
import type { HomePopularJourney } from "@/components/HomeFinderHero";
import { HomeLiveFeed } from "@/components/HomeLiveFeed";
import { MetricCard } from "@/components/MetricCard";
import { SavedRailBar } from "@/components/SavedRailBar";
import type { StationOption } from "@/components/StationCombobox";
import { UnifiedLookupCard } from "@/components/UnifiedLookupCard";
import { WindowTabs } from "@/components/WindowTabs";
import { formatRelativeTime } from "@/lib/format";
import { getShortFormedServices } from "@/lib/queries/board";
import {
  getArchiveCoverage,
  getLastDataUpdatedAt,
  getLatestDisruptions,
  getNetworkSummary,
  getRouteLeaderboard,
  getStationFrequencyLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}): Promise<Metadata> {
  const { window: rawWindow } = await searchParams;
  return {
    alternates: { canonical: "/" },
    ...(rawWindow ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [
    summary,
    disruptions,
    shortFormed,
    lastUpdatedIso,
    archiveCoverage,
    busiestStations,
    delayRepayRoutes,
  ] = await Promise.all([
    getNetworkSummary(window),
    getLatestDisruptions(8),
    getShortFormedServices(8),
    getLastDataUpdatedAt(),
    getArchiveCoverage(),
    getStationFrequencyLeaderboard(window, "busiest", 6),
    getRouteLeaderboard(window, "delay_repay", 5),
  ]);

  const updatedLabel = formatRelativeTime(lastUpdatedIso);

  const popularStations: StationOption[] =
    busiestStations.length > 0
      ? busiestStations.slice(0, 6).map((s) => ({
          code: s.crs ?? s.tiploc,
          name: s.stationName,
          crs: s.crs,
        }))
      : [
          { code: "PAD", name: "London Paddington", crs: "PAD" },
          { code: "WAT", name: "London Waterloo", crs: "WAT" },
          { code: "EUS", name: "London Euston", crs: "EUS" },
          { code: "BHM", name: "Birmingham New Street", crs: "BHM" },
          { code: "MAN", name: "Manchester Piccadilly", crs: "MAN" },
          { code: "EDB", name: "Edinburgh Waverley", crs: "EDB" },
        ];

  const popularJourneys: HomePopularJourney[] = (() => {
    const seen = new Set<string>();
    const items: HomePopularJourney[] = [];
    for (const r of delayRepayRoutes) {
      if (r.isCircular) continue;
      const fromCode = r.originCrs;
      const toCode = r.destCrs;
      if (!fromCode || !toCode || fromCode === toCode) continue;
      const key = `${fromCode}-${toCode}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        fromCode,
        fromName: r.originName,
        toCode,
        toName: r.destName,
      });
      if (items.length >= 3) break;
    }
    if (items.length === 0) {
      return [
        {
          fromCode: "PAD",
          fromName: "London Paddington",
          toCode: "RDG",
          toName: "Reading",
        },
        {
          fromCode: "EUS",
          fromName: "London Euston",
          toCode: "MAN",
          toName: "Manchester Piccadilly",
        },
        {
          fromCode: "KGX",
          fromName: "London King's Cross",
          toCode: "YRK",
          toName: "York",
        },
      ];
    }
    return items;
  })();

  const drSharePct =
    summary.evaluatedRuns > 0
      ? Number(((summary.drEligibleRuns / summary.evaluatedRuns) * 100).toFixed(1))
      : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:space-y-12 sm:px-6 sm:py-10">
      {/* Block 1: Lookup & Saved Pins */}
      <section className="space-y-4">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
          UK Train Departures &amp; Performance
        </h1>

        <UnifiedLookupCard
          popularStations={popularStations}
          popularJourneys={popularJourneys}
        />

        <SavedRailBar />
      </section>

      {/* Block 2: Network Summary KPIs */}
      <section aria-label="Network summary" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              Network Summary
            </h2>
            {updatedLabel ? (
              <span className="font-mono text-xs text-[var(--text-muted)]">
                Updated {updatedLabel}
              </span>
            ) : null}
          </div>
          <WindowTabs
            basePath="/"
            current={window}
            archiveCoverage={archiveCoverage}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <MetricCard
            label="On time (PPM)"
            value={`${summary.ppmPct.toFixed(1)}%`}
            tone={summary.ppmPct >= 85 ? "good" : "default"}
            barPct={summary.ppmPct}
            subtext={`${summary.onTime3mPct.toFixed(1)}% within 3m · ${summary.evaluatedRuns.toLocaleString()} runs`}
          />
          <MetricCard
            label="Cancelled"
            value={`${summary.cancellationPct.toFixed(1)}%`}
            tone={summary.cancellationPct >= 5 ? "bad" : "default"}
            barPct={summary.cancellationPct}
            subtext={`${summary.cancelledRuns.toLocaleString()} full · ${summary.partCancelledRuns.toLocaleString()} part`}
          />
          <MetricCard
            label="Delay Repay eligible"
            value={`${drSharePct}%`}
            tone={drSharePct >= 10 ? "warn" : "default"}
            barPct={drSharePct}
            subtext={`${summary.drEligibleRuns.toLocaleString()} concluded services`}
          />
          <MetricCard
            label="Mean delay"
            value={`${summary.avgDelayMin.toFixed(1)} min`}
            subtext={`${summary.activeRoutes.toLocaleString()} routes · ${summary.activeOperators} operators`}
          />
        </div>
      </section>

      <AdSlot id="home-mid" placement="mid" />

      {/* Block 3: Live Disruptions & Short-Formed Services */}
      <HomeLiveFeed disruptions={disruptions} shortFormed={shortFormed} />
    </div>
  );
}
