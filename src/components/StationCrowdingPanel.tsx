"use client";

import { useMemo, useRef, useState } from "react";
import type {
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import { StationGlyph } from "./CrowdingGlyphs";
import {
  formatMinutesHm,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";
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

function buildBarsFromSnapshot(snap: StationCrowdingSnapshot): CrowdingTimeBar[] {
  if (snap.quarterHourCurve.length > 0) {
    return snap.quarterHourCurve.map((q) => ({
      slot: q.slot15m,
      minuteOfDay: q.minuteOfDay,
      label: q.label,
      avgPct: q.pct,
    }));
  }
  return snap.hourlyCurve.map((h) => ({
    slot: h.hour,
    minuteOfDay: h.hour * 60,
    label: h.label,
    avgPct: h.pct,
  }));
}

export function StationCrowdingPanel({
  initialSnapshot,
  initialDetail = null,
  code,
  name,
  focusMinuteOfDay = null,
}: {
  initialSnapshot: StationCrowdingSnapshot;
  initialDetail?: StationCrowdingDetailResult | null;
  code: string;
  name: string;
  focusMinuteOfDay?: number | null;
}) {
  const [detail, setDetail] = useState<StationCrowdingDetailResult | null>(
    initialDetail,
  );
  const [view, setView] = useState<CrowdingChartView>("day");
  const [dow, setDow] = useState<string>("all");
  const [timeBand, setTimeBand] = useState<string>("all");
  const [year, setYear] = useState<string>("all");
  const [loading, setLoading] = useState(false);
  const [selection, setSelection] = useState<{
    view: CrowdingChartView;
    slot: number | null;
  }>({ view: "day", slot: null });
  const reqSeqRef = useRef(0);

  async function refreshDetail(
    nextDow: string,
    nextTimeBand: string,
    nextYear: string,
  ) {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        code,
        dow: nextDow,
        timeBand: nextTimeBand,
        month: nextYear,
      });
      const res = await fetch(`/api/commute/station-crowding?${sp.toString()}`);
      if (res.ok && seq === reqSeqRef.current) {
        const json = (await res.json()) as StationCrowdingDetailResult;
        setDetail(json);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

  const stepMinutes: 15 | 30 | 60 =
    detail?.stepMinutes ?? initialSnapshot.stepMinutes;

  const availableYears = useMemo(
    () => extractAvailableYears(detail?.availableMonths ?? []),
    [detail?.availableMonths],
  );

  const items: CrowdingTimeBar[] = useMemo(() => {
    if (view === "day") {
      if (detail && detail.byTimeOfDay.length > 0) {
        return detail.byTimeOfDay.map((b) => ({
          slot: b.slot,
          minuteOfDay: b.minuteOfDay,
          label: b.label,
          rangeLabel: `${b.label}–${formatMinutesHm(b.minuteOfDay + stepMinutes)}`,
          avgPct: b.avgPct,
          sampleCount: b.sampleCount,
        }));
      }
      if (!detail && year === "all" && dow === "all") {
        return buildBarsFromSnapshot(initialSnapshot).map((b) => ({
          ...b,
          rangeLabel: `${b.label}–${formatMinutesHm(b.minuteOfDay + stepMinutes)}`,
        }));
      }
      return [];
    }

    if (view === "week") {
      const rows = detail?.byDayOfWeek ?? [];
      const hasSamples = rows.some((d) => d.sampleCount > 0 || d.avgPct > 0);
      if (!hasSamples) return [];
      return rows.map((d) => ({
        slot: d.dow,
        minuteOfDay: d.dow * 60,
        label: d.label,
        rangeLabel: d.label,
        tickLabel: d.label,
        avgPct: d.avgPct,
        sampleCount: d.sampleCount,
      }));
    }

    // view === "year"
    const months = detail?.byMonth ?? [];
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
  }, [detail, dow, initialSnapshot, stepMinutes, view, year]);

  // Derive active slot cleanly without calling setState in an effect
  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    if (selection.view === view && selection.slot != null) {
      const match = items.find((i) => i.slot === selection.slot);
      if (match) return match;
    }
    if (view === "day" && focusMinuteOfDay != null) {
      return items.reduce((best, cur) =>
        Math.abs(cur.minuteOfDay - focusMinuteOfDay) <
        Math.abs(best.minuteOfDay - focusMinuteOfDay)
          ? cur
          : best,
      );
    }
    return items.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      items[0],
    );
  }, [focusMinuteOfDay, items, selection, view]);

  const livePct = detail?.livePct ?? initialSnapshot.livePct;

  function handleViewChange(nextView: CrowdingChartView) {
    setView(nextView);
    if (!detail) {
      void refreshDetail(dow, timeBand, year);
    }
  }

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="space-y-2">
        {/* Row 1: Station identity glyph + name + live % | Day / Week / Year switch */}
        <div className="flex min-h-7 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <StationGlyph className="h-3.5 w-4 shrink-0 text-[var(--text-primary)]" />
            <h3 className="min-w-0 truncate text-sm font-medium text-[var(--text-primary)]">
              {name}
            </h3>
            {livePct != null ? (
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                · {livePct}% live
              </span>
            ) : null}
          </div>

          <div
            role="group"
            aria-label={`${name} timescale`}
            className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {CHART_VIEW_OPTIONS.map((opt) => {
              const active = view === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleViewChange(opt.id)}
                  aria-pressed={active}
                  className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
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

        {/* Row 2: Live scrubbed readout | inline view filters (nothing hidden) */}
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
                aria-label={`${name} day of week`}
                value={dow}
                onChange={(e) => {
                  const next = e.target.value;
                  setDow(next);
                  void refreshDetail(next, timeBand, year);
                }}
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
                aria-label={`${name} time of day`}
                value={timeBand}
                onChange={(e) => {
                  const next = e.target.value;
                  setTimeBand(next);
                  void refreshDetail(dow, next, year);
                }}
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
                aria-label={`${name} year`}
                value={year}
                onChange={(e) => {
                  const next = e.target.value;
                  setYear(next);
                  void refreshDetail(dow, timeBand, next);
                }}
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
      </div>

      <StationAreaChart
        items={items}
        selectedSlot={activeItem?.slot ?? null}
        onSelectSlot={(slot) => setSelection({ view, slot })}
        ariaLabel={`${name} station ${view} crowding`}
      />
    </div>
  );
}
