"use client";

import { useMemo, useRef, useState } from "react";
import type { SegmentStopCrowding } from "@/lib/queries/crowding";
import { formatTimeHm } from "@/lib/format";
import { TrainSilhouette } from "./TrainSilhouette";

/**
 * Progressive-disclosure station-by-station progression along a train or corridor.
 * Renders captured live readings in green (`--live-ink`) and historical/typical
 * baselines in pure black/white (`--train-ink`), with interactive stop scrubbing
 * and carriage loading preview where coach data exists.
 */
export function TrainStopProgression({
  stops,
  defaultScope,
  showCarriages = true,
}: {
  stops: SegmentStopCrowding[];
  defaultScope?: "segment" | "all";
  showCarriages?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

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

  // Compute delta vs the nearest prior stop that has a crowding reading
  let deltaFromPrev: number | null = null;
  if (activePct != null && activeIdx > 0) {
    for (let i = activeIdx - 1; i >= 0; i--) {
      const prev = visibleStops[i];
      const prevVal = prev.loadingPct ?? prev.typicalPct;
      if (prevVal != null) {
        deltaFromPrev = activePct - prevVal;
        break;
      }
    }
  }

  const selectFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || visibleStops.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(0.9999, (clientX - rect.left) / rect.width),
    );
    const idx = Math.min(
      visibleStops.length - 1,
      Math.floor(ratio * visibleStops.length),
    );
    setManualSelection({ scope, stopSeq: visibleStops[idx].stopSeq });
  };

  const trainStartName = stops[0]?.stationName ?? "start";
  const activeCoaches =
    activeStop && activeIsLive
      ? activeStop.coaches
      : activeStop?.typicalCoaches ?? [];

  return (
    <div className="space-y-3">
      {/* Header + 1-click scope toggle ("Your trip" vs "All from start") */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums">
          {liveCountAll > 0 ? (
            <span className="font-semibold text-[var(--live-ink)]">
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
            aria-label="Station scope"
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

      {/* Selected station live/historical readout */}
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
            <span className="text-[var(--text-muted)]">· Cancelled stop</span>
          ) : activePct != null ? (
            <>
              <span
                className={`font-semibold ${
                  activeIsLive
                    ? "text-[var(--live-ink)]"
                    : "text-[var(--text-primary)]"
                }`}
              >
                {activePct}% {activeIsLive ? "live" : "typical"}
              </span>
              {deltaFromPrev != null && deltaFromPrev !== 0 ? (
                <span className="text-[11px] text-[var(--text-muted)]">
                  ({deltaFromPrev > 0 ? `+${deltaFromPrev}%` : `${deltaFromPrev}%`})
                </span>
              ) : null}
              {activeStop.isLatestLive ? (
                <span className="text-[11px] font-medium text-[var(--live-ink)]">
                  · latest weighed
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-[var(--text-muted)]">No reading</span>
          )}
        </p>
      ) : null}

      {/* Station-by-station progression bars (Green = live, Black/White = historical) */}
      <div
        role="region"
        tabIndex={0}
        aria-label="Station-by-station crowding profile"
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
        className="select-none rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
      >
        <div className="relative flex h-20 items-end">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-[var(--border-subtle)]"
            aria-hidden="true"
          >
            <span className="float-right -mt-2.5 bg-[var(--bg-page)] pl-1 font-mono text-[9px] text-[var(--text-muted)]">
              100%
            </span>
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-subtle)]"
            aria-hidden="true"
          >
            <span className="float-right -mt-2.5 bg-[var(--bg-page)] pl-1 font-mono text-[9px] text-[var(--text-muted)]">
              50%
            </span>
          </div>

          <div
            ref={trackRef}
            onPointerDown={(e) => {
              setDragging(true);
              selectFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (dragging) selectFromClientX(e.clientX);
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onPointerLeave={() => setDragging(false)}
            className="relative z-10 flex h-full w-full items-end gap-[2px] border-b border-[var(--border-subtle)] pr-8"
          >
            {visibleStops.map((st) => {
              const isSelected = activeStop?.stopSeq === st.stopSeq;
              const val = st.isCancelled
                ? null
                : (st.loadingPct ?? st.typicalPct);
              const isLiveStop = !st.isCancelled && st.loadingPct != null;
              const clamped = val != null ? Math.max(0, Math.min(100, val)) : 0;

              const barColor =
                val == null
                  ? "bg-[var(--border-subtle)]"
                  : isLiveStop
                    ? isSelected
                      ? "bg-[var(--live-ink)]"
                      : "bg-[var(--live-ink)]/40 group-hover:bg-[var(--live-ink)]/75"
                    : isSelected
                      ? "bg-[var(--train-ink)]"
                      : "bg-[var(--train-ink)]/22 group-hover:bg-[var(--train-ink)]/50";

              return (
                <button
                  key={`bar-${st.stopSeq}-${st.tiploc}`}
                  type="button"
                  onMouseEnter={() =>
                    setManualSelection({ scope, stopSeq: st.stopSeq })
                  }
                  onFocus={() =>
                    setManualSelection({ scope, stopSeq: st.stopSeq })
                  }
                  onClick={() =>
                    setManualSelection({ scope, stopSeq: st.stopSeq })
                  }
                  aria-label={`${st.stationName}${
                    val != null
                      ? `, ${val}% ${isLiveStop ? "live" : "typical"}`
                      : ", no reading"
                  }`}
                  aria-pressed={isSelected}
                  className="group relative flex h-full flex-1 cursor-pointer items-end justify-center pb-[1px] focus:outline-none"
                >
                  {st.isLatestLive ? (
                    <span
                      className="pointer-events-none absolute -top-1 h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <div
                    className={`w-full max-w-[18px] rounded-t-[2px] transition-colors ${barColor}`}
                    style={{
                      height:
                        val == null ? "2px" : clamped === 0 ? "3%" : `${Math.max(5, clamped)}%`,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-1 mr-8 flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
          <span className="truncate">{visibleStops[0]?.stationName}</span>
          {visibleStops.length > 2 ? (
            <span className="shrink-0">
              {visibleStops[Math.floor(visibleStops.length / 2)]?.stationName}
            </span>
          ) : null}
          <span className="truncate text-right">
            {visibleStops[visibleStops.length - 1]?.stationName}
          </span>
        </div>
      </div>

      {/* Coach breakdown for the selected station whenever coach data is present */}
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

      {/* Scrollable clickable station cards (progressive detail across all stops) */}
      <div className="no-scrollbar flex items-stretch gap-1.5 overflow-x-auto pb-1">
        {visibleStops.map((st) => {
          const isSelected = activeStop?.stopSeq === st.stopSeq;
          const pct = st.isCancelled ? null : (st.loadingPct ?? st.typicalPct);
          const isLiveStop = !st.isCancelled && st.loadingPct != null;
          const timeStr = formatTimeHm(st.actualTime ?? st.scheduledTime);

          return (
            <button
              key={`card-${st.stopSeq}-${st.tiploc}`}
              type="button"
              onClick={() => setManualSelection({ scope, stopSeq: st.stopSeq })}
              className={`flex min-w-[92px] max-w-[128px] shrink-0 cursor-pointer flex-col justify-between rounded-[2px] border px-2 py-1.5 text-left text-[11px] transition-colors ${
                isSelected
                  ? "border-[var(--train-ink)] bg-[var(--bg-surface)]"
                  : st.isOrigin || st.isDest
                    ? "border-[var(--train-border)]/60 bg-[var(--bg-surface)] hover:border-[var(--train-border)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-page)] hover:border-[var(--train-border)]/60"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {st.stationName}
                </span>
                {st.isLatestLive ? (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--live-ink)]"
                    title="Latest live weighing"
                  />
                ) : null}
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 font-mono tabular-nums">
                <span className="text-[var(--text-muted)]">
                  {timeStr !== "-" ? timeStr : ""}
                </span>
                <span
                  className={`font-semibold ${
                    pct == null
                      ? "text-[var(--text-muted)]"
                      : isLiveStop
                        ? "text-[var(--live-ink)]"
                        : "text-[var(--text-primary)]"
                  }`}
                >
                  {st.isCancelled ? "Canc" : pct != null ? `${pct}%` : "-"}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
