import { formatTimeHm } from "@/lib/format";
import { addCalendarDays, getTodayUkDateStr } from "@/lib/rail/operators";

export interface DayCadenceSummary {
  totalTrips: number;
  activeTrips: number;
  firstDepartureIso: string | null;
  lastDepartureIso: string | null;
  medianIntervalMin: number | null;
  trainsPerHour: number | null;
  cadenceLabel: string;
  spanLabel: string | null;
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function sortedMedian(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function sortedIqr(sorted: number[]): number {
  if (sorted.length < 4) return Number.POSITIVE_INFINITY;
  const q1Idx = Math.floor(sorted.length * 0.25);
  const q3Idx = Math.floor(sorted.length * 0.75);
  return sorted[q3Idx] - sorted[q1Idx];
}

/**
 * Computes single-day route cadence, service span, and frequency metrics in O(N log N).
 */
export function computeDayCadence(
  items: ReadonlyArray<{
    scheduledDeparture: string | null;
    isCancelled?: boolean;
  }>,
): DayCadenceSummary {
  const totalTrips = items.length;
  const activeTrips = items.filter((item) => !item.isCancelled).length;

  const dated = items
    .map((item) => ({
      iso: item.scheduledDeparture,
      ms: parseIsoMs(item.scheduledDeparture),
    }))
    .filter((entry): entry is { iso: string; ms: number } => entry.ms != null)
    .sort((a, b) => a.ms - b.ms);

  if (totalTrips === 0) {
    return {
      totalTrips: 0,
      activeTrips: 0,
      firstDepartureIso: null,
      lastDepartureIso: null,
      medianIntervalMin: null,
      trainsPerHour: null,
      cadenceLabel: "No scheduled services",
      spanLabel: null,
    };
  }

  const firstDepartureIso = dated[0]?.iso ?? null;
  const lastDepartureIso = dated[dated.length - 1]?.iso ?? null;
  const firstTime = formatTimeHm(firstDepartureIso);
  const lastTime = formatTimeHm(lastDepartureIso);
  const spanLabel =
    firstTime !== "-" && lastTime !== "-"
      ? firstTime === lastTime
        ? firstTime
        : `${firstTime} – ${lastTime}`
      : null;

  const positiveGapsMin: number[] = [];
  for (let i = 1; i < dated.length; i++) {
    const gapMin = Math.round((dated[i].ms - dated[i - 1].ms) / 60_000);
    if (gapMin > 0) {
      positiveGapsMin.push(gapMin);
    }
  }

  const candidateGaps =
    positiveGapsMin.length >= 4
      ? (() => {
          const nonExtreme = positiveGapsMin.filter((g) => g <= 180);
          return nonExtreme.length > 0 ? nonExtreme : positiveGapsMin;
        })()
      : positiveGapsMin;

  const sortedGaps = [...candidateGaps].sort((a, b) => a - b);
  const rawMedian = sortedMedian(sortedGaps);
  const medianIntervalMin = rawMedian != null ? Math.round(rawMedian) : null;
  const iqr = sortedIqr(sortedGaps);

  let trainsPerHour: number | null = null;
  if (dated.length >= 2) {
    const spanMin = (dated[dated.length - 1].ms - dated[0].ms) / 60_000;
    if (spanMin >= 60) {
      trainsPerHour = Number((totalTrips / (spanMin / 60)).toFixed(1));
    }
  }

  let cadenceLabel: string;
  if (totalTrips === 1) {
    cadenceLabel = "1 train/day";
  } else if (totalTrips <= 3 || medianIntervalMin == null || medianIntervalMin > 180) {
    cadenceLabel = `${totalTrips} trains/day`;
  } else if (medianIntervalMin >= 55 && medianIntervalMin <= 65) {
    cadenceLabel = "Hourly";
  } else if (medianIntervalMin > 65 && medianIntervalMin % 60 === 0) {
    cadenceLabel = `Every ${medianIntervalMin / 60}h`;
  } else if (iqr <= 2) {
    cadenceLabel = `Every ${medianIntervalMin} min`;
  } else {
    cadenceLabel = `Every ~${medianIntervalMin} min`;
  }

  return {
    totalTrips,
    activeTrips,
    firstDepartureIso,
    lastDepartureIso,
    medianIntervalMin,
    trainsPerHour,
    cadenceLabel,
    spanLabel,
  };
}

function compareDepartureAsc<T extends { scheduledDeparture: string | null }>(
  a: T,
  b: T,
): number {
  const ma = parseIsoMs(a.scheduledDeparture);
  const mb = parseIsoMs(b.scheduledDeparture);
  if (ma != null && mb != null) return ma - mb;
  if (ma != null) return -1;
  if (mb != null) return 1;
  return 0;
}

function compareDepartureDesc<T extends { scheduledDeparture: string | null }>(
  a: T,
  b: T,
): number {
  const ma = parseIsoMs(a.scheduledDeparture);
  const mb = parseIsoMs(b.scheduledDeparture);
  if (ma != null && mb != null) return mb - ma;
  if (ma != null) return -1;
  if (mb != null) return 1;
  return 0;
}

/**
 * Splits a single day's trips into upcoming and previous/earlier trips relative
 * to `now`, using UK calendar date semantics.
 */
export function partitionTripsByNow<
  T extends {
    serviceDate: string;
    scheduledDeparture: string | null;
    status?: string;
    actualArrival?: string | null;
    isCancelled?: boolean;
  },
>(
  trips: ReadonlyArray<T>,
  selectedDate: string,
  now: Date = new Date(),
): {
  upcoming: T[];
  previous: T[];
  isToday: boolean;
  isFutureDate: boolean;
  isPastDate: boolean;
} {
  const todayUk = getTodayUkDateStr(now);
  const isFutureDate = selectedDate > todayUk;
  const isPastDate = selectedDate < todayUk;

  if (isFutureDate) {
    return {
      upcoming: [...trips].sort(compareDepartureAsc),
      previous: [],
      isToday: false,
      isFutureDate: true,
      isPastDate: false,
    };
  }

  if (isPastDate) {
    return {
      upcoming: [],
      previous: [...trips].sort(compareDepartureAsc),
      isToday: false,
      isFutureDate: false,
      isPastDate: true,
    };
  }

  const nowMs = now.getTime();
  const upcoming: T[] = [];
  const previous: T[] = [];

  for (const trip of trips) {
    const depMs = parseIsoMs(trip.scheduledDeparture);
    const isRunningLive =
      trip.status === "running" &&
      trip.actualArrival == null &&
      !trip.isCancelled;
    if ((depMs != null && depMs > nowMs) || isRunningLive) {
      upcoming.push(trip);
    } else {
      previous.push(trip);
    }
  }

  upcoming.sort(compareDepartureAsc);
  previous.sort(compareDepartureDesc);

  return {
    upcoming,
    previous,
    isToday: true,
    isFutureDate: false,
    isPastDate: false,
  };
}

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "short",
  day: "numeric",
  month: "short",
});

/**
 * Formats a YYYY-MM-DD date string as Today / Yesterday / Tomorrow / e.g. "Wed 2 Dec".
 */
export function formatUkDateShort(
  dateStr: string,
  todayUk: string = getTodayUkDateStr(),
): string {
  if (dateStr === todayUk) return "Today";
  if (dateStr === addCalendarDays(todayUk, -1)) return "Yesterday";
  if (dateStr === addCalendarDays(todayUk, 1)) return "Tomorrow";

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const noonUtc = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0),
  );
  if (Number.isNaN(noonUtc.getTime())) return dateStr;
  return SHORT_DATE_FMT.format(noonUtc);
}

/**
 * Formats a relative countdown string for an upcoming departure timestamp.
 */
export function formatMinutesUntil(
  iso: string | null,
  now: Date = new Date(),
): string | null {
  const ms = parseIsoMs(iso);
  if (ms == null) return null;
  const diffMin = Math.round((ms - now.getTime()) / 60_000);
  if (diffMin <= 0) return "Due now";
  if (diffMin < 60) return `in ${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return rem === 0 ? `in ${hrs}h` : `in ${hrs}h ${rem}m`;
}

/**
 * Validates and normalizes a YYYY-MM-DD route/query date parameter.
 */
export function parseDateParam(
  raw: string | string[] | undefined | null,
): string | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return null;
  const trimmed = val.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}
