"use client";

import { useMemo, useState } from "react";
import type { RouteProfileData } from "@/lib/queries/profiles";
import { RouteRunsTable } from "./ProfileTables";

type RouteRun = RouteProfileData["recentRuns"][number];
type RunFilter = "all" | "claimable" | "delayed15" | "cancelled";

export function RouteRunsExplorer({ runs }: { runs: RouteRun[] }) {
  const [filter, setFilter] = useState<RunFilter>("all");

  const counts = useMemo(() => {
    let claimable = 0;
    let delayed15 = 0;
    let cancelled = 0;
    for (const r of runs) {
      if (!r.isFuture && r.delayRepayEligible) claimable += 1;
      if (!r.isCancelled && (r.delayMin ?? 0) >= 15) delayed15 += 1;
      if (r.isCancelled || r.isPartCancelled) cancelled += 1;
    }
    return { all: runs.length, claimable, delayed15, cancelled };
  }, [runs]);

  const filtered = useMemo(() => {
    if (filter === "claimable") {
      return runs.filter((r) => !r.isFuture && r.delayRepayEligible);
    }
    if (filter === "delayed15") {
      return runs.filter((r) => !r.isCancelled && (r.delayMin ?? 0) >= 15);
    }
    if (filter === "cancelled") {
      return runs.filter((r) => r.isCancelled || r.isPartCancelled);
    }
    return runs;
  }, [runs, filter]);

  const tabs: Array<{ id: RunFilter; label: string; count: number }> = [
    { id: "all", label: "All services", count: counts.all },
    { id: "claimable", label: "Delay Repay eligible", count: counts.claimable },
    { id: "delayed15", label: "Delayed 15m+", count: counts.delayed15 },
    { id: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((tab) => {
          const active = tab.id === filter;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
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

      <RouteRunsTable runs={filtered} />
    </div>
  );
}
