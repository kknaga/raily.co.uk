"use client";

import { useMemo, useRef, useState } from "react";
import type {
  CorridorHistoryResult,
  SegmentStopCrowding,
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import {
  CarriageMatrixView,
  type CarriageMatrixColumn,
} from "./CarriageMatrixView";
import { TrainGlyph } from "./CrowdingGlyphs";
import { formatMinutesHm } from "./HourlyCrowdingScrubber";
import { RouteStopSpine } from "./RouteStopSpine";
import { StationCrowdingPanel } from "./StationCrowdingPanel";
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
  const [layout, setLayout] = useState<"matrix" | "rows">("matrix");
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

  const items: CarriageMatrixColumn[] = useMemo(() => {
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
          coaches: b.coaches,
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
        coaches: d.coaches,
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
      coaches: m.coaches,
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

  const hasPerCarriage = useMemo(
    () => items.some((i) => i.coaches.length > 0),
    [items],
  );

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

  const headline = data.headline;

  return (
    <div className="space-y-9">
      {/* Answer-First Top Strip (lean summary insights + commute-shift tip) */}
      {headline && data.totalSamples > 0 ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {headline.busiestSlotLabel !== "-" ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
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
                  {headline.commuteShift.altLabel}: {headline.commuteShift.altPct}% (
                  {headline.commuteShift.deltaPct}%)
                </p>
              ) : null}
            </div>
          ) : null}

          {headline.quietestCoach ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Quietest coach
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                Coach {headline.quietestCoach.coachNumber}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  ({headline.quietestCoach.avgPct}%)
                </span>
              </p>
            </div>
          ) : null}

          {headline.busiestStop ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Peak stop
              </p>
              <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {headline.busiestStop.stationName}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  ({headline.busiestStop.avgPct}%)
                </span>
              </p>
            </div>
          ) : null}

          {headline.biggestDrop ? (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Empties at
              </p>
              <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {headline.biggestDrop.toName}{" "}
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  ({headline.biggestDrop.deltaPct}%)
                </span>
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Carriage & Train Crowding Over Time (Day | Week | Year + Matrix | Rows) */}
      <section aria-label="Carriage crowding over time" className="space-y-3">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrainGlyph className="h-3.5 w-6 shrink-0 text-[var(--text-primary)]" />
            <h2 className="font-serif text-base font-semibold tracking-tight text-[var(--text-primary)]">
              Carriage crowding over time
            </h2>
            {data.totalSamples > 0 ? (
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                · {data.totalSamples.toLocaleString()} runs
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {hasPerCarriage ? (
              <div
                role="group"
                aria-label="Chart layout"
                className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
              >
                {(
                  [
                    { id: "matrix", label: "Matrix" },
                    { id: "rows", label: "Rows" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLayout(m.id)}
                    aria-pressed={layout === m.id}
                    className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      layout === m.id
                        ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            ) : null}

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
        </div>

        {/* Inline filters + scrubbed readout */}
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

        <CarriageMatrixView
          items={items}
          selectedSlot={activeItem?.slot ?? null}
          onSelectSlot={(slot) => setSelection({ view, slot })}
          layout={layout}
          stepMinutes={30}
          ariaLabel={`Train crowding ${view} chart`}
        />
      </section>

      {/* Distinct Spatial Route Spine (Crowding along the line from start to finish) */}
      {historicalStops.length > 1 ? (
        <section
          aria-label="Crowding along the line"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8"
        >
          <h2 className="font-serif text-base font-semibold tracking-tight text-[var(--text-primary)]">
            Crowding along the line
          </h2>
          <RouteStopSpine stops={historicalStops} defaultScope="all" />
        </section>
      ) : null}

      {/* Station line charts (Origin & Destination aligned side-by-side) */}
      {hasOriginStation || hasDestStation ? (
        <section
          aria-label="Station crowding trends"
          className="grid items-stretch gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2"
        >
          {hasOriginStation ? (
            <StationCrowdingPanel
              initialSnapshot={originSnap}
              initialDetail={initialOriginDetail}
              code={data.from.code}
              name={data.from.name}
              focusMinuteOfDay={originSnap.atTrainMinuteOfDay}
              compact
            />
          ) : null}
          {hasDestStation ? (
            <StationCrowdingPanel
              initialSnapshot={destSnap}
              initialDetail={initialDestDetail}
              code={data.to.code}
              name={data.to.name}
              focusMinuteOfDay={destSnap.atTrainMinuteOfDay}
              compact
            />
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
