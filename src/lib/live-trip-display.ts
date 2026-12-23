import { formatTimeHm } from "@/lib/format";
import type { LiveTripSnapshot } from "@/lib/queries/live-trips";

export type CountdownTone = "due" | "soon" | "later" | "departed";

export interface DepartureCountdown {
  label: string;
  tone: CountdownTone;
}

export interface TripDepartureDisplay {
  scheduledHm: string;
  actualHm: string | null;
  primaryHm: string;
  isCancelled: boolean;
  isDelayed: boolean;
  showStruckScheduled: boolean;
  delayLabel: string | null;
  arrivalHm: string | null;
}

/**
 * Stable identifier for a train card across refreshes, delays, and RID updates.
 */
export function getTripAnchorId(
  trip: Pick<LiveTripSnapshot, "serviceDate" | "uid" | "depTimeHm" | "from" | "to">,
): string {
  return `${trip.serviceDate}|${trip.from.code.trim().toUpperCase()}|${trip.to.code.trim().toUpperCase()}|${trip.uid.trim().toUpperCase()}|${trip.depTimeHm.trim()}`;
}

/**
 * Resolves the scheduled vs expected departure time so delayed trains keep
 * their stable scheduled time visible (struck through) alongside the live
 * expected departure time and +Xm delay.
 */
export function resolveDepartureDisplay(
  trip: Pick<
    LiveTripSnapshot,
    | "depTimeHm"
    | "scheduledDeparture"
    | "actualDeparture"
    | "scheduledArrival"
    | "actualArrival"
    | "depDelayMin"
    | "isCancelled"
    | "status"
  >,
): TripDepartureDisplay {
  const rawSched = formatTimeHm(trip.scheduledDeparture);
  const scheduledHm = rawSched !== "-" ? rawSched : trip.depTimeHm;
  const rawActual = formatTimeHm(trip.actualDeparture);
  const actualHm = rawActual !== "-" ? rawActual : null;

  const isCancelled = trip.isCancelled || trip.status === "cancelled";
  const isDelayed =
    !isCancelled && trip.depDelayMin != null && trip.depDelayMin > 1;
  const showStruckScheduled =
    isDelayed &&
    scheduledHm !== "-" &&
    actualHm !== null &&
    actualHm !== scheduledHm;

  const primaryHm = showStruckScheduled
    ? actualHm
    : scheduledHm !== "-"
      ? scheduledHm
      : actualHm ?? trip.depTimeHm;

  const delayLabel =
    isDelayed && trip.depDelayMin != null ? `+${trip.depDelayMin}m` : null;

  const rawArr = formatTimeHm(trip.actualArrival ?? trip.scheduledArrival);
  const arrivalHm = rawArr !== "-" ? rawArr : null;

  return {
    scheduledHm,
    actualHm,
    primaryHm,
    isCancelled,
    isDelayed,
    showStruckScheduled,
    delayLabel,
    arrivalHm,
  };
}

/**
 * Formats a concise departure countdown ("Due", "in 4m", "in 1h 15m", "Departed")
 * for both live/running and scheduled services within 2 hours of departure.
 */
export function formatDepartureCountdown(
  trip: Pick<
    LiveTripSnapshot,
    | "status"
    | "isCancelled"
    | "scheduledDeparture"
    | "actualDeparture"
    | "currentLocation"
    | "from"
  >,
  nowMs?: number,
): DepartureCountdown | null {
  if (nowMs == null || !Number.isFinite(nowMs)) return null;
  if (
    trip.isCancelled ||
    trip.status === "cancelled" ||
    trip.status === "completed" ||
    trip.status === "not_running"
  ) {
    return null;
  }

  const effectiveDepIso = trip.actualDeparture ?? trip.scheduledDeparture;
  if (!effectiveDepIso) return null;
  const depMs = Date.parse(effectiveDepIso);
  if (!Number.isFinite(depMs)) return null;

  const diffMin = Math.round((depMs - nowMs) / 60_000);
  const atFromStation =
    trip.currentLocation != null &&
    trip.currentLocation.stationName.trim().toLowerCase() ===
      trip.from.name.trim().toLowerCase();

  if (atFromStation && trip.currentLocation?.state === "departed") {
    return { label: "Departed", tone: "departed" };
  }

  if (atFromStation && trip.currentLocation?.state === "at" && diffMin <= 1) {
    return { label: "Due", tone: "due" };
  }

  if (diffMin > 120) return null;

  if (diffMin >= 60) {
    const hours = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    return {
      label: mins > 0 ? `in ${hours}h ${mins}m` : `in ${hours}h`,
      tone: "later",
    };
  }

  if (diffMin >= 1) {
    return {
      label: `in ${diffMin}m`,
      tone: diffMin <= 10 ? "soon" : "later",
    };
  }

  if (diffMin === 0) {
    return { label: "Due", tone: "due" };
  }

  if (diffMin >= -15 && (trip.status === "live" || trip.status === "running")) {
    if (diffMin === -1) {
      return { label: "Due", tone: "due" };
    }
    return { label: "Departed", tone: "departed" };
  }

  return null;
}

/**
 * Computes a bounded vertical scroll correction to keep an anchored train card
 * locked in place after a live update or manual refresh shifts items above it.
 */
export function computeScrollAnchorDelta(
  prevTop: number,
  nextTop: number,
  maxJumpPx = 2400,
): number {
  if (!Number.isFinite(prevTop) || !Number.isFinite(nextTop)) return 0;
  const delta = nextTop - prevTop;
  if (Math.abs(delta) < 1 || Math.abs(delta) > maxJumpPx) return 0;
  return delta;
}
