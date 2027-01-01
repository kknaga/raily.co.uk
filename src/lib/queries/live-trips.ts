import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { CoachMetaEntry } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { parseDarwinTime } from "@/lib/feeds/darwin-parser";
import {
  addCalendarDays,
  getTodayUkDateStr,
  resolveOperator,
} from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
} from "@/lib/rail/stations";
import { savedTripKey } from "@/lib/saved-rail";
import {
  applyLiveCrowdingProjectionToStops,
  findLiveAnchorOnStops,
  type StopHistoricalInput,
} from "../live-crowding-projection";
import { getShortFormedBaselines } from "./board";
import {
  getCorridorDayPeakSummary,
  type CorridorDayPeakSummary,
} from "./corridor-peak-summary";
import {
  resolveHistoricalCrowdingBatch,
  type HistoricalLookupTarget,
} from "./historical-crowding";
import { sqlExcludedTocs } from "./leaderboards";

export type LiveTripStatus =
  | "live"
  | "running"
  | "scheduled"
  | "completed"
  | "cancelled"
  | "not_running";

export interface LiveCoachReading {
  coachNumber: string;
  loadingPct: number;
  coachClass?: string | null;
  toiletType?: string | null;
}

export interface LiveTripLocation {
  stationName: string;
  tiploc: string;
  state: "at" | "departed";
  timeIso: string | null;
}

export interface LiveTripStop {
  stopSeq: number;
  tiploc: string;
  crs: string | null;
  stationName: string;
  scheduledTime: string | null;
  actualTime: string | null;
  platform: string | null;
  delayMin: number | null;
  isCancelled: boolean;
  isPassed: boolean;
  isCurrent: boolean;
  isOrigin: boolean;
  isDest: boolean;
  inUserSegment: boolean;
  liveLoadingPct: number | null;
  liveCoaches?: LiveCoachReading[];
  historicalLoadingPct?: number | null;
  historicalCoaches?: LiveCoachReading[];
  historicalEstimateSource?: "historical" | "live_projected";
  historicalBaselinePct?: number | null;
}

export interface LiveTripSnapshot {
  tripKey: string;
  uid: string;
  rid: string | null;
  serviceDate: string;
  depTimeHm: string;
  from: { code: string; name: string; crs: string | null };
  to: { code: string; name: string; crs: string | null };
  tocCode: string;
  operatorShortName: string;
  trainClass: string | null;
  trainOriginName: string;
  trainDestName: string;
  scheduledDeparture: string | null;
  actualDeparture: string | null;
  scheduledArrival: string | null;
  actualArrival: string | null;
  depPlatform: string | null;
  depDelayMin: number | null;
  status: LiveTripStatus;
  isCancelled: boolean;
  isPartCancelled: boolean;
  cancelReason: string | null;
  carriageCount: number | null;
  usualCarriages?: number | null;
  currentLocation: LiveTripLocation | null;
  liveUpdatedAt: string | null;
  liveCoaches: LiveCoachReading[];
  liveWholeTrainPct: number | null;
  completedCoaches?: LiveCoachReading[];
  completedWholeTrainPct?: number | null;
  historicalCoaches?: LiveCoachReading[];
  historicalWholeTrainPct?: number | null;
  stops?: LiveTripStop[];
  versionHash: string;
}

export interface LiveTripRequestSpec {
  tripKey?: string;
  uid: string;
  fromCode: string;
  toCode: string;
  depTimeHm: string;
  fromName?: string;
  toName?: string;
}

const LIVE_FRESH_MAX_MS = 30 * 60_000;

function parsePgIntArray(val: unknown): number[] | null {
  if (Array.isArray(val)) return val.map(Number);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => Number.parseInt(s, 10));
  }
  return null;
}

function parsePgTextArray(val: unknown): string[] | null {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => s.replace(/^"|"$/g, ""));
  }
  return null;
}

const UK_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function formatUkDate(dt: Date | string | null | undefined): string {
  if (!dt) return getTodayUkDateStr();
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return getTodayUkDateStr();
  return UK_DATE_FMT.format(d);
}

function formatUkHm(dt: Date | string | null | undefined): string {
  if (!dt) return "-";
  const d = dt instanceof Date ? dt : new Date(dt);
  if (Number.isNaN(d.getTime())) return "-";
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return formatted.startsWith("24:") ? `00:${formatted.slice(3)}` : formatted;
}

function getUkSlot30m(iso: string | null | undefined, fallbackHm?: string): number {
  let hm = iso ? formatUkHm(iso) : "-";
  if ((hm === "-" || !/^\d{2}:\d{2}$/.test(hm)) && fallbackHm && /^\d{2}:\d{2}$/.test(fallbackHm)) {
    hm = fallbackHm;
  }
  if (!/^\d{2}:\d{2}$/.test(hm)) return 16;
  const [rawH, rawM] = hm.split(":").map(Number);
  const hh = rawH === 24 ? 0 : rawH;
  const mm = rawM;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 16;
  return Math.max(0, Math.min(47, hh * 2 + (mm >= 30 ? 1 : 0)));
}

function toIso(val: unknown): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function computeLiveSnapshotHash(
  snap: Omit<LiveTripSnapshot, "versionHash">,
): string {
  const material = {
    tripKey: snap.tripKey,
    rid: snap.rid,
    status: snap.status,
    depDelayMin: snap.depDelayMin,
    depPlatform: snap.depPlatform,
    scheduledDeparture: snap.scheduledDeparture,
    actualDeparture: snap.actualDeparture,
    actualArrival: snap.actualArrival,
    isCancelled: snap.isCancelled,
    isPartCancelled: snap.isPartCancelled,
    cancelReason: snap.cancelReason,
    carriageCount: snap.carriageCount,
    usualCarriages: snap.usualCarriages ?? null,
    currentLocation: snap.currentLocation,
    liveUpdatedAt: snap.liveUpdatedAt,
    liveCoaches: snap.liveCoaches,
    liveWholeTrainPct: snap.liveWholeTrainPct,
    completedCoaches: snap.completedCoaches ?? [],
    completedWholeTrainPct: snap.completedWholeTrainPct ?? null,
    historicalCoaches: snap.historicalCoaches ?? [],
    historicalWholeTrainPct: snap.historicalWholeTrainPct ?? null,
    stops: snap.stops?.map((s) => ({
      seq: s.stopSeq,
      act: s.actualTime,
      plat: s.platform,
      canc: s.isCancelled,
      cur: s.isCurrent,
      load: s.liveLoadingPct,
      hist: s.historicalLoadingPct ?? null,
      histSrc: s.historicalEstimateSource ?? null,
      histCoaches: s.historicalCoaches?.map((c) => c.loadingPct) ?? null,
    })),
  };
  return crypto
    .createHash("sha1")
    .update(JSON.stringify(material))
    .digest("hex")
    .slice(0, 12);
}

export function computeBatchHash(snaps: ReadonlyArray<LiveTripSnapshot>): string {
  if (snaps.length === 0) return "empty";
  return crypto
    .createHash("sha1")
    .update(snaps.map((s) => `${s.tripKey}:${s.versionHash}`).join("|"))
    .digest("hex")
    .slice(0, 12);
}

export interface RawStopForLiveDerivation {
  stopSeq: number;
  tiploc: string;
  crs: string | null;
  stationName: string;
  scheduledArr: string | null;
  scheduledDep: string | null;
  actualArr: string | null;
  actualDep: string | null;
  platform: string | null;
  delayArrMin: number | null;
  delayDepMin: number | null;
  isCancelled: boolean;
  loadingPct: number | null;
  coachLabels: string[] | null;
  coachLoadings: number[] | null;
  updatedAt: string | null;
}

export function computeCompletedCrowdingSummary({
  stops,
  fromSeq,
  toSeq,
  metaByCoach,
}: {
  stops: ReadonlyArray<RawStopForLiveDerivation>;
  fromSeq: number | null;
  toSeq: number | null;
  metaByCoach?: ReadonlyMap<string, CoachMetaEntry>;
}): {
  completedCoaches: LiveCoachReading[];
  completedWholeTrainPct: number | null;
} {
  const nonCancelled = stops.filter((s) => !s.isCancelled);
  if (nonCancelled.length === 0) {
    return { completedCoaches: [], completedWholeTrainPct: null };
  }

  const effectiveFromSeq = fromSeq ?? stops[0]?.stopSeq ?? 0;
  const effectiveToSeq =
    toSeq ?? stops[stops.length - 1]?.stopSeq ?? effectiveFromSeq;
  const segmentStops = nonCancelled.filter(
    (s) => s.stopSeq >= effectiveFromSeq && s.stopSeq <= effectiveToSeq,
  );

  const hasCoachReading = (s: RawStopForLiveDerivation): boolean =>
    Boolean(
      s.coachLoadings &&
        s.coachLoadings.some((v) => typeof v === "number" && Number.isFinite(v)),
    );

  const coachStopsInSegment = segmentStops.filter(hasCoachReading);
  const coachStops =
    coachStopsInSegment.length > 0
      ? coachStopsInSegment
      : nonCancelled.filter(hasCoachReading);

  if (coachStops.length > 0) {
    const statsByKey = new Map<string, { label: string; max: number }>();
    const seenOrder: string[] = [];
    const sequenceCounts = new Map<
      string,
      { keys: string[]; count: number; lastIdx: number }
    >();

    for (let sIdx = 0; sIdx < coachStops.length; sIdx++) {
      const s = coachStops[sIdx];
      const loads = s.coachLoadings ?? [];
      const labels = s.coachLabels;
      const stopKeys: string[] = [];

      for (let i = 0; i < loads.length; i++) {
        const rawPct = loads[i];
        if (typeof rawPct !== "number" || !Number.isFinite(rawPct)) continue;
        const clamped = Math.max(0, Math.min(100, Math.round(rawPct)));
        const rawLabel = labels?.[i];
        const label =
          (rawLabel != null ? String(rawLabel).trim() : "") || String(i + 1);
        const key = label.toUpperCase();
        stopKeys.push(key);

        const existing = statsByKey.get(key);
        if (existing) {
          if (clamped > existing.max) existing.max = clamped;
        } else {
          statsByKey.set(key, { label, max: clamped });
          seenOrder.push(key);
        }
      }

      if (stopKeys.length > 0) {
        const sig = stopKeys.join("\0");
        const prev = sequenceCounts.get(sig);
        if (prev) {
          prev.count += 1;
          prev.lastIdx = sIdx;
        } else {
          sequenceCounts.set(sig, {
            keys: stopKeys,
            count: 1,
            lastIdx: sIdx,
          });
        }
      }
    }

    if (statsByKey.size > 0) {
      let bestSeq: { keys: string[]; count: number; lastIdx: number } | null =
        null;
      for (const entry of sequenceCounts.values()) {
        if (
          !bestSeq ||
          entry.keys.length > bestSeq.keys.length ||
          (entry.keys.length === bestSeq.keys.length &&
            (entry.count > bestSeq.count ||
              (entry.count === bestSeq.count &&
                entry.lastIdx > bestSeq.lastIdx)))
        ) {
          bestSeq = entry;
        }
      }

      const orderedKeys: string[] = [];
      const placed = new Set<string>();
      for (const k of bestSeq?.keys ?? []) {
        if (!placed.has(k) && statsByKey.has(k)) {
          placed.add(k);
          orderedKeys.push(k);
        }
      }
      for (const k of seenOrder) {
        if (!placed.has(k)) {
          placed.add(k);
          orderedKeys.push(k);
        }
      }

      const completedCoaches: LiveCoachReading[] = orderedKeys.map((k) => {
        const acc = statsByKey.get(k)!;
        const meta = metaByCoach?.get(k);
        return {
          coachNumber: acc.label,
          loadingPct: Math.max(0, Math.min(100, Math.round(acc.max))),
          coachClass: meta?.coachClass ?? null,
          toiletType: meta?.toiletType ?? null,
        };
      });

      return { completedCoaches, completedWholeTrainPct: null };
    }
  }

  const hasWholeReading = (s: RawStopForLiveDerivation): boolean =>
    s.loadingPct != null && Number.isFinite(s.loadingPct);

  const wholeStopsInSegment = segmentStops.filter(hasWholeReading);
  const wholeStops =
    wholeStopsInSegment.length > 0
      ? wholeStopsInSegment
      : nonCancelled.filter(hasWholeReading);

  if (wholeStops.length > 0) {
    let max: number | null = null;
    for (const s of wholeStops) {
      const clamped = Math.max(0, Math.min(100, Math.round(s.loadingPct!)));
      if (max == null || clamped > max) max = clamped;
    }
    if (max != null) {
      return { completedCoaches: [], completedWholeTrainPct: max };
    }
  }

  return { completedCoaches: [], completedWholeTrainPct: null };
}

export function deriveLiveTripStatusAndLocation({
  now,
  runStatus,
  runIsCancelled,
  runIsPartCancelled,
  runActualArrival,
  runLiveLoadingPct,
  runLiveLoadingCoaches,
  runLiveLoadingTiploc,
  runLiveLoadingUpdatedAt,
  coachMeta,
  stops,
  fromSeq,
  toSeq,
}: {
  now: Date;
  runStatus: string;
  runIsCancelled: boolean;
  runIsPartCancelled: boolean;
  runActualArrival: string | null;
  runLiveLoadingPct: number | null;
  runLiveLoadingCoaches: Array<{ coachNumber: string; loadingPct: number }> | null;
  runLiveLoadingTiploc: string | null;
  runLiveLoadingUpdatedAt: string | null;
  coachMeta: CoachMetaEntry[];
  stops: RawStopForLiveDerivation[];
  fromSeq: number | null;
  toSeq: number | null;
}): {
  status: LiveTripStatus;
  isCancelled: boolean;
  isPartCancelled: boolean;
  currentLocation: LiveTripLocation | null;
  liveUpdatedAt: string | null;
  liveCoaches: LiveCoachReading[];
  liveWholeTrainPct: number | null;
  completedCoaches: LiveCoachReading[];
  completedWholeTrainPct: number | null;
  derivedStops: LiveTripStop[];
} {
  const originStop =
    fromSeq != null
      ? stops.find((s) => s.stopSeq === fromSeq) ?? stops[0]
      : stops[0];
  const destStop =
    toSeq != null
      ? stops.find((s) => s.stopSeq === toSeq) ?? stops[stops.length - 1]
      : stops[stops.length - 1];

  const isCancelled = Boolean(
    runIsCancelled || originStop?.isCancelled || destStop?.isCancelled,
  );
  const isPartCancelled = Boolean(runIsPartCancelled && !isCancelled);

  const metaByCoach = new Map<string, CoachMetaEntry>();
  for (const m of coachMeta) {
    if (m.coachNumber) metaByCoach.set(m.coachNumber.toUpperCase(), m);
  }

  // Furthest stop along stopSeq with actual arrival/departure
  let furthestActualIdx = -1;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (s.isCancelled) continue;
    if (s.actualArr || s.actualDep) {
      furthestActualIdx = i;
    }
  }

  let currentStopIdx = furthestActualIdx;
  if (currentStopIdx < 0 && runLiveLoadingTiploc) {
    const liveIdx = stops.findIndex(
      (s) => !s.isCancelled && s.tiploc === runLiveLoadingTiploc,
    );
    if (liveIdx >= 0) currentStopIdx = liveIdx;
  }

  const destArrived = Boolean(
    destStop?.actualArr ||
      destStop?.actualDep ||
      (toSeq == null && runActualArrival) ||
      runStatus === "completed",
  );

  let currentLocation: LiveTripLocation | null = null;
  if (!isCancelled && !destArrived && currentStopIdx >= 0) {
    const cur = stops[currentStopIdx];
    const hasArr = Boolean(cur.actualArr);
    const hasDep = Boolean(cur.actualDep);
    currentLocation = {
      stationName: cur.stationName,
      tiploc: cur.tiploc,
      state: hasArr && !hasDep ? "at" : "departed",
      timeIso: cur.actualDep ?? cur.actualArr ?? cur.updatedAt,
    };
  }

  // Live crowding must be strictly live & fresh (<= 30 minutes) and never shown on completed/cancelled runs
  let liveCoaches: LiveCoachReading[] = [];
  let liveWholeTrainPct: number | null = null;
  let liveUpdatedAt: string | null = null;

  if (!isCancelled && !destArrived) {
    const updatedMs = runLiveLoadingUpdatedAt
      ? Date.parse(runLiveLoadingUpdatedAt)
      : Number.NaN;
    const isFreshRunLive =
      Number.isFinite(updatedMs) &&
      now.getTime() - updatedMs <= LIVE_FRESH_MAX_MS;

    // Also inspect latest non-cancelled stop that has live loading
    let latestStopWithLoad: RawStopForLiveDerivation | null = null;
    for (let i = stops.length - 1; i >= 0; i--) {
      const s = stops[i];
      if (s.isCancelled) continue;
      if (
        (s.coachLoadings && s.coachLoadings.length > 0) ||
        s.loadingPct != null
      ) {
        latestStopWithLoad = s;
        break;
      }
    }

    const stopUpdatedMs = latestStopWithLoad?.updatedAt
      ? Date.parse(latestStopWithLoad.updatedAt)
      : Number.NaN;
    const isFreshStopLive =
      Number.isFinite(stopUpdatedMs) &&
      now.getTime() - stopUpdatedMs <= LIVE_FRESH_MAX_MS;

    if (
      runLiveLoadingCoaches &&
      runLiveLoadingCoaches.length > 0 &&
      isFreshRunLive
    ) {
      liveCoaches = runLiveLoadingCoaches.map((c) => {
        const meta = metaByCoach.get(c.coachNumber.toUpperCase());
        return {
          coachNumber: c.coachNumber,
          loadingPct: Math.max(0, Math.min(100, Math.round(c.loadingPct))),
          coachClass: meta?.coachClass ?? null,
          toiletType: meta?.toiletType ?? null,
        };
      });
      liveUpdatedAt = runLiveLoadingUpdatedAt;
    } else if (
      latestStopWithLoad?.coachLoadings &&
      latestStopWithLoad.coachLoadings.length > 0 &&
      (isFreshStopLive || furthestActualIdx >= 0)
    ) {
      const loads = latestStopWithLoad.coachLoadings;
      const labels = latestStopWithLoad.coachLabels;
      liveCoaches = loads.map((pct, i) => {
        const label = labels?.[i] ?? String(i + 1);
        const meta = metaByCoach.get(label.toUpperCase());
        return {
          coachNumber: label,
          loadingPct: Math.max(0, Math.min(100, Math.round(pct))),
          coachClass: meta?.coachClass ?? null,
          toiletType: meta?.toiletType ?? null,
        };
      });
      liveUpdatedAt =
        latestStopWithLoad.actualDep ??
        latestStopWithLoad.actualArr ??
        latestStopWithLoad.updatedAt;
    } else if (runLiveLoadingPct != null && isFreshRunLive) {
      liveWholeTrainPct = Math.max(0, Math.min(100, Math.round(runLiveLoadingPct)));
      liveUpdatedAt = runLiveLoadingUpdatedAt;
    } else if (
      latestStopWithLoad?.loadingPct != null &&
      (isFreshStopLive || furthestActualIdx >= 0)
    ) {
      liveWholeTrainPct = Math.max(
        0,
        Math.min(100, Math.round(latestStopWithLoad.loadingPct)),
      );
      liveUpdatedAt =
        latestStopWithLoad.actualDep ??
        latestStopWithLoad.actualArr ??
        latestStopWithLoad.updatedAt;
    }
  }

  let status: LiveTripStatus;
  if (isCancelled) {
    status = "cancelled";
  } else if (destArrived) {
    status = "completed";
  } else if (liveCoaches.length > 0 || liveWholeTrainPct != null) {
    status = "live";
  } else if (furthestActualIdx >= 0 || runStatus === "running") {
    status = "running";
  } else {
    status = "scheduled";
  }

  const effectiveFromSeq = originStop?.stopSeq ?? stops[0]?.stopSeq ?? 0;
  const effectiveToSeq =
    destStop?.stopSeq ?? stops[stops.length - 1]?.stopSeq ?? effectiveFromSeq;

  const derivedStops: LiveTripStop[] = stops.map((s, idx) => {
    const isPassed =
      !s.isCancelled && currentStopIdx >= 0 && idx < currentStopIdx;
    const isCurrent = !s.isCancelled && idx === currentStopIdx;
    const isOrigin = s.stopSeq === effectiveFromSeq;
    const isDest = s.stopSeq === effectiveToSeq;
    return {
      stopSeq: s.stopSeq,
      tiploc: s.tiploc,
      crs: s.crs,
      stationName: s.stationName,
      scheduledTime: s.scheduledDep ?? s.scheduledArr,
      actualTime: s.actualDep ?? s.actualArr,
      platform: s.platform,
      delayMin: s.delayDepMin ?? s.delayArrMin,
      isCancelled: s.isCancelled,
      isPassed,
      isCurrent,
      isOrigin,
      isDest,
      inUserSegment:
        s.stopSeq >= effectiveFromSeq && s.stopSeq <= effectiveToSeq,
      liveLoadingPct:
        !s.isCancelled && s.loadingPct != null
          ? s.loadingPct
          : !s.isCancelled && s.coachLoadings && s.coachLoadings.length > 0
            ? Math.round(
                s.coachLoadings.reduce((a, b) => a + b, 0) /
                  s.coachLoadings.length,
              )
            : null,
      liveCoaches:
        !s.isCancelled && s.coachLoadings && s.coachLoadings.length > 0
          ? s.coachLoadings.map((pct, i) => {
              const label = s.coachLabels?.[i] ?? String(i + 1);
              const meta = metaByCoach.get(label.toUpperCase());
              return {
                coachNumber: label,
                loadingPct: Math.max(0, Math.min(100, Math.round(pct))),
                coachClass: meta?.coachClass ?? null,
                toiletType: meta?.toiletType ?? null,
              };
            })
          : undefined,
    };
  });

  const completedSummary =
    status === "completed"
      ? computeCompletedCrowdingSummary({
          stops,
          fromSeq: effectiveFromSeq,
          toSeq: effectiveToSeq,
          metaByCoach,
        })
      : { completedCoaches: [], completedWholeTrainPct: null };

  return {
    status,
    isCancelled,
    isPartCancelled,
    currentLocation,
    liveUpdatedAt,
    liveCoaches,
    liveWholeTrainPct,
    completedCoaches: completedSummary.completedCoaches,
    completedWholeTrainPct: completedSummary.completedWholeTrainPct,
    derivedStops,
  };
}

export function buildSnapshotFromRunAndStops({
  tripKey,
  uid,
  depTimeHm,
  fromInfo,
  toInfo,
  runRow,
  rawStops,
  fromSeq,
  toSeq,
  includeStops,
  now,
}: {
  tripKey: string;
  uid: string;
  depTimeHm: string;
  fromInfo: { code: string; name: string; crs: string | null };
  toInfo: { code: string; name: string; crs: string | null };
  runRow: Record<string, unknown>;
  rawStops: RawStopForLiveDerivation[];
  fromSeq: number | null;
  toSeq: number | null;
  includeStops: boolean;
  now: Date;
}): LiveTripSnapshot {
  const tocCode = String(runRow.toc_code ?? "UNK");
  const op = resolveOperator(tocCode);
  const originSt = resolveStation(String(runRow.origin_tiploc ?? ""));
  const destSt = resolveStation(String(runRow.dest_tiploc ?? ""));
  const coachMeta = Array.isArray(runRow.coach_meta)
    ? (runRow.coach_meta as CoachMetaEntry[])
    : [];
  const runLiveCoaches = Array.isArray(runRow.live_loading_coaches)
    ? (runRow.live_loading_coaches as Array<{
        coachNumber: string;
        loadingPct: number;
      }>)
    : null;

  const derived = deriveLiveTripStatusAndLocation({
    now,
    runStatus: String(runRow.status ?? "scheduled"),
    runIsCancelled: Boolean(runRow.is_cancelled),
    runIsPartCancelled: Boolean(runRow.is_part_cancelled),
    runActualArrival: toIso(runRow.actual_arrival),
    runLiveLoadingPct:
      runRow.live_loading_pct != null ? Number(runRow.live_loading_pct) : null,
    runLiveLoadingCoaches: runLiveCoaches,
    runLiveLoadingTiploc: runRow.live_loading_tiploc
      ? String(runRow.live_loading_tiploc)
      : null,
    runLiveLoadingUpdatedAt: toIso(runRow.live_loading_updated_at),
    coachMeta,
    stops: rawStops,
    fromSeq,
    toSeq,
  });

  const fromStop =
    fromSeq != null ? rawStops.find((s) => s.stopSeq === fromSeq) : rawStops[0];
  const toStop =
    toSeq != null
      ? rawStops.find((s) => s.stopSeq === toSeq)
      : rawStops[rawStops.length - 1];

  const schedDep =
    fromStop != null
      ? (fromStop.scheduledDep ?? fromStop.scheduledArr)
      : toIso(runRow.scheduled_departure);
  const actDep =
    fromStop != null
      ? (fromStop.actualDep ?? fromStop.actualArr)
      : toIso(runRow.actual_departure);
  const schedArr =
    toStop != null
      ? (toStop.scheduledArr ?? toStop.scheduledDep)
      : toIso(runRow.scheduled_arrival);
  const actArr =
    toStop != null
      ? (toStop.actualArr ?? toStop.actualDep)
      : toIso(runRow.actual_arrival);
  const depDelayMin =
    fromStop != null
      ? (fromStop.delayDepMin ?? fromStop.delayArrMin)
      : runRow.delay_min != null
        ? Number(runRow.delay_min)
        : null;

  const cancelReasonCode =
    runRow.cancel_reason_code != null
      ? Number(runRow.cancel_reason_code)
      : runRow.late_reason_code != null
        ? Number(runRow.late_reason_code)
        : null;
  const cancelReason = derived.isCancelled
    ? resolveReason(cancelReasonCode, "cancel")
    : null;

  const base: Omit<LiveTripSnapshot, "versionHash"> = {
    tripKey,
    uid,
    rid: String(runRow.rid),
    serviceDate: String(runRow.service_date),
    depTimeHm:
      depTimeHm && depTimeHm !== "-"
        ? depTimeHm
        : formatUkHm(schedDep ?? actDep),
    from: fromInfo,
    to: toInfo,
    tocCode,
    operatorShortName: op.shortName,
    trainClass: runRow.train_class ? String(runRow.train_class) : null,
    trainOriginName: displayStationName(
      String(runRow.origin_tiploc ?? ""),
      originSt.name,
    ),
    trainDestName: displayStationName(
      String(runRow.dest_tiploc ?? ""),
      destSt.name,
    ),
    scheduledDeparture: schedDep,
    actualDeparture: actDep,
    scheduledArrival: schedArr,
    actualArrival: actArr,
    depPlatform: fromStop?.platform ?? null,
    depDelayMin,
    status: derived.status,
    isCancelled: derived.isCancelled,
    isPartCancelled: derived.isPartCancelled,
    cancelReason,
    carriageCount:
      runRow.carriage_count != null
        ? Number(runRow.carriage_count)
        : derived.liveCoaches.length > 0
          ? derived.liveCoaches.length
          : derived.completedCoaches.length > 0
            ? derived.completedCoaches.length
            : null,
    currentLocation: derived.currentLocation,
    liveUpdatedAt: derived.liveUpdatedAt,
    liveCoaches: derived.liveCoaches,
    liveWholeTrainPct: derived.liveWholeTrainPct,
    ...(derived.completedCoaches.length > 0
      ? { completedCoaches: derived.completedCoaches }
      : {}),
    ...(derived.completedWholeTrainPct != null
      ? { completedWholeTrainPct: derived.completedWholeTrainPct }
      : {}),
    ...(includeStops ? { stops: derived.derivedStops } : {}),
  };

  return {
    ...base,
    versionHash: computeLiveSnapshotHash(base),
  };
}

function mapRawStopRow(s: Record<string, unknown>): RawStopForLiveDerivation {
  const tpl = String(s.tiploc);
  const st = resolveStation(tpl);
  return {
    stopSeq: Number(s.stop_seq),
    tiploc: tpl,
    crs: st.crs,
    stationName: st.name,
    scheduledArr: toIso(s.scheduled_arr),
    scheduledDep: toIso(s.scheduled_dep),
    actualArr: toIso(s.actual_arr),
    actualDep: toIso(s.actual_dep),
    platform: s.platform ? String(s.platform) : null,
    delayArrMin: s.delay_arr_min != null ? Number(s.delay_arr_min) : null,
    delayDepMin: s.delay_dep_min != null ? Number(s.delay_dep_min) : null,
    isCancelled: Boolean(s.is_cancelled),
    loadingPct: s.loading_pct != null ? Number(s.loading_pct) : null,
    coachLabels: parsePgTextArray(s.coach_labels),
    coachLoadings: parsePgIntArray(s.coach_loadings),
    updatedAt: toIso(s.updated_at),
  };
}

async function fetchStopsMapForRids(
  rids: string[],
): Promise<Map<string, RawStopForLiveDerivation[]>> {
  const map = new Map<string, RawStopForLiveDerivation[]>();
  if (rids.length === 0) return map;
  const res = await db.execute(sql`
    SELECT
      rid, stop_seq, tiploc,
      scheduled_arr, scheduled_dep, actual_arr, actual_dep,
      platform, delay_arr_min, delay_dep_min, is_cancelled,
      loading_pct, coach_labels, coach_loadings, updated_at
    FROM service_stops
    WHERE rid IN (${sql.join(rids.map((id) => sql`${id}`), sql`, `)})
    ORDER BY rid ASC, stop_seq ASC
  `);
  for (const row of res.rows as Array<Record<string, unknown>>) {
    const rid = String(row.rid);
    const list = map.get(rid) ?? [];
    list.push(mapRawStopRow(row));
    map.set(rid, list);
  }
  return map;
}

export async function resolveLiveTripsBatch(
  requests: ReadonlyArray<LiveTripRequestSpec>,
  options: { includeStops?: boolean } = {},
): Promise<LiveTripSnapshot[]> {
  if (requests.length === 0) return [];
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const excludedTocs = sqlExcludedTocs();
  const includeStops = Boolean(options.includeStops);

  const normalized = requests.map((r) => {
    const fromSt = resolveStationFromQuery(r.fromCode);
    const toSt = resolveStationFromQuery(r.toCode);
    const fromCode = fromSt?.crs ?? fromSt?.tiploc ?? r.fromCode.toUpperCase();
    const toCode = toSt?.crs ?? toSt?.tiploc ?? r.toCode.toUpperCase();
    return {
      tripKey:
        r.tripKey ??
        savedTripKey({
          fromCode,
          toCode,
          depTimeHm: r.depTimeHm,
          uid: r.uid,
        }),
      uid: r.uid.trim(),
      depTimeHm: r.depTimeHm.trim(),
      fromInfo: {
        code: fromCode,
        name: r.fromName ?? fromSt?.name ?? fromCode,
        crs: fromSt?.crs ?? null,
      },
      toInfo: {
        code: toCode,
        name: r.toName ?? toSt?.name ?? toCode,
        crs: toSt?.crs ?? null,
      },
      fromTiplocs: new Set(getTiplocsForStationCode(fromCode)),
      toTiplocs: new Set(getTiplocsForStationCode(toCode)),
    };
  });

  const uids = Array.from(
    new Set(normalized.map((n) => n.uid).filter(Boolean)),
  );
  const runsByUid = new Map<string, Record<string, unknown>>();
  if (uids.length > 0) {
    const runsRes = await db.execute(sql`
      SELECT
        rid, uid, headcode, service_date, toc_code, route_id,
        origin_tiploc, dest_tiploc,
        scheduled_departure, scheduled_arrival, actual_departure, actual_arrival,
        delay_min, is_cancelled, is_part_cancelled,
        cancel_reason_code, late_reason_code,
        carriage_count, train_class, coach_meta,
        live_loading_pct, live_loading_coaches, live_loading_tiploc,
        live_loading_updated_at, status
      FROM service_runs
      WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
        AND service_date = ${todayUk}
        AND toc_code NOT IN (${excludedTocs})
      ORDER BY scheduled_departure ASC NULLS LAST
    `);
    for (const row of runsRes.rows as Array<Record<string, unknown>>) {
      const uid = String(row.uid);
      if (!runsByUid.has(uid)) runsByUid.set(uid, row);
    }
  }

  // Fallback by corridor+departure time if UID changed between timetable updates
  const missingUids = normalized.filter((n) => !runsByUid.has(n.uid));
  const fallbackRunByKey = new Map<string, Record<string, unknown>>();
  if (missingUids.length > 0) {
    await Promise.all(
      missingUids.map(async (req) => {
        const targetDt = parseDarwinTime(todayUk, req.depTimeHm);
        if (!targetDt) return;
        const winStart = new Date(targetDt.getTime() - 3 * 60_000);
        const winEnd = new Date(targetDt.getTime() + 3 * 60_000);
        const fromArr = Array.from(req.fromTiplocs);
        const toArr = Array.from(req.toTiplocs);
        if (fromArr.length === 0 || toArr.length === 0) return;

        const res = await db.execute(sql`
          SELECT
            sr.rid, sr.uid, sr.headcode, sr.service_date, sr.toc_code, sr.route_id,
            sr.origin_tiploc, sr.dest_tiploc,
            sr.scheduled_departure, sr.scheduled_arrival,
            sr.actual_departure, sr.actual_arrival,
            sr.delay_min, sr.is_cancelled, sr.is_part_cancelled,
            sr.cancel_reason_code, sr.late_reason_code,
            sr.carriage_count, sr.train_class, sr.coach_meta,
            sr.live_loading_pct, sr.live_loading_coaches, sr.live_loading_tiploc,
            sr.live_loading_updated_at, sr.status
          FROM service_stops s1
          INNER JOIN service_stops s2
            ON s2.rid = s1.rid
            AND s2.stop_seq > s1.stop_seq
            AND s2.service_date = s1.service_date
          INNER JOIN service_runs sr ON sr.rid = s1.rid
          WHERE s1.service_date = ${todayUk}
            AND s1.tiploc IN (${sql.join(fromArr.map((t) => sql`${t}`), sql`, `)})
            AND s2.tiploc IN (${sql.join(toArr.map((t) => sql`${t}`), sql`, `)})
            AND sr.toc_code NOT IN (${excludedTocs})
            AND COALESCE(s1.scheduled_dep, s1.scheduled_arr) >= ${winStart}
            AND COALESCE(s1.scheduled_dep, s1.scheduled_arr) <= ${winEnd}
          ORDER BY ABS(EXTRACT(EPOCH FROM (COALESCE(s1.scheduled_dep, s1.scheduled_arr) - ${targetDt}))) ASC
          LIMIT 1
        `);
        if (res.rows[0]) {
          fallbackRunByKey.set(
            req.tripKey,
            res.rows[0] as Record<string, unknown>,
          );
        }
      }),
    );
  }

  const matchedRids = Array.from(
    new Set(
      [
        ...Array.from(runsByUid.values()).map((r) => String(r.rid)),
        ...Array.from(fallbackRunByKey.values()).map((r) => String(r.rid)),
      ].filter(Boolean),
    ),
  );
  const stopsMap = await fetchStopsMapForRids(matchedRids);

  const snapshots = normalized.map((req) => {
    const runRow = runsByUid.get(req.uid) ?? fallbackRunByKey.get(req.tripKey);
    if (!runRow) {
      const emptyBase: Omit<LiveTripSnapshot, "versionHash"> = {
        tripKey: req.tripKey,
        uid: req.uid,
        rid: null,
        serviceDate: todayUk,
        depTimeHm: req.depTimeHm,
        from: req.fromInfo,
        to: req.toInfo,
        tocCode: "UNK",
        operatorShortName: "",
        trainClass: null,
        trainOriginName: req.fromInfo.name,
        trainDestName: req.toInfo.name,
        scheduledDeparture: null,
        actualDeparture: null,
        scheduledArrival: null,
        actualArrival: null,
        depPlatform: null,
        depDelayMin: null,
        status: "not_running",
        isCancelled: false,
        isPartCancelled: false,
        cancelReason: null,
        carriageCount: null,
        currentLocation: null,
        liveUpdatedAt: null,
        liveCoaches: [],
        liveWholeTrainPct: null,
      };
      return {
        snapshot: {
          ...emptyBase,
          versionHash: computeLiveSnapshotHash(emptyBase),
        },
        runRow: null as Record<string, unknown> | null,
        boardTiploc: null as string | null,
      };
    }

    const rid = String(runRow.rid);
    const rawStops = stopsMap.get(rid) ?? [];
    const fromStop = rawStops.find((s) => req.fromTiplocs.has(s.tiploc));
    const toStop = fromStop
      ? rawStops.find(
          (s) => s.stopSeq > fromStop.stopSeq && req.toTiplocs.has(s.tiploc),
        )
      : rawStops.find((s) => req.toTiplocs.has(s.tiploc));

    return {
      snapshot: buildSnapshotFromRunAndStops({
        tripKey: req.tripKey,
        uid: String(runRow.uid ?? req.uid),
        depTimeHm: req.depTimeHm,
        fromInfo: req.fromInfo,
        toInfo: req.toInfo,
        runRow,
        rawStops,
        fromSeq: fromStop?.stopSeq ?? null,
        toSeq: toStop?.stopSeq ?? null,
        includeStops,
        now,
      }),
      runRow,
      boardTiploc:
        fromStop?.tiploc ??
        rawStops[0]?.tiploc ??
        (runRow.origin_tiploc ? String(runRow.origin_tiploc) : null),
    };
  });

  const histTargets: HistoricalLookupTarget[] = [];
  for (const item of snapshots) {
    const { snapshot, runRow, boardTiploc } = item;
    if (
      !runRow ||
      !boardTiploc ||
      (snapshot.status !== "scheduled" && snapshot.status !== "running")
    ) {
      continue;
    }
    const coachMeta = Array.isArray(runRow.coach_meta)
      ? (runRow.coach_meta as CoachMetaEntry[])
      : [];
    histTargets.push({
      key: snapshot.tripKey,
      serviceDate: snapshot.serviceDate,
      slot30m: getUkSlot30m(snapshot.scheduledDeparture, snapshot.depTimeHm),
      routeId: runRow.route_id != null ? Number(runRow.route_id) : null,
      uid: snapshot.uid,
      tocCode: snapshot.tocCode,
      tiploc: boardTiploc,
      preferredCoachCount: snapshot.carriageCount,
      coachMeta,
    });
  }

  const [histMap, baselines] = await Promise.all([
    histTargets.length > 0
      ? resolveHistoricalCrowdingBatch(histTargets)
      : Promise.resolve(new Map()),
    getShortFormedBaselines(todayUk).catch(
      () => new Map<string, { usualCarriages: number; carriageSamples: number }>(),
    ),
  ]);

  return snapshots.map(({ snapshot }) => {
    const est = histMap.get(snapshot.tripKey);
    const usualCarriages = baselines.get(snapshot.uid)?.usualCarriages ?? null;
    if (!est && usualCarriages == null) return snapshot;
    const enriched: Omit<LiveTripSnapshot, "versionHash"> = {
      ...snapshot,
      ...(usualCarriages != null ? { usualCarriages } : {}),
      ...(est
        ? {
            historicalCoaches: est.coaches,
            historicalWholeTrainPct: est.wholeTrainPct,
          }
        : {}),
    };
    return {
      ...enriched,
      versionHash: computeLiveSnapshotHash(enriched),
    };
  });
}

export async function getLiveTripByRidOrUid(
  id: string,
  opts: { fromCode?: string | null; toCode?: string | null } = {},
): Promise<LiveTripSnapshot | null> {
  const cleanId = decodeURIComponent(id).trim();
  if (!cleanId) return null;
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const excludedTocs = sqlExcludedTocs();

  let res = await db.execute(sql`
    SELECT
      rid, uid, headcode, service_date, toc_code, route_id,
      origin_tiploc, dest_tiploc,
      scheduled_departure, scheduled_arrival, actual_departure, actual_arrival,
      delay_min, is_cancelled, is_part_cancelled,
      cancel_reason_code, late_reason_code,
      carriage_count, train_class, coach_meta,
      live_loading_pct, live_loading_coaches, live_loading_tiploc,
      live_loading_updated_at, status
    FROM service_runs
    WHERE rid = ${cleanId}
      AND toc_code NOT IN (${excludedTocs})
    LIMIT 1
  `);

  if (res.rows.length === 0) {
    res = await db.execute(sql`
      SELECT
        rid, uid, headcode, service_date, toc_code, route_id,
        origin_tiploc, dest_tiploc,
        scheduled_departure, scheduled_arrival, actual_departure, actual_arrival,
        delay_min, is_cancelled, is_part_cancelled,
        cancel_reason_code, late_reason_code,
        carriage_count, train_class, coach_meta,
        live_loading_pct, live_loading_coaches, live_loading_tiploc,
        live_loading_updated_at, status
      FROM service_runs
      WHERE uid = ${cleanId}
        AND service_date = ${todayUk}
        AND toc_code NOT IN (${excludedTocs})
      ORDER BY scheduled_departure ASC NULLS LAST
      LIMIT 1
    `);
  }

  const runRow = res.rows[0] as Record<string, unknown> | undefined;
  if (!runRow) return null;

  const rid = String(runRow.rid);
  const stopsMap = await fetchStopsMapForRids([rid]);
  const rawStops = stopsMap.get(rid) ?? [];

  const fromResolved = opts.fromCode
    ? resolveStationFromQuery(opts.fromCode)
    : null;
  const toResolved = opts.toCode ? resolveStationFromQuery(opts.toCode) : null;
  const fromTiplocs = fromResolved
    ? new Set(getTiplocsForStationCode(fromResolved.crs ?? fromResolved.tiploc))
    : null;
  const toTiplocs = toResolved
    ? new Set(getTiplocsForStationCode(toResolved.crs ?? toResolved.tiploc))
    : null;

  const fromStop = fromTiplocs
    ? rawStops.find((s) => fromTiplocs.has(s.tiploc))
    : rawStops[0];
  const toStop = toTiplocs
    ? rawStops.find(
        (s) =>
          (!fromStop || s.stopSeq > fromStop.stopSeq) &&
          toTiplocs.has(s.tiploc),
      )
    : rawStops[rawStops.length - 1];

  const originSt = resolveStation(String(runRow.origin_tiploc ?? ""));
  const destSt = resolveStation(String(runRow.dest_tiploc ?? ""));
  const fromInfo = fromResolved
    ? {
        code: fromResolved.crs ?? fromResolved.tiploc,
        name: fromResolved.name,
        crs: fromResolved.crs,
      }
    : {
        code: originSt.crs ?? originSt.tiploc,
        name: originSt.name,
        crs: originSt.crs,
      };
  const toInfo = toResolved
    ? {
        code: toResolved.crs ?? toResolved.tiploc,
        name: toResolved.name,
        crs: toResolved.crs,
      }
    : {
        code: destSt.crs ?? destSt.tiploc,
        name: destSt.name,
        crs: destSt.crs,
      };

  const depHm = formatUkHm(
    fromStop?.scheduledDep ??
      fromStop?.scheduledArr ??
      toIso(runRow.scheduled_departure),
  );
  const uid = String(runRow.uid);

  const snapshot = buildSnapshotFromRunAndStops({
    tripKey: savedTripKey({
      fromCode: fromInfo.code,
      toCode: toInfo.code,
      depTimeHm: depHm,
      uid,
    }),
    uid,
    depTimeHm: depHm,
    fromInfo,
    toInfo,
    runRow,
    rawStops,
    fromSeq: fromStop?.stopSeq ?? null,
    toSeq: toStop?.stopSeq ?? null,
    includeStops: true,
    now,
  });

  const routeId = runRow.route_id != null ? Number(runRow.route_id) : null;
  const coachMeta = Array.isArray(runRow.coach_meta)
    ? (runRow.coach_meta as CoachMetaEntry[])
    : [];
  const histTargets: HistoricalLookupTarget[] = [];
  const boardTiploc =
    fromStop?.tiploc ??
    rawStops[0]?.tiploc ??
    (runRow.origin_tiploc ? String(runRow.origin_tiploc) : null);

  const anchorForHist = snapshot.stops
    ? findLiveAnchorOnStops(
        snapshot.stops,
        snapshot.status,
        snapshot.liveCoaches,
        snapshot.liveWholeTrainPct,
      )
    : null;
  const anchorStopIdx = anchorForHist?.stopIndex ?? -1;

  if (snapshot.stops) {
    for (let idx = 0; idx < snapshot.stops.length; idx++) {
      const st = snapshot.stops[idx];
      if (st.isCancelled) continue;
      const hasLive =
        st.liveLoadingPct != null ||
        (st.liveCoaches && st.liveCoaches.length > 0);
      if (hasLive && idx !== anchorStopIdx) {
        continue;
      }
      histTargets.push({
        key: `stop:${st.stopSeq}`,
        serviceDate: snapshot.serviceDate,
        slot30m: getUkSlot30m(st.scheduledTime, snapshot.depTimeHm),
        routeId,
        uid: snapshot.uid,
        tocCode: snapshot.tocCode,
        tiploc: st.tiploc,
        preferredCoachCount: snapshot.carriageCount,
        coachMeta,
      });
    }
  }

  const needBoardHist =
    boardTiploc != null &&
    (snapshot.status === "scheduled" || snapshot.status === "running");
  const boardStopKey =
    fromStop != null ? `stop:${fromStop.stopSeq}` : "board:top";
  if (needBoardHist && !histTargets.some((t) => t.key === boardStopKey)) {
    histTargets.push({
      key: boardStopKey,
      serviceDate: snapshot.serviceDate,
      slot30m: getUkSlot30m(snapshot.scheduledDeparture, snapshot.depTimeHm),
      routeId,
      uid: snapshot.uid,
      tocCode: snapshot.tocCode,
      tiploc: boardTiploc,
      preferredCoachCount: snapshot.carriageCount,
      coachMeta,
    });
  }

  const [histMap, baselines] = await Promise.all([
    histTargets.length > 0
      ? resolveHistoricalCrowdingBatch(histTargets)
      : Promise.resolve(new Map()),
    getShortFormedBaselines(getTodayUkDateStr()).catch(
      () => new Map<string, { usualCarriages: number; carriageSamples: number }>(),
    ),
  ]);
  const usualCarriages = baselines.get(snapshot.uid)?.usualCarriages ?? null;
  if (histTargets.length === 0 && usualCarriages == null) return snapshot;
  const histByStopSeq = new Map<number, StopHistoricalInput>();
  if (snapshot.stops) {
    for (const st of snapshot.stops) {
      const est = histMap.get(`stop:${st.stopSeq}`);
      if (est) {
        histByStopSeq.set(st.stopSeq, est);
      }
    }
  }
  const enrichedStops = snapshot.stops
    ? applyLiveCrowdingProjectionToStops(snapshot.stops, {
        histByStopSeq,
        tripStatus: snapshot.status,
        tripLiveCoaches: snapshot.liveCoaches,
        tripLiveWholeTrainPct: snapshot.liveWholeTrainPct,
      })
    : undefined;

  const boardEst = needBoardHist ? histMap.get(boardStopKey) : undefined;
  const enriched: Omit<LiveTripSnapshot, "versionHash"> = {
    ...snapshot,
    ...(usualCarriages != null ? { usualCarriages } : {}),
    ...(boardEst
      ? {
          historicalCoaches: boardEst.coaches,
          historicalWholeTrainPct: boardEst.wholeTrainPct,
        }
      : {}),
    ...(enrichedStops ? { stops: enrichedStops } : {}),
  };

  return {
    ...enriched,
    versionHash: computeLiveSnapshotHash(enriched),
  };
}

export type CorridorWindowMode = "upcoming" | "block";
export type CorridorBlockAnchor = "center" | "before" | "after";

export interface CorridorLiveTripsResult {
  from: { code: string; tiploc: string; name: string; crs: string | null };
  to: { code: string; tiploc: string; name: string; crs: string | null };
  date: string;
  todayUk: string;
  atTime: string;
  nowIso: string;
  targetIso?: string;
  isNowMode: boolean;
  trips: LiveTripSnapshot[];
  hash: string;
  windowMode?: CorridorWindowMode;
  blockAnchor?: CorridorBlockAnchor;
  windowStartIso?: string;
  windowEndIso?: string;
  windowStartDate?: string;
  windowStartHm?: string;
  windowEndDate?: string;
  windowEndHm?: string;
  windowDurationMin?: number;
  dayPeakSummary?: CorridorDayPeakSummary | null;
  adjacentServices?: {
    lastDepartedIso: string | null;
    nextDepartureIso: string | null;
    nextDepartureDate: string | null;
    nextDepartureHm: string | null;
  } | null;
}

const BLOCK_CANDIDATE_SPANS_MIN = [360, 240, 180, 120, 60, 30] as const;

export function selectCorridorBlockWindow<
  T extends { depMs: number; barKey: string },
>({
  items,
  targetMs,
  anchor,
  maxBars = 20,
  maxTrips = 36,
}: {
  items: ReadonlyArray<T>;
  targetMs: number;
  anchor: CorridorBlockAnchor;
  maxBars?: number;
  maxTrips?: number;
}): {
  selected: T[];
  windowStartMs: number;
  windowEndMs: number;
  durationMin: number;
} {
  const boundsForSpan = (spanMin: number): [number, number] => {
    const spanMs = spanMin * 60_000;
    if (anchor === "before") {
      return [targetMs - spanMs, targetMs];
    }
    if (anchor === "after") {
      return [targetMs, targetMs + spanMs];
    }
    const pastMin = Math.round(spanMin * 0.25);
    const pastMs = pastMin * 60_000;
    return [targetMs - pastMs, targetMs + (spanMs - pastMs)];
  };

  if (items.length === 0) {
    const [windowStartMs, windowEndMs] = boundsForSpan(360);
    return { selected: [], windowStartMs, windowEndMs, durationMin: 360 };
  }

  for (const spanMin of BLOCK_CANDIDATE_SPANS_MIN) {
    const [startMs, endMs] = boundsForSpan(spanMin);
    const inRange = items.filter(
      (item) => item.depMs >= startMs && item.depMs < endMs,
    );
    const distinctBars = new Set(inRange.map((item) => item.barKey)).size;
    if (distinctBars <= maxBars && inRange.length <= maxTrips) {
      return {
        selected: inRange,
        windowStartMs: startMs,
        windowEndMs: endMs,
        durationMin: spanMin,
      };
    }
  }

  // Fallback for ultra-dense corridors where even 30m exceeds maxBars/maxTrips
  const [fallbackStart, fallbackEnd] = boundsForSpan(30);
  const in30 = items
    .filter((item) => item.depMs >= fallbackStart && item.depMs < fallbackEnd)
    .sort((a, b) => a.depMs - b.depMs);

  if (in30.length <= maxTrips) {
    return {
      selected: in30,
      windowStartMs: fallbackStart,
      windowEndMs: fallbackEnd,
      durationMin: 30,
    };
  }

  let selected: T[];
  let windowStartMs = fallbackStart;
  let windowEndMs = fallbackEnd;

  if (anchor === "after") {
    selected = in30.slice(0, maxTrips);
    windowEndMs = selected[selected.length - 1].depMs + 60_000;
  } else if (anchor === "before") {
    selected = in30.slice(in30.length - maxTrips);
    windowStartMs = selected[0].depMs;
  } else {
    const closest = [...in30]
      .sort(
        (a, b) =>
          Math.abs(a.depMs - targetMs) - Math.abs(b.depMs - targetMs) ||
          a.depMs - b.depMs,
      )
      .slice(0, maxTrips)
      .sort((a, b) => a.depMs - b.depMs);
    selected = closest;
    windowStartMs = selected[0].depMs;
    windowEndMs = selected[selected.length - 1].depMs + 60_000;
  }

  const durationMin = Math.max(
    1,
    Math.round((windowEndMs - windowStartMs) / 60_000),
  );
  return { selected, windowStartMs, windowEndMs, durationMin };
}

export async function getCorridorLiveOnlyTrips({
  fromQuery,
  toQuery,
  date,
  atTime,
  limit = 14,
  windowMode = "upcoming",
  blockAnchor = "center",
}: {
  fromQuery: string;
  toQuery: string;
  date?: string | null;
  atTime?: string | null;
  limit?: number;
  windowMode?: CorridorWindowMode;
  blockAnchor?: CorridorBlockAnchor;
}): Promise<CorridorLiveTripsResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const trimmedDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : null;
  const trimmedAtTime = atTime && /^\d{2}:\d{2}$/.test(atTime.trim()) ? atTime.trim() : null;
  const effectiveDate = trimmedDate ?? todayUk;
  const nowHm = formatUkHm(now);
  const effectiveAtTime =
    trimmedAtTime ?? (effectiveDate === todayUk ? nowHm : "07:30");

  const cacheTimeBucket = trimmedAtTime ?? `${Math.floor(now.getTime() / 60_000)}`;
  const cacheKey = `live:corridor:${fromCode.toUpperCase()}:${toCode.toUpperCase()}:${effectiveDate}:${cacheTimeBucket}:${windowMode}:${blockAnchor}:${limit}`;

  return cachedQuery(
    cacheKey,
    () =>
      loadCorridorLiveOnlyTrips({
        fromResolved,
        toResolved,
        fromCode,
        toCode,
        effectiveDate,
        effectiveAtTime,
        todayUk,
        now,
        limit,
        windowMode,
        blockAnchor,
      }),
    { ttlSec: 10, swrSec: 20 },
  );
}

async function loadCorridorLiveOnlyTrips({
  fromResolved,
  toResolved,
  fromCode,
  toCode,
  effectiveDate,
  effectiveAtTime,
  todayUk,
  now,
  limit,
  windowMode,
  blockAnchor,
}: {
  fromResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
  toResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
  fromCode: string;
  toCode: string;
  effectiveDate: string;
  effectiveAtTime: string;
  todayUk: string;
  now: Date;
  limit: number;
  windowMode: CorridorWindowMode;
  blockAnchor: CorridorBlockAnchor;
}): Promise<CorridorLiveTripsResult> {

  const targetInstant =
    parseDarwinTime(effectiveDate, effectiveAtTime) ?? now;
  const isBlockMode = windowMode === "block";

  const fromTiplocs = getTiplocsForStationCode(fromCode);
  const toTiplocs = getTiplocsForStationCode(toCode);
  const fromTiplocSql = sql.join(
    fromTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const toTiplocSql = sql.join(
    toTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const excludedTocs = sqlExcludedTocs();

  let rows: Array<Record<string, unknown>>;
  let blockMeta:
    | {
        windowStartMs: number;
        windowEndMs: number;
        durationMin: number;
        resultDate: string;
        resultAtTime: string;
        targetIso: string;
        isNowMode: boolean;
      }
    | null = null;

  if (isBlockMode) {
    const targetMs = targetInstant.getTime();
    const maxSpanMin = 360;
    const maxSpanMs = maxSpanMin * 60_000;
    const centerPastMs = Math.round(maxSpanMin * 0.25) * 60_000;
    const searchStart =
      blockAnchor === "before"
        ? new Date(targetMs - maxSpanMs)
        : blockAnchor === "after"
          ? new Date(targetMs)
          : new Date(targetMs - centerPastMs);
    const searchEnd =
      blockAnchor === "before"
        ? new Date(targetMs)
        : blockAnchor === "after"
          ? new Date(targetMs + maxSpanMs)
          : new Date(targetMs + (maxSpanMs - centerPastMs));

    const startDate = formatUkDate(searchStart);
    const endDate = formatUkDate(searchEnd);
    const serviceDateSet = new Set<string>([startDate, endDate]);
    for (
      let cursor = addCalendarDays(startDate, 1);
      cursor < endDate;
      cursor = addCalendarDays(cursor, 1)
    ) {
      serviceDateSet.add(cursor);
    }
    const serviceDates = Array.from(serviceDateSet);
    const serviceDatesSql = sql.join(
      serviceDates.map((d) => sql`${d}`),
      sql`, `,
    );

    const res = await db.execute(sql`
      WITH matched AS (
        SELECT DISTINCT ON (sr.rid)
          sr.rid, sr.uid, sr.headcode, sr.service_date, sr.toc_code, sr.route_id,
          sr.origin_tiploc, sr.dest_tiploc,
          sr.scheduled_departure, sr.scheduled_arrival,
          sr.actual_departure, sr.actual_arrival,
          sr.delay_min, sr.is_cancelled, sr.is_part_cancelled,
          sr.cancel_reason_code, sr.late_reason_code,
          sr.carriage_count, sr.train_class, sr.coach_meta,
          sr.live_loading_pct, sr.live_loading_coaches, sr.live_loading_tiploc,
          sr.live_loading_updated_at, sr.status,
          s1.stop_seq AS from_seq,
          s2.stop_seq AS to_seq,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_sched,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_act
        FROM service_stops s1
        INNER JOIN service_stops s2
          ON s2.rid = s1.rid
          AND s2.stop_seq > s1.stop_seq
          AND s2.service_date = s1.service_date
        INNER JOIN service_runs sr ON sr.rid = s1.rid
        WHERE s1.tiploc IN (${fromTiplocSql})
          AND s2.tiploc IN (${toTiplocSql})
          AND s1.service_date IN (${serviceDatesSql})
          AND sr.toc_code NOT IN (${excludedTocs})
          AND COALESCE(s1.scheduled_dep, s1.scheduled_arr, s1.actual_dep, s1.actual_arr) >= ${searchStart}
          AND COALESCE(s1.scheduled_dep, s1.scheduled_arr, s1.actual_dep, s1.actual_arr) < ${searchEnd}
        ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
      )
      SELECT *
      FROM matched
      ORDER BY COALESCE(dep_sched, dep_act) ASC NULLS LAST
      LIMIT 300
    `);

    const candidates: Array<{
      row: Record<string, unknown>;
      depMs: number;
      barKey: string;
    }> = [];
    for (const row of res.rows as Array<Record<string, unknown>>) {
      const depIso = toIso(row.dep_sched ?? row.dep_act);
      const depMs = depIso ? Date.parse(depIso) : Number.NaN;
      if (!Number.isFinite(depMs)) continue;
      candidates.push({
        row,
        depMs,
        barKey: `${formatUkDate(depIso)}|${formatUkHm(depIso)}`,
      });
    }

    const picked = selectCorridorBlockWindow({
      items: candidates,
      targetMs,
      anchor: blockAnchor,
    });
    rows = picked.selected.map((c) => c.row);

    const midMs = Math.round((picked.windowStartMs + picked.windowEndMs) / 2);
    const midInstant = new Date(midMs);
    const resultDate =
      blockAnchor === "center" ? effectiveDate : formatUkDate(midInstant);
    const resultAtTime =
      blockAnchor === "center" ? effectiveAtTime : formatUkHm(midInstant);
    const resultTargetMs =
      blockAnchor === "center" ? targetMs : midMs;

    blockMeta = {
      windowStartMs: picked.windowStartMs,
      windowEndMs: picked.windowEndMs,
      durationMin: picked.durationMin,
      resultDate,
      resultAtTime,
      targetIso: new Date(resultTargetMs).toISOString(),
      isNowMode:
        resultDate === todayUk &&
        Math.abs(resultTargetMs - now.getTime()) < 20 * 60_000,
    };
  } else {
    const windowStart = new Date(targetInstant.getTime() - 5 * 60_000);
    const windowEnd = new Date(targetInstant.getTime() + 18 * 60 * 60_000);
    const prevDate = addCalendarDays(effectiveDate, -1);
    const nextDate = addCalendarDays(effectiveDate, 1);

    const res = await db.execute(sql`
      WITH matched AS (
        SELECT DISTINCT ON (sr.rid)
          sr.rid, sr.uid, sr.headcode, sr.service_date, sr.toc_code, sr.route_id,
          sr.origin_tiploc, sr.dest_tiploc,
          sr.scheduled_departure, sr.scheduled_arrival,
          sr.actual_departure, sr.actual_arrival,
          sr.delay_min, sr.is_cancelled, sr.is_part_cancelled,
          sr.cancel_reason_code, sr.late_reason_code,
          sr.carriage_count, sr.train_class, sr.coach_meta,
          sr.live_loading_pct, sr.live_loading_coaches, sr.live_loading_tiploc,
          sr.live_loading_updated_at, sr.status,
          s1.stop_seq AS from_seq,
          s2.stop_seq AS to_seq,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_sched,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_act
        FROM service_stops s1
        INNER JOIN service_stops s2
          ON s2.rid = s1.rid
          AND s2.stop_seq > s1.stop_seq
          AND s2.service_date = s1.service_date
        INNER JOIN service_runs sr ON sr.rid = s1.rid
        WHERE s1.tiploc IN (${fromTiplocSql})
          AND s2.tiploc IN (${toTiplocSql})
          AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
          AND sr.toc_code NOT IN (${excludedTocs})
          AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) >= ${windowStart}
          AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) < ${windowEnd}
        ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
      )
      SELECT *
      FROM matched
      ORDER BY COALESCE(dep_sched, dep_act) ASC NULLS LAST
      LIMIT ${limit}
    `);

    rows = res.rows as Array<Record<string, unknown>>;
  }

  const rids = rows.map((r) => String(r.rid));
  const observedTocs = Array.from(
    new Set(
      rows
        .map((r) => (r.toc_code != null ? String(r.toc_code) : ""))
        .filter(Boolean),
    ),
  );
  const corridorRouteIds = Array.from(
    new Set(
      rows
        .map((r) => (r.route_id != null ? Number(r.route_id) : null))
        .filter((v): v is number => v != null && Number.isFinite(v)),
    ),
  );

  const [stopsMap, dayPeakSummary, baselines, adjacentServices] = await Promise.all([
    fetchStopsMapForRids(rids),
    blockMeta
      ? getCorridorDayPeakSummary({
          fromCode,
          toCode,
          serviceDate: blockMeta.resultDate,
          extraRouteIds: corridorRouteIds,
          observedTocs,
        }).catch(() => null)
      : Promise.resolve(null),
    getShortFormedBaselines(todayUk).catch(
      () => new Map<string, { usualCarriages: number; carriageSamples: number }>(),
    ),
    rows.length === 0
      ? (async () => {
          const refMs = targetInstant.getTime();
          const lastCutoffStart = new Date(
            (blockMeta?.windowStartMs ?? refMs) - 6 * 60 * 60_000,
          );
          const lastCutoffEnd = new Date(blockMeta?.windowStartMs ?? refMs);
          const nextCutoffStart = new Date(blockMeta?.windowEndMs ?? refMs);
          const nextCutoffEnd = new Date(refMs + 24 * 60 * 60_000);
          const prevDate = addCalendarDays(effectiveDate, -1);
          const nextDate = addCalendarDays(effectiveDate, 1);
          const includeLast = isBlockMode || effectiveDate === todayUk;

          const [lastRes, nextRes] = await Promise.all([
            includeLast
              ? db.execute(sql`
                  SELECT COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) AS dep_time
                  FROM service_stops s1
                  INNER JOIN service_stops s2
                    ON s2.rid = s1.rid
                    AND s2.stop_seq > s1.stop_seq
                    AND s2.service_date = s1.service_date
                  INNER JOIN service_runs sr ON sr.rid = s1.rid
                  WHERE s1.tiploc IN (${fromTiplocSql})
                    AND s2.tiploc IN (${toTiplocSql})
                    AND s1.service_date IN (${prevDate}, ${effectiveDate})
                    AND sr.toc_code NOT IN (${excludedTocs})
                    AND NOT sr.is_cancelled
                    AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) >= ${lastCutoffStart}
                    AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) < ${lastCutoffEnd}
                  ORDER BY dep_time DESC
                  LIMIT 1
                `)
              : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
            db.execute(sql`
              SELECT COALESCE(s1.scheduled_dep, s1.scheduled_arr, s1.actual_dep, s1.actual_arr) AS dep_time
              FROM service_stops s1
              INNER JOIN service_stops s2
                ON s2.rid = s1.rid
                AND s2.stop_seq > s1.stop_seq
                AND s2.service_date = s1.service_date
              INNER JOIN service_runs sr ON sr.rid = s1.rid
              WHERE s1.tiploc IN (${fromTiplocSql})
                AND s2.tiploc IN (${toTiplocSql})
                AND s1.service_date IN (${effectiveDate}, ${nextDate})
                AND sr.toc_code NOT IN (${excludedTocs})
                AND NOT sr.is_cancelled
                AND COALESCE(s1.scheduled_dep, s1.scheduled_arr, s1.actual_dep, s1.actual_arr) >= ${nextCutoffStart}
                AND COALESCE(s1.scheduled_dep, s1.scheduled_arr, s1.actual_dep, s1.actual_arr) < ${nextCutoffEnd}
              ORDER BY dep_time ASC
              LIMIT 1
            `),
          ]);

          const lastRow = (lastRes.rows as Array<Record<string, unknown>>)[0];
          const nextRow = (nextRes.rows as Array<Record<string, unknown>>)[0];
          const lastDepartedIso = lastRow ? toIso(lastRow.dep_time) : null;
          const nextDepartureIso = nextRow ? toIso(nextRow.dep_time) : null;
          if (!lastDepartedIso && !nextDepartureIso) return null;
          return {
            lastDepartedIso,
            nextDepartureIso,
            nextDepartureDate: nextDepartureIso ? formatUkDate(nextDepartureIso) : null,
            nextDepartureHm: nextDepartureIso ? formatUkHm(nextDepartureIso) : null,
          };
        })().catch(() => null)
      : Promise.resolve(null),
  ]);

  const fromInfo = {
    code: fromCode,
    name: fromResolved.name,
    crs: fromResolved.crs,
  };
  const toInfo = {
    code: toCode,
    name: toResolved.name,
    crs: toResolved.crs,
  };

  const builtEntries = rows.map((row) => {
    const rid = String(row.rid);
    const uid = String(row.uid);
    const rawStops = stopsMap.get(rid) ?? [];
    const fromSeq = row.from_seq != null ? Number(row.from_seq) : null;
    const toSeq = row.to_seq != null ? Number(row.to_seq) : null;
    const fromStop =
      fromSeq != null ? rawStops.find((s) => s.stopSeq === fromSeq) : rawStops[0];
    const depHm = formatUkHm(toIso(row.dep_sched ?? row.dep_act));
    const snapshot = buildSnapshotFromRunAndStops({
      tripKey: savedTripKey({ fromCode, toCode, depTimeHm: depHm, uid }),
      uid,
      depTimeHm: depHm,
      fromInfo,
      toInfo,
      runRow: row,
      rawStops,
      fromSeq,
      toSeq,
      includeStops: false,
      now,
    });
    return {
      snapshot,
      row,
      boardTiploc:
        fromStop?.tiploc ??
        rawStops[0]?.tiploc ??
        (row.origin_tiploc ? String(row.origin_tiploc) : null),
    };
  });

  const histTargets: HistoricalLookupTarget[] = [];
  for (const { snapshot, row, boardTiploc } of builtEntries) {
    if (
      !boardTiploc ||
      (snapshot.status !== "scheduled" &&
        snapshot.status !== "running" &&
        snapshot.status !== "live")
    ) {
      continue;
    }
    const coachMeta = Array.isArray(row.coach_meta)
      ? (row.coach_meta as CoachMetaEntry[])
      : [];
    histTargets.push({
      key: snapshot.rid ?? snapshot.tripKey,
      serviceDate: snapshot.serviceDate,
      slot30m: getUkSlot30m(snapshot.scheduledDeparture, snapshot.depTimeHm),
      routeId: row.route_id != null ? Number(row.route_id) : null,
      uid: snapshot.uid,
      tocCode: snapshot.tocCode,
      tiploc: boardTiploc,
      preferredCoachCount: snapshot.carriageCount,
      coachMeta,
      corridorRouteIds,
    });
  }

  const histMap =
    histTargets.length > 0
      ? await resolveHistoricalCrowdingBatch(histTargets)
      : new Map();

  const trips = builtEntries.map(({ snapshot }) => {
    const est = histMap.get(snapshot.rid ?? snapshot.tripKey);
    const usualCarriages = baselines.get(snapshot.uid)?.usualCarriages ?? null;
    if (!est && usualCarriages == null) return snapshot;
    const enriched: Omit<LiveTripSnapshot, "versionHash"> = {
      ...snapshot,
      ...(usualCarriages != null ? { usualCarriages } : {}),
      ...(est
        ? {
            historicalCoaches: est.coaches,
            historicalWholeTrainPct: est.wholeTrainPct,
          }
        : {}),
    };
    return {
      ...enriched,
      versionHash: computeLiveSnapshotHash(enriched),
    };
  });

  if (blockMeta) {
    const startDt = new Date(blockMeta.windowStartMs);
    const endDt = new Date(blockMeta.windowEndMs);
    return {
      from: {
        code: fromCode,
        tiploc: fromResolved.tiploc,
        name: fromResolved.name,
        crs: fromResolved.crs,
      },
      to: {
        code: toCode,
        tiploc: toResolved.tiploc,
        name: toResolved.name,
        crs: toResolved.crs,
      },
      date: blockMeta.resultDate,
      todayUk,
      atTime: blockMeta.resultAtTime,
      nowIso: now.toISOString(),
      targetIso: blockMeta.targetIso,
      isNowMode: blockMeta.isNowMode,
      trips,
      hash: computeBatchHash(trips),
      windowMode: "block",
      blockAnchor,
      windowStartIso: startDt.toISOString(),
      windowEndIso: endDt.toISOString(),
      windowStartDate: formatUkDate(startDt),
      windowStartHm: formatUkHm(startDt),
      windowEndDate: formatUkDate(endDt),
      windowEndHm: formatUkHm(endDt),
      windowDurationMin: blockMeta.durationMin,
      dayPeakSummary,
      adjacentServices,
    };
  }

  const isNowMode =
    effectiveDate === todayUk &&
    Math.abs(targetInstant.getTime() - now.getTime()) < 20 * 60_000;

  return {
    from: {
      code: fromCode,
      tiploc: fromResolved.tiploc,
      name: fromResolved.name,
      crs: fromResolved.crs,
    },
    to: {
      code: toCode,
      tiploc: toResolved.tiploc,
      name: toResolved.name,
      crs: toResolved.crs,
    },
    date: effectiveDate,
    todayUk,
    atTime: effectiveAtTime,
    nowIso: now.toISOString(),
    isNowMode,
    trips,
    hash: computeBatchHash(trips),
    adjacentServices,
  };
}
