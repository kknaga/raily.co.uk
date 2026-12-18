"use client";

import { useState } from "react";
import type { CorridorHistoryResult } from "@/lib/queries/crowding";
import { TrainSilhouette } from "./CarriageStrip";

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

const TIME_OPTIONS = [
  { id: "all", label: "All day" },
  { id: "am_peak", label: "07:00–10:00" },
  { id: "midday", label: "10:00–16:00" },
  { id: "pm_peak", label: "16:00–19:00" },
  { id: "evening", label: "19:00+" },
];

export function CorridorCrowdingHistory({
  initialData,
}: {
  initialData: CorridorHistoryResult;
}) {
  const [data, setData] = useState<CorridorHistoryResult>(initialData);
  const [dow, setDow] = useState(initialData.filters.dow);
  const [timeBand, setTimeBand] = useState(initialData.filters.timeBand);
  const [month, setMonth] = useState(initialData.filters.month);
  const [loading, setLoading] = useState(false);

  async function applyFilters(next: {
    dow?: string;
    timeBand?: string;
    month?: string;
  }) {
    const nextDow = next.dow ?? dow;
    const nextTime = next.timeBand ?? timeBand;
    const nextMonth = next.month ?? month;
    setDow(nextDow);
    setTimeBand(nextTime);
    setMonth(nextMonth);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: data.from.code,
        to: data.to.code,
        dow: nextDow,
        timeBand: nextTime,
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
  const hasOriginStation = data.originStation.hourlyCurve.length > 0;
  const hasDestStation = data.destStation.hourlyCurve.length > 0;

  if (!hasTrainHistory && !hasOriginStation && !hasDestStation) {
    return null;
  }

  return (
    <section
      aria-label="Historical crowding"
      className="space-y-7 border-t border-[var(--border-subtle)] pt-8"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            History
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {hasTrainHistory
              ? `${data.totalSamples.toLocaleString()} departures from ${data.from.name}${
                  data.overallAvgPct != null ? ` · Mean ${data.overallAvgPct}%` : ""
                }`
              : "Station curves"}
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

            <select
              aria-label="Time of day"
              value={timeBand}
              onChange={(e) => void applyFilters({ timeBand: e.target.value })}
              className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] sm:min-h-8"
            >
              {TIME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            {data.availableMonths.length > 0 ? (
              <select
                aria-label="Month"
                value={month}
                onChange={(e) => void applyFilters({ month: e.target.value })}
                className="min-h-9 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-primary)] sm:min-h-8"
              >
                <option value="all">All months</option>
                {data.availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Per-carriage mean silhouette */}
      {data.carriages.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              By carriage
            </h3>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              Mean across {data.carriages[0]?.sampleCount.toLocaleString() ?? 0} trips
            </span>
          </div>

          <TrainSilhouette
            coaches={data.carriages.map((c) => ({
              coachNumber: c.coachNumber,
              loadingPct: c.avgPct,
              typicalPct: c.busyRatePct,
            }))}
            overallPct={data.overallAvgPct}
            carriageCount={data.carriages.length}
          />
        </div>
      ) : null}

      {/* Time of day */}
      {data.byTimeOfDay.length > 0 ? (
        <div className="space-y-2.5">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">
            By time of day
          </h3>
          <div className="no-scrollbar flex items-end gap-1 overflow-x-auto pb-1">
            {data.byTimeOfDay.map((slot) => (
              <div
                key={slot.slot30m}
                title={`${slot.label}: ${slot.avgPct}%${
                  slot.busiestCoachPct != null
                    ? ` (carriages ${slot.quietestCoachPct}–${slot.busiestCoachPct}%)`
                    : ""
                } · n=${slot.sampleCount}`}
                className="flex min-w-[24px] flex-1 flex-col items-center"
              >
                <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                  {slot.avgPct}
                </span>
                <div className="mt-1 flex h-16 w-3 items-end overflow-hidden rounded-[1px] bg-[var(--train-track)]">
                  <div
                    className="w-full bg-[var(--train-ink)]"
                    style={{
                      height:
                        slot.avgPct === 0 ? "0%" : `${Math.max(4, slot.avgPct)}%`,
                    }}
                  />
                </div>
                <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                  {slot.label.endsWith(":00") ? slot.label.slice(0, 2) : ""}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Day of week & Month of year */}
      {hasTrainHistory ? (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2.5">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              By day of week
            </h3>
            <div className="grid grid-cols-7 gap-2">
              {data.byDayOfWeek.map((d) => (
                <div key={d.dow} className="flex flex-col items-center">
                  <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--text-primary)]">
                    {d.sampleCount > 0 ? `${d.avgPct}%` : "-"}
                  </span>
                  <div className="mt-1 flex h-14 w-4 items-end overflow-hidden rounded-[1px] bg-[var(--train-track)]">
                    {d.sampleCount > 0 ? (
                      <div
                        className="w-full bg-[var(--train-ink)]"
                        style={{
                          height:
                            d.avgPct === 0 ? "0%" : `${Math.max(4, d.avgPct)}%`,
                        }}
                      />
                    ) : null}
                  </div>
                  <span className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {d.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              By month
            </h3>
            <div className="flex items-end gap-3 overflow-x-auto pb-1">
              {data.byMonth.map((m) => (
                <div
                  key={m.yearMonth}
                  className="flex min-w-[48px] flex-col items-center"
                >
                  <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--text-primary)]">
                    {m.avgPct}%
                  </span>
                  <div className="mt-1 flex h-14 w-5 items-end overflow-hidden rounded-[1px] bg-[var(--train-track)]">
                    <div
                      className="w-full bg-[var(--train-ink)]"
                      style={{
                        height: m.avgPct === 0 ? "0%" : `${Math.max(4, m.avgPct)}%`,
                      }}
                    />
                  </div>
                  <span className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                    {m.yearMonth}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Station busyness */}
      {hasOriginStation || hasDestStation ? (
        <div className="grid gap-6 md:grid-cols-2">
          {[data.originStation, data.destStation].map((st) =>
            st.hourlyCurve.length > 0 ? (
              <div key={st.code} className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-[var(--text-primary)]">
                    {st.name} station
                  </h3>
                  {st.livePct != null ? (
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {st.livePct}% live
                    </span>
                  ) : null}
                </div>

                <div className="no-scrollbar flex items-end gap-1 overflow-x-auto pb-1">
                  {st.hourlyCurve.map((pt) => (
                    <div
                      key={pt.hour}
                      className="flex min-w-[18px] flex-1 flex-col items-center"
                      title={`${pt.label}: ${pt.pct}%`}
                    >
                      <div className="flex h-12 w-2.5 items-end overflow-hidden rounded-[1px] bg-[var(--train-track)]">
                        <div
                          className="w-full bg-[var(--train-ink)]"
                          style={{
                            height: pt.pct === 0 ? "0%" : `${Math.max(4, pt.pct)}%`,
                          }}
                        />
                      </div>
                      <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                        {pt.hour % 3 === 0 ? pt.hour : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null,
          )}
        </div>
      ) : null}
    </section>
  );
}
