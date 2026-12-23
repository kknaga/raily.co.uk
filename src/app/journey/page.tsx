import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import {
  CollapsibleJourneyFinder,
  JourneyFinderForm,
} from "@/components/HomeFinderHero";
import { CorridorLivePicker } from "@/components/CorridorLivePicker";
import { JourneyServicesExplorer } from "@/components/JourneyServicesExplorer";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { PinButton } from "@/components/PinButton";
import { RecordVisit } from "@/components/RecordVisit";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { formatDuration } from "@/lib/format";
import {
  getCorridorLiveOnlyTrips,
  resolveLiveTripsBatch,
} from "@/lib/queries/live-trips";
import { getJourneyLookup } from "@/lib/queries/journey";
import { parseTimeWindow, type TimeWindow } from "@/lib/queries/leaderboards";
import { parseDateParam } from "@/lib/rail/cadence";
import { resolveStationFromQuery } from "@/lib/rail/stations";
import {
  filterTripsForCorridor,
  parseTripsCookie,
  TRIPS_COOKIE_NAME,
} from "@/lib/saved-rail";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    date?: string;
    window?: string;
    dr?: string;
  }>;
}): Promise<Metadata> {
  const { from, to, date, window, dr } = await searchParams;
  const fromSt = from ? resolveStationFromQuery(from) : null;
  const toSt = to ? resolveStationFromQuery(to) : null;
  const hasQueryParams = Boolean(from || to || date || window || dr);

  if (fromSt && toSt) {
    const title = `${fromSt.name} to ${toSt.name} Train Crowding & Departures`;
    const description = `Live per-carriage crowding, coach fill percentages, historical crowding, and departures from ${fromSt.name} to ${toSt.name}.`;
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
    ...(hasQueryParams ? { robots: { index: false, follow: true } } : {}),
    alternates: { canonical: "/journey" },
    ...buildSocialMetadata({ title, description, url: "/journey" }),
  };
}

function buildJourneyHref(params: {
  from: string;
  to: string;
  date?: string | null;
  window?: TimeWindow;
  dr?: boolean;
}) {
  const sp = new URLSearchParams();
  sp.set("from", params.from);
  sp.set("to", params.to);
  if (params.date) sp.set("date", params.date);
  if (params.window) sp.set("window", params.window);
  if (params.dr) sp.set("dr", "1");
  return `/journey?${sp.toString()}`;
}

export default async function JourneyPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    date?: string;
    at?: string;
    window?: string;
    dr?: string;
  }>;
}) {
  const [
    {
      from: rawFrom = "",
      to: rawTo = "",
      date: rawDate = "",
      at: rawAt = "",
      window: rawWindow,
      dr: rawDr,
    },
    cookieStore,
  ] = await Promise.all([searchParams, cookies()]);

  const validDate = parseDateParam(rawDate);
  const isWindowMode = Boolean(rawWindow) && !validDate;
  const window = parseTimeWindow(rawWindow);
  const drOnly = rawDr === "1" || rawDr === "true";
  const fromPre = rawFrom.trim() ? resolveStationFromQuery(rawFrom) : null;
  const toPre = rawTo.trim() ? resolveStationFromQuery(rawTo) : null;
  const preFromCode = fromPre ? (fromPre.crs ?? fromPre.tiploc) : rawFrom.trim();
  const preToCode = toPre ? (toPre.crs ?? toPre.tiploc) : rawTo.trim();
  const routeSpecs =
    preFromCode && preToCode
      ? filterTripsForCorridor(
          parseTripsCookie(cookieStore.get(TRIPS_COOKIE_NAME)?.value),
          preFromCode,
          preToCode,
        )
      : [];

  const [lookup, liveCrowding, initialPinnedTrips] =
    rawFrom.trim() && rawTo.trim()
      ? await Promise.all([
          getJourneyLookup({
            fromQuery: rawFrom,
            toQuery: rawTo,
            date: validDate ?? undefined,
            window: isWindowMode ? window : undefined,
            mode: isWindowMode ? "window" : "day",
          }),
          getCorridorLiveOnlyTrips({
            fromQuery: rawFrom,
            toQuery: rawTo,
            date: validDate ?? undefined,
            atTime: rawAt.trim() || null,
            windowMode: "block",
          }),
          routeSpecs.length > 0
            ? resolveLiveTripsBatch(routeSpecs)
            : Promise.resolve([]),
        ])
      : [null, null, []];

  const isSameStation =
    lookup != null &&
    lookup.from.code.toUpperCase() === lookup.to.code.toUpperCase();

  const finderProps = {
    heading: "Journey Lookup",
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
    initialDate: lookup?.mode === "day" ? (lookup.date ?? "") : rawDate,
    initialDelayRepayOnly: drOnly,
  };

  const isFutureDayLookup =
    lookup != null &&
    lookup.mode === "day" &&
    lookup.date != null &&
    lookup.date > lookup.todayUk;

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-10">
      {lookup && !isSameStation ? (
        <CollapsibleJourneyFinder {...finderProps} />
      ) : (
        <JourneyFinderForm variant="compact" {...finderProps} />
      )}

      {!lookup || isSameStation ? (
        <section className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6">
          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            {isSameStation
              ? "Select two different stations"
              : "Direct journey lookup"}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[var(--text-muted)]">Examples:</span>
            {[
              { from: "PAD", to: "RDG", label: "London Paddington → Reading" },
              { from: "EUS", to: "MAN", label: "London Euston → Manchester Piccadilly" },
              { from: "KGX", to: "YRK", label: "London King's Cross → York" },
              { from: "EDB", to: "GLQ", label: "Edinburgh Waverley → Glasgow Queen Street" },
            ].map((ex) => (
              <Link
                key={`${ex.from}-${ex.to}`}
                href={`/journey?from=${ex.from}&to=${ex.to}`}
                className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
              >
                {ex.label}
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <>
          <RecordVisit
            item={{
              kind: "journey",
              fromCode: lookup.from.code,
              fromName: lookup.from.name,
              toCode: lookup.to.code,
              toName: lookup.to.name,
            }}
          />

          {/* Clean Header & Controls */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
            <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
              <Link
                href={`/station/${encodeURIComponent(lookup.from.code)}`}
                className="hover:opacity-75"
              >
                {lookup.from.name}
              </Link>{" "}
              →{" "}
              <Link
                href={`/station/${encodeURIComponent(lookup.to.code)}`}
                className="hover:opacity-75"
              >
                {lookup.to.name}
              </Link>
            </h1>

            <div className="flex shrink-0 items-center gap-1.5">
              <Link
                href={buildJourneyHref({
                  from: lookup.to.code,
                  to: lookup.from.code,
                  date: lookup.mode === "day" ? lookup.date : undefined,
                  window: lookup.mode === "window" ? lookup.window : undefined,
                  dr: drOnly,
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
                  fromCode: lookup.from.code,
                  fromName: lookup.from.name,
                  toCode: lookup.to.code,
                  toName: lookup.to.name,
                }}
              />
            </div>
          </div>

          {/* Live Trips & Carriage View */}
          {liveCrowding ? (
            <CorridorLivePicker
              key={`${liveCrowding.from.code}:${liveCrowding.to.code}`}
              initialCorridor={liveCrowding}
              initialPinnedTrips={initialPinnedTrips}
              initialDate={validDate ?? null}
              initialAtTime={rawAt.trim() || null}
            />
          ) : null}

          <AdSlot id="journey-mid" placement="mid" />

          {/* Progressive Disclosure: Full Timetable, Punctuality & Delay Repay */}
          <details className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-[var(--text-primary)] select-none hover:bg-[var(--bg-subtle)]/40 sm:px-6 [&::-webkit-details-marker]:hidden">
              <span>
                Full Timetable, Punctuality &amp; Delay Repay ({lookup.services.length} trains · {lookup.summary.ppmPct.toFixed(1)}% PPM)
              </span>
              <span className="text-xs font-medium text-[var(--rail-blue)]">
                Show ▾
              </span>
            </summary>

            <div className="space-y-6 border-t border-[var(--border-subtle)] p-4 sm:p-6">
              {lookup.mode === "day" && lookup.date ? (
                <TimetableDateBar
                  basePath="/journey"
                  selectedDate={lookup.date}
                  todayUk={lookup.todayUk}
                  preservedParams={{
                    from: lookup.from.code,
                    to: lookup.to.code,
                    dr: drOnly ? "1" : undefined,
                  }}
                />
              ) : null}

              {/* KPI Strip */}
              <section
                aria-label="Journey summary"
                className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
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

              {lookup.services.length > 0 ? (
                <section className="space-y-4">
                  <h2 className="font-serif text-xl font-semibold tracking-tight">
                    Direct Services ({lookup.services.length})
                  </h2>
                  <JourneyServicesExplorer
                    key={`${lookup.mode}-${lookup.date ?? lookup.window}`}
                    services={lookup.services}
                    fromCode={lookup.from.code}
                    fromName={lookup.from.name}
                    toCode={lookup.to.code}
                    toName={lookup.to.name}
                    initialFilter={drOnly ? "claimable" : "all"}
                    mode={lookup.mode}
                    selectedDate={lookup.date}
                    todayUk={lookup.todayUk}
                    nowIso={lookup.nowIso}
                    cadence={lookup.cadence}
                  />
                </section>
              ) : isFutureDayLookup ? (
                <section className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-6 text-sm">
                  <p className="font-medium text-[var(--text-primary)]">
                    No advance timetable published for {lookup.date}.
                  </p>
                </section>
              ) : (
                <section className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-6 text-sm">
                  <p className="font-medium text-[var(--text-primary)]">
                    No direct services recorded for this selection.
                  </p>
                </section>
              )}

              {/* Compact Operator Claim Links */}
              {lookup.operators.length > 0 ? (
                <section
                  aria-label="Operator compensation links"
                  className="grid gap-3 sm:grid-cols-2"
                >
                  {lookup.operators.map((opSummary) => (
                    <div
                      key={opSummary.operator.code}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-3.5"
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
                            {opSummary.operator.compensationScheme} ({opSummary.operator.delayRepayMin}m+) ·{" "}
                            {opSummary.drEligibleRuns}/{opSummary.evaluatedRuns} eligible
                          </p>
                        </div>
                      </div>
                      <a
                        href={opSummary.operator.claimUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center rounded-[3px] border border-[var(--border-control)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--rail-blue)] hover:text-[var(--rail-blue)]"
                      >
                        Claim →
                      </a>
                    </div>
                  ))}
                </section>
              ) : null}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
