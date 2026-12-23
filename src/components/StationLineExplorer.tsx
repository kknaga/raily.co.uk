"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import { replaceUrlParams } from "@/lib/url-state";
import { StationGlyph } from "./CrowdingGlyphs";
import {
  formatMinutesHm,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";
import { StationAreaChart } from "./StationAreaChart";
import {
  DOW_FILTER_OPTIONS,
  INLINE_SELECT_CLASS,
  TIME_BAND_FILTER_OPTIONS,
  extractAvailableYears,
  formatMonthTickLabel,
  formatYearMonthLabel,
} from "./crowdingChartHelpers";

type StationViewMode = "day" | "week" | "year";
type WeekDisplayMode = "bars" | "overlay" | "panels";

const STATION_VIEW_OPTIONS: Array<{ id: StationViewMode; label: string }> = [
  { id: "day", label: "By time" },
  { id: "week", label: "By day" },
  { id: "year", label: "By month" },
];

const DOW_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

interface CurvePoint {
  slot: number;
  minuteOfDay: number;
  label: string;
  avgPct: number;
}

function buildFallbackDayPoints(snap: StationCrowdingSnapshot): CurvePoint[] {
  if (snap.quarterHourCurve.length > 0) {
    return snap.quarterHourCurve.map((q) => ({
      slot: q.slot15m,
      minuteOfDay: q.minuteOfDay,
      label: q.label,
      avgPct: q.pct,
    }));
  }
  return snap.hourlyCurve.map((h) => ({
    slot: h.hour * 4,
    minuteOfDay: h.hour * 60,
    label: h.label,
    avgPct: h.pct,
  }));
}

function pointsToSvgPath(points: CurvePoint[], slotList: number[]): {
  line: string;
  area: string;
  lastPct: number | null;
} {
  if (slotList.length === 0 || points.length === 0) {
    return { line: "", area: "", lastPct: null };
  }
  const bySlot = new Map(points.map((p) => [p.slot, p.avgPct]));
  const n = slotList.length;
  const coords: Array<{ x: number; y: number; pct: number }> = [];
  for (let i = 0; i < n; i++) {
    const pct = bySlot.get(slotList[i]);
    if (pct == null) continue;
    const clamped = Math.max(0, Math.min(100, pct));
    const x = n === 1 ? 200 : (i / (n - 1)) * 400;
    const y = 100 - clamped;
    coords.push({ x, y, pct: clamped });
  }
  if (coords.length === 0) return { line: "", area: "", lastPct: null };
  if (coords.length === 1) {
    const c = coords[0];
    return {
      line: `M 0,${c.y.toFixed(1)} L 400,${c.y.toFixed(1)}`,
      area: `M 0,100 L 0,${c.y.toFixed(1)} L 400,${c.y.toFixed(1)} L 400,100 Z`,
      lastPct: c.pct,
    };
  }
  const line = coords
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const area = `M ${coords[0].x.toFixed(1)},100 ${coords
    .map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ")} L ${coords[coords.length - 1].x.toFixed(1)},100 Z`;
  return { line, area, lastPct: coords[coords.length - 1].pct };
}

export function StationLineExplorer({
  initialSnapshot,
  initialDetail = null,
  code,
  name,
  focusMinuteOfDay = null,
  compact = false,
  syncToUrl = false,
  initialView = "day",
  initialWeekMode = "bars",
  initialDayDow = null,
  initialCompareDow = null,
  initialDow = "all",
  initialTimeBand = "all",
  initialYear = "all",
}: {
  initialSnapshot: StationCrowdingSnapshot;
  initialDetail?: StationCrowdingDetailResult | null;
  code: string;
  name: string;
  focusMinuteOfDay?: number | null;
  compact?: boolean;
  syncToUrl?: boolean;
  initialView?: StationViewMode;
  initialWeekMode?: WeekDisplayMode;
  initialDayDow?: number | null;
  initialCompareDow?: number | null;
  initialDow?: string;
  initialTimeBand?: string;
  initialYear?: string;
}) {
  const [detail, setDetail] = useState<StationCrowdingDetailResult | null>(
    initialDetail,
  );
  const [view, setView] = useState<StationViewMode>(initialView);
  const [weekMode, setWeekMode] = useState<WeekDisplayMode>(
    compact && initialWeekMode === "panels" ? "bars" : initialWeekMode,
  );

  const defaultTodayDow = initialDetail?.todayDow ?? 0;
  const resolvedInitialDayDow =
    initialDayDow != null && initialDayDow >= 0 && initialDayDow <= 6
      ? initialDayDow
      : defaultTodayDow;
  const [selectedDayDow, setSelectedDayDow] = useState<number>(
    resolvedInitialDayDow,
  );
  const [compareDow, setCompareDow] = useState<number | null>(
    initialCompareDow != null &&
      initialCompareDow >= 0 &&
      initialCompareDow <= 6 &&
      initialCompareDow !== resolvedInitialDayDow
      ? initialCompareDow
      : null,
  );

  const [dow, setDow] = useState<string>(initialDow || "all");
  const [timeBand, setTimeBand] = useState<string>(initialTimeBand || "all");
  const [year, setYear] = useState<string>(initialYear || "all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingRetry, setPendingRetry] = useState<{
    dow: string;
    timeBand: string;
    year: string;
  } | null>(null);
  const [scrubState, setScrubState] = useState<{
    view: StationViewMode;
    slot: number | null;
  }>({ view: initialView, slot: null });
  const [hoveredSlot, setHoveredSlot] = useState<{
    view: StationViewMode;
    slot: number;
  } | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const reqSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const todayDowNum = detail?.todayDow ?? defaultTodayDow;

  function syncUrl(next: {
    view?: StationViewMode;
    weekMode?: WeekDisplayMode;
    day?: number;
    cmp?: number | null;
    dow?: string;
    timeBand?: string;
    year?: string;
  }) {
    if (!syncToUrl) return;
    const v = next.view ?? view;
    const wm = next.weekMode ?? weekMode;
    const d = next.day !== undefined ? next.day : selectedDayDow;
    const c = next.cmp !== undefined ? next.cmp : compareDow;
    const dw = next.dow ?? dow;
    const tb = next.timeBand ?? timeBand;
    const yr = next.year ?? year;
    const usesDay = v === "day" || (v === "week" && wm === "overlay");
    replaceUrlParams({
      view: v !== "day" ? v : null,
      wm: v === "week" && wm !== "bars" ? wm : null,
      day: usesDay && d !== todayDowNum ? String(d) : null,
      cmp: v === "week" && wm === "overlay" && c != null ? String(c) : null,
      dow: v === "year" && dw !== "all" ? dw : null,
      timeBand: v === "year" && tb !== "all" ? tb : null,
      year: yr !== "all" ? yr : null,
    });
  }

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
    };
  }, []);

  async function refreshDetail(
    nextDow: string,
    nextTimeBand: string,
    nextYear: string,
  ) {
    fetchAbortRef.current?.abort();
    const ac = new AbortController();
    fetchAbortRef.current = ac;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    setPendingRetry(null);
    try {
      const sp = new URLSearchParams({
        code,
        dow: nextDow,
        timeBand: nextTimeBand,
        month: nextYear,
      });
      const res = await fetch(`/api/commute/station-crowding?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setError("Could not update station crowding.");
        setPendingRetry({ dow: nextDow, timeBand: nextTimeBand, year: nextYear });
        return;
      }
      const json = (await res.json()) as StationCrowdingDetailResult;
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      setDetail(json);
      setDow(nextDow);
      setTimeBand(nextTimeBand);
      setYear(nextYear);
      syncUrl({ dow: nextDow, timeBand: nextTimeBand, year: nextYear });
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setError("Could not update station crowding.");
        setPendingRetry({ dow: nextDow, timeBand: nextTimeBand, year: nextYear });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        if (fetchAbortRef.current === ac) fetchAbortRef.current = null;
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
  const dayCurves = useMemo(() => {
    if (detail?.byDayTimeCurves && detail.byDayTimeCurves.length === 7) {
      return detail.byDayTimeCurves;
    }
    const fallbackPts = buildFallbackDayPoints(initialSnapshot);
    return DOW_SHORT.map((lbl, idx) => ({
      dow: idx,
      label: lbl,
      points: fallbackPts,
    }));
  }, [detail, initialSnapshot]);

  // Unified ordered slot axis for Day & 7-days line charts
  const slotAxis = useMemo(() => {
    const map = new Map<number, { slot: number; minuteOfDay: number; label: string }>();
    for (const c of dayCurves) {
      for (const p of c.points) {
        if (!map.has(p.slot)) {
          map.set(p.slot, {
            slot: p.slot,
            minuteOfDay: p.minuteOfDay,
            label: p.label,
          });
        }
      }
    }
    if (map.size === 0 && detail?.byTimeOfDay) {
      for (const p of detail.byTimeOfDay) {
        map.set(p.slot, {
          slot: p.slot,
          minuteOfDay: p.minuteOfDay,
          label: p.label,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.slot - b.slot);
  }, [dayCurves, detail]);

  const slotNums = useMemo(() => slotAxis.map((s) => s.slot), [slotAxis]);

  // Weekday avg (0..4) or Weekend avg (5..6) dashed reference line
  const refBaselinePoints = useMemo(() => {
    const groupDows = selectedDayDow >= 5 ? [5, 6] : [0, 1, 2, 3, 4];
    return slotAxis
      .map((ax) => {
        let sum = 0;
        let cnt = 0;
        for (const d of groupDows) {
          const hit = dayCurves[d]?.points.find((p) => p.slot === ax.slot);
          if (hit) {
            sum += hit.avgPct;
            cnt += 1;
          }
        }
        return cnt > 0
          ? {
              slot: ax.slot,
              minuteOfDay: ax.minuteOfDay,
              label: ax.label,
              avgPct: Math.round(sum / cnt),
            }
          : null;
      })
      .filter((x): x is CurvePoint => x !== null);
  }, [dayCurves, selectedDayDow, slotAxis]);

  const activeTimeSlot = useMemo(() => {
    if (slotAxis.length === 0) return null;
    if (hoveredSlot && hoveredSlot.view === view) {
      const hoverHit = slotAxis.find((s) => s.slot === hoveredSlot.slot);
      if (hoverHit) return hoverHit;
    }
    if (scrubState.view === view && scrubState.slot != null) {
      const hit = slotAxis.find((s) => s.slot === scrubState.slot);
      if (hit) return hit;
    }
    if (focusMinuteOfDay != null) {
      return slotAxis.reduce((best, cur) =>
        Math.abs(cur.minuteOfDay - focusMinuteOfDay) <
        Math.abs(best.minuteOfDay - focusMinuteOfDay)
          ? cur
          : best,
      );
    }
    const primaryPts = dayCurves[selectedDayDow]?.points ?? [];
    if (primaryPts.length > 0) {
      const peak = primaryPts.reduce(
        (b, c) => (c.avgPct > b.avgPct ? c : b),
        primaryPts[0],
      );
      return slotAxis.find((s) => s.slot === peak.slot) ?? slotAxis[0];
    }
    return slotAxis[0];
  }, [dayCurves, focusMinuteOfDay, hoveredSlot, scrubState, selectedDayDow, slotAxis, view]);

  // Year items
  const yearItems: CrowdingTimeBar[] = useMemo(() => {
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
  }, [detail?.byMonth]);

  const activeYearItem = useMemo(() => {
    if (yearItems.length === 0) return null;
    if (scrubState.view === "year" && scrubState.slot != null) {
      const hit = yearItems.find((i) => i.slot === scrubState.slot);
      if (hit) return hit;
    }
    return yearItems.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      yearItems[0],
    );
  }, [scrubState, yearItems]);

  const livePct = detail?.livePct ?? initialSnapshot.livePct;
  const primaryPoints = useMemo(
    () =>
      dayCurves[selectedDayDow]?.points.length > 0
        ? dayCurves[selectedDayDow].points
        : (detail?.byTimeOfDay ?? []),
    [dayCurves, detail, selectedDayDow],
  );
  const primarySvg = useMemo(
    () => pointsToSvgPath(primaryPoints, slotNums),
    [primaryPoints, slotNums],
  );
  const refSvg = useMemo(
    () => pointsToSvgPath(refBaselinePoints, slotNums),
    [refBaselinePoints, slotNums],
  );
  const comparePoints = useMemo(
    () => (compareDow != null ? (dayCurves[compareDow]?.points ?? []) : []),
    [compareDow, dayCurves],
  );
  const compareSvg = useMemo(
    () => pointsToSvgPath(comparePoints, slotNums),
    [comparePoints, slotNums],
  );

  const slotFromX = (
    clientX: number,
    targetEl?: HTMLDivElement | null,
  ): number | null => {
    const el = targetEl ?? plotRef.current;
    if (!el || slotAxis.length === 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx =
      slotAxis.length === 1
        ? 0
        : Math.min(
            slotAxis.length - 1,
            Math.max(0, Math.round(ratio * (slotAxis.length - 1))),
          );
    return slotAxis[idx].slot;
  };

  const selectSlotFromX = (clientX: number, targetEl?: HTMLDivElement | null) => {
    const slot = slotFromX(clientX, targetEl);
    if (slot != null) setScrubState({ view, slot });
  };

  const previewSlotFromX = (clientX: number, targetEl?: HTMLDivElement | null) => {
    const slot = slotFromX(clientX, targetEl);
    if (slot != null) setHoveredSlot({ view, slot });
  };

  const activeAxisIdx = activeTimeSlot
    ? slotAxis.findIndex((s) => s.slot === activeTimeSlot.slot)
    : 0;
  const activeXPct =
    slotAxis.length <= 1
      ? 50
      : (Math.max(0, activeAxisIdx) / (slotAxis.length - 1)) * 100;

  const primaryValAtActive = activeTimeSlot
    ? primaryPoints.find((p) => p.slot === activeTimeSlot.slot)?.avgPct ?? null
    : null;
  const refValAtActive = activeTimeSlot
    ? refBaselinePoints.find((p) => p.slot === activeTimeSlot.slot)?.avgPct ?? null
    : null;
  const compareValAtActive =
    compareDow != null && activeTimeSlot
      ? comparePoints.find((p) => p.slot === activeTimeSlot.slot)?.avgPct ?? null
      : null;

  const primaryDayName =
    selectedDayDow === todayDowNum
      ? `Today (${DOW_SHORT[selectedDayDow]})`
      : DOW_SHORT[selectedDayDow];

  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="space-y-2">
        {/* Row 1: Station Glyph + Name + Green Live Badge | Day / 7 days / Year switch */}
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <StationGlyph className="h-3.5 w-4 shrink-0 text-[var(--text-primary)]" />
            <h3 className="min-w-0 truncate text-sm font-medium text-[var(--text-primary)]">
              {name}
            </h3>
            {livePct != null ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--live-ink)]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                  aria-hidden="true"
                />
                {livePct}% live
              </span>
            ) : null}
          </div>

          <div
            role="group"
            aria-label={`${name} timescale`}
            className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            {STATION_VIEW_OPTIONS.map((opt) => {
              const active = view === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setView(opt.id);
                    syncUrl({ view: opt.id });
                  }}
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

        {/* Row 2: Active readout | inline controls */}
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <p
            aria-live="polite"
            className={`font-mono text-xs tabular-nums text-[var(--text-primary)] transition-opacity ${
              loading ? "opacity-50" : "opacity-100"
            }`}
          >
            {view === "year" ? (
              activeYearItem ? (
                <>
                  <span className="text-[var(--text-muted)]">
                    {activeYearItem.rangeLabel ?? activeYearItem.label}
                  </span>
                  {" · "}
                  <span className="font-semibold">{activeYearItem.avgPct}%</span>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">No monthly series</span>
              )
            ) : activeTimeSlot && primaryValAtActive != null ? (
              <>
                <span className="text-[var(--text-muted)]">
                  {activeTimeSlot.label}–
                  {formatMinutesHm(activeTimeSlot.minuteOfDay + stepMinutes)}
                </span>
                {" · "}
                <span className="font-semibold">
                  {view === "day" ? primaryDayName : DOW_SHORT[selectedDayDow]}{" "}
                  {primaryValAtActive}%
                </span>
                {view === "day" && refValAtActive != null ? (
                  <span className="text-[var(--text-muted)]">
                    {" "}
                    ({selectedDayDow >= 5 ? "wkend" : "wkday"} avg {refValAtActive}%)
                  </span>
                ) : null}
                {view === "week" &&
                compareDow != null &&
                compareValAtActive != null ? (
                  <span className="text-[var(--text-muted)]">
                    {" "}
                    · vs {DOW_SHORT[compareDow]} {compareValAtActive}%
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-[var(--text-muted)]">No readings</span>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-1.5">
            {view === "day" ? (
              <select
                aria-label={`${name} day of week`}
                value={String(selectedDayDow)}
                onChange={(e) => {
                  const nextDay = Number(e.target.value);
                  setSelectedDayDow(nextDay);
                  const nextCmp = compareDow === nextDay ? null : compareDow;
                  if (compareDow === nextDay) setCompareDow(null);
                  syncUrl({ day: nextDay, cmp: nextCmp });
                }}
                className={INLINE_SELECT_CLASS}
              >
                {DOW_SHORT.map((lbl, idx) => (
                  <option key={lbl} value={String(idx)}>
                    {idx === todayDowNum ? `Today (${lbl})` : lbl}
                  </option>
                ))}
              </select>
            ) : null}

            {view === "week" ? (
              <div
                role="group"
                aria-label="7 days layout"
                className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
              >
                {(
                  [
                    { id: "bars", label: "Summary" },
                    { id: "overlay", label: "Curves" },
                    ...(!compact ? [{ id: "panels", label: "7 panels" }] : []),
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      const nextWm = m.id as WeekDisplayMode;
                      setWeekMode(nextWm);
                      syncUrl({ weekMode: nextWm });
                    }}
                    aria-pressed={weekMode === m.id}
                    className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      weekMode === m.id
                        ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            ) : null}

            {view === "week" && weekMode === "overlay" ? (
              <select
                aria-label="Compare day"
                value={compareDow != null ? String(compareDow) : "none"}
                onChange={(e) => {
                  const nextCmp =
                    e.target.value === "none" ? null : Number(e.target.value);
                  setCompareDow(nextCmp);
                  syncUrl({ cmp: nextCmp });
                }}
                className={INLINE_SELECT_CLASS}
              >
                <option value="none">vs. None</option>
                {DOW_SHORT.map((lbl, idx) =>
                  idx !== selectedDayDow ? (
                    <option key={`cmp-${lbl}`} value={String(idx)}>
                      vs. {lbl}
                    </option>
                  ) : null,
                )}
              </select>
            ) : null}

            {view === "year" ? (
              <>
                <select
                  aria-label={`${name} day of week`}
                  value={dow}
                  onChange={(e) => {
                    void refreshDetail(e.target.value, timeBand, year);
                  }}
                  className={INLINE_SELECT_CLASS}
                >
                  {DOW_FILTER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`${name} time of day`}
                  value={timeBand}
                  onChange={(e) => {
                    void refreshDetail(dow, e.target.value, year);
                  }}
                  className={INLINE_SELECT_CLASS}
                >
                  {TIME_BAND_FILTER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            {availableYears.length > 0 ? (
              <select
                aria-label={`${name} year`}
                value={year}
                onChange={(e) => {
                  void refreshDetail(dow, timeBand, e.target.value);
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

        {/* Interactive Mon..Sun focus selector in Day or Overlay 7-day mode */}
        {(view === "day" || (view === "week" && weekMode === "overlay")) ? (
          <div className="flex flex-wrap items-center gap-1">
            {DOW_SHORT.map((lbl, idx) => {
              const isPrimary = idx === selectedDayDow;
              const isCompare = view === "week" && idx === compareDow;
              return (
                <button
                  key={`pill-${lbl}`}
                  type="button"
                  onClick={() => {
                    setSelectedDayDow(idx);
                    const nextCmp = compareDow === idx ? null : compareDow;
                    if (compareDow === idx) setCompareDow(null);
                    syncUrl({ day: idx, cmp: nextCmp });
                  }}
                  aria-pressed={isPrimary}
                  className={`cursor-pointer rounded-[2px] border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                    isPrimary
                      ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                      : isCompare
                        ? "border-dashed border-[var(--train-ink)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {idx === todayDowNum ? `${lbl} (today)` : lbl}
                </button>
              );
            })}
          </div>
        ) : null}
        {error ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]"
          >
            <span>{error}</span>
            {pendingRetry ? (
              <button
                type="button"
                onClick={() =>
                  void refreshDetail(
                    pendingRetry.dow,
                    pendingRetry.timeBand,
                    pendingRetry.year,
                  )
                }
                className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Chart Body */}
      {view === "year" ? (
        <StationAreaChart
          items={yearItems}
          selectedSlot={activeYearItem?.slot ?? null}
          onSelectSlot={(slot) => setScrubState({ view: "year", slot })}
          ariaLabel={`${name} yearly crowding`}
        />
      ) : view === "week" && weekMode === "bars" ? (
        <div className="space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          {(() => {
            const dowBars = detail?.byDayOfWeek ?? [];
            const maxDow = Math.max(1, ...dowBars.map((d) => d.avgPct));
            if (dowBars.length === 0) {
              return (
                <p className="text-xs text-[var(--text-muted)]">
                  No day-of-week station readings available.
                </p>
              );
            }
            return dowBars.map((d) => {
              const widthPct =
                d.sampleCount > 0 || d.avgPct > 0
                  ? Math.max(4, Math.round((d.avgPct / maxDow) * 100))
                  : 0;
              return (
                <div
                  key={`st-dow-${d.dow}`}
                  className="flex items-center gap-3 font-mono text-xs tabular-nums"
                >
                  <span
                    className={`w-10 shrink-0 ${
                      d.dow === todayDowNum
                        ? "font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {d.label}
                  </span>
                  <div className="h-3 flex-1 overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                    <div
                      className="h-full bg-[var(--train-ink)]"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-10 shrink-0 text-right font-semibold text-[var(--text-primary)]">
                    {d.avgPct}%
                  </span>
                </div>
              );
            });
          })()}
        </div>
      ) : view === "week" && weekMode === "panels" && !compact ? (
        /* Small Multiples: 7 synced daily line panels */
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {dayCurves.map((dc) => {
            const path = pointsToSvgPath(dc.points, slotNums);
            const activePt = activeTimeSlot
              ? dc.points.find((p) => p.slot === activeTimeSlot.slot)
              : null;
            return (
              <div
                key={`panel-${dc.dow}`}
                className="space-y-1 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
              >
                <div className="flex items-baseline justify-between font-mono text-[10px]">
                  <span
                    className={
                      dc.dow === todayDowNum
                        ? "font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-muted)]"
                    }
                  >
                    {dc.label}
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                    {activePt ? `${activePt.avgPct}%` : "-"}
                  </span>
                </div>
                <div
                  onPointerMove={(e) => {
                    if (e.pointerType === "mouse") {
                      previewSlotFromX(e.clientX, e.currentTarget);
                    }
                  }}
                  onPointerDown={(e) => {
                    setHoveredSlot(null);
                    selectSlotFromX(e.clientX, e.currentTarget);
                  }}
                  onPointerLeave={() => setHoveredSlot(null)}
                  className="relative h-14 w-full cursor-crosshair border-b border-[var(--border-subtle)] touch-pan-y"
                >
                  <svg
                    viewBox="0 0 400 100"
                    preserveAspectRatio="none"
                    className="h-full w-full overflow-visible"
                    aria-hidden="true"
                  >
                    {path.area ? (
                      <path
                        d={path.area}
                        fill="var(--train-ink)"
                        fillOpacity="0.09"
                      />
                    ) : null}
                    {path.line ? (
                      <path
                        d={path.line}
                        fill="none"
                        stroke="var(--train-ink)"
                        strokeWidth="1.75"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null}
                  </svg>
                  <div
                    className="pointer-events-none absolute inset-y-0 border-l border-dashed border-[var(--train-ink)]/55"
                    style={{ left: `${activeXPct}%` }}
                    aria-hidden="true"
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Day mode OR Focus+Context Overlay mode */
        <div
          role="region"
          tabIndex={0}
          aria-label={`${name} station ${view} line chart`}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" && activeAxisIdx < slotAxis.length - 1) {
              e.preventDefault();
              setScrubState({ view, slot: slotAxis[activeAxisIdx + 1].slot });
            } else if (e.key === "ArrowLeft" && activeAxisIdx > 0) {
              e.preventDefault();
              setScrubState({ view, slot: slotAxis[activeAxisIdx - 1].slot });
            }
          }}
          className="select-none rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
        >
          <div className="relative flex h-28 items-end">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border-subtle)]"
              aria-hidden="true"
            >
              <span className="float-right -mt-2.5 bg-[var(--bg-page)] pl-1 font-mono text-[9px] text-[var(--text-muted)]">
                100%
              </span>
            </div>
            <div
              className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-subtle)]"
              aria-hidden="true"
            >
              <span className="float-right -mt-2.5 bg-[var(--bg-page)] pl-1 font-mono text-[9px] text-[var(--text-muted)]">
                50%
              </span>
            </div>

            <div className="relative z-10 h-full w-full border-b border-[var(--border-subtle)] pr-8">
              <div
                ref={plotRef}
                onPointerDown={(e) => {
                  setDragging(true);
                  setHoveredSlot(null);
                  selectSlotFromX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dragging) {
                    selectSlotFromX(e.clientX);
                  } else if (e.pointerType === "mouse") {
                    previewSlotFromX(e.clientX);
                  }
                }}
                onPointerUp={() => setDragging(false)}
                onPointerCancel={() => {
                  setDragging(false);
                  setHoveredSlot(null);
                }}
                onPointerLeave={() => {
                  setDragging(false);
                  setHoveredSlot(null);
                }}
                className="relative h-full w-full cursor-crosshair touch-pan-y"
              >
                <svg
                  viewBox="0 0 400 100"
                  preserveAspectRatio="none"
                  className="h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  {/* Faint context lines in Overlay mode */}
                  {view === "week" &&
                    dayCurves.map((dc) => {
                      if (dc.dow === selectedDayDow || dc.dow === compareDow) {
                        return null;
                      }
                      const ctxPath = pointsToSvgPath(dc.points, slotNums);
                      return ctxPath.line ? (
                        <path
                          key={`ctx-${dc.dow}`}
                          d={ctxPath.line}
                          fill="none"
                          stroke="var(--train-ink)"
                          strokeOpacity="0.14"
                          strokeWidth="1.2"
                          vectorEffect="non-scaling-stroke"
                        />
                      ) : null;
                    })}

                  {/* Reference dashed line in Day mode */}
                  {view === "day" && refSvg.line ? (
                    <path
                      d={refSvg.line}
                      fill="none"
                      stroke="var(--train-ink)"
                      strokeOpacity="0.4"
                      strokeDasharray="4 3"
                      strokeWidth="1.25"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}

                  {/* Compare dashed line in Overlay mode */}
                  {view === "week" && compareSvg.line ? (
                    <path
                      d={compareSvg.line}
                      fill="none"
                      stroke="var(--train-ink)"
                      strokeOpacity="0.7"
                      strokeDasharray="4 3"
                      strokeWidth="1.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}

                  {/* Primary shaded area (Day mode only for visual lightness) */}
                  {view === "day" && primarySvg.area ? (
                    <path
                      d={primarySvg.area}
                      fill="var(--train-ink)"
                      fillOpacity="0.09"
                    />
                  ) : null}

                  {/* Primary bold line */}
                  {primarySvg.line ? (
                    <path
                      d={primarySvg.line}
                      fill="none"
                      stroke="var(--train-ink)"
                      strokeWidth="2.1"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </svg>

                {/* Direct end-of-line label */}
                {view === "day" && refSvg.lastPct != null ? (
                  <span
                    className="pointer-events-none absolute right-0 translate-y-1/2 font-mono text-[9px] text-[var(--text-muted)]"
                    style={{
                      bottom: `${Math.max(8, Math.min(92, refSvg.lastPct))}%`,
                    }}
                  >
                    {selectedDayDow >= 5 ? "Wkend" : "Wkday"}
                  </span>
                ) : null}
                {view === "week" && compareDow != null && compareSvg.lastPct != null ? (
                  <span
                    className="pointer-events-none absolute right-0 translate-y-1/2 font-mono text-[9px] text-[var(--text-muted)]"
                    style={{
                      bottom: `${Math.max(8, Math.min(92, compareSvg.lastPct))}%`,
                    }}
                  >
                    {DOW_SHORT[compareDow]}
                  </span>
                ) : null}

                {/* Vertical cursor guide */}
                <div
                  className="pointer-events-none absolute inset-y-0 border-l border-dashed border-[var(--train-ink)]/55"
                  style={{ left: `${activeXPct}%` }}
                  aria-hidden="true"
                />
                {primaryValAtActive != null ? (
                  <span
                    className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-[var(--bg-page)] bg-[var(--train-ink)]"
                    style={{
                      left: `${activeXPct}%`,
                      bottom: `${Math.max(0, Math.min(100, primaryValAtActive))}%`,
                    }}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            </div>
          </div>

          <div className="relative mt-1.5 mr-8 h-4">
            {slotAxis.map((ax, idx) => {
              if (ax.minuteOfDay % 180 !== 0) return null;
              const leftPct =
                slotAxis.length <= 1 ? 50 : (idx / (slotAxis.length - 1)) * 100;
              const alignClass =
                idx === 0
                  ? "translate-x-0"
                  : idx === slotAxis.length - 1
                    ? "-translate-x-full"
                    : "-translate-x-1/2";
              return (
                <span
                  key={`st-t-${ax.slot}`}
                  style={{ left: `${leftPct}%` }}
                  className={`absolute whitespace-nowrap font-mono text-[10px] text-[var(--text-muted)] ${alignClass}`}
                >
                  {ax.label}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
