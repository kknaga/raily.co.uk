"use client";

import { useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type {
  CorridorHistoryResult,
  SegmentStopCrowding,
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import { TrainSilhouette } from "./CarriageStrip";
import { TrainGlyph } from "./CrowdingGlyphs";
import {
  formatMinutesHm,
  HourlyCrowdingScrubber,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";
import { StationCrowdingPanel } from "./StationCrowdingPanel";
import { TrainStopProgression } from "./TrainStopProgression";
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

export function CorridorCrowdingHistory({
  initialData,
  liveOriginStation,
  liveDestStation,
  initialOriginDetail = null,
  initialDestDetail = null,
}: {
  initialData: CorridorHistoryResult;
  liveOriginStation?: StationCrowdingSnapshot;
  liveDestStation?: StationCrowdingSnapshot;
  initialOriginDetail?: StationCrowdingDetailResult | null;
  initialDestDetail?: StationCrowdingDetailResult | null;
}) {
  const [data, setData] = useState(initialData);
  const [view, setView] = useState<CrowdingChartView>("day");
  const [dow, setDow] = useState(initialData.filters.dow);
  const [timeBand, setTimeBand] = useState(initialData.filters.timeBand);
  const [year, setYear] = useState(initialData.filters.month);
  const [loading, setLoading] = useState(false);
  const [selection, setSelection] = useState<{
    view: CrowdingChartView;
    slot: number | null;
  }>({ view: "day", slot: null });
  const reqSeqRef = useRef(0);

  async function applyFilters(
    nextDow: string,
    nextTimeBand: string,
    nextYear: string,
  ) {
    const seq = ++reqSeqRef.current;
    setDow(nextDow);
    setTimeBand(nextTimeBand);
    setYear(nextYear);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: data.from.code,
        to: data.to.code,
        dow: nextDow,
        timeBand: nextTimeBand,
        month: nextYear,
      });
      const res = await fetch(`/api/commute/crowding/history?${sp.toString()}`);
      if (res.ok && seq === reqSeqRef.current) {
        const json = (await res.json()) as CorridorHistoryResult;
        setData(json);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

  const availableYears = useMemo(
    () => extractAvailableYears(data.availableMonths),
    [data.availableMonths],
  );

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

  // Linked per-carriage breakdown for the active Day slot / Week day / Year month
  const activeCoaches = useMemo(() => {
    if (!activeItem) return data.carriages;
    if (view === "day") {
      const match = data.byTimeOfDay.find((b) => b.slot30m === activeItem.slot);
      return match?.coaches.length ? match.coaches : data.carriages;
    }
    if (view === "week") {
      const match = data.byDayOfWeek.find((d) => d.dow === activeItem.slot);
      return match?.coaches.length ? match.coaches : data.carriages;
    }
    const match = data.byMonth[activeItem.slot];
    return match?.coaches.length ? match.coaches : data.carriages;
  }, [activeItem, data.byDayOfWeek, data.byMonth, data.byTimeOfDay, data.carriages, view]);

  const originSnap = liveOriginStation ?? data.originStation;
  const destSnap = liveDestStation ?? data.destStation;
  const hasOriginStation =
    (initialOriginDetail?.byTimeOfDay.length ?? 0) > 0 ||
    originSnap.quarterHourCurve.length > 0 ||
    originSnap.hourlyCurve.length > 0;
  const hasDestStation =
    (initialDestDetail?.byTimeOfDay.length ?? 0) > 0 ||
    destSnap.quarterHourCurve.length > 0 ||
    destSnap.hourlyCurve.length > 0;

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
      typicalCoaches: s.coaches.map((c) => ({
        coachNumber: c.coachNumber,
        loadingPct: c.avgPct,
      })),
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

  return (
    <section
      aria-label="Typical train and station crowding"
      className="space-y-8 border-t border-[var(--border-subtle)] pt-8"
    >
      {/* Unified switchable Train Crowding chart (Day | Week | Year) */}
      <div className="space-y-3">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainGlyph className="h-3.5 w-6 shrink-0 text-[var(--text-primary)]" />
            <h2 className="font-serif text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Train crowding
            </h2>
            {data.totalSamples > 0 ? (
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                · {data.totalSamples.toLocaleString()} runs
              </span>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Train crowding timescale"
            className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {CHART_VIEW_OPTIONS.map((opt) => {
              const active = view === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setView(opt.id)}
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

        {/* Inline controls + live readout */}
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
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
              </>
            ) : (
              <span className="text-[var(--text-muted)]">No readings</span>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            {view !== "week" ? (
              <select
                aria-label="Filter train crowding by day of week"
                value={dow}
                onChange={(e) =>
                  void applyFilters(e.target.value, timeBand, year)
                }
                className={INLINE_SELECT_CLASS}
              >
                {DOW_FILTER_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : null}

            {view !== "day" ? (
              <select
                aria-label="Filter train crowding by time of day"
                value={timeBand}
                onChange={(e) =>
                  void applyFilters(dow, e.target.value, year)
                }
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
                aria-label="Filter train crowding by year"
                value={year}
                onChange={(e) =>
                  void applyFilters(dow, timeBand, e.target.value)
                }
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

        {items.length > 0 ? (
          <>
            <HourlyCrowdingScrubber
              hideHeader
              items={items}
              stepMinutes={30}
              selectedSlot={activeItem?.slot ?? null}
              onSelectSlot={(slot) => setSelection({ view, slot })}
              ariaLabel={`Train crowding ${view} chart`}
            />

            {(activeCoaches.length > 0 || activeItem != null) ? (
              <div className="pt-1">
                <TrainSilhouette
                  coaches={activeCoaches.map((c) => ({
                    coachNumber: c.coachNumber,
                    loadingPct: c.avgPct,
                  }))}
                  overallPct={activeItem?.avgPct ?? data.overallAvgPct}
                  carriageCount={activeCoaches.length || null}
                  isTypical
                />
              </div>
            ) : null}

            {historicalStops.length > 1 ? (
              <details className="group border-t border-[var(--border-subtle)] pt-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
                  <span>
                    Across all stations ({historicalStops.length} stops)
                  </span>
                  <ChevronDown
                    className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="pt-3">
                  <TrainStopProgression stops={historicalStops} defaultScope="all" />
                </div>
              </details>
            ) : null}
          </>
        ) : (
          <div className="flex h-28 items-center justify-center border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
            No historical train runs recorded for this filter.
          </div>
        )}
      </div>

      {/* Distinct Station Crowding area charts (aligned side by side) */}
      {(hasOriginStation || hasDestStation) ? (
        <div className="grid items-stretch gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
          {hasOriginStation ? (
            <StationCrowdingPanel
              initialSnapshot={originSnap}
              initialDetail={initialOriginDetail}
              code={data.from.code}
              name={data.from.name}
              focusMinuteOfDay={originSnap.atTrainMinuteOfDay}
            />
          ) : null}
          {hasDestStation ? (
            <StationCrowdingPanel
              initialSnapshot={destSnap}
              initialDetail={initialDestDetail}
              code={data.to.code}
              name={data.to.name}
              focusMinuteOfDay={destSnap.atTrainMinuteOfDay}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
