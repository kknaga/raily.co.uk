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

/**
 * Monochrome carriage-by-time crowding explorer supporting two layouts:
 * - `matrix`: Heatmap matrix (Carriages rows × Time/Day/Month columns) — compact on mobile & desktop.
 * - `rows`: Small-multiple rows (one horizontal mini-chart per carriage sharing a 0-100% Y-scale + sync crosshair).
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
        No historical train runs recorded for this filter.
      </div>
    );
  }

  // Whole-train fallback when no per-carriage breakdown exists (e.g. Northern, GTR)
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
            <div className="flex items-center gap-2 font-mono text-[9px] text-[var(--text-muted)]">
              <span className="w-12 shrink-0">↑ Front</span>
              <span className="flex-1 text-right">
                {activeItem.rangeLabel ?? activeItem.label} · {activeItem.avgPct}% avg
              </span>
            </div>

            <div className="flex items-stretch gap-2">
              {/* Coach labels */}
              <div className="flex w-12 shrink-0 flex-col justify-between gap-[2px] py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {coachLabels.map((lbl) => (
                  <div
                    key={`m-lbl-${lbl}`}
                    className="flex h-4 items-center justify-between pr-1"
                  >
                    <span>C{lbl}</span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {activeCoachMap.get(lbl) ?? activeItem.avgPct}%
                    </span>
                  </div>
                ))}
              </div>

              {/* Monochrome Heatmap Matrix columns */}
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
                className="flex flex-1 cursor-crosshair gap-[1.5px] touch-pan-y"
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
                      className={`flex flex-1 cursor-pointer flex-col gap-[2px] rounded-[1px] py-0.5 focus:outline-none ${
                        isActive ? "ring-1 ring-[var(--train-ink)]" : ""
                      }`}
                    >
                      {coachLabels.map((lbl) => {
                        const pct = colCoachMap.get(lbl) ?? col.avgPct;
                        const opacity =
                          0.05 + Math.max(0, Math.min(100, pct)) * 0.009;
                        return (
                          <span
                            key={`cell-${col.slot}-${lbl}`}
                            className="block h-4 w-full rounded-[1px] bg-[var(--train-ink)]"
                            style={{ opacity }}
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
          /* Small-Multiple Rows (each carriage = its own row chart with synchronized crosshair) */
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[9px] text-[var(--text-muted)]">
              <span>↑ Front · synchronized by {activeItem.rangeLabel ?? activeItem.label}</span>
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
                return (
                  <div
                    key={`row-${lbl}`}
                    className="flex h-8 items-center gap-2.5 py-0.5"
                  >
                    <span className="w-10 shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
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
                              className={`block w-full rounded-t-[1px] transition-colors ${
                                isActive
                                  ? "bg-[var(--train-ink)]"
                                  : "bg-[var(--train-ink)]/25"
                              }`}
                              style={{
                                height:
                                  cPct === 0 ? "3%" : `${Math.max(6, cPct)}%`,
                              }}
                            />
                          </button>
                        );
                      })}
                    </div>
                    <span className="w-9 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {activeVal}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Shared aligned X-axis ticks (aligned with columns track) */}
        <div
          className={`relative mt-1 h-4 ${
            layout === "matrix" ? "ml-14" : "ml-12 mr-11"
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

      {/* Linked monochrome TrainSilhouette for the active time slice */}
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
