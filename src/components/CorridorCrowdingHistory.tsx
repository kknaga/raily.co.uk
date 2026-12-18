"use client";

import { useMemo, useState } from "react";
import type { CorridorHistoryResult } from "@/lib/queries/crowding";
import { TrainSilhouette } from "./CarriageStrip";
import {
  HourlyCrowdingScrubber,
  type HourlyCrowdingBar,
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

interface AggregatedHourEntry extends HourlyCrowdingBar {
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

  const hourlyEntries = useMemo<AggregatedHourEntry[]>(() => {
    const byHour = new Map<
      number,
      {
        samples: number;
        sumPct: number;
        coachNums: string[];
        cSums: number[];
        cSamples: number[];
      }
    >();

    for (const slot of data.byTimeOfDay) {
      const hour = Math.floor(slot.slot30m / 2);
      if (hour < 5 || hour > 23) continue;
      let b = byHour.get(hour);
      if (!b) {
        b = {
          samples: 0,
          sumPct: 0,
          coachNums: slot.coaches.map((c) => c.coachNumber),
          cSums: new Array(slot.coaches.length).fill(0),
          cSamples: new Array(slot.coaches.length).fill(0),
        };
        byHour.set(hour, b);
      }
      b.samples += slot.sampleCount;
      b.sumPct += slot.avgPct * slot.sampleCount;
      if (
        slot.coaches.length > 0 &&
        (b.coachNums.length === 0 || b.coachNums.length === slot.coaches.length)
      ) {
        if (b.coachNums.length === 0) {
          b.coachNums = slot.coaches.map((c) => c.coachNumber);
          b.cSums = new Array(slot.coaches.length).fill(0);
          b.cSamples = new Array(slot.coaches.length).fill(0);
        }
        for (let i = 0; i < slot.coaches.length; i++) {
          b.cSums[i] += slot.coaches[i].avgPct * slot.sampleCount;
          b.cSamples[i] += slot.sampleCount;
        }
      }
    }

    return Array.from(byHour.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([hour, b]) => ({
        hour,
        label: `${String(hour).padStart(2, "0")}:00`,
        avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
        sampleCount: b.samples,
        coaches: b.coachNums.map((num, idx) => ({
          coachNumber: num,
          avgPct:
            b.cSamples[idx] > 0
              ? Math.round(b.cSums[idx] / b.cSamples[idx])
              : 0,
        })),
      }));
  }, [data.byTimeOfDay]);

  const [selectedHour, setSelectedHour] = useState<number | null>(() => {
    if (hourlyEntries.length === 0) return null;
    const peak = hourlyEntries.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      hourlyEntries[0],
    );
    return peak.hour;
  });

  const activeHourEntry =
    hourlyEntries.find((h) => h.hour === selectedHour) ??
    hourlyEntries[0] ??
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
  const hasOriginStation = data.originStation.hourlyCurve.length > 0;
  const hasDestStation = data.destStation.hourlyCurve.length > 0;

  if (!hasTrainHistory && !hasOriginStation && !hasDestStation) {
    return null;
  }

  // Coaches to display on linked historical train silhouette: prefer selected hour coaches -> overall mean coaches
  const linkedCoaches =
    activeHourEntry && activeHourEntry.coaches.length > 0
      ? activeHourEntry.coaches.map((c) => ({
          coachNumber: c.coachNumber,
          loadingPct: c.avgPct,
        }))
      : data.carriages.map((c) => ({
          coachNumber: c.coachNumber,
          loadingPct: c.avgPct,
        }));

  const linkedOverallPct =
    activeHourEntry?.avgPct ?? data.overallAvgPct ?? null;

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

      {/* Interactive Hour Scrubber + Linked Historical Train Silhouette */}
      {hourlyEntries.length > 0 ? (
        <div className="space-y-6">
          <HourlyCrowdingScrubber
            title="By hour of day"
            items={hourlyEntries}
            selectedHour={activeHourEntry?.hour ?? null}
            onSelectHour={setSelectedHour}
          />

          {linkedCoaches.length > 0 || linkedOverallPct != null ? (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  {activeHourEntry && activeHourEntry.coaches.length > 0
                    ? `Typical train at ${activeHourEntry.label}`
                    : activeHourEntry
                      ? `Typical train load at ${activeHourEntry.label}`
                      : "Average carriage profile"}
                </span>
                {activeHourEntry &&
                activeHourEntry.coaches.length === 0 &&
                data.carriages.length > 0 ? (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    All-day carriage averages below
                  </span>
                ) : null}
              </div>

              <TrainSilhouette
                coaches={
                  activeHourEntry && activeHourEntry.coaches.length > 0
                    ? activeHourEntry.coaches.map((c) => ({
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

      {/* NN/G & Tufte Horizontal Bar Charts: Day of Week & Month */}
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

      {/* Station Hourly Crowding Scrubbers */}
      {hasOriginStation || hasDestStation ? (
        <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-6 md:grid-cols-2">
          {[data.originStation, data.destStation].map((st) =>
            st.hourlyCurve.length > 0 ? (
              <HourlyCrowdingScrubber
                key={st.code}
                title={`${st.name} station`}
                liveBadgePct={st.livePct}
                items={st.hourlyCurve.map((pt) => ({
                  hour: pt.hour,
                  label: pt.label,
                  avgPct: pt.pct,
                }))}
              />
            ) : null,
          )}
        </div>
      ) : null}
    </section>
  );
}
