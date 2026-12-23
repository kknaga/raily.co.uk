"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { NetworkCrowdingStatsResult } from "@/lib/queries/stats";
import { replaceUrlParams } from "@/lib/url-state";
import { HourlyCrowdingScrubber } from "./HourlyCrowdingScrubber";
import { OperatorLogo } from "./OperatorLogo";
import { StationAreaChart } from "./StationAreaChart";
import {
  DOW_FILTER_OPTIONS,
  INLINE_SELECT_CLASS,
  TIME_BAND_FILTER_OPTIONS,
  formatMonthTickLabel,
  formatYearMonthLabel,
} from "./crowdingChartHelpers";

function oneInXText(pct: number | null | undefined): string | null {
  if (pct == null || !Number.isFinite(pct) || pct < 2 || pct > 55) return null;
  const denom = Math.round(100 / pct);
  if (denom < 2 || denom > 50) return null;
  return `1 in ${denom}`;
}

export function NetworkStatsExplorer({
  initialData,
}: {
  initialData: NetworkCrowdingStatsResult;
}) {
  const [data, setData] = useState(initialData);
  const [toc, setToc] = useState(initialData.filters.toc);
  const [dow, setDow] = useState(initialData.filters.dow);
  const [timeBand, setTimeBand] = useState(initialData.filters.timeBand);
  const [year, setYear] = useState(initialData.filters.year);
  const [loading, setLoading] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [failedFilter, setFailedFilter] = useState<{
    toc: string;
    dow: string;
    timeBand: string;
    year: string;
  } | null>(null);
  const [selectedHourSlot, setSelectedHourSlot] = useState<number | null>(null);
  const [selectedMonthSlot, setSelectedMonthSlot] = useState<number | null>(
    null,
  );
  const reqSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
    };
  }, []);

  async function applyFilters(
    nextToc: string,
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
        toc: nextToc,
        dow: nextDow,
        timeBand: nextTimeBand,
        year: nextYear,
        city: initialData.filters.city,
      });
      const res = await fetch(`/api/commute/stats?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setFilterError("Could not update network statistics.");
        setFailedFilter({
          toc: nextToc,
          dow: nextDow,
          timeBand: nextTimeBand,
          year: nextYear,
        });
        return;
      }
      const json = (await res.json()) as NetworkCrowdingStatsResult;
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      setData(json);
      setToc(nextToc);
      setDow(nextDow);
      setTimeBand(nextTimeBand);
      setYear(nextYear);
      setSelectedMonthSlot(null);
      setSelectedHourSlot(null);
      replaceUrlParams({
        toc: nextToc !== "all" ? nextToc : null,
        dow: nextDow !== "all" ? nextDow : null,
        timeBand: nextTimeBand !== "all" ? nextTimeBand : null,
        year: nextYear !== "all" ? nextYear : null,
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setFilterError("Could not update network statistics.");
        setFailedFilter({
          toc: nextToc,
          dow: nextDow,
          timeBand: nextTimeBand,
          year: nextYear,
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        if (fetchAbortRef.current === ac) fetchAbortRef.current = null;
        setLoading(false);
      }
    }
  }

  const hourItems = useMemo(
    () =>
      data.byHour.map((h) => ({
        slot: h.hour,
        minuteOfDay: h.hour * 60,
        label: h.label,
        rangeLabel: `${h.label}–${String((h.hour + 1) % 24).padStart(2, "0")}:00`,
        tickLabel: h.hour % 3 === 0 ? h.label : "",
        avgPct: h.avgPct,
        sampleCount: h.sampleCount,
      })),
    [data.byHour],
  );

  const monthItems = useMemo(() => {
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
  }, [data.byMonth]);

  const activeMonth = useMemo(() => {
    if (monthItems.length === 0) return null;
    if (selectedMonthSlot != null) {
      const m = monthItems.find((i) => i.slot === selectedMonthSlot);
      if (m) return m;
    }
    return monthItems.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      monthItems[0],
    );
  }, [monthItems, selectedMonthSlot]);

  if (!data.hasData) {
    return (
      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-muted)]">
        Network statistics snapshot is warming up. Please check back in a moment.
      </div>
    );
  }

  const { headline, reliability } = data;
  const maxDowPct = Math.max(1, ...data.byDayOfWeek.map((d) => d.avgPct));
  const maxCancelPct = Math.max(
    1,
    ...reliability.byDayOfWeek.map((d) => d.cancelRatePct),
  );
  const busyOneIn = oneInXText(headline.busyRatePct);
  const drOneIn = oneInXText(reliability.dr15OrCancelPct);

  return (
    <div className="space-y-10">
      {/* Inline Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by operator"
            value={toc}
            onChange={(e) =>
              void applyFilters(e.target.value, dow, timeBand, year)
            }
            className={INLINE_SELECT_CLASS}
          >
            <option value="all">All operators</option>
            {data.availableTocs.map((o) => (
              <option key={o.tocCode} value={o.tocCode}>
                {o.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by day of week"
            value={dow}
            onChange={(e) =>
              void applyFilters(toc, e.target.value, timeBand, year)
            }
            className={INLINE_SELECT_CLASS}
          >
            {DOW_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by time of day"
            value={timeBand}
            onChange={(e) =>
              void applyFilters(toc, dow, e.target.value, year)
            }
            className={INLINE_SELECT_CLASS}
          >
            {TIME_BAND_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          {data.availableYears.length > 0 ? (
            <select
              aria-label="Filter by year"
              value={year}
              onChange={(e) =>
                void applyFilters(toc, dow, timeBand, e.target.value)
              }
              className={INLINE_SELECT_CLASS}
            >
              <option value="all">All years</option>
              {data.availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {(toc !== "all" ||
          dow !== "all" ||
          timeBand !== "all" ||
          year !== "all") ? (
          <button
            type="button"
            onClick={() => void applyFilters("all", "all", "all", "all")}
            className="cursor-pointer text-xs text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
          >
            Reset
          </button>
        ) : null}
      </div>

      {/* 1. 4 Journalist-Ready Headline Cards */}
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
                  failedFilter.toc,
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

      <div
        className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 transition-opacity ${
          loading ? "opacity-50" : "opacity-100"
        }`}
      >
        <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Crowded runs (≥70%)
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {headline.busyRatePct != null ? `${headline.busyRatePct}%` : "-"}
            {busyOneIn ? (
              <span className="ml-1.5 font-sans text-[11px] font-normal text-[var(--text-muted)]">
                ({busyOneIn})
              </span>
            ) : null}
          </p>
          {headline.overallAvgPct != null ? (
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              Mean load: {headline.overallAvgPct}%
            </p>
          ) : null}
        </div>

        {headline.tueThuAvgPct != null && headline.monFriAvgPct != null ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Tue–Thu vs Mon/Fri
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
              {headline.wfhGapPct != null && headline.wfhGapPct > 0
                ? `+${headline.wfhGapPct}%`
                : `${headline.wfhGapPct ?? 0}%`}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {headline.tueThuAvgPct}% midweek vs {headline.monFriAvgPct}%
            </p>
          </div>
        ) : null}

        {headline.crunchHour ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Crunch hour
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
              {headline.crunchHour.label}{" "}
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                ({headline.crunchHour.avgPct}%)
              </span>
            </p>
            {headline.postPeakDropPct != null ? (
              <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                -{headline.postPeakDropPct}% quieter off-peak
              </p>
            ) : null}
          </div>
        ) : null}

        {reliability.hasData ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Cancelled or 15m+ late
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
              {reliability.dr15OrCancelPct}%
              {drOneIn ? (
                <span className="ml-1.5 font-sans text-[11px] font-normal text-[var(--text-muted)]">
                  ({drOneIn})
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              {reliability.cancelRatePct}% cancelled (30d)
            </p>
          </div>
        ) : null}
      </div>

      {/* 2. Britain's Most Overcrowded Trains (Top 10 Named Services) */}
      {data.topOvercrowdedTrains.length > 0 ? (
        <section
          aria-label="Most overcrowded daily train services"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Most crowded daily trains
            </h2>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              Peak-stop average (≥8 runs)
            </span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {data.topOvercrowdedTrains.map((t, idx) => (
              <Link
                key={`${t.uid}-${idx}`}
                href={`/train/${encodeURIComponent(t.uid)}?tab=history`}
                className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
              >
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <span className="w-5 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                    {idx + 1}.
                  </span>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {t.depTimeHm}
                  </span>
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {t.originName} → {t.destName}
                  </span>
                  <span className="hidden shrink-0 text-[var(--text-muted)] sm:inline">
                    {t.operatorShortName}
                  </span>
                </div>

                <div className="flex shrink-0 items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {t.avgPct}%
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    p90 {t.p90Pct}%
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* 3. Busiest & Quietest Hours + Hybrid-Work Week */}
      <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
        {hourItems.length > 0 ? (
          <section aria-label="Crowding by hour of day" className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Busiest &amp; quietest hours
              </h2>
              {headline.quietestDaytimeHour ? (
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Quietest: {headline.quietestDaytimeHour.label} (
                  {headline.quietestDaytimeHour.avgPct}%)
                </span>
              ) : null}
            </div>
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <HourlyCrowdingScrubber
                items={hourItems}
                stepMinutes={60}
                selectedSlot={
                  selectedHourSlot ??
                  (headline.crunchHour
                    ? Number.parseInt(headline.crunchHour.label, 10)
                    : undefined)
                }
                onSelectSlot={setSelectedHourSlot}
                ariaLabel="Network crowding by hour of day"
              />
            </div>
          </section>
        ) : null}

        <section aria-label="Crowding by day of week" className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              The hybrid-work week (Mon–Sun)
            </h2>
            {headline.busiestDay && headline.quietestDay ? (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Peak {headline.busiestDay.label} ({headline.busiestDay.avgPct}%) ·
                Low {headline.quietestDay.label} ({headline.quietestDay.avgPct}%)
              </span>
            ) : null}
          </div>
          <div className="space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            {data.byDayOfWeek.map((d) => {
              const widthPct =
                d.sampleCount > 0
                  ? Math.max(4, Math.round((d.avgPct / maxDowPct) * 100))
                  : 0;
              return (
                <div
                  key={d.dow}
                  className="flex items-center gap-3 font-mono text-xs tabular-nums"
                >
                  <span className="w-8 shrink-0 text-[var(--text-muted)]">
                    {d.label}
                  </span>
                  <div className="h-3 flex-1 overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                    <div
                      className="h-full bg-[var(--train-ink)]"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right font-semibold text-[var(--text-primary)]">
                    {d.avgPct}%
                  </span>
                  <span className="w-16 shrink-0 text-right text-[10px] text-[var(--text-muted)]">
                    {d.busyRatePct}% busy
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Seasonal Calendar + Sunday Cancellation Gap */}
      <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
        <section aria-label="Seasonal crowding calendar" className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Month-by-month seasonality
            </h2>
            {activeMonth ? (
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
                {activeMonth.label} ·{" "}
                <span className="font-semibold">{activeMonth.avgPct}%</span>
              </span>
            ) : null}
          </div>
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <StationAreaChart
              items={monthItems}
              selectedSlot={activeMonth?.slot ?? null}
              onSelectSlot={setSelectedMonthSlot}
              ariaLabel="Network seasonal crowding by month"
            />
          </div>
        </section>

        {reliability.hasData && reliability.byDayOfWeek.length > 0 ? (
          <section
            aria-label="Cancellations by day of week"
            className="space-y-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                The Sunday cancellation gap
              </h2>
              {reliability.sundayMultiplier != null &&
              reliability.sundayMultiplier >= 1.2 ? (
                <span className="font-mono text-[11px] text-[var(--signal-crimson)]">
                  Sun {reliability.sundayMultiplier}× weekday rate
                </span>
              ) : null}
            </div>
            <div className="space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              {reliability.byDayOfWeek.map((d) => {
                const widthPct =
                  d.cancelRatePct > 0
                    ? Math.max(4, Math.round((d.cancelRatePct / maxCancelPct) * 100))
                    : 0;
                return (
                  <div
                    key={`rel-dow-${d.dow}`}
                    className="flex items-center gap-3 font-mono text-xs tabular-nums"
                  >
                    <span className="w-8 shrink-0 text-[var(--text-muted)]">
                      {d.label}
                    </span>
                    <div className="h-3 flex-1 overflow-hidden rounded-[1px] bg-[var(--bg-subtle)]">
                      <div
                        className="h-full"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor:
                            d.dow === 6
                              ? "var(--signal-crimson)"
                              : "var(--train-ink)",
                        }}
                      />
                    </div>
                    <span className="w-11 shrink-0 text-right font-semibold text-[var(--text-primary)]">
                      {d.cancelRatePct}%
                    </span>
                    <span className="w-16 shrink-0 text-right text-[10px] text-[var(--text-muted)]">
                      {d.dr15OrCancelPct}% 15m+
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>

      {/* 5. Busiest & Quietest Lines */}
      {(data.busiestRoutes.length > 0 || data.quietestRoutes.length > 0) ? (
        <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
          <section aria-label="Most crowded routes" className="space-y-3">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Busiest routes
            </h2>
            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {data.busiestRoutes.map((r) => (
                <Link
                  key={`busy-${r.corridorSlug}-${r.tocCode}`}
                  href={`/crowding/${r.corridorSlug}/history`}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--text-primary)]">
                      {r.routeLabel}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {r.operatorShortName} · {r.busyRatePct}% busy
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {r.avgPct}%
                  </span>
                </Link>
              ))}
            </div>
          </section>

          <section aria-label="Quietest routes" className="space-y-3">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Quietest major routes
            </h2>
            <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
              {data.quietestRoutes.map((r) => (
                <Link
                  key={`quiet-${r.corridorSlug}-${r.tocCode}`}
                  href={`/crowding/${r.corridorSlug}/history`}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--text-primary)]">
                      {r.routeLabel}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {r.operatorShortName} · {r.samples.toLocaleString("en-GB")} runs
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {r.avgPct}%
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {/* 6. Operator League Table (Crowding + On time ≤3m + Cancelled + 15m+/canc + Short-formed) */}
      {data.byOperator.length > 0 ? (
        <section
          aria-label="Operator crowding and reliability comparison"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8"
        >
          <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
            Operators: crowding &amp; reliability
          </h2>
          <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="table-wrapper">
              <table className="raily-table text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Operator
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                      Mean load
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                      Busy (≥70%)
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                      On time (≤3m)
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                      Cancelled
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                      15m+ / canc
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Short-formed
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.byOperator.map((op) => {
                    const isFilteredOp = toc === op.tocCode;
                    return (
                    <tr
                      key={op.tocCode}
                      className={isFilteredOp ? "bg-[var(--bg-subtle)]/70" : undefined}
                    >
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          aria-pressed={isFilteredOp}
                          onClick={() =>
                            void applyFilters(
                              isFilteredOp ? "all" : op.tocCode,
                              dow,
                              timeBand,
                              year,
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-2 font-medium text-[var(--text-primary)] hover:underline"
                        >
                          <OperatorLogo tocCode={op.tocCode} size="xs" />
                          <span>{op.name}</span>
                          {isFilteredOp ? (
                            <span className="font-mono text-[10px] font-normal text-[var(--text-muted)]">
                              · Filtered (clear)
                            </span>
                          ) : null}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {op.avgPct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.busyRatePct}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                        {op.onTime3mPct != null ? `${op.onTime3mPct}%` : "–"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.cancelRatePct != null ? `${op.cancelRatePct}%` : "–"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.dr15OrCancelPct != null ? `${op.dr15OrCancelPct}%` : "–"}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.shortFormRatePct != null ? `${op.shortFormRatePct}%` : "–"}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      {/* 7. Most Disrupted Major Stations (≥100 trains/day) */}
      {reliability.hasData && reliability.worstMajorStations.length > 0 ? (
        <section
          aria-label="Most disrupted major stations"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Most disrupted major stations
            </h2>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              ≥100 trains/day · last 30d
            </span>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {reliability.worstMajorStations.map((st, idx) => (
              <Link
                key={st.code}
                href={`/station/${encodeURIComponent(st.code)}`}
                className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
              >
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <span className="w-5 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                    {idx + 1}.
                  </span>
                  <span className="truncate font-medium text-[var(--text-primary)]">
                    {st.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                    {st.avgDailyCalls}/day
                  </span>
                </div>
                <div className="flex shrink-0 items-baseline gap-3 font-mono tabular-nums">
                  <span className="font-semibold text-[var(--signal-crimson)]">
                    {st.cancelRatePct}% cancelled
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {st.delayRatePct}% delayed
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
