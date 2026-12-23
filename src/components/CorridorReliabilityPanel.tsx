"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, RotateCw } from "lucide-react";
import { formatDuration } from "@/lib/format";
import type { JourneyLookupResult } from "@/lib/queries/journey";
import type { TimeWindow } from "@/lib/queries/leaderboards";
import { formatUkDateShort } from "@/lib/rail/cadence";
import { addCalendarDays } from "@/lib/rail/operators";
import { replaceUrlParams } from "@/lib/url-state";
import { JourneyServicesExplorer } from "./JourneyServicesExplorer";
import { MetricCard } from "./MetricCard";
import { OperatorLogo } from "./OperatorLogo";
import { CorridorReliabilityBodySkeleton } from "./PageSkeletons";

const WINDOW_OPTIONS: Array<{ id: TimeWindow; label: string }> = [
  { id: "24h", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
];

export default function CorridorReliabilityPanel({
  fromCode,
  toCode,
  initialDate = null,
  initialWindow = null,
}: {
  fromCode: string;
  toCode: string;
  initialDate?: string | null;
  initialWindow?: TimeWindow | null;
}) {
  const [data, setData] = useState<JourneyLookupResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(initialDate);
  const [windowMode, setWindowMode] = useState<TimeWindow | null>(
    initialWindow && initialWindow !== "24h" ? initialWindow : null,
  );
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    const sp = new URLSearchParams({ from: fromCode, to: toCode });
    if (windowMode) {
      sp.set("window", windowMode);
    } else if (selectedDate) {
      sp.set("date", selectedDate);
    }

    fetch(`/api/corridor-reliability?${sp.toString()}`, { signal: ac.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        return (await res.json()) as JourneyLookupResult;
      })
      .then((json) => {
        if (!ac.signal.aborted) {
          setData(json);
          setError(null);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!ac.signal.aborted && (err as Error).name !== "AbortError") {
          setError("Could not load timetable and reliability data.");
          setLoading(false);
        }
      });

    return () => {
      ac.abort();
    };
  }, [fromCode, toCode, selectedDate, windowMode, reloadTick]);

  function selectDate(nextDate: string, todayUk?: string) {
    setLoading(true);
    setError(null);
    setWindowMode(null);
    setSelectedDate(nextDate);
    replaceUrlParams({
      tab: "reliability",
      window: null,
      date: todayUk && nextDate === todayUk ? null : nextDate,
    });
  }

  function selectWindow(nextWindow: TimeWindow, todayUk: string) {
    setLoading(true);
    setError(null);
    if (nextWindow === "24h") {
      setWindowMode(null);
      setSelectedDate(todayUk);
      replaceUrlParams({ tab: "reliability", window: null, date: null });
    } else {
      setWindowMode(nextWindow);
      replaceUrlParams({ tab: "reliability", window: nextWindow, date: null });
    }
  }

  function retry() {
    setLoading(true);
    setError(null);
    setReloadTick((t) => t + 1);
  }

  if (loading && !data) {
    return <CorridorReliabilityBodySkeleton />;
  }

  if (error && !data) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-5 text-xs text-[var(--text-muted)]">
        <span>{error}</span>
        <button
          type="button"
          onClick={retry}
          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const activeDate = data.date ?? data.todayUk;
  const prevDay = addCalendarDays(activeDate, -1);
  const nextDay = addCalendarDays(activeDate, 1);

  return (
    <div className={`space-y-6 ${loading ? "opacity-70 transition-opacity" : ""}`}>
      {error ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-muted)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={retry}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => selectDate(prevDay, data.todayUk)}
              aria-label={`Previous day (${prevDay})`}
              className="inline-flex min-h-9 w-9 cursor-pointer items-center justify-center rounded-l-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8 sm:w-8"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="inline-flex min-h-9 items-center border-y border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-semibold text-[var(--text-primary)] sm:min-h-8">
              {windowMode
                ? WINDOW_OPTIONS.find((w) => w.id === windowMode)?.label ?? windowMode
                : formatUkDateShort(activeDate, data.todayUk)}
            </span>
            <button
              type="button"
              onClick={() => selectDate(nextDay, data.todayUk)}
              aria-label={`Next day (${nextDay})`}
              className="inline-flex min-h-9 w-9 cursor-pointer items-center justify-center rounded-r-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8 sm:w-8"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {activeDate !== data.todayUk || windowMode ? (
            <button
              type="button"
              onClick={() => selectDate(data.todayUk, data.todayUk)}
              className="cursor-pointer text-xs font-medium text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text-primary)]"
            >
              Today
            </button>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Summary window"
          className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
        >
          {WINDOW_OPTIONS.map((opt) => {
            const active =
              windowMode === opt.id ||
              (!windowMode && opt.id === "24h" && activeDate === data.todayUk);
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectWindow(opt.id, data.todayUk)}
                className={
                  active
                    ? "inline-flex min-h-8 cursor-pointer items-center rounded-[2px] bg-[var(--train-ink)] px-2.5 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                    : "inline-flex min-h-8 cursor-pointer items-center rounded-[2px] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <section
        aria-label="Route reliability summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <MetricCard
          label="On time (PPM)"
          value={`${data.summary.ppmPct.toFixed(1)}%`}
          tone={data.summary.ppmPct >= 85 ? "good" : "default"}
          barPct={data.summary.ppmPct}
          subtext={`${data.summary.onTime3mPct.toFixed(1)}% within 3m · ${data.summary.evaluatedRuns.toLocaleString("en-GB")} runs`}
        />
        <MetricCard
          label="Mean arrival delay"
          value={`${data.summary.avgDelayMin.toFixed(1)} min`}
          tone={data.summary.avgDelayMin >= 5 ? "warn" : "default"}
          subtext={`Max +${data.summary.maxDelayMin}m · Cancelled ${data.summary.cancelRatePct.toFixed(1)}%`}
        />
        <MetricCard
          label="Delay Repay eligible"
          value={`${data.summary.drEligiblePct.toFixed(1)}%`}
          tone={data.summary.drEligiblePct >= 10 ? "warn" : "default"}
          barPct={data.summary.drEligiblePct}
          subtext={`${data.summary.drEligibleRuns.toLocaleString("en-GB")} qualifying · 15+:${data.summary.dr15Runs} · 30+:${data.summary.dr30Runs} · 60+:${data.summary.dr60Runs}`}
        />
        <MetricCard
          label="Duration"
          value={formatDuration(data.summary.avgDurationMin)}
          subtext={
            data.summary.avgScheduledDurationMin != null
              ? `Sched. ${formatDuration(data.summary.avgScheduledDurationMin)} · ${data.summary.totalRuns.toLocaleString("en-GB")} trains`
              : `${data.summary.totalRuns.toLocaleString("en-GB")} trains`
          }
        />
      </section>

      {data.services.length > 0 ? (
        <section className="space-y-3">
          <h2 className="font-serif text-lg font-semibold tracking-tight">
            Direct &amp; Through Services ({data.services.length.toLocaleString("en-GB")})
          </h2>
          <JourneyServicesExplorer
            services={data.services}
            fromCode={data.from.code}
            fromName={data.from.name}
            toCode={data.to.code}
            toName={data.to.name}
            mode={data.mode}
            selectedDate={data.date}
            todayUk={data.todayUk}
            nowIso={data.nowIso}
            cadence={data.cadence}
          />
        </section>
      ) : (
        <p className="border-t border-[var(--border-subtle)] py-6 text-xs text-[var(--text-muted)]">
          No direct services recorded for this selection.
        </p>
      )}

      {data.operators.length > 0 ? (
        <section
          aria-label="Operator compensation links"
          className="grid gap-3 border-t border-[var(--border-subtle)] pt-5 sm:grid-cols-2"
        >
          {data.operators.map((opSummary) => (
            <div
              key={opSummary.operator.code}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <OperatorLogo tocCode={opSummary.operator.code} size="sm" />
                <div className="min-w-0">
                  <Link
                    href={`/operator/${opSummary.operator.code}`}
                    className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:underline"
                  >
                    {opSummary.operator.name}
                  </Link>
                  <p className="text-xs text-[var(--text-muted)]">
                    {opSummary.operator.compensationScheme} ({opSummary.operator.delayRepayMin}m+) ·{" "}
                    {opSummary.drEligibleRuns}/{opSummary.evaluatedRuns} eligible
                  </p>
                </div>
              </div>
              <a
                href={opSummary.operator.claimUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center rounded-[3px] border border-[var(--border-control)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] hover:bg-[var(--bg-subtle)]"
              >
                Claim →
              </a>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
