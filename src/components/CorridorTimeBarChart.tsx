"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  buildCorridorTimeSlots,
  computeAnchoredScrollLeft,
  computeVerticalTimelineLayout,
  findNowSlotRatio,
  formatCorridorDayPrefix,
  resolveCorridorStep,
  VERTICAL_BAR_HEIGHT_PX,
  type CorridorBlockAnchor,
  type CorridorTimeBar,
} from "@/lib/corridor-timeline";
import { addCalendarDays } from "@/lib/rail/operators";
import {
  getCancelledHatchStyle,
  getCapacityTone,
  getLiveCapacityStyle,
  getPastCapacityStyle,
  getTypicalCapacityStyle,
  isCrushLoad,
} from "@/lib/crowding-color";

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

function formatCrowdingSourceLabel(
  source: CorridorTimeBar["carriageDisplay"]["source"],
): string | null {
  if (source === "live") return "Live";
  if (source === "typical") return "Typical";
  if (source === "completed") return "Completed";
  return null;
}

function getBlockVisualStyle(
  pct: number,
  source: CorridorTimeBar["carriageDisplay"]["source"],
) {
  if (source === "live") {
    return getLiveCapacityStyle(pct);
  }
  if (source === "completed") {
    return getPastCapacityStyle(pct);
  }
  return getTypicalCapacityStyle(pct, 2, true);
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
  onLoadEarlier,
  onLoadLater,
  loadingEarlier = false,
  loadingLater = false,
  canLoadEarlier = false,
  canLoadLater = false,
  canAutoLoadEarlier = false,
  canAutoLoadLater = false,
  earlierNote = null,
  laterNote = null,
  initialScrollTop = null,
  onScrollTopChange,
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
  onLoadEarlier?: () => void;
  onLoadLater?: () => void;
  loadingEarlier?: boolean;
  loadingLater?: boolean;
  canLoadEarlier?: boolean;
  canLoadLater?: boolean;
  canAutoLoadEarlier?: boolean;
  canAutoLoadLater?: boolean;
  earlierNote?: string | null;
  laterNote?: string | null;
  initialScrollTop?: number | null;
  onScrollTopChange?: (scrollTop: number) => void;
  rightSlot?: ReactNode;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [hoveredBarKey, setHoveredBarKey] = useState<string | null>(null);
  const [hoveredCoach, setHoveredCoach] = useState<{
    barKey: string;
    index: number;
  } | null>(null);
  const [dateInputOverride, setDateInputOverride] = useState<string | null>(
    null,
  );
  const [timeInputOverride, setTimeInputOverride] = useState<string | null>(
    null,
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const topStripRef = useRef<HTMLDivElement>(null);
  const bottomStripRef = useRef<HTMLDivElement>(null);
  const barElMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const hasCenteredForSeqRef = useRef<number | null>(null);
  const hasConsumedInitialScrollTopRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const autoLoadCooldownUntilRef = useRef(0);
  const programmaticRafRef = useRef<number | null>(null);
  const prevLayoutRef = useRef<{
    scrollResetSeq: number;
    barKeysSig: string;
    windowRangeSig: string;
    selectedBarKey: string | null;
    scrollTop: number;
    offsets: Map<string, number>;
  } | null>(null);
  const pickerId = useId();
  const dateInputId = useId();
  const timeInputId = useId();

  useEffect(() => {
    return () => {
      if (programmaticRafRef.current != null) {
        cancelAnimationFrame(programmaticRafRef.current);
        programmaticRafRef.current = null;
      }
    };
  }, []);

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

  const layout = useMemo(
    () =>
      computeVerticalTimelineLayout({
        slots,
        selectedBarKey,
        nowSlotRatio,
        referenceSlotRatio,
      }),
    [slots, selectedBarKey, nowSlotRatio, referenceSlotRatio],
  );

  const hasAnyPerCarriage = useMemo(
    () =>
      bars.some(
        (b) =>
          b.carriageDisplay.kind === "coaches" &&
          b.carriageDisplay.coaches.length > 1,
      ),
    [bars],
  );

  const hasLiveRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.source === "live"),
    [bars],
  );
  const hasTypicalRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.source === "typical"),
    [bars],
  );
  const hasCompletedRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.source === "completed"),
    [bars],
  );
  const hasWholeTrainRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.kind === "whole_train"),
    [bars],
  );
  const hasNoDataRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.kind === "none" && !b.allCancelled),
    [bars],
  );
  const hasCancelledRow = useMemo(
    () => bars.some((b) => b.carriageDisplay.kind === "cancelled" || b.allCancelled),
    [bars],
  );
  const hasCrushRow = useMemo(
    () =>
      bars.some((b) => {
        const d = b.carriageDisplay;
        if (d.kind === "coaches" && d.maxPct != null) return isCrushLoad(d.maxPct);
        if (d.kind === "whole_train" && d.wholeTrainPct != null) {
          return isCrushLoad(d.wholeTrainPct);
        }
        return false;
      }),
    [bars],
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

  // Center the chart only on initial load and explicit block navigation (`scrollResetSeq`),
  // or restore an exact persisted scrollTop when returning from a trip.
  // On live updates and continuous edge loads, anchor the vertical scroll position so visible rows stay pinned.
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || bars.length === 0) {
      prevLayoutRef.current = null;
      return;
    }

    const setProgrammaticScrollTop = (rawTop: number) => {
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const clamped = Math.max(0, Math.min(maxScroll, rawTop));
      isProgrammaticScrollRef.current = true;
      scroller.scrollTop = clamped;
      lastScrollTopRef.current = scroller.scrollTop;
      onScrollTopChange?.(scroller.scrollTop);
      if (programmaticRafRef.current != null) {
        cancelAnimationFrame(programmaticRafRef.current);
      }
      programmaticRafRef.current = requestAnimationFrame(() => {
        programmaticRafRef.current = null;
        isProgrammaticScrollRef.current = false;
      });
    };

    const scrollerRect = scroller.getBoundingClientRect();
    const measureRelTop = (el: HTMLElement) =>
      el.getBoundingClientRect().top - scrollerRect.top + scroller.scrollTop;

    const currentOffsets = new Map<string, number>();
    for (const bar of bars) {
      const el = barElMapRef.current.get(bar.key);
      if (el) {
        currentOffsets.set(bar.key, measureRelTop(el));
      }
    }

    const needsCenter = hasCenteredForSeqRef.current !== scrollResetSeq;
    if (needsCenter) {
      if (
        scrollResetSeq === 0 &&
        initialScrollTop != null &&
        !hasConsumedInitialScrollTopRef.current
      ) {
        hasConsumedInitialScrollTopRef.current = true;
        setProgrammaticScrollTop(initialScrollTop);
      } else if (scroller.scrollHeight > scroller.clientHeight + 2) {
        const trackOffsetTop = trackRef.current ? measureRelTop(trackRef.current) : 0;
        const selectedEl = selectedBarKey
          ? barElMapRef.current.get(selectedBarKey)
          : undefined;
        let targetTop: number;
        if (selectedEl) {
          targetTop =
            measureRelTop(selectedEl) +
            selectedEl.offsetHeight / 2 -
            scroller.clientHeight / 2;
        } else if (layout.nowYPx != null) {
          targetTop = trackOffsetTop + layout.nowYPx - scroller.clientHeight / 2;
        } else if (layout.referenceYPx != null) {
          targetTop =
            trackOffsetTop + layout.referenceYPx - scroller.clientHeight / 2;
        } else {
          targetTop =
            trackOffsetTop + layout.totalHeightPx / 2 - scroller.clientHeight / 2;
        }

        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        const topStripHeight = topStripRef.current?.offsetHeight ?? 0;
        const bottomStripHeight = bottomStripRef.current?.offsetHeight ?? 0;
        if (canLoadEarlier && maxScroll >= topStripHeight * 2) {
          const minAllowed = topStripHeight;
          const maxAllowed = Math.max(minAllowed, maxScroll - bottomStripHeight);
          targetTop = Math.max(minAllowed, Math.min(maxAllowed, targetTop));
        }

        setProgrammaticScrollTop(targetTop);
      } else {
        setProgrammaticScrollTop(0);
      }
      hasCenteredForSeqRef.current = scrollResetSeq;
    } else if (
      prevLayoutRef.current &&
      prevLayoutRef.current.scrollResetSeq === scrollResetSeq &&
      prevLayoutRef.current.selectedBarKey !== selectedBarKey &&
      selectedBarKey != null &&
      scroller.scrollHeight > scroller.clientHeight + 2
    ) {
      const selectedEl = barElMapRef.current.get(selectedBarKey);
      if (selectedEl) {
        const pad = 24;
        const elTop = measureRelTop(selectedEl);
        const elBottom = elTop + selectedEl.offsetHeight;
        const viewTop = scroller.scrollTop;
        const viewBottom = viewTop + scroller.clientHeight;
        if (elTop < viewTop + pad) {
          setProgrammaticScrollTop(Math.max(0, elTop - pad));
        } else if (elBottom > viewBottom - pad) {
          setProgrammaticScrollTop(
            Math.max(0, elBottom - scroller.clientHeight + pad),
          );
        }
      }
    } else if (
      prevLayoutRef.current &&
      prevLayoutRef.current.scrollResetSeq === scrollResetSeq &&
      (prevLayoutRef.current.barKeysSig !== barKeysSig ||
        prevLayoutRef.current.windowRangeSig !== windowRangeSig) &&
      scroller.scrollHeight > scroller.clientHeight + 2
    ) {
      const anchoredTop = computeAnchoredScrollLeft({
        prevScrollLeft: prevLayoutRef.current.scrollTop,
        prevOffsets: prevLayoutRef.current.offsets,
        nextOffsets: currentOffsets,
      });
      if (
        anchoredTop != null &&
        Math.abs(anchoredTop - scroller.scrollTop) > 0.5
      ) {
        setProgrammaticScrollTop(anchoredTop);
      }
    }

    prevLayoutRef.current = {
      scrollResetSeq,
      barKeysSig,
      windowRangeSig,
      selectedBarKey,
      scrollTop: scroller.scrollTop,
      offsets: currentOffsets,
    };
  }, [
    barKeysSig,
    bars,
    canLoadEarlier,
    initialScrollTop,
    layout.nowYPx,
    layout.referenceYPx,
    layout.totalHeightPx,
    onScrollTopChange,
    scrollResetSeq,
    selectedBarKey,
    windowRangeSig,
  ]);

  const topDate = selectedBar ? selectedBar.depDate : selectedDate;
  const topTime = selectedBar ? selectedBar.depTimeHm : selectedTime;
  const dayPrefix = formatCorridorDayPrefix(topDate, todayUk);
  const tomorrowUk = addCalendarDays(todayUk, 1);
  const startEdgePrefix =
    windowStartDate && windowStartDate !== todayUk
      ? formatCorridorDayPrefix(windowStartDate, todayUk)
      : "";
  const endEdgePrefix =
    windowEndDate && windowEndDate !== todayUk
      ? formatCorridorDayPrefix(windowEndDate, todayUk)
      : "";
  const showTopStrip = Boolean(canLoadEarlier || loadingEarlier || earlierNote);
  const showBottomStrip = Boolean(canLoadLater || loadingLater || laterNote);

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
        <p
          aria-live="polite"
          className="font-mono tabular-nums text-[var(--text-muted)]"
        >
          {activeBar ? (() => {
            const display = activeBar.carriageDisplay;
            const statusText = formatCrowdingSourceLabel(display.source);
            const hoveredSeg =
              hoveredCoach &&
              hoveredCoach.barKey === activeBar.key &&
              display.kind === "coaches"
                ? display.coaches[hoveredCoach.index] ?? null
                : null;
            const multiTrainSuffix =
              activeBar.trips.length > 1
                ? ` · ${activeBar.trips.length} trains`
                : null;

            return (
              <>
                <span className="font-semibold text-[var(--text-primary)]">
                  {activeBar.depTimeHm}
                </span>
                {" · "}
                {hoveredSeg ? (
                  <>
                    <span className="text-[var(--text-primary)]">
                      {`Coach ${hoveredSeg.coachNumber} ${hoveredSeg.loadingPct}%`}
                    </span>
                    {` · ${getCapacityTone(hoveredSeg.loadingPct).label}`}
                    {statusText ? (
                      <span
                        className={
                          display.source === "live"
                            ? "font-semibold text-[var(--live-ink)]"
                            : undefined
                        }
                      >
                        {` · ${statusText}`}
                      </span>
                    ) : null}
                    {multiTrainSuffix ? <span>{multiTrainSuffix}</span> : null}
                  </>
                ) : display.kind === "coaches" ? (
                  <>
                    <span className="text-[var(--text-primary)]">
                      {display.minPct === display.maxPct
                        ? `${display.maxPct}%`
                        : `${display.minPct}–${display.maxPct}%`}
                    </span>
                    <span>
                      {` · ${display.coaches.length} ${
                        display.coaches.length === 1 ? "coach" : "coaches"
                      }`}
                    </span>
                    {statusText ? (
                      <span
                        className={
                          display.source === "live"
                            ? "font-semibold text-[var(--live-ink)]"
                            : undefined
                        }
                      >
                        {` · ${statusText}`}
                      </span>
                    ) : null}
                    {display.source === "live" &&
                    activeBar.typicalMaxCapacityPct != null ? (
                      <span>
                        {` · Typical max ${activeBar.typicalMaxCapacityPct}%`}
                      </span>
                    ) : null}
                    {multiTrainSuffix ? <span>{multiTrainSuffix}</span> : null}
                  </>
                ) : display.kind === "whole_train" &&
                  display.wholeTrainPct != null ? (
                  <>
                    <span className="text-[var(--text-primary)]">
                      {`${display.wholeTrainPct}%`}
                    </span>
                    {statusText ? (
                      <span
                        className={
                          display.source === "live"
                            ? "font-semibold text-[var(--live-ink)]"
                            : undefined
                        }
                      >
                        {` · ${statusText}`}
                      </span>
                    ) : null}
                    {multiTrainSuffix ? <span>{multiTrainSuffix}</span> : null}
                  </>
                ) : display.kind === "cancelled" || activeBar.allCancelled ? (
                  <>
                    <span className="text-[var(--text-primary)]">
                      Cancelled
                    </span>
                    {multiTrainSuffix ? <span>{multiTrainSuffix}</span> : null}
                  </>
                ) : (
                  <>
                    <span className="text-[var(--text-primary)]">
                      No capacity data
                    </span>
                    {multiTrainSuffix ? <span>{multiTrainSuffix}</span> : null}
                  </>
                )}
              </>
            );
          })() : (
            <>
              <span>{windowRangeText}</span>
              {" · "}
              <span>
                {totalTripCount} {totalTripCount === 1 ? "train" : "trains"}
              </span>
              {" · "}
              <span>Carriage crowding</span>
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

      {/* Clickable 90°-rotated horizontal carriage-block timeline */}
      <div
        role="region"
        aria-label="Carriage crowding by departure time"
        className={`transition-opacity ${loading ? "opacity-65" : "opacity-100"}`}
      >
        {bars.length === 0 ? (
          <div className="flex h-28 items-center justify-center rounded-[3px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-4 text-center text-xs text-[var(--text-muted)]">
            {windowStartHm && windowEndHm
              ? `No services between ${windowStartHm} and ${windowEndHm}.`
              : "No services in this time block."}
          </div>
        ) : (
          <div className="space-y-1.5">
            {hasAnyPerCarriage ? (
              <div
                aria-hidden="true"
                className="flex items-center justify-between pl-[52px] pr-14 font-mono text-[10px] leading-none text-[var(--text-muted)] sm:pl-[56px]"
              >
                <span>← Front</span>
                <span>Rear →</span>
              </div>
            ) : null}

            <div
              ref={scrollRef}
              onScroll={(e) => {
                const scroller = e.currentTarget;
                const nextTop = scroller.scrollTop;
                const maxScroll = Math.max(
                  0,
                  scroller.scrollHeight - scroller.clientHeight,
                );
                if (prevLayoutRef.current) {
                  prevLayoutRef.current.scrollTop = nextTop;
                }
                onScrollTopChange?.(nextTop);

                const prevTop = lastScrollTopRef.current;
                lastScrollTopRef.current = nextTop;

                if (
                  isProgrammaticScrollRef.current ||
                  hasCenteredForSeqRef.current !== scrollResetSeq ||
                  maxScroll <= 8
                ) {
                  return;
                }
                const now = Date.now();
                if (now < autoLoadCooldownUntilRef.current) {
                  return;
                }

                const threshold =
                  maxScroll > 160
                    ? 48
                    : Math.min(28, Math.max(8, Math.floor(maxScroll * 0.35)));

                if (
                  nextTop < prevTop &&
                  nextTop <= threshold &&
                  canAutoLoadEarlier &&
                  !loading &&
                  !loadingEarlier &&
                  onLoadEarlier
                ) {
                  autoLoadCooldownUntilRef.current = now + 350;
                  onLoadEarlier();
                } else if (
                  nextTop > prevTop &&
                  maxScroll - nextTop <= threshold &&
                  canAutoLoadLater &&
                  !loading &&
                  !loadingLater &&
                  onLoadLater
                ) {
                  autoLoadCooldownUntilRef.current = now + 350;
                  onLoadLater();
                }
              }}
              onMouseLeave={() => {
                setHoveredBarKey(null);
                setHoveredCoach(null);
              }}
              className="raily-chart-scroller max-h-[340px] overflow-y-auto sm:max-h-[380px]"
            >
              {showTopStrip ? (
                <div
                  ref={topStripRef}
                  className="flex h-9 items-center gap-2 pl-[52px] pr-14 font-mono text-[11px] text-[var(--text-muted)] sm:pl-[56px]"
                >
                  {loadingEarlier ? (
                    <span aria-live="polite">Loading earlier…</span>
                  ) : canLoadEarlier && onLoadEarlier ? (
                    <>
                      <button
                        type="button"
                        onClick={onLoadEarlier}
                        disabled={loading}
                        className="cursor-pointer whitespace-nowrap transition-colors hover:text-[var(--text-primary)] disabled:cursor-default disabled:opacity-50"
                      >
                        {windowStartHm
                          ? `↑ Earlier before ${startEdgePrefix}${windowStartHm}`
                          : "↑ Earlier departures"}
                      </button>
                      {earlierNote ? (
                        <span className="truncate opacity-80">· {earlierNote}</span>
                      ) : null}
                    </>
                  ) : earlierNote ? (
                    <span className="truncate">{earlierNote}</span>
                  ) : null}
                </div>
              ) : null}

              <div
                ref={trackRef}
                className="relative flex w-full"
                style={{ height: `${layout.totalHeightPx}px` }}
              >
                {/* Left Y-axis clock-aligned tick column (including Now) */}
                <div
                  className="relative w-11 shrink-0 select-none sm:w-12"
                  aria-hidden="true"
                >
                  {layout.ticks.map((tick) => {
                    const labelTop =
                      tick.yPx < 8
                        ? 0
                        : tick.yPx > layout.totalHeightPx - 8
                          ? layout.totalHeightPx
                          : tick.yPx;
                    const labelAlign =
                      tick.yPx < 8
                        ? ""
                        : tick.yPx > layout.totalHeightPx - 8
                          ? "-translate-y-full"
                          : "-translate-y-1/2";

                    return (
                      <div key={`${tick.slotIndex}:${tick.isSelected ? "s" : "r"}`}>
                        <span
                          className="absolute right-0 h-px w-[3px] -translate-y-1/2 bg-[var(--border-subtle)]"
                          style={{ top: `${tick.yPx}px` }}
                        />
                        <span
                          className={`absolute right-2 whitespace-nowrap font-mono text-[10px] leading-none tabular-nums ${labelAlign} ${
                            tick.isSelected
                              ? "font-semibold text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                          style={{ top: `${labelTop}px` }}
                        >
                          {tick.label}
                        </span>
                      </div>
                    );
                  })}
                  {layout.nowYPx != null ? (
                    <span
                      className={`absolute right-2 whitespace-nowrap bg-[var(--bg-page)] px-0.5 font-mono text-[10px] font-semibold leading-none text-[var(--text-primary)] ${
                        layout.nowYPx < 8
                          ? ""
                          : layout.nowYPx > layout.totalHeightPx - 8
                            ? "-translate-y-full"
                            : "-translate-y-1/2"
                      }`}
                      style={{
                        top: `${
                          layout.nowYPx < 8
                            ? 0
                            : layout.nowYPx > layout.totalHeightPx - 8
                              ? layout.totalHeightPx
                              : layout.nowYPx
                        }px`,
                      }}
                    >
                      Now
                    </span>
                  ) : null}
                </div>

                {/* Center plot area: full-width horizontal multi-block carriage lines */}
                <div className="relative flex-1 border-l border-[var(--border-subtle)]">
                  {layout.nowYPx != null ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 z-0 border-t border-dashed border-[var(--train-ink)]/55"
                      style={{ top: `${layout.nowYPx}px` }}
                    />
                  ) : null}

                  {layout.rows.map((row) => {
                    const { bar } = row;
                    const display = bar.carriageDisplay;
                    const isSelected = selectedBarKey === bar.key;
                    const barIdx = barIndexByKey.get(bar.key) ?? 0;
                    const countLabel = `${bar.trips.length} ${
                      bar.trips.length === 1 ? "train" : "trains"
                    }`;
                    const summaryLabel =
                      display.kind === "coaches"
                        ? `${display.coaches.length} ${
                            display.coaches.length === 1 ? "coach" : "coaches"
                          }, ${
                            display.minPct === display.maxPct
                              ? `${display.maxPct}%`
                              : `${display.minPct}–${display.maxPct}%`
                          } ${display.source}`
                        : display.kind === "whole_train" &&
                            display.wholeTrainPct != null
                          ? `whole train ${display.wholeTrainPct}% ${display.source}`
                          : display.kind === "cancelled" || bar.allCancelled
                            ? "cancelled"
                            : "no capacity data";

                    const isTypicalDisplay = display.source === "typical";
                    const visualTopPx =
                      row.yPx - row.hitTopPx - VERTICAL_BAR_HEIGHT_PX / 2;
                    const stripStateClass = isSelected
                      ? "opacity-100 rounded-[2px] ring-1 ring-[var(--train-ink)] ring-offset-1 ring-offset-[var(--bg-page)] forced-colors:outline forced-colors:outline-2 forced-colors:outline-[ButtonText]"
                      : selectedBarKey != null
                        ? "opacity-55 rounded-[2px] group-hover:opacity-100 group-focus-visible:opacity-100"
                        : "opacity-100 rounded-[2px] group-hover:ring-1 group-hover:ring-[var(--border-control)] group-hover:ring-offset-1 group-hover:ring-offset-[var(--bg-page)]";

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
                        aria-label={`${bar.depTimeHm}, ${summaryLabel}, ${countLabel}`}
                        onClick={() => onSelectBar(isSelected ? null : bar.key)}
                        onMouseEnter={() => setHoveredBarKey(bar.key)}
                        onMouseLeave={() =>
                          setHoveredCoach((cur) =>
                            cur?.barKey === bar.key ? null : cur,
                          )
                        }
                        onFocus={() => {
                          setHoveredBarKey(bar.key);
                          setHoveredCoach(null);
                        }}
                        onBlur={() => {
                          setHoveredBarKey((cur) =>
                            cur === bar.key ? null : cur,
                          );
                          setHoveredCoach((cur) =>
                            cur?.barKey === bar.key ? null : cur,
                          );
                        }}
                        onKeyDown={(e) => {
                          if (
                            (e.key === "ArrowDown" || e.key === "ArrowRight") &&
                            barIdx < bars.length - 1
                          ) {
                            e.preventDefault();
                            barElMapRef.current.get(bars[barIdx + 1].key)?.focus();
                          } else if (
                            (e.key === "ArrowUp" || e.key === "ArrowLeft") &&
                            barIdx > 0
                          ) {
                            e.preventDefault();
                            barElMapRef.current.get(bars[barIdx - 1].key)?.focus();
                          } else if (e.key === "Home" && bars.length > 0) {
                            e.preventDefault();
                            barElMapRef.current.get(bars[0].key)?.focus();
                          } else if (e.key === "End" && bars.length > 0) {
                            e.preventDefault();
                            barElMapRef.current
                              .get(bars[bars.length - 1].key)
                              ?.focus();
                          }
                        }}
                        className="group absolute inset-x-0 z-10 cursor-pointer bg-transparent pl-2 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--train-ink)]"
                        style={{
                          top: `${row.hitTopPx}px`,
                          height: `${row.hitHeightPx}px`,
                        }}
                      >
                        <span
                          className={`absolute left-2 right-0 transition-opacity ${stripStateClass}`}
                          style={{
                            top: `${visualTopPx}px`,
                            height: `${VERTICAL_BAR_HEIGHT_PX}px`,
                          }}
                        >
                          {display.kind === "coaches" ? (
                            <span
                              className="grid h-full w-full gap-[2px]"
                              style={{
                                gridTemplateColumns: `repeat(${display.coaches.length}, minmax(0, 1fr))`,
                              }}
                            >
                              {display.coaches.map((coach, idx) => {
                                const tone = getCapacityTone(coach.loadingPct);
                                return (
                                  <span
                                    key={`${coach.coachNumber}-${idx}`}
                                    title={`Coach ${coach.coachNumber}: ${coach.loadingPct}% (${tone.label})`}
                                    onMouseEnter={() =>
                                      setHoveredCoach({
                                        barKey: bar.key,
                                        index: idx,
                                      })
                                    }
                                    className={`block h-full rounded-[1.5px] ${
                                      isTypicalDisplay ? "border" : ""
                                    } ${
                                      isCrushLoad(coach.loadingPct)
                                        ? "ring-1 ring-inset ring-[var(--train-ink)]/75"
                                        : ""
                                    }`}
                                    style={getBlockVisualStyle(
                                      coach.loadingPct,
                                      display.source,
                                    )}
                                  />
                                );
                              })}
                            </span>
                          ) : display.kind === "whole_train" &&
                            display.wholeTrainPct != null ? (
                            <span
                              className={`block h-full w-full rounded-[1.5px] ${
                                isTypicalDisplay ? "border" : ""
                              } ${
                                isCrushLoad(display.wholeTrainPct)
                                  ? "ring-1 ring-inset ring-[var(--train-ink)]/75"
                                  : ""
                              }`}
                              style={getBlockVisualStyle(
                                display.wholeTrainPct,
                                display.source,
                              )}
                            />
                          ) : display.kind === "cancelled" ||
                            bar.allCancelled ? (
                            <span className="flex h-full w-full items-center">
                              <span
                                className="block h-[5px] w-full rounded-[1.5px] border border-[var(--signal-crimson)] forced-colors:border-[CanvasText]"
                                style={getCancelledHatchStyle(1.5)}
                              />
                            </span>
                          ) : (
                            <span className="block h-full w-full rounded-[1.5px] border border-[var(--crowd-nodata-border)] bg-[var(--crowd-nodata-bg)] forced-colors:border-[GrayText]" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Right compact summary column: status dot + % / Canc / — */}
                <div
                  className="relative w-14 shrink-0 select-none"
                  aria-hidden="true"
                >
                  {layout.rows.map((row) => {
                    const { bar } = row;
                    const display = bar.carriageDisplay;
                    const isSelected = selectedBarKey === bar.key;
                    const dimmed = selectedBarKey != null && !isSelected;
                    const isLive = display.source === "live";
                    const isRunningNoSensor = !isLive && bar.hasRunning;
                    const isCancelled =
                      display.kind === "cancelled" || bar.allCancelled;
                    const pctVal =
                      display.kind === "coaches"
                        ? display.maxPct
                        : display.kind === "whole_train"
                          ? display.wholeTrainPct
                          : null;

                    return (
                      <span
                        key={`val-${bar.key}`}
                        className={`absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-1 pl-2 font-mono text-[11px] leading-none tabular-nums transition-opacity ${
                          dimmed ? "opacity-55" : "opacity-100"
                        }`}
                        style={{ top: `${row.yPx}px` }}
                      >
                        {isLive ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--live-ink)]" />
                        ) : isRunningNoSensor ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full border-[1.5px] border-[var(--live-ink)] bg-transparent" />
                        ) : null}

                        {isCancelled ? (
                          <span className="font-medium text-[var(--signal-crimson)]">
                            Canc
                          </span>
                        ) : pctVal != null ? (
                          <span
                            className={
                              isCrushLoad(pctVal)
                                ? "font-bold text-[var(--crowd-crush)]"
                                : isLive
                                  ? "font-semibold text-[var(--text-primary)]"
                                  : "text-[var(--text-muted)]"
                            }
                          >
                            {display.source === "typical" ? `~${pctVal}%` : `${pctVal}%`}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">—</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>

              {showBottomStrip ? (
                <div
                  ref={bottomStripRef}
                  className="flex h-9 items-center gap-2 pl-[52px] pr-14 font-mono text-[11px] text-[var(--text-muted)] sm:pl-[56px]"
                >
                  {loadingLater ? (
                    <span aria-live="polite">Loading later…</span>
                  ) : canLoadLater && onLoadLater ? (
                    <>
                      <button
                        type="button"
                        onClick={onLoadLater}
                        disabled={loading}
                        className="cursor-pointer whitespace-nowrap transition-colors hover:text-[var(--text-primary)] disabled:cursor-default disabled:opacity-50"
                      >
                        {windowEndHm
                          ? `↓ Later from ${endEdgePrefix}${windowEndHm}`
                          : "↓ Later departures"}
                      </button>
                      {laterNote ? (
                        <span className="truncate opacity-80">· {laterNote}</span>
                      ) : null}
                    </>
                  ) : laterNote ? (
                    <span className="truncate">{laterNote}</span>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Quiet 1-line micro-legend showing only active states in this window */}
            <div
              aria-hidden="true"
              className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[52px] font-mono text-[10px] leading-none text-[var(--text-muted)] sm:pl-[56px]"
            >
              {hasLiveRow ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2.5 rounded-[1px]"
                    style={{
                      backgroundColor: "var(--crowd-quiet)",
                      forcedColorAdjust: "none",
                    }}
                  />
                  <span>Live</span>
                </span>
              ) : null}
              {hasTypicalRow ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2.5 rounded-[1px] border"
                    style={getTypicalCapacityStyle(40, 2, true)}
                  />
                  <span>Typical</span>
                </span>
              ) : null}
              {hasCompletedRow ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2.5 rounded-[1px]"
                    style={getPastCapacityStyle(40)}
                  />
                  <span>Ran today</span>
                </span>
              ) : null}
              {hasWholeTrainRow && hasAnyPerCarriage ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-4 rounded-[1px]"
                    style={getPastCapacityStyle(40)}
                  />
                  <span>Whole train</span>
                </span>
              ) : null}
              {hasNoDataRow ? (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2.5 rounded-[1px] border border-[var(--crowd-nodata-border)] bg-[var(--crowd-nodata-bg)]" />
                  <span>No data</span>
                </span>
              ) : null}
              {hasCancelledRow ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-[5px] w-2.5 rounded-[1px] border border-[var(--signal-crimson)]"
                    style={getCancelledHatchStyle(1.5)}
                  />
                  <span>Cancelled</span>
                </span>
              ) : null}
              {hasCrushRow ? (
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2.5 rounded-[1px] ring-1 ring-inset ring-[var(--train-ink)]/75"
                    style={{
                      backgroundColor: "var(--crowd-crush)",
                      forcedColorAdjust: "none",
                    }}
                  />
                  <span className="font-semibold text-[var(--crowd-crush)]">
                    100% Crush
                  </span>
                </span>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
