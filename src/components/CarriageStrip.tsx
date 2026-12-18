"use client";

import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type {
  CoachCrowdingPoint,
  CorridorServiceCrowding,
} from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";
import { TrainSilhouette } from "./TrainSilhouette";
import { TrainStopProgression } from "./TrainStopProgression";

export { TrainSilhouette };

export function AllCarriagesGrid({
  coaches,
  isTypical = false,
  compact = false,
}: {
  coaches: CoachCrowdingPoint[];
  isTypical?: boolean;
  compact?: boolean;
}) {
  return (
    <TrainSilhouette
      coaches={coaches}
      overallPct={null}
      isTypical={isTypical}
      size={compact ? "sm" : "md"}
    />
  );
}

export function TrainCrowdingRow({
  service,
  showDestination = false,
  compact = false,
}: {
  service: CorridorServiceCrowding;
  showDestination?: boolean;
  compact?: boolean;
}) {
  const depLabel = formatTimeHm(
    service.actualDeparture ?? service.scheduledDeparture,
  );
  const arrLabel = formatTimeHm(
    service.actualArrival ?? service.scheduledArrival,
  );
  const isDelayed =
    service.depDelayMin != null &&
    service.depDelayMin > 1 &&
    !service.isCancelled;
  const isLive =
    service.crowdingTier === "live_coaches" ||
    service.crowdingTier === "live_train";
  const isTypical =
    service.crowdingTier === "typical_coaches" ||
    service.crowdingTier === "typical_train";

  const hasDetails =
    service.coaches.length > 0 ||
    service.segmentStops.length > 0 ||
    service.totalSeats != null;

  const metaNote = service.isCancelled
    ? null
    : isLive && service.weighedAtName
      ? `Live · weighed at ${service.weighedAtName}${
          service.weighedAtAgoMin != null
            ? service.weighedAtAgoMin === 0
              ? " just now"
              : ` ${service.weighedAtAgoMin}m ago`
            : ""
        }`
      : null;

  const rowHeader = (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
          <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
            {depLabel}
          </span>
          {isDelayed ? (
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              +{service.depDelayMin}m
            </span>
          ) : null}
          {showDestination ? (
            <span className="truncate font-medium text-[var(--text-primary)]">
              → {service.trainDestName}
            </span>
          ) : arrLabel !== "-" ? (
            <span className="font-mono tabular-nums text-[var(--text-muted)]">
              → {arrLabel}
            </span>
          ) : null}
          {service.depPlatform ? (
            <span className="font-mono text-[var(--text-muted)]">
              Plat {service.depPlatform}
            </span>
          ) : null}
          <span className="truncate text-[var(--text-muted)]">
            {service.operatorShortName}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 font-mono text-xs tabular-nums">
          {service.isCancelled ? (
            <span className="text-[var(--text-muted)]">Cancelled</span>
          ) : service.overallPct != null ? (
            <span
              className={`font-semibold ${
                isLive ? "text-[var(--live-ink)]" : "text-[var(--text-primary)]"
              }`}
            >
              {service.overallPct}%
              {isTypical ? (
                <span className="ml-1 font-normal text-[var(--text-muted)]">
                  typ
                </span>
              ) : null}
            </span>
          ) : null}
          {hasDetails && !service.isCancelled ? (
            <ChevronDown
              className="h-3.5 w-3.5 text-[var(--text-muted)] transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          ) : null}
        </div>
      </div>

      <TrainSilhouette
        coaches={service.coaches}
        overallPct={service.overallPct}
        typicalOverallPct={service.typicalOverallPct}
        carriageCount={service.carriageCount}
        isTypical={isTypical}
        isCancelled={service.isCancelled}
        size={compact ? "sm" : "md"}
      />

      {metaNote ? (
        <p className="text-[11px] font-medium text-[var(--live-ink)]">
          {metaNote}
        </p>
      ) : null}
    </div>
  );

  if (!hasDetails || service.isCancelled) {
    return <div className="py-4">{rowHeader}</div>;
  }

  return (
    <details className="group py-4">
      <summary className="cursor-pointer list-none select-none transition-opacity hover:opacity-85 [&::-webkit-details-marker]:hidden">
        {rowHeader}
      </summary>

      <div className="mt-3.5 space-y-4 border-t border-[var(--border-subtle)] pt-3.5">
        {service.coaches.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5">
            {service.coaches.map((c, idx) => {
              const attrs: string[] = [];
              if (c.coachClass) attrs.push(c.coachClass);
              if (c.toiletType) {
                attrs.push(
                  c.toiletType.toLowerCase().includes("access")
                    ? "Accessible WC"
                    : "WC",
                );
              }
              return (
                <div
                  key={`${c.coachNumber}-det-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      Coach {c.coachNumber}
                    </span>
                    {attrs.length > 0 ? (
                      <p className="truncate text-[10px] text-[var(--text-muted)]">
                        {attrs.join(" · ")}
                      </p>
                    ) : c.typicalPct != null && !isTypical ? (
                      <p className="text-[10px] text-[var(--text-muted)]">
                        usually {c.typicalPct}%
                      </p>
                    ) : null}
                  </div>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      isLive
                        ? "text-[var(--live-ink)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    {c.loadingPct}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {service.segmentStops.length > 0 ? (
          <TrainStopProgression stops={service.segmentStops} />
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span>
            {service.trainOriginName} → {service.trainDestName}
            {service.totalSeats ? ` · ${service.totalSeats} seats` : ""}
          </span>
          <Link
            href={`/train/${encodeURIComponent(service.rid)}`}
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            Train details →
          </Link>
        </div>
      </div>
    </details>
  );
}
