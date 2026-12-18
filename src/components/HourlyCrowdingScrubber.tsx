"use client";

import { useRef, useState } from "react";

export interface HourlyCrowdingBar {
  hour: number;
  label: string;
  avgPct: number;
  livePct?: number | null;
  sampleCount?: number;
}

export function HourlyCrowdingScrubber({
  title,
  items,
  selectedHour: controlledHour,
  onSelectHour,
  liveBadgePct = null,
}: {
  title?: string;
  items: HourlyCrowdingBar[];
  selectedHour?: number | null;
  onSelectHour?: (hour: number) => void;
  liveBadgePct?: number | null;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [uncontrolledHour, setUncontrolledHour] = useState<number | null>(
    () => {
      if (items.length === 0) return null;
      const peak = items.reduce(
        (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
        items[0],
      );
      return peak.hour;
    },
  );
  const [dragging, setDragging] = useState(false);

  if (items.length === 0) return null;

  const activeHour =
    controlledHour !== undefined ? controlledHour : uncontrolledHour;
  const activeItem =
    items.find((i) => i.hour === activeHour) ?? items[0];

  const selectHour = (hour: number) => {
    if (onSelectHour) {
      onSelectHour(hour);
    } else {
      setUncontrolledHour(hour);
    }
  };

  const selectFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || items.length === 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width));
    const idx = Math.min(items.length - 1, Math.floor(ratio * items.length));
    selectHour(items[idx].hour);
  };

  const nextHourLabel = `${String((activeItem.hour + 1) % 24).padStart(2, "0")}:00`;

  return (
    <div className="space-y-2.5">
      {/* Fixed readout header (never clipped, never blocked by finger) */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          {title ? (
            <h3 className="text-sm font-medium text-[var(--text-primary)]">
              {title}
            </h3>
          ) : null}
          {liveBadgePct != null ? (
            <span className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
              · {liveBadgePct}% live now
            </span>
          ) : null}
        </div>

        <p
          aria-live="polite"
          className="font-mono text-xs tabular-nums text-[var(--text-primary)]"
        >
          <span className="text-[var(--text-muted)]">
            {activeItem.label}–{nextHourLabel}
          </span>
          {" · "}
          <span className="font-semibold">Usually {activeItem.avgPct}%</span>
          {activeItem.livePct != null ? (
            <span className="text-[var(--text-muted)]">
              {" "}
              · Live {activeItem.livePct}%
            </span>
          ) : null}
        </p>
      </div>

      {/* Histogram region with reference lines, enlarged column hit areas, and keyboard navigation */}
      <div
        role="region"
        tabIndex={0}
        aria-label={title ? `${title} hourly crowding` : "Hourly crowding chart"}
        onKeyDown={(e) => {
          const curIdx = items.findIndex((i) => i.hour === activeItem.hour);
          if (e.key === "ArrowRight" && curIdx < items.length - 1) {
            e.preventDefault();
            selectHour(items[curIdx + 1].hour);
          } else if (e.key === "ArrowLeft" && curIdx > 0) {
            e.preventDefault();
            selectHour(items[curIdx - 1].hour);
          }
        }}
        className="select-none rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)]"
      >
        <div className="relative flex h-28 items-end">
          {/* Tufte-style subtle 50% and 100% reference hairlines */}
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
            className="relative z-10 flex h-full w-full items-end gap-[3px] border-b border-[var(--border-subtle)] pr-8"
          >
            {items.map((item) => {
              const active = item.hour === activeItem.hour;
              const pct = Math.max(0, Math.min(100, item.avgPct));
              const livePct =
                item.livePct != null
                  ? Math.max(0, Math.min(100, item.livePct))
                  : null;
              return (
                <button
                  key={item.hour}
                  type="button"
                  onMouseEnter={() => selectHour(item.hour)}
                  onFocus={() => selectHour(item.hour)}
                  onClick={() => selectHour(item.hour)}
                  aria-label={`${item.label}, usually ${item.avgPct}%`}
                  aria-pressed={active}
                  className="group flex h-full flex-1 cursor-pointer items-end justify-center px-[1px] pb-[1px] focus:outline-none"
                >
                  <div
                    className={`relative w-full max-w-[20px] rounded-t-[2px] transition-colors ${
                      active
                        ? "bg-[var(--train-ink)]"
                        : "bg-[var(--train-typical)] group-hover:bg-[var(--train-typical-line)]"
                    }`}
                    style={{
                      height: pct === 0 ? "2%" : `${Math.max(4, pct)}%`,
                    }}
                  >
                    {livePct != null ? (
                      <span
                        className="absolute inset-x-[2px] bottom-0 rounded-t-[1px] bg-[var(--train-ink)] opacity-90"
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

        {/* Clean evenly spaced 3h X-axis labels */}
        <div className="mt-1.5 flex items-center gap-[3px] pr-8">
          {items.map((item) => (
            <span
              key={`x-${item.hour}`}
              className={`flex-1 text-center font-mono text-[10px] ${
                item.hour === activeItem.hour
                  ? "font-semibold text-[var(--text-primary)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {item.hour % 3 === 0 ? item.label : ""}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
