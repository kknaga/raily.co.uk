import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import {
  CollapsibleJourneyFinder,
  JourneyFinderForm,
} from "@/components/HomeFinderHero";
import { JourneyServicesExplorer, type JourneyFilter } from "@/components/JourneyServicesExplorer";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { JourneyResultsSkeleton } from "@/components/PageSkeletons";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { formatDuration } from "@/lib/format";
import { getJourneyLookup } from "@/lib/queries/journey";
import { parseTimeWindow, type TimeWindow } from "@/lib/queries/leaderboards";
import { parseDateParam } from "@/lib/rail/cadence";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import { resolveStationFromQuery } from "@/lib/rail/stations";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
  }>;
}): Promise<Metadata> {
  const { from, to } = await searchParams;
  const fromSt = from ? resolveStationFromQuery(from) : null;
  const toSt = to ? resolveStationFromQuery(to) : null;

  if (fromSt && toSt) {
    const title = `${fromSt.name} to ${toSt.name} Timetable & Delay Repay`;
    const description = `Direct and through-train timetable, arrival delays, punctuality, and Delay Repay eligibility from ${fromSt.name} to ${toSt.name}.`;
    const url = `/journey?from=${encodeURIComponent(fromSt.crs ?? fromSt.tiploc)}&to=${encodeURIComponent(toSt.crs ?? toSt.tiploc)}`;
    return {
      title,
      description,
      robots: { index: false, follow: true },
      alternates: { canonical: "/journey" },
      ...buildSocialMetadata({ title, description, url }),
    };
  }

  const title = "Journey Lookup & Delay Repay";
  const description =
    "Direct trains between any two Great Britain stations with arrival delays, formations, and Delay Repay thresholds.";
  return {
    title,
    description,
    robots: { index: false, follow: true },
    alternates: { canonical: "/journey" },
    ...buildSocialMetadata({ title, description, url: "/journey" }),
  };
}

function parseJourneyFilter(raw?: string): JourneyFilter | undefined {
  if (
    raw === "upcoming" ||
    raw === "previous" ||
    raw === "all" ||
    raw === "claimable" ||
    raw === "delayed15" ||
    raw === "cancelled"
  ) {
    return raw;
  }
  return undefined;
}

function buildJourneyHref(params: {
  from: string;
  to: string;
  date?: string | null;
  window?: TimeWindow;
  dr?: boolean;
  filter?: JourneyFilter;
  toc?: string;
}) {
  const sp = new URLSearchParams();
  sp.set("from", params.from);
  sp.set("to", params.to);
  if (params.date) sp.set("date", params.date);
  if (params.window) sp.set("window", params.window);
  if (params.dr) sp.set("dr", "1");
  if (params.filter) sp.set("filter", params.filter);
  if (params.toc && params.toc !== "ALL") sp.set("toc", params.toc);
  return `/journey?${sp.toString()}`;
}

const DEFAULT_EXAMPLES = [
  { href: "/crowding/london-paddington-to-reading", label: "London Paddington → Reading" },
  { href: "/crowding/london-euston-to-manchester-piccadilly", label: "London Euston → Manchester Piccadilly" },
  { href: "/crowding/london-kings-cross-to-york", label: "London King's Cross → York" },
  { href: "/crowding/edinburgh-to-glasgow-queen-street", label: "Edinburgh Waverley → Glasgow Queen Street" },
];

async function JourneyResultsSection({
  rawFrom,
  rawTo,
  validDate,
  isWindowMode,
  window,
  drOnly,
  initialFilter,
  initialOperator,
}: {
  rawFrom: string;
  rawTo: string;
  validDate: string | null;
  isWindowMode: boolean;
  window: TimeWindow;
  drOnly: boolean;
  initialFilter?: JourneyFilter;
  initialOperator?: string;
}) {
  const lookup = await getJourneyLookup({
    fromQuery: rawFrom,
    toQuery: rawTo,
    date: validDate ?? undefined,
    window: isWindowMode ? window : undefined,
    mode: isWindowMode ? "window" : "day",
  });

  if (
    !lookup ||
    lookup.from.code.toUpperCase() === lookup.to.code.toUpperCase()
  ) {
    return (
      <section className="border-t border-[var(--border-subtle)] py-6 text-sm">
        <p className="font-medium text-[var(--text-primary)]">
          No direct services recorded for this selection.
        </p>
      </section>
    );
  }

  const isFutureDayLookup =
    lookup.mode === "day" &&
    lookup.date != null &&
    lookup.date > lookup.todayUk;

  return (
    <div className="space-y-8">
      <section
        aria-label="Journey summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <MetricCard
          label="On time (PPM)"
          value={`${lookup.summary.ppmPct.toFixed(1)}%`}
          tone={lookup.summary.ppmPct >= 85 ? "good" : "default"}
          barPct={lookup.summary.ppmPct}
          subtext={`${lookup.summary.onTime3mPct.toFixed(1)}% within 3m · ${lookup.summary.evaluatedRuns.toLocaleString("en-GB")} runs`}
        />
        <MetricCard
          label="Mean arrival delay"
          value={`${lookup.summary.avgDelayMin.toFixed(1)} min`}
          tone={lookup.summary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext={`Max +${lookup.summary.maxDelayMin}m · Cancelled ${lookup.summary.cancelRatePct.toFixed(1)}%`}
        />
        <MetricCard
          label="Delay Repay eligible"
          value={`${lookup.summary.drEligiblePct.toFixed(1)}%`}
          tone={lookup.summary.drEligiblePct >= 10 ? "warn" : "default"}
          barPct={lookup.summary.drEligiblePct}
          subtext={`${lookup.summary.drEligibleRuns} qualifying · 15+:${lookup.summary.dr15Runs} · 30+:${lookup.summary.dr30Runs} · 60+:${lookup.summary.dr60Runs}`}
        />
        <MetricCard
          label="Duration"
          value={formatDuration(lookup.summary.avgDurationMin)}
          subtext={
            lookup.summary.avgScheduledDurationMin != null
              ? `Sched. ${formatDuration(lookup.summary.avgScheduledDurationMin)} · ${lookup.summary.totalRuns} trains`
              : `${lookup.summary.totalRuns} trains`
          }
        />
      </section>

      <AdSlot id="journey-mid" placement="mid" />

      {lookup.services.length > 0 ? (
        <section className="space-y-4">
          <h2 className="font-serif text-lg font-semibold tracking-tight">
            Direct Services ({lookup.services.length})
          </h2>
          <JourneyServicesExplorer
            key={`${lookup.mode}-${lookup.date ?? lookup.window}`}
            services={lookup.services}
            fromCode={lookup.from.code}
            fromName={lookup.from.name}
            toCode={lookup.to.code}
            toName={lookup.to.name}
            initialFilter={initialFilter ?? (drOnly ? "claimable" : undefined)}
            initialOperator={initialOperator}
            syncToUrl
            mode={lookup.mode}
            selectedDate={lookup.date}
            todayUk={lookup.todayUk}
            nowIso={lookup.nowIso}
            cadence={lookup.cadence}
          />
        </section>
      ) : isFutureDayLookup ? (
        <section className="border-t border-[var(--border-subtle)] py-6 text-sm">
          <p className="font-medium text-[var(--text-primary)]">
            No advance timetable published for {lookup.date}.
          </p>
        </section>
      ) : (
        <section className="border-t border-[var(--border-subtle)] py-6 text-sm">
          <p className="font-medium text-[var(--text-primary)]">
            No direct services recorded for this selection.
          </p>
        </section>
      )}

      {lookup.operators.length > 0 ? (
        <section
          aria-label="Operator compensation links"
          className="grid gap-3 border-t border-[var(--border-subtle)] pt-6 sm:grid-cols-2"
        >
          {lookup.operators.map((opSummary) => (
            <div
              key={opSummary.operator.code}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <OperatorLogo tocCode={opSummary.operator.code} size="sm" />
                <div className="min-w-0">
                  <Link
                    href={`/operator/${opSummary.operator.code}`}
                    className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:underline"
                  >
                    {opSummary.operator.name}
                  </Link>
                  <p className="text-xs text-[var(--text-muted)]">
                    {opSummary.operator.compensationScheme} (
                    {opSummary.operator.delayRepayMin}m+) ·{" "}
                    {opSummary.drEligibleRuns}/{opSummary.evaluatedRuns} eligible
                  </p>
                </div>
              </div>
              <a
                href={opSummary.operator.claimUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center rounded-[3px] border border-[var(--border-control)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--train-border)] hover:bg-[var(--bg-subtle)]"
              >
                Claim →
              </a>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

export default async function JourneyPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    date?: string;
    window?: string;
    dr?: string;
    filter?: string;
    toc?: string;
  }>;
}) {
  const [
    {
      from: rawFrom = "",
      to: rawTo = "",
      date: rawDate = "",
      window: rawWindow,
      dr: rawDr,
      filter: rawFilter,
      toc: rawToc,
    },
    cityId,
  ] = await Promise.all([searchParams, getServerSiteCityId()]);

  const activeCity = getSiteCityById(cityId);
  const validDate = parseDateParam(rawDate);
  const isWindowMode = Boolean(rawWindow) && !validDate;
  const window = parseTimeWindow(rawWindow);
  const drOnly = rawDr === "1" || rawDr === "true";
  const initialFilter = parseJourneyFilter(rawFilter);
  const initialOperator = rawToc?.trim().toUpperCase() || "ALL";
  const fromPre = rawFrom.trim() ? resolveStationFromQuery(rawFrom) : null;
  const toPre = rawTo.trim() ? resolveStationFromQuery(rawTo) : null;

  const fromCode = fromPre ? (fromPre.crs ?? fromPre.tiploc) : null;
  const toCode = toPre ? (toPre.crs ?? toPre.tiploc) : null;
  const isSameStation = Boolean(
    fromCode && toCode && fromCode.toUpperCase() === toCode.toUpperCase(),
  );
  const hasDistinctResolvedPair = Boolean(fromPre && toPre && !isSameStation);
  const hasRawPair = Boolean(rawFrom.trim() && rawTo.trim());
  const todayUk = getTodayUkDateStr();
  const effectiveDate = validDate ?? todayUk;

  const finderProps = {
    heading: "Timetable & Delay Repay Lookup",
    subtitle: "",
    initialFrom: fromPre
      ? {
          code: fromPre.crs ?? fromPre.tiploc,
          name: fromPre.name,
          crs: fromPre.crs,
        }
      : null,
    initialTo: toPre
      ? {
          code: toPre.crs ?? toPre.tiploc,
          name: toPre.name,
          crs: toPre.crs,
        }
      : null,
    initialDate: !isWindowMode ? (validDate ?? rawDate) : rawDate,
    initialDelayRepayOnly: drOnly,
  };

  const corridorExamples = activeCity?.quickCorridors?.length
    ? activeCity.quickCorridors.map((c) => ({
        href: `/crowding/${c.slug}`,
        label: c.label,
      }))
    : DEFAULT_EXAMPLES;

  const corridorSlug =
    hasDistinctResolvedPair && fromPre && toPre
      ? buildCorridorSlug(fromPre.name, toPre.name)
      : null;

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      {hasDistinctResolvedPair ? (
        <CollapsibleJourneyFinder
          key={`${fromCode}:${toCode}:${!isWindowMode ? (validDate ?? rawDate) : rawDate}:${drOnly ? "1" : "0"}`}
          {...finderProps}
        />
      ) : (
        <JourneyFinderForm
          key={`${rawFrom}:${rawTo}:${!isWindowMode ? (validDate ?? rawDate) : rawDate}:${drOnly ? "1" : "0"}`}
          variant="compact"
          {...finderProps}
        />
      )}

      {!hasRawPair || isSameStation ? (
        <section className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            {isSameStation
              ? "Select two different stations"
              : "Direct journey lookup"}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--text-muted)]">
              {activeCity ? `${activeCity.label} corridors:` : "Live corridors:"}
            </span>
            {corridorExamples.map((ex) => (
              <Link
                key={ex.href}
                href={ex.href}
                className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
              >
                {ex.label}
              </Link>
            ))}
          </div>
        </section>
      ) : hasDistinctResolvedPair && fromPre && toPre && fromCode && toCode ? (
        <>
          <RecordVisit
            item={{
              kind: "journey",
              fromCode,
              fromName: fromPre.name,
              toCode,
              toName: toPre.name,
            }}
          />

          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
            <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
              <Link
                href={`/station/${encodeURIComponent(fromCode)}`}
                className="hover:opacity-75"
              >
                {fromPre.name}
              </Link>{" "}
              →{" "}
              <Link
                href={`/station/${encodeURIComponent(toCode)}`}
                className="hover:opacity-75"
              >
                {toPre.name}
              </Link>
            </h1>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {corridorSlug ? (
                <Link
                  href={`/crowding/${corridorSlug}`}
                  className="inline-flex min-h-10 items-center rounded-[3px] bg-[var(--train-ink)] px-3 py-1.5 text-xs font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85 sm:min-h-8"
                >
                  Live crowding →
                </Link>
              ) : null}

              <Link
                href={buildJourneyHref({
                  from: toCode,
                  to: fromCode,
                  date: !isWindowMode ? effectiveDate : undefined,
                  window: isWindowMode ? window : undefined,
                  dr: drOnly,
                  filter: initialFilter,
                  toc: initialOperator !== "ALL" ? initialOperator : undefined,
                })}
                aria-label="Reverse direction"
                title="Reverse direction"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </Link>

              <PinButton
                item={{
                  kind: "journey",
                  fromCode,
                  fromName: fromPre.name,
                  toCode,
                  toName: toPre.name,
                }}
              />
            </div>
          </div>

          {!isWindowMode ? (
            <TimetableDateBar
              basePath="/journey"
              selectedDate={effectiveDate}
              todayUk={todayUk}
              preservedParams={{
                from: fromCode,
                to: toCode,
                dr: drOnly ? "1" : undefined,
                filter: initialFilter,
                toc: initialOperator !== "ALL" ? initialOperator : undefined,
              }}
            />
          ) : null}

          <Suspense
            key={`${rawFrom}:${rawTo}:${isWindowMode ? window : effectiveDate}:${drOnly ? "1" : "0"}`}
            fallback={<JourneyResultsSkeleton />}
          >
            <JourneyResultsSection
              rawFrom={rawFrom}
              rawTo={rawTo}
              validDate={validDate ?? null}
              isWindowMode={isWindowMode}
              window={window}
              drOnly={drOnly}
              initialFilter={initialFilter}
              initialOperator={initialOperator}
            />
          </Suspense>
        </>
      ) : (
        <Suspense
          key={`${rawFrom}:${rawTo}:${isWindowMode ? window : effectiveDate}:${drOnly ? "1" : "0"}`}
          fallback={<JourneyResultsSkeleton />}
        >
          <JourneyResultsSection
            rawFrom={rawFrom}
            rawTo={rawTo}
            validDate={validDate ?? null}
            isWindowMode={isWindowMode}
            window={window}
            drOnly={drOnly}
            initialFilter={initialFilter}
            initialOperator={initialOperator}
          />
        </Suspense>
      )}
    </div>
  );
}
