import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { RouteProfileBodySkeleton } from "@/components/PageSkeletons";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { RouteRunsExplorer } from "@/components/RouteRunsExplorer";
import { TechnicalDetails } from "@/components/TechnicalDetails";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { formatArchiveCoverageNote, WindowTabs } from "@/components/WindowTabs";
import { formatDuration, trainClassToSlug } from "@/lib/format";
import {
  getArchiveCoverage,
  parseTimeWindow,
  type TimeWindow,
} from "@/lib/queries/leaderboards";
import {
  getRouteHeaderBySlug,
  getRouteProfile,
} from "@/lib/queries/profiles";
import { formatUkDateShort } from "@/lib/rail/cadence";
import { buildRouteEditorial } from "@/lib/rail/editorial";
import {
  buildCorridorSlug,
} from "@/lib/saved-rail";
import { resolveCorridorFromSlug } from "@/lib/queries/crowding";
import {
  absoluteUrl,
  buildRouteRedirectTarget,
  buildSocialMetadata,
  serializeJsonLd,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const header = await getRouteHeaderBySlug(slug);
  if (!header) {
    return { title: "Route Not Found" };
  }

  const title = `${header.originName} to ${header.destName} Trains: Timetable, Delays & Reliability`;
  const description = `Punctuality, average delay, cancellation rate, Delay Repay eligibility, and live timetable from ${header.originName} to ${header.destName}.`;

  const canonical = `/route/${header.slug}`;

  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical },
    ...buildSocialMetadata({ title, description, url: canonical, type: "article" }),
  };
}

async function RouteProfileBodySection({
  slug,
  window,
  rawDate,
  rawFilter,
}: {
  slug: string;
  window: TimeWindow;
  rawDate?: string;
  rawFilter?: string;
}) {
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
  const editorialParagraphs = buildRouteEditorial(profile, window);
  const coverageNote = formatArchiveCoverageNote(window, archiveCoverage);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--text-muted)]">
        <div className="flex flex-wrap items-center gap-2">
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
          {summary.commonClasses.length > 0 ? (
            <>
              <span>·</span>
              <span className="flex flex-wrap items-center gap-1.5">
                <span>Trains:</span>
                {summary.commonClasses.map((cls, idx) => (
                  <span key={cls}>
                    <Link
                      href={`/train-class/${trainClassToSlug(cls)}`}
                      className="font-medium text-[var(--text-primary)] hover:underline"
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

        <div className="flex flex-wrap items-center gap-2">
          {reverseRouteSlug ? (
            <Link
              href={`/route/${reverseRouteSlug}?window=${window}${rawDate ? `&date=${encodeURIComponent(scheduleDate)}` : ""}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              Reverse direction
            </Link>
          ) : null}
          {coverageNote ? (
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              {coverageNote}
            </p>
          ) : null}
        </div>
      </div>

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
          subtext={
            [
              summary.avgScheduledDurationMin != null &&
              summary.avgScheduledDurationMin !== summary.avgDurationMin
                ? `Sched ${formatDuration(summary.avgScheduledDurationMin)}`
                : null,
              summary.avgCarriages
                ? `${summary.avgCarriages} carriages${summary.avgSeats ? ` · ${summary.avgSeats} seats` : ""}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Train formation data pending"
          }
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
                className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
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
          preservedParams={{ window, filter: rawFilter }}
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
          initialFilter={rawFilter}
        />
      </section>

      {/* Delay Repay Action Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-6">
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
          className="inline-flex shrink-0 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-subtle)]"
        >
          Claim with {primaryOperator.shortName} →
        </a>
      </section>

      <AdSlot id="route-mid" placement="mid" />

      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-6">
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
        <section className="border-t border-[var(--border-subtle)] pt-6">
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
    </div>
  );
}

export default async function RouteProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ window?: string; date?: string; filter?: string }>;
}) {
  const [{ slug }, { window: rawWindow, date: rawDate, filter: rawFilter }] =
    await Promise.all([params, searchParams]);
  const window = parseTimeWindow(rawWindow);
  const header = await getRouteHeaderBySlug(slug);
  if (!header) {
    const fallback = resolveCorridorFromSlug(slug);
    if (fallback) {
      const fallbackSlug = buildCorridorSlug(
        fallback.from.name,
        fallback.to.name,
      );
      permanentRedirect(
        buildRouteRedirectTarget(fallbackSlug, {
          window: rawWindow,
          date: rawDate,
        }),
      );
    }
    notFound();
  }

  const originCode = header.originCrs ?? header.originTiploc;
  const destCode = header.destCrs ?? header.destTiploc;
  const corridorSlug = !header.isCircular
    ? buildCorridorSlug(header.originName, header.destName)
    : null;
  if (corridorSlug) {
    permanentRedirect(
      buildRouteRedirectTarget(corridorSlug, {
        window: rawWindow,
        date: rawDate,
      }),
    );
  }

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
        name: `${header.originName} to ${header.destName}`,
        item: absoluteUrl(`/route/${header.slug}`),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      {!header.isCircular ? (
        <RecordVisit
          item={{
            kind: "journey",
            fromCode: originCode,
            fromName: header.originName,
            toCode: destCode,
            toName: header.destName,
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <Link href="/" className="hover:text-[var(--text-primary)]">
              Home
            </Link>
            <span>/</span>
            <Link
              href={`/station/${encodeURIComponent(originCode)}`}
              className="crs-plate hover:border-[var(--train-border)]"
            >
              {originCode}
            </Link>
            <span>→</span>
            <Link
              href={`/station/${encodeURIComponent(destCode)}`}
              className="crs-plate hover:border-[var(--train-border)]"
            >
              {destCode}
            </Link>
          </div>

          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            <Link
              href={`/station/${encodeURIComponent(originCode)}`}
              className="hover:opacity-75"
            >
              {header.originName}
            </Link>{" "}
            →{" "}
            <Link
              href={`/station/${encodeURIComponent(destCode)}`}
              className="hover:opacity-75"
            >
              {header.destName}
            </Link>
          </h1>

          {header.isCircular ? (
            <span className="inline-block rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]">
              Circular route
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {corridorSlug ? (
            <Link
              href={`/crowding/${corridorSlug}`}
              className="inline-flex min-h-10 items-center rounded-[3px] bg-[var(--train-ink)] px-3.5 py-1.5 text-xs font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85 sm:min-h-8"
            >
              Live crowding →
            </Link>
          ) : null}
          {!header.isCircular ? (
            <PinButton
              item={{
                kind: "journey",
                fromCode: originCode,
                fromName: header.originName,
                toCode: destCode,
                toName: header.destName,
              }}
            />
          ) : null}
          <WindowTabs
            basePath={`/route/${header.slug}`}
            current={window}
            preservedParams={{ date: rawDate, filter: rawFilter }}
          />
        </div>
      </div>

      <Suspense
        key={`${slug}:${window}:${rawDate ?? ""}`}
        fallback={<RouteProfileBodySkeleton />}
      >
        <RouteProfileBodySection
          slug={slug}
          window={window}
          rawDate={rawDate}
          rawFilter={rawFilter}
        />
      </Suspense>

      <TechnicalDetails
        title="Route location identifiers"
        items={[
          { label: "Origin TIPLOC", value: header.originTiploc, mono: true },
          { label: "Destination TIPLOC", value: header.destTiploc, mono: true },
          { label: "Origin CRS", value: header.originCrs ?? "-", mono: true },
          { label: "Destination CRS", value: header.destCrs ?? "-", mono: true },
        ]}
      />
    </div>
  );
}
