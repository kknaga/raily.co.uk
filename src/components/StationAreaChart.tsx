"use client";

import { useRef, useState } from "react";
import type { CrowdingTimeBar } from "./HourlyCrowdingScrubber";

/**
 * Monochrome continuous area/line chart specifically for station crowding.
 * Distinct from the vertical carriage/histogram train charts so users can
 * tell station footfall and train loading apart at a glance.
 */
export function StationAreaChart({
  items,
  selectedSlot,
  onSelectSlot,
  ariaLabel = "Station crowding curve",
}: {
  items: CrowdingTimeBar[];
  selectedSlot?: number | null;
  onSelectSlot: (slot: number) => void;
  ariaLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  if (items.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
        No station readings for this filter
      </div>
    );
  }

  const effectiveSlot = hoveredSlot ?? selectedSlot;
  const activeIdxRaw = items.findIndex((i) => i.slot === effectiveSlot);
  const activeIdx = activeIdxRaw >= 0 ? activeIdxRaw : 0;
  const n = items.length;

  const slotFromClientX = (clientX: number): number | null => {
    const el = trackRef.current;
    if (!el || n === 0) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx =
      n === 1 ? 0 : Math.min(n - 1, Math.max(0, Math.round(ratio * (n - 1))));
    return items[idx].slot;
  };

  const selectFromClientX = (clientX: number) => {
    const slot = slotFromClientX(clientX);
    if (slot != null) onSelectSlot(slot);
  };

  const previewFromClientX = (clientX: number) => {
    const slot = slotFromClientX(clientX);
    if (slot != null) setHoveredSlot(slot);
  };

  const points = items.map((item, idx) => {
    const pct = Math.max(0, Math.min(100, item.avgPct));
    const x = n === 1 ? 200 : (idx / (n - 1)) * 400;
    const y = 100 - pct;
    return { x, y, pct };
  });

  const linePath =
    points.length === 1
      ? `M 0,${points[0].y} L 400,${points[0].y}`
      : points
          .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ");

  const areaPath =
    points.length === 1
      ? `M 0,100 L 0,${points[0].y} L 400,${points[0].y} L 400,100 Z`
      : `M 0,100 ${points
          .map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`)
          .join(" ")} L 400,100 Z`;

  const activePoint = points[activeIdx];
  const activeXPct = n === 1 ? 50 : (activeIdx / (n - 1)) * 100;

  return (
    <div
      role="region"
      tabIndex={0}
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && activeIdx < n - 1) {
          e.preventDefault();
          onSelectSlot(items[activeIdx + 1].slot);
        } else if (e.key === "ArrowLeft" && activeIdx > 0) {
          e.preventDefault();
          onSelectSlot(items[activeIdx - 1].slot);
        }
      }}
      className="select-none rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
    >
      <div className="relative flex h-28 items-end">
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

        <div className="relative z-10 h-full w-full border-b border-[var(--border-subtle)] pr-8">
          <div
            ref={trackRef}
            onPointerDown={(e) => {
              setDragging(true);
              setHoveredSlot(null);
              selectFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (dragging) {
                selectFromClientX(e.clientX);
              } else if (e.pointerType === "mouse") {
                previewFromClientX(e.clientX);
              }
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => {
              setDragging(false);
              setHoveredSlot(null);
            }}
            onPointerLeave={() => {
              setDragging(false);
              setHoveredSlot(null);
            }}
            className="relative h-full w-full cursor-crosshair touch-pan-y"
          >
            <svg
              viewBox="0 0 400 100"
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
              aria-hidden="true"
            >
              <path d={areaPath} fill="var(--train-ink)" fillOpacity="0.11" />
              <path
                d={linePath}
                fill="none"
                stroke="var(--train-ink)"
                strokeWidth="1.75"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Vertical cursor guide */}
            <div
              className="pointer-events-none absolute inset-y-0 border-l border-dashed border-[var(--train-ink)]/55"
              style={{ left: `${activeXPct}%` }}
              aria-hidden="true"
            />

            {/* Active node indicator (HTML dot prevents non-uniform SVG scaling) */}
            <span
              className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-[var(--bg-page)] bg-[var(--train-ink)]"
              style={{
                left: `${activeXPct}%`,
                bottom: `${activePoint.pct}%`,
              }}
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* X-axis tick labels */}
      <div className="relative mt-1.5 mr-8 h-4">
        {items.map((item, idx) => {
          const tick =
            item.tickLabel !== undefined
              ? item.tickLabel
              : item.minuteOfDay % 180 === 0
                ? item.label
                : "";
          if (!tick) return null;
          const leftPct = n === 1 ? 50 : (idx / (n - 1)) * 100;
          const alignClass =
            idx === 0
              ? "translate-x-0"
              : idx === n - 1
                ? "-translate-x-full"
                : "-translate-x-1/2";
          return (
            <span
              key={`st-x-${item.slot}`}
              style={{ left: `${leftPct}%` }}
              className={`absolute whitespace-nowrap font-mono text-[10px] text-[var(--text-muted)] ${alignClass}`}
            >
              {tick}
            </span>
          );
        })}
      </div>
    </div>
  );
}
