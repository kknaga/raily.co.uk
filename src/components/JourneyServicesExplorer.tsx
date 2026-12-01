"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { JourneyServiceRow } from "@/lib/queries/journey";
import { formatDuration, formatTimeHm, trainClassToSlug } from "@/lib/format";
import { DelayRepayBadge, StatusBadge } from "./Badges";
import { OperatorLogo } from "./OperatorLogo";
import { SortableTable, type SortableColumn } from "./SortableTable";

type JourneyFilter = "all" | "claimable" | "delayed15" | "cancelled";

export function JourneyServicesExplorer({
  services,
  fromName,
  toName,
  initialFilter = "all",
}: {
  services: JourneyServiceRow[];
  fromName: string;
  toName: string;
  initialFilter?: JourneyFilter;
}) {
  const [filter, setFilter] = useState<JourneyFilter>(initialFilter);
  const [operatorFilter, setOperatorFilter] = useState<string>("ALL");

  const operatorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of services) {
      if (!map.has(s.tocCode)) {
        map.set(s.tocCode, s.operatorShortName);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [services]);

  const counts = useMemo(() => {
    let claimable = 0;
    let delayed15 = 0;
    let cancelled = 0;
    for (const s of services) {
      if (operatorFilter !== "ALL" && s.tocCode !== operatorFilter) continue;
      if (!s.isFuture && s.delayRepayEligible) claimable += 1;
      if (!s.isCancelled && (s.arrivalDelayMin ?? 0) >= 15) delayed15 += 1;
      if (s.isCancelled || s.isPartCancelled) cancelled += 1;
    }
    const baseTotal =
      operatorFilter === "ALL"
        ? services.length
        : services.filter((s) => s.tocCode === operatorFilter).length;
    return { all: baseTotal, claimable, delayed15, cancelled };
  }, [services, operatorFilter]);

  const filtered = useMemo(() => {
    return services.filter((s) => {
      if (operatorFilter !== "ALL" && s.tocCode !== operatorFilter) {
        return false;
      }
      if (filter === "claimable") return !s.isFuture && s.delayRepayEligible;
      if (filter === "delayed15") {
        return !s.isCancelled && (s.arrivalDelayMin ?? 0) >= 15;
      }
      if (filter === "cancelled") {
        return s.isCancelled || s.isPartCancelled;
      }
      return true;
    });
  }, [services, filter, operatorFilter]);

  const tabs: Array<{ id: JourneyFilter; label: string; count: number }> = [
    { id: "all", label: "All trains", count: counts.all },
    { id: "claimable", label: "Delay Repay eligible", count: counts.claimable },
    { id: "delayed15", label: "Delayed 15m+", count: counts.delayed15 },
    { id: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  const columns: SortableColumn<JourneyServiceRow>[] = [
    {
      key: "departure",
      label: `Departs ${fromName}`,
      mobileLabel: "Departure",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.serviceDate} ${r.scheduledDeparture ?? ""}`,
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {formatTimeHm(r.scheduledDeparture)}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {r.serviceDate}
            {r.headcode ? ` · ${r.headcode}` : ""}
            {r.depPlatform ? ` · Plat ${r.depPlatform}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "arrival",
      label: `Arrives ${toName}`,
      mobileLabel: "Arrival",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.scheduledArrival ?? "",
      render: (r) => (
        <div>
          <span className="font-medium text-[var(--text-primary)]">
            {formatTimeHm(r.scheduledArrival)}
          </span>
          {!r.isCancelled && r.actualArrival ? (
            <span className="ml-1.5 text-xs text-[var(--text-muted)]">
              (act {formatTimeHm(r.actualArrival)})
            </span>
          ) : null}
          <p className="text-xs text-[var(--text-muted)]">
            {r.arrPlatform ? `Plat ${r.arrPlatform}` : "Arrival"}
            {!r.isExactRoute
              ? ` · Train: ${r.trainOriginName} → ${r.trainDestName}`
              : ""}
          </p>
        </div>
      ),
    },
    {
      key: "operator",
      label: "Operator & Train",
      type: "text",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => `${r.operatorShortName} ${r.trainClass ?? ""}`,
      render: (r) => (
        <div>
          <Link
            href={`/operator/${r.tocCode}`}
            className="inline-flex items-center gap-1.5 font-medium hover:underline"
          >
            <OperatorLogo tocCode={r.tocCode} size="xs" />
            <span>{r.operatorShortName}</span>
          </Link>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {r.trainClass ? (
              <Link
                href={`/train-class/${trainClassToSlug(r.trainClass)}`}
                className="hover:text-[var(--text-primary)] hover:underline"
              >
                {r.trainClass}
              </Link>
            ) : (
              "-"
            )}
            {r.carriageCount ? ` · ${r.carriageCount} carriages` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "duration",
      label: "Duration",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.actualDurationMin ?? r.scheduledDurationMin ?? 0,
      render: (r) =>
        formatDuration(r.actualDurationMin ?? r.scheduledDurationMin),
    },
    {
      key: "delay",
      label: "Status / Delay",
      mobileLabel: "Status",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
      sortValue: (r) => (r.isCancelled ? 9999 : (r.arrivalDelayMin ?? -999)),
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <StatusBadge
            delayMin={r.arrivalDelayMin}
            isCancelled={r.isCancelled}
            isPartCancelled={r.isPartCancelled}
            status={r.status}
          />
          {r.reasonText ? (
            <span className="max-w-[220px] truncate text-[11px] text-[var(--text-muted)]">
              {r.reasonText}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "dr",
      label: "Delay Repay",
      type: "text",
      align: "right",
      sortable: false,
      mobileRole: "summary",
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <DelayRepayBadge
            tier={r.delayRepayTier}
            eligible={r.delayRepayEligible}
            thresholdMin={r.delayRepayThresholdMin}
            isCancelled={r.isCancelled || r.isPartCancelled}
            isFuture={r.isFuture}
            isRunning={r.status === "running"}
          />
          {r.delayRepayEligible && !r.isFuture ? (
            <a
              href={r.claimUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-semibold text-[var(--rail-blue)] hover:underline"
            >
              Claim with {r.operatorShortName} →
            </a>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
                    ? "inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                    : "inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
                }
              >
                <span>{tab.label}</span>
                <span className="tabular-nums opacity-75">({tab.count})</span>
              </button>
            );
          })}
        </div>

        {operatorOptions.length > 1 ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor="journey-operator-filter"
              className="text-xs font-medium text-[var(--text-muted)]"
            >
              Operator
            </label>
            <select
              id="journey-operator-filter"
              value={operatorFilter}
              onChange={(e) => setOperatorFilter(e.target.value)}
              className="min-h-10 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-1 text-base font-medium text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-9 sm:text-xs"
            >
              <option value="ALL">All operators</option>
              {operatorOptions.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <SortableTable
        caption={`Direct trains from ${fromName} to ${toName}`}
        rows={filtered}
        columns={columns}
        rowKey={(r) => r.rid}
        emptyMessage="No direct trains matched this filter."
        mobileDetailsLabel="Train & duration"
      />
    </div>
  );
}
