"use client";

import { useState } from "react";
import type { CorridorHistoryResult } from "@/lib/queries/crowding";
import { crowdingColorVars } from "./CarriageStrip";

const DOW_OPTIONS = [
  { id: "all", label: "All days" },
  { id: "weekday", label: "Weekdays" },
  { id: "0", label: "Mon" },
  { id: "1", label: "Tue" },
  { id: "2", label: "Wed" },
  { id: "3", label: "Thu" },
  { id: "4", label: "Fri" },
  { id: "5", label: "Sat" },
  { id: "6", label: "Sun" },
];

const TIME_OPTIONS = [
  { id: "all", label: "All day" },
  { id: "am_peak", label: "AM Peak (07–10)" },
  { id: "midday", label: "Midday (10–16)" },
  { id: "pm_peak", label: "PM Peak (16–19)" },
  { id: "evening", label: "Evening (19+)" },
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

  return (
    <section
      aria-label="Historical crowding patterns"
      className="space-y-6 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Historical Crowding Patterns
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {hasTrainHistory
              ? `${data.totalSamples.toLocaleString()} observed train calls at ${data.from.name}${
                  data.overallAvgPct != null ? ` · Mean ${data.overallAvgPct}%` : ""
                }`
              : "Historical per-carriage & station rollups build continuously from live Darwin & TfL feeds."}
            {loading ? " · Updating…" : ""}
          </p>
        </div>

        {data.availableMonths.length > 0 ? (
          <div className="flex items-center gap-2 text-xs">
            <label
              htmlFor="history-month-select"
              className="font-medium text-[var(--text-muted)]"
            >
              Month
            </label>
            <select
              id="history-month-select"
              value={month}
              onChange={(e) => void applyFilters({ month: e.target.value })}
              className="min-h-9 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              <option value="all">All months</option>
              {data.availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      {/* Filter Pills: Day of Week & Time of Day */}
      {hasTrainHistory ? (
        <div className="space-y-2.5">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {DOW_OPTIONS.map((opt) => {
              const active = dow === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void applyFilters({ dow: opt.id })}
                  aria-pressed={active}
                  className={`inline-flex min-h-9 shrink-0 items-center rounded-[3px] border px-3 text-xs font-medium transition-colors sm:min-h-8 ${
                    active
                      ? "border-[var(--rail-blue)] bg-[var(--rail-blue)] font-semibold text-[var(--on-rail-blue)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {TIME_OPTIONS.map((opt) => {
              const active = timeBand === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void applyFilters({ timeBand: opt.id })}
                  aria-pressed={active}
                  className={`inline-flex min-h-9 shrink-0 items-center rounded-[3px] border px-3 text-xs font-medium transition-colors sm:min-h-8 ${
                    active
                      ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] font-semibold text-[var(--rail-blue)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 1. Per-Carriage Historical Profile */}
      {data.carriages.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Average Crowding by Carriage ({data.carriages.length} cars)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Bar shows mean % · bottom row shows % of trips ≥70% full
            </span>
          </div>

          <div
            className="grid gap-1.5"
            style={{
              gridTemplateColumns: `repeat(${data.carriages.length}, minmax(0, 1fr))`,
            }}
          >
            {data.carriages.map((c) => {
              const tone = crowdingColorVars(c.avgPct);
              return (
                <div
                  key={c.coachNumber}
                  className="flex flex-col items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-1 py-2"
                >
                  <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
                    {c.coachNumber}
                  </span>
                  <div className="mt-1.5 flex h-20 w-full max-w-[26px] items-end overflow-hidden rounded-[2px] bg-[var(--bg-subtle)]">
                    <div
                      className={`w-full ${tone.bar}`}
                      style={{ height: `${Math.max(4, c.avgPct)}%` }}
                    />
                  </div>
                  <span
                    className={`mt-1.5 font-mono text-xs font-semibold tabular-nums ${tone.text}`}
                  >
                    {c.avgPct}%
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {c.busyRatePct}% busy
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 2. By Time of Day */}
      {data.byTimeOfDay.length > 0 ? (
        <div className="space-y-2.5">
          <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
            Crowding by Time of Day
          </h3>
          <div className="no-scrollbar flex items-end gap-1 overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
            {data.byTimeOfDay.map((slot) => {
              const tone = crowdingColorVars(slot.avgPct);
              return (
                <button
                  key={slot.slot30m}
                  type="button"
                  onClick={() =>
                    void applyFilters({
                      timeBand:
                        timeBand === String(slot.slot30m)
                          ? "all"
                          : String(slot.slot30m),
                    })
                  }
                  title={`${slot.label}: mean ${slot.avgPct}%${
                    slot.busiestCoachPct != null
                      ? ` (car range ${slot.quietestCoachPct}–${slot.busiestCoachPct}%)`
                      : ""
                  } · n=${slot.sampleCount}`}
                  className={`flex min-w-[26px] flex-1 flex-col items-center rounded-[2px] py-1 transition-colors hover:bg-[var(--bg-subtle)] ${
                    timeBand === String(slot.slot30m)
                      ? "bg-[var(--rail-blue-tint)]"
                      : ""
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] font-semibold tabular-nums ${tone.text}`}
                  >
                    {slot.avgPct}
                  </span>
                  <div className="mt-1 flex h-20 w-3.5 items-end overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                    <div
                      className={`w-full ${tone.bar}`}
                      style={{ height: `${Math.max(4, slot.avgPct)}%` }}
                    />
                  </div>
                  <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                    {slot.label.endsWith(":00") ? slot.label.slice(0, 2) : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 3. Day of Week & Month of Year */}
      {hasTrainHistory ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              By Day of Week
            </h3>
            <div className="grid grid-cols-7 gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
              {data.byDayOfWeek.map((d) => {
                const tone = crowdingColorVars(d.avgPct);
                return (
                  <div key={d.dow} className="flex flex-col items-center">
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {d.sampleCount > 0 ? `${d.avgPct}%` : "-"}
                    </span>
                    <div className="mt-1 flex h-14 w-4 items-end overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                      {d.sampleCount > 0 ? (
                        <div
                          className={`w-full ${tone.bar}`}
                          style={{ height: `${Math.max(4, d.avgPct)}%` }}
                        />
                      ) : null}
                    </div>
                    <span className="mt-1 text-[11px] text-[var(--text-muted)]">
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              By Month of Year
            </h3>
            <div className="flex items-end gap-2 overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
              {data.byMonth.map((m) => {
                const tone = crowdingColorVars(m.avgPct);
                return (
                  <div
                    key={m.yearMonth}
                    className="flex min-w-[54px] flex-col items-center"
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {m.avgPct}%
                    </span>
                    <div className="mt-1 flex h-14 w-5 items-end overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                      <div
                        className={`w-full ${tone.bar}`}
                        style={{ height: `${Math.max(4, m.avgPct)}%` }}
                      />
                    </div>
                    <span className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                      {m.yearMonth}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* 4. Origin & Destination Station Crowding */}
      {hasOriginStation || hasDestStation ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[data.originStation, data.destStation].map((st) =>
            st.hourlyCurve.length > 0 ? (
              <div key={st.code} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                    {st.name} Station Crowding
                  </h3>
                  {st.livePct != null ? (
                    <span
                      className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                        crowdingColorVars(st.livePct).tint
                      } ${crowdingColorVars(st.livePct).text}`}
                    >
                      Live {st.livePct}%
                    </span>
                  ) : st.source ? (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {st.source === "tfl_numbat"
                        ? "TfL NUMBAT 2025"
                        : st.source === "tfl_baseline"
                          ? "TfL typical"
                          : "Observed calls"}
                    </span>
                  ) : null}
                </div>

                <div className="no-scrollbar flex items-end gap-1 overflow-x-auto rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3">
                  {st.hourlyCurve.map((pt) => {
                    const tone = crowdingColorVars(pt.pct);
                    return (
                      <div
                        key={pt.hour}
                        className="flex min-w-[20px] flex-1 flex-col items-center"
                        title={`${pt.label}: ${pt.pct}% of station peak`}
                      >
                        <div className="flex h-12 w-2.5 items-end overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                          <div
                            className={`w-full ${tone.bar}`}
                            style={{ height: `${Math.max(4, pt.pct)}%` }}
                          />
                        </div>
                        <span className="mt-1 font-mono text-[9px] text-[var(--text-muted)]">
                          {pt.hour % 3 === 0 ? pt.hour : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null,
          )}
        </div>
      ) : null}
    </section>
  );
}
