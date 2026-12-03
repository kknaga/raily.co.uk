import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, ArrowRight } from "lucide-react";
import { AdSlot } from "@/components/AdSlot";
import {
  CollapsibleJourneyFinder,
  JourneyFinderForm,
} from "@/components/HomeFinderHero";
import { JourneyServicesExplorer } from "@/components/JourneyServicesExplorer";
import { MetricCard } from "@/components/MetricCard";
import { OperatorLogo } from "@/components/OperatorLogo";
import { TimetableDateBar } from "@/components/TimetableDateBar";
import { formatArchiveCoverageNote } from "@/components/WindowTabs";
import { formatDuration } from "@/lib/format";
import { getJourneyLookup } from "@/lib/queries/journey";
import {
  getArchiveCoverage,
  parseTimeWindow,
  type TimeWindow,
} from "@/lib/queries/leaderboards";
import { formatUkDateShort, parseDateParam } from "@/lib/rail/cadence";
import { buildSocialMetadata } from "@/lib/seo";
import { resolveStationFromQuery } from "@/lib/rail/stations";

export const dynamic = "force-dynamic";

const WINDOWS: Array<{ id: TimeWindow; label: string }> = [
  { id: "24h", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
];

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
    const title = `${fromSt.name} to ${toSt.name} Train Times, Delays & Delay Repay`;
    const description = `Check direct trains, cadence, arrival delays, punctuality, and Delay Repay compensation eligibility from ${fromSt.name} to ${toSt.name}.`;
    const url = `/journey?from=${encodeURIComponent(fromSt.crs ?? fromSt.tiploc)}&to=${encodeURIComponent(toSt.crs ?? toSt.tiploc)}`;
    return {
      title,
      description,
      robots: { index: false, follow: true },
      alternates: { canonical: "/journey" },
      ...buildSocialMetadata({ title, description, url }),
    };
  }

  const title = "Check a UK Rail Journey & Delay Repay";
  const description =
    "Search any UK station-to-station journey for recent train delays, punctuality, cancellations, and Delay Repay eligibility.";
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
    window?: string;
    dr?: string;
  }>;
}) {
  const {
    from: rawFrom = "",
    to: rawTo = "",
    date: rawDate = "",
    window: rawWindow,
    dr: rawDr,
  } = await searchParams;

  const validDate = parseDateParam(rawDate);
  const isWindowMode = Boolean(rawWindow) && !validDate;
  const window = parseTimeWindow(rawWindow);
  const drOnly = rawDr === "1" || rawDr === "true";
  const fromPre = rawFrom.trim() ? resolveStationFromQuery(rawFrom) : null;
  const toPre = rawTo.trim() ? resolveStationFromQuery(rawTo) : null;

  const [lookup, archiveCoverage] =
    rawFrom.trim() && rawTo.trim()
      ? await Promise.all([
          getJourneyLookup({
            fromQuery: rawFrom,
            toQuery: rawTo,
            date: validDate ?? undefined,
            window: isWindowMode ? window : undefined,
            mode: isWindowMode ? "window" : "day",
          }),
          getArchiveCoverage(),
        ])
      : [null, null];
  const archiveCoverageNote = formatArchiveCoverageNote(window, archiveCoverage);

  const isSameStation =
    lookup != null &&
    lookup.from.code.toUpperCase() === lookup.to.code.toUpperCase();

  const finderProps = {
    heading: "Journey & Delay Repay Lookup",
    subtitle:
      "Check recent direct trains between any two Great Britain stations—including intermediate stops on longer services.",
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
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:space-y-10 sm:px-6 sm:py-12">
      {lookup && !isSameStation ? (
        <CollapsibleJourneyFinder {...finderProps} />
      ) : (
        <JourneyFinderForm variant="compact" {...finderProps} />
      )}

      {!lookup || isSameStation ? (
        <section className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:p-8">
          <div className="max-w-2xl space-y-3">
            <h1 className="font-serif text-3xl font-semibold tracking-tight sm:text-4xl">
              {isSameStation
                ? "Select two different stations"
                : "Find trains and check Delay Repay"}
            </h1>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              {isSameStation
                ? "Your departure and destination resolved to the same station. Choose a different destination above to view direct services."
                : "Enter your departure and arrival stations above (and optionally your travel date) to inspect recent direct trains, exact arrival delays, and operator Delay Repay thresholds."}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2 text-xs">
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
          </div>
        </section>
      ) : (
        <>
          {/* Header & Controls */}
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <Link href="/" className="hover:text-[var(--text-primary)]">
                  Home
                </Link>
                <span>/</span>
                <span>Journey Checker</span>
                <span>/</span>
                <Link
                  href={`/station/${encodeURIComponent(lookup.from.code)}`}
                  className="crs-plate hover:border-[var(--rail-blue)]"
                >
                  {lookup.from.crs ?? lookup.from.tiploc}
                </Link>
                <span>→</span>
                <Link
                  href={`/station/${encodeURIComponent(lookup.to.code)}`}
                  className="crs-plate hover:border-[var(--rail-blue)]"
                >
                  {lookup.to.crs ?? lookup.to.tiploc}
                </Link>
              </div>

              <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-4xl">
                <Link
                  href={`/station/${encodeURIComponent(lookup.from.code)}`}
                  className="hover:text-[var(--rail-blue)]"
                >
                  {lookup.from.name}
                </Link>{" "}
                →{" "}
                <Link
                  href={`/station/${encodeURIComponent(lookup.to.code)}`}
                  className="hover:text-[var(--rail-blue)]"
                >
                  {lookup.to.name}
                </Link>
              </h1>

              <p className="text-sm text-[var(--text-muted)]">
                Direct services calling at {lookup.from.name} and{" "}
                {lookup.to.name}
                {lookup.mode === "day" && lookup.date
                  ? ` on ${formatUkDateShort(lookup.date, lookup.todayUk)} (${lookup.date})`
                  : ` over the last ${lookup.window}`}
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={buildJourneyHref({
                  from: lookup.to.code,
                  to: lookup.from.code,
                  date: lookup.mode === "day" ? lookup.date : undefined,
                  window: lookup.mode === "window" ? lookup.window : undefined,
                  dr: drOnly,
                })}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                Reverse direction
              </Link>

              {lookup.exactRouteSlug ? (
                <Link
                  href={`/route/${lookup.exactRouteSlug}?window=${lookup.window}${lookup.mode === "day" && lookup.date ? `&date=${encodeURIComponent(lookup.date)}` : ""}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--rail-blue)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
                >
                  <span>Full route profile</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}

              {lookup.mode === "day" ? (
                <div className="flex flex-wrap items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs">
                  <span className="text-[var(--text-muted)]">History:</span>
                  {WINDOWS.filter((w) => w.id !== "24h").map((w) => (
                    <Link
                      key={w.id}
                      rel="nofollow"
                      href={buildJourneyHref({
                        from: lookup.from.code,
                        to: lookup.to.code,
                        window: w.id,
                        dr: drOnly,
                      })}
                      className="rounded-[2px] px-2 py-1 font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      {w.label}
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-start gap-1.5 sm:items-end">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      rel="nofollow"
                      href={buildJourneyHref({
                        from: lookup.from.code,
                        to: lookup.to.code,
                        date: lookup.todayUk,
                        dr: drOnly,
                      })}
                      className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--rail-blue)]/40 bg-[var(--rail-blue-tint)] px-3 py-1 text-xs font-semibold text-[var(--rail-blue)] transition-colors hover:border-[var(--rail-blue)] sm:min-h-8"
                    >
                      Today&apos;s timetable
                    </Link>
                    <nav
                      aria-label="Time window"
                      className="no-scrollbar inline-flex max-w-full overflow-x-auto rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
                    >
                      {WINDOWS.map((w) => {
                        const active = w.id === lookup.window;
                        return (
                          <Link
                            key={w.id}
                            rel="nofollow"
                            href={buildJourneyHref({
                              from: lookup.from.code,
                              to: lookup.to.code,
                              window: w.id,
                              dr: drOnly,
                            })}
                            aria-current={active ? "page" : undefined}
                            className={
                              active
                                ? "inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] bg-[var(--rail-blue)] px-2.5 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-7 sm:px-3 sm:py-1"
                                : "inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[2px] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:min-h-7 sm:px-3 sm:py-1"
                            }
                          >
                            {w.label}
                          </Link>
                        );
                      })}
                    </nav>
                  </div>
                  {archiveCoverageNote ? (
                    <p className="font-mono text-[11px] text-[var(--text-muted)]">
                      {archiveCoverageNote}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </div>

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
              modeLabel={
                lookup.scheduleSource === "planned"
                  ? "Advance direct timetable (NWR Schedule)"
                  : "Single-day direct timetable"
              }
            />
          ) : null}

          {/* KPIs */}
          <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <MetricCard
              label="PPM Punctuality"
              value={`${lookup.summary.ppmPct.toFixed(1)}%`}
              tone={lookup.summary.ppmPct >= 85 ? "good" : "default"}
              barPct={lookup.summary.ppmPct}
              subtext={`${lookup.summary.onTime3mPct.toFixed(1)}% within 3m · ${lookup.summary.evaluatedRuns.toLocaleString()} concluded`}
            />
            <MetricCard
              label="Average Arrival Delay"
              value={`${lookup.summary.avgDelayMin.toFixed(1)} min`}
              tone={lookup.summary.avgDelayMin >= 5 ? "warn" : "default"}
              subtext={`Worst: +${lookup.summary.maxDelayMin}m · Cancelled: ${lookup.summary.cancelRatePct.toFixed(1)}% (${lookup.summary.cancelledRuns} full)`}
            />
            <MetricCard
              label="Delay Repay Eligible"
              value={`${lookup.summary.drEligiblePct.toFixed(1)}%`}
              tone={lookup.summary.drEligiblePct >= 10 ? "warn" : "default"}
              barPct={lookup.summary.drEligiblePct}
              subtext={`${lookup.summary.drEligibleRuns} qualifying · 15+:${lookup.summary.dr15Runs} · 30+:${lookup.summary.dr30Runs} · 60+:${lookup.summary.dr60Runs}${lookup.summary.cancelledRuns > 0 ? ` · Canc:${lookup.summary.cancelledRuns}` : ""}${lookup.summary.partCancelledRuns > 0 ? ` · Part:${lookup.summary.partCancelledRuns}` : ""}`}
            />
            <MetricCard
              label="Typical Journey Time"
              value={formatDuration(lookup.summary.avgDurationMin)}
              subtext={
                lookup.summary.avgScheduledDurationMin != null
                  ? `Scheduled ${formatDuration(lookup.summary.avgScheduledDurationMin)} · ${lookup.summary.totalRuns} direct trains`
                  : `${lookup.summary.totalRuns} direct trains matched`
              }
            />
          </section>

          {/* Operator Delay Repay Claim Strip */}
          {lookup.operators.length > 0 ? (
            <section className="space-y-3">
              <h2 className="editorial-kicker">
                Delay Repay Claim Rules by Operator
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {lookup.operators.map((opSummary) => (
                  <div
                    key={opSummary.operator.code}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--rail-blue)] bg-[var(--bg-surface)] p-4 sm:p-5"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <OperatorLogo
                        tocCode={opSummary.operator.code}
                        size="md"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <Link
                          href={`/operator/${opSummary.operator.code}`}
                          className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:underline"
                        >
                          {opSummary.operator.name}
                        </Link>
                        <p className="text-xs text-[var(--text-muted)]">
                          {opSummary.operator.compensationScheme} ·{" "}
                          {opSummary.drEligibleRuns} of{" "}
                          {opSummary.evaluatedRuns} concluded trains eligible
                        </p>
                      </div>
                    </div>
                    <a
                      href={opSummary.operator.claimUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center rounded-[3px] bg-[var(--rail-blue)] px-4 py-2 text-xs font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
                    >
                      Claim with {opSummary.operator.shortName} →
                    </a>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <AdSlot id="journey-mid" placement="mid" />

          {/* Direct Services Table or Helpful Empty State */}
          {lookup.services.length > 0 ? (
            <section className="space-y-4">
              <h2 className="font-serif text-xl font-semibold tracking-tight">
                Direct Services ({lookup.services.length})
              </h2>
              <JourneyServicesExplorer
                key={`${lookup.mode}-${lookup.date ?? lookup.window}`}
                services={lookup.services}
                fromName={lookup.from.name}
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
            <section className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-sm">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Advance timetable not yet published for {lookup.date}
              </h2>
              <p className="mt-1.5 text-[var(--text-muted)]">
                Live Darwin schedules cover today and near-term departures as they activate. Multi-week advance timetables will populate automatically once the nightly Network Rail schedule feed lands. Meanwhile you can{" "}
                <Link
                  href={buildJourneyHref({
                    from: lookup.from.code,
                    to: lookup.to.code,
                    date: lookup.todayUk,
                    dr: drOnly,
                  })}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  view today&apos;s departures
                </Link>{" "}
                or{" "}
                <Link
                  href={buildJourneyHref({
                    from: lookup.from.code,
                    to: lookup.to.code,
                    window: "7d",
                    dr: drOnly,
                  })}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  inspect the last 7 days
                </Link>
                .
              </p>
            </section>
          ) : (
            <section className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-sm">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                No direct services found for this selection
              </h2>
              <p className="mt-1.5 text-[var(--text-muted)]">
                Try switching to{" "}
                <Link
                  href={buildJourneyHref({
                    from: lookup.from.code,
                    to: lookup.to.code,
                    date: lookup.todayUk,
                    dr: drOnly,
                  })}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  today&apos;s timetable
                </Link>
                , expanding to{" "}
                <Link
                  href={buildJourneyHref({
                    from: lookup.from.code,
                    to: lookup.to.code,
                    window: "30d",
                    dr: drOnly,
                  })}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  30 days
                </Link>
                , or checking individual station departures at{" "}
                <Link
                  href={`/station/${encodeURIComponent(lookup.from.code)}`}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  {lookup.from.name}
                </Link>{" "}
                and{" "}
                <Link
                  href={`/station/${encodeURIComponent(lookup.to.code)}`}
                  className="font-medium text-[var(--rail-blue)] hover:underline"
                >
                  {lookup.to.name}
                </Link>
                .
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
