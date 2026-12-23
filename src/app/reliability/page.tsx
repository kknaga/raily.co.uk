import type { Metadata } from "next";
import { MetricCard } from "@/components/MetricCard";
import {
  ReliabilityExplorer,
  type ReliabilityTab,
  type RouteSortMode,
} from "@/components/ReliabilityExplorer";
import { WindowTabs } from "@/components/WindowTabs";
import { getShortFormedServices } from "@/lib/queries/board";
import {
  getArchiveCoverage,
  getJourneyDurationLeaderboard,
  getMostDelayedServices,
  getNetworkSummary,
  getOperatorLeaderboard,
  getRouteLeaderboard,
  getStationFrequencyLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const RELIABILITY_TITLE = "UK Rail Reliability, Delays & Station Performance";
const RELIABILITY_DESCRIPTION =
  "Empirical UK rail punctuality (PPM), cancellation rates, Delay Repay frequency, station call volumes, and short-formed services.";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; sort?: string; window?: string; q?: string }>;
}): Promise<Metadata> {
  const { window: rawWindow, q } = await searchParams;
  const shouldNoindex = Boolean(rawWindow || q?.trim());
  return {
    title: RELIABILITY_TITLE,
    description: RELIABILITY_DESCRIPTION,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: "/reliability" },
    ...buildSocialMetadata({
      title: RELIABILITY_TITLE,
      description: RELIABILITY_DESCRIPTION,
      url: "/reliability",
    }),
  };
}

function parseTab(raw?: string): ReliabilityTab {
  if (
    raw === "routes" ||
    raw === "operators" ||
    raw === "stations" ||
    raw === "disruptions"
  ) {
    return raw;
  }
  return "routes";
}

function parseRouteSort(raw?: string): RouteSortMode {
  if (
    raw === "delays" ||
    raw === "cancellations" ||
    raw === "punctuality" ||
    raw === "delay_repay" ||
    raw === "duration"
  ) {
    return raw;
  }
  return "delays";
}

export default async function ReliabilityPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; sort?: string; window?: string; q?: string }>;
}) {
  const { tab: rawTab, sort: rawSort, window: rawWindow, q = "" } =
    await searchParams;
  const window = parseTimeWindow(rawWindow);
  const initialTab = parseTab(rawTab);
  const initialRouteSort = parseRouteSort(rawSort);
  const cityId = await getServerSiteCityId();
  const activeCity = getSiteCityById(cityId);

  const [
    summary,
    archiveCoverage,
    routesDelayed,
    routesCancelled,
    routesPunctual,
    routesDelayRepay,
    longestJourneys,
    operators,
    busiestStations,
    disruptions,
    shortFormed,
  ] = await Promise.all([
    getNetworkSummary(window, cityId),
    getArchiveCoverage(),
    getRouteLeaderboard(window, "delayed_count", 50, cityId),
    getRouteLeaderboard(window, "cancelled", 50, cityId),
    getRouteLeaderboard(window, "punctual", 50, cityId),
    getRouteLeaderboard(window, "delay_repay", 50, cityId),
    getJourneyDurationLeaderboard(window, "longest", 50, cityId),
    getOperatorLeaderboard(window, "punctual", { cityId }),
    getStationFrequencyLeaderboard(window, "busiest", 60, cityId),
    getMostDelayedServices(window, 50, cityId),
    getShortFormedServices(30, cityId),
  ]);

  const drSharePct =
    summary.evaluatedRuns > 0
      ? Number(((summary.drEligibleRuns / summary.evaluatedRuns) * 100).toFixed(1))
      : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
          {activeCity ? `${activeCity.label} Rail Reliability` : "Rail Reliability"}
        </h1>
        <WindowTabs
          basePath="/reliability"
          current={window}
          archiveCoverage={archiveCoverage}
        />
      </div>

      <section
        aria-label="Network summary"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        <MetricCard
          label="On time (PPM)"
          value={`${summary.ppmPct.toFixed(1)}%`}
          tone={summary.ppmPct >= 85 ? "good" : "default"}
          barPct={summary.ppmPct}
          subtext={`${summary.onTime3mPct.toFixed(1)}% within 3m · ${summary.evaluatedRuns.toLocaleString("en-GB")} runs`}
        />
        <MetricCard
          label="Cancelled"
          value={`${summary.cancellationPct.toFixed(1)}%`}
          tone={summary.cancellationPct >= 5 ? "bad" : "default"}
          barPct={summary.cancellationPct}
          subtext={`${summary.cancelledRuns.toLocaleString("en-GB")} full · ${summary.partCancelledRuns.toLocaleString("en-GB")} part`}
        />
        <MetricCard
          label="Delay Repay eligible"
          value={`${drSharePct}%`}
          tone={drSharePct >= 10 ? "warn" : "default"}
          barPct={drSharePct}
          subtext={`${summary.drEligibleRuns.toLocaleString("en-GB")} concluded services`}
        />
        <MetricCard
          label="Mean delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          subtext={`${summary.activeRoutes.toLocaleString("en-GB")} routes · ${summary.activeOperators} operators`}
        />
      </section>

      <ReliabilityExplorer
        key={`${initialTab}-${initialRouteSort}-${window}-${cityId}`}
        initialTab={initialTab}
        initialRouteSort={initialRouteSort}
        initialQuery={q.trim()}
        routesDelayed={routesDelayed}
        routesCancelled={routesCancelled}
        routesPunctual={routesPunctual}
        routesDelayRepay={routesDelayRepay}
        longestJourneys={longestJourneys}
        operators={operators}
        busiestStations={busiestStations}
        disruptions={disruptions}
        shortFormed={shortFormed}
      />
    </div>
  );
}
