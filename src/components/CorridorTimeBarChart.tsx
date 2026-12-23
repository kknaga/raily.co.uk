"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  buildCorridorTimeSlots,
  computeAnchoredScrollLeft,
  computeTimeSlotTicks,
  findNowSlotRatio,
  formatCorridorDayPrefix,
  resolveCorridorStep,
  type CorridorBlockAnchor,
  type CorridorTimeBar,
} from "@/lib/corridor-timeline";
import { addCalendarDays } from "@/lib/rail/operators";

export interface CorridorBlockSelection {
  date: string;
  atTime: string;
  mode: "now" | "custom";
  anchor: CorridorBlockAnchor;
  autoSelectBar?: "first" | "last" | null;
}

function getUkNowParts(): { date: string; hm: string } {
  const now = new Date();
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const rawHm = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  return {
    date,
    hm: rawHm.startsWith("24:") ? `00:${rawHm.slice(3)}` : rawHm,
  };
}

function formatBarHeightPct(pct: number): string {
  return pct === 0 ? "3%" : `${Math.max(4, pct)}%`;
}

export function CorridorTimeBarChart({
  todayUk,
  selectedDate,
  selectedTime,
  isNowMode,
  windowStartDate,
  windowStartHm,
  windowEndDate,
  windowEndHm,
  windowStartIso,
  windowEndIso,
  bars,
  selectedBarKey,
  onSelectBar,
  onSelectBlock,
  scrollResetSeq = 0,
  nowMs,
  referenceMs = null,
  loading = false,
  rightSlot,
}: {
  todayUk: string;
  selectedDate: string;
  selectedTime: string;
  isNowMode: boolean;
  windowStartDate?: string;
  windowStartHm?: string;
  windowEndDate?: string;
  windowEndHm?: string;
  windowStartIso?: string;
  windowEndIso?: string;
  bars: CorridorTimeBar[];
  selectedBarKey: string | null;
  onSelectBar: (barKey: string | null) => void;
  onSelectBlock: (next: CorridorBlockSelection) => void;
  scrollResetSeq?: number;
  nowMs: number;
  referenceMs?: number | null;
  loading?: boolean;
  rightSlot?: ReactNode;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hoveredBarKey, setHoveredBarKey] = useState<string | null>(null);
  const [dateInputOverride, setDateInputOverride] = useState<string | null>(
    null,
  );
  const [timeInputOverride, setTimeInputOverride] = useState<string | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const barElMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const hasCenteredForSeqRef = useRef<number | null>(null);
  const prevLayoutRef = useRef<{
    scrollResetSeq: number;
    barKeysSig: string;
    windowRangeSig: string;
    selectedBarKey: string | null;
    scrollLeft: number;
    offsets: Map<string, number>;
  } | null>(null);
  const pickerId = useId();
  const dateInputId = useId();
  const timeInputId = useId();

  const selectedBar = useMemo(
    () =>
      selectedBarKey ? bars.find((b) => b.key === selectedBarKey) ?? null : null,
    [bars, selectedBarKey],
  );
  const hoveredBar = useMemo(
    () =>
      hoveredBarKey ? bars.find((b) => b.key === hoveredBarKey) ?? null : null,
    [bars, hoveredBarKey],
  );
  const activeBar = hoveredBar ?? selectedBar;

  const windowStartMs = useMemo(() => {
    if (!windowStartIso) return null;
    const parsed = Date.parse(windowStartIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [windowStartIso]);

  const windowEndMs = useMemo(() => {
    if (!windowEndIso) return null;
    const parsed = Date.parse(windowEndIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [windowEndIso]);

  const slots = useMemo(
    () => buildCorridorTimeSlots(bars, windowStartMs, windowEndMs),
    [bars, windowStartMs, windowEndMs],
  );

  const selectedSlotIndex = useMemo(() => {
    if (!selectedBarKey) return null;
    const idx = slots.findIndex((s) => s.bar?.key === selectedBarKey);
    return idx >= 0 ? idx : null;
  }, [slots, selectedBarKey]);

  const slotTicks = useMemo(
    () => computeTimeSlotTicks(slots, selectedSlotIndex),
    [slots, selectedSlotIndex],
  );

  const nowSlotRatio = useMemo(
    () => findNowSlotRatio(slots, nowMs, windowStartMs, windowEndMs),
    [slots, nowMs, windowStartMs, windowEndMs],
  );

  const referenceSlotRatio = useMemo(
    () =>
      referenceMs != null
        ? findNowSlotRatio(slots, referenceMs, windowStartMs, windowEndMs)
        : null,
    [slots, referenceMs, windowStartMs, windowEndMs],
  );

  const barIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    bars.forEach((bar, idx) => {
      map.set(bar.key, idx);
    });
    return map;
  }, [bars]);

  const totalTripCount = useMemo(
    () => bars.reduce((sum, b) => sum + b.trips.length, 0),
    [bars],
  );

  const barKeysSig = useMemo(
    () => bars.map((b) => b.key).join(","),
    [bars],
  );

  const windowRangeSig = useMemo(
    () => (slots.length > 0 ? `${slots[0].slotMs}:${slots.length}` : ""),
    [slots],
  );

  // Center the chart only on initial load and explicit block navigation (`scrollResetSeq`).
  // On live updates, preserve the user's scroll position and anchor it if bars shift left/right.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || bars.length === 0) {
      prevLayoutRef.current = null;
      return;
    }

    const currentOffsets = new Map<string, number>();
    for (const bar of bars) {
      const el = barElMapRef.current.get(bar.key);
      if (el) {
        currentOffsets.set(bar.key, el.offsetLeft);
      }
    }

    const needsCenter = hasCenteredForSeqRef.current !== scrollResetSeq;
    if (needsCenter) {
      if (scroller.scrollWidth > scroller.clientWidth + 2) {
        const selectedEl = selectedBarKey
          ? barElMapRef.current.get(selectedBarKey)
          : undefined;
        if (selectedEl) {
          const targetLeft =
            selectedEl.offsetLeft +
            selectedEl.offsetWidth / 2 -
            scroller.clientWidth / 2;
          scroller.scrollLeft = Math.max(0, targetLeft);
        } else if (nowSlotRatio != null) {
          const trackWidth = trackRef.current?.offsetWidth ?? scroller.scrollWidth;
          const targetLeft =
            nowSlotRatio * trackWidth - scroller.clientWidth / 2;
          scroller.scrollLeft = Math.max(0, targetLeft);
        } else if (referenceSlotRatio != null) {
          const trackWidth = trackRef.current?.offsetWidth ?? scroller.scrollWidth;
          const targetLeft =
            referenceSlotRatio * trackWidth - scroller.clientWidth / 2;
          scroller.scrollLeft = Math.max(0, targetLeft);
        } else {
          const targetLeft = scroller.scrollWidth / 2 - scroller.clientWidth / 2;
          scroller.scrollLeft = Math.max(0, targetLeft);
        }
      } else {
        scroller.scrollLeft = 0;
      }
      hasCenteredForSeqRef.current = scrollResetSeq;
    } else if (
      prevLayoutRef.current &&
      prevLayoutRef.current.scrollResetSeq === scrollResetSeq &&
      prevLayoutRef.current.selectedBarKey !== selectedBarKey &&
      selectedBarKey != null &&
      scroller.scrollWidth > scroller.clientWidth + 2
    ) {
      const selectedEl = barElMapRef.current.get(selectedBarKey);
      if (selectedEl) {
        const pad = 24;
        const elLeft = selectedEl.offsetLeft;
        const elRight = elLeft + selectedEl.offsetWidth;
        const viewLeft = scroller.scrollLeft;
        const viewRight = viewLeft + scroller.clientWidth;
        if (elLeft < viewLeft + pad) {
          scroller.scrollLeft = Math.max(0, elLeft - pad);
        } else if (elRight > viewRight - pad) {
          scroller.scrollLeft = Math.max(
            0,
            elRight - scroller.clientWidth + pad,
          );
        }
      }
    } else if (
      prevLayoutRef.current &&
      prevLayoutRef.current.scrollResetSeq === scrollResetSeq &&
      (prevLayoutRef.current.barKeysSig !== barKeysSig ||
        prevLayoutRef.current.windowRangeSig !== windowRangeSig) &&
      scroller.scrollWidth > scroller.clientWidth + 2
    ) {
      const anchoredLeft = computeAnchoredScrollLeft({
        prevScrollLeft: prevLayoutRef.current.scrollLeft,
        prevOffsets: prevLayoutRef.current.offsets,
        nextOffsets: currentOffsets,
      });
      if (
        anchoredLeft != null &&
        Math.abs(anchoredLeft - scroller.scrollLeft) > 0.5
      ) {
        scroller.scrollLeft = anchoredLeft;
      }
    }

    prevLayoutRef.current = {
      scrollResetSeq,
      barKeysSig,
      windowRangeSig,
      selectedBarKey,
      scrollLeft: scroller.scrollLeft,
      offsets: currentOffsets,
    };
  }, [barKeysSig, bars, nowSlotRatio, referenceSlotRatio, scrollResetSeq, selectedBarKey, windowRangeSig]);

  const topDate = selectedBar ? selectedBar.depDate : selectedDate;
  const topTime = selectedBar ? selectedBar.depTimeHm : selectedTime;
  const dayPrefix = formatCorridorDayPrefix(topDate, todayUk);
  const tomorrowUk = addCalendarDays(todayUk, 1);

  const windowRangeText = useMemo(() => {
    if (!windowStartHm || !windowEndHm) return `${selectedTime}`;
    const startPrefix =
      windowStartDate && windowStartDate !== todayUk
        ? formatCorridorDayPrefix(windowStartDate, todayUk)
        : "";
    const endPrefix =
      windowEndDate && windowEndDate !== (windowStartDate ?? todayUk)
        ? formatCorridorDayPrefix(windowEndDate, todayUk)
        : "";
    return `${startPrefix}${windowStartHm}–${endPrefix}${windowEndHm}`;
  }, [selectedTime, todayUk, windowEndDate, windowEndHm, windowStartDate, windowStartHm]);

  const effectiveReferenceMs = referenceMs ?? (isNowMode ? nowMs : null);

  function stepEarlier() {
    if (loading) return;
    const step = resolveCorridorStep({
      direction: "earlier",
      bars,
      selectedBarKey,
      referenceMs: effectiveReferenceMs,
      windowStartMs,
      windowStartDate,
      windowStartHm,
      windowEndDate,
      windowEndHm,
      selectedDate,
      selectedTime,
    });
    if (step.kind === "selectBar") {
      onSelectBar(step.bar.key);
      return;
    }
    onSelectBlock({
      date: step.date,
      atTime: step.atTime,
      mode: "custom",
      anchor: step.anchor,
      autoSelectBar: step.autoSelectBar,
    });
  }

  function stepLater() {
    if (loading) return;
    const step = resolveCorridorStep({
      direction: "later",
      bars,
      selectedBarKey,
      referenceMs: effectiveReferenceMs,
      windowStartMs,
      windowStartDate,
      windowStartHm,
      windowEndDate,
      windowEndHm,
      selectedDate,
      selectedTime,
    });
    if (step.kind === "selectBar") {
      onSelectBar(step.bar.key);
      return;
    }
    onSelectBlock({
      date: step.date,
      atTime: step.atTime,
      mode: "custom",
      anchor: step.anchor,
      autoSelectBar: step.autoSelectBar,
    });
  }

  function handleNow() {
    const base = getUkNowParts();
    onSelectBlock({
      date: base.date,
      atTime: base.hm,
      mode: "now",
      anchor: "center",
    });
  }

  return (
    <div className="space-y-3">
      {/* Top control row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleNow}
            aria-pressed={isNowMode && selectedBar == null}
            className={`inline-flex min-h-10 cursor-pointer items-center rounded-[3px] border px-3 text-xs font-medium transition-colors sm:min-h-8 ${
              isNowMode && selectedBar == null
                ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
            }`}
          >
            Now
          </button>

          <div className="inline-flex items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={stepEarlier}
              aria-label="Previous departure slot"
              title="Previous departure slot"
              aria-disabled={loading || undefined}
              className="inline-flex min-h-10 w-10 cursor-pointer items-center justify-center text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] aria-disabled:cursor-default aria-disabled:opacity-50 sm:min-h-8 sm:w-8"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPickerOpen((o) => !o);
                setDateInputOverride(null);
                setTimeInputOverride(null);
              }}
              aria-expanded={pickerOpen}
              aria-controls={pickerId}
              aria-label="Choose day and time"
              className="inline-flex min-h-10 cursor-pointer items-center gap-1 px-2.5 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-8"
            >
              <span>
                {dayPrefix}
                {topTime}
              </span>
              <ChevronDown
                className={`h-3 w-3 text-[var(--text-muted)] transition-transform ${
                  pickerOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={stepLater}
              aria-label="Next departure slot"
              title="Next departure slot"
              aria-disabled={loading || undefined}
              className="inline-flex min-h-10 w-10 cursor-pointer items-center justify-center text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] aria-disabled:cursor-default aria-disabled:opacity-50 sm:min-h-8 sm:w-8"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {loading ? (
            <span className="ml-1 font-mono text-[11px] text-[var(--text-muted)]">
              Updating…
            </span>
          ) : null}
        </div>

        {rightSlot ? <div className="shrink-0">{rightSlot}</div> : null}
      </div>

      {/* Collapsible full day & time picker */}
      {pickerOpen ? (
        <div
          id={pickerId}
          className="flex flex-wrap items-end gap-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onSelectBlock({
                  date: todayUk,
                  atTime: topTime,
                  mode: "custom",
                  anchor: "center",
                })
              }
              className={`min-h-9 cursor-pointer rounded-[2px] border px-2.5 font-medium transition-colors sm:min-h-8 ${
                topDate === todayUk
                  ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() =>
                onSelectBlock({
                  date: tomorrowUk,
                  atTime: topTime,
                  mode: "custom",
                  anchor: "center",
                })
              }
              className={`min-h-9 cursor-pointer rounded-[2px] border px-2.5 font-medium transition-colors sm:min-h-8 ${
                topDate === tomorrowUk
                  ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--train-border)]"
              }`}
            >
              Tomorrow
            </button>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={dateInputId}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]"
            >
              Day
            </label>
            <input
              id={dateInputId}
              type="date"
              value={dateInputOverride ?? topDate}
              onFocus={() => setDateInputOverride(topDate)}
              onBlur={() => setDateInputOverride(null)}
              onChange={(e) => {
                setDateInputOverride(e.target.value);
                if (e.target.value) {
                  onSelectBlock({
                    date: e.target.value,
                    atTime: topTime,
                    mode: "custom",
                    anchor: "center",
                  });
                }
              }}
              className="min-h-9 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2 text-xs text-[var(--text-primary)] sm:min-h-8"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={timeInputId}
              className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]"
            >
              Time
            </label>
            <input
              id={timeInputId}
              type="time"
              value={timeInputOverride ?? topTime}
              onFocus={() => setTimeInputOverride(topTime)}
              onBlur={() => setTimeInputOverride(null)}
              onChange={(e) => {
                setTimeInputOverride(e.target.value);
                if (e.target.value) {
                  onSelectBlock({
                    date: topDate,
                    atTime: e.target.value,
                    mode: "custom",
                    anchor: "center",
                  });
                }
              }}
              className="min-h-9 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 font-mono text-xs text-[var(--text-primary)] sm:min-h-8"
            />
          </div>
        </div>
      ) : null}

      {/* Compact readout line */}
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs">
        <p className="font-mono tabular-nums text-[var(--text-muted)]">
          {activeBar ? (
            <>
              <span className="font-semibold text-[var(--text-primary)]">
                {activeBar.depTimeHm}
              </span>
              {" · "}
              {activeBar.liveMaxCapacityPct != null ? (
                <>
                  <span className="font-semibold text-[var(--live-ink)]">
                    {`Live ${activeBar.liveMaxCapacityPct}%`}
                  </span>
                  {activeBar.typicalMaxCapacityPct != null ? (
                    <span>{` · Typical ${activeBar.typicalMaxCapacityPct}%`}</span>
                  ) : null}
                  {activeBar.trips.length > 1 ? (
                    <span>{` · ${activeBar.trips.length} trains`}</span>
                  ) : null}
                </>
              ) : (
                <>
                  <span className="text-[var(--text-primary)]">
                    {activeBar.maxCapacityPct != null
                      ? `Max ${activeBar.maxCapacityPct}%`
                      : activeBar.allCancelled
                        ? "Cancelled"
                        : "No capacity data"}
                  </span>
                  {activeBar.trips.length > 1 ? (
                    <span>{` · ${activeBar.trips.length} trains`}</span>
                  ) : null}
                  {activeBar.hasLive ? (
                    <span className="font-semibold text-[var(--live-ink)]">
                      {" · Live"}
                    </span>
                  ) : activeBar.allCompleted ? (
                    <span>{" · Completed"}</span>
                  ) : !activeBar.allCancelled && activeBar.maxCapacityPct != null ? (
                    <span>{" · Typical"}</span>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <>
              <span>{windowRangeText}</span>
              {" · "}
              <span>
                {totalTripCount} {totalTripCount === 1 ? "train" : "trains"}
              </span>
              {" · "}
              <span>Max carriage capacity</span>
            </>
          )}
        </p>

        {selectedBar != null ? (
          <button
            type="button"
            onClick={() => onSelectBar(null)}
            className="cursor-pointer rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
          >
            Show all ({totalTripCount})
          </button>
        ) : null}
      </div>

      {/* Clickable max-capacity bar chart */}
      <div
        role="region"
        aria-label="Service maximum capacity by departure time"
        className={`transition-opacity ${loading ? "opacity-65" : "opacity-100"}`}
      >
        {bars.length === 0 ? (
          <div className="flex h-28 items-center justify-center rounded-[3px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-4 text-center text-xs text-[var(--text-muted)]">
            {windowStartHm && windowEndHm
              ? `No services between ${windowStartHm} and ${windowEndHm}.`
              : "No services in this time block."}
          </div>
        ) : (
          <div className="relative">
            {/* Reference horizontal guidelines spanning the bar plot height */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-24 sm:h-28"
              aria-hidden="true"
            >
              <div className="absolute inset-x-0 top-0 border-t border-dashed border-[var(--border-subtle)]">
                <span className="float-right -mt-2 bg-[var(--bg-page)] pl-1 font-mono text-[9px] leading-none text-[var(--text-muted)]">
                  100%
                </span>
              </div>
              <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--border-subtle)]">
                <span className="float-right -mt-2 bg-[var(--bg-page)] pl-1 font-mono text-[9px] leading-none text-[var(--text-muted)]">
                  50%
                </span>
              </div>
            </div>

            <div
              ref={scrollRef}
              onScroll={(e) => {
                if (prevLayoutRef.current) {
                  prevLayoutRef.current.scrollLeft = e.currentTarget.scrollLeft;
                }
              }}
              onMouseLeave={() => setHoveredBarKey(null)}
              className="no-scrollbar relative z-10 overflow-x-auto pr-8"
            >
              <div ref={trackRef} className="relative min-w-full">
                {/* Bar plot row: 1 linear slot per minute */}
                <div className="relative flex h-24 w-full items-stretch border-b border-[var(--border-subtle)] sm:h-28">
                  {slots.map((slot) => {
                    const bar = slot.bar;
                    if (bar == null) {
                      return (
                        <span
                          key={slot.key}
                          aria-hidden="true"
                          className="min-w-[4px] flex-1 sm:min-w-[5px]"
                        />
                      );
                    }

                    const isSelected = selectedBarKey === bar.key;
                    const cap = bar.maxCapacityPct;
                    const liveCap = bar.liveMaxCapacityPct;
                    const typicalCap = bar.typicalMaxCapacityPct;
                    const barIdx = barIndexByKey.get(bar.key) ?? 0;
                    const countLabel = `${bar.trips.length} ${
                      bar.trips.length === 1 ? "train" : "trains"
                    }`;
                    const capLabel =
                      liveCap != null
                        ? typicalCap != null
                          ? `live max ${liveCap}% capacity, typical ${typicalCap}%`
                          : `live max ${liveCap}% capacity`
                        : cap != null
                          ? `max ${cap}% capacity`
                          : bar.allCancelled
                            ? "cancelled"
                            : "no capacity data";

                    return (
                      <button
                        key={bar.key}
                        ref={(el) => {
                          if (el) {
                            barElMapRef.current.set(bar.key, el);
                          } else {
                            barElMapRef.current.delete(bar.key);
                          }
                        }}
                        type="button"
                        aria-pressed={isSelected}
                        aria-label={`${bar.depTimeHm}, ${capLabel}, ${countLabel}`}
                        onClick={() => onSelectBar(isSelected ? null : bar.key)}
                        onMouseEnter={() => setHoveredBarKey(bar.key)}
                        onFocus={() => setHoveredBarKey(bar.key)}
                        onBlur={() =>
                          setHoveredBarKey((cur) => (cur === bar.key ? null : cur))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "ArrowRight" && barIdx < bars.length - 1) {
                            e.preventDefault();
                            barElMapRef.current.get(bars[barIdx + 1].key)?.focus();
                          } else if (e.key === "ArrowLeft" && barIdx > 0) {
                            e.preventDefault();
                            barElMapRef.current.get(bars[barIdx - 1].key)?.focus();
                          }
                        }}
                        className="group flex min-w-[4px] flex-1 cursor-pointer items-end justify-center px-[0.5px] pb-[1px] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--train-ink)] sm:min-w-[5px] sm:px-[1px]"
                      >
                        {liveCap != null ? (
                          <span className="relative block h-full w-full max-w-[16px]">
                            {typicalCap != null ? (
                              <span
                                aria-hidden="true"
                                className={`absolute inset-x-0 bottom-0 rounded-t-[1px] transition-colors sm:rounded-t-[2px] ${
                                  isSelected
                                    ? "bg-[var(--train-ink)]/38 forced-colors:border forced-colors:border-[ButtonText]"
                                    : "bg-[var(--text-muted)]/42 group-hover:bg-[var(--text-muted)]/62 forced-colors:border forced-colors:border-[ButtonText]"
                                }`}
                                style={{ height: formatBarHeightPct(typicalCap) }}
                              />
                            ) : null}
                            <span
                              aria-hidden="true"
                              className={`absolute inset-x-0 bottom-0 transition-colors ${
                                typicalCap == null || liveCap >= typicalCap
                                  ? "rounded-t-[1px] sm:rounded-t-[2px]"
                                  : ""
                              } ${
                                isSelected
                                  ? "bg-[var(--live-ink)] forced-colors:bg-[Highlight]"
                                  : "bg-[var(--live-ink)]/88 group-hover:bg-[var(--live-ink)] forced-colors:bg-[Highlight]"
                              }`}
                              style={{ height: formatBarHeightPct(liveCap) }}
                            />
                            {typicalCap != null &&
                            liveCap > typicalCap &&
                            typicalCap >= 6 &&
                            liveCap - typicalCap >= 4 ? (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 h-[1.5px] bg-[var(--bg-page)]/90 forced-colors:bg-[Canvas]"
                                style={{ bottom: formatBarHeightPct(typicalCap) }}
                              />
                            ) : null}
                            {isSelected ? (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-0 bottom-0 rounded-t-[1px] ring-1 ring-[var(--train-ink)] forced-colors:outline forced-colors:outline-2 forced-colors:outline-[ButtonText] sm:rounded-t-[2px]"
                                style={{
                                  height: formatBarHeightPct(
                                    typicalCap != null
                                      ? Math.max(liveCap, typicalCap)
                                      : liveCap,
                                  ),
                                }}
                              />
                            ) : null}
                          </span>
                        ) : cap != null ? (
                          <span
                            className={`block w-full max-w-[16px] rounded-t-[1px] transition-colors sm:rounded-t-[2px] ${
                              isSelected
                                ? "bg-[var(--train-ink)] forced-colors:bg-[Highlight]"
                                : "bg-[var(--text-muted)]/42 group-hover:bg-[var(--text-muted)]/68 forced-colors:border forced-colors:border-[ButtonText]"
                            }`}
                            style={{
                              height: formatBarHeightPct(cap),
                            }}
                          />
                        ) : bar.allCancelled ? (
                          <span
                            className={`block h-[8%] w-full max-w-[16px] rounded-t-[1px] border border-dashed transition-colors sm:rounded-t-[2px] ${
                              isSelected
                                ? "border-[var(--signal-crimson)] bg-[var(--signal-crimson)]/25"
                                : "border-[var(--signal-crimson)]/60 group-hover:bg-[var(--signal-crimson)]/15"
                            }`}
                          />
                        ) : (
                          <span
                            className={`block h-[6%] w-full max-w-[16px] rounded-t-[1px] border border-dashed transition-colors sm:rounded-t-[2px] ${
                              isSelected
                                ? "border-[var(--train-ink)] bg-[var(--train-ink)]/25 forced-colors:bg-[Highlight]"
                                : "border-[var(--border-control)]/70 group-hover:bg-[var(--text-muted)]/20"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}

                  {nowSlotRatio != null ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 z-20 w-0"
                      style={{ left: `${(nowSlotRatio * 100).toFixed(4)}%` }}
                    >
                      <span className="absolute top-0 bottom-0 left-0 border-l border-dashed border-[var(--train-ink)]/55" />
                      <span
                        className={`absolute top-0 left-0 bg-[var(--bg-page)] px-0.5 font-mono text-[9px] leading-none text-[var(--text-muted)] ${
                          nowSlotRatio < 0.04
                            ? ""
                            : nowSlotRatio > 0.96
                              ? "-translate-x-full"
                              : "-translate-x-1/2"
                        }`}
                      >
                        Now
                      </span>
                    </span>
                  ) : null}
                </div>

                {/* X-axis clock-aligned tick row */}
                <div className="relative h-5 w-full" aria-hidden="true">
                  {slotTicks.map((tick) => {
                    const pct = ((tick.slotIndex + 0.5) / slots.length) * 100;
                    const labelLeft = pct < 4 ? "0%" : `${pct.toFixed(4)}%`;
                    const labelAlign =
                      pct < 4
                        ? ""
                        : pct > 96
                          ? "-translate-x-full"
                          : "-translate-x-1/2";

                    return (
                      <div key={`${tick.slotIndex}:${tick.isSelected ? "s" : "r"}`}>
                        <span
                          className="absolute top-0 h-[3px] w-px -translate-x-1/2 bg-[var(--border-subtle)]"
                          style={{ left: `${pct.toFixed(4)}%` }}
                        />
                        <span
                          className={`absolute top-1 whitespace-nowrap font-mono text-[10px] leading-none tabular-nums ${labelAlign} ${
                            tick.isSelected
                              ? "font-semibold text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                          style={{ left: labelLeft }}
                        >
                          {tick.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
