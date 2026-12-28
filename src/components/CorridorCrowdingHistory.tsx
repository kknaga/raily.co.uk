"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";
import type {
  CorridorHistoryResult,
  SegmentStopCrowding,
} from "@/lib/queries/crowding";
import { replaceUrlParams } from "@/lib/url-state";
import {
  HourlyCrowdingScrubber,
  formatMinutesHm,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";
import { RouteStopSpine } from "./RouteStopSpine";
import { SaveTripButton } from "./SaveTripButton";
import { StationAreaChart } from "./StationAreaChart";
import {
  CHART_VIEW_OPTIONS,
  DOW_FILTER_OPTIONS,
  INLINE_SELECT_CLASS,
  TIME_BAND_FILTER_OPTIONS,
  type CrowdingChartView,
  extractAvailableYears,
  formatMonthTickLabel,
  formatYearMonthLabel,
} from "./crowdingChartHelpers";

type TripRankTab = "busiest" | "quietest" | "schedule";

export function CorridorCrowdingHistory({
  initialData,
  initialView = "day",
  initialTripTab = "busiest",
}: {
  initialData: CorridorHistoryResult;
  initialView?: CrowdingChartView;
  initialTripTab?: TripRankTab;
}) {
  const [data, setData] = useState(initialData);
  const [view, setView] = useState<CrowdingChartView>(initialView);
  const [tripTab, setTripTab] = useState<TripRankTab>(initialTripTab);
  const [dow, setDow] = useState(initialData.filters.dow);
  const [timeBand, setTimeBand] = useState(initialData.filters.timeBand);
  const [year, setYear] = useState(initialData.filters.month);
  const [loading, setLoading] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [failedFilter, setFailedFilter] = useState<{
    dow: string;
    timeBand: string;
    year: string;
  } | null>(null);
  const [selection, setSelection] = useState<{
    view: CrowdingChartView;
    slot: number | null;
  }>({ view: "day", slot: null });
  const reqSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
    };
  }, []);

  async function applyFilters(
    nextDow: string,
    nextTimeBand: string,
    nextYear: string,
  ) {
    fetchAbortRef.current?.abort();
    const ac = new AbortController();
    fetchAbortRef.current = ac;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setFilterError(null);
    setFailedFilter(null);
    try {
      const sp = new URLSearchParams({
        from: data.from.code,
        to: data.to.code,
        dow: nextDow,
        timeBand: nextTimeBand,
        month: nextYear,
      });
      const res = await fetch(`/api/commute/crowding/history?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setFilterError("Could not update route history.");
        setFailedFilter({ dow: nextDow, timeBand: nextTimeBand, year: nextYear });
        return;
      }
      const json = (await res.json()) as CorridorHistoryResult;
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      setData(json);
      setDow(nextDow);
      setTimeBand(nextTimeBand);
      setYear(nextYear);
      trackEvent("crowding_filter_change", {
        corridor: `${data.from.code}:${data.to.code}`,
        dow: nextDow,
        time_band: nextTimeBand,
        month: nextYear,
      });
      replaceUrlParams({
        dow: nextDow !== "all" ? nextDow : null,
        timeBand: nextTimeBand !== "all" ? nextTimeBand : null,
        year: nextYear !== "all" ? nextYear : null,
        month: null,
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setFilterError("Could not update route history.");
        setFailedFilter({ dow: nextDow, timeBand: nextTimeBand, year: nextYear });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        if (fetchAbortRef.current === ac) fetchAbortRef.current = null;
        setLoading(false);
      }
    }
  }

  const availableYears = useMemo(
    () => extractAvailableYears(data.availableMonths),
    [data.availableMonths],
  );

  // Purely aggregate route-level bars (NO carriage breakdown here)
  const items: CrowdingTimeBar[] = useMemo(() => {
    if (view === "day") {
      return data.byTimeOfDay.map((b) => {
        const minuteOfDay = b.slot30m * 30;
        return {
          slot: b.slot30m,
          minuteOfDay,
          label: b.label,
          rangeLabel: `${b.label}–${formatMinutesHm(minuteOfDay + 30)}`,
          avgPct: b.avgPct,
          sampleCount: b.sampleCount,
        };
      });
    }

    if (view === "week") {
      const hasSamples = data.byDayOfWeek.some((d) => d.sampleCount > 0);
      if (!hasSamples) return [];
      return data.byDayOfWeek.map((d) => ({
        slot: d.dow,
        minuteOfDay: d.dow * 60,
        label: d.label,
        rangeLabel: d.label,
        tickLabel: d.label,
        avgPct: d.avgPct,
        sampleCount: d.sampleCount,
      }));
    }

    const months = data.byMonth;
    if (months.length === 0) return [];
    const distinctYears = new Set(months.map((m) => m.yearMonth.slice(0, 4)));
    const singleYear = distinctYears.size <= 1;
    return months.map((m, idx) => ({
      slot: idx,
      minuteOfDay: idx * 60,
      label: formatYearMonthLabel(m.yearMonth, false),
      rangeLabel: formatYearMonthLabel(m.yearMonth, false),
      tickLabel: formatMonthTickLabel(m.yearMonth, idx, months.length, singleYear),
      avgPct: m.avgPct,
      sampleCount: m.sampleCount,
    }));
  }, [data.byDayOfWeek, data.byMonth, data.byTimeOfDay, view]);

  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    if (selection.view === view && selection.slot != null) {
      const match = items.find((i) => i.slot === selection.slot);
      if (match) return match;
    }
    return items.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      items[0],
    );
  }, [items, selection, view]);

  const historicalStops: SegmentStopCrowding[] = useMemo(() => {
    if (!data.byStation || data.byStation.length <= 1) return [];
    const origIdx = data.byStation.findIndex((s) => s.isOrigin);
    const destIdx = data.byStation.findIndex((s) => s.isDest);
    return data.byStation.map((s, idx) => ({
      stopSeq: s.stopSeq,
      tiploc: s.tiploc,
      crs: s.crs,
      stationName: s.stationName,
      scheduledTime: null,
      actualTime: null,
      isCancelled: false,
      loadingPct: null,
      typicalPct: s.avgPct,
      coaches: [],
      typicalCoaches: [],
      isTrainOrigin: idx === 0,
      isTrainDest: idx === data.byStation.length - 1,
      isOrigin: s.isOrigin,
      isDest: s.isDest,
      isLatestLive: false,
      inUserSegment:
        origIdx >= 0 && destIdx >= origIdx
          ? idx >= origIdx && idx <= destIdx
          : true,
    }));
  }, [data.byStation]);

  const rankedTrips = useMemo(() => {
    const list = data.trips ?? [];
    if (tripTab === "busiest") {
      return [...list].sort((a, b) => b.avgPct - a.avgPct).slice(0, 10);
    }
    if (tripTab === "quietest") {
      return [...list].sort((a, b) => a.avgPct - b.avgPct).slice(0, 10);
    }
    return list;
  }, [data.trips, tripTab]);

  const headline = data.headline;

  return (
    <div className="space-y-8">
      {/* 4 Aggregate Route Headline Cards (no per-carriage stats) */}
      {headline && data.totalSamples > 0 ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {headline.busiestSlotLabel !== "-" ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Busiest time
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {headline.busiestSlotLabel}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  ({headline.busiestPct}%)
                </span>
              </p>
              {headline.commuteShift ? (
                <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                  {headline.commuteShift.altLabel}:{" "}
                  {headline.commuteShift.altPct}% ({headline.commuteShift.deltaPct}%)
                </p>
              ) : null}
            </div>
          ) : null}

          {headline.quietestSlotLabel ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Quietest daytime
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--crowd-quiet)]">
                {headline.quietestSlotLabel}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  ({headline.quietestPct}%)
                </span>
              </p>
            </div>
          ) : null}

          {headline.busiestDay && headline.quietestDay ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Busiest vs quietest day
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {headline.busiestDay.label} {headline.busiestDay.avgPct}%
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Quietest: {headline.quietestDay.label}{" "}
                {headline.quietestDay.avgPct}%
              </p>
            </div>
          ) : null}

          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Crowded trips (≥70%)
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {data.busyRatePct != null ? `${data.busyRatePct}%` : "-"}
              {data.overallAvgPct != null ? (
                <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                  · {data.overallAvgPct}% avg
                </span>
              ) : null}
            </p>
          </div>
        </div>
      ) : null}

      {/* 1-click Weekday Pills + Year/Timeband Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[var(--border-subtle)] py-3">
        <div
          role="group"
          aria-label="Filter route crowding by day of week"
          className="flex flex-wrap items-center gap-1"
        >
          {DOW_FILTER_OPTIONS.map((o) => {
            const active = dow === o.value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => void applyFilters(o.value, timeBand, year)}
                aria-pressed={active}
                className={`cursor-pointer rounded-[2px] border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                  active
                    ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {view !== "day" ? (
            <select
              aria-label="Filter route crowding by time of day"
              value={timeBand}
              onChange={(e) => void applyFilters(dow, e.target.value, year)}
              className={INLINE_SELECT_CLASS}
            >
              {TIME_BAND_FILTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : null}

          {availableYears.length > 0 ? (
            <select
              aria-label="Filter route crowding by year"
              value={year}
              onChange={(e) => void applyFilters(dow, timeBand, e.target.value)}
              className={INLINE_SELECT_CLASS}
            >
              <option value="all">All years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      {/* Aggregate Route Crowding Chart (Day | Week | Year) */}
      {filterError ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]"
        >
          <span>{filterError}</span>
          {failedFilter ? (
            <button
              type="button"
              onClick={() =>
                void applyFilters(
                  failedFilter.dow,
                  failedFilter.timeBand,
                  failedFilter.year,
                )
              }
              className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      <section aria-label="Route crowding across trips" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Crowding across trips
            </h2>
            <p
              aria-live="polite"
              className={`font-mono text-xs tabular-nums text-[var(--text-primary)] transition-opacity ${
                loading ? "opacity-50" : "opacity-100"
              }`}
            >
              {activeItem ? (
                <>
                  <span className="text-[var(--text-muted)]">
                    {activeItem.rangeLabel ?? activeItem.label}
                  </span>
                  {" · "}
                  <span className="font-semibold">{activeItem.avgPct}%</span>
                  {activeItem.sampleCount ? (
                    <span className="text-[var(--text-muted)]">
                      {" "}
                      ({activeItem.sampleCount.toLocaleString("en-GB")} runs)
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-[var(--text-muted)]">No readings</span>
              )}
            </p>
          </div>

          <div
            role="group"
            aria-label="Route crowding timescale"
            className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {CHART_VIEW_OPTIONS.map((opt) => {
              const active = view === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setView(opt.id);
                    trackEvent("crowding_filter_change", {
                      corridor: `${data.from.code}:${data.to.code}`,
                      view: opt.id,
                    });
                    replaceUrlParams({ view: opt.id !== "day" ? opt.id : null });
                  }}
                  aria-pressed={active}
                  className={`cursor-pointer rounded-[2px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {view === "year" ? (
          <StationAreaChart
            items={items}
            selectedSlot={activeItem?.slot ?? null}
            onSelectSlot={(slot) => setSelection({ view, slot })}
            ariaLabel="Route monthly crowding"
          />
        ) : (
          <HourlyCrowdingScrubber
            hideHeader
            items={items}
            stepMinutes={30}
            selectedSlot={activeItem?.slot ?? null}
            onSelectSlot={(slot) => setSelection({ view, slot })}
            ariaLabel={`Route crowding by ${view}`}
          />
        )}
      </section>

      {/* Busiest & Quietest Trips on this Route (1 number per trip, links to trip carriages) */}
      {(data.trips?.length ?? 0) > 0 ? (
        <section
          aria-label="Busiest and quietest trips on this route"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Trips on this route
            </h2>
            <div
              role="group"
              aria-label="Sort trips"
              className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
            >
              {(
                [
                  { id: "busiest", label: "Busiest" },
                  { id: "quietest", label: "Quietest" },
                  { id: "schedule", label: "All times" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTripTab(t.id);
                    replaceUrlParams({
                      trips: t.id !== "busiest" ? t.id : null,
                    });
                  }}
                  aria-pressed={tripTab === t.id}
                  className={`cursor-pointer rounded-[2px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                    tripTab === t.id
                      ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {rankedTrips.map((t) => {
              const targetId = t.latestRid ?? t.uid;
              const tripHref = `/train/${encodeURIComponent(
                targetId,
              )}?from=${encodeURIComponent(data.from.code)}&to=${encodeURIComponent(
                data.to.code,
              )}&tab=history`;
              return (
                <div
                  key={`${t.uid}-${t.depTimeHm}`}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Link
                      href={tripHref}
                      className="font-mono text-sm font-semibold tabular-nums text-[var(--rail-blue)] hover:underline"
                    >
                      {t.depTimeHm}
                    </Link>
                    <span className="text-[var(--text-muted)]">
                      {t.operatorShortName}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {t.sampleCount} runs
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {t.avgPct}%
                    </span>
                    <SaveTripButton
                      compact
                      trip={{
                        uid: t.uid,
                        depTimeHm: t.depTimeHm,
                        fromCode: data.from.code,
                        fromName: data.from.name,
                        toCode: data.to.code,
                        toName: data.to.name,
                        tocCode: t.tocCode,
                        operatorShortName: t.operatorShortName,
                      }}
                    />
                    <Link
                      href={tripHref}
                      className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
                    >
                      Carriages →
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Aggregate Stop-by-Stop Crowding (NO carriages) */}
      {historicalStops.length > 1 ? (
        <section
          aria-label="Aggregate crowding along the route"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-6"
        >
          <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
            Crowding along the route
          </h2>
          <RouteStopSpine
            stops={historicalStops}
            defaultScope="all"
            showCarriages={false}
          />
        </section>
      ) : null}

      {/* Station Links (station metrics live on station pages) */}
      <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-5 text-xs">
        <Link
          href={`/station/${encodeURIComponent(data.from.code)}`}
          className="font-medium text-[var(--text-primary)] hover:underline"
        >
          {data.from.name} station crowding →
        </Link>
        <Link
          href={`/station/${encodeURIComponent(data.to.code)}`}
          className="font-medium text-[var(--text-primary)] hover:underline"
        >
          {data.to.name} station crowding →
        </Link>
      </div>
    </div>
  );
}
