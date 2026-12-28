"use client";

import Link from "next/link";
import type {
  RouteProfileData,
  StationProfileData,
  TrainClassProfileData,
  TrainProfileData,
} from "@/lib/queries/profiles";
import { formatDuration, formatTimeHm, trainClassToSlug } from "@/lib/format";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { DelayRepayBadge, StatusBadge } from "./Badges";
import { OperatorLogo } from "./OperatorLogo";
import { SaveTripButton } from "./SaveTripButton";
import { SortableTable, type SortableColumn } from "./SortableTable";

type RouteRun = RouteProfileData["recentRuns"][number];
type TrainStop = TrainProfileData["stops"][number];
type StationCall = StationProfileData["recentCalls"][number];
type ClassRun = TrainClassProfileData["recentRuns"][number];

export function RouteRunsTable({
  runs,
  routeContext,
  initialSortKey,
  initialDirection = "descending",
  emptyMessage = "No matching services in this view.",
}: {
  runs: RouteRun[];
  routeContext?: {
    fromCode: string;
    fromName: string;
    toCode: string;
    toName: string;
  };
  initialSortKey?: string;
  initialDirection?: "ascending" | "descending";
  emptyMessage?: string;
}) {
  const columns: SortableColumn<RouteRun>[] = [
    {
      key: "date",
      label: "Departure",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.serviceDate} ${r.scheduledDeparture ?? ""}`,
      render: (r) => {
        const href = routeContext
          ? `/train/${encodeURIComponent(r.rid)}?from=${encodeURIComponent(routeContext.fromCode)}&to=${encodeURIComponent(routeContext.toCode)}`
          : `/train/${encodeURIComponent(r.rid)}`;
        return (
          <div>
            <Link
              href={href}
              className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {formatTimeHm(r.scheduledDeparture)} departure
            </Link>
            <p className="text-xs text-[var(--text-muted)]">
              {r.serviceDate}
              {r.headcode ? ` · ${r.headcode}` : ""}
            </p>
          </div>
        );
      },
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
      sortValue: (r) => (r.isCancelled ? 9999 : (r.delayMin ?? -999)),
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <StatusBadge
            delayMin={r.delayMin}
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
      mobileRole: "badge",
      render: (r) => (
        <DelayRepayBadge
          tier={r.delayRepayTier}
          eligible={r.delayRepayEligible}
          isCancelled={r.isCancelled || r.delayRepayTier === "cancelled"}
          isFuture={r.isFuture}
          isRunning={r.status === "running"}
          isUnconfirmed={r.status === "unconfirmed"}
        />
      ),
    },
    ...(routeContext
      ? [
          {
            key: "pin",
            label: "Pin",
            type: "text" as const,
            align: "right" as const,
            sortable: false,
            mobileRole: "summary" as const,
            render: (r: RouteRun) => {
              const depHm = formatTimeHm(r.scheduledDeparture);
              if (depHm === "-") return null;
              return (
                <SaveTripButton
                  compact
                  trip={{
                    uid: r.uid,
                    depTimeHm: depHm,
                    fromCode: routeContext.fromCode,
                    fromName: routeContext.fromName,
                    toCode: routeContext.toCode,
                    toName: routeContext.toName,
                    tocCode: r.tocCode,
                    operatorShortName: r.operatorShortName,
                  }}
                />
              );
            },
          },
        ]
      : []),
  ];

  return (
    <SortableTable
      caption="Services and delays on this route"
      rows={runs}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey={initialSortKey}
      initialDirection={initialDirection}
      emptyMessage={emptyMessage}
      mobileDetailsLabel="Train & duration"
      persistKey="route-runs"
    />
  );
}

export function TrainStopsTable({
  stops,
  runStatus,
  nowIso,
}: {
  stops: TrainStop[];
  runStatus?: string;
  nowIso?: string;
}) {
  const nowMs = nowIso ? Date.parse(nowIso) : Number.NaN;
  const columns: SortableColumn<TrainStop>[] = [
    {
      key: "seq",
      label: "Station",
      type: "number",
      sortable: true,
      mobileRole: "title",
      sortValue: (s) => s.stopSeq,
      render: (s) => (
        <div>
          <Link
            href={`/station/${encodeURIComponent(s.crs ?? s.tiploc)}`}
            className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {s.stationName}
          </Link>
          {s.crs ? (
            <span className="crs-plate ml-2">
              {s.crs}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "plat",
      label: "Platform",
      type: "text",
      sortable: false,
      mobileRole: "detail",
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
      mobileRole: "summary",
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
      label: "Actual",
      type: "text",
      sortable: false,
      mobileRole: "summary",
      render: (s) =>
        s.isCancelled ? (
          <span className="tabular-nums text-xs text-[var(--text-muted)]">-</span>
        ) : (
          <span className="tabular-nums text-xs font-medium">
            {s.actualArr ? `Arr ${formatTimeHm(s.actualArr)}` : ""}
            {s.actualArr && s.actualDep ? " · " : ""}
            {s.actualDep ? `Dep ${formatTimeHm(s.actualDep)}` : ""}
            {!s.actualArr && !s.actualDep ? "-" : ""}
          </span>
        ),
    },
    {
      key: "crowding",
      label: "Crowding",
      type: "number",
      align: "right",
      sortable: false,
      mobileRole: "detail",
      render: (s) =>
        s.loadingPct != null ? (
          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--live-ink)]">
            {s.loadingPct}%
          </span>
        ) : (
          <span className="font-mono text-xs text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "delay",
      label: "Delay",
      type: "number",
      align: "right",
      sortable: false,
      mobileRole: "badge",
      render: (s) => {
        const stopDelay =
          s.delayArrMin != null && s.delayDepMin != null
            ? Math.max(s.delayArrMin, s.delayDepMin)
            : (s.delayArrMin ?? s.delayDepMin);
        const stopRefIso = s.scheduledArr ?? s.scheduledDep;
        const stopRefMs = stopRefIso ? Date.parse(stopRefIso) : Number.NaN;
        const isPastUnconfirmed =
          stopDelay == null &&
          !s.isCancelled &&
          (runStatus === "unconfirmed" ||
            (Number.isFinite(stopRefMs) &&
              Number.isFinite(nowMs) &&
              stopRefMs <= nowMs - 15 * 60_000));
        return (
          <StatusBadge
            delayMin={stopDelay}
            isCancelled={s.isCancelled}
            status={isPastUnconfirmed ? "unconfirmed" : undefined}
          />
        );
      },
    },
  ];

  return (
    <SortableTable
      caption="Calling points and stop timings"
      rows={stops}
      columns={columns}
      rowKey={(s) => `${s.stopSeq}-${s.tiploc}`}
      initialSortKey="seq"
      initialDirection="ascending"
      emptyMessage="Stop-level timings are retained for 90 days and have expired for this older service."
    />
  );
}

export function StationCallsTable({ calls }: { calls: StationCall[] }) {
  const columns: SortableColumn<StationCall>[] = [
    {
      key: "time",
      label: "Time",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (c) => `${c.serviceDate} ${c.scheduledTime ?? ""}`,
      render: (c) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(c.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {formatTimeHm(c.scheduledTime)}
          </Link>
          <p className="text-xs text-[var(--text-muted)]">{c.serviceDate}</p>
        </div>
      ),
    },
    {
      key: "route",
      label: "Service Route",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (c) => `${c.originName} ${c.destName}`,
      render: (c) => (
        <div>
          {c.routeSlug ? (
            <Link
              href={
                c.originName && c.destName && c.originName !== c.destName
                  ? `/crowding/${buildCorridorSlug(c.originName, c.destName)}`
                  : `/route/${c.routeSlug}`
              }
              className="font-medium text-[var(--text-primary)] hover:underline"
            >
              {c.originName} → {c.destName}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text-primary)]">
              {c.originName} → {c.destName}
            </span>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Link
              href={`/operator/${c.tocCode}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] hover:underline"
            >
              <OperatorLogo tocCode={c.tocCode} size="xs" />
              <span>{c.operatorShortName}</span>
            </Link>
            {c.trainClass ? (
              <>
                <span>·</span>
                <Link
                  href={`/train-class/${trainClassToSlug(c.trainClass)}`}
                  className="hover:underline"
                >
                  {c.trainClass}
                </Link>
              </>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "plat",
      label: "Platform",
      type: "text",
      sortable: false,
      mobileRole: "detail",
      render: (c) => (
        <span className="font-mono text-xs text-[var(--text-muted)]">
          {c.platform ?? "-"}
        </span>
      ),
    },
    {
      key: "actual",
      label: "Actual",
      type: "text",
      sortable: false,
      mobileRole: "summary",
      render: (c) => (
        <span className="tabular-nums text-xs">
          {formatTimeHm(c.actualTime)}
        </span>
      ),
    },
    {
      key: "delay",
      label: "Status",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
      sortValue: (c) => (c.isCancelled ? 9999 : (c.delayMin ?? -999)),
      render: (c) => (
        <StatusBadge
          delayMin={c.delayMin}
          isCancelled={c.isCancelled}
          status={c.status}
        />
      ),
    },
  ];

  return (
    <SortableTable
      caption="Recent services calling at this station"
      rows={calls}
      columns={columns}
      rowKey={(c) => `${c.rid}-${c.stopType}`}
      initialSortKey="time"
      initialDirection="descending"
      emptyMessage="No recent calling services recorded at this station yet."
      persistKey="station-calls"
    />
  );
}

export function TrainClassRunsTable({ runs }: { runs: ClassRun[] }) {
  const columns: SortableColumn<ClassRun>[] = [
    {
      key: "date",
      label: "Service",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => `${r.serviceDate} ${r.headcode ?? r.uid}`,
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {r.serviceDate}
            {r.headcode ? ` · ${r.headcode}` : ""}
          </Link>
          {r.unitNumbers.length > 0 ? (
            <p className="font-mono text-xs text-[var(--text-muted)]">
              {r.unitNumbers.join(" + ")}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          {r.routeSlug ? (
            <Link
              href={
                r.originName && r.destName && r.originName !== r.destName
                  ? `/crowding/${buildCorridorSlug(r.originName, r.destName)}`
                  : `/route/${r.routeSlug}`
              }
              className="font-medium text-[var(--text-primary)] hover:underline"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Link
              href={`/operator/${r.tocCode}`}
              className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] hover:underline"
            >
              <OperatorLogo tocCode={r.tocCode} size="xs" />
              <span>{r.operatorShortName}</span>
            </Link>
            {r.carriageCount ? (
              <span>· {r.carriageCount} carriages</span>
            ) : null}
            {r.totalSeats ? <span>· {r.totalSeats} seats</span> : null}
          </div>
        </div>
      ),
    },
    {
      key: "defects",
      label: "Faults",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.defectCount,
      render: (r) =>
        r.defectCount > 0 ? (
          <span className="text-xs font-semibold text-[var(--signal-amber)]">
            {r.defectCount} logged
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">None</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
      sortValue: (r) => (r.isCancelled ? 9999 : (r.delayMin ?? -999)),
      render: (r) => (
        <StatusBadge
          delayMin={r.delayMin}
          isCancelled={r.isCancelled}
          isPartCancelled={r.isPartCancelled}
          status={r.status}
        />
      ),
    },
  ];

  return (
    <SortableTable
      caption="Recent services operated by this rolling stock class"
      rows={runs}
      columns={columns}
      rowKey={(r) => r.rid}
      initialSortKey="date"
      initialDirection="descending"
      persistKey="train-class-runs"
    />
  );
}
