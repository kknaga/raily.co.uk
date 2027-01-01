"use client";

import Link from "next/link";
import {
  findQuietestStandardCoach,
  formatShortFormationCue,
  isLiveTripDelayRepayLikely,
  type TripComparisonCue,
} from "@/lib/commuter-cues";
import { formatTimeHm } from "@/lib/format";
import {
  formatDepartureCountdown,
  getTripAnchorId,
  resolveDepartureDisplay,
} from "@/lib/live-trip-display";
import type {
  LiveTripLocation,
  LiveTripSnapshot,
  LiveTripStop,
} from "@/lib/queries/live-trips";
import { SaveTripButton } from "./SaveTripButton";
import { TrainSilhouette, type TrainSilhouetteCoach } from "./TrainSilhouette";

export function formatRelativeUpdated(
  iso: string | null | undefined,
  nowMs?: number,
): string | null {
  if (!iso || nowMs == null || !Number.isFinite(nowMs)) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000));
  if (diffSec < 45) return "Updated just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Updated ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `Updated ${diffHr}h ago`;
}

function formatLocationText(loc: LiveTripLocation | null): string | null {
  if (!loc) return null;
  return loc.state === "at"
    ? `At ${loc.stationName}`
    : `Left ${loc.stationName}`;
}

function formatMinutesUntilDep(
  depIso: string | null,
  nowMs?: number,
): string | null {
  if (!depIso || nowMs == null || !Number.isFinite(nowMs)) return null;
  const ts = Date.parse(depIso);
  if (Number.isNaN(ts)) return null;
  const diffMin = Math.round((ts - nowMs) / 60_000);
  if (diffMin <= 0 || diffMin > 120) return null;
  return `in ${diffMin}m`;
}

function TrainStatusBar({
  dotColor,
  statusText,
  statusTone = "muted",
  rightText,
}: {
  dotColor?: "live" | "running" | "muted" | "crimson" | null;
  statusText?: string | null;
  statusTone?: "live" | "muted" | "crimson";
  rightText?: string | null;
}) {
  const dotClass =
    dotColor === "live"
      ? "bg-[var(--live-ink)]"
      : dotColor === "running"
        ? "border-[1.5px] border-[var(--live-ink)] bg-transparent"
        : dotColor === "crimson"
          ? "bg-[var(--signal-crimson)]"
          : "bg-[var(--text-muted)]";
  const textClass =
    statusTone === "live"
      ? "text-[var(--live-ink)]"
      : statusTone === "crimson"
        ? "text-[var(--signal-crimson)]"
        : "text-[var(--text-muted)]";

  return (
    <div className="flex h-4 items-center justify-between gap-2 text-[11px] leading-none">
      {statusText ? (
        <span
          className={`inline-flex min-w-0 items-center gap-1.5 font-medium ${textClass}`}
        >
          {dotColor ? (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
              aria-hidden="true"
            />
          ) : null}
          <span className="truncate">{statusText}</span>
        </span>
      ) : (
        <span />
      )}
      {rightText ? (
        <span className="shrink-0 font-mono tabular-nums text-[var(--text-muted)]">
          {rightText}
        </span>
      ) : null}
    </div>
  );
}

function resolveEmptyCoaches(trip: LiveTripSnapshot): TrainSilhouetteCoach[] {
  if (trip.liveCoaches.length > 0) {
    return trip.liveCoaches.map((c) => ({
      coachNumber: c.coachNumber,
      coachClass: c.coachClass ?? null,
      loadingPct: null,
    }));
  }
  if (trip.historicalCoaches && trip.historicalCoaches.length > 0) {
    return trip.historicalCoaches.map((c) => ({
      coachNumber: c.coachNumber,
      coachClass: c.coachClass ?? null,
      loadingPct: null,
    }));
  }
  if (trip.completedCoaches && trip.completedCoaches.length > 0) {
    return trip.completedCoaches.map((c) => ({
      coachNumber: c.coachNumber,
      coachClass: c.coachClass ?? null,
      loadingPct: null,
    }));
  }
  if (trip.carriageCount && trip.carriageCount > 0) {
    return Array.from({ length: trip.carriageCount }, (_, i) => ({
      coachNumber: String(i + 1),
      coachClass: null,
      loadingPct: null,
    }));
  }
  return [];
}

/**
 * Distinct, easy-to-scan train view built on the shared `<TrainSilhouette />`.
 * Every status with calling points (live, previewStop, scheduled, running,
 * completed, cancelled) renders the exact same TrainStatusBar + TrainSilhouette
 * stack so hovering any stop produces zero vertical layout shift.
 */
export function LiveTrainView({
  trip,
  nowMs,
  size = "md",
  previewStop,
  hideScheduleSummary = false,
}: {
  trip: LiveTripSnapshot;
  nowMs?: number;
  size?: "sm" | "md";
  previewStop?: LiveTripStop | null;
  hideScheduleSummary?: boolean;
}) {
  // 0. Past/Preview stop state (muted gray, non-live, identical height)
  if (previewStop && (!previewStop.isCurrent || trip.status === "completed")) {
    const rawTime = formatTimeHm(
      previewStop.actualTime ?? previewStop.scheduledTime,
    );
    const timeLabel = rawTime !== "-" ? rawTime : null;
    const statusText = `At ${previewStop.stationName}${
      previewStop.isPassed && trip.status !== "completed" ? " (past stop)" : ""
    }`;

    if (previewStop.liveCoaches && previewStop.liveCoaches.length > 0) {
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={statusText}
            rightText={timeLabel}
          />
          <TrainSilhouette
            coaches={previewStop.liveCoaches}
            palette="past"
            size={size}
            tooltipSuffix={`at ${previewStop.stationName}`}
            ariaLabel={`Carriage crowding at ${previewStop.stationName} across ${previewStop.liveCoaches.length} carriages`}
          />
        </div>
      );
    }

    if (previewStop.liveLoadingPct != null) {
      const pct = Math.max(0, Math.min(100, previewStop.liveLoadingPct));
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={statusText}
            rightText={timeLabel}
          />
          <TrainSilhouette
            coaches={[]}
            overallPct={pct}
            carriageCount={trip.carriageCount}
            topLabel={`${pct}% overall`}
            palette="past"
            size={size}
            ariaLabel={`At ${previewStop.stationName}, ${pct}% full`}
          />
        </div>
      );
    }

    if (
      !previewStop.isCancelled &&
      !previewStop.isPassed &&
      previewStop.historicalCoaches &&
      previewStop.historicalCoaches.length > 0
    ) {
      const isLiveProjected =
        previewStop.historicalEstimateSource === "live_projected";
      const basisLabel = isLiveProjected ? "Live + past" : "Past avg";
      const estStatusText = `Est. at ${previewStop.stationName}`;
      const estRightText = timeLabel
        ? `${basisLabel} · ${timeLabel}`
        : basisLabel;
      const suffix = `${isLiveProjected ? "est. (live + past)" : "past avg"} at ${previewStop.stationName}`;
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={estStatusText}
            rightText={estRightText}
          />
          <TrainSilhouette
            coaches={previewStop.historicalCoaches}
            palette="typical"
            size={size}
            tooltipSuffix={suffix}
            ariaLabel={`Estimated carriage crowding at ${previewStop.stationName} (${basisLabel.toLowerCase()}) across ${previewStop.historicalCoaches.length} carriages`}
          />
        </div>
      );
    }

    if (
      !previewStop.isCancelled &&
      !previewStop.isPassed &&
      previewStop.historicalLoadingPct != null
    ) {
      const pct = Math.max(0, Math.min(100, previewStop.historicalLoadingPct));
      const isLiveProjected =
        previewStop.historicalEstimateSource === "live_projected";
      const basisLabel = isLiveProjected ? "Live + past" : "Past avg";
      const estStatusText = `Est. at ${previewStop.stationName}`;
      const estRightText = timeLabel
        ? `${basisLabel} · ${timeLabel}`
        : basisLabel;
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={estStatusText}
            rightText={estRightText}
          />
          <TrainSilhouette
            coaches={[]}
            overallPct={pct}
            carriageCount={trip.carriageCount}
            topLabel={
              trip.carriageCount
                ? `Whole train · ${trip.carriageCount} coaches`
                : "Whole train"
            }
            palette="typical"
            size={size}
            ariaLabel={`Estimated crowding at ${previewStop.stationName}, about ${pct}% full (${basisLabel.toLowerCase()})`}
          />
        </div>
      );
    }

    const footerLabel = previewStop.isCancelled
      ? "Cancelled"
      : !previewStop.isPassed && trip.status !== "completed"
        ? "Not reached yet"
        : "No carriage reading at this stop";

    const isWholeTrainOnly =
      trip.liveCoaches.length === 0 &&
      (trip.historicalCoaches?.length ?? 0) === 0 &&
      (trip.completedCoaches?.length ?? 0) === 0 &&
      (trip.liveWholeTrainPct != null ||
        trip.historicalWholeTrainPct != null ||
        trip.completedWholeTrainPct != null);

    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="muted"
          statusText={statusText}
          rightText={timeLabel}
        />
        <TrainSilhouette
          coaches={isWholeTrainOnly ? [] : resolveEmptyCoaches(trip)}
          overallPct={null}
          carriageCount={trip.carriageCount}
          palette="past"
          size={size}
          footerLabel={footerLabel}
          ariaLabel={`At ${previewStop.stationName}, ${footerLabel.toLowerCase()}`}
        />
      </div>
    );
  }

  // 1. Live Per-Carriage View
  if (trip.status === "live" && trip.liveCoaches.length > 0) {
    const locText = formatLocationText(trip.currentLocation) ?? "Live";
    const updatedText = formatRelativeUpdated(trip.liveUpdatedAt, nowMs);
    const quietest = findQuietestStandardCoach(trip.liveCoaches);
    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="live"
          statusText={locText}
          statusTone="live"
          rightText={updatedText}
        />
        <TrainSilhouette
          coaches={trip.liveCoaches}
          overallPct={null}
          palette="capacity"
          size={size}
          highlightCoachIndex={quietest?.coachIndex ?? null}
          ariaLabel={`Live crowding across ${trip.liveCoaches.length} carriages`}
        />
      </div>
    );
  }

  // 2. Live Whole-Train View
  if (trip.status === "live" && trip.liveWholeTrainPct != null) {
    const pct = Math.max(0, Math.min(100, trip.liveWholeTrainPct));
    const locText = formatLocationText(trip.currentLocation) ?? "Live";
    const updatedText = formatRelativeUpdated(trip.liveUpdatedAt, nowMs);
    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="live"
          statusText={locText}
          statusTone="live"
          rightText={updatedText}
        />
        <TrainSilhouette
          coaches={[]}
          overallPct={pct}
          carriageCount={trip.carriageCount}
          palette="capacity"
          size={size}
        />
      </div>
    );
  }

  // 3. Non-Live Status Views
  const depIso = trip.actualDeparture ?? trip.scheduledDeparture;
  const arrIso = trip.actualArrival ?? trip.scheduledArrival;
  const depTimeText = formatTimeHm(depIso);
  const arrTimeText = formatTimeHm(arrIso);
  const inMin = formatMinutesUntilDep(depIso, nowMs);

  // 3a. Scheduled or running (without sensor)
  if (trip.status === "scheduled" || trip.status === "running") {
    const loc = formatLocationText(trip.currentLocation);
    const coachCount =
      trip.historicalCoaches && trip.historicalCoaches.length > 0
        ? trip.historicalCoaches.length
        : trip.carriageCount;
    const hasHistorical =
      (trip.historicalCoaches && trip.historicalCoaches.length > 0) ||
      trip.historicalWholeTrainPct != null;
    const statusText =
      trip.status === "running"
        ? loc
          ? `Running · ${loc}`
          : "Running"
        : hideScheduleSummary
          ? hasHistorical
            ? "Est. · Past avg"
            : "Scheduled"
          : depTimeText !== "-"
            ? `Scheduled · Departs ${depTimeText}${inMin ? ` (${inMin})` : ""}${
                trip.depPlatform ? ` · Plat ${trip.depPlatform}` : ""
              }`
            : "Scheduled today";
    const rightText =
      trip.status === "running"
        ? hasHistorical
          ? coachCount
            ? `Past avg · ${coachCount} coaches`
            : "Past avg"
          : (formatRelativeUpdated(trip.currentLocation?.timeIso, nowMs) ??
            (coachCount ? `${coachCount} coaches` : null))
        : hasHistorical && !hideScheduleSummary
          ? coachCount
            ? `Past avg · ${coachCount} coaches`
            : "Past avg"
          : coachCount
            ? `${coachCount} coaches`
            : null;

    if (trip.historicalCoaches && trip.historicalCoaches.length > 0) {
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor={trip.status === "running" ? "running" : "muted"}
            statusText={statusText}
            statusTone={trip.status === "running" ? "live" : "muted"}
            rightText={rightText}
          />
          <TrainSilhouette
            coaches={trip.historicalCoaches}
            palette="typical"
            size={size}
            ariaLabel={`Estimated crowding across ${trip.historicalCoaches.length} carriages based on past runs`}
          />
        </div>
      );
    }

    if (trip.historicalWholeTrainPct != null) {
      const pct = Math.max(0, Math.min(100, trip.historicalWholeTrainPct));
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor={trip.status === "running" ? "running" : "muted"}
            statusText={statusText}
            statusTone={trip.status === "running" ? "live" : "muted"}
            rightText={rightText}
          />
          <TrainSilhouette
            coaches={[]}
            overallPct={pct}
            carriageCount={trip.carriageCount}
            palette="typical"
            size={size}
            ariaLabel={`Whole train estimated ${pct}% full based on past runs`}
          />
        </div>
      );
    }

    if (trip.status === "scheduled") {
      const emptyCoaches = resolveEmptyCoaches(trip);
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={statusText}
            rightText={
              trip.carriageCount ? `${trip.carriageCount} coaches` : null
            }
          />
          <TrainSilhouette
            coaches={emptyCoaches}
            overallPct={null}
            carriageCount={trip.carriageCount}
            palette="past"
            size={size}
            footerLabel={
              emptyCoaches.length > 0
                ? `${emptyCoaches.length} coaches · no crowding data`
                : "No crowding data"
            }
            ariaLabel={
              emptyCoaches.length > 0
                ? `Scheduled service, ${emptyCoaches.length} carriages, no crowding data`
                : "Scheduled service, no crowding data"
            }
          />
        </div>
      );
    }

    // Running without crowding sensor or historical reading
    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="running"
          statusText={
            loc ? `${loc} · No crowding sensor` : "Running · No crowding sensor"
          }
          statusTone="live"
          rightText={
            formatRelativeUpdated(trip.currentLocation?.timeIso, nowMs) ??
            (trip.carriageCount ? `${trip.carriageCount} coaches` : null)
          }
        />
        <TrainSilhouette
          coaches={[]}
          overallPct={null}
          carriageCount={trip.carriageCount}
          palette="past"
          size={size}
          footerLabel="No crowding sensor"
          ariaLabel="Running service with no crowding sensor"
        />
      </div>
    );
  }

  // 3b. Completed service
  if (trip.status === "completed") {
    const completedStatusText =
      arrTimeText !== "-"
        ? `Completed · Arrived ${trip.to.name} at ${arrTimeText}`
        : `Completed at ${trip.to.name}`;

    if (trip.completedCoaches && trip.completedCoaches.length > 0) {
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={completedStatusText}
            rightText={`Max · ${trip.completedCoaches.length} coaches`}
          />
          <TrainSilhouette
            coaches={trip.completedCoaches}
            palette="past"
            size={size}
            tooltipSuffix="max"
            ariaLabel={`Completed run max capacity across ${trip.completedCoaches.length} carriages`}
          />
        </div>
      );
    }

    if (trip.completedWholeTrainPct != null) {
      const pct = Math.max(0, Math.min(100, trip.completedWholeTrainPct));
      return (
        <div className="space-y-2.5">
          <TrainStatusBar
            dotColor="muted"
            statusText={completedStatusText}
            rightText={
              trip.carriageCount ? `${trip.carriageCount} coaches` : null
            }
          />
          <TrainSilhouette
            coaches={[]}
            overallPct={pct}
            carriageCount={trip.carriageCount}
            pctPrefix="Max"
            palette="past"
            size={size}
            ariaLabel={`Completed run whole train max ${pct}% full`}
          />
        </div>
      );
    }

    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="muted"
          statusText={completedStatusText}
          rightText={
            trip.carriageCount ? `${trip.carriageCount} coaches` : null
          }
        />
        <TrainSilhouette
          coaches={[]}
          overallPct={null}
          carriageCount={trip.carriageCount}
          palette="past"
          size={size}
          footerLabel="No crowding recorded"
          ariaLabel="Completed run with no crowding recorded"
        />
      </div>
    );
  }

  // 3c. Cancelled / part-cancelled
  if (trip.status === "cancelled") {
    const badgeLabel = trip.isPartCancelled ? "Part-cancelled" : "Cancelled";
    const detailText = trip.cancelReason ?? "Service cancelled";
    return (
      <div className="space-y-2.5">
        <TrainStatusBar
          dotColor="crimson"
          statusText={`${badgeLabel} · ${detailText}`}
          statusTone="crimson"
          rightText={
            trip.carriageCount ? `${trip.carriageCount} coaches` : null
          }
        />
        <TrainSilhouette
          coaches={[]}
          overallPct={null}
          carriageCount={trip.carriageCount}
          isCancelled
          palette="past"
          size={size}
          ariaLabel={`${badgeLabel}: ${detailText}`}
        />
      </div>
    );
  }

  // 3d. Not running (no calling points)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-dashed border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-muted)]">
          Not running
        </span>
        <span className="truncate text-[var(--text-muted)]">
          No {trip.depTimeHm} run scheduled today
        </span>
      </div>
      {trip.carriageCount ? (
        <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
          {trip.carriageCount} coaches
        </span>
      ) : null}
    </div>
  );
}

/**
 * Reusable trip row/card used on Home ("Your trips") and Corridor live trip picker.
 */
export function LiveTripCard({
  trip,
  nowMs,
  cue,
  showRouteTitle = true,
  showSaveButton = true,
  compact = false,
}: {
  trip: LiveTripSnapshot;
  nowMs?: number;
  cue?: TripComparisonCue;
  showRouteTitle?: boolean;
  showSaveButton?: boolean;
  compact?: boolean;
}) {
  const dep = resolveDepartureDisplay(trip);
  const countdown = formatDepartureCountdown(trip, nowMs);
  const anchorId = getTripAnchorId(trip);
  const quietestCue =
    trip.status === "live" && trip.liveCoaches.length > 0
      ? findQuietestStandardCoach(trip.liveCoaches)
      : null;
  const shortFormCue = formatShortFormationCue(
    trip.carriageCount,
    trip.usualCarriages,
  );
  const showDelayRepayLink = isLiveTripDelayRepayLikely(trip);
  const isCancelledTrip = trip.isCancelled || trip.status === "cancelled";
  const comparisonNote = cue?.overtakeLabel ?? cue?.quieterWaitLabel ?? null;
  const hasFooterCues = Boolean(
    (isCancelledTrip && cue?.nextRunning) ||
      (!isCancelledTrip && quietestCue) ||
      (!isCancelledTrip && comparisonNote) ||
      showDelayRepayLink,
  );

  const tripId = trip.rid ?? trip.uid;
  const tripHref = `/train/${encodeURIComponent(tripId)}?from=${encodeURIComponent(trip.from.code)}&to=${encodeURIComponent(trip.to.code)}`;

  const countdownClass =
    countdown?.tone === "due"
      ? "font-semibold text-[var(--live-ink)]"
      : countdown?.tone === "soon"
        ? "font-medium text-[var(--text-primary)]"
        : "text-[var(--text-muted)]";

  const hasDest = Boolean(trip.trainDestName?.trim());
  const hasOperator = Boolean(trip.operatorShortName?.trim());

  return (
    <article
      data-trip-anchor={anchorId}
      className="group relative -mx-3 space-y-3 rounded-md px-3 py-4 transition-colors hover:bg-[var(--bg-subtle,rgba(0,0,0,0.02))]"
    >
      <Link
        href={tripHref}
        className="absolute inset-0 z-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text-primary)]"
        aria-label={`${trip.status === "live" ? "View live train" : "View train"} ${trip.from.name} to ${trip.to.name} at ${dep.scheduledHm}${dep.showStruckScheduled && dep.actualHm ? `, expected ${dep.actualHm}` : ""}${trip.depPlatform ? `, Platform ${trip.depPlatform}` : ""}`}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {showRouteTitle ? (
            <p className="truncate font-serif text-base font-semibold text-[var(--text-primary)] group-hover:underline">
              {trip.from.name} → {trip.to.name}
            </p>
          ) : null}

          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {dep.isCancelled ? (
              <span className="font-mono text-lg font-semibold leading-none tracking-tight tabular-nums text-[var(--text-muted)] line-through sm:text-xl">
                {dep.scheduledHm}
              </span>
            ) : dep.showStruckScheduled ? (
              <>
                <span className="font-mono text-sm leading-none tabular-nums text-[var(--text-muted)] line-through sm:text-base">
                  {dep.scheduledHm}
                </span>
                <span className="font-mono text-lg font-semibold leading-none tracking-tight tabular-nums text-[var(--signal-amber)] sm:text-xl">
                  {dep.primaryHm}
                </span>
              </>
            ) : (
              <span className="font-mono text-lg font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)] sm:text-xl">
                {dep.primaryHm}
              </span>
            )}

            {dep.delayLabel ? (
              <span className="font-mono text-xs font-medium tabular-nums text-[var(--signal-amber)]">
                {dep.delayLabel}
              </span>
            ) : null}

            {countdown ? (
              <span
                className={`font-mono text-xs tabular-nums ${countdownClass}`}
              >
                {countdown.label}
              </span>
            ) : null}

            {dep.arrivalHm ? (
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                → {dep.arrivalHm}
              </span>
            ) : null}
          </div>

          {hasDest || hasOperator || shortFormCue ? (
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
              {hasDest ? (
                <span className="truncate font-medium text-[var(--text-primary)]">
                  to {trip.trainDestName}
                </span>
              ) : null}
              {hasDest && hasOperator ? (
                <span aria-hidden="true" className="text-[var(--text-muted)]">
                  ·
                </span>
              ) : null}
              {hasOperator ? (
                <span className="truncate text-[var(--text-muted)]">
                  {trip.operatorShortName}
                </span>
              ) : null}
              {shortFormCue ? (
                <>
                  {hasDest || hasOperator ? (
                    <span aria-hidden="true" className="text-[var(--text-muted)]">
                      ·
                    </span>
                  ) : null}
                  <span className="font-mono text-[11px] font-medium text-[var(--signal-amber)]">
                    {shortFormCue}
                  </span>
                </>
              ) : null}
            </p>
          ) : null}
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-2 pt-0.5">
          {trip.depPlatform ? (
            <span className="pointer-events-none font-mono text-xs tabular-nums text-[var(--text-primary)]">
              <span className="text-[var(--text-muted)]">Plat</span>{" "}
              <span className="font-semibold">{trip.depPlatform}</span>
            </span>
          ) : null}
          {showSaveButton ? (
            <SaveTripButton
              compact
              tripKey={trip.tripKey}
              trip={{
                uid: trip.uid,
                depTimeHm: trip.depTimeHm,
                fromCode: trip.from.code,
                fromName: trip.from.name,
                toCode: trip.to.code,
                toName: trip.to.name,
                tocCode: trip.tocCode,
                operatorShortName: trip.operatorShortName,
                trainOriginName: trip.trainOriginName,
                trainDestName: trip.trainDestName,
              }}
            />
          ) : null}
        </div>
      </div>

      <div className="pointer-events-none">
        <LiveTrainView
          trip={trip}
          nowMs={nowMs}
          size={compact ? "sm" : "md"}
          hideScheduleSummary
        />
      </div>

      {hasFooterCues ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] leading-snug text-[var(--text-muted)]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {isCancelledTrip && cue?.nextRunning ? (
              <Link
                href={cue.nextRunning.href}
                className="relative z-10 font-medium text-[var(--text-primary)] hover:underline"
              >
                Next running: {cue.nextRunning.depHm}
                {cue.nextRunning.delayLabel ? ` ${cue.nextRunning.delayLabel}` : ""}
                {cue.nextRunning.platform ? ` · Plat ${cue.nextRunning.platform}` : ""} →
              </Link>
            ) : (
              <>
                {quietestCue ? <span>{quietestCue.label}</span> : null}
                {quietestCue && comparisonNote ? (
                  <span aria-hidden="true">·</span>
                ) : null}
                {comparisonNote ? (
                  <span className="font-medium text-[var(--text-primary)]">
                    {comparisonNote}
                  </span>
                ) : null}
              </>
            )}
          </div>
          {showDelayRepayLink ? (
            <Link
              href={`/delay-repay?from=${encodeURIComponent(trip.from.code)}&to=${encodeURIComponent(trip.to.code)}&date=${encodeURIComponent(trip.serviceDate)}`}
              className="relative z-10 shrink-0 font-medium text-[var(--rail-blue)] hover:underline"
            >
              Delay Repay →
            </Link>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
