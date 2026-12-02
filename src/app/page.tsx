import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { DelayRepayBadge, LoadingBar, StatusBadge } from "@/components/Badges";
import {
  HomeFinderHero,
  type HomePopularJourney,
} from "@/components/HomeFinderHero";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { RailTrackGlyph } from "@/components/RailMotif";
import { SearchBar } from "@/components/SearchBar";
import type { StationOption } from "@/components/StationCombobox";
import { WindowTabs } from "@/components/WindowTabs";
import {
  formatDuration,
  formatRelativeTime,
  formatTimeHm,
  trainClassToSlug,
} from "@/lib/format";
import {
  getArchiveCoverage,
  getFleetReliabilityLeaderboard,
  getJourneyDurationLeaderboard,
  getLastDataUpdatedAt,
  getLatestDisruptions,
  getLiveLoadingServices,
  getMostDelayedServices,
  getNetworkSummary,
  getOperatorLeaderboard,
  getRouteLeaderboard,
  getStationFrequencyLeaderboard,
  getTrainSizeLeaderboard,
  parseTimeWindow,
} from "@/lib/queries/leaderboards";
import { isFutureService } from "@/lib/rail/operators";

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
    worstDelayedServices,
    biggestTrains,
    latestDisruptions,
    lastUpdatedIso,
    archiveCoverage,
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
    getMostDelayedServices(window, 1),
    getTrainSizeLeaderboard(window, "biggest", 1),
    getLatestDisruptions(6),
    getLastDataUpdatedAt(),
    getArchiveCoverage(),
    getRouteLeaderboard(window, "delayed_count", 5),
    getRouteLeaderboard(window, "cancelled", 5),
    getOperatorLeaderboard(window, "punctual"),
    getRouteLeaderboard(window, "delay_repay", 5),
    getJourneyDurationLeaderboard(window, "longest", 5),
    getFleetReliabilityLeaderboard(window),
    getLiveLoadingServices(4),
    getStationFrequencyLeaderboard(window, "busiest", 6),
  ]);

  const topDelay = worstDelayedServices[0];
  const topDr = delayRepayRoutes[0];
  const topLong = longestJourneys[0];
  const topBig = biggestTrains[0];
  const topStation = busiestStations[0];
  const records = {
    worstDelay: topDelay
      ? {
          rid: topDelay.rid,
          originName: topDelay.originName,
          destName: topDelay.destName,
          delayMin: topDelay.delayMin,
          operatorShortName: topDelay.operatorShortName,
          serviceDate: topDelay.serviceDate,
        }
      : null,
    mostClaimableRoute:
      topDr && topDr.drEligibleRuns > 0
        ? {
            slug: topDr.slug,
            originName: topDr.originName,
            destName: topDr.destName,
            drEligibleRuns: topDr.drEligibleRuns,
            drEligiblePct: Number(
              (
                (topDr.drEligibleRuns / Math.max(topDr.evaluatedRuns, 1)) *
                100
              ).toFixed(1),
            ),
          }
        : null,
    longestJourney: topLong
      ? {
          slug: topLong.slug,
          originName: topLong.originName,
          destName: topLong.destName,
          avgDurationMin: topLong.avgDurationMin,
        }
      : null,
    biggestTrain: topBig
      ? {
          rid: topBig.rid,
          originName: topBig.originName,
          destName: topBig.destName,
          carriageCount: topBig.carriageCount,
          totalSeats: topBig.totalSeats,
          trainClass: topBig.trainClass,
        }
      : null,
    busiestStation: topStation
      ? {
          code: topStation.crs ?? topStation.tiploc,
          stationName: topStation.stationName,
          avgCallsPerDay: topStation.avgCallsPerDay,
        }
      : null,
  };

  const updatedLabel = formatRelativeTime(lastUpdatedIso);

  const popularJourneys: HomePopularJourney[] = (() => {
    const seen = new Set<string>();
    const items: HomePopularJourney[] = [];
    for (const r of [...delayRepayRoutes, ...delayedRoutes]) {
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
  const drSharePct =
    summary.evaluatedRuns > 0
      ? Number(((summary.drEligibleRuns / summary.evaluatedRuns) * 100).toFixed(1))
      : 0;

  const recordCards = [
    records.worstDelay && {
      label: "Worst Delay",
      value: `+${records.worstDelay.delayMin} min`,
      detail: `${records.worstDelay.originName} to ${records.worstDelay.destName}`,
      sub: `${records.worstDelay.operatorShortName} · ${records.worstDelay.serviceDate}`,
      href: `/train/${encodeURIComponent(records.worstDelay.rid)}`,
    },
    records.mostClaimableRoute && {
      label: "Most Claimable Route",
      value: `${records.mostClaimableRoute.drEligiblePct}% claimable`,
      detail: `${records.mostClaimableRoute.originName} to ${records.mostClaimableRoute.destName}`,
      sub: `${records.mostClaimableRoute.drEligibleRuns.toLocaleString()} qualifying services`,
      href: `/route/${records.mostClaimableRoute.slug}`,
    },
    records.longestJourney && {
      label: "Longest Direct Run",
      value: formatDuration(records.longestJourney.avgDurationMin),
      detail: `${records.longestJourney.originName} to ${records.longestJourney.destName}`,
      sub: "Average direct journey time",
      href: `/route/${records.longestJourney.slug}`,
    },
    records.biggestTrain && {
      label: "Biggest Train",
      value: `${records.biggestTrain.carriageCount} carriages`,
      detail: `${records.biggestTrain.originName} to ${records.biggestTrain.destName}`,
      sub: [
        records.biggestTrain.trainClass,
        records.biggestTrain.totalSeats
          ? `${records.biggestTrain.totalSeats} seats`
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
      href: `/train/${encodeURIComponent(records.biggestTrain.rid)}`,
    },
    records.busiestStation && {
      label: "Busiest Station",
      value: `${records.busiestStation.avgCallsPerDay.toLocaleString()} / day`,
      detail: records.busiestStation.stationName,
      sub: "Average daily calling trains",
      href: `/station/${encodeURIComponent(records.busiestStation.code)}`,
    },
  ].filter(Boolean) as Array<{
    label: string;
    value: string;
    detail: string;
    sub: string;
    href: string;
  }>;

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-6 sm:space-y-12 sm:px-6 sm:py-10">
      {/* Masthead Dateline, Hero & Two-Box Finder */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[var(--border-subtle)] py-2.5 sm:gap-4">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-muted)]">
            <RailTrackGlyph className="h-2.5 w-6 text-[var(--rail-blue)]" />
            <span className="editorial-kicker text-[var(--text-primary)]">
              Great Britain Rail Performance
            </span>
            {updatedLabel ? (
              <>
                <span aria-hidden="true" className="text-[var(--border-control)]">
                  |
                </span>
                <span className="font-mono text-[11px]">
                  Updated {updatedLabel}
                </span>
              </>
            ) : null}
          </div>
          <WindowTabs
            basePath="/"
            current={window}
            archiveCoverage={archiveCoverage}
          />
        </div>

        <div className="max-w-3xl space-y-3">
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-[2.65rem] sm:leading-[1.12]">
            UK rail delays, Delay Repay &amp; live station stats
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--text-muted)] sm:text-[15px]">
            Check any journey for direct train delays and Delay Repay
            eligibility, or inspect station reliability and rolling stock across
            Great Britain.
          </p>
        </div>

        <HomeFinderHero
          popularJourneys={popularJourneys}
          popularStations={popularStations}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3 sm:px-4">
          <SearchBar
            compact
            placeholder="Or search operators, train classes (e.g. Class 800), or headcodes..."
          />
          <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto text-xs sm:flex-wrap sm:overflow-visible">
            <Link
              href={`/delay-repay?window=${window}`}
              className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              Delay Repay
            </Link>
            <Link
              href={`/operators?window=${window}`}
              className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              Operators
            </Link>
            <Link
              href="/crowding"
              className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              Live Crowding
            </Link>
            <Link
              href={`/trains?window=${window}`}
              className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              Rolling Stock
            </Link>
            <Link
              href="/random-ride"
              className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--rail-blue)]/40 bg-[var(--rail-blue-tint)] px-2.5 py-1 font-medium text-[var(--rail-blue)] transition-colors hover:border-[var(--rail-blue)] sm:min-h-7"
            >
              Random Ride
            </Link>
          </div>
        </div>
      </section>

      {/* Network Snapshot KPIs */}
      <section
        aria-label="Network snapshot"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        <MetricCard
          label="PPM Punctuality"
          value={`${summary.ppmPct.toFixed(1)}%`}
          tone={summary.ppmPct >= 85 ? "good" : "default"}
          barPct={summary.ppmPct}
          subtext={`${summary.onTime3mPct.toFixed(1)}% within 3m · ${summary.onTime1mPct.toFixed(1)}% within 1m · ${summary.evaluatedRuns.toLocaleString()} runs`}
        />
        <MetricCard
          label="Cancellations"
          value={`${summary.cancellationPct.toFixed(1)}%`}
          tone={summary.cancellationPct >= 5 ? "bad" : "default"}
          barPct={summary.cancellationPct}
          subtext={`${summary.cancelledRuns.toLocaleString()} full · ${summary.partCancelledRuns.toLocaleString()} part of ${summary.evaluatedRuns.toLocaleString()} runs`}
        />
        <MetricCard
          label="Delay Repay Eligible"
          value={summary.drEligibleRuns.toLocaleString()}
          tone={drSharePct >= 10 ? "warn" : "default"}
          barPct={drSharePct}
          subtext={`${drSharePct}% of concluded services qualify`}
        />
        <MetricCard
          label="Average Delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          subtext={`Across ${summary.activeRoutes.toLocaleString()} routes and ${summary.activeOperators} operators`}
        />
      </section>

      {/* Notable Records Strip */}
      {recordCards.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between border-b border-[var(--border-subtle)] pb-2">
            <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              Notable Records
            </h2>
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
              Window: {window}
            </span>
          </div>
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5">
            {recordCards.map((rec) => (
              <Link
                key={rec.label}
                href={rec.href}
                className="group w-[225px] shrink-0 snap-start rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-t-[var(--rail-blue)] sm:w-auto"
              >
                <p className="editorial-kicker">
                  {rec.label}
                </p>
                <p className="metric-figure mt-1.5 text-xl font-semibold text-[var(--text-primary)] group-hover:text-[var(--rail-blue)]">
                  {rec.value}
                </p>
                <p className="mt-1 truncate text-xs font-medium text-[var(--text-primary)]">
                  {rec.detail}
                </p>
                {rec.sub ? (
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                    {rec.sub}
                  </p>
                ) : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Latest Disruptions & Claimable Trains */}
      {latestDisruptions.length > 0 ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                Recent Disruptions &amp; Delay Repay Alerts
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Latest services delayed by 15+ minutes or cancelled
              </p>
            </div>
            <Link
              href={`/delays?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              All delayed trains <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)]">
            <ul className="divide-y divide-[var(--border-subtle)]">
              {latestDisruptions.map((d) => {
                const isFuture = isFutureService(
                  d.serviceDate,
                  d.scheduledDeparture,
                );
                const isCancelled = d.isCancelled || d.isPartCancelled;
                return (
                  <li
                    key={d.rid}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-subtle)]/45 sm:gap-4 sm:px-5 sm:py-3.5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <OperatorLogo tocCode={d.tocCode} size="sm" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <Link
                            href={`/train/${encodeURIComponent(d.rid)}`}
                            className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline"
                          >
                            {formatTimeHm(d.scheduledDeparture)}
                          </Link>
                          {d.routeSlug ? (
                            <Link
                              href={`/route/${d.routeSlug}`}
                              className="truncate font-medium text-[var(--text-primary)] hover:underline"
                            >
                              {d.originName} → {d.destName}
                            </Link>
                          ) : (
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {d.originName} → {d.destName}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-muted)]">
                          {d.serviceDate} ·{" "}
                          <Link
                            href={`/operator/${d.tocCode}`}
                            className="hover:text-[var(--text-primary)]"
                          >
                            {d.operatorShortName}
                          </Link>
                          {d.trainClass ? ` · ${d.trainClass}` : ""}
                          {d.reasonText ? ` · ${d.reasonText}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <StatusBadge
                        delayMin={d.delayMin}
                        isCancelled={d.isCancelled}
                        isPartCancelled={d.isPartCancelled}
                      />
                      <DelayRepayBadge
                        tier={d.delayRepayTier}
                        eligible={d.delayRepayEligible}
                        isCancelled={isCancelled}
                        isFuture={isFuture}
                      />
                      {d.delayRepayEligible && !isFuture ? (
                        <a
                          href={d.claimUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-8 items-center rounded-[2px] border border-[var(--border-control)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--rail-blue)] hover:text-[var(--rail-blue)] sm:min-h-0"
                        >
                          Claim
                        </a>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ) : null}

      {/* Core 2x2 Leaderboards */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* Most Delayed Routes */}
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Most Delayed Routes
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Ranked by delayed services and total minutes late
              </p>
            </div>
            <Link
              href={`/delays?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {delayedRoutes.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                No route delay records in this timeframe yet.
              </p>
            ) : (
              delayedRoutes.map((r, idx) => (
                <div
                  key={r.routeId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="w-4 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/route/${r.slug}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {r.originName} → {r.destName}
                      </Link>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        <OperatorLogo tocCode={r.tocCode} size="xs" />
                        <span>
                          {r.operatorShortName} · {r.delayedRuns} of{" "}
                          {r.evaluatedRuns} concluded
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-semibold text-[var(--signal-crimson)]">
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
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Most Claimable Delay Repay Routes
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Services crossing 15+, 30+, and 60+ minute claim thresholds
              </p>
            </div>
            <Link
              href={`/delay-repay?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {delayRepayRoutes.length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                No Delay Repay claims recorded in this timeframe yet.
              </p>
            ) : (
              delayRepayRoutes.map((r, idx) => {
                const eligiblePct = Math.round(
                  (r.drEligibleRuns / Math.max(r.evaluatedRuns, 1)) * 100,
                );
                return (
                  <div
                    key={r.routeId}
                    className="flex items-center justify-between gap-4 py-3"
                  >
                    <div className="flex min-w-0 items-baseline gap-3">
                      <span className="w-4 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <Link
                          href={`/route/${r.slug}`}
                          className="block truncate text-sm font-medium hover:underline"
                        >
                          {r.originName} → {r.destName}
                        </Link>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <OperatorLogo tocCode={r.tocCode} size="xs" />
                          <span>
                            {r.operatorShortName} · 15+: {r.dr15Runs} · 30+:{" "}
                            {r.dr30Runs} · 60+: {r.dr60Runs}
                            {r.cancelledRuns > 0
                              ? ` · Canc: ${r.cancelledRuns}`
                              : ""}
                            {r.partCancelledRuns > 0
                              ? ` · Part: ${r.partCancelledRuns}`
                              : ""}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-semibold text-[var(--signal-amber)]">
                        {r.drEligibleRuns.toLocaleString()} eligible
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {eligiblePct}% of runs
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Highest Cancellation Rates */}
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Highest Cancellation Rates
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Routes with the largest share of cancelled departures
              </p>
            </div>
            <Link
              href={`/cancellations?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rail-blue)] hover:underline"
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
              cancelledRoutes.map((r, idx) => (
                <div
                  key={r.routeId}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="w-4 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/route/${r.slug}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {r.originName} → {r.destName}
                      </Link>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                        <OperatorLogo tocCode={r.tocCode} size="xs" />
                        <span>
                          {r.operatorShortName} · {r.cancelledRuns} full
                          {r.partCancelledRuns > 0 ? ` · ${r.partCancelledRuns} part` : ""} of{" "}
                          {r.evaluatedRuns}
                        </span>
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--signal-crimson)]">
                    {r.cancelRatePct.toFixed(1)}%
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Operator Punctuality Scorecard */}
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold tracking-tight">
                Operator Punctuality
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Public Performance Measure (5m regional / 10m long-distance)
              </p>
            </div>
            <Link
              href={`/operators?window=${window}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              All operators <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-5 divide-y divide-[var(--border-subtle)]">
            {punctualOperators.slice(0, 5).length === 0 ? (
              <p className="py-6 text-sm text-[var(--text-muted)]">
                No operator statistics recorded yet.
              </p>
            ) : (
              punctualOperators.slice(0, 5).map((op, idx) => (
                <div
                  key={op.tocCode}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-4 shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <OperatorLogo tocCode={op.tocCode} size="xs" />
                    <div className="min-w-0">
                      <Link
                        href={`/operator/${op.tocCode}`}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {op.name}
                      </Link>
                      <p className="text-xs text-[var(--text-muted)]">
                        {op.evaluatedRuns.toLocaleString()} runs ·{" "}
                        {op.avgDelayMin.toFixed(1)}m avg delay
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="hidden h-1.5 w-16 overflow-hidden bg-[var(--bg-subtle)] sm:block">
                      <div
                        className="h-full bg-[var(--signal-green)]"
                        style={{
                          width: `${Math.max(0, Math.min(100, op.ppmPct))}%`,
                        }}
                      />
                    </div>
                    <span className="w-12 text-right text-sm font-semibold tabular-nums text-[var(--signal-green)]">
                      {op.ppmPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      <AdSlot id="home-mid" placement="mid" />

      {/* Explore More Grid (only renders populated sections cleanly) */}
      <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold">Longest Journeys</h3>
            <Link
              href={`/journeys?window=${window}`}
              className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
            >
              All
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-xs">
            {longestJourneys.slice(0, 4).map((j) => (
              <li
                key={j.routeId}
                className="flex items-center justify-between gap-2"
              >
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

        {fleetRows.length > 0 ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">Rolling Stock</h3>
              <Link
                href={`/trains?window=${window}`}
                className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
              >
                All
              </Link>
            </div>
            <ul className="mt-4 space-y-3 text-xs">
              {(fleetRows.some((f) => f.evaluatedRuns > 0)
                ? fleetRows.filter((f) => f.evaluatedRuns > 0)
                : fleetRows
              )
                .slice(0, 4)
                .map((f) => (
                  <li
                    key={f.trainClass}
                    className="flex items-center justify-between gap-2"
                  >
                    <Link
                      href={`/train-class/${trainClassToSlug(f.trainClass)}`}
                      className="truncate font-medium hover:underline"
                    >
                      {f.trainClass}
                    </Link>
                    <span className="shrink-0 tabular-nums text-[var(--signal-green)]">
                      {f.evaluatedRuns > 0 ? `${f.ppmPct.toFixed(0)}% PPM` : "-"}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}

        {liveLoading.length > 0 ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">Live Crowding</h3>
              <Link
                href="/crowding"
                className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
              >
                Live
              </Link>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              {liveLoading.slice(0, 3).map((l) => (
                <div key={l.rid} className="space-y-1">
                  <Link
                    href={`/train/${encodeURIComponent(l.rid)}`}
                    className="block truncate font-medium hover:underline"
                  >
                    {l.originName} → {l.destName}
                  </Link>
                  <LoadingBar pct={l.liveLoadingPct} />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-base font-semibold">Busiest Stations</h3>
            <Link
              href={`/stations?window=${window}`}
              className="text-xs font-medium text-[var(--rail-blue)] hover:underline"
            >
              All
            </Link>
          </div>
          <ul className="mt-4 space-y-3 text-xs">
            {busiestStations.slice(0, 4).map((s) => (
              <li
                key={s.crs ?? s.tiploc}
                className="flex items-center justify-between gap-2"
              >
                <Link
                  href={`/station/${encodeURIComponent(s.crs ?? s.tiploc)}`}
                  className="truncate font-medium hover:underline"
                >
                  {s.stationName}
                </Link>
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
