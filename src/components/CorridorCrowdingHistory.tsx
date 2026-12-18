"use client";

import { useMemo, useState } from "react";
import type { CorridorHistoryResult } from "@/lib/queries/crowding";
import { TrainSilhouette } from "./CarriageStrip";
import {
  formatMinutesHm,
  HourlyCrowdingScrubber,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";

const DOW_OPTIONS = [
  { id: "all", label: "All days" },
  { id: "weekday", label: "Weekdays" },
  { id: "0", label: "Monday" },
  { id: "1", label: "Tuesday" },
  { id: "2", label: "Wednesday" },
  { id: "3", label: "Thursday" },
  { id: "4", label: "Friday" },
  { id: "5", label: "Saturday" },
  { id: "6", label: "Sunday" },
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

interface SlotBarEntry extends CrowdingTimeBar {
  coaches: Array<{ coachNumber: string; avgPct: number }>;
}

export function CorridorCrowdingHistory({
  initialData,
}: {
  initialData: CorridorHistoryResult;
}) {
  const [data, setData] = useState<CorridorHistoryResult>(initialData);
  const [dow, setDow] = useState(initialData.filters.dow);
  const [month, setMonth] = useState(initialData.filters.month);
  const [loading, setLoading] = useState(false);

  const slotEntries = useMemo<SlotBarEntry[]>(() => {
    return data.byTimeOfDay
      .filter((s) => s.slot30m >= 10 && s.slot30m <= 47)
      .sort((a, b) => a.slot30m - b.slot30m)
      .map((s) => ({
        slot: s.slot30m,
        minuteOfDay: s.slot30m * 30,
        label: s.label,
        avgPct: s.avgPct,
        sampleCount: s.sampleCount,
        coaches: s.coaches,
      }));
  }, [data.byTimeOfDay]);

  const [selectedSlot, setSelectedSlot] = useState<number | null>(() => {
    if (slotEntries.length === 0) return null;
    const peak = slotEntries.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      slotEntries[0],
    );
    return peak.slot;
  });

  const activeSlotEntry =
    slotEntries.find((h) => h.slot === selectedSlot) ??
    slotEntries[0] ??
    null;

  async function applyFilters(next: { dow?: string; month?: string }) {
    const nextDow = next.dow ?? dow;
    const nextMonth = next.month ?? month;
    setDow(nextDow);
    setMonth(nextMonth);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: data.from.code,
        to: data.to.code,
        dow: nextDow,
        timeBand: "all",
        month: nextMonth,
      });
      const res = await fetch(`/api/commute/crowding/history?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as CorridorHistoryResult;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }

  const hasTrainHistory = data.totalSamples > 0;
  const hasOriginStation =
    data.originStation.quarterHourCurve.length > 0 ||
    data.originStation.hourlyCurve.length > 0;
  const hasDestStation =
    data.destStation.quarterHourCurve.length > 0 ||
    data.destStation.hourlyCurve.length > 0;

  if (!hasTrainHistory && !hasOriginStation && !hasDestStation) {
    return null;
  }

  const linkedCoaches =
    activeSlotEntry && activeSlotEntry.coaches.length > 0
      ? activeSlotEntry.coaches.map((c) => ({
          coachNumber: c.coachNumber,
          loadingPct: c.avgPct,
        }))
      : data.carriages.map((c) => ({
          coachNumber: c.coachNumber,
          loadingPct: c.avgPct,
        }));

  const linkedOverallPct =
    activeSlotEntry?.avgPct ?? data.overallAvgPct ?? null;

  return (
    <section
      aria-label="Historical crowding"
      className="space-y-8 border-t border-[var(--border-subtle)] pt-8"
    >
      {/* Header + minimal filters */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Historical crowding
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {hasTrainHistory
              ? `${data.totalSamples.toLocaleString()} departures from ${data.from.name}${
                  data.overallAvgPct != null ? ` · Mean ${data.overallAvgPct}%` : ""
                }`
              : "Typical station demand"}
            {loading ? " · Updating…" : ""}
          </p>
        </div>

        {hasTrainHistory ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Day of week"
              value={dow}
              onChange={(e) => void applyFilters({ dow: e.target.value })}
              className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] sm:min-h-8"
            >
              {DOW_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {data.availableMonths.length > 1 ? (
              <select
                aria-label="Month"
                value={month}
                onChange={(e) => void applyFilters({ month: e.target.value })}
                className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] sm:min-h-8"
              >
                <option value="all">All months</option>
                {data.availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Interactive 30-min Slot Scrubber + Linked Historical Train Silhouette */}
      {slotEntries.length > 0 ? (
        <div className="space-y-6">
          <HourlyCrowdingScrubber
            title="By time of day"
            items={slotEntries}
            stepMinutes={30}
            selectedSlot={activeSlotEntry?.slot ?? null}
            onSelectSlot={setSelectedSlot}
          />

          {linkedCoaches.length > 0 || linkedOverallPct != null ? (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              {activeSlotEntry ? (
                <p className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {activeSlotEntry.label}–
                  {formatMinutesHm(activeSlotEntry.minuteOfDay + 30)}
                </p>
              ) : null}

              <TrainSilhouette
                coaches={
                  activeSlotEntry && activeSlotEntry.coaches.length > 0
                    ? activeSlotEntry.coaches.map((c) => ({
                        coachNumber: c.coachNumber,
                        loadingPct: c.avgPct,
                      }))
                    : []
                }
                overallPct={linkedOverallPct}
                carriageCount={
                  data.carriages.length > 0 ? data.carriages.length : null
                }
                isTypical
                size="sm"
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Horizontal Bar Charts: Day of Week & Month */}
      {hasTrainHistory ? (
        <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-6 md:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              By day of week
            </h3>
            <div className="space-y-2">
              {data.byDayOfWeek.map((d) => {
                const isSelected = dow === String(d.dow);
                const pct = Math.max(0, Math.min(100, d.avgPct));
                return (
                  <button
                    key={d.dow}
                    type="button"
                    onClick={() =>
                      void applyFilters({
                        dow: isSelected ? "all" : String(d.dow),
                      })
                    }
                    className="flex w-full items-center gap-3 text-left text-xs transition-opacity hover:opacity-80"
                  >
                    <span
                      className={`w-9 shrink-0 ${
                        isSelected
                          ? "font-semibold text-[var(--text-primary)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {d.label}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-[2px] bg-[var(--train-track)]">
                      {d.sampleCount > 0 ? (
                        <div
                          className={`h-full rounded-[2px] ${
                            dow === "all" || isSelected
                              ? "bg-[var(--train-ink)]"
                              : "bg-[var(--train-typical-line)]/50"
                          }`}
                          style={{
                            width: pct === 0 ? "0%" : `${Math.max(3, pct)}%`,
                          }}
                        />
                      ) : null}
                    </div>
                    <span className="w-10 shrink-0 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {d.sampleCount > 0 ? `${d.avgPct}%` : "-"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              By month
            </h3>
            <div className="space-y-2">
              {data.byMonth.map((m) => {
                const pct = Math.max(0, Math.min(100, m.avgPct));
                return (
                  <div
                    key={m.yearMonth}
                    className="flex items-center gap-3 text-xs"
                  >
                    <span className="w-20 shrink-0 text-[var(--text-muted)]">
                      {formatMonthLabel(m.yearMonth)}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-[2px] bg-[var(--train-track)]">
                      <div
                        className="h-full rounded-[2px] bg-[var(--train-ink)]"
                        style={{
                          width: pct === 0 ? "0%" : `${Math.max(3, pct)}%`,
                        }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {m.avgPct}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Station 15-min Crowding Scrubbers (aligned side-by-side) */}
      {hasOriginStation || hasDestStation ? (
        <div className="grid items-stretch gap-8 border-t border-[var(--border-subtle)] pt-6 md:grid-cols-2">
          {[data.originStation, data.destStation].map((st) => {
            const has15m = st.quarterHourCurve.length > 0;
            const items: CrowdingTimeBar[] = has15m
              ? st.quarterHourCurve.map((pt) => ({
                  slot: pt.slot15m,
                  minuteOfDay: pt.minuteOfDay,
                  label: pt.label,
                  avgPct: pt.pct,
                }))
              : st.hourlyCurve.map((pt) => ({
                  slot: pt.hour,
                  minuteOfDay: pt.hour * 60,
                  label: pt.label,
                  avgPct: pt.pct,
                }));
            if (items.length === 0) return null;
            return (
              <HourlyCrowdingScrubber
                key={st.code}
                title={st.name}
                liveBadgePct={st.livePct}
                stepMinutes={has15m ? 15 : 60}
                items={items}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
