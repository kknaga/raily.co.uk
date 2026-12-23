"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatTimeHm } from "@/lib/format";
import type {
  StationCrowdingDetailResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { LiveRefreshButton } from "./LiveRefreshButton";
import { StationLineExplorer } from "./StationLineExplorer";
import { formatYearMonthLabel } from "./crowdingChartHelpers";

/**
 * Station-only crowding and clean upcoming departures view.
 * Contains ZERO per-carriage or train-interior metrics — carriage data belongs on trip pages.
 */
export function StationCrowdingView({
  stationLive,
  stationDetail,
  initialView,
  initialWeekMode,
  initialDayDow,
  initialCompareDow,
  initialDow,
  initialTimeBand,
  initialYear,
}: {
  stationLive: StationLiveCrowdingResult;
  stationDetail: StationCrowdingDetailResult | null;
  initialView?: "day" | "week" | "year";
  initialWeekMode?: "bars" | "overlay" | "panels";
  initialDayDow?: number | null;
  initialCompareDow?: number | null;
  initialDow?: string;
  initialTimeBand?: string;
  initialYear?: string;
}) {
  const [refreshed, setRefreshed] = useState<{
    code: string;
    data: StationLiveCrowdingResult;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refreshAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      refreshAbortRef.current = null;
    };
  }, []);

  const activeLive =
    refreshed && refreshed.code === stationLive.station.code
      ? refreshed.data
      : stationLive;
  const { stationCrowding, services } = activeLive;

  async function handleRefresh() {
    refreshAbortRef.current?.abort();
    const ac = new AbortController();
    refreshAbortRef.current = ac;
    setRefreshing(true);
    setRefreshError(null);
    try {
      const sp = new URLSearchParams({
        from: activeLive.station.code,
        limit: "12",
        fresh: "1",
        _: String(Date.now()),
      });
      const res = await fetch(`/api/commute/crowding?${sp.toString()}`, {
        cache: "no-store",
        signal: ac.signal,
      });
      if (ac.signal.aborted) return;
      if (res.ok) {
        const json = (await res.json()) as StationLiveCrowdingResult;
        setRefreshed({ code: stationLive.station.code, data: json });
      } else {
        setRefreshError("Couldn't refresh departures.");
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError" && !ac.signal.aborted) {
        setRefreshError("Couldn't refresh departures.");
      }
    } finally {
      if (refreshAbortRef.current === ac) {
        refreshAbortRef.current = null;
        setRefreshing(false);
      }
    }
  }
  const livePct = stationDetail?.livePct ?? stationCrowding.livePct;
  const typicalNowPct = stationCrowding.typicalNowPct;
  const liveUpdatedLabel =
    stationDetail?.liveUpdatedLabel ?? stationCrowding.liveUpdatedLabel;

  // Today's peak & quietest daytime slot
  const todayCurve =
    stationDetail?.byDayTimeCurves?.[stationDetail.todayDow]?.points ??
    stationDetail?.byTimeOfDay ??
    [];
  const daytimePts = todayCurve.filter(
    (p) => p.minuteOfDay >= 360 && p.minuteOfDay <= 1320,
  );
  const peakPoint =
    daytimePts.length > 0
      ? daytimePts.reduce((b, c) => (c.avgPct > b.avgPct ? c : b), daytimePts[0])
      : null;
  const quietPoint =
    daytimePts.length > 0
      ? daytimePts.reduce((b, c) => (c.avgPct < b.avgPct ? c : b), daytimePts[0])
      : null;

  // Busiest vs quietest day
  const validDays = (stationDetail?.byDayOfWeek ?? []).filter(
    (d) => d.sampleCount > 0 || d.avgPct > 0,
  );
  const sortedDays = [...validDays].sort((a, b) => a.avgPct - b.avgPct);
  const quietestDay = sortedDays[0] ?? null;
  const busiestDay = sortedDays.at(-1) ?? null;

  // Busiest vs quietest month
  const validMonths = (stationDetail?.byMonth ?? []).filter(
    (m) => m.sampleCount > 0 || m.avgPct > 0,
  );
  const sortedMonths = [...validMonths].sort((a, b) => a.avgPct - b.avgPct);
  const quietestMonth = sortedMonths[0] ?? null;
  const busiestMonth = sortedMonths.at(-1) ?? null;

  const hasHistory =
    stationCrowding.quarterHourCurve.length > 0 ||
    stationCrowding.hourlyCurve.length > 0 ||
    stationDetail != null;

  return (
    <div className="space-y-8">
      {/* 4 Station-Only Headline Cards */}
      {services.length === 0 ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {refreshError ? (
            <span role="status" className="text-xs text-[var(--text-muted)]">
              {refreshError}{" "}
              <button
                type="button"
                onClick={() => void handleRefresh()}
                className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
              >
                Retry
              </button>
            </span>
          ) : null}
          <LiveRefreshButton
            refreshing={refreshing}
            onRefresh={handleRefresh}
            label="Refresh departures"
          />
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
          <p
            className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-wider ${
              livePct != null
                ? "text-[var(--live-ink)]"
                : "text-[var(--text-muted)]"
            }`}
          >
            {livePct != null ? (
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                aria-hidden="true"
              />
            ) : null}
            {livePct != null ? "Station live" : "Typical now"}
          </p>
          <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {livePct != null
              ? `${livePct}%`
              : typicalNowPct != null
                ? `${typicalNowPct}%`
                : "-"}
          </p>
          {livePct != null && liveUpdatedLabel ? (
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              At {liveUpdatedLabel}
            </p>
          ) : null}
        </div>

        {peakPoint ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Peak today
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {peakPoint.label}{" "}
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                ({peakPoint.avgPct}%)
              </span>
            </p>
            {quietPoint ? (
              <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Quiet: {quietPoint.label} ({quietPoint.avgPct}%)
              </p>
            ) : null}
          </div>
        ) : null}

        {busiestDay && quietestDay ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Busiest vs quietest day
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {busiestDay.label} {busiestDay.avgPct}%
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              Quietest: {quietestDay.label} {quietestDay.avgPct}%
            </p>
          </div>
        ) : null}

        {busiestMonth && quietestMonth ? (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Seasonal peak
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {formatYearMonthLabel(busiestMonth.yearMonth, true)}{" "}
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                ({busiestMonth.avgPct}%)
              </span>
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              Low: {formatYearMonthLabel(quietestMonth.yearMonth, true)} (
              {quietestMonth.avgPct}%)
            </p>
          </div>
        ) : null}
      </div>

      {/* Aggregate Station Crowding Explorer (By time | By day | By month) */}
      {hasHistory ? (
        <section aria-label="Station busyness over time">
          <StationLineExplorer
            initialSnapshot={stationCrowding}
            initialDetail={stationDetail}
            code={stationLive.station.code}
            name={stationLive.station.name}
            focusMinuteOfDay={stationCrowding.atTrainMinuteOfDay}
            compact={false}
            syncToUrl
            initialView={initialView}
            initialWeekMode={initialWeekMode}
            initialDayDow={initialDayDow}
            initialCompareDow={initialCompareDow}
            initialDow={initialDow}
            initialTimeBand={initialTimeBand}
            initialYear={initialYear}
          />
        </section>
      ) : null}

      {/* Clean Departures List (NO carriage strips; links to trip page) */}
      {services.length > 0 ? (
        <section
          aria-label="Upcoming departures"
          className="space-y-3 border-t border-[var(--border-subtle)] pt-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
              Upcoming departures
            </h2>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Select a train for carriage crowding
              </span>
              <LiveRefreshButton
                refreshing={refreshing}
                onRefresh={handleRefresh}
                label="Refresh departures"
              />
            </div>
          </div>

          {refreshError ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]"
            >
              <span>{refreshError}</span>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          ) : null}

          <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {services.slice(0, 10).map((svc) => {
              const depLabel = formatTimeHm(
                svc.actualDeparture ?? svc.scheduledDeparture,
              );
              const isDelayed =
                !svc.isCancelled &&
                svc.depDelayMin != null &&
                svc.depDelayMin > 1;
              const isLive =
                !svc.isCancelled &&
                (svc.crowdingTier === "live_coaches" ||
                  svc.crowdingTier === "live_train");
              return (
                <Link
                  key={svc.rid}
                  href={`/train/${encodeURIComponent(svc.rid)}?from=${encodeURIComponent(
                    stationLive.station.code,
                  )}`}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs transition-opacity hover:opacity-75"
                >
                  <div className="flex min-w-0 items-baseline gap-2.5">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {depLabel}
                    </span>
                    {isDelayed ? (
                      <span className="font-mono text-[11px] text-[var(--signal-amber)]">
                        +{svc.depDelayMin}m
                      </span>
                    ) : null}
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      → {svc.trainDestName}
                    </span>
                    {svc.depPlatform ? (
                      <span className="shrink-0 font-mono text-[var(--text-muted)]">
                        Pl {svc.depPlatform}
                      </span>
                    ) : null}
                    <span className="hidden shrink-0 text-[var(--text-muted)] sm:inline">
                      {svc.operatorShortName}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                    {svc.isCancelled ? (
                      <span className="text-[var(--signal-crimson)]">
                        Cancelled
                      </span>
                    ) : isLive ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--live-ink)]">
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                          aria-hidden="true"
                        />
                        Live
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">
                        Scheduled
                      </span>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
