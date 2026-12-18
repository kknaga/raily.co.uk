"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import type {
  StationCrowdingDetailResult,
  StationCrowdingSnapshot,
} from "@/lib/queries/crowding";
import {
  HourlyCrowdingScrubber,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";

const DOW_OPTIONS = [
  { id: "all", label: "All days" },
  { id: "weekday", label: "Weekdays" },
  { id: "weekend", label: "Weekend" },
  { id: "0", label: "Monday" },
  { id: "1", label: "Tuesday" },
  { id: "2", label: "Wednesday" },
  { id: "3", label: "Thursday" },
  { id: "4", label: "Friday" },
  { id: "5", label: "Saturday" },
  { id: "6", label: "Sunday" },
];

const TIME_BAND_OPTIONS = [
  { id: "all", label: "All times" },
  { id: "am_peak", label: "AM peak (07–10)" },
  { id: "midday", label: "Midday (10–16)" },
  { id: "pm_peak", label: "PM peak (16–19)" },
  { id: "evening", label: "Evening (19+)" },
];

function formatMonthLabel(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

function findNearestSlot(
  items: CrowdingTimeBar[],
  targetMinuteOfDay: number | null | undefined,
): number | null {
  if (items.length === 0) return null;
  if (targetMinuteOfDay == null || !Number.isFinite(targetMinuteOfDay)) {
    const peak = items.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      items[0],
    );
    return peak.slot;
  }
  let best = items[0];
  let bestDist = Math.abs(items[0].minuteOfDay - targetMinuteOfDay);
  for (let i = 1; i < items.length; i++) {
    const d = Math.abs(items[i].minuteOfDay - targetMinuteOfDay);
    if (d < bestDist) {
      best = items[i];
      bestDist = d;
    }
  }
  return best.slot;
}

export function StationCrowdingPanel({
  initialSnapshot = null,
  initialDetail = null,
  code,
  name,
  focusMinuteOfDay = null,
}: {
  initialSnapshot?: StationCrowdingSnapshot | null;
  initialDetail?: StationCrowdingDetailResult | null;
  code: string;
  name: string;
  focusMinuteOfDay?: number | null;
}) {
  const [detail, setDetail] = useState<StationCrowdingDetailResult | null>(
    initialDetail,
  );
  const [loading, setLoading] = useState(false);
  const [dow, setDow] = useState(initialDetail?.filters.dow ?? "all");
  const [timeBand, setTimeBand] = useState(
    initialDetail?.filters.timeBand ?? "all",
  );
  const [month, setMonth] = useState(initialDetail?.filters.month ?? "all");
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [manualSlot, setManualSlot] = useState<{
    focus: number | null | undefined;
    slot: number;
  } | null>(null);

  const items = useMemo<CrowdingTimeBar[]>(() => {
    if (detail && detail.byTimeOfDay.length > 0) {
      return detail.byTimeOfDay.map((pt) => ({
        slot: pt.slot,
        minuteOfDay: pt.minuteOfDay,
        label: pt.label,
        avgPct: pt.avgPct,
        sampleCount: pt.sampleCount,
      }));
    }
    if (initialSnapshot && initialSnapshot.quarterHourCurve.length > 0) {
      return initialSnapshot.quarterHourCurve.map((pt) => ({
        slot: pt.slot15m,
        minuteOfDay: pt.minuteOfDay,
        label: pt.label,
        avgPct: pt.pct,
      }));
    }
    if (initialSnapshot && initialSnapshot.hourlyCurve.length > 0) {
      return initialSnapshot.hourlyCurve.map((pt) => ({
        slot: pt.hour,
        minuteOfDay: pt.hour * 60,
        label: pt.label,
        avgPct: pt.pct,
      }));
    }
    return [];
  }, [detail, initialSnapshot]);

  const stepMinutes: 15 | 30 | 60 =
    detail?.stepMinutes ??
    (initialSnapshot && initialSnapshot.quarterHourCurve.length > 0
      ? initialSnapshot.stepMinutes
      : 60);

  const liveBadgePct =
    initialSnapshot?.livePct ?? detail?.livePct ?? null;

  const selectedSlot =
    manualSlot &&
    manualSlot.focus === focusMinuteOfDay &&
    items.some((i) => i.slot === manualSlot.slot)
      ? manualSlot.slot
      : findNearestSlot(items, focusMinuteOfDay);

  async function fetchDetail(next: {
    dow?: string;
    timeBand?: string;
    month?: string;
  }) {
    const nextDow = next.dow ?? dow;
    const nextBand = next.timeBand ?? timeBand;
    const nextMonth = next.month ?? month;
    setDow(nextDow);
    setTimeBand(nextBand);
    setMonth(nextMonth);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        code,
        dow: nextDow,
        timeBand: nextBand,
        month: nextMonth,
      });
      const res = await fetch(
        `/api/commute/station-crowding?${sp.toString()}`,
      );
      if (res.ok) {
        const json = (await res.json()) as StationCrowdingDetailResult;
        setDetail(json);
      }
    } finally {
      setLoading(false);
    }
  }

  if (items.length === 0 && !detail) {
    return null;
  }

  const displayedMonths = detail
    ? showAllMonths || detail.byMonth.length <= 12
      ? detail.byMonth
      : detail.byMonth.slice(-12)
    : [];

  return (
    <div className="flex h-full flex-col justify-between gap-2.5">
      <HourlyCrowdingScrubber
        title={name}
        liveBadgePct={liveBadgePct}
        stepMinutes={stepMinutes}
        items={items}
        selectedSlot={selectedSlot}
        onSelectSlot={(slot) =>
          setManualSlot({ focus: focusMinuteOfDay, slot })
        }
      />

      <details
        className="group border-t border-[var(--border-subtle)] pt-2"
        onToggle={(e) => {
          if (e.currentTarget.open && !detail && !loading) {
            void fetchDetail({});
          }
        }}
      >
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 text-xs text-[var(--text-muted)] select-none transition-colors hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
          <span>
            Filter &amp; breakdown
            {loading ? " · Loading…" : ""}
          </span>
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>

        {detail ? (
          <div className="mt-3 space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`${name} day of week`}
                value={dow}
                onChange={(e) => void fetchDetail({ dow: e.target.value })}
                className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] sm:min-h-8"
              >
                {DOW_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label={`${name} time of day`}
                value={timeBand}
                onChange={(e) => void fetchDetail({ timeBand: e.target.value })}
                className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] sm:min-h-8"
              >
                {TIME_BAND_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>

              {detail.availableMonths.length > 1 ? (
                <select
                  aria-label={`${name} month`}
                  value={month}
                  onChange={(e) => void fetchDetail({ month: e.target.value })}
                  className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] sm:min-h-8"
                >
                  <option value="all">All months</option>
                  {detail.availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>

            {detail.byDayOfWeek.some((d) => d.sampleCount > 0) ? (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  By day of week
                </p>
                <div className="space-y-1">
                  {detail.byDayOfWeek.map((d) => {
                    const isSelected = dow === String(d.dow);
                    const pct = Math.max(0, Math.min(100, d.avgPct));
                    return (
                      <button
                        key={d.dow}
                        type="button"
                        onClick={() =>
                          void fetchDetail({
                            dow: isSelected ? "all" : String(d.dow),
                          })
                        }
                        className="flex min-h-9 w-full items-center gap-2.5 py-1 text-left transition-opacity hover:opacity-80 sm:min-h-7 sm:py-0.5"
                      >
                        <span
                          className={`w-8 shrink-0 ${
                            isSelected
                              ? "font-semibold text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {d.label}
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-[2px] bg-[var(--train-track)]">
                          {d.sampleCount > 0 ? (
                            <div
                              className={`h-full rounded-[2px] ${
                                dow === "all" || isSelected
                                  ? "bg-[var(--train-ink)]"
                                  : "bg-[var(--train-ink)]/35"
                              }`}
                              style={{
                                width:
                                  pct === 0 ? "0%" : `${Math.max(3, pct)}%`,
                              }}
                            />
                          ) : null}
                        </div>
                        <span className="w-9 shrink-0 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {d.sampleCount > 0 ? `${d.avgPct}%` : "-"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {displayedMonths.length > 1 ? (
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    By month
                  </p>
                  {detail.byMonth.length > 12 ? (
                    <button
                      type="button"
                      onClick={() => setShowAllMonths((v) => !v)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showAllMonths
                        ? "Latest 12"
                        : `Show all ${detail.byMonth.length}`}
                    </button>
                  ) : null}
                </div>
                <div className="space-y-1">
                  {displayedMonths.map((m) => {
                    const pct = Math.max(0, Math.min(100, m.avgPct));
                    return (
                      <button
                        key={m.yearMonth}
                        type="button"
                        onClick={() =>
                          void fetchDetail({
                            month: month === m.yearMonth ? "all" : m.yearMonth,
                          })
                        }
                        className="flex min-h-8 w-full items-center gap-2.5 py-0.5 text-left transition-opacity hover:opacity-80 sm:min-h-6"
                      >
                        <span
                          className={`w-16 shrink-0 ${
                            month === m.yearMonth
                              ? "font-semibold text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {formatMonthLabel(m.yearMonth)}
                        </span>
                        <div className="h-2 flex-1 overflow-hidden rounded-[2px] bg-[var(--train-track)]">
                          <div
                            className={`h-full rounded-[2px] ${
                              month === "all" || month === m.yearMonth
                                ? "bg-[var(--train-ink)]"
                                : "bg-[var(--train-ink)]/35"
                            }`}
                            style={{
                              width: pct === 0 ? "0%" : `${Math.max(3, pct)}%`,
                            }}
                          />
                        </div>
                        <span className="w-9 shrink-0 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {m.avgPct}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="py-3 text-xs text-[var(--text-muted)]">
            {loading ? "Loading station breakdown…" : "No breakdown available."}
          </div>
        )}
      </details>
    </div>
  );
}
