import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { CorridorLivePicker } from "@/components/CorridorLivePicker";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { RouteRunsExplorer } from "@/components/RouteRunsExplorer";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { WindowTabs } from "@/components/WindowTabs";
import { formatDuration, trainClassToSlug } from "@/lib/format";
import {
  getCorridorLiveOnlyTrips,
  resolveLiveTripsBatch,
} from "@/lib/queries/live-trips";
import { getArchiveCoverage, parseTimeWindow } from "@/lib/queries/leaderboards";
import { getRouteProfile } from "@/lib/queries/profiles";
import { formatUkDateShort } from "@/lib/rail/cadence";
import { buildRouteEditorial } from "@/lib/rail/editorial";
import {
  filterTripsForCorridor,
  parseTripsCookie,
  TRIPS_COOKIE_NAME,
} from "@/lib/saved-rail";
import { absoluteUrl, buildSocialMetadata, serializeJsonLd } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string; date?: string }>;
}): Promise<Metadata> {
  const [{ slug }, { window: rawWindow, date: rawDate }] = await Promise.all([
    params,
    searchParams,
  ]);
  const profile = await getRouteProfile(slug, "30d");
  if (!profile) {
    return { title: "Route Not Found" };
  }

  const title = `${profile.route.originName} to ${profile.route.destName} Trains: Timetable, Delays & Reliability`;
  const cadenceNote =
    profile.cadence.totalTrips > 0
      ? ` ${profile.cadence.cadenceLabel} (${profile.cadence.totalTrips} departures today).`
      : "";
  const description = `Punctuality (${profile.summary.ppmPct}% PPM, ${profile.summary.onTime3mPct}% within 3m), average delay (${profile.summary.avgDelayMin}m), cancellation rate (${profile.summary.cancelRatePct}%), Delay Repay eligibility, and live timetable from ${profile.route.originName} to ${profile.route.destName}.${cadenceNote}`;

  const canonical = `/route/${profile.route.slug}`;
  const shouldNoindex =
    Boolean(rawDate || rawWindow) || profile.summary.totalRuns < 5;

  return {
    title,
    description,
    ...(shouldNoindex ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical, type: "article" }),
  };
}

export default async function RouteProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string; date?: string; at?: string }>;
}) {
  const [{ slug }, { window: rawWindow, date: rawDate, at }, cookieStore] =
    await Promise.all([params, searchParams, cookies()]);
  const window = parseTimeWindow(rawWindow);
  const [profile, archiveCoverage] = await Promise.all([
    getRouteProfile(slug, window, rawDate),
    getArchiveCoverage(),
  ]);
  if (!profile) notFound();

  const {
    route,
    reverseRouteSlug,
    primaryOperator,
    scheduleDate,
    todayUk,
    nowIso,
    latestActiveDate,
    scheduleSource,
    cadence,
    summary,
    topReasons,
    recentRuns,
  } = profile;
  const originCode = route.originCrs ?? route.originTiploc;
  const destCode = route.destCrs ?? route.destTiploc;
  const routeSpecs = !route.isCircular
    ? filterTripsForCorridor(
        parseTripsCookie(cookieStore.get(TRIPS_COOKIE_NAME)?.value),
        originCode,
        destCode,
      )
    : [];
  const [liveCrowding, initialPinnedTrips] = !route.isCircular
    ? await Promise.all([
        getCorridorLiveOnlyTrips({
          fromQuery: originCode,
          toQuery: destCode,
          date: rawDate ?? null,
          atTime: at ?? null,
          windowMode: "block",
        }),
        routeSpecs.length > 0
          ? resolveLiveTripsBatch(routeSpecs)
          : Promise.resolve([]),
      ])
    : [null, []];
  const editorialParagraphs = buildRouteEditorial(profile, window);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: `${route.originName} to ${route.destName}`,
        item: absoluteUrl(`/route/${route.slug}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      {!route.isCircular ? (
        <RecordVisit
          item={{
            kind: "journey",
            fromCode: originCode,
            fromName: route.originName,
            toCode: destCode,
            toName: route.destName,
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <Link href="/" className="hover:text-[var(--text-primary)]">
              Home
            </Link>
            <span>/</span>
            <Link
              href={`/operator/${primaryOperator.code}`}
              className="hover:text-[var(--text-primary)]"
            >
              {primaryOperator.name}
            </Link>
            <span>/</span>
            <Link
              href={`/station/${encodeURIComponent(route.originCrs ?? route.originTiploc)}`}
              className="crs-plate hover:border-[var(--rail-blue)]"
            >
              {route.originCrs ?? route.originTiploc}
            </Link>
            <span>→</span>
            <Link
              href={`/station/${encodeURIComponent(route.destCrs ?? route.destTiploc)}`}
              className="crs-plate hover:border-[var(--rail-blue)]"
            >
              {route.destCrs ?? route.destTiploc}
            </Link>
          </div>

          <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
            <Link
              href={`/station/${encodeURIComponent(route.originCrs ?? route.originTiploc)}`}
              className="hover:text-[var(--rail-blue)]"
            >
              {route.originName}
            </Link>{" "}
            →{" "}
            <Link
              href={`/station/${encodeURIComponent(route.destCrs ?? route.destTiploc)}`}
              className="hover:text-[var(--rail-blue)]"
            >
              {route.destName}
            </Link>
          </h1>

          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-muted)]">
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>Operated by</span>
              <Link
                href={`/operator/${primaryOperator.code}`}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] underline underline-offset-2"
              >
                <OperatorLogo tocCode={primaryOperator.code} size="xs" priority />
                <span>{primaryOperator.name}</span>
              </Link>
            </span>
            {route.isCircular ? (
              <>
                <span>·</span>
                <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]">
                  Circular route
                </span>
              </>
            ) : null}
            {summary.commonClasses.length > 0 ? (
              <>
                <span>·</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>Trains:</span>
                  {summary.commonClasses.map((cls, idx) => (
                    <span key={cls}>
                      <Link
                        href={`/train-class/${trainClassToSlug(cls)}`}
                        className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline"
                      >
                        {cls}
                      </Link>
                      {idx < summary.commonClasses.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!route.isCircular ? (
            <PinButton
              item={{
                kind: "journey",
                fromCode: originCode,
                fromName: route.originName,
                toCode: destCode,
                toName: route.destName,
              }}
            />
          ) : null}
          {reverseRouteSlug ? (
            <Link
              href={`/route/${reverseRouteSlug}?window=${window}${rawDate ? `&date=${encodeURIComponent(scheduleDate)}` : ""}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              Reverse direction
            </Link>
          ) : null}
          <WindowTabs
            basePath={`/route/${route.slug}`}
            current={window}
            archiveCoverage={archiveCoverage}
          />
        </div>
      </div>

      {/* Live trains on non-circular routes */}
      {liveCrowding ? (
        <CorridorLivePicker
          initialCorridor={liveCrowding}
          initialPinnedTrips={initialPinnedTrips}
          initialDate={rawDate ?? null}
          initialAtTime={at ?? null}
        />
      ) : null}

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard
          label={`PPM (≤${primaryOperator.ppmThresholdMin === 10 ? 9 : 4}m)`}
          value={`${summary.ppmPct.toFixed(1)}%`}
          tone={summary.ppmPct >= 85 ? "good" : "default"}
          barPct={summary.ppmPct}
          subtext={`${summary.onTime3mPct.toFixed(1)}% within 3m · ${summary.evaluatedRuns.toLocaleString("en-GB")} concluded`}
        />
        <MetricCard
          label="Average Delay"
          value={`${summary.avgDelayMin.toFixed(1)} min`}
          tone={summary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext={`Worst: +${summary.maxDelayMin}m · Cancelled: ${summary.cancelRatePct.toFixed(1)}% (${summary.cancelledRuns} full${summary.partCancelledRuns > 0 ? `, ${summary.partCancelledRuns} part` : ""})`}
        />
        <MetricCard
          label="Delay Repay Eligible"
          value={`${summary.delayRepayRatePct.toFixed(1)}%`}
          tone={summary.delayRepayRatePct >= 10 ? "warn" : "default"}
          barPct={summary.delayRepayRatePct}
          subtext={`${summary.drEligibleRuns} qualifying · 15+:${summary.dr15Runs} · 30+:${summary.dr30Runs} · 60+:${summary.dr60Runs}${summary.cancelledRuns > 0 ? ` · Canc:${summary.cancelledRuns}` : ""}${summary.partCancelledRuns > 0 ? ` · Part:${summary.partCancelledRuns}` : ""}`}
        />
        <MetricCard
          label="Typical Journey & Size"
          value={formatDuration(summary.avgDurationMin)}
          subtext={[
            summary.avgScheduledDurationMin != null &&
            summary.avgScheduledDurationMin !== summary.avgDurationMin
              ? `Sched ${formatDuration(summary.avgScheduledDurationMin)}`
              : null,
            summary.avgCarriages
              ? `${summary.avgCarriages} carriages${summary.avgSeats ? ` · ${summary.avgSeats} seats` : ""}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ") || "Train formation data pending"}
        />
      </section>

      {/* Timetable, cadence & date switcher */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold tracking-tight">
            {formatUkDateShort(scheduleDate, todayUk)} Timetable &amp; Departures
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-mono text-[var(--text-muted)]">
              {scheduleDate === todayUk
                ? "Sorted next-up first, then earlier trips"
                : `All recorded departures on ${scheduleDate}`}
            </span>
            {!route.isCircular ? (
              <Link
                href={`/journey?from=${encodeURIComponent(originCode)}&to=${encodeURIComponent(destCode)}&date=${encodeURIComponent(scheduleDate)}`}
                className="font-semibold text-[var(--rail-blue)] hover:underline"
              >
                Include through-trains →
              </Link>
            ) : null}
          </div>
        </div>
        <TimetableDateBar
          basePath={`/route/${route.slug}`}
          selectedDate={scheduleDate}
          todayUk={todayUk}
          preservedParams={{ window }}
          modeLabel={
            scheduleSource === "planned"
              ? "Advance timetable (NWR Schedule)"
              : "Single-day timetable"
          }
        />
        <RouteRunsExplorer
          key={scheduleDate}
          runs={recentRuns}
          selectedDate={scheduleDate}
          todayUk={todayUk}
          nowIso={nowIso}
          cadence={cadence}
          routeSlug={route.slug}
          originName={route.originName}
          destName={route.destName}
          originCode={originCode}
          destCode={destCode}
          isCircular={route.isCircular}
          window={window}
          latestActiveDate={latestActiveDate}
        />
      </section>

      {/* Delay Repay Action Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--rail-blue)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-center gap-4">
          <OperatorLogo tocCode={primaryOperator.code} size="md" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {primaryOperator.compensationScheme} ({primaryOperator.delayRepayMin}m+ threshold)
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {primaryOperator.participatesInDelayRepay
                ? primaryOperator.delayRepayMin === 15
                  ? "15-29m: 25% · 30-59m: 50% · 60m+: 100% single fare"
                  : primaryOperator.delayRepayMin === 30
                    ? "30-59m: 50% · 60m+: 100% single fare"
                    : "60m+ or full cancellation"
                : "Operator-specific refund and compensation rules apply."}
            </p>
          </div>
        </div>
        <a
          href={primaryOperator.claimUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center rounded-[3px] bg-[var(--rail-blue)] px-4 py-2 text-xs font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
        >
          Claim with {primaryOperator.shortName} →
        </a>
      </section>

      <AdSlot id="route-mid" placement="mid" />

      <section className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
        <h2 className="font-serif text-lg font-semibold">
          {route.originName} to {route.destName} Performance Summary
        </h2>
        <div className="max-w-[75ch] space-y-2.5 text-sm leading-relaxed text-[var(--text-muted)]">
          {editorialParagraphs.map((paragraph, idx) => (
            <p key={idx}>{paragraph}</p>
          ))}
        </div>
      </section>

      {/* Top delay/cancel reasons */}
      {topReasons.length > 0 ? (
        <section className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-6">
          <h2 className="font-serif text-lg font-semibold">
            Common Delay &amp; Cancellation Causes on This Route
          </h2>
          <ul className="mt-4 divide-y divide-[var(--border-subtle)] text-sm">
            {topReasons.map((r) => (
              <li
                key={`${r.kind}-${r.code}`}
                className="flex items-center justify-between gap-4 py-2.5"
              >
                <span>{r.description}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {r.occurrences} ({r.sharePct}%)
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <TechnicalDetails
        title="Route location identifiers"
        items={[
          { label: "Origin TIPLOC", value: route.originTiploc, mono: true },
          { label: "Destination TIPLOC", value: route.destTiploc, mono: true },
          { label: "Origin CRS", value: route.originCrs ?? "-", mono: true },
          { label: "Destination CRS", value: route.destCrs ?? "-", mono: true },
        ]}
      />
    </div>
  );
}
