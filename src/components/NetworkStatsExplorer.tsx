"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { NetworkCrowdingStatsResult } from "@/lib/queries/stats";
import { OperatorLogo } from "./OperatorLogo";
import { StationAreaChart } from "./StationAreaChart";
import { TrainSilhouette } from "./TrainSilhouette";
import {
  DOW_FILTER_OPTIONS,
  INLINE_SELECT_CLASS,
  TIME_BAND_FILTER_OPTIONS,
  formatMonthTickLabel,
  formatYearMonthLabel,
} from "./crowdingChartHelpers";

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
  const [selectedMonthSlot, setSelectedMonthSlot] = useState<number | null>(
    null,
  );
  const reqSeqRef = useRef(0);

  async function applyFilters(
    nextToc: string,
    nextDow: string,
    nextTimeBand: string,
    nextYear: string,
  ) {
    const seq = ++reqSeqRef.current;
    setToc(nextToc);
    setDow(nextDow);
    setTimeBand(nextTimeBand);
    setYear(nextYear);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        toc: nextToc,
        dow: nextDow,
        timeBand: nextTimeBand,
        year: nextYear,
      });
      const res = await fetch(`/api/commute/stats?${sp.toString()}`);
      if (res.ok && seq === reqSeqRef.current) {
        const json = (await res.json()) as NetworkCrowdingStatsResult;
        setData(json);
        setSelectedMonthSlot(null);
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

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

  const { headline } = data;
  const maxDowPct = Math.max(
    1,
    ...data.byDayOfWeek.map((d) => d.avgPct),
  );

  return (
    <div className="space-y-10">
      {/* Inline customizable filter strip */}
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

        {(toc !== "all" || dow !== "all" || timeBand !== "all" || year !== "all") ? (
          <button
            type="button"
            onClick={() => void applyFilters("all", "all", "all", "all")}
            className="cursor-pointer text-xs text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
          >
            Reset
          </button>
        ) : null}
      </div>

      {/* Answer-First Headline Facts */}
      <div
        className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 transition-opacity ${
          loading ? "opacity-50" : "opacity-100"
        }`}
      >
        <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Observations
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {headline.totalSamples.toLocaleString()}
          </p>
        </div>

        <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Mean load
          </p>
          <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
            {headline.overallAvgPct != null ? `${headline.overallAvgPct}%` : "-"}
            {headline.busyRatePct != null ? (
              <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                ({headline.busyRatePct}% busy)
              </span>
            ) : null}
          </p>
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
              <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                ({headline.tueThuAvgPct}% vs {headline.monFriAvgPct}%)
              </span>
            </p>
          </div>
        ) : null}

        {headline.busiestMonth ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Peak month
            </p>
            <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
              {formatYearMonthLabel(headline.busiestMonth.yearMonth, true)}{" "}
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                ({headline.busiestMonth.avgPct}%)
              </span>
            </p>
          </div>
        ) : null}
      </div>

      {/* 1. Work-From-Home Curve + 2. Seasonal Calendar */}
      <div className="grid gap-8 md:grid-cols-2">
        <section aria-label="Crowding by day of week" className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              The WFH curve (Mon–Sun)
            </h2>
            {headline.busiestDay && headline.quietestDay ? (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Peak {headline.busiestDay.label} ({headline.busiestDay.avgPct}%) · Low{" "}
                {headline.quietestDay.label} ({headline.quietestDay.avgPct}%)
              </span>
            ) : null}
          </div>
          <div className="space-y-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            {data.byDayOfWeek.map((d) => {
              const widthPct =
                d.sampleCount > 0 ? Math.max(4, Math.round((d.avgPct / maxDowPct) * 100)) : 0;
              return (
                <div
                  key={d.dow}
                  className="flex items-center gap-3 text-xs font-mono tabular-nums"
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
      </div>

      {/* 3. Busiest & Quietest Lines */}
      {(data.busiestRoutes.length > 0 || data.quietestRoutes.length > 0) ? (
        <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
          <section aria-label="Most crowded routes" className="space-y-3">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Busiest lines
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
                      {r.operatorShortName} · {r.samples.toLocaleString()} runs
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
              Quietest major lines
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
                      {r.operatorShortName} · {r.samples.toLocaleString()} runs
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

      {/* 4. Biggest Carriage Gaps + 5. Where Trains Empty Out */}
      {(data.carriageImbalance.length > 0 || data.biggestDrops.length > 0) ? (
        <div className="grid gap-8 border-t border-[var(--border-subtle)] pt-8 md:grid-cols-2">
          {data.carriageImbalance.length > 0 ? (
            <section aria-label="Biggest carriage imbalances" className="space-y-3">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Biggest coach-to-coach spreads
              </h2>
              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {data.carriageImbalance.map((item) => (
                  <details
                    key={`gap-${item.corridorSlug}-${item.stationName}`}
                    className="group py-2.5 text-xs"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 transition-opacity hover:opacity-80 [&::-webkit-details-marker]:hidden">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">
                          {item.stationName}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {item.routeLabel} · C{item.busiestCoach} {item.busiestPct}% vs C
                          {item.quietestCoach} {item.quietestPct}%
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {item.spreadPct}% gap
                      </span>
                    </summary>
                    <div className="pt-3">
                      <TrainSilhouette
                        coaches={item.coaches.map((c) => ({
                          coachNumber: c.coachNumber,
                          loadingPct: c.avgPct,
                        }))}
                        overallPct={null}
                        carriageCount={item.coaches.length}
                        isTypical
                        size="sm"
                      />
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ) : null}

          {data.biggestDrops.length > 0 ? (
            <section aria-label="Where trains empty out" className="space-y-3">
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Where trains empty out
              </h2>
              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {data.biggestDrops.map((d) => (
                  <Link
                    key={`drop-${d.corridorSlug}-${d.fromName}-${d.toName}`}
                    href={`/crowding/${d.corridorSlug}/history`}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text-primary)]">
                        {d.fromName} → {d.toName}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {d.routeLabel} · {d.fromPct}% → {d.toPct}%
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {d.deltaPct}%
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* 6. Operator Comparison */}
      {data.byOperator.length > 0 ? (
        <section
          aria-label="Operator crowding comparison"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-8"
        >
          <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
            Operators
          </h2>
          <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <div className="table-wrapper">
              <table className="raily-table text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Operator
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Observations
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Busy (&ge;70%)
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Mean load
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.byOperator.map((op) => (
                    <tr key={op.tocCode}>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            void applyFilters(
                              toc === op.tocCode ? "all" : op.tocCode,
                              dow,
                              timeBand,
                              year,
                            )
                          }
                          className="inline-flex cursor-pointer items-center gap-2 font-medium text-[var(--text-primary)] hover:underline"
                        >
                          <OperatorLogo tocCode={op.tocCode} size="xs" />
                          <span>{op.name}</span>
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.samples.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                        {op.busyRatePct}%
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {op.avgPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
