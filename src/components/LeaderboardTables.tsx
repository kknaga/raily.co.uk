"use client";

import Link from "next/link";
import type {
  DelayedServiceRow,
  FleetReliabilityRow,
  JourneyDurationRow,
  LiveLoadingRow,
  OperatorLeaderboardRow,
  RouteLeaderboardRow,
  StationFrequencyRow,
  TrainSizeRow,
} from "@/lib/queries/leaderboards";
import { formatDuration, formatLengthMeters, formatTimeHm } from "@/lib/format";
import {
  DelayRepayBadge,
  LoadingBar,
  StatusBadge,
  TocBadge,
} from "./Badges";
import { SortableTable, type SortableColumn } from "./SortableTable";

export function RouteLeaderboardTable({
  caption,
  rows,
  mode = "delays",
}: {
  caption: string;
  rows: RouteLeaderboardRow[];
  mode?: "delays" | "cancellations" | "punctuality" | "delay_repay";
}) {
  const columns: SortableColumn<RouteLeaderboardRow>[] = [
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.originName} to ${r.destName}`,
      render: (r) => (
        <div className="min-w-[200px]">
          <Link
            href={`/route/${r.slug}`}
            className="font-medium text-[var(--text-primary)] hover:text-[#003875] hover:underline underline-offset-2 dark:hover:text-[#60A5FA]"
          >
            {r.originName} → {r.destName}
          </Link>
          <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
            {r.originCrs && r.destCrs ? (
              <span className="font-mono">
                {r.originCrs}–{r.destCrs}
              </span>
            ) : null}
            <Link
              href={`/operator/${r.tocCode}`}
              className="hover:text-[var(--text-primary)]"
            >
              {r.operatorShortName}
            </Link>
          </div>
        </div>
      ),
    },
    {
      key: "runs",
      label: "Runs",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalRuns,
      render: (r) => r.totalRuns.toLocaleString(),
    },
    {
      key: "onTime3m",
      label: "On Time (≤3m)",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.onTime3mPct,
      render: (r) => (
        <span className="font-medium text-emerald-700 dark:text-emerald-300">
          {r.onTime3mPct.toFixed(1)}%
        </span>
      ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "delayedRuns",
      label: "Delayed",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.delayedRuns,
      render: (r) => (
        <span>
          {r.delayedRuns.toLocaleString()}{" "}
          <span className="text-xs text-[var(--text-muted)]">
            ({r.totalDelayMin.toLocaleString()}m)
          </span>
        </span>
      ),
    },
    {
      key: "cancelled",
      label: "Cancelled",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.cancelRatePct,
      render: (r) => (
        <span>
          {r.cancelRatePct.toFixed(1)}%{" "}
          <span className="text-xs text-[var(--text-muted)]">
            ({r.cancelledRuns})
          </span>
        </span>
      ),
    },
    {
      key: "drEligible",
      label: "Delay Repay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.drEligibleRuns,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span className="font-semibold text-[var(--text-primary)]">
            {r.drEligibleRuns.toLocaleString()}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">
            15+:{r.dr15Runs} · 30+:{r.dr30Runs} · 60+:{r.dr60Runs}
          </span>
        </div>
      ),
    },
  ];

  const initialSortKey =
    mode === "cancellations"
      ? "cancelled"
      : mode === "punctuality"
        ? "onTime3m"
        : mode === "delay_repay"
          ? "drEligible"
          : "delayedRuns";

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => String(r.routeId)}
      initialSortKey={initialSortKey}
      initialDirection="descending"
    />
  );
}

export function OperatorLeaderboardTable({
  caption,
  rows,
  initialSortKey = "onTime3m",
}: {
  caption: string;
  rows: OperatorLeaderboardRow[];
  initialSortKey?: "onTime3m" | "cancelled" | "avgDelay" | "drEligible";
}) {
  const columns: SortableColumn<OperatorLeaderboardRow>[] = [
    {
      key: "operator",
      label: "Operator",
      type: "text",
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <TocBadge code={r.tocCode} />
          <div>
            <Link
              href={`/operator/${r.tocCode}`}
              className="font-medium text-[var(--text-primary)] hover:text-[#003875] hover:underline underline-offset-2 dark:hover:text-[#60A5FA]"
            >
              {r.name}
            </Link>
            <p className="text-xs text-[var(--text-muted)]">
              Delay Repay {r.delayRepayMin}+ min
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "runs",
      label: "Services",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalRuns,
      render: (r) => r.totalRuns.toLocaleString(),
    },
    {
      key: "onTime3m",
      label: "On Time (≤3m)",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.onTime3mPct,
      render: (r) => (
        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
          {r.onTime3mPct.toFixed(1)}%
        </span>
      ),
    },
    {
      key: "ppm",
      label: "Within 5m",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.onTime5mPct,
      render: (r) => `${r.onTime5mPct.toFixed(1)}%`,
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "cancelled",
      label: "Cancel Rate",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.cancelRatePct,
      render: (r) =>
        `${r.cancelRatePct.toFixed(1)}% (${r.cancelledRuns.toLocaleString()})`,
    },
    {
      key: "drEligible",
      label: "DR Eligible",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.drEligibleRuns,
      render: (r) => r.drEligibleRuns.toLocaleString(),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.tocCode}
      initialSortKey={initialSortKey}
      initialDirection="descending"
    />
  );
}

export function DelayedServicesTable({
  caption,
  rows,
}: {
  caption: string;
  rows: DelayedServiceRow[];
}) {
  const columns: SortableColumn<DelayedServiceRow>[] = [
    {
      key: "service",
      label: "Service",
      type: "text",
      sortable: true,
      sortValue: (r) => r.headcode ?? r.uid,
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[#003875] hover:underline underline-offset-2 dark:text-[#60A5FA]"
          >
            {r.headcode ?? r.uid}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {r.serviceDate} · {formatTimeHm(r.scheduledDeparture)}
          </p>
        </div>
      ),
    },
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          {r.routeSlug ? (
            <Link
              href={`/route/${r.routeSlug}`}
              className="font-medium text-[var(--text-primary)] hover:underline underline-offset-2"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {r.operatorShortName}
            {r.trainClass ? ` · ${r.trainClass}` : ""}
            {r.reasonText ? ` · ${r.reasonText}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "delay",
      label: "Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.delayMin,
      render: (r) => (
        <StatusBadge delayMin={r.delayMin} isCancelled={r.isCancelled} />
      ),
    },
    {
      key: "dr",
      label: "Delay Repay",
      type: "text",
      align: "right",
      sortable: false,
      render: (r) => (
        <DelayRepayBadge
          tier={r.delayRepayTier}
          eligible={r.delayRepayEligible}
        />
      ),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey="delay"
      initialDirection="descending"
    />
  );
}

export function JourneyDurationTable({
  caption,
  rows,
  initialDirection = "descending",
}: {
  caption: string;
  rows: JourneyDurationRow[];
  initialDirection?: "ascending" | "descending";
}) {
  const columns: SortableColumn<JourneyDurationRow>[] = [
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.originName} to ${r.destName}`,
      render: (r) => (
        <div>
          <Link
            href={`/route/${r.slug}`}
            className="font-medium text-[var(--text-primary)] hover:text-[#003875] hover:underline underline-offset-2 dark:hover:text-[#60A5FA]"
          >
            {r.originName} → {r.destName}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {r.operatorShortName}
            {r.originCrs && r.destCrs ? ` · ${r.originCrs}–${r.destCrs}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "avgDuration",
      label: "Avg Duration",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgDurationMin,
      render: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {formatDuration(r.avgDurationMin)}
        </span>
      ),
    },
    {
      key: "minDuration",
      label: "Fastest",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.minDurationMin,
      render: (r) => formatDuration(r.minDurationMin),
    },
    {
      key: "maxDuration",
      label: "Longest",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.maxDurationMin,
      render: (r) => formatDuration(r.maxDurationMin),
    },
    {
      key: "runs",
      label: "Runs",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalRuns,
      render: (r) => r.totalRuns.toLocaleString(),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => String(r.routeId)}
      initialSortKey="avgDuration"
      initialDirection={initialDirection}
    />
  );
}

export function TrainSizeTable({
  caption,
  rows,
  initialDirection = "descending",
}: {
  caption: string;
  rows: TrainSizeRow[];
  initialDirection?: "ascending" | "descending";
}) {
  const columns: SortableColumn<TrainSizeRow>[] = [
    {
      key: "service",
      label: "Service & Route",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              href={`/train/${encodeURIComponent(r.rid)}`}
              className="font-mono text-xs font-semibold text-[#003875] hover:underline underline-offset-2 dark:text-[#60A5FA]"
            >
              {r.headcode ?? r.uid}
            </Link>
            <span className="text-xs text-[var(--text-muted)]">
              {r.operatorShortName}
            </span>
          </div>
          {r.routeSlug ? (
            <Link
              href={`/route/${r.routeSlug}`}
              className="mt-0.5 block text-sm font-medium text-[var(--text-primary)] hover:underline underline-offset-2"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="mt-0.5 block text-sm font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "class",
      label: "Rolling Stock",
      type: "text",
      sortable: true,
      sortValue: (r) => r.trainClass ?? "",
      render: (r) => (
        <div>
          <span className="font-medium text-[var(--text-primary)]">
            {r.trainClass ?? "-"}
          </span>
          {r.unitNumbers.length > 0 ? (
            <p className="font-mono text-xs text-[var(--text-muted)]">
              {r.unitNumbers.join(" + ")}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "carriages",
      label: "Carriages",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.carriageCount,
      render: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {r.carriageCount} cars
        </span>
      ),
    },
    {
      key: "seats",
      label: "Seats",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalSeats ?? 0,
      render: (r) =>
        r.totalSeats != null ? r.totalSeats.toLocaleString() : "-",
    },
    {
      key: "length",
      label: "Train Length",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalLengthMm ?? 0,
      render: (r) => formatLengthMeters(r.totalLengthMm),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey="carriages"
      initialDirection={initialDirection}
    />
  );
}

export function FleetReliabilityTable({
  caption,
  rows,
}: {
  caption: string;
  rows: FleetReliabilityRow[];
}) {
  const columns: SortableColumn<FleetReliabilityRow>[] = [
    {
      key: "class",
      label: "Train Class",
      type: "text",
      sortable: true,
      sortValue: (r) => r.trainClass,
      render: (r) => (
        <div>
          <span className="font-semibold text-[var(--text-primary)]">
            {r.trainClass}
          </span>
          <p className="text-xs text-[var(--text-muted)]">
            {r.tocCodes.join(", ") || "-"}
            {r.fleetIds.length > 0 ? ` · ${r.fleetIds.join(", ")}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "runs",
      label: "Runs",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalRuns,
      render: (r) => r.totalRuns.toLocaleString(),
    },
    {
      key: "onTime",
      label: "On Time (≤3m)",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.onTime3mPct,
      render: (r) => (
        <span className="font-semibold text-emerald-700 dark:text-emerald-300">
          {r.onTime3mPct.toFixed(1)}%
        </span>
      ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "cancelRate",
      label: "Cancel Rate",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.cancelRatePct,
      render: (r) => `${r.cancelRatePct.toFixed(1)}%`,
    },
    {
      key: "capacity",
      label: "Avg Formation",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgSeats ?? 0,
      render: (r) =>
        r.avgCarriages != null
          ? `${r.avgCarriages} cars${r.avgSeats ? ` · ${r.avgSeats} seats` : ""}`
          : "-",
    },
    {
      key: "defects",
      label: "Reported Defects",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalDefects,
      render: (r) => (
        <span>
          {r.totalDefects.toLocaleString()}{" "}
          <span className="text-xs text-[var(--text-muted)]">
            ({r.runsWithDefects} runs)
          </span>
        </span>
      ),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.trainClass}
      initialSortKey="runs"
      initialDirection="descending"
    />
  );
}

export function LiveLoadingTable({
  caption,
  rows,
}: {
  caption: string;
  rows: LiveLoadingRow[];
}) {
  const columns: SortableColumn<LiveLoadingRow>[] = [
    {
      key: "service",
      label: "Service & Route",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              href={`/train/${encodeURIComponent(r.rid)}`}
              className="font-mono text-xs font-semibold text-[#003875] hover:underline underline-offset-2 dark:text-[#60A5FA]"
            >
              {r.headcode ?? r.uid}
            </Link>
            <TocBadge code={r.tocCode} label={r.operatorShortName} />
          </div>
          {r.routeSlug ? (
            <Link
              href={`/route/${r.routeSlug}`}
              className="mt-1 block font-medium text-[var(--text-primary)] hover:underline underline-offset-2"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="mt-1 block font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "location",
      label: "Last Reported At",
      type: "text",
      sortable: true,
      sortValue: (r) => r.liveLoadingLocation ?? "",
      render: (r) => (
        <div>
          <span>{r.liveLoadingLocation ?? "En route"}</span>
          {r.liveLoadingUpdatedAt ? (
            <p className="text-xs text-[var(--text-muted)]">
              {formatTimeHm(r.liveLoadingUpdatedAt)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "coaches",
      label: "Coach Breakdown",
      type: "text",
      sortable: false,
      render: (r) =>
        r.coaches.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {r.coaches.map((c) => (
              <span
                key={c.coachNumber}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
              >
                {c.coachNumber}:{c.loadingPct}%
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">
            Train-level only
          </span>
        ),
    },
    {
      key: "loading",
      label: "Loading %",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.liveLoadingPct,
      render: (r) => (
        <div className="flex justify-end">
          <LoadingBar pct={r.liveLoadingPct} />
        </div>
      ),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey="loading"
      initialDirection="descending"
      emptyMessage="No services with live Darwin loading telemetry recorded yet."
    />
  );
}

export function StationFrequencyTable({
  caption,
  rows,
  initialDirection = "descending",
}: {
  caption: string;
  rows: StationFrequencyRow[];
  initialDirection?: "ascending" | "descending";
}) {
  const columns: SortableColumn<StationFrequencyRow>[] = [
    {
      key: "station",
      label: "Station",
      type: "text",
      sortable: true,
      sortValue: (r) => r.stationName,
      render: (r) => (
        <div>
          <span className="font-medium text-[var(--text-primary)]">
            {r.stationName}
          </span>
          <span className="ml-2 font-mono text-xs text-[var(--text-muted)]">
            {r.crs ?? r.tiploc}
          </span>
        </div>
      ),
    },
    {
      key: "perDay",
      label: "Trains / Day",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgCallsPerDay,
      render: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {r.avgCallsPerDay.toLocaleString()}
        </span>
      ),
    },
    {
      key: "totalCalls",
      label: "Total Calls",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.totalCalls,
      render: (r) => r.totalCalls.toLocaleString(),
    },
    {
      key: "origins",
      label: "Origins / Dest",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.originCount + r.destCount,
      render: (r) => (
        <span className="text-xs text-[var(--text-muted)]">
          {r.originCount.toLocaleString()} / {r.destCount.toLocaleString()}
        </span>
      ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "cancelled",
      label: "Cancelled Calls",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => r.cancelledCalls,
      render: (r) => r.cancelledCalls.toLocaleString(),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.tiploc}
      initialSortKey="perDay"
      initialDirection={initialDirection}
    />
  );
}
