"use client";

import Link from "next/link";
import type { RouteProfileData, TrainProfileData } from "@/lib/queries/profiles";
import { formatDuration, formatTimeHm } from "@/lib/format";
import { DelayRepayBadge, StatusBadge } from "./Badges";
import { SortableTable, type SortableColumn } from "./SortableTable";

type RouteRun = RouteProfileData["recentRuns"][number];
type TrainStop = TrainProfileData["stops"][number];

export function RouteRunsTable({ runs }: { runs: RouteRun[] }) {
  const columns: SortableColumn<RouteRun>[] = [
    {
      key: "date",
      label: "Date & Departure",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.serviceDate} ${r.scheduledDeparture ?? ""}`,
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
      key: "operator",
      label: "Operator & Stock",
      type: "text",
      sortable: true,
      sortValue: (r) => `${r.operatorShortName} ${r.trainClass ?? ""}`,
      render: (r) => (
        <div>
          <span className="font-medium">{r.operatorShortName}</span>
          <p className="text-xs text-[var(--text-muted)]">
            {r.trainClass ?? "-"}
            {r.carriageCount ? ` · ${r.carriageCount} cars` : ""}
            {r.totalSeats ? ` · ${r.totalSeats} seats` : ""}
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
      sortValue: (r) => r.actualDurationMin ?? r.scheduledDurationMin ?? 0,
      render: (r) =>
        formatDuration(r.actualDurationMin ?? r.scheduledDurationMin),
    },
    {
      key: "delay",
      label: "Status / Delay",
      type: "number",
      align: "right",
      sortable: true,
      sortValue: (r) => (r.isCancelled ? 9999 : (r.delayMin ?? -999)),
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <StatusBadge
            delayMin={r.delayMin}
            isCancelled={r.isCancelled}
            isPartCancelled={r.isPartCancelled}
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
      caption="Recent services and delays on this route"
      rows={runs}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey="date"
      initialDirection="descending"
    />
  );
}

export function TrainStopsTable({ stops }: { stops: TrainStop[] }) {
  const columns: SortableColumn<TrainStop>[] = [
    {
      key: "seq",
      label: "Calling Point",
      type: "number",
      sortable: true,
      sortValue: (s) => s.stopSeq,
      render: (s) => (
        <div>
          <span className="font-medium text-[var(--text-primary)]">
            {s.stationName}
          </span>
          <span className="ml-2 font-mono text-xs text-[var(--text-muted)]">
            {s.crs ?? s.tiploc}
          </span>
        </div>
      ),
    },
    {
      key: "plat",
      label: "Plat",
      type: "text",
      sortable: false,
      render: (s) => (
        <span className="font-mono text-xs text-[var(--text-muted)]">
          {s.platform ?? "-"}
        </span>
      ),
    },
    {
      key: "sched",
      label: "Scheduled",
      type: "text",
      sortable: false,
      render: (s) => (
        <span className="tabular-nums text-xs text-[var(--text-muted)]">
          {s.scheduledArr ? `Arr ${formatTimeHm(s.scheduledArr)}` : ""}
          {s.scheduledArr && s.scheduledDep ? " · " : ""}
          {s.scheduledDep ? `Dep ${formatTimeHm(s.scheduledDep)}` : ""}
        </span>
      ),
    },
    {
      key: "actual",
      label: "Actual / Est",
      type: "text",
      sortable: false,
      render: (s) => (
        <span className="tabular-nums text-xs font-medium">
          {s.actualArr ? `Arr ${formatTimeHm(s.actualArr)}` : ""}
          {s.actualArr && s.actualDep ? " · " : ""}
          {s.actualDep ? `Dep ${formatTimeHm(s.actualDep)}` : ""}
          {!s.actualArr && !s.actualDep ? "-" : ""}
        </span>
      ),
    },
    {
      key: "delay",
      label: "Delay",
      type: "number",
      align: "right",
      sortable: false,
      render: (s) => (
        <StatusBadge
          delayMin={s.delayArrMin ?? s.delayDepMin}
          isCancelled={s.isCancelled}
        />
      ),
    },
  ];

  return (
    <SortableTable
      caption="Calling points and live stop timings"
      rows={stops}
      columns={columns}
      rowKey={(s) => `${s.stopSeq}-${s.tiploc}`}
      initialSortKey="seq"
      initialDirection="ascending"
      emptyMessage="Stop-level timings have expired beyond the 90-day granular retention window."
    />
  );
}
