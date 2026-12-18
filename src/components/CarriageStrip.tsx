"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type {
  CoachCrowdingPoint,
  CorridorServiceCrowding,
} from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";
import { RouteStopSpine } from "./RouteStopSpine";
import { TrainSilhouette } from "./TrainSilhouette";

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

type ViewpointMode = "expected" | "live" | "peak";

export function TrainCrowdingRow({
  service,
  showDestination = false,
  fromName,
  toName,
  compact = false,
}: {
  service: CorridorServiceCrowding;
  showDestination?: boolean;
  fromName?: string;
  toName?: string;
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

  const hasUpstreamLiveAndExpected = Boolean(
    !service.isCancelled &&
      service.liveNow &&
      !service.liveNow.isAtOrigin &&
      service.expectedAtBoard,
  );
  const hasUsefulPeak = Boolean(
    hasUpstreamLiveAndExpected &&
      service.peakOnTrip &&
      service.expectedAtBoard &&
      service.peakOnTrip.stationName !== service.expectedAtBoard.stationName &&
      service.peakOnTrip.pct > service.expectedAtBoard.pct + 3,
  );

  const [viewpoint, setViewpoint] = useState<ViewpointMode>("expected");

  let displayedCoaches = service.coaches;
  let displayedOverallPct = service.overallPct;
  let displayedTypicalOverall = service.typicalOverallPct;
  let displayedIsTypical =
    service.crowdingTier === "typical_coaches" ||
    service.crowdingTier === "typical_train";
  let statusBadge: "live" | "expected" | "usual" | "peak" | "none" = "none";

  if (hasUpstreamLiveAndExpected && service.expectedAtBoard && service.liveNow) {
    if (viewpoint === "expected") {
      displayedCoaches =
        service.expectedAtBoard.coaches.length > 0
          ? service.expectedAtBoard.coaches
          : service.coaches.map((c) => ({
              coachNumber: c.coachNumber,
              loadingPct: c.typicalPct ?? c.loadingPct,
              coachClass: c.coachClass,
              toiletType: c.toiletType,
              toiletStatus: c.toiletStatus,
            }));
      displayedOverallPct = service.expectedAtBoard.pct;
      displayedTypicalOverall = null;
      displayedIsTypical = true;
      statusBadge = service.expectedAtBoard.isLiveAdjusted ? "expected" : "usual";
    } else if (viewpoint === "peak" && service.peakOnTrip) {
      displayedCoaches =
        service.peakOnTrip.coaches.length > 0
          ? service.peakOnTrip.coaches
          : service.coaches;
      displayedOverallPct = service.peakOnTrip.pct;
      displayedTypicalOverall = null;
      displayedIsTypical = !service.peakOnTrip.isLive;
      statusBadge = service.peakOnTrip.isLive ? "live" : "peak";
    } else {
      displayedCoaches = service.liveNow.coaches;
      displayedOverallPct = service.liveNow.pct;
      displayedIsTypical = false;
      statusBadge = "live";
    }
  } else if (
    !service.isCancelled &&
    (service.crowdingTier === "live_coaches" ||
      service.crowdingTier === "live_train")
  ) {
    statusBadge = "live";
  } else if (!service.isCancelled && displayedOverallPct != null) {
    statusBadge = "usual";
  }

  const hasDetails =
    displayedCoaches.length > 0 ||
    service.segmentStops.length > 0 ||
    service.totalSeats != null;

  // Concise 1-line journey start -> board -> alight -> terminus locator
  const boardStop = service.segmentStops.find((s) => s.isOrigin);
  const alightStop = service.segmentStops.find((s) => s.isDest);
  const boardLabel = fromName ?? boardStop?.stationName;
  const alightLabel = toName ?? alightStop?.stationName;
  const startsEarlier =
    boardLabel &&
    service.trainOriginName.toLowerCase() !== boardLabel.toLowerCase();
  const endsLater =
    alightLabel &&
    service.trainDestName.toLowerCase() !== alightLabel.toLowerCase();

  const rowHeader = (
    <div className="space-y-2.5">
      {/* Top Row: Departure, route/operator & overall % + live/expected tag */}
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
          ) : displayedOverallPct != null ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              {statusBadge === "live" ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                  aria-hidden="true"
                />
              ) : null}
              <span>{displayedOverallPct}%</span>
              <span
                className={`font-sans text-[11px] font-normal ${
                  statusBadge === "live"
                    ? "text-[var(--live-ink)]"
                    : "text-[var(--text-muted)]"
                }`}
              >
                {statusBadge === "live"
                  ? "Live"
                  : statusBadge === "expected"
                    ? "Expected"
                    : statusBadge === "peak"
                      ? "Peak"
                      : "Usual"}
              </span>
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

      {/* Crisp 1-line Journey Locator */}
      {!compact ? (
        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
          {showDestination ? (
            <>
              {startsEarlier ? `${service.trainOriginName} ··· ` : ""}
              <span className="font-medium text-[var(--text-primary)]">
                {boardLabel ?? service.trainOriginName}
              </span>
              {" ━━━ "}
              {service.trainDestName}
            </>
          ) : boardLabel && alightLabel ? (
            <>
              {startsEarlier ? `${service.trainOriginName} ··· ` : ""}
              <span className="font-medium text-[var(--text-primary)]">
                {boardLabel}
              </span>
              {" ━━━ "}
              <span className="font-medium text-[var(--text-primary)]">
                {alightLabel}
              </span>
              {endsLater ? ` ··· ${service.trainDestName}` : ""}
            </>
          ) : (
            `${service.trainOriginName} ━━━ ${service.trainDestName}`
          )}
        </p>
      ) : null}

      {/* Viewpoint Switcher: Reality (upstream live) vs. Expectation (when approaching) */}
      {hasUpstreamLiveAndExpected && service.expectedAtBoard && service.liveNow ? (
        <div
          className="flex flex-wrap items-center gap-1"
          onClick={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setViewpoint("expected");
            }}
            aria-pressed={viewpoint === "expected"}
            className={`cursor-pointer rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              viewpoint === "expected"
                ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Expected at {service.expectedAtBoard.stationName} ({service.expectedAtBoard.pct}%)
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setViewpoint("live");
            }}
            aria-pressed={viewpoint === "live"}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              viewpoint === "live"
                ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--live-ink)] hover:border-[var(--live-ink)]"
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
              aria-hidden="true"
            />
            Live at {service.liveNow.stationName} ({service.liveNow.pct}%)
          </button>
          {hasUsefulPeak && service.peakOnTrip ? (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setViewpoint("peak");
              }}
              aria-pressed={viewpoint === "peak"}
              className={`cursor-pointer rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                viewpoint === "peak"
                  ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Peak · {service.peakOnTrip.stationName} ({service.peakOnTrip.pct}%)
            </button>
          ) : null}
        </div>
      ) : null}

      <TrainSilhouette
        coaches={displayedCoaches}
        overallPct={displayedOverallPct}
        typicalOverallPct={displayedTypicalOverall}
        carriageCount={service.carriageCount}
        isTypical={displayedIsTypical}
        isCancelled={service.isCancelled}
        size={compact ? "sm" : "md"}
      />

      {/* Lean clarity caption explaining source of numbers */}
      {!service.isCancelled &&
      (service.liveNow || statusBadge === "expected") ? (
        <p className="text-[11px] text-[var(--text-muted)]">
          {viewpoint === "expected" && service.expectedAtBoard?.isLiveAdjusted ? (
            <>
              Expected at {service.expectedAtBoard.stationName} (adjusted{" "}
              {service.expectedAtBoard.adjustmentPct! > 0
                ? `+${service.expectedAtBoard.adjustmentPct}%`
                : `${service.expectedAtBoard.adjustmentPct}%`}{" "}
              from{" "}
              <span className="font-medium text-[var(--live-ink)]">
                live {service.liveNow?.pct}% at {service.liveNow?.stationName}
              </span>
              )
            </>
          ) : service.liveNow ? (
            <span className="inline-flex items-center gap-1 font-medium text-[var(--live-ink)]">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                aria-hidden="true"
              />
              Live · weighed at {service.liveNow.stationName}
              {service.liveNow.agoMin != null
                ? service.liveNow.agoMin === 0
                  ? " just now"
                  : ` ${service.liveNow.agoMin}m ago`
                : ""}
            </span>
          ) : null}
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
        {displayedCoaches.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-5">
            {displayedCoaches.map((c, idx) => {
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
                    ) : c.typicalPct != null && !displayedIsTypical ? (
                      <p className="text-[10px] text-[var(--text-muted)]">
                        usual {c.typicalPct}%
                      </p>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    {c.loadingPct}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {service.segmentStops.length > 0 ? (
          <RouteStopSpine stops={service.segmentStops} />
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
