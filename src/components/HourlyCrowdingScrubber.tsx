"use client";

import { useRef, useState } from "react";

export interface CrowdingTimeBar {
  slot: number;
  minuteOfDay: number;
  label: string;
  rangeLabel?: string;
  tickLabel?: string;
  avgPct: number;
  livePct?: number | null;
  sampleCount?: number;
}

export type HourlyCrowdingBar = CrowdingTimeBar;

export function formatMinutesHm(totalMinutes: number): string {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function HourlyCrowdingScrubber({
  title,
  items,
  stepMinutes = 60,
  selectedSlot: controlledSlot,
  onSelectSlot,
  liveBadgePct = null,
  hideHeader = false,
  ariaLabel,
}: {
  title?: string;
  items: CrowdingTimeBar[];
  stepMinutes?: 15 | 30 | 60;
  selectedSlot?: number | null;
  onSelectSlot?: (slot: number) => void;
  liveBadgePct?: number | null;
  hideHeader?: boolean;
  ariaLabel?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [uncontrolledSlot, setUncontrolledSlot] = useState<number | null>(
    () => {
      if (items.length === 0) return null;
      const peak = items.reduce(
        (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
        items[0],
      );
      return peak.slot;
    },
  );
  const [dragging, setDragging] = useState(false);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  if (items.length === 0) return null;

  const committedSlot =
    controlledSlot !== undefined ? controlledSlot : uncontrolledSlot;
  const activeSlot = hoveredSlot ?? committedSlot;
  const activeItem =
    items.find((i) => i.slot === activeSlot) ?? items[0];

  const selectSlot = (slot: number) => {
    if (onSelectSlot) {
      onSelectSlot(slot);
    } else {
      setUncontrolledSlot(slot);
    }
  };

  const selectFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || items.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.min(items.length - 1, Math.floor(ratio * items.length));
    selectSlot(items[idx].slot);
  };

  const endLabel = formatMinutesHm(activeItem.minuteOfDay + stepMinutes);
  const activeRangeText =
    activeItem.rangeLabel ?? `${activeItem.label}–${endLabel}`;
  const gapClass =
    items.length > 40
      ? "gap-[1px]"
      : items.length > 24
        ? "gap-[2px]"
        : "gap-[3px]";
  const padClass = items.length > 40 ? "px-0" : "px-[1px]";

  return (
    <div className="flex h-full flex-col justify-between gap-2.5">
      {!hideHeader ? (
        <div className="space-y-1">
          <div className="flex min-h-5 items-baseline justify-between gap-2">
            {title ? (
              <h3 className="min-w-0 truncate text-sm font-medium text-[var(--text-primary)]">
                {title}
              </h3>
            ) : (
              <span />
            )}
            {liveBadgePct != null ? (
              <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--live-ink)]">
                {liveBadgePct}% live
              </span>
            ) : null}
          </div>

          <p
            aria-live="polite"
            className="font-mono text-xs tabular-nums text-[var(--text-primary)]"
          >
            <span className="text-[var(--text-muted)]">{activeRangeText}</span>
            {" · "}
            <span className="font-semibold">{activeItem.avgPct}%</span>
            {activeItem.livePct != null ? (
              <span className="font-semibold text-[var(--live-ink)]">
                {" "}
                · Live {activeItem.livePct}%
              </span>
            ) : null}
          </p>
        </div>
      ) : null}

      {/* Histogram region with reference lines, enlarged column hit areas, and keyboard navigation */}
      <div
        role="region"
        tabIndex={0}
        aria-label={ariaLabel ?? (title ? `${title} crowding` : "Crowding chart")}
        onKeyDown={(e) => {
          const curIdx = items.findIndex((i) => i.slot === activeItem.slot);
          if (e.key === "ArrowRight" && curIdx < items.length - 1) {
            e.preventDefault();
            selectSlot(items[curIdx + 1].slot);
          } else if (e.key === "ArrowLeft" && curIdx > 0) {
            e.preventDefault();
            selectSlot(items[curIdx - 1].slot);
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

          <div
            ref={trackRef}
            onPointerDown={(e) => {
              setDragging(true);
              setHoveredSlot(null);
              selectFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (dragging) selectFromClientX(e.clientX);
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
            className={`relative z-10 flex h-full w-full items-end border-b border-[var(--border-subtle)] pr-8 ${gapClass}`}
          >
            {items.map((item) => {
              const active = item.slot === activeItem.slot;
              const pct = Math.max(0, Math.min(100, item.avgPct));
              const livePct =
                item.livePct != null
                  ? Math.max(0, Math.min(100, item.livePct))
                  : null;
              return (
                <button
                  key={item.slot}
                  type="button"
                  onMouseEnter={() => setHoveredSlot(item.slot)}
                  onFocus={() => selectSlot(item.slot)}
                  onClick={() => {
                    setHoveredSlot(null);
                    selectSlot(item.slot);
                  }}
                  aria-label={`${item.label}, ${item.avgPct}%`}
                  aria-pressed={active}
                  className={`group flex h-full flex-1 cursor-pointer items-end justify-center pb-[1px] focus:outline-none ${padClass}`}
                >
                  <div
                    className={`relative w-full max-w-[22px] rounded-t-[2px] transition-colors ${
                      active
                        ? "bg-[var(--train-ink)]"
                        : "bg-[var(--train-ink)]/22 group-hover:bg-[var(--train-ink)]/50"
                    }`}
                    style={{
                      height: pct === 0 ? "2%" : `${Math.max(4, pct)}%`,
                    }}
                  >
                    {livePct != null ? (
                      <span
                        className="absolute inset-x-[2px] bottom-0 rounded-t-[1px] bg-[var(--live-ink)] opacity-90"
                        style={{
                          height: `${Math.max(8, Math.round((livePct / Math.max(pct, 1)) * 100))}%`,
                        }}
                      />
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Evenly positioned X-axis ticks */}
        <div className="relative mt-1.5 mr-8 h-4">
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
                key={`x-${item.slot}`}
                style={{ left: `${((idx + 0.5) / items.length) * 100}%` }}
                className="absolute -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-[var(--text-muted)]"
              >
                {tick}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
