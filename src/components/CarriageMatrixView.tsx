"use client";

import { useMemo, useRef, useState } from "react";
import {
  HourlyCrowdingScrubber,
  type CrowdingTimeBar,
} from "./HourlyCrowdingScrubber";
import { TrainSilhouette } from "./TrainSilhouette";

export interface CarriageMatrixColumn extends CrowdingTimeBar {
  coaches: Array<{ coachNumber: string; avgPct: number }>;
}

function cellColorForPct(pct: number): string {
  if (pct < 50) return "var(--crowd-quiet)";
  if (pct < 75) return "var(--crowd-moderate)";
  if (pct < 90) return "var(--crowd-busy)";
  return "var(--crowd-very-busy)";
}

/**
 * Clean, approachable carriage-by-time crowding explorer:
 * - `matrix`: Heatmap matrix (Carriages rows × Time/Stop/Day/Month columns) with 4-band clarity.
 * - `rows`: Small-multiple rows (one horizontal mini-chart per carriage sharing a 0-100% Y-scale).
 * Automatically falls back to `<HourlyCrowdingScrubber />` for whole-train operators.
 */
export function CarriageMatrixView({
  items,
  selectedSlot,
  onSelectSlot,
  layout = "matrix",
  stepMinutes = 30,
  ariaLabel = "Carriage crowding over time",
}: {
  items: CarriageMatrixColumn[];
  selectedSlot: number | null;
  onSelectSlot: (slot: number) => void;
  layout?: "matrix" | "rows";
  stepMinutes?: 15 | 30 | 60;
  ariaLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const coachLabels = useMemo(() => {
    const firstWithCoaches = items.find((it) => it.coaches.length > 0);
    return firstWithCoaches
      ? firstWithCoaches.coaches.map((c) => c.coachNumber)
      : [];
  }, [items]);

  const activeItem = useMemo(() => {
    if (items.length === 0) return null;
    if (selectedSlot != null) {
      const match = items.find((i) => i.slot === selectedSlot);
      if (match) return match;
    }
    return items[0];
  }, [items, selectedSlot]);

  if (items.length === 0 || !activeItem) {
    return (
      <div className="flex h-28 items-center justify-center border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
        No historical runs recorded for this filter.
      </div>
    );
  }

  // Whole-train fallback when no per-carriage breakdown exists
  if (coachLabels.length === 0) {
    return (
      <div className="space-y-4">
        <HourlyCrowdingScrubber
          hideHeader
          items={items}
          stepMinutes={stepMinutes}
          selectedSlot={activeItem.slot}
          onSelectSlot={onSelectSlot}
          ariaLabel={ariaLabel}
        />
        <TrainSilhouette
          coaches={[]}
          overallPct={activeItem.avgPct}
          carriageCount={null}
          isTypical
        />
      </div>
    );
  }

  const selectFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || items.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(
      0,
      Math.min(0.9999, (clientX - rect.left) / rect.width),
    );
    const idx = Math.min(items.length - 1, Math.floor(ratio * items.length));
    onSelectSlot(items[idx].slot);
  };

  const activeIdx = items.findIndex((i) => i.slot === activeItem.slot);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" && activeIdx < items.length - 1) {
      e.preventDefault();
      onSelectSlot(items[activeIdx + 1].slot);
    } else if (e.key === "ArrowLeft" && activeIdx > 0) {
      e.preventDefault();
      onSelectSlot(items[activeIdx - 1].slot);
    }
  };

  const activeCoachMap = new Map(
    activeItem.coaches.map((c) => [c.coachNumber, c.avgPct]),
  );

  const coachValues = activeItem.coaches.map((c) => c.avgPct);
  const minCoachPct = coachValues.length > 0 ? Math.min(...coachValues) : null;
  const maxCoachPct = coachValues.length > 0 ? Math.max(...coachValues) : null;
  const hasCoachSpread =
    minCoachPct != null && maxCoachPct != null && maxCoachPct - minCoachPct >= 8;
  const quietestCoach =
    hasCoachSpread && minCoachPct != null
      ? activeItem.coaches.find((c) => c.avgPct === minCoachPct) ?? null
      : null;

  return (
    <div className="space-y-4">
      <div
        role="region"
        tabIndex={0}
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
        className="select-none rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
      >
        {layout === "matrix" ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <span className="w-14 shrink-0">↑ Front</span>
                <span>
                  {activeItem.rangeLabel ?? activeItem.label} ·{" "}
                  <strong className="text-[var(--text-primary)]">
                    {activeItem.avgPct}% avg
                  </strong>
                  {quietestCoach ? (
                    <span className="ml-2 text-[var(--crowd-quiet)]">
                      · Quietest C{quietestCoach.coachNumber} (
                      {quietestCoach.avgPct}%)
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex items-center gap-2.5 text-[10px]">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2 rounded-[1px]"
                    style={{ backgroundColor: "var(--crowd-quiet)" }}
                    aria-hidden="true"
                  />
                  &lt;50%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2 rounded-[1px]"
                    style={{ backgroundColor: "var(--crowd-moderate)" }}
                    aria-hidden="true"
                  />
                  50–74%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2 rounded-[1px]"
                    style={{ backgroundColor: "var(--crowd-busy)" }}
                    aria-hidden="true"
                  />
                  75–89%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2 rounded-[1px]"
                    style={{ backgroundColor: "var(--crowd-very-busy)" }}
                    aria-hidden="true"
                  />
                  90%+
                </span>
              </div>
            </div>

            <div className="flex items-stretch gap-2">
              {/* Coach labels + selected slot % */}
              <div className="flex w-14 shrink-0 flex-col justify-between gap-[2px] py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {coachLabels.map((lbl) => {
                  const pct = activeCoachMap.get(lbl) ?? activeItem.avgPct;
                  const isQuietest =
                    hasCoachSpread &&
                    minCoachPct != null &&
                    pct === minCoachPct;
                  return (
                    <div
                      key={`m-lbl-${lbl}`}
                      className="flex h-5 items-center justify-between pr-1"
                    >
                      <span
                        className={
                          isQuietest
                            ? "font-semibold text-[var(--crowd-quiet)]"
                            : ""
                        }
                      >
                        C{lbl}
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          isQuietest
                            ? "text-[var(--crowd-quiet)]"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Matrix columns */}
              <div
                ref={trackRef}
                onPointerDown={(e) => {
                  setDragging(true);
                  selectFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dragging || e.pointerType === "mouse") {
                    selectFromClientX(e.clientX);
                  }
                }}
                onPointerUp={() => setDragging(false)}
                onPointerCancel={() => setDragging(false)}
                onPointerLeave={() => setDragging(false)}
                className="flex flex-1 cursor-crosshair gap-[2px] touch-pan-y"
              >
                {items.map((col) => {
                  const isActive = col.slot === activeItem.slot;
                  const colCoachMap = new Map(
                    col.coaches.map((c) => [c.coachNumber, c.avgPct]),
                  );
                  return (
                    <button
                      key={`m-col-${col.slot}`}
                      type="button"
                      onClick={() => onSelectSlot(col.slot)}
                      onFocus={() => onSelectSlot(col.slot)}
                      aria-label={`${col.label}: ${col.avgPct}% average`}
                      aria-pressed={isActive}
                      className={`flex flex-1 cursor-pointer flex-col gap-[2px] rounded-[2px] py-0.5 focus:outline-none ${
                        isActive ? "ring-1.5 ring-[var(--train-ink)]" : ""
                      }`}
                    >
                      {coachLabels.map((lbl) => {
                        const pct = colCoachMap.get(lbl) ?? col.avgPct;
                        const clamped = Math.max(0, Math.min(100, pct));
                        const opacity = isActive
                          ? 0.95
                          : 0.35 + (clamped / 100) * 0.55;
                        return (
                          <span
                            key={`cell-${col.slot}-${lbl}`}
                            className="block h-5 w-full rounded-[1px]"
                            style={{
                              backgroundColor: cellColorForPct(clamped),
                              opacity,
                            }}
                          />
                        );
                      })}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          /* Small-Multiple Rows */
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
              <span>
                ↑ Front · {activeItem.rangeLabel ?? activeItem.label}
              </span>
              <span>Rear ↓</span>
            </div>

            <div
              ref={trackRef}
              onPointerDown={(e) => {
                setDragging(true);
                selectFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (dragging || e.pointerType === "mouse") {
                  selectFromClientX(e.clientX);
                }
              }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              onPointerLeave={() => setDragging(false)}
              className="divide-y divide-[var(--border-subtle)]/70 border-y border-[var(--border-subtle)]"
            >
              {coachLabels.map((lbl) => {
                const activeVal = activeCoachMap.get(lbl) ?? activeItem.avgPct;
                const isQuietest =
                  hasCoachSpread &&
                  minCoachPct != null &&
                  activeVal === minCoachPct;
                return (
                  <div
                    key={`row-${lbl}`}
                    className="flex h-8 items-center gap-2.5 py-0.5"
                  >
                    <span
                      className={`w-10 shrink-0 font-mono text-[10px] ${
                        isQuietest
                          ? "font-semibold text-[var(--crowd-quiet)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      C{lbl}
                    </span>
                    <div className="flex h-full flex-1 items-end gap-[1.5px] py-0.5">
                      {items.map((col) => {
                        const isActive = col.slot === activeItem.slot;
                        const cPct =
                          col.coaches.find((c) => c.coachNumber === lbl)
                            ?.avgPct ?? col.avgPct;
                        return (
                          <button
                            key={`rb-${lbl}-${col.slot}`}
                            type="button"
                            onClick={() => onSelectSlot(col.slot)}
                            aria-label={`Coach ${lbl}, ${col.label}, ${cPct}%`}
                            className="flex h-full flex-1 cursor-pointer items-end focus:outline-none"
                          >
                            <span
                              className="block w-full rounded-t-[1px] transition-opacity"
                              style={{
                                height:
                                  cPct === 0 ? "4%" : `${Math.max(6, cPct)}%`,
                                backgroundColor: cellColorForPct(cPct),
                                opacity: isActive ? 1 : 0.32,
                              }}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span
                      className={`w-10 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums ${
                        isQuietest
                          ? "text-[var(--crowd-quiet)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {activeVal}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Shared aligned X-axis ticks */}
        <div
          className={`relative mt-1 h-4 ${
            layout === "matrix" ? "ml-16" : "ml-12 mr-12"
          }`}
        >
          {items.map((item, idx) => {
            const tick =
              item.tickLabel !== undefined
                ? item.tickLabel
                : item.minuteOfDay % 180 === 0
                  ? item.label
                  : "";
            if (!tick) return null;
            return (
              <span
                key={`mx-${item.slot}`}
                style={{ left: `${((idx + 0.5) / items.length) * 100}%` }}
                className="absolute -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-[var(--text-muted)]"
              >
                {tick}
              </span>
            );
          })}
        </div>
      </div>

      {/* Linked TrainSilhouette for the active slice */}
      <TrainSilhouette
        coaches={activeItem.coaches.map((c) => ({
          coachNumber: c.coachNumber,
          loadingPct: c.avgPct,
        }))}
        overallPct={activeItem.avgPct}
        carriageCount={activeItem.coaches.length || coachLabels.length}
        isTypical
      />
    </div>
  );
}
