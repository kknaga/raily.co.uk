import type { LiveTripSnapshot } from "./queries/live-trips";

export type CorridorBlockAnchor = "center" | "before" | "after";

export interface CorridorTimeBar {
  key: string;
  depDate: string;
  depTimeHm: string;
  depMs: number | null;
  maxCapacityPct: number | null;
  trips: LiveTripSnapshot[];
  hasLive: boolean;
  allCancelled: boolean;
  allCompleted: boolean;
  hasDelayed: boolean;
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

/**
 * Returns the maximum capacity percentage reached across all carriages (never the average),
 * or null when the service is cancelled, not running, or has no capacity readings.
 */
export function getTripMaxCapacityPct(trip: LiveTripSnapshot): number | null {
  if (trip.status === "cancelled" || trip.status === "not_running") {
    return null;
  }

  if (trip.status === "live") {
    if (trip.liveCoaches.length > 0) {
      let max = -1;
      for (const c of trip.liveCoaches) {
        if (Number.isFinite(c.loadingPct)) {
          const val = clampPct(c.loadingPct);
          if (val > max) max = val;
        }
      }
      return max >= 0 ? max : null;
    }
    if (
      trip.liveWholeTrainPct != null &&
      Number.isFinite(trip.liveWholeTrainPct)
    ) {
      return clampPct(trip.liveWholeTrainPct);
    }
    return null;
  }

  if (trip.status === "completed") {
    if (trip.completedCoaches && trip.completedCoaches.length > 0) {
      let max = -1;
      for (const c of trip.completedCoaches) {
        if (Number.isFinite(c.loadingPct)) {
          const val = clampPct(c.loadingPct);
          if (val > max) max = val;
        }
      }
      return max >= 0 ? max : null;
    }
    if (
      trip.completedWholeTrainPct != null &&
      Number.isFinite(trip.completedWholeTrainPct)
    ) {
      return clampPct(trip.completedWholeTrainPct);
    }
    return null;
  }

  // scheduled | running (without live sensor)
  if (trip.historicalCoaches && trip.historicalCoaches.length > 0) {
    let max = -1;
    for (const c of trip.historicalCoaches) {
      if (Number.isFinite(c.loadingPct)) {
        const val = clampPct(c.loadingPct);
        if (val > max) max = val;
      }
    }
    return max >= 0 ? max : null;
  }
  if (
    trip.historicalWholeTrainPct != null &&
    Number.isFinite(trip.historicalWholeTrainPct)
  ) {
    return clampPct(trip.historicalWholeTrainPct);
  }
  return null;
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
