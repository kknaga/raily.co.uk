"use client";

import { useMemo, useState } from "react";
import type { SegmentStopCrowding } from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";
import { TrainSilhouette } from "./TrainSilhouette";

/**
 * Connected horizontal/scrollable Route Stop Spine.
 * Keeps spatial station progression visually distinct from time bar charts,
 * highlighting live-weighed stops with a green node (`--live-ink`) while keeping
 * carriage bars pure monochrome.
 */
export function RouteStopSpine({
  stops,
  defaultScope,
  showCarriages = true,
}: {
  stops: SegmentStopCrowding[];
  defaultScope?: "segment" | "all";
  showCarriages?: boolean;
}) {
  const segmentStops = useMemo(
    () => stops.filter((s) => s.inUserSegment),
    [stops],
  );
  const hasFullJourneyDiff =
    segmentStops.length > 0 && segmentStops.length < stops.length;

  const initialScope: "segment" | "all" =
    defaultScope ?? (stops.length <= 12 ? "all" : "segment");
  const [scope, setScope] = useState<"segment" | "all">(
    hasFullJourneyDiff ? initialScope : "all",
  );
  const [manualSelection, setManualSelection] = useState<{
    scope: "segment" | "all";
    stopSeq: number | null;
  }>({ scope: initialScope, stopSeq: null });

  const visibleStops = useMemo(() => {
    if (scope === "segment" && segmentStops.length > 0) return segmentStops;
    return stops;
  }, [scope, segmentStops, stops]);

  const activeStop = useMemo(() => {
    if (visibleStops.length === 0) return null;
    if (manualSelection.scope === scope && manualSelection.stopSeq != null) {
      const match = visibleStops.find(
        (s) => s.stopSeq === manualSelection.stopSeq,
      );
      if (match) return match;
    }
    return (
      visibleStops.find((s) => s.isLatestLive) ??
      visibleStops.find((s) => s.isOrigin) ??
      visibleStops.find((s) => s.loadingPct != null) ??
      visibleStops[0]
    );
  }, [manualSelection, scope, visibleStops]);

  if (visibleStops.length === 0) return null;

  const liveCountAll = stops.filter((s) => s.loadingPct != null).length;
  const activeIdx = activeStop
    ? visibleStops.findIndex((s) => s.stopSeq === activeStop.stopSeq)
    : 0;
  const activePct = activeStop
    ? (activeStop.loadingPct ?? activeStop.typicalPct)
    : null;
  const activeIsLive = activeStop?.loadingPct != null;

  let deltaFromPrev: number | null = null;
  if (activePct != null && activeIdx > 0) {
    for (let i = activeIdx - 1; i >= 0; i--) {
      const prev = visibleStops[i];
      const prevVal = prev.isCancelled ? null : (prev.loadingPct ?? prev.typicalPct);
      if (prevVal != null) {
        deltaFromPrev = activePct - prevVal;
        break;
      }
    }
  }

  const trainStartName = stops[0]?.stationName ?? "start";
  const activeCoaches =
    activeStop && activeIsLive
      ? activeStop.coaches
      : activeStop?.typicalCoaches ?? [];

  return (
    <div className="space-y-3">
      {/* Header + 1-click scope toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums">
          {liveCountAll > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--live-ink)]">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                aria-hidden="true"
              />
              {liveCountAll} live
            </span>
          ) : null}
          <span className="text-[var(--text-muted)]">
            {liveCountAll > 0 ? "· " : ""}
            {stops.length} stations
          </span>
        </div>

        {hasFullJourneyDiff ? (
          <div
            role="group"
            aria-label="Route stop scope"
            className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setScope("segment")}
              aria-pressed={scope === "segment"}
              className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                scope === "segment"
                  ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Your trip ({segmentStops.length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              aria-pressed={scope === "all"}
              className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                scope === "all"
                  ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              All from {trainStartName} ({stops.length})
            </button>
          </div>
        ) : null}
      </div>

      {/* Active station readout */}
      {activeStop ? (
        <p
          aria-live="polite"
          className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums"
        >
          <span className="font-sans font-medium text-[var(--text-primary)]">
            {activeStop.stationName}
          </span>
          {(activeStop.actualTime ?? activeStop.scheduledTime) ? (
            <span className="text-[var(--text-muted)]">
              {formatTimeHm(activeStop.actualTime ?? activeStop.scheduledTime)}
            </span>
          ) : null}
          {activeStop.isCancelled ? (
            <span className="text-[var(--text-muted)]">· Cancelled</span>
          ) : activePct != null ? (
            <>
              <span className="font-semibold text-[var(--text-primary)]">
                {activePct}%
              </span>
              {activeIsLive ? (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--live-ink)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                    aria-hidden="true"
                  />
                  Live
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">Usual</span>
              )}
              {deltaFromPrev != null && deltaFromPrev !== 0 ? (
                <span className="text-[11px] text-[var(--text-muted)]">
                  ({deltaFromPrev > 0 ? `+${deltaFromPrev}%` : `${deltaFromPrev}%`})
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-[var(--text-muted)]">No reading</span>
          )}
        </p>
      ) : null}

      {/* Connected horizontal Station Spine (Origin ●━━○━━● Board ━━● Alight ━━○ Terminus) */}
      <div
        role="region"
        tabIndex={0}
        aria-label="Route station spine"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" && activeIdx < visibleStops.length - 1) {
            e.preventDefault();
            setManualSelection({
              scope,
              stopSeq: visibleStops[activeIdx + 1].stopSeq,
            });
          } else if (e.key === "ArrowLeft" && activeIdx > 0) {
            e.preventDefault();
            setManualSelection({
              scope,
              stopSeq: visibleStops[activeIdx - 1].stopSeq,
            });
          }
        }}
        className="no-scrollbar overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
      >
        <div className="flex min-w-max items-stretch">
          {visibleStops.map((st, idx) => {
            const isSelected = activeStop?.stopSeq === st.stopSeq;
            const pct = st.isCancelled ? null : (st.loadingPct ?? st.typicalPct);
            const isLiveStop = !st.isCancelled && st.loadingPct != null;
            const timeStr = formatTimeHm(st.actualTime ?? st.scheduledTime);
            const shortName = st.crs ?? st.stationName.slice(0, 8);
            const clamped = pct != null ? Math.max(0, Math.min(100, pct)) : 0;

            return (
              <button
                key={`spine-${st.stopSeq}-${st.tiploc}`}
                type="button"
                onClick={() => setManualSelection({ scope, stopSeq: st.stopSeq })}
                onFocus={() => setManualSelection({ scope, stopSeq: st.stopSeq })}
                aria-label={`${st.stationName}${pct != null ? `, ${pct}% ${isLiveStop ? "live" : "usual"}` : ""}`}
                aria-pressed={isSelected}
                title={st.stationName}
                className={`group flex w-14 shrink-0 cursor-pointer flex-col items-center rounded-[2px] px-0.5 py-1 transition-colors focus:outline-none ${
                  isSelected
                    ? "bg-[var(--bg-subtle)]"
                    : "hover:bg-[var(--bg-surface)]"
                }`}
              >
                {/* Percentage */}
                <span
                  className={`font-mono text-[10px] leading-none tabular-nums ${
                    isSelected
                      ? "font-semibold text-[var(--text-primary)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {st.isCancelled ? "Canc" : pct != null ? `${pct}%` : "–"}
                </span>

                {/* Compact bar anchored above the rail spine */}
                <div className="mt-1 flex h-10 w-3.5 items-end justify-center">
                  <div
                    className={`w-full rounded-t-[1.5px] transition-colors ${
                      pct == null
                        ? "bg-[var(--border-subtle)]"
                        : isSelected
                          ? "bg-[var(--train-ink)]"
                          : "bg-[var(--train-ink)]/30 group-hover:bg-[var(--train-ink)]/60"
                    }`}
                    style={{
                      height:
                        pct == null
                          ? "2px"
                          : clamped === 0
                            ? "4%"
                            : `${Math.max(8, clamped)}%`,
                    }}
                  />
                </div>

                {/* Spine connector line + station dot node */}
                <div className="relative my-1.5 flex h-3 w-full items-center justify-center">
                  {idx > 0 ? (
                    <span
                      className={`absolute left-0 right-1/2 h-[2px] ${
                        st.inUserSegment
                          ? "bg-[var(--train-ink)]"
                          : "bg-[var(--border-subtle)]"
                      }`}
                      aria-hidden="true"
                    />
                  ) : null}
                  {idx < visibleStops.length - 1 ? (
                    <span
                      className={`absolute left-1/2 right-0 h-[2px] ${
                        st.inUserSegment && visibleStops[idx + 1]?.inUserSegment
                          ? "bg-[var(--train-ink)]"
                          : "bg-[var(--border-subtle)]"
                      }`}
                      aria-hidden="true"
                    />
                  ) : null}

                  <span
                    className={`relative z-10 rounded-full transition-transform ${
                      st.isLatestLive
                        ? "h-2.5 w-2.5 bg-[var(--live-ink)] ring-2 ring-[var(--live-ink)]/35"
                        : isLiveStop
                          ? "h-2 w-2 bg-[var(--live-ink)]"
                          : st.isOrigin || st.isDest || isSelected
                            ? "h-2.5 w-2.5 border-[1.5px] border-[var(--bg-page)] bg-[var(--train-ink)]"
                            : "h-1.5 w-1.5 border border-[var(--train-border)] bg-[var(--bg-page)]"
                    }`}
                  />
                </div>

                {/* Station CRS/short label & time */}
                <span
                  className={`max-w-full truncate font-mono text-[10px] leading-tight ${
                    st.isOrigin || st.isDest || isSelected
                      ? "font-semibold text-[var(--text-primary)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {shortName}
                </span>
                {timeStr !== "-" ? (
                  <span className="font-mono text-[9px] leading-none text-[var(--text-muted)]">
                    {timeStr}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected stop coach loading preview when coach telemetry exists */}
      {showCarriages && activeStop && activeCoaches.length > 0 ? (
        <div className="pt-0.5">
          <TrainSilhouette
            coaches={activeCoaches}
            overallPct={activePct}
            carriageCount={activeCoaches.length}
            isTypical={!activeIsLive}
            size="sm"
          />
        </div>
      ) : null}
    </div>
  );
}
