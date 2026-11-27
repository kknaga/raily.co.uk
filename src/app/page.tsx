import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  FeedHealthBanner,
  MetricCard,
} from "@/components/MetricCard";
import { SearchBar } from "@/components/SearchBar";
import { DelayRepayBadge, LoadingBar, StatusBadge } from "@/components/Badges";
import { WindowTabs } from "@/components/WindowTabs";
import {
  getFeedHeartbeats,
  getFleetReliabilityLeaderboard,
  getJourneyDurationLeaderboard,
  getLiveLoadingServices,
  getNetworkSummary,
  getOperatorLeaderboard,
  getRouteLeaderboard,
  getStationFrequencyLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { formatDuration } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const { window: rawWindow } = await searchParams;
  const window = parseTimeWindow(rawWindow);

  const [
    summary,
    heartbeats,
    delayedRoutes,
    cancelledRoutes,
    punctualOperators,
    delayRepayRoutes,
    longestJourneys,
    fleetRows,
    liveLoading,
    busiestStations,
  ] = await Promise.all([
    getNetworkSummary(window),
    getFeedHeartbeats(),
    getRouteLeaderboard(window, "delayed_count", 5),
    getRouteLeaderboard(window, "cancelled", 5),
    getOperatorLeaderboard(window, "punctual"),
    getRouteLeaderboard(window, "delay_repay", 5),
    getJourneyDurationLeaderboard(window, "longest", 5),
    getFleetReliabilityLeaderboard(window),
    getLiveLoadingServices(5),
    getStationFrequencyLeaderboard(window, "busiest", 5),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:px-6 sm:py-14">
      {/* Hero */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-medium text-[var(--text-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#C8102E] dark:bg-[#F87171]" />
            UK National Rail live data
          </div>
          <WindowTabs basePath="/" current={window} />
        </div>

        <div className="max-w-3xl space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl">
            UK rail delays, punctuality, and train data
          </h1>
          <p className="text-base leading-relaxed text-[var(--text-muted)] sm:text-lg">
            Live statistics from National Rail Darwin and Network Rail Consist
            feeds. Browse route delays, cancellations, Delay Repay rates,
            journey times, and rolling stock reliability.
          </p>
        </div>

        <SearchBar />
        <FeedHealthBanner heartbeats={heartbeats} />
      </section>

      {/* Network KPIs */}
      <section aria-label="Network summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Tracked Services"
          value={summary.totalRuns.toLocaleString()}
          subtext={`${summary.activeRoutes.toLocaleString()} routes · ${summary.activeOperators} operators`}
        />
        <MetricCard
          label="On Time (≤3 min)"
          value={`${summary.onTimePct.toFixed(1)}%`}
          subtext={`PPM (≤5 min): ${summary.ppmPct.toFixed(1)}%`}
        />
        <MetricCard
          label="Average Delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          subtext={`Cancellation rate: ${summary.cancellationPct.toFixed(1)}%`}
        />
        <MetricCard
          label="Delay Repay Eligible"
          value={summary.drEligibleRuns.toLocaleString()}
          subtext="Services meeting TOC 15/30/60m threshold"
        />
      </section>

      {/* Leaderboards Preview Grid */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* Most Delayed Routes */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                Most Delayed Routes
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Ranked by delayed services and cumulative minutes late
              </p>
            </div>
            <Link
              href={`/delays?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {delayedRoutes.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                Awaiting live service runs.
              </p>
            ) : (
              delayedRoutes.map((r) => (
                <div
                  key={r.routeId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/route/${r.slug}`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {r.originName} → {r.destName}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      {r.operatorShortName} · {r.delayedRuns}/{r.totalRuns} delayed
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-semibold text-[#C8102E] dark:text-[#F87171]">
                      +{r.avgDelayMin.toFixed(1)}m avg
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {r.totalDelayMin.toLocaleString()}m total
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Most Claimable Delay Repay Routes */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                Most Claimable Delay Repay Routes
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Services crossing 15+, 30+, and 60+ minute claim thresholds
              </p>
            </div>
            <Link
              href={`/delay-repay?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {delayRepayRoutes.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                Awaiting Delay Repay statistics.
              </p>
            ) : (
              delayRepayRoutes.map((r) => (
                <div
                  key={r.routeId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/route/${r.slug}`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {r.originName} → {r.destName}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      15+: {r.dr15Runs} · 30+: {r.dr30Runs} · 60+: {r.dr60Runs}
                    </p>
                  </div>
                  <DelayRepayBadge
                    tier={r.dr30Runs > 0 ? "30" : r.dr15Runs > 0 ? "15" : "none"}
                    eligible={r.drEligibleRuns > 0}
                    thresholdMin={r.delayRepayThresholdMin}
                  />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Most Cancelled Routes */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                Highest Cancellation Rates
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Routes with highest share of cancelled departures
              </p>
            </div>
            <Link
              href={`/cancellations?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {cancelledRoutes.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                No cancellations recorded yet.
              </p>
            ) : (
              cancelledRoutes.map((r) => (
                <div
                  key={r.routeId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/route/${r.slug}`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {r.originName} → {r.destName}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      {r.operatorShortName} · {r.cancelledRuns} of {r.totalRuns} cancelled
                    </p>
                  </div>
                  <StatusBadge
                    delayMin={null}
                    isCancelled={r.cancelledRuns > 0}
                  />
                </div>
              ))
            )}
          </div>
        </div>

        {/* Most Punctual Operators */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">
                Operator Punctuality
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Share of services arriving within 3 minutes of schedule
              </p>
            </div>
            <Link
              href={`/punctuality?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {punctualOperators.slice(0, 5).length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                Awaiting operator metrics.
              </p>
            ) : (
              punctualOperators.slice(0, 5).map((op) => (
                <div
                  key={op.tocCode}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/operator/${op.tocCode}`}
                      className="block truncate text-sm font-medium hover:underline"
                    >
                      {op.name}
                    </Link>
                    <p className="text-xs text-[var(--text-muted)]">
                      {op.totalRuns.toLocaleString()} runs · {op.avgDelayMin.toFixed(1)}m avg delay
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {op.onTime3mPct.toFixed(1)}%
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Secondary 4-up Quick Previews */}
      <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Longest Journeys</h3>
            <Link
              href={`/journeys?window=${window}`}
              className="text-xs font-medium text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              All
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-xs">
            {longestJourneys.slice(0, 4).map((j) => (
              <li key={j.routeId} className="flex items-center justify-between gap-2">
                <Link
                  href={`/route/${j.slug}`}
                  className="truncate font-medium hover:underline"
                >
                  {j.originName} → {j.destName}
                </Link>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text-muted)]">
                  {formatDuration(j.avgDurationMin)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Rolling Stock</h3>
            <Link
              href={`/trains?window=${window}`}
              className="text-xs font-medium text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              All
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-xs">
            {fleetRows.slice(0, 4).map((f) => (
              <li key={f.trainClass} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">{f.trainClass}</span>
                <span className="shrink-0 tabular-nums text-emerald-700 dark:text-emerald-300">
                  {f.onTime3mPct.toFixed(0)}% on time
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Live Crowding</h3>
            <Link
              href="/crowding"
              className="text-xs font-medium text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              Live
            </Link>
          </div>
          <div className="mt-4 space-y-3 text-xs">
            {liveLoading.length === 0 ? (
              <p className="text-[var(--text-muted)]">
                Shown for TOCs publishing Darwin loading %.
              </p>
            ) : (
              liveLoading.slice(0, 3).map((l) => (
                <div key={l.rid} className="space-y-1">
                  <Link
                    href={`/train/${encodeURIComponent(l.rid)}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {l.headcode ?? l.uid} · {l.originName} → {l.destName}
                  </Link>
                  <LoadingBar pct={l.liveLoadingPct} />
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Busiest Stations</h3>
            <Link
              href={`/stations?window=${window}`}
              className="text-xs font-medium text-[#003875] hover:underline dark:text-[#60A5FA]"
            >
              All
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-xs">
            {busiestStations.slice(0, 4).map((s) => (
              <li key={s.tiploc} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium">
                  {s.stationName}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text-muted)]">
                  {s.avgCallsPerDay.toLocaleString()}/day
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
