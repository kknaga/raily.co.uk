"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { TimeWindow } from "@/lib/queries/leaderboards";
import type { RouteProfileData } from "@/lib/queries/profiles";
import { partitionTripsByNow, type DayCadenceSummary } from "@/lib/rail/cadence";
import { replaceUrlParams } from "@/lib/url-state";
import { CadenceStrip } from "./CadenceStrip";
import { RouteRunsTable } from "./ProfileTables";

type RouteRun = RouteProfileData["recentRuns"][number];
type RunFilter =
  | "upcoming"
  | "previous"
  | "all"
  | "claimable"
  | "delayed15"
  | "cancelled";

export function RouteRunsExplorer({
  runs,
  selectedDate,
  todayUk,
  nowIso,
  cadence,
  routeSlug,
  originName,
  destName,
  originCode,
  destCode,
  isCircular,
  window,
  latestActiveDate,
  initialFilter,
}: {
  runs: RouteRun[];
  selectedDate: string;
  todayUk: string;
  nowIso: string;
  cadence: DayCadenceSummary;
  routeSlug: string;
  originName: string;
  destName: string;
  originCode: string;
  destCode: string;
  isCircular: boolean;
  window: TimeWindow;
  latestActiveDate: string | null;
  initialFilter?: string;
}) {
  const partition = useMemo(
    () => partitionTripsByNow(runs, selectedDate, new Date(nowIso)),
    [runs, selectedDate, nowIso],
  );

  const defaultFilter: RunFilter =
    partition.isToday && partition.upcoming.length > 0 ? "upcoming" : "all";

  const [filter, setFilter] = useState<RunFilter>(() => {
    if (
      initialFilter === "upcoming" ||
      initialFilter === "previous" ||
      initialFilter === "all" ||
      initialFilter === "claimable" ||
      initialFilter === "delayed15" ||
      initialFilter === "cancelled"
    ) {
      return initialFilter;
    }
    return defaultFilter;
  });

  const activeFilter: RunFilter =
    !partition.isToday && (filter === "upcoming" || filter === "previous")
      ? "all"
      : filter;

  const counts = useMemo(() => {
    let claimable = 0;
    let delayed15 = 0;
    let cancelled = 0;
    for (const r of runs) {
      if (!r.isFuture && r.delayRepayEligible) claimable += 1;
      if (!r.isCancelled && (r.delayMin ?? 0) >= 15) delayed15 += 1;
      if (r.isCancelled || r.isPartCancelled) cancelled += 1;
    }
    return {
      upcoming: partition.upcoming.length,
      previous: partition.previous.length,
      all: runs.length,
      claimable,
      delayed15,
      cancelled,
    };
  }, [runs, partition]);

  const filtered = useMemo(() => {
    if (activeFilter === "upcoming") return partition.upcoming;
    if (activeFilter === "previous") return partition.previous;
    if (activeFilter === "claimable") {
      return runs.filter((r) => !r.isFuture && r.delayRepayEligible);
    }
    if (activeFilter === "delayed15") {
      return runs.filter((r) => !r.isCancelled && (r.delayMin ?? 0) >= 15);
    }
    if (activeFilter === "cancelled") {
      return runs.filter((r) => r.isCancelled || r.isPartCancelled);
    }
    if (partition.isToday) {
      return [...partition.upcoming, ...partition.previous];
    }
    return runs;
  }, [runs, partition, activeFilter]);

  const tabs: Array<{ id: RunFilter; label: string; count: number }> = [
    ...(partition.isToday
      ? [
          { id: "upcoming" as const, label: "Upcoming", count: counts.upcoming },
          { id: "previous" as const, label: "Earlier today", count: counts.previous },
          { id: "all" as const, label: "All today", count: counts.all },
        ]
      : [{ id: "all" as const, label: "All services", count: counts.all }]),
    { id: "claimable", label: "Delay Repay eligible", count: counts.claimable },
    { id: "delayed15", label: "Delayed 15m+", count: counts.delayed15 },
    { id: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  const nextTrain = partition.upcoming[0] ?? null;
  const journeyHref = `/journey?from=${encodeURIComponent(originCode)}&to=${encodeURIComponent(destCode)}&date=${encodeURIComponent(selectedDate)}`;

  return (
    <div className="space-y-4">
      <CadenceStrip
        cadence={cadence}
        selectedDate={selectedDate}
        todayUk={todayUk}
        nowIso={nowIso}
        upcomingCount={partition.upcoming.length}
        previousCount={partition.previous.length}
        nextTrain={
          nextTrain
            ? {
                rid: nextTrain.rid,
                scheduledDeparture: nextTrain.scheduledDeparture,
                isCancelled: nextTrain.isCancelled,
                status: nextTrain.status,
              }
            : null
        }
      />

      {runs.length === 0 ? (
        <div className="space-y-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-sm">
          <p className="font-serif text-base font-semibold text-[var(--text-primary)]">
            {partition.isFutureDate
              ? `Advance timetable not yet published for ${selectedDate}`
              : `No trains started at ${originName} and terminated at ${destName} on ${selectedDate}`}
          </p>
          <p className="text-[var(--text-muted)]">
            {partition.isFutureDate
              ? "Live Darwin schedules cover today and near-term services as they activate. Multi-week advance timetables will populate automatically once the nightly Network Rail schedule feed lands."
              : "Some exact origin-to-destination pairs only run on weekends or during timetable variations, while longer through-trains may still call at both stations."}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {!isCircular ? (
              <Link
                href={journeyHref}
                className="inline-flex min-h-9 items-center rounded-[3px] bg-[var(--rail-blue)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
              >
                See all direct trains calling at {originName} → {destName} →
              </Link>
            ) : null}
            {latestActiveDate && latestActiveDate !== selectedDate ? (
              <Link
                rel="nofollow"
                href={`/route/${routeSlug}?window=${window}&date=${encodeURIComponent(latestActiveDate)}`}
                className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)]"
              >
                Jump to last active date ({latestActiveDate})
              </Link>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {tabs.map((tab) => {
              const active = tab.id === activeFilter;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilter(tab.id);
                    replaceUrlParams({
                      filter: tab.id !== defaultFilter ? tab.id : null,
                    });
                  }}
                  aria-pressed={active}
                  className={
                    active
                      ? "inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                      : "inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
                  }
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums opacity-75">({tab.count})</span>
                </button>
              );
            })}
          </div>

          <RouteRunsTable
            runs={filtered}
            routeContext={
              !isCircular
                ? {
                    fromCode: originCode,
                    fromName: originName,
                    toCode: destCode,
                    toName: destName,
                  }
                : undefined
            }
            emptyMessage={
              activeFilter === "upcoming"
                ? "No more scheduled departures remaining today."
                : "No matching services for this date and filter."
            }
          />
        </>
      )}
    </div>
  );
}
