import { formatTimeHm } from "@/lib/format";
import type { LiveTripSnapshot } from "@/lib/queries/live-trips";
import type { TicketType } from "@/lib/rail/intelligence";
import { addCalendarDays, computeDelayRepay } from "@/lib/rail/operators";
import {
  getUkTimeSlot,
  type SavedRailItem,
  type SavedTrip,
  type SelectedCorridorSlotMap,
  type VisitedRailEntry,
} from "@/lib/saved-rail";
import type { StationOption } from "@/components/StationCombobox";

const UK_DATE_SHORT_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const UK_HM_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatHmInUk(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "-";
  return UK_HM_FMT.format(dt).replace(/^24:/, "00:");
}

function parseUtcDayMs(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = Date.parse(`${dateStr}T12:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function normalizePairKey(fromCode: string, toCode: string): string {
  return `${fromCode.trim().toUpperCase()}:${toCode.trim().toUpperCase()}`;
}

export function inferEveningReturnPref({
  slots,
  baseCorridor,
  visited,
  nowMs,
}: {
  slots: SelectedCorridorSlotMap;
  baseCorridor: { key: string; fromCode: string; toCode: string } | null;
  visited: ReadonlyArray<Pick<VisitedRailEntry, "item" | "slotCounts">>;
  nowMs: number;
}): { autoReversed: boolean } {
  if (!baseCorridor) return { autoReversed: false };
  if (getUkTimeSlot(nowMs) !== 2) return { autoReversed: false };
  if (slots[2] !== undefined) return { autoReversed: false };

  const targetKey = baseCorridor.key.toUpperCase();
  const hasMorningSlotPref =
    slots[0]?.key.toUpperCase() === targetKey && !slots[0].reversed;

  let hasMorningOnlyVisit = false;
  for (const v of visited) {
    if (v.item.kind !== "journey") continue;
    const key = normalizePairKey(v.item.fromCode, v.item.toCode);
    if (key !== targetKey) continue;
    const sc = v.slotCounts;
    if (sc && (sc[0] ?? 0) >= 1 && (sc[2] ?? 0) === 0) {
      hasMorningOnlyVisit = true;
      break;
    }
  }

  return { autoReversed: hasMorningSlotPref || hasMorningOnlyVisit };
}

export function shouldSuggestEveningReturnOnCorridor(
  fromCode: string,
  toCode: string,
  visited: ReadonlyArray<Pick<VisitedRailEntry, "item" | "slotCounts">>,
  nowMs: number,
): boolean {
  if (getUkTimeSlot(nowMs) !== 2) return false;
  const fwdKey = normalizePairKey(fromCode, toCode);
  const revKey = normalizePairKey(toCode, fromCode);
  if (fwdKey === revKey) return false;

  let morningOnlyForward = false;
  let eveningReverseVisited = false;

  for (const v of visited) {
    if (v.item.kind !== "journey") continue;
    const key = normalizePairKey(v.item.fromCode, v.item.toCode);
    const sc = v.slotCounts;
    if (!sc) continue;
    if (key === fwdKey && (sc[0] ?? 0) >= 1 && (sc[2] ?? 0) === 0) {
      morningOnlyForward = true;
    }
    if (key === revKey && (sc[2] ?? 0) >= 1) {
      eveningReverseVisited = true;
    }
  }

  return morningOnlyForward && !eveningReverseVisited;
}

const CORRIDOR_KEYWORD_RE = /^(.+?)\s+(?:to|->|→|–|—)\s+(.+)$/i;
const CORRIDOR_SPACED_DASH_RE = /^(.+?)\s+-\s+(.+)$/;
const CORRIDOR_CRS_DASH_RE = /^([A-Za-z]{3})-([A-Za-z]{3})$/;

export function parseCorridorQueryPair(
  rawQuery: string,
): { fromRaw: string; toRaw: string } | null {
  const trimmed = rawQuery.trim();
  if (trimmed.length < 4) return null;

  const match =
    CORRIDOR_KEYWORD_RE.exec(trimmed) ??
    CORRIDOR_SPACED_DASH_RE.exec(trimmed) ??
    CORRIDOR_CRS_DASH_RE.exec(trimmed);

  if (!match) return null;
  const fromRaw = match[1].trim();
  const toRaw = match[2].trim();
  if (!fromRaw || !toRaw) return null;
  if (fromRaw.toUpperCase() === toRaw.toUpperCase()) return null;

  return { fromRaw, toRaw };
}

export function getPairedDestinationStations({
  fromCode,
  fromName,
  savedTrips,
  savedItems,
  visited,
  fallbackStations,
  defaultLabel,
  limit = 6,
}: {
  fromCode: string | null | undefined;
  fromName?: string | null;
  savedTrips: ReadonlyArray<
    Pick<SavedTrip, "fromCode" | "fromName" | "toCode" | "toName">
  >;
  savedItems: ReadonlyArray<SavedRailItem>;
  visited: ReadonlyArray<VisitedRailEntry>;
  fallbackStations: ReadonlyArray<StationOption>;
  defaultLabel: string;
  limit?: number;
}): { options: StationOption[]; label: string } {
  const normalizedFrom = fromCode?.trim().toUpperCase() ?? "";
  if (!normalizedFrom) {
    return {
      options: fallbackStations.slice(0, limit),
      label: defaultLabel,
    };
  }

  const seen = new Set<string>([normalizedFrom]);
  const paired: StationOption[] = [];
  const pushOption = (code: string, name: string, target: StationOption[]) => {
    const upper = code.trim().toUpperCase();
    if (!upper || seen.has(upper)) return;
    seen.add(upper);
    target.push({
      code: upper,
      name: name.trim() || upper,
      crs: upper.length === 3 ? upper : null,
    });
  };

  // Direct outward matches (from -> X) first, then reverse commute matches (X -> from)
  const addFromJourneys = (
    journeys: ReadonlyArray<{
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
    }>,
  ) => {
    for (const j of journeys) {
      if (j.fromCode.trim().toUpperCase() === normalizedFrom) {
        pushOption(j.toCode, j.toName, paired);
      }
    }
    for (const j of journeys) {
      if (j.toCode.trim().toUpperCase() === normalizedFrom) {
        pushOption(j.fromCode, j.fromName, paired);
      }
    }
  };

  const savedJourneys = savedItems.filter(
    (item): item is Extract<SavedRailItem, { kind: "journey" }> =>
      item.kind === "journey",
  );
  const visitedJourneys = visited
    .map((v) => v.item)
    .filter(
      (item): item is Extract<SavedRailItem, { kind: "journey" }> =>
        item.kind === "journey",
    );

  addFromJourneys(savedJourneys);
  addFromJourneys(savedTrips);
  addFromJourneys(visitedJourneys);

  const out: StationOption[] = [...paired];
  for (const fb of fallbackStations) {
    if (out.length >= limit) break;
    pushOption(fb.code, fb.name, out);
  }

  const cleanFromName = fromName?.trim();
  const label =
    paired.length > 0 && cleanFromName
      ? `Destinations from ${cleanFromName}`
      : defaultLabel;

  return {
    options: out.slice(0, limit),
    label,
  };
}

export interface QuietestCoachCue {
  coachNumber: string;
  coachIndex: number;
  loadingPct: number;
  positionLabel: "front" | "mid-front" | "middle" | "mid-rear" | "rear";
  label: string;
}

export function findQuietestStandardCoach(
  coaches: ReadonlyArray<{
    coachNumber: string;
    loadingPct: number | null;
    coachClass?: string | null;
  }>,
): QuietestCoachCue | null {
  if (coaches.length === 0) return null;

  const standardCandidates: Array<{
    coachNumber: string;
    coachIndex: number;
    loadingPct: number;
  }> = [];

  for (let i = 0; i < coaches.length; i++) {
    const c = coaches[i];
    if (c.loadingPct == null || !Number.isFinite(c.loadingPct)) continue;
    if (c.coachClass && c.coachClass.toLowerCase().includes("first")) continue;
    standardCandidates.push({
      coachNumber: c.coachNumber,
      coachIndex: i,
      loadingPct: Math.max(0, Math.min(100, Math.round(c.loadingPct))),
    });
  }

  if (standardCandidates.length < 3) return null;

  let minPct = Infinity;
  let maxPct = -Infinity;
  for (const c of standardCandidates) {
    if (c.loadingPct < minPct) minPct = c.loadingPct;
    if (c.loadingPct > maxPct) maxPct = c.loadingPct;
  }

  if (maxPct - minPct < 15) return null;

  const centerIdx = (coaches.length - 1) / 2;
  const best = standardCandidates.reduce((acc, cur) => {
    if (cur.loadingPct < acc.loadingPct) return cur;
    if (
      cur.loadingPct === acc.loadingPct &&
      Math.abs(cur.coachIndex - centerIdx) <
        Math.abs(acc.coachIndex - centerIdx)
    ) {
      return cur;
    }
    return acc;
  });

  const ratio =
    coaches.length > 1 ? best.coachIndex / (coaches.length - 1) : 0.5;
  const positionLabel: QuietestCoachCue["positionLabel"] =
    ratio <= 0.15
      ? "front"
      : ratio <= 0.4
        ? "mid-front"
        : ratio <= 0.6
          ? "middle"
          : ratio <= 0.85
            ? "mid-rear"
            : "rear";

  return {
    coachNumber: best.coachNumber,
    coachIndex: best.coachIndex,
    loadingPct: best.loadingPct,
    positionLabel,
    label: `Quietest: Coach ${best.coachNumber} (${best.loadingPct}%, ${positionLabel})`,
  };
}

export function formatShortFormationCue(
  carriageCount: number | null | undefined,
  usualCarriages: number | null | undefined,
): string | null {
  if (
    carriageCount == null ||
    usualCarriages == null ||
    !Number.isInteger(carriageCount) ||
    !Number.isInteger(usualCarriages) ||
    carriageCount <= 0 ||
    usualCarriages <= 0 ||
    carriageCount >= usualCarriages
  ) {
    return null;
  }
  return `Short train · ${carriageCount} of ${usualCarriages} coaches`;
}

export interface TripComparisonCue {
  nextRunning?: {
    depHm: string;
    delayLabel: string | null;
    platform: string | null;
    href: string;
  };
  overtakeLabel?: string;
  quieterWaitLabel?: string;
}

function getEffectiveDepMs(trip: LiveTripSnapshot): number | null {
  const iso = trip.actualDeparture ?? trip.scheduledDeparture;
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function getScheduledDepMs(trip: LiveTripSnapshot): number | null {
  const iso = trip.scheduledDeparture ?? trip.actualDeparture;
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function getEffectiveArrMs(trip: LiveTripSnapshot): number | null {
  const iso = trip.actualArrival ?? trip.scheduledArrival;
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function getRepresentativeCrowding(
  trip: LiveTripSnapshot,
): { pct: number; isLive: boolean } | null {
  if (trip.status === "live") {
    if (trip.liveCoaches.length > 0) {
      const avg =
        trip.liveCoaches.reduce((sum, c) => sum + c.loadingPct, 0) /
        trip.liveCoaches.length;
      return { pct: Math.round(avg), isLive: true };
    }
    if (trip.liveWholeTrainPct != null) {
      return { pct: Math.round(trip.liveWholeTrainPct), isLive: true };
    }
  }
  if (trip.historicalCoaches && trip.historicalCoaches.length > 0) {
    const avg =
      trip.historicalCoaches.reduce((sum, c) => sum + c.loadingPct, 0) /
      trip.historicalCoaches.length;
    return { pct: Math.round(avg), isLive: false };
  }
  if (trip.historicalWholeTrainPct != null) {
    return { pct: Math.round(trip.historicalWholeTrainPct), isLive: false };
  }
  return null;
}

function getComparisonTripKey(trip: LiveTripSnapshot): string {
  return `${trip.serviceDate}|${trip.from.code.trim().toUpperCase()}|${trip.to.code.trim().toUpperCase()}|${trip.uid.trim().toUpperCase()}|${trip.depTimeHm.trim()}`;
}

export function computeCorridorComparisonCues(
  trips: ReadonlyArray<LiveTripSnapshot>,
  nowMs?: number,
): Map<string, TripComparisonCue> {
  const map = new Map<string, TripComparisonCue>();
  if (trips.length < 2) return map;

  const runningCandidates = trips
    .filter(
      (t) =>
        !t.isCancelled &&
        !t.isPartCancelled &&
        t.status !== "cancelled" &&
        t.status !== "not_running",
    )
    .map((t) => ({
      trip: t,
      depMs: getEffectiveDepMs(t),
      arrMs: getEffectiveArrMs(t),
      crowd: getRepresentativeCrowding(t),
    }))
    .filter((c): c is typeof c & { depMs: number } => c.depMs != null)
    .sort((a, b) => a.depMs - b.depMs);

  for (const trip of trips) {
    const key = getComparisonTripKey(trip);
    const cue: TripComparisonCue = {};

    const isCancelled =
      trip.isCancelled || trip.isPartCancelled || trip.status === "cancelled";

    if (isCancelled) {
      const schedDepMs = getScheduledDepMs(trip);
      if (schedDepMs != null) {
        const next = runningCandidates.find(
          (c) =>
            c.depMs >= schedDepMs &&
            c.depMs <= schedDepMs + 90 * 60_000 &&
            (nowMs == null || c.depMs >= nowMs - 2 * 60_000),
        );
        if (next) {
          const t = next.trip;
          const rawDep = formatTimeHm(t.actualDeparture ?? t.scheduledDeparture);
          const depHm = rawDep !== "-" ? rawDep : t.depTimeHm;
          const tripId = t.rid ?? t.uid;
          cue.nextRunning = {
            depHm,
            delayLabel:
              t.depDelayMin != null && t.depDelayMin > 1
                ? `+${t.depDelayMin}m`
                : null,
            platform: t.depPlatform,
            href: `/train/${encodeURIComponent(tripId)}?from=${encodeURIComponent(t.from.code)}&to=${encodeURIComponent(t.to.code)}`,
          };
        }
      }
      if (cue.nextRunning) {
        map.set(key, cue);
      }
      continue;
    }

    if (trip.status === "completed" || trip.status === "not_running") {
      continue;
    }

    const thisDepMs = getEffectiveDepMs(trip);
    const thisArrMs = getEffectiveArrMs(trip);
    const thisCrowd = getRepresentativeCrowding(trip);

    if (thisDepMs != null && thisArrMs != null) {
      let bestOvertake: {
        depHm: string;
        savedMin: number;
        arrMs: number;
      } | null = null;
      for (const c of runningCandidates) {
        if (c.arrMs == null) continue;
        const depDeltaMin = (c.depMs - thisDepMs) / 60_000;
        if (depDeltaMin < 1 || depDeltaMin > 25) continue;
        const savedMin = Math.round((thisArrMs - c.arrMs) / 60_000);
        if (savedMin >= 3) {
          if (!bestOvertake || c.arrMs < bestOvertake.arrMs) {
            const rawDep = formatTimeHm(
              c.trip.actualDeparture ?? c.trip.scheduledDeparture,
            );
            bestOvertake = {
              depHm: rawDep !== "-" ? rawDep : c.trip.depTimeHm,
              savedMin,
              arrMs: c.arrMs,
            };
          }
        }
      }
      if (bestOvertake) {
        cue.overtakeLabel = `${bestOvertake.depHm} arrives ${bestOvertake.savedMin}m earlier`;
      }
    }

    if (!cue.overtakeLabel && thisDepMs != null && thisCrowd && thisCrowd.pct >= 75) {
      let bestQuiet: {
        depHm: string;
        waitMin: number;
        pct: number;
        isLive: boolean;
      } | null = null;
      for (const c of runningCandidates) {
        if (!c.crowd) continue;
        const waitMin = Math.round((c.depMs - thisDepMs) / 60_000);
        if (waitMin < 1 || waitMin > 15) continue;
        if (c.crowd.pct <= thisCrowd.pct - 25) {
          if (!bestQuiet || c.crowd.pct < bestQuiet.pct) {
            const rawDep = formatTimeHm(
              c.trip.actualDeparture ?? c.trip.scheduledDeparture,
            );
            bestQuiet = {
              depHm: rawDep !== "-" ? rawDep : c.trip.depTimeHm,
              waitMin,
              pct: c.crowd.pct,
              isLive: c.crowd.isLive,
            };
          }
        }
      }
      if (bestQuiet) {
        const pctStr = bestQuiet.isLive
          ? `${bestQuiet.pct}%`
          : `~${bestQuiet.pct}%`;
        cue.quieterWaitLabel = `${bestQuiet.depHm} (+${bestQuiet.waitMin}m) is much quieter (${pctStr})`;
      }
    }

    if (cue.overtakeLabel || cue.quieterWaitLabel) {
      map.set(key, cue);
    }
  }

  return map;
}

export function buildLiveTrainTabTitle(trip: LiveTripSnapshot): string {
  const from = trip.from.crs ?? trip.from.name;
  const to = trip.to.crs ?? trip.to.name;
  const rawDep = formatTimeHm(trip.actualDeparture ?? trip.scheduledDeparture);
  const depHm = rawDep !== "-" ? rawDep : trip.depTimeHm;

  if (trip.isCancelled || trip.status === "cancelled") {
    const schedDep = formatTimeHm(trip.scheduledDeparture);
    const labelDep = schedDep !== "-" ? schedDep : depHm;
    return `Cancelled ${labelDep} · ${from} → ${to} · raily`;
  }

  const delayPart =
    trip.depDelayMin != null && trip.depDelayMin > 1
      ? ` (+${trip.depDelayMin}m)`
      : "";
  const platPart = trip.depPlatform ? ` Plat ${trip.depPlatform}` : "";

  return `${depHm}${delayPart}${platPart} · ${from} → ${to} · raily`;
}

export interface OnBoardArrivalSummary {
  stationName: string;
  expectedHm: string;
  countdownLabel: string | null;
  delayMin: number | null;
}

export function resolveOnBoardArrivalSummary(
  trip: LiveTripSnapshot,
  nowMs?: number,
): OnBoardArrivalSummary | null {
  if (trip.status !== "live" && trip.status !== "running") return null;
  const stops = trip.stops;
  if (!stops || stops.length < 2) return null;

  const originStop = stops.find((s) => s.isOrigin);
  const destStop = stops.find((s) => s.isDest);
  if (!originStop || !destStop || destStop.stopSeq <= originStop.stopSeq) {
    return null;
  }

  const departedOrigin =
    originStop.isPassed ||
    (originStop.isCurrent && trip.currentLocation?.state === "departed");
  const arrivedDest =
    destStop.isPassed ||
    (destStop.isCurrent && trip.currentLocation?.state === "at");

  if (!departedOrigin || arrivedDest) return null;

  const arrIso =
    destStop.actualTime ??
    destStop.scheduledTime ??
    trip.actualArrival ??
    trip.scheduledArrival;
  const expectedHm = formatTimeHm(arrIso);
  if (expectedHm === "-") return null;

  let countdownLabel: string | null = null;
  if (arrIso && nowMs != null && Number.isFinite(nowMs)) {
    const arrMs = Date.parse(arrIso);
    if (Number.isFinite(arrMs)) {
      const diffMin = Math.round((arrMs - nowMs) / 60_000);
      if (diffMin >= 60) {
        const hrs = Math.floor(diffMin / 60);
        const mins = diffMin % 60;
        countdownLabel = mins > 0 ? `in ${hrs}h ${mins}m` : `in ${hrs}h`;
      } else if (diffMin >= 1) {
        countdownLabel = `in ${diffMin}m`;
      } else if (diffMin >= -1) {
        countdownLabel = "Due";
      }
    }
  }

  return {
    stationName: destStop.stationName,
    expectedHm,
    countdownLabel,
    delayMin: destStop.delayMin,
  };
}

export function buildLiveEtaShareText(
  trip: LiveTripSnapshot,
  shareUrl?: string,
): string {
  const schedDep = formatTimeHm(trip.scheduledDeparture);
  const depHm = schedDep !== "-" ? schedDep : trip.depTimeHm;
  const routePart = `${depHm} ${trip.from.name} → ${trip.to.name}`;

  let statusPart: string;
  if (trip.isCancelled || trip.status === "cancelled") {
    statusPart = "Cancelled";
  } else {
    const expectedArr = formatTimeHm(
      trip.actualArrival ?? trip.scheduledArrival,
    );
    const delayPart =
      trip.depDelayMin != null && trip.depDelayMin > 1
        ? `+${trip.depDelayMin}m late`
        : "on time";
    const locPart = trip.currentLocation
      ? ` (${trip.currentLocation.state === "at" ? "at" : "left"} ${trip.currentLocation.stationName})`
      : "";
    statusPart =
      expectedArr !== "-"
        ? `${delayPart}, expected ${expectedArr}${locPart}`
        : `${delayPart}${locPart}`;
  }

  const base = `${routePart} · ${statusPart}`;
  return shareUrl ? `${base} — ${shareUrl}` : base;
}

export interface DelayRepayDeadline {
  deadlineDate: string;
  deadlineLabel: string;
  daysLeft: number;
  isExpired: boolean;
  summary: string;
}

export function computeDelayRepayDeadline(
  serviceDate: string,
  todayUk: string,
): DelayRepayDeadline | null {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(todayUk)
  ) {
    return null;
  }

  const deadlineDate = addCalendarDays(serviceDate, 28);
  const deadlineMs = parseUtcDayMs(deadlineDate);
  const todayMs = parseUtcDayMs(todayUk);
  if (deadlineMs == null || todayMs == null) return null;

  const daysLeft = Math.round((deadlineMs - todayMs) / 86_400_000);
  const deadlineLabel = UK_DATE_SHORT_FMT.format(new Date(deadlineMs));
  const isExpired = daysLeft < 0;

  return {
    deadlineDate,
    deadlineLabel,
    daysLeft,
    isExpired,
    summary: isExpired
      ? "28-day claim window ended"
      : `Claim by ${deadlineLabel}`,
  };
}

export function isLiveTripDelayRepayLikely(
  trip: Pick<
    LiveTripSnapshot,
    "isCancelled" | "isPartCancelled" | "depDelayMin" | "tocCode" | "status"
  >,
): boolean {
  if (trip.status === "not_running") return false;
  const isCancelled =
    trip.isCancelled || trip.isPartCancelled || trip.status === "cancelled";
  return computeDelayRepay(trip.depDelayMin, isCancelled, trip.tocCode)
    .eligible;
}

export function getDefaultHistoryDowForDate(
  serviceDate: string,
): "weekday" | "5" | "6" {
  const ms = parseUtcDayMs(serviceDate);
  if (ms == null) return "weekday";
  const utcDay = new Date(ms).getUTCDay(); // 0=Sun, 6=Sat
  if (utcDay === 6) return "5";
  if (utcDay === 0) return "6";
  return "weekday";
}

export interface AdjacentServicesInfo {
  lastDepartedIso: string | null;
  nextDepartureIso: string | null;
  nextDepartureDate: string | null;
  nextDepartureHm: string | null;
}

export function formatAdjacentServiceCue(
  adjacent: AdjacentServicesInfo | null | undefined,
  todayUk: string,
  nowMs?: number,
): string | null {
  if (!adjacent) return null;
  const parts: string[] = [];

  if (adjacent.lastDepartedIso && nowMs != null && Number.isFinite(nowMs)) {
    const lastMs = Date.parse(adjacent.lastDepartedIso);
    if (Number.isFinite(lastMs)) {
      const agoMin = Math.round((nowMs - lastMs) / 60_000);
      if (agoMin >= 1 && agoMin <= 360) {
        const agoLabel =
          agoMin >= 60
            ? `${Math.floor(agoMin / 60)}h ${agoMin % 60}m ago`.replace(
                " 0m ago",
                " ago",
              )
            : `${agoMin}m ago`;
        parts.push(`Last train left ${agoLabel}`);
      }
    }
  }

  if (adjacent.nextDepartureDate && adjacent.nextDepartureHm) {
    const tomorrow = addCalendarDays(todayUk, 1);
    const hm =
      adjacent.nextDepartureHm === "-" && adjacent.nextDepartureIso
        ? formatHmInUk(adjacent.nextDepartureIso)
        : adjacent.nextDepartureHm;
    if (adjacent.nextDepartureDate === tomorrow) {
      parts.push(
        parts.length > 0 ? `First tomorrow ${hm}` : `Next train: tomorrow ${hm}`,
      );
    } else if (adjacent.nextDepartureDate === todayUk) {
      parts.push(`Next train: ${hm}`);
    } else {
      const ms = parseUtcDayMs(adjacent.nextDepartureDate);
      const dayLabel =
        ms != null
          ? UK_DATE_SHORT_FMT.format(new Date(ms))
          : adjacent.nextDepartureDate;
      parts.push(`Next train: ${dayLabel} ${hm}`);
    }
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface StationBoardQuickDestination {
  code: string;
  name: string;
  label: string;
}

export function deriveStationBoardQuickDestinations({
  stationCode,
  boardType,
  savedTrips,
  savedItems,
  visited,
  rows,
  limit = 3,
}: {
  stationCode: string;
  boardType: "departures" | "arrivals";
  savedTrips: ReadonlyArray<
    Pick<SavedTrip, "fromCode" | "fromName" | "toCode" | "toName">
  >;
  savedItems: ReadonlyArray<SavedRailItem>;
  visited: ReadonlyArray<VisitedRailEntry>;
  rows: ReadonlyArray<{ counterpartCode: string | null; counterpartName: string }>;
  limit?: number;
}): StationBoardQuickDestination[] {
  const normStation = stationCode.trim().toUpperCase();
  if (!normStation || rows.length === 0) return [];

  const rowCodes = new Set<string>();
  const rowNames = new Set<string>();
  for (const r of rows) {
    if (r.counterpartCode) rowCodes.add(r.counterpartCode.trim().toUpperCase());
    if (r.counterpartName) rowNames.add(r.counterpartName.trim().toLowerCase());
  }

  const seen = new Set<string>([normStation]);
  const out: StationBoardQuickDestination[] = [];
  const prefix = boardType === "departures" ? "To" : "From";

  const tryAdd = (code: string, name: string) => {
    if (out.length >= limit) return;
    const upper = code.trim().toUpperCase();
    const cleanName = name.trim();
    if (!upper || !cleanName || seen.has(upper)) return;
    const matchesRow =
      rowCodes.has(upper) || rowNames.has(cleanName.toLowerCase());
    if (!matchesRow) return;
    seen.add(upper);
    out.push({
      code: upper,
      name: cleanName,
      label: `${prefix} ${cleanName}`,
    });
  };

  const scanJourneys = (
    journeys: ReadonlyArray<{
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
    }>,
  ) => {
    for (const j of journeys) {
      const fc = j.fromCode.trim().toUpperCase();
      const tc = j.toCode.trim().toUpperCase();
      if (boardType === "departures" && fc === normStation) {
        tryAdd(tc, j.toName);
      } else if (boardType === "arrivals" && tc === normStation) {
        tryAdd(fc, j.fromName);
      }
    }
    for (const j of journeys) {
      const fc = j.fromCode.trim().toUpperCase();
      const tc = j.toCode.trim().toUpperCase();
      if (boardType === "departures" && tc === normStation) {
        tryAdd(fc, j.fromName);
      } else if (boardType === "arrivals" && fc === normStation) {
        tryAdd(tc, j.toName);
      }
    }
  };

  scanJourneys(
    savedItems.filter(
      (item): item is Extract<SavedRailItem, { kind: "journey" }> =>
        item.kind === "journey",
    ),
  );
  scanJourneys(savedTrips);
  scanJourneys(
    visited
      .map((v) => v.item)
      .filter(
        (item): item is Extract<SavedRailItem, { kind: "journey" }> =>
          item.kind === "journey",
      ),
  );

  return out;
}

const DR_FARES_STORAGE_KEY = "raily:dr-fares:v1";
const MAX_SAVED_DR_FARES = 12;

export interface SavedDelayRepayFare {
  fare: string;
  ticketType: TicketType;
  updatedAt: number;
}

function readFareStore(): Record<string, SavedDelayRepayFare> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DR_FARES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: Record<string, SavedDelayRepayFare> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v !== "object" || v === null) continue;
      const entry = v as Record<string, unknown>;
      if (
        typeof entry.fare === "string" &&
        (entry.ticketType === "single" || entry.ticketType === "return") &&
        typeof entry.updatedAt === "number" &&
        Number.isFinite(entry.updatedAt)
      ) {
        out[k.toUpperCase()] = {
          fare: entry.fare,
          ticketType: entry.ticketType,
          updatedAt: entry.updatedAt,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readSavedDelayRepayFare(
  fromCode: string,
  toCode: string,
): SavedDelayRepayFare | null {
  const fc = fromCode.trim().toUpperCase();
  const tc = toCode.trim().toUpperCase();
  if (!fc || !tc || fc === tc) return null;
  const store = readFareStore();
  return store[`${fc}:${tc}`] ?? store[`${tc}:${fc}`] ?? null;
}

export function writeSavedDelayRepayFare(
  fromCode: string,
  toCode: string,
  entry: { fare: string; ticketType: TicketType },
): void {
  if (typeof window === "undefined") return;
  const fc = fromCode.trim().toUpperCase();
  const tc = toCode.trim().toUpperCase();
  const cleanFare = entry.fare.trim();
  if (!fc || !tc || fc === tc || !cleanFare) return;
  const parsed = Number.parseFloat(cleanFare);
  if (!Number.isFinite(parsed) || parsed <= 0) return;

  try {
    const store = readFareStore();
    store[`${fc}:${tc}`] = {
      fare: cleanFare,
      ticketType: entry.ticketType,
      updatedAt: Date.now(),
    };
    const entries = Object.entries(store)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_SAVED_DR_FARES);
    window.localStorage.setItem(
      DR_FARES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
