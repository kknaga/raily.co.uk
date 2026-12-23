import type { LiveTripSnapshot } from "./queries/live-trips";
import { addCalendarDays } from "./rail/operators";

export type CorridorBlockAnchor = "center" | "before" | "after";

export type CorridorStepResult =
  | { kind: "selectBar"; bar: CorridorTimeBar }
  | {
      kind: "fetchBlock";
      date: string;
      atTime: string;
      anchor: "before" | "after";
      autoSelectBar: "first" | "last";
    };

export interface CorridorTimeBar {
  key: string;
  depDate: string;
  depTimeHm: string;
  depMs: number | null;
  maxCapacityPct: number | null;
  liveMaxCapacityPct: number | null;
  typicalMaxCapacityPct: number | null;
  trips: LiveTripSnapshot[];
  hasLive: boolean;
  allCancelled: boolean;
  allCompleted: boolean;
  hasDelayed: boolean;
}

export interface CorridorTimeSlot {
  slotMs: number;
  key: string;
  depDate: string;
  depTimeHm: string;
  bar: CorridorTimeBar | null;
}

export interface CorridorTimeSlotTick {
  slotIndex: number;
  label: string;
  isSelected: boolean;
}

const UK_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const UK_TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeHm(hm: string): string {
  return hm.startsWith("24:") ? `00:${hm.slice(3)}` : hm;
}

export function formatCorridorDayPrefix(date: string, todayUk: string): string {
  if (!date || date === todayUk) return "";
  const tomorrowUk = addCalendarDays(todayUk, 1);
  if (date === tomorrowUk) return "Tmrw ";
  return `${date.slice(5)} `;
}

function getTripDepMs(trip: LiveTripSnapshot): number {
  const iso = trip.scheduledDeparture ?? trip.actualDeparture;
  return iso ? Date.parse(iso) : Number.NaN;
}

/**
 * Merges extra departure snapshots (e.g. from loading later blocks) onto `baseTrips`,
 * keeping `baseTrips` entries on conflicts, preserving cross-midnight services with the
 * same UID/time on different dates, dropping aged-out extra trips before `minDepMs`, and
 * sorting strictly chronologically.
 */
export function mergeCorridorTrips(
  baseTrips: ReadonlyArray<LiveTripSnapshot>,
  extraTrips: ReadonlyArray<LiveTripSnapshot>,
  minDepMs?: number | null,
): LiveTripSnapshot[] {
  if (extraTrips.length === 0) return [...baseTrips];

  const seenRids = new Set<string>();
  const seenKeys = new Set<string>();
  const seenUidHms = new Set<string>();
  const merged: LiveTripSnapshot[] = [];

  const record = (trip: LiveTripSnapshot) => {
    const rid = trip.rid?.trim();
    const key = `${trip.serviceDate}|${trip.tripKey}`;
    const uidHm = `${trip.serviceDate}|${trip.uid.trim().toUpperCase()}|${trip.depTimeHm.trim()}`;
    if (rid) seenRids.add(rid);
    seenKeys.add(key);
    seenUidHms.add(uidHm);
    merged.push(trip);
  };

  for (const trip of baseTrips) {
    record(trip);
  }

  const enforceMin = minDepMs != null && Number.isFinite(minDepMs);
  for (const trip of extraTrips) {
    const depMs = getTripDepMs(trip);
    if (enforceMin && Number.isFinite(depMs) && depMs < minDepMs!) {
      continue;
    }
    const rid = trip.rid?.trim();
    const key = `${trip.serviceDate}|${trip.tripKey}`;
    const uidHm = `${trip.serviceDate}|${trip.uid.trim().toUpperCase()}|${trip.depTimeHm.trim()}`;
    if (
      (rid && seenRids.has(rid)) ||
      seenKeys.has(key) ||
      seenUidHms.has(uidHm)
    ) {
      continue;
    }
    record(trip);
  }

  return merged.sort((a, b) => {
    const aMs = getTripDepMs(a);
    const bMs = getTripDepMs(b);
    const aOk = Number.isFinite(aMs);
    const bOk = Number.isFinite(bMs);
    if (aOk && bOk && aMs !== bMs) return aMs - bMs;
    if (aOk && !bOk) return -1;
    if (!aOk && bOk) return 1;
    const aFallback = `${a.serviceDate}|${a.depTimeHm}|${a.uid}`;
    const bFallback = `${b.serviceDate}|${b.depTimeHm}|${b.uid}`;
    return aFallback.localeCompare(bFallback);
  });
}

function formatUkDateAndHm(
  iso: string | null | undefined,
  fallbackDate: string,
  fallbackHm: string,
): { depDate: string; depTimeHm: string; depMs: number | null } {
  if (iso) {
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) {
      const d = new Date(ms);
      return {
        depDate: UK_DATE_FMT.format(d),
        depTimeHm: normalizeHm(UK_TIME_FMT.format(d)),
        depMs: ms,
      };
    }
  }
  const cleanHm = normalizeHm(fallbackHm.trim());
  return {
    depDate: fallbackDate,
    depTimeHm: cleanHm && cleanHm !== "-" ? cleanHm : "--:--",
    depMs: null,
  };
}

function getMaxLoadingPct(
  coaches: ReadonlyArray<{ loadingPct: number }> | undefined,
  wholeTrainPct: number | null | undefined,
): number | null {
  if (coaches && coaches.length > 0) {
    let max = -1;
    for (const c of coaches) {
      if (Number.isFinite(c.loadingPct)) {
        const val = clampPct(c.loadingPct);
        if (val > max) max = val;
      }
    }
    return max >= 0 ? max : null;
  }
  if (wholeTrainPct != null && Number.isFinite(wholeTrainPct)) {
    return clampPct(wholeTrainPct);
  }
  return null;
}

/**
 * Returns the maximum live capacity percentage across carriages (or whole-train reading)
 * for a live service, or null otherwise.
 */
export function getTripLiveMaxCapacityPct(trip: LiveTripSnapshot): number | null {
  return trip.status === "live"
    ? getMaxLoadingPct(trip.liveCoaches, trip.liveWholeTrainPct)
    : null;
}

/**
 * Returns the maximum typical/historical capacity percentage across carriages
 * (or whole-train reading), or null when cancelled, not running, or unavailable.
 */
export function getTripTypicalMaxCapacityPct(
  trip: LiveTripSnapshot,
): number | null {
  if (trip.status === "cancelled" || trip.status === "not_running") {
    return null;
  }
  return getMaxLoadingPct(trip.historicalCoaches, trip.historicalWholeTrainPct);
}

/**
 * Returns the maximum capacity percentage reached across all carriages (never the average),
 * or null when the service is cancelled, not running, or has no capacity readings.
 */
export function getTripMaxCapacityPct(trip: LiveTripSnapshot): number | null {
  if (trip.status === "cancelled" || trip.status === "not_running") {
    return null;
  }

  if (trip.status === "live") {
    return getTripLiveMaxCapacityPct(trip);
  }

  if (trip.status === "completed") {
    return getMaxLoadingPct(trip.completedCoaches, trip.completedWholeTrainPct);
  }

  // scheduled | running (without live sensor)
  return getTripTypicalMaxCapacityPct(trip);
}

/**
 * Groups trips sharing the exact same UK departure minute into chronologically sorted bars.
 * Each bar's maxCapacityPct is the highest capacity across all carriages of all trips in that bar.
 */
export function buildCorridorTimeBars(
  trips: ReadonlyArray<LiveTripSnapshot>,
): CorridorTimeBar[] {
  const byKey = new Map<string, CorridorTimeBar>();

  for (const trip of trips) {
    const depIso = trip.scheduledDeparture ?? trip.actualDeparture;
    const { depDate, depTimeHm, depMs } = formatUkDateAndHm(
      depIso,
      trip.serviceDate,
      trip.depTimeHm,
    );
    const key = `${depDate}|${depTimeHm}`;
    const tripMax = getTripMaxCapacityPct(trip);
    const tripLiveMax = getTripLiveMaxCapacityPct(trip);
    const tripTypicalMax = getTripTypicalMaxCapacityPct(trip);
    const isDelayed =
      !trip.isCancelled &&
      trip.status !== "cancelled" &&
      trip.depDelayMin != null &&
      trip.depDelayMin > 1;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        key,
        depDate,
        depTimeHm,
        depMs,
        maxCapacityPct: tripMax,
        liveMaxCapacityPct: tripLiveMax,
        typicalMaxCapacityPct: tripTypicalMax,
        trips: [trip],
        hasLive: trip.status === "live",
        allCancelled: trip.status === "cancelled",
        allCompleted: trip.status === "completed",
        hasDelayed: isDelayed,
      });
    } else {
      existing.trips.push(trip);
      if (existing.depMs == null && depMs != null) {
        existing.depMs = depMs;
      }
      if (tripMax != null) {
        existing.maxCapacityPct =
          existing.maxCapacityPct == null
            ? tripMax
            : Math.max(existing.maxCapacityPct, tripMax);
      }
      if (tripLiveMax != null) {
        existing.liveMaxCapacityPct =
          existing.liveMaxCapacityPct == null
            ? tripLiveMax
            : Math.max(existing.liveMaxCapacityPct, tripLiveMax);
      }
      if (tripTypicalMax != null) {
        existing.typicalMaxCapacityPct =
          existing.typicalMaxCapacityPct == null
            ? tripTypicalMax
            : Math.max(existing.typicalMaxCapacityPct, tripTypicalMax);
      }
      if (trip.status === "live") existing.hasLive = true;
      if (trip.status !== "cancelled") existing.allCancelled = false;
      if (trip.status !== "completed") existing.allCompleted = false;
      if (isDelayed) existing.hasDelayed = true;
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.depMs != null && b.depMs != null && a.depMs !== b.depMs) {
      return a.depMs - b.depMs;
    }
    if (a.depMs != null && b.depMs == null) return -1;
    if (a.depMs == null && b.depMs != null) return 1;
    return a.key.localeCompare(b.key);
  });
}

/**
 * Returns the insertion index where a vertical "Now" hairline should appear
 * (before bars[idx], or after the last bar when idx === bars.length), or null if outside window.
 */
export function findNowDividerIndex(
  bars: ReadonlyArray<CorridorTimeBar>,
  nowMs: number,
  windowStartMs?: number | null,
  windowEndMs?: number | null,
): number | null {
  if (bars.length === 0 || !Number.isFinite(nowMs)) return null;
  if (windowStartMs != null && windowEndMs != null) {
    if (nowMs < windowStartMs || nowMs > windowEndMs) return null;
  }
  const idx = bars.findIndex((b) => b.depMs != null && b.depMs >= nowMs);
  return idx === -1 ? bars.length : idx;
}

/**
 * Picks which X-axis HH:MM labels render so labels never collide,
 * always keeping the selected bar's label visible.
 */
export function computeBarTickMask(
  barCount: number,
  selectedIndex: number | null,
): boolean[] {
  if (barCount <= 0) return [];
  if (barCount <= 8) {
    return Array.from({ length: barCount }, () => true);
  }

  const step = barCount <= 14 ? 2 : 3;
  const mask = Array.from({ length: barCount }, (_, idx) => {
    if (idx === 0 || idx === barCount - 1) return true;
    if (idx % step === 0 && idx < barCount - 1) {
      // Avoid crowding right next to the last tick
      if (idx === barCount - 2) return false;
      return true;
    }
    return false;
  });

  if (
    selectedIndex != null &&
    selectedIndex >= 0 &&
    selectedIndex < barCount
  ) {
    mask[selectedIndex] = true;
    if (selectedIndex - 1 >= 0 && selectedIndex - 1 !== 0) {
      mask[selectedIndex - 1] = false;
    }
    if (selectedIndex + 1 < barCount && selectedIndex + 1 !== barCount - 1) {
      mask[selectedIndex + 1] = false;
    }
  }

  return mask;
}

export function selectVisibleBlockTrips({
  regularTrips,
  selectedBar,
  blockAnchor,
  targetMs,
}: {
  allTrips: ReadonlyArray<LiveTripSnapshot>;
  regularTrips: ReadonlyArray<LiveTripSnapshot>;
  selectedBar: CorridorTimeBar | null;
  blockAnchor: CorridorBlockAnchor;
  targetMs: number | null;
}): {
  isBarFiltered: boolean;
  showPinnedSection: boolean;
  primaryTrips: LiveTripSnapshot[];
  earlierTrips: LiveTripSnapshot[];
} {
  if (selectedBar != null) {
    // Use selectedBar.trips (derived from allTrips) so clicking a bar for a pinned service still shows it
    return {
      isBarFiltered: true,
      showPinnedSection: false,
      primaryTrips: [...selectedBar.trips],
      earlierTrips: [],
    };
  }

  if (blockAnchor === "center" && targetMs != null && Number.isFinite(targetMs)) {
    const cutoffMs = targetMs - 5 * 60_000;
    const upcoming: LiveTripSnapshot[] = [];
    const earlier: LiveTripSnapshot[] = [];
    for (const trip of regularTrips) {
      const iso = trip.scheduledDeparture ?? trip.actualDeparture;
      const depMs = iso ? Date.parse(iso) : Number.NaN;
      if (!Number.isFinite(depMs) || depMs >= cutoffMs) {
        upcoming.push(trip);
      } else {
        earlier.push(trip);
      }
    }
    return {
      isBarFiltered: false,
      showPinnedSection: true,
      primaryTrips: upcoming,
      earlierTrips: earlier,
    };
  }

  return {
    isBarFiltered: false,
    showPinnedSection: true,
    primaryTrips: [...regularTrips],
    earlierTrips: [],
  };
}

/**
 * Keeps a user-selected bar visible in the chart if a live sliding-window update
 * moves past it, while always preferring the freshest bar data when it is still present.
 */
export function mergeSelectedBarIfMissing(
  bars: ReadonlyArray<CorridorTimeBar>,
  selectedFallback: CorridorTimeBar | null,
): CorridorTimeBar[] {
  if (!selectedFallback) return [...bars];
  if (bars.some((b) => b.key === selectedFallback.key)) {
    return [...bars];
  }
  return [...bars, selectedFallback].sort((a, b) => {
    if (a.depMs != null && b.depMs != null && a.depMs !== b.depMs) {
      return a.depMs - b.depMs;
    }
    if (a.depMs != null && b.depMs == null) return -1;
    if (a.depMs == null && b.depMs != null) return 1;
    return a.key.localeCompare(b.key);
  });
}

/**
 * Computes an adjusted horizontal `scrollLeft` after bars shift (e.g. a live update
 * drops an older bar on the left edge) so the visible bars stay visually pinned.
 * Returns `null` when no scroll adjustment is needed.
 */
export function computeAnchoredScrollLeft({
  prevScrollLeft,
  prevOffsets,
  nextOffsets,
}: {
  prevScrollLeft: number;
  prevOffsets: ReadonlyMap<string, number>;
  nextOffsets: ReadonlyMap<string, number>;
}): number | null {
  if (prevOffsets.size === 0 || nextOffsets.size === 0) return null;

  let anchorKey: string | null = null;
  let anchorPrevOffset = Number.POSITIVE_INFINITY;
  let fallbackKey: string | null = null;
  let fallbackPrevOffset = Number.NEGATIVE_INFINITY;

  for (const [key, prevOffset] of prevOffsets) {
    if (!nextOffsets.has(key)) continue;
    if (prevOffset >= prevScrollLeft - 1) {
      if (prevOffset < anchorPrevOffset) {
        anchorPrevOffset = prevOffset;
        anchorKey = key;
      }
    } else if (prevOffset > fallbackPrevOffset) {
      fallbackPrevOffset = prevOffset;
      fallbackKey = key;
    }
  }

  const chosenKey = anchorKey ?? fallbackKey;
  if (!chosenKey) return null;

  const oldOffset = prevOffsets.get(chosenKey);
  const newOffset = nextOffsets.get(chosenKey);
  if (oldOffset == null || newOffset == null) return null;

  const delta = newOffset - oldOffset;
  if (Math.abs(delta) <= 0.5) return null;

  return Math.max(0, prevScrollLeft + delta);
}

function addOneMinuteToDateHm(
  date: string,
  hm: string,
): { date: string; atTime: string } {
  const [rawH, rawM] = hm.split(":").map(Number);
  if (!Number.isFinite(rawH) || !Number.isFinite(rawM)) {
    return { date, atTime: hm };
  }
  const total = rawH * 60 + rawM + 1;
  const dayOffset = Math.floor(total / 1440);
  const mod = ((total % 1440) + 1440) % 1440;
  const hh = Math.floor(mod / 60);
  const mm = mod % 60;
  return {
    date: dayOffset === 0 ? date : addCalendarDays(date, dayOffset),
    atTime: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
  };
}

/**
 * Resolves a single "earlier" or "later" step across departure bars in the current block,
 * falling back to an adjacent block fetch only when crossing past the block boundary.
 */
export function resolveCorridorStep({
  direction,
  bars,
  selectedBarKey,
  referenceMs,
  windowStartMs,
  windowStartDate,
  windowStartHm,
  windowEndDate,
  windowEndHm,
  selectedDate,
  selectedTime,
}: {
  direction: "earlier" | "later";
  bars: ReadonlyArray<CorridorTimeBar>;
  selectedBarKey: string | null;
  referenceMs: number | null;
  windowStartMs?: number | null;
  windowStartDate?: string;
  windowStartHm?: string;
  windowEndDate?: string;
  windowEndHm?: string;
  selectedDate: string;
  selectedTime: string;
}): CorridorStepResult {
  if (bars.length === 0) {
    if (direction === "earlier") {
      return {
        kind: "fetchBlock",
        date: windowStartDate ?? selectedDate,
        atTime: windowStartHm ?? selectedTime,
        anchor: "before",
        autoSelectBar: "last",
      };
    }
    return {
      kind: "fetchBlock",
      date: windowEndDate ?? selectedDate,
      atTime: windowEndHm ?? selectedTime,
      anchor: "after",
      autoSelectBar: "first",
    };
  }

  const selectedIdx = selectedBarKey
    ? bars.findIndex((b) => b.key === selectedBarKey)
    : -1;

  if (selectedIdx >= 0) {
    if (direction === "earlier") {
      if (selectedIdx > 0) {
        return { kind: "selectBar", bar: bars[selectedIdx - 1] };
      }
      const first = bars[0];
      const isAgedOutFallback =
        first.depMs != null &&
        windowStartMs != null &&
        Number.isFinite(windowStartMs) &&
        first.depMs < windowStartMs;
      if (isAgedOutFallback) {
        return {
          kind: "fetchBlock",
          date: first.depDate,
          atTime: first.depTimeHm,
          anchor: "before",
          autoSelectBar: "last",
        };
      }
      return {
        kind: "fetchBlock",
        date: windowStartDate && windowStartHm ? windowStartDate : first.depDate,
        atTime: windowStartDate && windowStartHm ? windowStartHm : first.depTimeHm,
        anchor: "before",
        autoSelectBar: "last",
      };
    }

    if (selectedIdx < bars.length - 1) {
      return { kind: "selectBar", bar: bars[selectedIdx + 1] };
    }
    if (windowEndDate && windowEndHm) {
      return {
        kind: "fetchBlock",
        date: windowEndDate,
        atTime: windowEndHm,
        anchor: "after",
        autoSelectBar: "first",
      };
    }
    const last = bars[bars.length - 1];
    const nextMin = addOneMinuteToDateHm(last.depDate, last.depTimeHm);
    return {
      kind: "fetchBlock",
      date: nextMin.date,
      atTime: nextMin.atTime,
      anchor: "after",
      autoSelectBar: "first",
    };
  }

  const refMinuteMs =
    referenceMs != null && Number.isFinite(referenceMs)
      ? Math.floor(referenceMs / 60_000) * 60_000
      : null;
  const refKey = `${selectedDate}|${selectedTime}`;

  if (direction === "earlier") {
    for (let i = bars.length - 1; i >= 0; i--) {
      const bar = bars[i];
      const isBefore =
        bar.depMs != null && refMinuteMs != null
          ? bar.depMs < refMinuteMs
          : bar.key < refKey;
      if (isBefore) {
        return { kind: "selectBar", bar };
      }
    }
    return {
      kind: "fetchBlock",
      date: windowStartDate ?? selectedDate,
      atTime: windowStartHm ?? selectedTime,
      anchor: "before",
      autoSelectBar: "last",
    };
  }

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const isAfter =
      bar.depMs != null && refMinuteMs != null
        ? bar.depMs > refMinuteMs
        : bar.key > refKey;
    if (isAfter) {
      return { kind: "selectBar", bar };
    }
  }
  return {
    kind: "fetchBlock",
    date: windowEndDate ?? selectedDate,
    atTime: windowEndHm ?? selectedTime,
    anchor: "after",
    autoSelectBar: "first",
  };
}

const MAX_TIME_SLOTS = 720;

/**
 * Expands departure bars onto a linear 1-minute grid covering the window (and any
 * bar falling outside it, such as an aged-out selected fallback bar), capped at
 * 720 slots (12 hours). Minutes with no departure produce empty slots (`bar: null`).
 */
export function buildCorridorTimeSlots(
  bars: ReadonlyArray<CorridorTimeBar>,
  windowStartMs?: number | null,
  windowEndMs?: number | null,
): CorridorTimeSlot[] {
  const byMinute = new Map<number, CorridorTimeBar>();
  let minBarMinute = Number.POSITIVE_INFINITY;
  let maxBarMinute = Number.NEGATIVE_INFINITY;

  for (const bar of bars) {
    if (bar.depMs != null && Number.isFinite(bar.depMs)) {
      const minuteMs = Math.floor(bar.depMs / 60_000) * 60_000;
      if (!byMinute.has(minuteMs)) {
        byMinute.set(minuteMs, bar);
      }
      if (minuteMs < minBarMinute) minBarMinute = minuteMs;
      if (minuteMs > maxBarMinute) maxBarMinute = minuteMs;
    }
  }

  let rangeStartMs: number;
  let rangeEndMs: number;
  const hasWindow =
    windowStartMs != null &&
    windowEndMs != null &&
    Number.isFinite(windowStartMs) &&
    Number.isFinite(windowEndMs) &&
    windowEndMs > windowStartMs;

  if (hasWindow) {
    rangeStartMs = Math.floor(windowStartMs / 60_000) * 60_000;
    rangeEndMs = Math.floor((windowEndMs - 1) / 60_000) * 60_000;
  } else if (byMinute.size > 0) {
    rangeStartMs = minBarMinute;
    rangeEndMs = maxBarMinute;
  } else {
    return bars.map((bar, idx) => ({
      slotMs: idx * 60_000,
      key: bar.key,
      depDate: bar.depDate,
      depTimeHm: bar.depTimeHm,
      bar,
    }));
  }

  if (byMinute.size > 0) {
    if (minBarMinute < rangeStartMs) rangeStartMs = minBarMinute;
    if (maxBarMinute > rangeEndMs) rangeEndMs = maxBarMinute;
  }

  const slotCount = Math.floor((rangeEndMs - rangeStartMs) / 60_000) + 1;
  if (slotCount > MAX_TIME_SLOTS) {
    rangeEndMs = rangeStartMs + (MAX_TIME_SLOTS - 1) * 60_000;
  }

  const slots: CorridorTimeSlot[] = [];
  for (let ms = rangeStartMs; ms <= rangeEndMs; ms += 60_000) {
    const bar = byMinute.get(ms) ?? null;
    if (bar) {
      slots.push({
        slotMs: ms,
        key: bar.key,
        depDate: bar.depDate,
        depTimeHm: bar.depTimeHm,
        bar,
      });
    } else {
      const d = new Date(ms);
      slots.push({
        slotMs: ms,
        key: `empty:${ms}`,
        depDate: UK_DATE_FMT.format(d),
        depTimeHm: normalizeHm(UK_TIME_FMT.format(d)),
        bar: null,
      });
    }
  }

  return slots;
}

/**
 * Returns the linear horizontal ratio [0, 1] for the "Now" hairline along the
 * time-slot axis, or null when now falls outside the visible window / slot range.
 */
export function findNowSlotRatio(
  slots: ReadonlyArray<CorridorTimeSlot>,
  nowMs: number,
  windowStartMs?: number | null,
  windowEndMs?: number | null,
): number | null {
  if (slots.length === 0 || !Number.isFinite(nowMs)) return null;
  if (windowStartMs != null && windowEndMs != null) {
    if (nowMs < windowStartMs || nowMs > windowEndMs) return null;
  }
  const axisStartMs = slots[0].slotMs;
  const axisEndMs = slots[slots.length - 1].slotMs + 60_000;
  if (nowMs < axisStartMs || nowMs > axisEndMs) return null;
  return Math.max(0, Math.min(1, (nowMs - axisStartMs) / (axisEndMs - axisStartMs)));
}

/**
 * Picks clock-aligned HH:MM ticks along the 1-minute slot axis, always keeping
 * the selected bar's timestamp visible and suppressing colliding neighbors.
 */
export function computeTimeSlotTicks(
  slots: ReadonlyArray<CorridorTimeSlot>,
  selectedSlotIndex: number | null,
): CorridorTimeSlotTick[] {
  if (slots.length === 0) return [];

  const stepMin =
    slots.length <= 35
      ? 5
      : slots.length <= 70
        ? 10
        : slots.length <= 140
          ? 15
          : 30;

  const hasValidSelection =
    selectedSlotIndex != null &&
    selectedSlotIndex >= 0 &&
    selectedSlotIndex < slots.length;
  const minGapSlots =
    slots.length > 60
      ? Math.max(8, Math.ceil(stepMin * 0.65))
      : Math.max(4, Math.ceil(stepMin * 0.65));

  const ticks: CorridorTimeSlotTick[] = [];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const minute = Number(slot.depTimeHm.slice(3, 5));
    if (!Number.isFinite(minute) || minute % stepMin !== 0) continue;
    if (
      hasValidSelection &&
      selectedSlotIndex != null &&
      Math.abs(i - selectedSlotIndex) < minGapSlots
    ) {
      continue;
    }
    ticks.push({
      slotIndex: i,
      label: slot.depTimeHm,
      isSelected: false,
    });
  }

  if (hasValidSelection && selectedSlotIndex != null) {
    ticks.push({
      slotIndex: selectedSlotIndex,
      label: slots[selectedSlotIndex].depTimeHm,
      isSelected: true,
    });
    ticks.sort((a, b) => a.slotIndex - b.slotIndex);
  }

  return ticks;
}
