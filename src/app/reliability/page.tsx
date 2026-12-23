import { Suspense } from "react";
import type { Metadata } from "next";
import { MetricCard } from "@/components/MetricCard";
import { KpiGridSkeleton, TableBodySkeleton } from "@/components/PageSkeletons";
import {
  ReliabilityExplorer,
  type ReliabilityTab,
  type RouteSortMode,
} from "@/components/ReliabilityExplorer";
import { formatArchiveCoverageNote, WindowTabs } from "@/components/WindowTabs";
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
  type TimeWindow,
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
  searchParams: Promise<{
    tab?: string;
    sort?: string;
    window?: string;
    q?: string;
    toc?: string;
    sector?: string;
  }>;
}): Promise<Metadata> {
  const { window: rawWindow, q, toc, sector } = await searchParams;
  const shouldNoindex = Boolean(rawWindow || q?.trim() || toc || sector);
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

async function ReliabilitySummarySection({
  window,
  cityId,
}: {
  window: TimeWindow;
  cityId: string;
}) {
  const [summary, archiveCoverage] = await Promise.all([
    getNetworkSummary(window, cityId),
    getArchiveCoverage(),
  ]);
  const coverageNote = formatArchiveCoverageNote(window, archiveCoverage);
  const drSharePct =
    summary.evaluatedRuns > 0
      ? Number(((summary.drEligibleRuns / summary.evaluatedRuns) * 100).toFixed(1))
      : 0;

  return (
    <div className="space-y-3">
      {coverageNote ? (
        <p className="-mt-4 text-right font-mono text-[11px] text-[var(--text-muted)]">
          {coverageNote}
        </p>
      ) : null}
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
    </div>
  );
}

async function ReliabilityExplorerSection({
  initialTab,
  initialRouteSort,
  initialQuery,
  initialToc,
  initialSector,
  window,
  cityId,
}: {
  initialTab: ReliabilityTab;
  initialRouteSort: RouteSortMode;
  initialQuery: string;
  initialToc: string;
  initialSector: "all" | "10" | "5";
  window: TimeWindow;
  cityId: string;
}) {
  const [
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

  return (
    <ReliabilityExplorer
      key={`${window}-${cityId}`}
      initialTab={initialTab}
      initialRouteSort={initialRouteSort}
      initialQuery={initialQuery}
      initialToc={initialToc}
      initialSector={initialSector}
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
  );
}

export default async function ReliabilityPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    sort?: string;
    window?: string;
    q?: string;
    toc?: string;
    sector?: string;
  }>;
}) {
  const [
    {
      tab: rawTab,
      sort: rawSort,
      window: rawWindow,
      q = "",
      toc: rawToc,
      sector: rawSector,
    },
    cityId,
  ] = await Promise.all([searchParams, getServerSiteCityId()]);
  const window = parseTimeWindow(rawWindow);
  const initialTab = parseTab(rawTab);
  const initialRouteSort = parseRouteSort(rawSort);
  const initialToc = rawToc?.trim().toUpperCase() || "ALL";
  const initialSector: "all" | "10" | "5" =
    rawSector === "10" || rawSector === "5" ? rawSector : "all";
  const activeCity = getSiteCityById(cityId);

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
          {activeCity ? `${activeCity.label} Rail Reliability` : "Rail Reliability"}
        </h1>
        <WindowTabs
          basePath="/reliability"
          current={window}
          preservedParams={{
            tab: rawTab,
            sort: rawSort,
            q: q.trim() || undefined,
            toc: rawToc,
            sector: rawSector,
          }}
        />
      </div>

      <Suspense
        key={`rel-summary:${cityId}:${window}`}
        fallback={
          <KpiGridSkeleton
            count={4}
            colsClassName="grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
          />
        }
      >
        <ReliabilitySummarySection window={window} cityId={cityId} />
      </Suspense>

      <Suspense
        key={`rel-explorer:${window}:${cityId}`}
        fallback={<TableBodySkeleton rows={8} />}
      >
        <ReliabilityExplorerSection
          initialTab={initialTab}
          initialRouteSort={initialRouteSort}
          initialQuery={q.trim()}
          initialToc={initialToc}
          initialSector={initialSector}
          window={window}
          cityId={cityId}
        />
      </Suspense>
    </div>
  );
}
