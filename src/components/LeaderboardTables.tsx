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
import {
  formatDuration,
  formatLengthMeters,
  formatTimeHm,
  formatTrainClassSubtitle,
  trainClassToSlug,
} from "@/lib/format";
import {
  formatFormationHeadline,
  formatFormationSeats,
} from "@/lib/rail/formations";
import { resolveOperator } from "@/lib/rail/operators";
import {
  DelayRepayBadge,
  LoadingBar,
  StatusBadge,
} from "./Badges";
import { OperatorLogo } from "./OperatorLogo";
import { SortableTable, type SortableColumn } from "./SortableTable";

function OperatorInlineLink({
  tocCode,
  label,
}: {
  tocCode: string;
  label: string;
}) {
  return (
    <Link
      href={`/operator/${tocCode}`}
      className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)]"
    >
      <OperatorLogo tocCode={tocCode} size="xs" />
      <span>{label}</span>
    </Link>
  );
}

function getUniqueOperatorCodes(tocCodes: string[]): string[] {
  const seenNames = new Set<string>();
  const unique: string[] = [];
  for (const code of tocCodes) {
    const name = resolveOperator(code).name;
    if (!seenNames.has(name)) {
      seenNames.add(name);
      unique.push(code);
    }
  }
  return unique;
}

export function RouteLeaderboardTable({
  caption,
  rows,
  mode = "delays",
  hideOperatorLogo = false,
  emptyMessage,
}: {
  caption: string;
  rows: RouteLeaderboardRow[];
  mode?: "delays" | "cancellations" | "punctuality" | "delay_repay";
  hideOperatorLogo?: boolean;
  emptyMessage?: string;
}) {
  const columns: SortableColumn<RouteLeaderboardRow>[] = [
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} to ${r.destName}`,
      render: (r) => (
        <div className="md:min-w-[200px]">
          <Link
            href={`/route/${r.slug}`}
            className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {r.originName} → {r.destName}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            {r.originCrs && r.destCrs ? (
              <span className="font-mono">
                {r.originCrs}–{r.destCrs}
              </span>
            ) : null}
            {r.isCircular ? (
              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide">
                Circular
              </span>
            ) : null}
            {hideOperatorLogo ? (
              <Link
                href={`/operator/${r.tocCode}`}
                className="hover:text-[var(--text-primary)]"
              >
                {r.operatorShortName}
              </Link>
            ) : (
              <OperatorInlineLink
                tocCode={r.tocCode}
                label={r.operatorShortName}
              />
            )}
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
      mobileRole: "detail",
      sortValue: (r) => r.evaluatedRuns || r.totalRuns,
      render: (r) => (r.evaluatedRuns || r.totalRuns).toLocaleString("en-GB"),
    },
    {
      key: "ppm",
      label: "PPM",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole:
        mode === "cancellations" || mode === "punctuality"
          ? "summary"
          : "detail",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.ppmPct : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? (
          <div className="inline-flex flex-col items-end">
            <span className="font-medium text-[var(--signal-green)]">
              {r.ppmPct.toFixed(1)}%
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {r.onTime3mPct.toFixed(1)}% ≤3m
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole:
        mode === "delays" || mode === "punctuality" || mode === "delay_repay"
          ? "summary"
          : "detail",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.avgDelayMin : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? `${r.avgDelayMin.toFixed(1)}m` : "-",
    },
    {
      key: "delayedRuns",
      label: "Delayed",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: mode === "delays" ? "summary" : "detail",
      sortValue: (r) => r.delayedRuns,
      render: (r) => (
        <span>
          {r.delayedRuns.toLocaleString("en-GB")}{" "}
          <span className="text-xs text-[var(--text-muted)]">
            ({r.totalDelayMin.toLocaleString("en-GB")}m)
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
      mobileRole: mode === "cancellations" ? "summary" : "detail",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.cancelRatePct : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? (
          <div className="inline-flex flex-col items-end">
            <span>{r.cancelRatePct.toFixed(1)}%</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {r.cancelledRuns} full
              {r.partCancelledRuns > 0 ? ` · ${r.partCancelledRuns} part` : ""}
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "drEligible",
      label: "Claimable",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: mode === "delay_repay" ? "summary" : "detail",
      sortValue: (r) => r.drEligibleRuns,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span className="font-semibold text-[var(--text-primary)]">
            {r.drEligibleRuns.toLocaleString("en-GB")}
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">
            15+:{r.dr15Runs} · 30+:{r.dr30Runs} · 60+:{r.dr60Runs}
            {r.cancelledRuns > 0 ? ` · Canc:${r.cancelledRuns}` : ""}
            {r.partCancelledRuns > 0 ? ` · Part:${r.partCancelledRuns}` : ""}
          </span>
        </div>
      ),
    },
  ];

  const initialSortKey =
    mode === "cancellations"
      ? "cancelled"
      : mode === "punctuality"
        ? "ppm"
        : mode === "delay_repay"
          ? "drEligible"
          : "delayedRuns";

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => `${r.routeId}-${r.tocCode}`}
      initialSortKey={initialSortKey}
      initialDirection="descending"
      emptyMessage={emptyMessage}
    />
  );
}

export function OperatorLeaderboardTable({
  caption,
  rows,
  initialSortKey = "ppm",
  emptyMessage,
}: {
  caption: string;
  rows: OperatorLeaderboardRow[];
  initialSortKey?: "ppm" | "onTime3m" | "cancelled" | "avgDelay" | "drEligible";
  emptyMessage?: string;
}) {
  const columns: SortableColumn<OperatorLeaderboardRow>[] = [
    {
      key: "operator",
      label: "Operator",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-3">
          <OperatorLogo tocCode={r.tocCode} size="sm" />
          <div className="min-w-0">
            <Link
              href={`/operator/${r.tocCode}`}
              className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {r.name}
            </Link>
            <p className="text-xs text-[var(--text-muted)]">
              <span className="font-mono">{r.tocCode}</span> ·{" "}
              {resolveOperator(r.tocCode).compensationScheme} · PPM &lt;
              {r.ppmThresholdMin}m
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
      mobileRole: "detail",
      sortValue: (r) => r.evaluatedRuns || r.totalRuns,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span>{(r.evaluatedRuns || r.totalRuns).toLocaleString("en-GB")}</span>
          {r.isLowSample ? (
            <span className="mt-0.5 rounded-[2px] border border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal-amber)]">
              Low sample
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "ppm",
      label: "PPM",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.ppmPct,
      render: (r) => (
        <span className="font-semibold text-[var(--signal-green)]">
          {r.ppmPct.toFixed(1)}%
        </span>
      ),
    },
    {
      key: "onTime3m",
      label: "Within 3m",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: initialSortKey === "onTime3m" ? "summary" : "detail",
      sortValue: (r) => r.onTime3mPct,
      render: (r) => `${r.onTime3mPct.toFixed(1)}%`,
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "cancelled",
      label: "Cancelled",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: initialSortKey === "cancelled" ? "summary" : "detail",
      sortValue: (r) => r.cancelRatePct,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span>{r.cancelRatePct.toFixed(1)}%</span>
          <span className="text-[11px] text-[var(--text-muted)]">
            {r.cancelledRuns.toLocaleString("en-GB")} full
            {r.partCancelledRuns > 0
              ? ` · ${r.partCancelledRuns.toLocaleString("en-GB")} part`
              : ""}
          </span>
        </div>
      ),
    },
    {
      key: "drEligible",
      label: "Claimable",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: initialSortKey === "drEligible" ? "summary" : "detail",
      sortValue: (r) => r.drEligibleRuns,
      render: (r) => r.drEligibleRuns.toLocaleString("en-GB"),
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
      pinLast={(r) => Boolean(r.isLowSample)}
      emptyMessage={emptyMessage}
    />
  );
}

export function DelayedServicesTable({
  caption,
  rows,
  emptyMessage,
}: {
  caption: string;
  rows: DelayedServiceRow[];
  emptyMessage?: string;
}) {
  const columns: SortableColumn<DelayedServiceRow>[] = [
    {
      key: "service",
      label: "Departure",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      mobileFullWidth: true,
      sortValue: (r) => `${r.serviceDate} ${r.scheduledDeparture ?? ""}`,
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {formatTimeHm(r.scheduledDeparture)} departure
          </Link>
          <p className="text-xs text-[var(--text-muted)]">
            {r.serviceDate}
            {r.headcode ? ` · ${r.headcode}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "route",
      label: "Route & Reason",
      type: "text",
      sortable: true,
      mobileRole: "title",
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
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <OperatorInlineLink
              tocCode={r.tocCode}
              label={r.operatorShortName}
            />
            {r.trainClass ? (
              <>
                <span>·</span>
                <Link
                  href={`/train-class/${trainClassToSlug(r.trainClass)}`}
                  className="hover:text-[var(--text-primary)]"
                >
                  {r.trainClass}
                </Link>
              </>
            ) : null}
            {r.reasonText ? <span>· {r.reasonText}</span> : null}
          </div>
        </div>
      ),
    },
    {
      key: "delay",
      label: "Delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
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
      mobileRole: "badge",
      render: (r) => (
        <DelayRepayBadge
          tier={r.delayRepayTier}
          eligible={r.delayRepayEligible}
          isCancelled={r.isCancelled}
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
      emptyMessage={emptyMessage}
    />
  );
}

export function JourneyDurationTable({
  caption,
  rows,
  initialDirection = "descending",
  emptyMessage,
}: {
  caption: string;
  rows: JourneyDurationRow[];
  initialDirection?: "ascending" | "descending";
  emptyMessage?: string;
}) {
  const columns: SortableColumn<JourneyDurationRow>[] = [
    {
      key: "route",
      label: "Route",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} to ${r.destName}`,
      render: (r) => (
        <div>
          <Link
            href={`/route/${r.slug}`}
            className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {r.originName} → {r.destName}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <OperatorInlineLink
              tocCode={r.tocCode}
              label={r.operatorShortName}
            />
            {r.originCrs && r.destCrs ? (
              <span className="font-mono">
                · {r.originCrs}–{r.destCrs}
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "avgDuration",
      label: "Avg Duration",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.avgDurationMin,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span className="font-semibold text-[var(--text-primary)]">
            {formatDuration(r.avgDurationMin)}
          </span>
          {r.durationRuns === 0 ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              Scheduled time
            </span>
          ) : r.avgScheduledDurationMin != null &&
            r.avgScheduledDurationMin !== r.avgDurationMin ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              Sched {formatDuration(r.avgScheduledDurationMin)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "minDuration",
      label: "Fastest",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.minDurationMin,
      render: (r) =>
        r.minDurationMin != null ? formatDuration(r.minDurationMin) : "-",
    },
    {
      key: "maxDuration",
      label: "Longest",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.maxDurationMin,
      render: (r) =>
        r.maxDurationMin != null ? formatDuration(r.maxDurationMin) : "-",
    },
    {
      key: "runs",
      label: "Services",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.totalRuns,
      render: (r) => r.totalRuns.toLocaleString("en-GB"),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => `${r.routeId}-${r.tocCode}`}
      initialSortKey="avgDuration"
      initialDirection={initialDirection}
      emptyMessage={emptyMessage}
    />
  );
}

export function TrainSizeTable({
  caption,
  rows,
  initialDirection = "descending",
  emptyMessage,
}: {
  caption: string;
  rows: TrainSizeRow[];
  initialDirection?: "ascending" | "descending";
  emptyMessage?: string;
}) {
  const columns: SortableColumn<TrainSizeRow>[] = [
    {
      key: "service",
      label: "Route & Service",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          {r.routeSlug ? (
            <Link
              href={`/route/${r.routeSlug}`}
              className="block font-medium text-[var(--text-primary)] hover:underline underline-offset-2"
            >
              {r.originName} → {r.destName}
            </Link>
          ) : (
            <span className="block font-medium text-[var(--text-primary)]">
              {r.originName} → {r.destName}
            </span>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <OperatorInlineLink
              tocCode={r.tocCode}
              label={r.operatorShortName}
            />
            <span>·</span>
            <Link
              href={`/train/${encodeURIComponent(r.rid)}`}
              className="text-[var(--rail-blue)] hover:underline"
            >
              {r.serviceDate}
              {r.scheduledDeparture
                ? ` · ${formatTimeHm(r.scheduledDeparture)}`
                : ""}
              {r.headcode ? ` (${r.headcode})` : ""}
            </Link>
          </div>
        </div>
      ),
    },
    {
      key: "class",
      label: "Train Class",
      type: "text",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.trainClass ?? "",
      render: (r) => (
        <div>
          {r.trainClass ? (
            <Link
              href={`/train-class/${trainClassToSlug(r.trainClass)}`}
              className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {r.trainClass}
            </Link>
          ) : (
            <span>-</span>
          )}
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
      mobileRole: "summary",
      sortValue: (r) => r.carriageCount,
      render: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {r.carriageCount}{" "}
          {r.carriageCount === 1 ? "carriage" : "carriages"}
        </span>
      ),
    },
    {
      key: "seats",
      label: "Seats",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.totalSeats ?? 0,
      render: (r) =>
        r.totalSeats != null ? r.totalSeats.toLocaleString("en-GB") : "-",
    },
    {
      key: "length",
      label: "Length",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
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
      emptyMessage={emptyMessage}
    />
  );
}

export function FleetReliabilityTable({
  caption,
  rows,
  emptyMessage,
}: {
  caption: string;
  rows: FleetReliabilityRow[];
  emptyMessage?: string;
}) {
  const columns: SortableColumn<FleetReliabilityRow>[] = [
    {
      key: "class",
      label: "Train Class",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => r.trainClass,
      render: (r) => {
        const uniqueCodes = getUniqueOperatorCodes(r.tocCodes);
        const visibleCodes = uniqueCodes.slice(0, 4);
        const extraCount = uniqueCodes.length - visibleCodes.length;
        const subtitle = formatTrainClassSubtitle(r.trainClass);
        return (
          <div>
            <Link
              href={`/train-class/${trainClassToSlug(r.trainClass)}`}
              className="font-semibold text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              {r.trainClass}
            </Link>
            {subtitle ? (
              <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                · {subtitle}
              </span>
            ) : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
              {visibleCodes.length > 0 ? (
                <>
                  {visibleCodes.map((code) => {
                    const op = resolveOperator(code);
                    return (
                      <Link
                        key={code}
                        href={`/operator/${code}`}
                        title={op.name}
                        className="inline-flex transition-opacity hover:opacity-80"
                      >
                        <OperatorLogo
                          tocCode={code}
                          size="xs"
                          decorative={false}
                        />
                      </Link>
                    );
                  })}
                  {extraCount > 0 ? (
                    <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium">
                      +{extraCount}
                    </span>
                  ) : null}
                </>
              ) : (
                <span>-</span>
              )}
              {r.fleetIds.length > 0 ? (
                <span className="font-mono text-[11px]">
                  · {r.fleetIds.join(", ")}
                </span>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      key: "runs",
      label: "Services",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.evaluatedRuns || r.totalRuns,
      render: (r) => (
        <div className="inline-flex flex-col items-end">
          <span>{r.evaluatedRuns.toLocaleString("en-GB")}</span>
          {r.totalRuns > r.evaluatedRuns ? (
            <span className="text-[11px] text-[var(--text-muted)]">
              of {r.totalRuns.toLocaleString("en-GB")} total
            </span>
          ) : null}
          {r.isLowSample ? (
            <span className="mt-0.5 rounded-[2px] border border-[var(--signal-amber)]/35 bg-[var(--signal-amber-tint)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal-amber)]">
              Low sample
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "ppm",
      label: "PPM",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.ppmPct : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? (
          <div className="inline-flex flex-col items-end">
            <span className="font-semibold text-[var(--signal-green)]">
              {r.ppmPct.toFixed(1)}%
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {r.onTime3mPct.toFixed(1)}% ≤3m
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.avgDelayMin : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? (
          `${r.avgDelayMin.toFixed(1)}m`
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "cancelRate",
      label: "Cancelled",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => (r.evaluatedRuns > 0 ? r.cancelRatePct : -1),
      render: (r) =>
        r.evaluatedRuns > 0 ? (
          <div className="inline-flex flex-col items-end">
            <span>{r.cancelRatePct.toFixed(1)}%</span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {r.cancelledRuns.toLocaleString("en-GB")} full
              {r.partCancelledRuns > 0
                ? ` · ${r.partCancelledRuns.toLocaleString("en-GB")} part`
                : ""}
            </span>
          </div>
        ) : (
          <span className="text-[var(--text-muted)]">-</span>
        ),
    },
    {
      key: "capacity",
      label: "Observed Formations",
      mobileLabel: "Formations",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.primarySeats ?? r.avgSeats ?? 0,
      render: (r) => {
        const headline = formatFormationHeadline(r.formations);
        const seatsLabel = formatFormationSeats(r.formations);
        if (headline === "-") {
          return <span className="text-[var(--text-muted)]">-</span>;
        }
        return (
          <div className="inline-flex flex-col items-end">
            <span className="font-medium text-[var(--text-primary)]">
              {headline}
            </span>
            {seatsLabel ? (
              <span className="text-[11px] text-[var(--text-muted)]">
                {seatsLabel}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "defects",
      label: "WebGemini Log Entries",
      mobileLabel: "WebGemini Logs",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.totalDefects,
      render: (r) =>
        r.totalDefects === 0 && r.runsWithDefects === 0 ? (
          <span className="text-xs text-[var(--text-muted)]">Not reported</span>
        ) : (
          <div className="inline-flex flex-col items-end">
            <span className="font-medium text-[var(--text-primary)]">
              {r.totalDefects.toLocaleString("en-GB")} unique
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              across {r.runsWithDefects.toLocaleString("en-GB")} runs
            </span>
          </div>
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
      pinLast={(r) => Boolean(r.isLowSample)}
      emptyMessage={emptyMessage}
    />
  );
}

export function LiveLoadingTable({
  caption,
  rows,
  emptyMessage = "No trains are currently reporting live carriage crowding.",
}: {
  caption: string;
  rows: LiveLoadingRow[];
  emptyMessage?: string;
}) {
  const columns: SortableColumn<LiveLoadingRow>[] = [
    {
      key: "service",
      label: "Route & Operator",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => `${r.originName} ${r.destName}`,
      render: (r) => (
        <div>
          <div className="flex items-center gap-2">
            <Link
              href={`/operator/${r.tocCode}`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <OperatorLogo tocCode={r.tocCode} size="xs" />
              <span>{r.operatorShortName}</span>
            </Link>
            <span className="text-xs text-[var(--text-muted)]">·</span>
            <Link
              href={`/train/${encodeURIComponent(r.rid)}`}
              className="text-xs font-semibold text-[var(--rail-blue)] hover:underline underline-offset-2"
            >
              Service details
            </Link>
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
      mobileLabel: "Last Reported",
      type: "text",
      sortable: true,
      mobileRole: "summary",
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
      label: "By Carriage",
      type: "text",
      sortable: false,
      mobileRole: "detail",
      mobileFullWidth: true,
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
            Whole-train figure
          </span>
        ),
    },
    {
      key: "loading",
      label: "Crowding",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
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
      emptyMessage={emptyMessage}
      mobileDetailsLabel="Carriage breakdown"
    />
  );
}

export function StationFrequencyTable({
  caption,
  rows,
  initialDirection = "descending",
  emptyMessage,
}: {
  caption: string;
  rows: StationFrequencyRow[];
  initialDirection?: "ascending" | "descending";
  emptyMessage?: string;
}) {
  const columns: SortableColumn<StationFrequencyRow>[] = [
    {
      key: "station",
      label: "Station",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => r.stationName,
      render: (r) => (
        <div>
          <Link
            href={`/station/${encodeURIComponent(r.crs ?? r.tiploc)}`}
            className="font-medium text-[var(--text-primary)] hover:text-[var(--rail-blue)] hover:underline underline-offset-2"
          >
            {r.stationName}
          </Link>
          <span className="crs-plate ml-2">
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
      mobileRole: "summary",
      sortValue: (r) => r.avgCallsPerDay,
      render: (r) => (
        <span className="font-semibold text-[var(--text-primary)]">
          {r.avgCallsPerDay.toLocaleString("en-GB")}
        </span>
      ),
    },
    {
      key: "totalCalls",
      label: "Total Calls",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.totalCalls,
      render: (r) => r.totalCalls.toLocaleString("en-GB"),
    },
    {
      key: "origins",
      label: "Starts / Ends",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.originCount + r.destCount,
      render: (r) => (
        <span className="text-xs text-[var(--text-muted)]">
          {r.originCount.toLocaleString("en-GB")} / {r.destCount.toLocaleString("en-GB")}
        </span>
      ),
    },
    {
      key: "avgDelay",
      label: "Avg Delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "summary",
      sortValue: (r) => r.avgDelayMin,
      render: (r) => `${r.avgDelayMin.toFixed(1)}m`,
    },
    {
      key: "cancelled",
      label: "Cancelled Calls",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.cancelledCalls,
      render: (r) => r.cancelledCalls.toLocaleString("en-GB"),
    },
  ];

  return (
    <SortableTable
      caption={caption}
      rows={rows}
      columns={columns}
      rowKey={(r) => r.crs ?? r.tiploc}
      initialSortKey="perDay"
      initialDirection={initialDirection}
      emptyMessage={emptyMessage}
    />
  );
}
