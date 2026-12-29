"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { JourneyServiceRow } from "@/lib/queries/journey";
import { formatDuration, formatTimeHm, trainClassToSlug } from "@/lib/format";
import {
  partitionTripsByNow,
  type DayCadenceSummary,
} from "@/lib/rail/cadence";
import { replaceUrlParams } from "@/lib/url-state";
import {
  DelayRepayBadge,
  FormationBadge,
  PlatformTag,
  StatusBadge,
} from "./Badges";
import { CadenceStrip } from "./CadenceStrip";
import { OperatorLogo } from "./OperatorLogo";
import { SaveTripButton } from "./SaveTripButton";
import { SortableTable, type SortableColumn } from "./SortableTable";

export type JourneyFilter =
  | "upcoming"
  | "previous"
  | "all"
  | "claimable"
  | "delayed15"
  | "cancelled";

export function JourneyServicesExplorer({
  services,
  fromCode,
  fromName,
  toCode,
  toName,
  initialFilter,
  initialOperator = "ALL",
  syncToUrl = false,
  mode = "day",
  selectedDate,
  todayUk,
  nowIso,
  cadence,
}: {
  services: JourneyServiceRow[];
  fromCode?: string;
  fromName: string;
  toCode?: string;
  toName: string;
  initialFilter?: JourneyFilter;
  initialOperator?: string;
  syncToUrl?: boolean;
  mode?: "day" | "window";
  selectedDate?: string | null;
  todayUk?: string;
  nowIso?: string;
  cadence?: DayCadenceSummary | null;
}) {
  const isDayMode = mode === "day" && Boolean(selectedDate && todayUk && nowIso);
  const partition = useMemo(() => {
    if (!isDayMode || !selectedDate || !nowIso) {
      return null;
    }
    return partitionTripsByNow(services, selectedDate, new Date(nowIso));
  }, [isDayMode, services, selectedDate, nowIso]);

  const defaultFilter: JourneyFilter =
    partition?.isToday && partition.upcoming.length > 0 ? "upcoming" : "all";

  const [filter, setFilter] = useState<JourneyFilter>(() => {
    if (initialFilter) return initialFilter;
    return defaultFilter;
  });
  const [operatorFilter, setOperatorFilter] = useState<string>(initialOperator);

  function syncUrl(nextFilter: JourneyFilter, nextOperator: string) {
    if (!syncToUrl) return;
    replaceUrlParams({
      filter: nextFilter !== defaultFilter ? nextFilter : null,
      toc: nextOperator !== "ALL" ? nextOperator : null,
      dr: null,
    });
  }

  const activeFilter: JourneyFilter =
    !partition?.isToday && (filter === "upcoming" || filter === "previous")
      ? "all"
      : filter;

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
    let all = 0;
    for (const s of services) {
      if (operatorFilter !== "ALL" && s.tocCode !== operatorFilter) continue;
      all += 1;
      if (!s.isFuture && s.delayRepayEligible) claimable += 1;
      if (!s.isCancelled && (s.arrivalDelayMin ?? 0) >= 15) delayed15 += 1;
      if (s.isCancelled || s.isPartCancelled) cancelled += 1;
    }
    const upcoming =
      partition?.upcoming.filter(
        (s) => operatorFilter === "ALL" || s.tocCode === operatorFilter,
      ).length ?? 0;
    const previous =
      partition?.previous.filter(
        (s) => operatorFilter === "ALL" || s.tocCode === operatorFilter,
      ).length ?? 0;
    return { upcoming, previous, all, claimable, delayed15, cancelled };
  }, [services, operatorFilter, partition]);

  const filtered = useMemo(() => {
    const matchesOp = (s: JourneyServiceRow) =>
      operatorFilter === "ALL" || s.tocCode === operatorFilter;

    if (partition && activeFilter === "upcoming") {
      return partition.upcoming.filter(matchesOp);
    }
    if (partition && activeFilter === "previous") {
      return partition.previous.filter(matchesOp);
    }
    if (activeFilter === "all" && partition?.isToday) {
      return [...partition.upcoming, ...partition.previous].filter(matchesOp);
    }

    return services.filter((s) => {
      if (!matchesOp(s)) return false;
      if (activeFilter === "claimable") return !s.isFuture && s.delayRepayEligible;
      if (activeFilter === "delayed15") {
        return !s.isCancelled && (s.arrivalDelayMin ?? 0) >= 15;
      }
      if (activeFilter === "cancelled") {
        return s.isCancelled || s.isPartCancelled;
      }
      return true;
    });
  }, [services, partition, activeFilter, operatorFilter]);

  const tabs: Array<{ id: JourneyFilter; label: string; count: number }> = [
    ...(partition?.isToday
      ? [
          { id: "upcoming" as const, label: "Upcoming", count: counts.upcoming },
          { id: "previous" as const, label: "Earlier today", count: counts.previous },
          { id: "all" as const, label: "All today", count: counts.all },
        ]
      : [{ id: "all" as const, label: "All trains", count: counts.all }]),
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
      render: (r) => {
        const href =
          fromCode && toCode
            ? `/train/${encodeURIComponent(r.rid)}?from=${encodeURIComponent(fromCode)}&to=${encodeURIComponent(toCode)}`
            : `/train/${encodeURIComponent(r.rid)}`;
        return (
          <div>
            <Link
              href={href}
              className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {formatTimeHm(r.scheduledDeparture)}
            </Link>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <span>{r.serviceDate}</span>
              {r.headcode ? <span className="font-mono">· {r.headcode}</span> : null}
              {r.depPlatform ? (
                <>
                  <span>·</span>
                  <PlatformTag
                    platform={r.depPlatform}
                    source={r.depPlatformSource}
                  />
                </>
              ) : null}
            </p>
          </div>
        );
      },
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
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            {r.trainClass ? (
              <Link
                href={`/train-class/${trainClassToSlug(r.trainClass)}`}
                className="hover:text-[var(--text-primary)] hover:underline"
              >
                {r.trainClass}
              </Link>
            ) : null}
            <FormationBadge
              carriageCount={r.carriageCount}
              usualCarriages={r.usualCarriages}
              delta={r.formationDelta}
            />
            {r.uidPpmPct != null && (r.uidEvaluatedRuns ?? 0) > 0 ? (
              <span
                title={`30-day UID reliability (n = ${r.uidEvaluatedRuns})`}
                className="font-mono text-[11px]"
              >
                · {r.uidPpmPct.toFixed(0)}% 30d
              </span>
            ) : null}
            {!r.trainClass && r.carriageCount == null && r.uidPpmPct == null ? (
              <span>-</span>
            ) : null}
          </div>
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
            isUnconfirmed={r.status === "unconfirmed"}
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
    ...(fromCode && toCode
      ? [
          {
            key: "pin",
            label: "Pin",
            type: "text" as const,
            align: "right" as const,
            sortable: false,
            mobileRole: "summary" as const,
            render: (r: JourneyServiceRow) => {
              const depHm = formatTimeHm(r.scheduledDeparture);
              if (depHm === "-") return null;
              return (
                <SaveTripButton
                  compact
                  trip={{
                    uid: r.uid,
                    depTimeHm: depHm,
                    fromCode,
                    fromName,
                    toCode,
                    toName,
                    tocCode: r.tocCode,
                    operatorShortName: r.operatorShortName,
                    trainOriginName: r.trainOriginName,
                    trainDestName: r.trainDestName,
                  }}
                />
              );
            },
          },
        ]
      : []),
  ];

  const nextTrain = partition?.upcoming[0] ?? null;

  return (
    <div className="space-y-4">
      {isDayMode && cadence && selectedDate && todayUk ? (
        <CadenceStrip
          cadence={cadence}
          selectedDate={selectedDate}
          todayUk={todayUk}
          nowIso={nowIso}
          upcomingCount={partition?.upcoming.length ?? 0}
          previousCount={partition?.previous.length ?? 0}
          nextTrain={
            nextTrain
              ? {
                  rid: nextTrain.rid,
                  scheduledDeparture: nextTrain.scheduledDeparture,
                  isCancelled: nextTrain.isCancelled,
                  status: nextTrain.status,
                  depPlatform: nextTrain.depPlatform,
                }
              : null
          }
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((tab) => {
            const active = tab.id === activeFilter;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setFilter(tab.id);
                  syncUrl(tab.id, operatorFilter);
                }}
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
              onChange={(e) => {
                const next = e.target.value;
                setOperatorFilter(next);
                syncUrl(filter, next);
              }}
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
        persistKey="journey-services"
        initialLimit={40}
        emptyMessage={
          activeFilter === "upcoming"
            ? "No more direct departures remaining today."
            : "No direct trains matched this filter."
        }
        mobileDetailsLabel="Train & duration"
      />
    </div>
  );
}
