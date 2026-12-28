import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { CoachMetaEntry } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { parseDarwinTime } from "@/lib/feeds/darwin-parser";
import {
  getCityTiplocs,
  getSiteCityById,
  parseSiteCityId,
} from "@/lib/rail/cities";
import {
  addCalendarDays,
  getTodayUkDateStr,
  isExcludedToc,
  resolveOperator,
} from "@/lib/rail/operators";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
  slugifyStation,
} from "@/lib/rail/stations";
import { resolveTflMapping } from "@/lib/rail/tfl-naptan-map";
import type { HubOperatorSnapshotRow } from "./stats-builder";
import { sqlExcludedTocs } from "./leaderboards";

export type CrowdingTier =
  | "live_coaches"
  | "typical_coaches"
  | "live_train"
  | "typical_train"
  | "station_fallback"
  | "formation_only";

export interface CoachCrowdingPoint {
  coachNumber: string;
  loadingPct: number;
  typicalPct?: number | null;
  coachClass?: string | null;
  toiletType?: string | null;
  toiletStatus?: string | null;
}

export interface SegmentStopCrowding {
  stopSeq: number;
  tiploc: string;
  crs: string | null;
  stationName: string;
  scheduledTime: string | null;
  actualTime: string | null;
  isCancelled: boolean;
  loadingPct: number | null;
  typicalPct: number | null;
  coaches: Array<{ coachNumber: string; loadingPct: number }>;
  typicalCoaches: Array<{ coachNumber: string; loadingPct: number }>;
  isTrainOrigin: boolean;
  isTrainDest: boolean;
  isOrigin: boolean;
  isDest: boolean;
  isLatestLive: boolean;
  inUserSegment: boolean;
}

export interface StationCrowdingSnapshot {
  code: string;
  name: string;
  livePct: number | null;
  liveUpdatedLabel: string | null;
  liveSource?: "tfl_live" | "darwin_live" | null;
  typicalNowPct: number | null;
  atTrainTimePct: number | null;
  atTrainTimeLabel: string | null;
  atTrainMinuteOfDay: number | null;
  stepMinutes: 15 | 30 | 60;
  amPeakBand: string | null;
  pmPeakBand: string | null;
  source:
    | "tfl_live"
    | "darwin_live"
    | "tfl_numbat"
    | "tfl_baseline"
    | "rdm_rollups"
    | "darwin_stops"
    | null;
  hourlyCurve: Array<{ hour: number; label: string; pct: number }>;
  quarterHourCurve: Array<{
    slot15m: number;
    minuteOfDay: number;
    label: string;
    pct: number;
  }>;
}

export type StationProfileSource =
  | "tfl_numbat"
  | "tfl_baseline"
  | "rdm_rollups"
  | "darwin_stops"
  | null;

export function pickPreferredStationProfileSource({
  hasNumbat,
  hasTflBaseline,
  tflBaselineMaxPct,
  hasRdmRollups,
  hasDarwinStops,
}: {
  hasNumbat: boolean;
  hasTflBaseline: boolean;
  tflBaselineMaxPct: number;
  hasRdmRollups: boolean;
  hasDarwinStops: boolean;
}): StationProfileSource {
  if (hasNumbat) return "tfl_numbat";
  if (hasTflBaseline) {
    if (tflBaselineMaxPct < 25 && hasRdmRollups) {
      return "rdm_rollups";
    }
    return "tfl_baseline";
  }
  if (hasRdmRollups) return "rdm_rollups";
  if (hasDarwinStops) return "darwin_stops";
  return null;
}

export interface StationCrowdingDetailResult {
  station: { code: string; name: string; crs: string | null };
  filters: {
    dow: string; // all | weekday | weekend | 0..6
    timeBand: string; // all | am_peak | midday | pm_peak | evening
    month: string; // all | YYYY-MM
  };
  livePct: number | null;
  liveUpdatedLabel: string | null;
  liveSource?: "tfl_live" | "darwin_live" | null;
  source:
    | "tfl_numbat"
    | "tfl_baseline"
    | "rdm_rollups"
    | "darwin_stops"
    | null;
  stepMinutes: 15 | 30 | 60;
  availableMonths: string[];
  overallAvgPct: number | null;
  byTimeOfDay: Array<{
    slot: number;
    minuteOfDay: number;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
  byDayOfWeek: Array<{
    dow: number;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
  byMonth: Array<{
    yearMonth: string;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
  todayDow: number;
  byDayTimeCurves: Array<{
    dow: number;
    label: string;
    points: Array<{
      slot: number;
      minuteOfDay: number;
      label: string;
      avgPct: number;
    }>;
  }>;
}

export interface ServiceLiveNowSnapshot {
  pct: number;
  coaches: CoachCrowdingPoint[];
  stationName: string;
  tiploc: string | null;
  agoMin: number | null;
  isAtOrigin: boolean;
  deltaVsUsual: number | null;
}

export interface ServiceExpectedAtBoardSnapshot {
  pct: number;
  coaches: CoachCrowdingPoint[];
  stationName: string;
  isLiveAdjusted: boolean;
  adjustmentPct: number | null;
}

export interface ServicePeakOnTripSnapshot {
  pct: number;
  stationName: string;
  coaches: CoachCrowdingPoint[];
  isLive: boolean;
  isLiveAdjusted: boolean;
}

export interface CorridorServiceCrowding {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  trainClass: string | null;
  carriageCount: number | null;
  totalSeats: number | null;
  isShortFormed: boolean;
  usualCarriages: number | null;
  scheduledDeparture: string | null;
  actualDeparture: string | null;
  scheduledArrival: string | null;
  actualArrival: string | null;
  depPlatform: string | null;
  depDelayMin: number | null;
  isCancelled: boolean;
  status: string;
  trainOriginName: string;
  trainDestName: string;
  crowdingTier: CrowdingTier;
  overallPct: number | null;
  typicalOverallPct: number | null;
  weighedAtName: string | null;
  weighedAtAgoMin: number | null;
  coaches: CoachCrowdingPoint[];
  segmentStops: SegmentStopCrowding[];
  liveNow?: ServiceLiveNowSnapshot | null;
  expectedAtBoard?: ServiceExpectedAtBoardSnapshot | null;
  peakOnTrip?: ServicePeakOnTripSnapshot | null;
}

export interface StationLiveCrowdingResult {
  station: { code: string; tiploc: string; name: string; crs: string | null };
  date: string;
  todayUk: string;
  atTime: string;
  nowIso: string;
  stationCrowding: StationCrowdingSnapshot;
  services: CorridorServiceCrowding[];
  latestLiveService?: CorridorServiceCrowding | null;
  hasPerCarriageTelemetry: boolean;
  hasTrainTelemetry: boolean;
}

export interface RollupSlotRow {
  toc_code: string;
  slot_30m: number | string;
  dow?: number | string | null;
  route_id?: number | string | null;
  coach_count?: number | string | null;
  samples?: number | string | null;
  sample_count?: number | string | null;
  sum_pct?: number | string | null;
  coach_labels?: unknown;
  coach_sum_pct?: unknown;
  coach_sample_cnt?: unknown;
}

export interface RollupSlotProfile {
  avgPct: number;
  labels: string[] | null;
  coachAvg: number[] | null;
}

export function aggregateRollupSlotMap(
  rows: RollupSlotRow[],
  preferredDow?: number,
): Map<string, RollupSlotProfile> {
  const byKey = new Map<string, RollupSlotRow[]>();
  for (const r of rows) {
    const samples = Number(r.samples ?? r.sample_count ?? 0);
    if (!Number.isFinite(samples) || samples <= 0) continue;
    const key = `${r.toc_code}|${r.slot_30m}`;
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }

  const computeFromGroup = (group: RollupSlotRow[]) => {
    let totalSamples = 0;
    let totalSum = 0;
    const byCoachCount = new Map<
      number,
      { samples: number; labels: string[] | null; sums: number[]; cnts: number[] }
    >();

    for (const r of group) {
      const samples = Number(r.samples ?? r.sample_count ?? 0);
      const sumPct = Number(r.sum_pct ?? 0);
      totalSamples += samples;
      totalSum += sumPct;

      const cc = Number(r.coach_count ?? 0);
      const cSums = parsePgIntArray(r.coach_sum_pct);
      const cCnts = parsePgIntArray(r.coach_sample_cnt);
      const cLabels = parsePgTextArray(r.coach_labels);
      if (
        cc > 0 &&
        cSums &&
        cCnts &&
        cSums.length === cc &&
        cCnts.length === cc &&
        cCnts.some((c) => c > 0)
      ) {
        let entry = byCoachCount.get(cc);
        if (!entry) {
          entry = {
            samples: 0,
            labels: cLabels && cLabels.length === cc ? cLabels : null,
            sums: new Array<number>(cc).fill(0),
            cnts: new Array<number>(cc).fill(0),
          };
          byCoachCount.set(cc, entry);
        }
        entry.samples += samples;
        if (!entry.labels && cLabels && cLabels.length === cc) {
          entry.labels = cLabels;
        }
        for (let i = 0; i < cc; i++) {
          entry.sums[i] += cSums[i] ?? 0;
          entry.cnts[i] += cCnts[i] ?? 0;
        }
      }
    }

    if (totalSamples <= 0) return null;

    let bestCoachEntry: {
      samples: number;
      labels: string[] | null;
      sums: number[];
      cnts: number[];
    } | null = null;
    for (const entry of byCoachCount.values()) {
      if (!bestCoachEntry || entry.samples > bestCoachEntry.samples) {
        bestCoachEntry = entry;
      }
    }

    const coachAvg = bestCoachEntry
      ? bestCoachEntry.sums.map((s, idx) =>
          bestCoachEntry.cnts[idx] > 0 ? Math.round(s / bestCoachEntry.cnts[idx]) : 0,
        )
      : null;

    return {
      avgPct: Math.round(totalSum / totalSamples),
      labels: bestCoachEntry?.labels ?? null,
      coachAvg,
    };
  };

  const result = new Map<string, RollupSlotProfile>();
  for (const [key, group] of byKey.entries()) {
    const exactRows =
      preferredDow != null
        ? group.filter((r) => r.dow != null && Number(r.dow) === preferredDow)
        : [];
    const primary = exactRows.length > 0 ? computeFromGroup(exactRows) : null;
    const fallback = computeFromGroup(group);
    const chosen = primary ?? fallback;
    if (!chosen) continue;
    // If exact day has whole-train only while dowGroup has per-carriage data, preserve coachAvg
    if (primary && !primary.coachAvg && fallback?.coachAvg) {
      result.set(key, {
        avgPct: primary.avgPct,
        labels: fallback.labels,
        coachAvg: fallback.coachAvg,
      });
    } else {
      result.set(key, chosen);
    }
  }

  return result;
}

export interface CorridorLiveCrowdingResult {
  from: { code: string; tiploc: string; name: string; crs: string | null };
  to: { code: string; tiploc: string; name: string; crs: string | null };
  date: string;
  todayUk: string;
  atTime: string;
  nowIso: string;
  corridorSlug: string;
  routeSlug: string | null;
  originStation: StationCrowdingSnapshot;
  destStation: StationCrowdingSnapshot;
  services: CorridorServiceCrowding[];
  latestLiveService?: CorridorServiceCrowding | null;
  hasPerCarriageTelemetry: boolean;
  hasTrainTelemetry: boolean;
}

export interface CorridorTripAggregateRow {
  uid: string;
  depTimeHm: string;
  tocCode: string;
  operatorShortName: string;
  avgPct: number;
  p90Pct: number | null;
  sampleCount: number;
  latestRid: string | null;
}

export interface CorridorHistoryResult {
  from: { code: string; name: string; crs: string | null };
  to: { code: string; name: string; crs: string | null };
  filters: {
    dow: string; // all | weekday | 0..6
    timeBand: string; // all | am_peak | midday | pm_peak | evening
    month: string; // all | YYYY-MM
  };
  availableMonths: string[];
  totalSamples: number;
  overallAvgPct: number | null;
  busyRatePct?: number | null;
  shortFormRatePct: number | null;
  carriages: Array<{
    coachNumber: string;
    avgPct: number;
    busyRatePct: number;
    sampleCount: number;
  }>;
  byTimeOfDay: Array<{
    slot30m: number;
    label: string;
    avgPct: number;
    busyRatePct?: number;
    busiestCoachPct: number | null;
    quietestCoachPct: number | null;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  byDayOfWeek: Array<{
    dow: number;
    label: string;
    avgPct: number;
    busyRatePct?: number;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  byMonth: Array<{
    yearMonth: string;
    label: string;
    avgPct: number;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  byStation: Array<{
    stopSeq: number;
    tiploc: string;
    crs: string | null;
    stationName: string;
    avgPct: number;
    sampleCount: number;
    isOrigin: boolean;
    isDest: boolean;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  trips?: CorridorTripAggregateRow[];
  headline?: CorridorHistoryHeadline | null;
  originStation: StationCrowdingSnapshot;
  destStation: StationCrowdingSnapshot;
}

export interface CorridorHistoryHeadline {
  busiestSlotLabel: string;
  busiestPct: number;
  quietestSlotLabel?: string | null;
  quietestPct?: number | null;
  busiestDay?: { label: string; avgPct: number } | null;
  quietestDay?: { label: string; avgPct: number } | null;
  commuteShift: {
    shiftLabel: string;
    altLabel: string;
    altPct: number;
    deltaPct: number;
  } | null;
  quietestCoach: { coachNumber: string; avgPct: number } | null;
  busiestCoach: { coachNumber: string; avgPct: number } | null;
  busiestStop: { stationName: string; avgPct: number } | null;
  biggestDrop: { fromName: string; toName: string; deltaPct: number } | null;
}

function clampPct(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

/**
 * Projects expected crowding at the boarding station (and peak along the user's
 * trip) by adjusting historical stop-level baselines with any fresh upstream live
 * deviation. Kept pure so unit tests can assert boundary behavior directly.
 */
export function computeLiveAdjustedBoarding({
  originName,
  isCancelled,
  crowdingTier,
  overallPct,
  typicalOverallPct,
  weighedAtName,
  weighedAtAgoMin,
  liveCoaches,
  hasFromDirectLoad,
  liveTiploc,
  typicalLabels,
  typicalCoaches,
  coachMetaMap,
  segmentStops,
}: {
  originName: string;
  isCancelled: boolean;
  crowdingTier: CrowdingTier;
  overallPct: number | null;
  typicalOverallPct: number | null;
  weighedAtName: string | null;
  weighedAtAgoMin: number | null;
  liveCoaches: CoachCrowdingPoint[];
  hasFromDirectLoad: boolean;
  liveTiploc: string | null;
  typicalLabels: string[] | null;
  typicalCoaches: number[] | null;
  coachMetaMap: Map<string, CoachMetaEntry>;
  segmentStops: SegmentStopCrowding[];
}): {
  liveNow: ServiceLiveNowSnapshot | null;
  expectedAtBoard: ServiceExpectedAtBoardSnapshot | null;
  peakOnTrip: ServicePeakOnTripSnapshot | null;
} {
  if (isCancelled) {
    return { liveNow: null, expectedAtBoard: null, peakOnTrip: null };
  }

  const boardStop = segmentStops.find((s) => s.isOrigin) ?? null;
  const latestLiveStop =
    segmentStops.find((s) => s.isLatestLive) ??
    segmentStops.filter((s) => s.loadingPct != null).at(-1) ??
    null;

  const hasLiveSignal =
    crowdingTier === "live_coaches" || crowdingTier === "live_train";

  let liveNow: ServiceLiveNowSnapshot | null = null;
  if (hasLiveSignal && overallPct != null) {
    const isAtOrigin = Boolean(
      hasFromDirectLoad ||
        (latestLiveStop && latestLiveStop.isOrigin) ||
        (weighedAtName && weighedAtName === originName),
    );
    const liveStopPct = latestLiveStop?.loadingPct ?? overallPct;
    const liveStopUsual = latestLiveStop?.typicalPct ?? null;
    const deltaVsUsual =
      liveStopUsual != null ? liveStopPct - liveStopUsual : null;

    liveNow = {
      pct: overallPct,
      coaches: liveCoaches,
      stationName: weighedAtName ?? latestLiveStop?.stationName ?? originName,
      tiploc: liveTiploc ?? latestLiveStop?.tiploc ?? null,
      agoMin: weighedAtAgoMin,
      isAtOrigin,
      deltaVsUsual,
    };
  }

  const toCoachPoints = (
    raw: Array<{ coachNumber: string; loadingPct: number }> | null | undefined,
    adjDelta: number,
  ): CoachCrowdingPoint[] => {
    if (!raw || raw.length === 0) return [];
    return raw.map((c) => {
      const meta = coachMetaMap.get(c.coachNumber.toUpperCase());
      return {
        coachNumber: c.coachNumber,
        loadingPct: clampPct(c.loadingPct + adjDelta),
        typicalPct: c.loadingPct,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
  };

  const fallbackTypicalCoachPoints: CoachCrowdingPoint[] =
    typicalCoaches && typicalCoaches.length > 0
      ? typicalCoaches.map((pct, i) => {
          const label = typicalLabels?.[i] ?? String(i + 1);
          const meta = coachMetaMap.get(label.toUpperCase());
          return {
            coachNumber: label,
            loadingPct: pct,
            typicalPct: pct,
            coachClass: meta?.coachClass ?? null,
            toiletType: meta?.toiletType ?? null,
            toiletStatus: meta?.toiletStatus ?? null,
          };
        })
      : [];

  const boardBasePct = boardStop?.typicalPct ?? typicalOverallPct;
  const boardBaseCoaches =
    boardStop && boardStop.typicalCoaches.length > 0
      ? toCoachPoints(boardStop.typicalCoaches, 0)
      : fallbackTypicalCoachPoints;

  const canLiveAdjust =
    liveNow != null && !liveNow.isAtOrigin && liveNow.deltaVsUsual != null;
  const adj = canLiveAdjust ? Math.round((liveNow!.deltaVsUsual ?? 0) * 0.75) : 0;

  let expectedAtBoard: ServiceExpectedAtBoardSnapshot | null = null;
  if (boardBasePct != null || boardBaseCoaches.length > 0) {
    const baseNum =
      boardBasePct ??
      Math.round(
        boardBaseCoaches.reduce((a, c) => a + c.loadingPct, 0) /
          boardBaseCoaches.length,
      );
    expectedAtBoard = {
      pct: clampPct(baseNum + adj),
      coaches: toCoachPoints(boardBaseCoaches, adj),
      stationName: boardStop?.stationName ?? originName,
      isLiveAdjusted: canLiveAdjust && adj !== 0,
      adjustmentPct: canLiveAdjust && adj !== 0 ? adj : null,
    };
  }

  let peakOnTrip: ServicePeakOnTripSnapshot | null = null;
  const seg = segmentStops.filter((s) => s.inUserSegment && !s.isCancelled);
  for (const s of seg) {
    const useLive = s.loadingPct != null;
    const rawPct = useLive ? s.loadingPct : s.typicalPct;
    if (rawPct == null) continue;
    const useAdj = !useLive && canLiveAdjust && adj !== 0;
    const effectivePct = clampPct(rawPct + (useAdj ? adj : 0));
    if (!peakOnTrip || effectivePct > peakOnTrip.pct) {
      const stopCoaches = useLive
        ? s.coaches
        : toCoachPoints(s.typicalCoaches, useAdj ? adj : 0);
      peakOnTrip = {
        pct: effectivePct,
        stationName: s.stationName,
        coaches: stopCoaches,
        isLive: useLive,
        isLiveAdjusted: useAdj,
      };
    }
  }

  return { liveNow, expectedAtBoard, peakOnTrip };
}

/**
 * Extracts concise answer-first headline insights for a corridor history view.
 */
export function computeHistoryHeadline({
  byTimeOfDay,
  carriages,
  byStation,
}: {
  byTimeOfDay: Array<{ slot30m: number; label: string; avgPct: number }>;
  carriages: Array<{ coachNumber: string; avgPct: number }>;
  byStation: Array<{ stationName: string; avgPct: number }>;
}): CorridorHistoryHeadline | null {
  if (byTimeOfDay.length === 0 && carriages.length === 0 && byStation.length === 0) {
    return null;
  }

  let peakIdx = 0;
  for (let i = 1; i < byTimeOfDay.length; i++) {
    if (byTimeOfDay[i].avgPct > byTimeOfDay[peakIdx].avgPct) peakIdx = i;
  }
  const peakSlot = byTimeOfDay[peakIdx] ?? null;

  let commuteShift: CorridorHistoryHeadline["commuteShift"] = null;
  if (peakSlot) {
    const candidates: Array<{
      shiftLabel: string;
      altLabel: string;
      altPct: number;
      deltaPct: number;
    }> = [];
    const earlier = byTimeOfDay[peakIdx - 1];
    if (earlier && peakSlot.slot30m - earlier.slot30m <= 2) {
      const delta = earlier.avgPct - peakSlot.avgPct;
      if (delta <= -5) {
        candidates.push({
          shiftLabel: `${(peakSlot.slot30m - earlier.slot30m) * 30}m earlier`,
          altLabel: earlier.label,
          altPct: earlier.avgPct,
          deltaPct: delta,
        });
      }
    }
    const later = byTimeOfDay[peakIdx + 1];
    if (later && later.slot30m - peakSlot.slot30m <= 2) {
      const delta = later.avgPct - peakSlot.avgPct;
      if (delta <= -5) {
        candidates.push({
          shiftLabel: `${(later.slot30m - peakSlot.slot30m) * 30}m later`,
          altLabel: later.label,
          altPct: later.avgPct,
          deltaPct: delta,
        });
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a.deltaPct - b.deltaPct);
      commuteShift = candidates[0];
    }
  }

  const sortedCoaches = [...carriages].sort((a, b) => a.avgPct - b.avgPct);
  const quietestCoach = sortedCoaches[0] ?? null;
  const busiestCoach = sortedCoaches.at(-1) ?? null;

  let busiestStop: { stationName: string; avgPct: number } | null = null;
  let biggestDrop: CorridorHistoryHeadline["biggestDrop"] = null;
  for (let i = 0; i < byStation.length; i++) {
    const cur = byStation[i];
    if (!busiestStop || cur.avgPct > busiestStop.avgPct) {
      busiestStop = { stationName: cur.stationName, avgPct: cur.avgPct };
    }
    if (i > 0) {
      const prev = byStation[i - 1];
      const delta = cur.avgPct - prev.avgPct;
      if (delta <= -5 && (!biggestDrop || delta < biggestDrop.deltaPct)) {
        biggestDrop = {
          fromName: prev.stationName,
          toName: cur.stationName,
          deltaPct: delta,
        };
      }
    }
  }

  return {
    busiestSlotLabel: peakSlot?.label ?? "-",
    busiestPct: peakSlot?.avgPct ?? 0,
    commuteShift,
    quietestCoach: quietestCoach
      ? { coachNumber: quietestCoach.coachNumber, avgPct: quietestCoach.avgPct }
      : null,
    busiestCoach: busiestCoach
      ? { coachNumber: busiestCoach.coachNumber, avgPct: busiestCoach.avgPct }
      : null,
    busiestStop,
    biggestDrop,
  };
}

export interface ShowcaseCorridor {
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  slug: string;
  tagline: string;
}

export const SHOWCASE_CORRIDORS: ShowcaseCorridor[] = [
  {
    fromCode: "STL",
    fromName: "Southall",
    toCode: "LST",
    toName: "London Liverpool Street",
    slug: "southall-to-london-liverpool-street",
    tagline: "Elizabeth line · 9-carriage load sensors",
  },
  {
    fromCode: "LBG",
    fromName: "London Bridge",
    toCode: "CHX",
    toName: "London Charing Cross",
    slug: "london-bridge-to-london-charing-cross",
    tagline: "Southeastern · Per-carriage telemetry",
  },
  {
    fromCode: "PAD",
    fromName: "London Paddington",
    toCode: "LST",
    toName: "London Liverpool Street",
    slug: "london-paddington-to-london-liverpool-street",
    tagline: "Elizabeth line · Cross-London core",
  },
  {
    fromCode: "ECR",
    fromName: "East Croydon",
    toCode: "LBG",
    toName: "London Bridge",
    slug: "east-croydon-to-london-bridge",
    tagline: "Southern & Thameslink · Train loading",
  },
];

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

function getUkNowHm(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

function getUkSlotInfo(dt: Date): {
  dow: number;
  dowGroup: "weekday" | "sat" | "sun";
  slot30m: number;
  slot15m: number;
  minuteOfDay: number;
  hmLabel: string;
} {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dt)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const dow = map[parts.weekday ?? "Mon"] ?? 0;
  const hh = Number(parts.hour === "24" ? "0" : parts.hour ?? "0");
  const mm = Number(parts.minute ?? "0");
  return {
    dow,
    dowGroup: dow === 5 ? "sat" : dow === 6 ? "sun" : "weekday",
    slot30m: hh * 2 + (mm >= 30 ? 1 : 0),
    slot15m: hh * 4 + Math.floor(mm / 15),
    minuteOfDay: hh * 60 + mm,
    hmLabel: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
  };
}

export function buildCorridorSlug(fromName: string, toName: string): string {
  return `${slugifyStation(fromName)}-to-${slugifyStation(toName)}`;
}

export function resolveCorridorFromSlug(slug: string): {
  from: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
  to: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
} | null {
  const clean = decodeURIComponent(slug).trim().toLowerCase();
  const idx = clean.indexOf("-to-");
  if (idx <= 0) return null;
  const left = clean.slice(0, idx).replace(/-/g, " ");
  const right = clean.slice(idx + 4).replace(/-/g, " ");
  const from = resolveStationFromQuery(left);
  const to = resolveStationFromQuery(right);
  if (!from || !to) return null;
  if ((from.crs ?? from.tiploc) === (to.crs ?? to.tiploc)) return null;
  return { from, to };
}

async function fetchRecentDarwinStationLive(
  tiplocs: string[],
  now: Date,
): Promise<{ pct: number; updatedLabel: string } | null> {
  if (tiplocs.length === 0) return null;
  const tplSql = sql.join(
    tiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const todayUk = getTodayUkDateStr(now);
  const prevDate = addCalendarDays(todayUk, -1);
  const since = new Date(now.getTime() - 35 * 60_000);
  const until = new Date(now.getTime() + 5 * 60_000);
  const excludedTocs = sqlExcludedTocs();

  const res = await db.execute(sql`
    SELECT
      ROUND(AVG(s.loading_pct))::int AS avg_pct,
      MAX(COALESCE(s.actual_dep, s.actual_arr, s.scheduled_dep, s.scheduled_arr)) AS latest_ts
    FROM service_stops s
    INNER JOIN service_runs sr ON sr.rid = s.rid
    WHERE s.service_date IN (${prevDate}, ${todayUk})
      AND s.tiploc IN (${tplSql})
      AND s.loading_pct IS NOT NULL
      AND NOT s.is_cancelled
      AND NOT sr.is_cancelled
      AND sr.toc_code NOT IN (${excludedTocs})
      AND COALESCE(s.actual_dep, s.actual_arr, s.scheduled_dep, s.scheduled_arr) >= ${since}
      AND COALESCE(s.actual_dep, s.actual_arr, s.scheduled_dep, s.scheduled_arr) <= ${until}
  `);

  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row || row.avg_pct == null) return null;
  const pct = Number(row.avg_pct);
  if (!Number.isFinite(pct)) return null;
  const latestTs = row.latest_ts ? new Date(String(row.latest_ts)) : now;
  const updatedLabel = Number.isNaN(latestTs.getTime())
    ? getUkNowHm(now)
    : getUkSlotInfo(latestTs).hmLabel;
  return { pct: Math.max(0, Math.min(100, pct)), updatedLabel };
}

export async function getStationCrowdingSummary(
  codeOrTiploc: string,
  targetInstant: Date = new Date(),
  options: { isNowMode?: boolean } = {},
): Promise<StationCrowdingSnapshot> {
  const st = resolveStationFromQuery(codeOrTiploc) ?? resolveStation(codeOrTiploc);
  const code = st.crs ?? st.tiploc;
  const tiplocs = getTiplocsForStationCode(code);
  const tflMap = resolveTflMapping(code) ?? resolveTflMapping(st.tiploc);
  const allTiplocs = Array.from(
    new Set([...tiplocs, ...(tflMap?.tiplocs ?? [])]),
  );

  const tplSql = sql.join(
    allTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );

  const realNow = new Date();
  const isNowMode = options.isNowMode ?? true;
  const { dow, dowGroup, slot15m, slot30m, minuteOfDay, hmLabel } =
    getUkSlotInfo(targetInstant);
  const dayNames = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const numbatDow =
    dow === 4
      ? "fri"
      : dow === 5
        ? "sat"
        : dow === 6
          ? "sun"
          : dow === 0
            ? "mon"
            : "twt";
  const tflDay = dayNames[dow] ?? "mon";

  const [liveRes, profRes] = await Promise.all([
    db.execute(sql`
      SELECT percentage_of_baseline, time_local, am_peak_band, pm_peak_band, updated_at
      FROM station_live_crowding
      WHERE tiploc IN (${tplSql})
      ORDER BY updated_at DESC
      LIMIT 1
    `),
    db.execute(sql`
      SELECT source, dow_group, slot_15m, sample_count, avg_crowding_pct
      FROM station_crowding_profiles
      WHERE tiploc IN (${tplSql})
        AND avg_crowding_pct IS NOT NULL
        AND (
          (source = 'tfl_numbat' AND dow_group = ${numbatDow})
          OR (source = 'tfl_baseline' AND dow_group = ${tflDay})
          OR (source = 'rdm_rollups' AND dow_group = ${tflDay})
          OR (source = 'darwin_stops' AND dow_group = ${dowGroup})
        )
    `),
  ]);

  const liveRow = liveRes.rows[0] as Record<string, unknown> | undefined;
  const liveUpdatedAt = liveRow?.updated_at
    ? new Date(String(liveRow.updated_at))
    : null;
  const isFreshLive =
    isNowMode &&
    liveUpdatedAt != null &&
    realNow.getTime() - liveUpdatedAt.getTime() < 25 * 60_000;
  const tflLivePct =
    isFreshLive && liveRow?.percentage_of_baseline != null
      ? Number(liveRow.percentage_of_baseline)
      : null;
  const darwinLive =
    isNowMode && tflLivePct == null
      ? await fetchRecentDarwinStationLive(allTiplocs, realNow)
      : null;
  const livePct = tflLivePct ?? darwinLive?.pct ?? null;
  const liveSource: "tfl_live" | "darwin_live" | null =
    tflLivePct != null ? "tfl_live" : darwinLive != null ? "darwin_live" : null;
  const liveUpdatedLabel =
    tflLivePct != null && liveRow?.time_local
      ? String(liveRow.time_local).slice(11, 16)
      : darwinLive?.updatedLabel ?? null;

  // Pick preferred profile source: tfl_numbat > tfl_baseline > rdm_rollups > darwin_stops
  const bySource = new Map<
    string,
    Map<number, { sumWeighted: number; weight: number }>
  >();
  for (const r of profRes.rows as Array<Record<string, unknown>>) {
    const src = String(r.source);
    const s15 = Number(r.slot_15m);
    const pct = Number(r.avg_crowding_pct);
    const w = Math.max(1, Number(r.sample_count ?? 1));
    let slotMap = bySource.get(src);
    if (!slotMap) {
      slotMap = new Map();
      bySource.set(src, slotMap);
    }
    const prev = slotMap.get(s15) ?? { sumWeighted: 0, weight: 0 };
    prev.sumWeighted += pct * w;
    prev.weight += w;
    slotMap.set(s15, prev);
  }

  const tflBaselineMax = (() => {
    const map = bySource.get("tfl_baseline");
    if (!map) return 0;
    let maxVal = 0;
    for (const entry of map.values()) {
      if (entry.weight > 0) {
        maxVal = Math.max(maxVal, entry.sumWeighted / entry.weight);
      }
    }
    return maxVal;
  })();
  const chosenSource = pickPreferredStationProfileSource({
    hasNumbat: bySource.has("tfl_numbat"),
    hasTflBaseline: bySource.has("tfl_baseline"),
    tflBaselineMaxPct: tflBaselineMax,
    hasRdmRollups: bySource.has("rdm_rollups"),
    hasDarwinStops: bySource.has("darwin_stops"),
  });

  const slotMap = chosenSource ? bySource.get(chosenSource)! : new Map();
  const slotPct = (s: number): number | null => {
    const entry = slotMap.get(s);
    if (!entry || entry.weight <= 0) return null;
    return Math.round(entry.sumWeighted / entry.weight);
  };

  const stepMinutes: 15 | 30 | 60 =
    chosenSource === "rdm_rollups" ? 30 : 15;
  const atTrainTimePct =
    stepMinutes === 30 ? slotPct(slot30m * 2) : slotPct(slot15m);

  const hourlyCurve: Array<{ hour: number; label: string; pct: number }> = [];
  for (let h = 5; h <= 23; h++) {
    const vals: number[] = [];
    for (let q = 0; q < 4; q++) {
      const v = slotPct(h * 4 + q);
      if (v != null) vals.push(v);
    }
    if (vals.length > 0) {
      hourlyCurve.push({
        hour: h,
        label: `${String(h).padStart(2, "0")}:00`,
        pct: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      });
    }
  }

  const quarterHourCurve: Array<{
    slot15m: number;
    minuteOfDay: number;
    label: string;
    pct: number;
  }> = [];
  const stepS15 = stepMinutes === 30 ? 2 : 1;
  for (let s15 = 20; s15 <= 95; s15 += stepS15) {
    const pct = slotPct(s15);
    if (pct == null) continue;
    const mOfDay = s15 * 15;
    quarterHourCurve.push({
      slot15m: s15,
      minuteOfDay: mOfDay,
      label: `${String(Math.floor(mOfDay / 60)).padStart(2, "0")}:${String(mOfDay % 60).padStart(2, "0")}`,
      pct,
    });
  }

  return {
    code,
    name: st.name,
    livePct,
    liveUpdatedLabel,
    liveSource,
    typicalNowPct: atTrainTimePct,
    atTrainTimePct,
    atTrainTimeLabel: hmLabel,
    atTrainMinuteOfDay: minuteOfDay,
    stepMinutes,
    amPeakBand: liveRow?.am_peak_band ? String(liveRow.am_peak_band) : null,
    pmPeakBand: liveRow?.pm_peak_band ? String(liveRow.pm_peak_band) : null,
    source:
      liveSource ??
      (chosenSource as StationCrowdingSnapshot["source"]),
    hourlyCurve,
    quarterHourCurve,
  };
}

export async function getCorridorLiveCrowding({
  fromQuery,
  toQuery,
  date,
  atTime,
  limit = 16,
}: {
  fromQuery: string;
  toQuery: string;
  date?: string | null;
  atTime?: string | null;
  limit?: number;
}): Promise<CorridorLiveCrowdingResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;
  if (fromCode.toUpperCase() === toCode.toUpperCase()) return null;

  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const effectiveDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : todayUk;
  const effectiveAtTime =
    atTime && /^\d{2}:\d{2}$/.test(atTime.trim())
      ? atTime.trim()
      : effectiveDate === todayUk
        ? getUkNowHm(now)
        : "07:30";

  const isLiveNow = !date && !atTime;
  const cacheKey = isLiveNow
    ? `corridor:live:${fromCode}:${toCode}:now:${limit}`
    : `corridor:live:${fromCode}:${toCode}:${effectiveDate}:${effectiveAtTime}:${limit}`;
  return cachedQuery(
    cacheKey,
    () =>
      loadCorridorLiveCrowding(
        fromResolved,
        toResolved,
        fromCode,
        toCode,
        effectiveDate,
        todayUk,
        effectiveAtTime,
        limit,
        now,
      ),
    { ttlSec: isLiveNow ? 30 : 60, swrSec: isLiveNow ? 120 : 300 },
  );
}

export function collectMatchedSlotScope(
  rows: Array<Record<string, unknown>>,
  fallbackSlot30m: number,
  fallbackDow: number,
  fallbackDowGroup: "weekday" | "sat" | "sun",
) {
  const slots = new Set<number>();
  const dows = new Set<number>();
  const dowGroups = new Set<"weekday" | "sat" | "sun">();
  let preferredDow: number | null = null;

  for (const r of rows) {
    if (r.dep_scheduled) {
      const info = getUkSlotInfo(new Date(String(r.dep_scheduled)));
      slots.add(info.slot30m);
      dowGroups.add(info.dowGroup);
      if (preferredDow == null) preferredDow = info.dow;
    } else {
      slots.add(fallbackSlot30m);
      dowGroups.add(fallbackDowGroup);
    }
  }

  if (slots.size === 0) slots.add(fallbackSlot30m);
  if (dowGroups.size === 0) dowGroups.add(fallbackDowGroup);

  for (const grp of dowGroups) {
    if (grp === "sat") dows.add(5);
    else if (grp === "sun") dows.add(6);
    else {
      for (let d = 0; d <= 4; d++) dows.add(d);
    }
  }

  const slotList = Array.from(slots);
  const dowList = Array.from(dows);
  const groupList = Array.from(dowGroups);

  return {
    preferredDow: preferredDow ?? fallbackDow,
    slotsSql: sql.join(
      slotList.map((s) => sql`${s}`),
      sql`, `,
    ),
    dowsSql: sql.join(
      dowList.map((d) => sql`${d}`),
      sql`, `,
    ),
    dowGroupsSql: sql.join(
      groupList.map((g) => sql`${g}`),
      sql`, `,
    ),
  };
}

async function enrichStopsForServices({
  rows,
  fromTiplocs,
  fallbackDow,
  fallbackDowGroup,
  fallbackSlot30m,
}: {
  rows: Array<Record<string, unknown>>;
  fromTiplocs: string[];
  fallbackDow: number;
  fallbackDowGroup: "weekday" | "sat" | "sun";
  fallbackSlot30m: number;
}): Promise<Map<string, SegmentStopCrowding[]>> {
  const result = new Map<string, SegmentStopCrowding[]>();
  if (rows.length === 0) return result;

  const rids = Array.from(new Set(rows.map((r) => String(r.rid))));
  const stopsRes = await db.execute(sql`
    SELECT
      rid,
      stop_seq,
      tiploc,
      COALESCE(scheduled_dep, scheduled_arr) AS sched_ts,
      COALESCE(actual_dep, actual_arr) AS act_ts,
      is_cancelled,
      loading_pct,
      coach_labels,
      coach_loadings,
      typical_loading_pct
    FROM service_stops
    WHERE rid IN (${sql.join(rids.map((id) => sql`${id}`), sql`, `)})
    ORDER BY rid, stop_seq ASC
  `);

  const stopsByRid = new Map<string, Array<Record<string, unknown>>>();
  const allStopTiplocs = new Set<string>();
  const allStopSlots = new Set<number>([fallbackSlot30m]);
  const allStopDows = new Set<number>([fallbackDow]);
  const allStopDowGroups = new Set<"weekday" | "sat" | "sun">([fallbackDowGroup]);

  for (const sr of stopsRes.rows as Array<Record<string, unknown>>) {
    const rid = String(sr.rid);
    const list = stopsByRid.get(rid) ?? [];
    list.push(sr);
    stopsByRid.set(rid, list);
    allStopTiplocs.add(String(sr.tiploc));
    if (sr.sched_ts) {
      const info = getUkSlotInfo(new Date(String(sr.sched_ts)));
      allStopSlots.add(info.slot30m);
      allStopDows.add(info.dow);
      allStopDowGroups.add(info.dowGroup);
    }
  }

  for (const d of Array.from(allStopDows)) {
    if (d === 5) allStopDowGroups.add("sat");
    else if (d === 6) allStopDowGroups.add("sun");
    else {
      allStopDowGroups.add("weekday");
      for (let wd = 0; wd <= 4; wd++) allStopDows.add(wd);
    }
  }

  const uids = Array.from(new Set(rows.map((r) => String(r.uid))));
  const routeIds = Array.from(
    new Set(
      rows
        .map((r) => (r.route_id != null ? Number(r.route_id) : null))
        .filter((id): id is number => id != null && Number.isFinite(id)),
    ),
  );
  const stopTiplocList = Array.from(allStopTiplocs);
  const dowList = Array.from(allStopDows);
  const slotList = Array.from(allStopSlots);
  const dowGroupList = Array.from(allStopDowGroups);

  const [stopUidRes, stopRollupRes] = await Promise.all([
    uids.length > 0 && stopTiplocList.length > 0
      ? db.execute(sql`
          SELECT uid, tiploc, dow_group, avg_pct, coach_labels, coach_avg_pct
          FROM crowding_uid_profiles
          WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
            AND tiploc IN (${sql.join(stopTiplocList.map((t) => sql`${t}`), sql`, `)})
            AND dow_group IN (${sql.join(dowGroupList.map((g) => sql`${g}`), sql`, `)})
        `)
      : Promise.resolve({ rows: [] }),
    routeIds.length > 0 && stopTiplocList.length > 0
      ? db.execute(sql`
          SELECT
            route_id,
            tiploc,
            toc_code,
            dow,
            slot_30m,
            coach_count,
            sample_count AS samples,
            sum_pct,
            coach_labels,
            coach_sum_pct,
            coach_sample_cnt
          FROM crowding_slot_profiles
          WHERE route_id IN (${sql.join(routeIds.map((id) => sql`${id}`), sql`, `)})
            AND tiploc IN (${sql.join(stopTiplocList.map((t) => sql`${t}`), sql`, `)})
            AND dow IN (${sql.join(dowList.map((d) => sql`${d}`), sql`, `)})
            AND slot_30m IN (${sql.join(slotList.map((s) => sql`${s}`), sql`, `)})
        `)
      : Promise.resolve({ rows: [] }),
  ]);

  const uidStopMap = new Map<
    string,
    { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null }
  >();
  for (const r of stopUidRes.rows as Array<Record<string, unknown>>) {
    const kExact = `${r.uid}|${r.tiploc}|${r.dow_group}`;
    const kAny = `${r.uid}|${r.tiploc}`;
    const val = {
      avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
      labels: parsePgTextArray(r.coach_labels),
      coachAvg: parsePgIntArray(r.coach_avg_pct),
    };
    uidStopMap.set(kExact, val);
    if (!uidStopMap.has(kAny)) uidStopMap.set(kAny, val);
  }

  const rollupsByRouteTiploc = new Map<string, RollupSlotRow[]>();
  const rollupsByTiploc = new Map<string, RollupSlotRow[]>();
  for (const r of stopRollupRes.rows as unknown as Array<
    RollupSlotRow & { tiploc?: string }
  >) {
    const tpl = String(r.tiploc ?? "");
    const rtKey = `${r.route_id}|${tpl}`;
    const rtList = rollupsByRouteTiploc.get(rtKey) ?? [];
    rtList.push(r);
    rollupsByRouteTiploc.set(rtKey, rtList);

    const tplList = rollupsByTiploc.get(tpl) ?? [];
    tplList.push(r);
    rollupsByTiploc.set(tpl, tplList);
  }

  const aggregatedRouteTiploc = new Map<string, Map<string, RollupSlotProfile>>();
  const aggregatedTiploc = new Map<string, Map<string, RollupSlotProfile>>();
  for (const [k, list] of rollupsByRouteTiploc.entries()) {
    aggregatedRouteTiploc.set(k, aggregateRollupSlotMap(list, fallbackDow));
  }
  for (const [k, list] of rollupsByTiploc.entries()) {
    aggregatedTiploc.set(k, aggregateRollupSlotMap(list, fallbackDow));
  }

  const fromSet = new Set(fromTiplocs);
  for (const row of rows) {
    const rid = String(row.rid);
    const uid = String(row.uid);
    const tocCode = String(row.toc_code ?? "UNK");
    const routeIdStr = row.route_id != null ? String(row.route_id) : null;
    const liveTiploc = row.live_loading_tiploc
      ? String(row.live_loading_tiploc)
      : null;
    const allStops = stopsByRid.get(rid) ?? [];
    const fromSeq =
      row.from_seq != null
        ? Number(row.from_seq)
        : Number(
            allStops.find((s) => fromSet.has(String(s.tiploc)))?.stop_seq ??
              allStops[0]?.stop_seq ??
              0,
          );
    const toSeq = row.to_seq != null ? Number(row.to_seq) : null;

    let latestLiveSeq: number | null = null;
    for (const s of allStops) {
      if (Boolean(s.is_cancelled)) continue;
      const loads = parsePgIntArray(s.coach_loadings);
      const hasLoad =
        s.loading_pct != null || (loads != null && loads.length > 0);
      if (!hasLoad) continue;
      const seq = Number(s.stop_seq);
      if (liveTiploc && String(s.tiploc) === liveTiploc) {
        latestLiveSeq = seq;
      } else if (latestLiveSeq == null || !liveTiploc) {
        latestLiveSeq = seq;
      }
    }
    if (latestLiveSeq == null) {
      for (let i = allStops.length - 1; i >= 0; i--) {
        const s = allStops[i];
        if (Boolean(s.is_cancelled)) continue;
        const loads = parsePgIntArray(s.coach_loadings);
        if (s.loading_pct != null || (loads != null && loads.length > 0)) {
          latestLiveSeq = Number(s.stop_seq);
          break;
        }
      }
    }

    const mapped: SegmentStopCrowding[] = allStops.map((s, idx) => {
      const seq = Number(s.stop_seq);
      const tpl = String(s.tiploc);
      const st = resolveStation(tpl);
      const isCancelled = Boolean(s.is_cancelled);
      const schedDt = s.sched_ts ? new Date(String(s.sched_ts)) : null;
      const actDt = s.act_ts ? new Date(String(s.act_ts)) : null;
      const slotInfo = schedDt ? getUkSlotInfo(schedDt) : null;
      const stopSlot = slotInfo?.slot30m ?? fallbackSlot30m;
      const stopDowGroup = slotInfo?.dowGroup ?? fallbackDowGroup;

      const labels = parsePgTextArray(s.coach_labels);
      const loads = parsePgIntArray(s.coach_loadings);
      const coaches =
        !isCancelled && loads && loads.length > 0
          ? loads.map((pct, cIdx) => ({
              coachNumber: labels?.[cIdx] ?? String(cIdx + 1),
              loadingPct: pct,
            }))
          : [];
      const loadingPct =
        !isCancelled && s.loading_pct != null
          ? Number(s.loading_pct)
          : coaches.length > 0
            ? Math.round(
                coaches.reduce((a, b) => a + b.loadingPct, 0) / coaches.length,
              )
            : null;

      const uidProf =
        uidStopMap.get(`${uid}|${tpl}|${stopDowGroup}`) ??
        uidStopMap.get(`${uid}|${tpl}`) ??
        null;
      const routeProf = routeIdStr
        ? aggregatedRouteTiploc
            .get(`${routeIdStr}|${tpl}`)
            ?.get(`${tocCode}|${stopSlot}`) ?? null
        : null;
      const tplProf =
        aggregatedTiploc.get(tpl)?.get(`${tocCode}|${stopSlot}`) ?? null;

      const typLabels =
        uidProf?.labels ?? routeProf?.labels ?? tplProf?.labels ?? null;
      const typCoachArr =
        uidProf?.coachAvg ?? routeProf?.coachAvg ?? tplProf?.coachAvg ?? null;
      const typicalCoaches =
        typCoachArr && typCoachArr.length > 0
          ? typCoachArr.map((pct, cIdx) => ({
              coachNumber: typLabels?.[cIdx] ?? String(cIdx + 1),
              loadingPct: pct,
            }))
          : [];
      const typicalPct =
        uidProf?.avgPct ??
        routeProf?.avgPct ??
        tplProf?.avgPct ??
        (s.typical_loading_pct != null ? Number(s.typical_loading_pct) : null);

      return {
        stopSeq: seq,
        tiploc: tpl,
        crs: st.crs,
        stationName: st.name,
        scheduledTime: schedDt ? schedDt.toISOString() : null,
        actualTime: actDt ? actDt.toISOString() : null,
        isCancelled,
        loadingPct,
        typicalPct,
        coaches,
        typicalCoaches,
        isTrainOrigin: idx === 0,
        isTrainDest: idx === allStops.length - 1,
        isOrigin: seq === fromSeq,
        isDest: toSeq != null && seq === toSeq,
        isLatestLive: latestLiveSeq != null && seq === latestLiveSeq,
        inUserSegment:
          toSeq != null ? seq >= fromSeq && seq <= toSeq : seq >= fromSeq,
      };
    });

    result.set(rid, mapped);
  }

  return result;
}

async function loadCorridorLiveCrowding(
  fromResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  toResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  fromCode: string,
  toCode: string,
  effectiveDate: string,
  todayUk: string,
  effectiveAtTime: string,
  limit: number,
  now: Date,
): Promise<CorridorLiveCrowdingResult> {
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

  const targetInstant =
    parseDarwinTime(effectiveDate, effectiveAtTime) ?? now;
  const windowStart = new Date(targetInstant.getTime() - 5 * 60_000);
  const windowEnd = new Date(targetInstant.getTime() + 24 * 60 * 60_000);
  const prevDate = addCalendarDays(effectiveDate, -1);
  const nextDate = addCalendarDays(effectiveDate, 1);
  const { dow, dowGroup, slot30m } = getUkSlotInfo(targetInstant);

  const [routeRes, callsRes] = await Promise.all([
    db.execute(sql`
      SELECT slug
      FROM routes
      WHERE origin_tiploc IN (${fromTiplocSql})
        AND dest_tiploc IN (${toTiplocSql})
      ORDER BY id ASC
      LIMIT 1
    `),
    db.execute(sql`
      WITH matched AS (
        SELECT DISTINCT ON (sr.rid)
          sr.rid,
          sr.uid,
          sr.headcode,
          sr.service_date,
          sr.toc_code,
          sr.route_id,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.train_class,
          sr.carriage_count,
          sr.total_seats,
          sr.coach_meta,
          sr.status,
          sr.is_cancelled AS run_cancelled,
          sr.live_loading_pct,
          sr.live_loading_coaches,
          sr.live_loading_tiploc,
          sr.live_loading_updated_at,
          sr.typical_loading_pct AS run_typical_pct,
          r.origin_name AS route_origin_name,
          r.dest_name AS route_dest_name,
          s1.stop_seq AS from_seq,
          s2.stop_seq AS to_seq,
          s1.tiploc AS from_tiploc,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
          s1.platform AS dep_platform,
          s1.delay_dep_min,
          s1.is_cancelled AS dep_cancelled,
          s1.loading_pct AS from_loading_pct,
          s1.coach_labels AS from_coach_labels,
          s1.coach_loadings AS from_coach_loadings,
          s1.typical_loading_pct AS from_typical_pct,
          COALESCE(s2.scheduled_arr, s2.scheduled_dep) AS arr_scheduled,
          COALESCE(s2.actual_arr, s2.actual_dep) AS arr_actual,
          s2.is_cancelled AS arr_cancelled
        FROM service_stops s1
        INNER JOIN service_stops s2
          ON s2.rid = s1.rid
          AND s2.stop_seq > s1.stop_seq
          AND s2.service_date = s1.service_date
        INNER JOIN service_runs sr ON sr.rid = s1.rid
        LEFT JOIN routes r ON r.id = sr.route_id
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
      WHERE COALESCE(dep_actual, dep_scheduled) >= ${windowStart}
        AND COALESCE(dep_actual, dep_scheduled) < ${windowEnd}
      ORDER BY COALESCE(dep_scheduled, dep_actual) ASC NULLS LAST
      LIMIT ${limit}
    `),
  ]);

  const rows = callsRes.rows as Array<Record<string, unknown>>;
  const isNowMode =
    effectiveDate === todayUk &&
    Math.abs(targetInstant.getTime() - now.getTime()) < 20 * 60_000;
  const firstRow = rows[0];
  const firstDepInstant = firstRow?.dep_scheduled
    ? new Date(String(firstRow.dep_scheduled))
    : targetInstant;
  const firstArrInstant = firstRow?.arr_scheduled
    ? new Date(String(firstRow.arr_scheduled))
    : firstDepInstant;

  const rids = rows.map((r) => String(r.rid));
  const uids = Array.from(new Set(rows.map((r) => String(r.uid))));
  const matchedRouteIds = Array.from(
    new Set(
      rows
        .map((r) => (r.route_id != null ? Number(r.route_id) : null))
        .filter((id): id is number => id != null && Number.isFinite(id)),
    ),
  );
  const { preferredDow, slotsSql, dowsSql, dowGroupsSql } =
    collectMatchedSlotScope(rows, slot30m, dow, dowGroup);

  // Fetch station summaries (synced to first train dep/arr time), UID profiles, rollups, full stops, and latest recent live run
  const recentWindowStart = new Date(targetInstant.getTime() - 60 * 60_000);
  const [
    originStation,
    destStation,
    uidProfilesRes,
    rollupRes,
    segStopsByRid,
    latestLiveRowRes,
  ] = await Promise.all([
    getStationCrowdingSummary(fromCode, firstDepInstant, { isNowMode }),
    getStationCrowdingSummary(toCode, firstArrInstant, { isNowMode }),
    rids.length > 0
      ? db.execute(sql`
          SELECT uid, tiploc, avg_pct, coach_labels, coach_avg_pct
          FROM crowding_uid_profiles
          WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
            AND tiploc IN (${fromTiplocSql})
            AND dow_group IN (${dowGroupsSql})
        `)
      : Promise.resolve({ rows: [] }),
    rids.length > 0
      ? db.execute(sql`
          SELECT
            toc_code,
            dow,
            route_id,
            slot_30m,
            coach_count,
            sample_count AS samples,
            sum_pct,
            coach_labels,
            coach_sum_pct,
            coach_sample_cnt
          FROM crowding_slot_profiles
          WHERE tiploc IN (${fromTiplocSql})
            AND dow IN (${dowsSql})
            AND slot_30m IN (${slotsSql})
        `)
      : Promise.resolve({ rows: [] }),
    enrichStopsForServices({
      rows,
      fromTiplocs,
      fallbackDow: preferredDow,
      fallbackDowGroup: dowGroup,
      fallbackSlot30m: slot30m,
    }),
    isNowMode
      ? db.execute(sql`
          WITH recent AS (
            SELECT DISTINCT ON (sr.rid)
              sr.rid,
              sr.uid,
              sr.headcode,
              sr.service_date,
              sr.toc_code,
              sr.route_id,
              sr.origin_tiploc,
              sr.dest_tiploc,
              sr.train_class,
              sr.carriage_count,
              sr.total_seats,
              sr.coach_meta,
              sr.status,
              sr.is_cancelled AS run_cancelled,
              sr.live_loading_pct,
              sr.live_loading_coaches,
              sr.live_loading_tiploc,
              sr.live_loading_updated_at,
              sr.typical_loading_pct AS run_typical_pct,
              r.origin_name AS route_origin_name,
              r.dest_name AS route_dest_name,
              s1.stop_seq AS from_seq,
              s2.stop_seq AS to_seq,
              s1.tiploc AS from_tiploc,
              COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
              COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
              s1.platform AS dep_platform,
              s1.delay_dep_min,
              s1.is_cancelled AS dep_cancelled,
              s1.loading_pct AS from_loading_pct,
              s1.coach_labels AS from_coach_labels,
              s1.coach_loadings AS from_coach_loadings,
              s1.typical_loading_pct AS from_typical_pct,
              COALESCE(s2.scheduled_arr, s2.scheduled_dep) AS arr_scheduled,
              COALESCE(s2.actual_arr, s2.actual_dep) AS arr_actual,
              s2.is_cancelled AS arr_cancelled
            FROM service_stops s1
            INNER JOIN service_stops s2
              ON s2.rid = s1.rid
              AND s2.stop_seq > s1.stop_seq
              AND s2.service_date = s1.service_date
            INNER JOIN service_runs sr ON sr.rid = s1.rid
            LEFT JOIN routes r ON r.id = sr.route_id
            WHERE s1.tiploc IN (${fromTiplocSql})
              AND s2.tiploc IN (${toTiplocSql})
              AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
              AND sr.toc_code NOT IN (${excludedTocs})
              AND NOT sr.is_cancelled
              AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) >= ${recentWindowStart}
              AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) < ${windowStart}
              AND (
                sr.live_loading_pct IS NOT NULL
                OR s1.loading_pct IS NOT NULL
                OR EXISTS (
                  SELECT 1 FROM service_stops sx
                  WHERE sx.rid = sr.rid AND sx.loading_pct IS NOT NULL
                )
              )
            ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
          )
          SELECT *
          FROM recent
          WHERE COALESCE(dep_actual, dep_scheduled) >= ${recentWindowStart}
            AND COALESCE(dep_actual, dep_scheduled) < ${windowStart}
          ORDER BY COALESCE(dep_actual, dep_scheduled) DESC NULLS LAST
          LIMIT 1
        `)
      : Promise.resolve({ rows: [] }),
  ]);

  const uidProfileMap = new Map<
    string,
    { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null }
  >();
  for (const r of uidProfilesRes.rows as Array<Record<string, unknown>>) {
    uidProfileMap.set(String(r.uid), {
      avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
      labels: parsePgTextArray(r.coach_labels),
      coachAvg: parsePgIntArray(r.coach_avg_pct),
    });
  }

  const rollupRows = rollupRes.rows as unknown as RollupSlotRow[];
  const matchedRouteSet = new Set(matchedRouteIds);
  const routeScopedRows =
    matchedRouteSet.size > 0
      ? rollupRows.filter(
          (r) => r.route_id != null && matchedRouteSet.has(Number(r.route_id)),
        )
      : [];
  const routeSlotMap = aggregateRollupSlotMap(routeScopedRows, preferredDow);
  const stationSlotMap = aggregateRollupSlotMap(rollupRows, preferredDow);
  const slotFallbackMap = new Map<string, RollupSlotProfile>(stationSlotMap);
  for (const [k, v] of routeSlotMap.entries()) {
    const stationVal = stationSlotMap.get(k);
    if (!v.coachAvg && stationVal?.coachAvg) {
      slotFallbackMap.set(k, {
        avgPct: v.avgPct,
        labels: stationVal.labels,
        coachAvg: stationVal.coachAvg,
      });
    } else {
      slotFallbackMap.set(k, v);
    }
  }

  let hasPerCarriageTelemetry = false;
  let hasTrainTelemetry = false;

  const services: CorridorServiceCrowding[] = rows.map((row) => {
    const rid = String(row.rid);
    const depSched = row.dep_scheduled
      ? new Date(String(row.dep_scheduled))
      : null;
    const tocCode = String(row.toc_code ?? "UNK");
    const depSlot = depSched ? getUkSlotInfo(depSched).slot30m : slot30m;
    const slotFallback = slotFallbackMap.get(`${tocCode}|${depSlot}`) ?? null;
    const segmentStops = segStopsByRid.get(rid) ?? [];

    const entry = buildServiceCrowdingEntry({
      row,
      now,
      originName: fromResolved.name,
      uidProfile: uidProfileMap.get(String(row.uid)) ?? null,
      slotFallback,
      stationHasCrowding:
        originStation.livePct != null || originStation.typicalNowPct != null,
      segmentStops,
    });
    if (entry.coaches.length > 0) hasPerCarriageTelemetry = true;
    else if (entry.overallPct != null) hasTrainTelemetry = true;
    return entry;
  });

  const firstHasLive =
    services[0]?.crowdingTier === "live_coaches" ||
    services[0]?.crowdingTier === "live_train";
  let latestLiveService: CorridorServiceCrowding | null = null;
  const latestRows = (latestLiveRowRes.rows ?? []) as Array<Record<string, unknown>>;
  if (isNowMode && !firstHasLive && latestRows.length > 0) {
    const lRow = latestRows[0];
    const lRid = String(lRow.rid);
    const lStopsMap = await enrichStopsForServices({
      rows: [lRow],
      fromTiplocs,
      fallbackDow: preferredDow,
      fallbackDowGroup: dowGroup,
      fallbackSlot30m: slot30m,
    });
    const lStops = lStopsMap.get(lRid) ?? [];
    const lDepSched = lRow.dep_scheduled
      ? new Date(String(lRow.dep_scheduled))
      : null;
    const lToc = String(lRow.toc_code ?? "UNK");
    const lSlot = lDepSched ? getUkSlotInfo(lDepSched).slot30m : slot30m;
    const builtLatest = buildServiceCrowdingEntry({
      row: lRow,
      now,
      originName: fromResolved.name,
      uidProfile: uidProfileMap.get(String(lRow.uid)) ?? null,
      slotFallback: slotFallbackMap.get(`${lToc}|${lSlot}`) ?? null,
      stationHasCrowding:
        originStation.livePct != null || originStation.typicalNowPct != null,
      segmentStops: lStops,
    });
    // Fallback to the train's latest captured stop loading if run.live_loading_pct cleared upon arrival
    if (builtLatest.overallPct == null) {
      const latestStop = lStops.find((s) => s.isLatestLive);
      if (latestStop && latestStop.loadingPct != null) {
        builtLatest.overallPct = latestStop.loadingPct;
        builtLatest.weighedAtName = latestStop.stationName;
        if (latestStop.coaches.length > 0) {
          builtLatest.crowdingTier = "live_coaches";
          builtLatest.coaches = latestStop.coaches.map((c) => ({
            coachNumber: c.coachNumber,
            loadingPct: c.loadingPct,
          }));
        } else {
          builtLatest.crowdingTier = "live_train";
        }
      }
    }
    if (builtLatest.overallPct != null || lStops.some((s) => s.loadingPct != null)) {
      latestLiveService = builtLatest;
    }
  }

  const routeSlug = (routeRes.rows[0] as { slug?: string } | undefined)?.slug ?? null;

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
    corridorSlug: buildCorridorSlug(fromResolved.name, toResolved.name),
    routeSlug,
    originStation,
    destStation,
    services,
    latestLiveService,
    hasPerCarriageTelemetry,
    hasTrainTelemetry,
  };
}

function buildServiceCrowdingEntry({
  row,
  now,
  originName,
  uidProfile,
  slotFallback,
  stationHasCrowding,
  segmentStops,
}: {
  row: Record<string, unknown>;
  now: Date;
  originName: string;
  uidProfile: { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null } | null;
  slotFallback: RollupSlotProfile | null;
  stationHasCrowding: boolean;
  segmentStops: SegmentStopCrowding[];
}): CorridorServiceCrowding {
  const rid = String(row.rid);
  const uid = String(row.uid);
  const tocCode = String(row.toc_code ?? "UNK");
  const op = resolveOperator(tocCode);
  const depSched = row.dep_scheduled
    ? new Date(String(row.dep_scheduled))
    : null;
  const depActual = row.dep_actual ? new Date(String(row.dep_actual)) : null;
  const arrSched = row.arr_scheduled
    ? new Date(String(row.arr_scheduled))
    : null;
  const arrActual = row.arr_actual ? new Date(String(row.arr_actual)) : null;
  const isCancelled = Boolean(
    row.run_cancelled || row.dep_cancelled || row.arr_cancelled,
  );

  const coachMeta = Array.isArray(row.coach_meta)
    ? (row.coach_meta as CoachMetaEntry[])
    : [];
  const metaByCoach = new Map<string, CoachMetaEntry>();
  for (const m of coachMeta) {
    if (m.coachNumber) metaByCoach.set(m.coachNumber.toUpperCase(), m);
  }

  const fromLabels = parsePgTextArray(row.from_coach_labels);
  const fromLoads = parsePgIntArray(row.from_coach_loadings);
  const runLiveCoaches = Array.isArray(row.live_loading_coaches)
    ? (row.live_loading_coaches as Array<{ coachNumber: string; loadingPct: number }>)
    : null;
  const liveUpdatedAt = row.live_loading_updated_at
    ? new Date(String(row.live_loading_updated_at))
    : null;
  const liveAgeMin =
    liveUpdatedAt != null
      ? Math.max(0, Math.round((now.getTime() - liveUpdatedAt.getTime()) / 60_000))
      : null;
  const isLiveFresh = liveAgeMin != null && liveAgeMin <= 30;

  const typicalLabels = uidProfile?.labels ?? slotFallback?.labels ?? null;
  const typicalCoaches = uidProfile?.coachAvg ?? slotFallback?.coachAvg ?? null;
  const typicalOverallPct =
    uidProfile?.avgPct ??
    slotFallback?.avgPct ??
    (row.from_typical_pct != null ? Number(row.from_typical_pct) : null) ??
    (row.run_typical_pct != null ? Number(row.run_typical_pct) : null);

  let crowdingTier: CrowdingTier = "formation_only";
  let overallPct: number | null = null;
  let weighedAtName: string | null = null;
  let weighedAtAgoMin: number | null = null;
  let coaches: CoachCrowdingPoint[] = [];

  if (fromLoads && fromLoads.length > 0 && !isCancelled) {
    crowdingTier = "live_coaches";
    coaches = fromLoads.map((pct, i) => {
      const label = fromLabels?.[i] ?? String(i + 1);
      const meta = metaByCoach.get(label.toUpperCase());
      return {
        coachNumber: label,
        loadingPct: pct,
        typicalPct: typicalCoaches?.[i] ?? null,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      row.from_loading_pct != null
        ? Number(row.from_loading_pct)
        : Math.round(fromLoads.reduce((a, b) => a + b, 0) / fromLoads.length);
    weighedAtName = originName;
  } else if (
    runLiveCoaches &&
    runLiveCoaches.length > 0 &&
    isLiveFresh &&
    !isCancelled
  ) {
    crowdingTier = "live_coaches";
    coaches = runLiveCoaches.map((c, i) => {
      const meta = metaByCoach.get(c.coachNumber.toUpperCase());
      return {
        coachNumber: c.coachNumber,
        loadingPct: c.loadingPct,
        typicalPct: typicalCoaches?.[i] ?? null,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      row.live_loading_pct != null
        ? Number(row.live_loading_pct)
        : Math.round(
            runLiveCoaches.reduce((a, c) => a + c.loadingPct, 0) /
              runLiveCoaches.length,
          );
    weighedAtName = row.live_loading_tiploc
      ? resolveStation(String(row.live_loading_tiploc)).name
      : null;
    weighedAtAgoMin = liveAgeMin;
  } else if (row.from_loading_pct != null && !isCancelled) {
    crowdingTier = "live_train";
    overallPct = Number(row.from_loading_pct);
    weighedAtName = originName;
  } else if (row.live_loading_pct != null && isLiveFresh && !isCancelled) {
    crowdingTier = "live_train";
    overallPct = Number(row.live_loading_pct);
    weighedAtName = row.live_loading_tiploc
      ? resolveStation(String(row.live_loading_tiploc)).name
      : null;
    weighedAtAgoMin = liveAgeMin;
  } else if (typicalCoaches && typicalCoaches.length > 0) {
    crowdingTier = "typical_coaches";
    coaches = typicalCoaches.map((pct, i) => {
      const label = typicalLabels?.[i] ?? String(i + 1);
      const meta = metaByCoach.get(label.toUpperCase());
      return {
        coachNumber: label,
        loadingPct: pct,
        typicalPct: pct,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      typicalOverallPct ??
      Math.round(typicalCoaches.reduce((a, b) => a + b, 0) / typicalCoaches.length);
  } else if (typicalOverallPct != null) {
    crowdingTier = "typical_train";
    overallPct = typicalOverallPct;
  } else if (stationHasCrowding) {
    crowdingTier = "station_fallback";
  }

  const originTiploc = String(row.origin_tiploc ?? "");
  const destTiploc = String(row.dest_tiploc ?? "");
  const carriageCount =
    row.carriage_count != null
      ? Number(row.carriage_count)
      : coaches.length > 0
        ? coaches.length
        : null;

  const { liveNow, expectedAtBoard, peakOnTrip } = computeLiveAdjustedBoarding({
    originName,
    isCancelled,
    crowdingTier,
    overallPct,
    typicalOverallPct,
    weighedAtName,
    weighedAtAgoMin,
    liveCoaches: coaches,
    hasFromDirectLoad: Boolean(
      (fromLoads && fromLoads.length > 0) || row.from_loading_pct != null,
    ),
    liveTiploc: row.live_loading_tiploc ? String(row.live_loading_tiploc) : null,
    typicalLabels,
    typicalCoaches,
    coachMetaMap: metaByCoach,
    segmentStops,
  });

  return {
    rid,
    uid,
    headcode: row.headcode ? String(row.headcode) : null,
    serviceDate: String(row.service_date),
    tocCode,
    operatorName: op.name,
    operatorShortName: op.shortName,
    trainClass: row.train_class ? String(row.train_class) : null,
    carriageCount,
    totalSeats: row.total_seats != null ? Number(row.total_seats) : null,
    isShortFormed: false,
    usualCarriages: null,
    scheduledDeparture: depSched ? depSched.toISOString() : null,
    actualDeparture: depActual ? depActual.toISOString() : null,
    scheduledArrival: arrSched ? arrSched.toISOString() : null,
    actualArrival: arrActual ? arrActual.toISOString() : null,
    depPlatform: row.dep_platform ? String(row.dep_platform) : null,
    depDelayMin: row.delay_dep_min != null ? Number(row.delay_dep_min) : null,
    isCancelled,
    status: String(row.status ?? "scheduled"),
    trainOriginName: displayStationName(originTiploc, row.route_origin_name),
    trainDestName: displayStationName(destTiploc, row.route_dest_name),
    crowdingTier,
    overallPct,
    typicalOverallPct,
    weighedAtName,
    weighedAtAgoMin,
    coaches,
    segmentStops,
    liveNow,
    expectedAtBoard,
    peakOnTrip,
  };
}

export async function getStationLiveCrowding({
  stationQuery,
  date,
  atTime,
  limit = 16,
}: {
  stationQuery: string;
  date?: string | null;
  atTime?: string | null;
  limit?: number;
}): Promise<StationLiveCrowdingResult | null> {
  const stResolved = resolveStationFromQuery(stationQuery);
  if (!stResolved) return null;

  const code = stResolved.crs ?? stResolved.tiploc;
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const effectiveDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : todayUk;
  const effectiveAtTime =
    atTime && /^\d{2}:\d{2}$/.test(atTime.trim())
      ? atTime.trim()
      : effectiveDate === todayUk
        ? getUkNowHm(now)
        : "07:30";

  const isLiveNow = !date && !atTime;
  const cacheKey = isLiveNow
    ? `station:live:${code}:now:${limit}`
    : `station:live:${code}:${effectiveDate}:${effectiveAtTime}:${limit}`;
  return cachedQuery(
    cacheKey,
    () =>
      loadStationLiveCrowding(
        stResolved,
        code,
        effectiveDate,
        todayUk,
        effectiveAtTime,
        limit,
        now,
      ),
    { ttlSec: isLiveNow ? 30 : 60, swrSec: isLiveNow ? 120 : 300 },
  );
}

async function loadStationLiveCrowding(
  stResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  code: string,
  effectiveDate: string,
  todayUk: string,
  effectiveAtTime: string,
  limit: number,
  now: Date,
): Promise<StationLiveCrowdingResult> {
  const tiplocs = getTiplocsForStationCode(code);
  const tiplocSql = sql.join(
    tiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const excludedTocs = sqlExcludedTocs();
  const targetInstant =
    parseDarwinTime(effectiveDate, effectiveAtTime) ?? now;
  const windowStart = new Date(targetInstant.getTime() - 5 * 60_000);
  const windowEnd = new Date(targetInstant.getTime() + 24 * 60 * 60_000);
  const prevDate = addCalendarDays(effectiveDate, -1);
  const nextDate = addCalendarDays(effectiveDate, 1);
  const { dow, dowGroup, slot30m } = getUkSlotInfo(targetInstant);

  const callsRes = await db.execute(sql`
      WITH matched AS (
        SELECT DISTINCT ON (sr.rid)
          sr.rid,
          sr.uid,
          sr.headcode,
          sr.service_date,
          sr.toc_code,
          sr.route_id,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.train_class,
          sr.carriage_count,
          sr.total_seats,
          sr.coach_meta,
          sr.status,
          sr.is_cancelled AS run_cancelled,
          sr.live_loading_pct,
          sr.live_loading_coaches,
          sr.live_loading_tiploc,
          sr.live_loading_updated_at,
          sr.typical_loading_pct AS run_typical_pct,
          r.origin_name AS route_origin_name,
          r.dest_name AS route_dest_name,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
          s1.platform AS dep_platform,
          s1.delay_dep_min,
          s1.is_cancelled AS dep_cancelled,
          s1.loading_pct AS from_loading_pct,
          s1.coach_labels AS from_coach_labels,
          s1.coach_loadings AS from_coach_loadings,
          s1.typical_loading_pct AS from_typical_pct,
          NULL::timestamptz AS arr_scheduled,
          NULL::timestamptz AS arr_actual,
          false AS arr_cancelled
        FROM service_stops s1
        INNER JOIN service_runs sr ON sr.rid = s1.rid
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE s1.tiploc IN (${tiplocSql})
          AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
          AND s1.stop_type <> 'DT'
          AND sr.toc_code NOT IN (${excludedTocs})
          AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) >= ${windowStart}
          AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) < ${windowEnd}
        ORDER BY sr.rid, s1.stop_seq ASC
      )
      SELECT *
      FROM matched
      WHERE COALESCE(dep_actual, dep_scheduled) >= ${windowStart}
        AND COALESCE(dep_actual, dep_scheduled) < ${windowEnd}
      ORDER BY COALESCE(dep_scheduled, dep_actual) ASC NULLS LAST
      LIMIT ${limit}
    `);

  const rows = callsRes.rows as Array<Record<string, unknown>>;
  const isNowMode =
    effectiveDate === todayUk &&
    Math.abs(targetInstant.getTime() - now.getTime()) < 20 * 60_000;
  const firstDepInstant = rows[0]?.dep_scheduled
    ? new Date(String(rows[0].dep_scheduled))
    : targetInstant;
  const uids = Array.from(new Set(rows.map((r) => String(r.uid))));
  const { preferredDow, slotsSql, dowsSql, dowGroupsSql } =
    collectMatchedSlotScope(rows, slot30m, dow, dowGroup);
  const recentWindowStart = new Date(targetInstant.getTime() - 60 * 60_000);

  const [stationCrowding, uidProfilesRes, rollupRes, segStopsByRid, latestLiveRowRes] =
    await Promise.all([
      getStationCrowdingSummary(code, firstDepInstant, { isNowMode }),
      rows.length > 0
        ? db.execute(sql`
            SELECT uid, tiploc, avg_pct, coach_labels, coach_avg_pct
            FROM crowding_uid_profiles
            WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
              AND tiploc IN (${tiplocSql})
              AND dow_group IN (${dowGroupsSql})
          `)
        : Promise.resolve({ rows: [] }),
      rows.length > 0
        ? db.execute(sql`
            SELECT
              toc_code,
              dow,
              route_id,
              slot_30m,
              coach_count,
              sample_count AS samples,
              sum_pct,
              coach_labels,
              coach_sum_pct,
              coach_sample_cnt
            FROM crowding_slot_profiles
            WHERE tiploc IN (${tiplocSql})
              AND dow IN (${dowsSql})
              AND slot_30m IN (${slotsSql})
          `)
        : Promise.resolve({ rows: [] }),
      enrichStopsForServices({
        rows,
        fromTiplocs: tiplocs,
        fallbackDow: preferredDow,
        fallbackDowGroup: dowGroup,
        fallbackSlot30m: slot30m,
      }),
      isNowMode
        ? db.execute(sql`
            WITH recent AS (
              SELECT DISTINCT ON (sr.rid)
                sr.rid,
                sr.uid,
                sr.headcode,
                sr.service_date,
                sr.toc_code,
                sr.route_id,
                sr.origin_tiploc,
                sr.dest_tiploc,
                sr.train_class,
                sr.carriage_count,
                sr.total_seats,
                sr.coach_meta,
                sr.status,
                sr.is_cancelled AS run_cancelled,
                sr.live_loading_pct,
                sr.live_loading_coaches,
                sr.live_loading_tiploc,
                sr.live_loading_updated_at,
                sr.typical_loading_pct AS run_typical_pct,
                r.origin_name AS route_origin_name,
                r.dest_name AS route_dest_name,
                s1.stop_seq AS from_seq,
                COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
                COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
                s1.platform AS dep_platform,
                s1.delay_dep_min,
                s1.is_cancelled AS dep_cancelled,
                s1.loading_pct AS from_loading_pct,
                s1.coach_labels AS from_coach_labels,
                s1.coach_loadings AS from_coach_loadings,
                s1.typical_loading_pct AS from_typical_pct,
                NULL::timestamptz AS arr_scheduled,
                NULL::timestamptz AS arr_actual,
                false AS arr_cancelled
              FROM service_stops s1
              INNER JOIN service_runs sr ON sr.rid = s1.rid
              LEFT JOIN routes r ON r.id = sr.route_id
              WHERE s1.tiploc IN (${tiplocSql})
                AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
                AND s1.stop_type <> 'DT'
                AND sr.toc_code NOT IN (${excludedTocs})
                AND NOT sr.is_cancelled
                AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) >= ${recentWindowStart}
                AND COALESCE(s1.actual_dep, s1.actual_arr, s1.scheduled_dep, s1.scheduled_arr) < ${windowStart}
                AND (
                  sr.live_loading_pct IS NOT NULL
                  OR s1.loading_pct IS NOT NULL
                  OR EXISTS (
                    SELECT 1 FROM service_stops sx
                    WHERE sx.rid = sr.rid AND sx.loading_pct IS NOT NULL
                  )
                )
              ORDER BY sr.rid, s1.stop_seq ASC
            )
            SELECT *
            FROM recent
            WHERE COALESCE(dep_actual, dep_scheduled) >= ${recentWindowStart}
              AND COALESCE(dep_actual, dep_scheduled) < ${windowStart}
            ORDER BY COALESCE(dep_actual, dep_scheduled) DESC NULLS LAST
            LIMIT 1
          `)
        : Promise.resolve({ rows: [] }),
    ]);

  const uidProfileMap = new Map<
    string,
    { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null }
  >();
  for (const r of uidProfilesRes.rows as Array<Record<string, unknown>>) {
    uidProfileMap.set(String(r.uid), {
      avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
      labels: parsePgTextArray(r.coach_labels),
      coachAvg: parsePgIntArray(r.coach_avg_pct),
    });
  }

  const rollupRows = rollupRes.rows as unknown as RollupSlotRow[];
  const stationSlotMap = aggregateRollupSlotMap(rollupRows, preferredDow);
  const rowsByRoute = new Map<number, RollupSlotRow[]>();
  for (const r of rollupRows) {
    if (r.route_id == null) continue;
    const ridNum = Number(r.route_id);
    const list = rowsByRoute.get(ridNum) ?? [];
    list.push(r);
    rowsByRoute.set(ridNum, list);
  }
  const routeSlotMaps = new Map<number, Map<string, RollupSlotProfile>>();
  for (const [ridNum, list] of rowsByRoute.entries()) {
    routeSlotMaps.set(ridNum, aggregateRollupSlotMap(list, preferredDow));
  }

  let hasPerCarriageTelemetry = false;
  let hasTrainTelemetry = false;

  const services: CorridorServiceCrowding[] = rows.map((row) => {
    const depSched = row.dep_scheduled
      ? new Date(String(row.dep_scheduled))
      : null;
    const tocCode = String(row.toc_code ?? "UNK");
    const depSlot = depSched ? getUkSlotInfo(depSched).slot30m : slot30m;
    const key = `${tocCode}|${depSlot}`;
    const routeIdNum = row.route_id != null ? Number(row.route_id) : null;
    const routeVal =
      routeIdNum != null ? routeSlotMaps.get(routeIdNum)?.get(key) ?? null : null;
    const stationVal = stationSlotMap.get(key) ?? null;
    const slotFallback =
      routeVal && !routeVal.coachAvg && stationVal?.coachAvg
        ? {
            avgPct: routeVal.avgPct,
            labels: stationVal.labels,
            coachAvg: stationVal.coachAvg,
          }
        : routeVal ?? stationVal;

    const rid = String(row.rid);
    const entry = buildServiceCrowdingEntry({
      row,
      now,
      originName: stResolved.name,
      uidProfile: uidProfileMap.get(String(row.uid)) ?? null,
      slotFallback,
      stationHasCrowding:
        stationCrowding.livePct != null || stationCrowding.typicalNowPct != null,
      segmentStops: segStopsByRid.get(rid) ?? [],
    });
    if (entry.coaches.length > 0) hasPerCarriageTelemetry = true;
    else if (entry.overallPct != null) hasTrainTelemetry = true;
    return entry;
  });

  const firstHasLive =
    services[0]?.crowdingTier === "live_coaches" ||
    services[0]?.crowdingTier === "live_train";
  let latestLiveService: CorridorServiceCrowding | null = null;
  const latestRows = (latestLiveRowRes.rows ?? []) as Array<Record<string, unknown>>;
  if (isNowMode && !firstHasLive && latestRows.length > 0) {
    const lRow = latestRows[0];
    const lRid = String(lRow.rid);
    const lStopsMap = await enrichStopsForServices({
      rows: [lRow],
      fromTiplocs: tiplocs,
      fallbackDow: preferredDow,
      fallbackDowGroup: dowGroup,
      fallbackSlot30m: slot30m,
    });
    const lStops = lStopsMap.get(lRid) ?? [];
    const lDepSched = lRow.dep_scheduled
      ? new Date(String(lRow.dep_scheduled))
      : null;
    const lToc = String(lRow.toc_code ?? "UNK");
    const lSlot = lDepSched ? getUkSlotInfo(lDepSched).slot30m : slot30m;
    const builtLatest = buildServiceCrowdingEntry({
      row: lRow,
      now,
      originName: stResolved.name,
      uidProfile: uidProfileMap.get(String(lRow.uid)) ?? null,
      slotFallback: stationSlotMap.get(`${lToc}|${lSlot}`) ?? null,
      stationHasCrowding:
        stationCrowding.livePct != null || stationCrowding.typicalNowPct != null,
      segmentStops: lStops,
    });
    if (builtLatest.overallPct == null) {
      const latestStop = lStops.find((s) => s.isLatestLive);
      if (latestStop && latestStop.loadingPct != null) {
        builtLatest.overallPct = latestStop.loadingPct;
        builtLatest.weighedAtName = latestStop.stationName;
        if (latestStop.coaches.length > 0) {
          builtLatest.crowdingTier = "live_coaches";
          builtLatest.coaches = latestStop.coaches.map((c) => ({
            coachNumber: c.coachNumber,
            loadingPct: c.loadingPct,
          }));
        } else {
          builtLatest.crowdingTier = "live_train";
        }
      }
    }
    if (builtLatest.overallPct != null || lStops.some((s) => s.loadingPct != null)) {
      latestLiveService = builtLatest;
    }
  }

  return {
    station: {
      code,
      tiploc: stResolved.tiploc,
      name: stResolved.name,
      crs: stResolved.crs,
    },
    date: effectiveDate,
    todayUk,
    atTime: effectiveAtTime,
    nowIso: now.toISOString(),
    stationCrowding,
    services,
    latestLiveService,
    hasPerCarriageTelemetry,
    hasTrainTelemetry,
  };
}

function slot30mLabel(slot: number): string {
  const hh = Math.floor(slot / 2);
  const mm = slot % 2 === 0 ? "00" : "30";
  return `${String(hh).padStart(2, "0")}:${mm}`;
}

export async function getCorridorRouteIds(
  fromCode: string,
  toCode: string,
): Promise<number[]> {
  return cachedQuery(
    `corridor:routes:${fromCode}:${toCode}`,
    async () => {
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
      const today = getTodayUkDateStr();
      const cutoff4d = addCalendarDays(today, -4);
      const cutoff14d = addCalendarDays(today, -14);

      const queryWithCutoff = async (cutoff: string) => {
        const res = await db.execute(sql`
          SELECT route_id FROM (
            SELECT DISTINCT sr.route_id
            FROM service_stops s1
            INNER JOIN service_stops s2
              ON s2.rid = s1.rid
              AND s2.stop_seq > s1.stop_seq
              AND s2.service_date = s1.service_date
            INNER JOIN service_runs sr ON sr.rid = s1.rid
            WHERE s1.tiploc IN (${fromTiplocSql})
              AND s2.tiploc IN (${toTiplocSql})
              AND s1.service_date >= ${cutoff}
              AND s1.service_date <= ${today}
              AND s2.service_date >= ${cutoff}
              AND s2.service_date <= ${today}
              AND sr.route_id IS NOT NULL
            UNION
            SELECT id AS route_id
            FROM routes
            WHERE origin_tiploc IN (${fromTiplocSql})
              AND dest_tiploc IN (${toTiplocSql})
          ) q
          LIMIT 120
        `);
        return (res.rows as Array<{ route_id: number }>).map((r) =>
          Number(r.route_id),
        );
      };

      const recentIds = await queryWithCutoff(cutoff4d);
      if (recentIds.length > 0) return recentIds;
      return queryWithCutoff(cutoff14d);
    },
    { ttlSec: 3600, swrSec: 7200 },
  );
}

async function getCorridorCanonicalStops(
  fromCode: string,
  toCode: string,
  routeIds: number[],
): Promise<Array<{ stopSeq: number; tiploc: string }>> {
  if (routeIds.length === 0) return [];
  return cachedQuery(
    `corridor:canonical-stops:${fromCode}:${toCode}`,
    async () => {
      const fromTiplocs = getTiplocsForStationCode(fromCode);
      const toTiplocs = getTiplocsForStationCode(toCode);
      const fromTplSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const toTplSql = sql.join(
        toTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const routeIdSql = sql.join(
        routeIds.slice(0, 30).map((id) => sql`${id}`),
        sql`, `,
      );
      const cutoff7d = addCalendarDays(getTodayUkDateStr(), -7);

      const repRes = await db.execute(sql`
        SELECT sr.rid
        FROM service_runs sr
        INNER JOIN service_stops s1
          ON s1.rid = sr.rid
          AND s1.tiploc IN (${fromTplSql})
          AND s1.service_date >= ${cutoff7d}
        INNER JOIN service_stops s2
          ON s2.rid = sr.rid
          AND s2.stop_seq > s1.stop_seq
          AND s2.tiploc IN (${toTplSql})
          AND s2.service_date >= ${cutoff7d}
        WHERE sr.route_id IN (${routeIdSql})
          AND sr.service_date >= ${cutoff7d}
          AND NOT sr.is_cancelled
        ORDER BY COALESCE(sr.carriage_count, 0) DESC, sr.service_date DESC
        LIMIT 1
      `);
      const repRid = (repRes.rows[0] as { rid?: string } | undefined)?.rid;
      if (!repRid) return [];

      const stopsRes = await db.execute(sql`
        SELECT stop_seq, tiploc
        FROM service_stops
        WHERE rid = ${repRid}
        ORDER BY stop_seq ASC
      `);
      return (stopsRes.rows as Array<{ stop_seq: number; tiploc: string }>).map(
        (r) => ({
          stopSeq: Number(r.stop_seq),
          tiploc: String(r.tiploc),
        }),
      );
    },
    { ttlSec: 3600, swrSec: 7200 },
  );
}

export function buildMonthRangeBounds(month: string): {
  mode: "all" | "year" | "month";
  startMonth?: string;
  endMonth?: string;
  exactMonth?: string;
} {
  if (!month || month === "all") return { mode: "all" };
  if (/^\d{4}$/.test(month)) {
    return { mode: "year", startMonth: `${month}-01`, endMonth: `${month}-12` };
  }
  return { mode: "month", exactMonth: month };
}

export function mapHubOperatorSnapshotRows(
  rows: HubOperatorSnapshotRow[],
): Array<{
  tocCode: string;
  name: string;
  tier: "Per-carriage" | "Whole-train" | "Formation only";
  runs7d: number;
  stopsWithLoading7d: number;
  avgPct: number | null;
}> {
  return rows
    .filter((r) => !isExcludedToc(String(r.tocCode)))
    .map((r) => {
      const toc = String(r.tocCode);
      const coachSamples = Number(r.coachSamples ?? 0);
      return {
        tocCode: toc,
        name: resolveOperator(toc).name,
        tier: (coachSamples > 0 || toc === "XR" || toc === "SE"
          ? "Per-carriage"
          : "Whole-train") as "Per-carriage" | "Whole-train" | "Formation only",
        runs7d: 0,
        stopsWithLoading7d: Number(r.stopsWithLoad ?? 0),
        avgPct: r.avgPct != null ? Number(r.avgPct) : null,
      };
    });
}

export async function getCorridorCrowdingHistory({
  fromQuery,
  toQuery,
  dow = "all",
  timeBand = "all",
  month = "all",
}: {
  fromQuery: string;
  toQuery: string;
  dow?: string;
  timeBand?: string;
  month?: string;
}): Promise<CorridorHistoryResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;

  return cachedQuery(
    `corridor:history:${fromCode}:${toCode}:${dow}:${timeBand}:${month}`,
    async () => {
      const fromTiplocs = getTiplocsForStationCode(fromCode);
      const fromTiplocSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );

      const [routeIds, originStation, destStation] = await Promise.all([
        getCorridorRouteIds(fromCode, toCode),
        getStationCrowdingSummary(fromCode),
        getStationCrowdingSummary(toCode),
      ]);

      if (routeIds.length === 0) {
        return {
          from: { code: fromCode, name: fromResolved.name, crs: fromResolved.crs },
          to: { code: toCode, name: toResolved.name, crs: toResolved.crs },
          filters: { dow, timeBand, month },
          availableMonths: [],
          totalSamples: 0,
          overallAvgPct: null,
          shortFormRatePct: null,
          carriages: [],
          byTimeOfDay: [],
          byDayOfWeek: [],
          byMonth: [],
          byStation: [],
          headline: null,
          originStation,
          destStation,
        };
      }

      const routeIdSql = sql.join(
        routeIds.map((id) => sql`${id}`),
        sql`, `,
      );

      const fromTiplocSet = new Set(fromTiplocs);
      const toTiplocSet = new Set(getTiplocsForStationCode(toCode));
      const resolvedCanonical = await getCorridorCanonicalStops(
        fromCode,
        toCode,
        routeIds,
      );
      const canonicalTiplocs = Array.from(
        new Set(resolvedCanonical.map((s) => s.tiploc)),
      );

      const dowWhereSql =
        dow === "all"
          ? sql``
          : dow === "weekday"
            ? sql`AND dow BETWEEN 0 AND 4`
            : dow === "weekend"
              ? sql`AND dow IN (5, 6)`
              : Number.isFinite(Number.parseInt(dow, 10))
                ? sql`AND dow = ${Number.parseInt(dow, 10)}`
                : sql``;
      const timeWhereSql =
        timeBand === "all"
          ? sql``
          : timeBand === "am_peak"
            ? sql`AND slot_30m BETWEEN 14 AND 19`
            : timeBand === "midday"
              ? sql`AND slot_30m BETWEEN 20 AND 31`
              : timeBand === "pm_peak"
                ? sql`AND slot_30m BETWEEN 32 AND 37`
                : timeBand === "evening"
                  ? sql`AND slot_30m >= 38`
                  : Number.isFinite(Number.parseInt(timeBand, 10))
                    ? sql`AND slot_30m = ${Number.parseInt(timeBand, 10)}`
                    : sql``;

      const monthBounds = buildMonthRangeBounds(month);
      const monthRangeSql =
        monthBounds.mode === "year"
          ? sql`AND year_month >= ${monthBounds.startMonth!} AND year_month <= ${monthBounds.endMonth!}`
          : monthBounds.mode === "month"
            ? sql`AND year_month = ${monthBounds.exactMonth!}`
            : sql``;
      const monthOverviewWhereSql =
        monthBounds.mode === "year" ? monthRangeSql : sql``;

      const isCoarseDow =
        dow === "all" || dow === "weekday" || dow === "weekend";
      const isCoarseTimeBand =
        timeBand === "all" ||
        timeBand === "am_peak" ||
        timeBand === "midday" ||
        timeBand === "pm_peak" ||
        timeBand === "evening";
      const dowGrpWhereSql =
        dow === "weekday" || dow === "weekend"
          ? sql`AND dow_grp = ${dow}`
          : sql``;
      const timeBandWhereSql =
        timeBand !== "all" && isCoarseTimeBand
          ? sql`AND time_band = ${timeBand}`
          : sql``;

      const canonicalTiplocSql =
        canonicalTiplocs.length > 0
          ? sql.join(
              canonicalTiplocs.map((t) => sql`${t}`),
              sql`, `,
            )
          : null;

      // Per-trip aggregate averages on this corridor (filtered by dowGroup & timeBand)
      const tripDowGroup =
        dow === "weekend" || dow === "5" || dow === "6"
          ? dow === "5"
            ? "sat"
            : dow === "6"
              ? "sun"
              : "sat"
          : "weekday";
      const excludedTocs = sqlExcludedTocs();
      const cutoff14d = addCalendarDays(getTodayUkDateStr(), -14);

      const [availMonthsRes, slotRes, monthRes, stationRollupRes, tripsRes] =
        await Promise.all([
          db.execute(sql`
            SELECT DISTINCT year_month
            FROM crowding_month_profiles
            WHERE route_id IN (${routeIdSql})
              AND tiploc IN (${fromTiplocSql})
            ORDER BY year_month DESC
          `),
          month === "all"
            ? db.execute(sql`
                SELECT
                  dow,
                  slot_30m,
                  coach_count,
                  sample_count,
                  sum_pct,
                  high_count,
                  short_form_count,
                  coach_labels,
                  coach_sum_pct,
                  coach_sample_cnt,
                  coach_high_cnt
                FROM crowding_slot_profiles
                WHERE route_id IN (${routeIdSql})
                  AND tiploc IN (${fromTiplocSql})
              `)
            : db.execute(sql`
                SELECT
                  year_month,
                  dow,
                  slot_30m,
                  coach_count,
                  sample_count,
                  sum_pct,
                  high_count,
                  short_form_count,
                  coach_labels,
                  coach_sum_pct,
                  coach_sample_cnt,
                  coach_high_cnt
                FROM crowding_stop_rollups
                WHERE route_id IN (${routeIdSql})
                  AND tiploc IN (${fromTiplocSql})
                  ${monthRangeSql}
              `),
          isCoarseDow && isCoarseTimeBand
            ? db.execute(sql`
                SELECT
                  year_month,
                  coach_count,
                  sample_count,
                  sum_pct,
                  coach_labels,
                  coach_sum_pct,
                  coach_sample_cnt
                FROM crowding_month_profiles
                WHERE route_id IN (${routeIdSql})
                  AND tiploc IN (${fromTiplocSql})
                  ${monthOverviewWhereSql}
                  ${dowGrpWhereSql}
                  ${timeBandWhereSql}
              `)
            : db.execute(sql`
                SELECT
                  year_month,
                  coach_count,
                  sample_count,
                  sum_pct,
                  coach_labels,
                  coach_sum_pct,
                  coach_sample_cnt
                FROM crowding_stop_rollups
                WHERE route_id IN (${routeIdSql})
                  AND tiploc IN (${fromTiplocSql})
                  ${monthOverviewWhereSql}
                  ${dowWhereSql}
                  ${timeWhereSql}
              `),
          canonicalTiplocSql
            ? month === "all"
              ? db.execute(sql`
                  SELECT
                    tiploc,
                    coach_count,
                    sample_count,
                    sum_pct,
                    coach_labels,
                    coach_sum_pct,
                    coach_sample_cnt
                  FROM crowding_slot_profiles
                  WHERE route_id IN (${routeIdSql})
                    AND tiploc IN (${canonicalTiplocSql})
                    ${dowWhereSql}
                    ${timeWhereSql}
                `)
              : isCoarseDow && isCoarseTimeBand
                ? db.execute(sql`
                    SELECT
                      tiploc,
                      coach_count,
                      sample_count,
                      sum_pct,
                      coach_labels,
                      coach_sum_pct,
                      coach_sample_cnt
                    FROM crowding_month_profiles
                    WHERE route_id IN (${routeIdSql})
                      AND tiploc IN (${canonicalTiplocSql})
                      ${monthRangeSql}
                      ${dowGrpWhereSql}
                      ${timeBandWhereSql}
                  `)
                : db.execute(sql`
                    SELECT
                      tiploc,
                      coach_count,
                      sample_count,
                      sum_pct,
                      coach_labels,
                      coach_sum_pct,
                      coach_sample_cnt
                    FROM crowding_stop_rollups
                    WHERE route_id IN (${routeIdSql})
                      AND tiploc IN (${canonicalTiplocSql})
                      ${monthRangeSql}
                      ${dowWhereSql}
                      ${timeWhereSql}
                  `)
            : Promise.resolve({ rows: [] }),
          db.execute(sql`
            WITH corridor_uids AS (
              SELECT DISTINCT ON (sr.uid)
                sr.uid,
                sr.rid AS latest_rid,
                sr.toc_code
              FROM service_runs sr
              WHERE sr.route_id IN (${routeIdSql})
                AND sr.service_date >= ${cutoff14d}
                AND sr.toc_code NOT IN (${excludedTocs})
                AND NOT sr.is_cancelled
              ORDER BY sr.uid, sr.service_date DESC
            ),
            matched_uids AS (
              SELECT
                cu.uid,
                cu.latest_rid,
                cu.toc_code,
                p.avg_pct,
                p.p90_pct,
                p.sample_count
              FROM corridor_uids cu
              INNER JOIN crowding_uid_profiles p
                ON p.uid = cu.uid
                AND p.tiploc IN (${fromTiplocSql})
                AND p.dow_group = ${dow === "all" ? "weekday" : tripDowGroup}
              WHERE p.avg_pct IS NOT NULL
                AND p.sample_count >= 2
            )
            SELECT
              mu.uid,
              mu.latest_rid,
              mu.toc_code,
              COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_ts,
              mu.avg_pct,
              mu.p90_pct,
              mu.sample_count
            FROM matched_uids mu
            INNER JOIN service_stops s1
              ON s1.rid = mu.latest_rid
              AND s1.tiploc IN (${fromTiplocSql})
            ORDER BY dep_ts ASC NULLS LAST
          `),
        ]);

      const availableMonths = (
        availMonthsRes.rows as Array<{ year_month: string }>
      )
        .map((r) => String(r.year_month))
        .sort((a, b) => b.localeCompare(a));

      const slotRows = slotRes.rows as Array<Record<string, unknown>>;
      const monthRows = monthRes.rows as Array<Record<string, unknown>>;

      const matchesDow = (d: number) => {
        if (dow === "all") return true;
        if (dow === "weekday") return d >= 0 && d <= 4;
        if (dow === "weekend") return d === 5 || d === 6;
        const parsed = Number.parseInt(dow, 10);
        return Number.isFinite(parsed) ? d === parsed : true;
      };

      const matchesTime = (slot: number) => {
        if (timeBand === "all") return true;
        if (timeBand === "am_peak") return slot >= 14 && slot <= 19; // 07:00 - 09:59
        if (timeBand === "midday") return slot >= 20 && slot <= 31; // 10:00 - 15:59
        if (timeBand === "pm_peak") return slot >= 32 && slot <= 37; // 16:00 - 18:59
        if (timeBand === "evening") return slot >= 38; // 19:00+
        const parsedSlot = Number.parseInt(timeBand, 10);
        return Number.isFinite(parsedSlot) ? slot === parsedSlot : true;
      };

      let totalSamples = 0;
      let totalSumPct = 0;
      let totalHigh = 0;
      let totalShortForm = 0;

      // Pick dominant coach_count for clean per-carriage aggregation
      const countFreq = new Map<number, number>();
      for (const r of slotRows) {
        const d = Number(r.dow);
        const s = Number(r.slot_30m);
        if (!matchesDow(d) || !matchesTime(s)) continue;
        const cc = Number(r.coach_count ?? 0);
        if (cc > 0) {
          countFreq.set(cc, (countFreq.get(cc) ?? 0) + Number(r.sample_count ?? 0));
        }
      }
      const dominantCoachCount =
        Array.from(countFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

      let coachLabels: string[] | null = null;
      const coachSums = new Array<number>(dominantCoachCount).fill(0);
      const coachCnts = new Array<number>(dominantCoachCount).fill(0);
      const coachHighs = new Array<number>(dominantCoachCount).fill(0);

      type CoachBucket = {
        samples: number;
        sumPct: number;
        highCount: number;
        labels: string[] | null;
        cSums: number[];
        cCnts: number[];
      };
      const makeCoachBucket = (): CoachBucket => ({
        samples: 0,
        sumPct: 0,
        highCount: 0,
        labels: null,
        cSums: new Array(dominantCoachCount).fill(0),
        cCnts: new Array(dominantCoachCount).fill(0),
      });
      const addRowToCoachBucket = (
        bucket: CoachBucket,
        r: Record<string, unknown>,
        samples: number,
        sumPct: number,
      ) => {
        bucket.samples += samples;
        bucket.sumPct += sumPct;
        bucket.highCount += Number(r.high_count ?? 0);
        const labels = parsePgTextArray(r.coach_labels);
        const cSumArr = parsePgIntArray(r.coach_sum_pct);
        const cCntArr = parsePgIntArray(r.coach_sample_cnt);
        if (
          Number(r.coach_count) === dominantCoachCount &&
          cSumArr &&
          cCntArr &&
          cSumArr.length === dominantCoachCount
        ) {
          if (!bucket.labels && labels && labels.length === dominantCoachCount) {
            bucket.labels = labels;
          }
          for (let i = 0; i < dominantCoachCount; i++) {
            bucket.cSums[i] += cSumArr[i];
            bucket.cCnts[i] += cCntArr[i];
          }
        }
      };

      const timeBuckets = new Map<number, CoachBucket>();
      const dowBuckets = new Map<number, CoachBucket>();
      const monthBuckets = new Map<string, CoachBucket>();

      for (const r of monthRows) {
        const ym = String(r.year_month);
        const samples = Number(r.sample_count ?? 0);
        const sumPct = Number(r.sum_pct ?? 0);
        if (samples <= 0) continue;
        const mb = monthBuckets.get(ym) ?? makeCoachBucket();
        addRowToCoachBucket(mb, r, samples, sumPct);
        monthBuckets.set(ym, mb);
      }

      for (const r of slotRows) {
        const d = Number(r.dow);
        const s = Number(r.slot_30m);
        const samples = Number(r.sample_count ?? 0);
        const sumPct = Number(r.sum_pct ?? 0);
        if (samples <= 0) continue;

        // DoW series (respects month & timeBand)
        if (matchesTime(s)) {
          const dbkt = dowBuckets.get(d) ?? makeCoachBucket();
          addRowToCoachBucket(dbkt, r, samples, sumPct);
          dowBuckets.set(d, dbkt);
        }

        // Time-of-day series (respects month & dow)
        if (matchesDow(d)) {
          const tb = timeBuckets.get(s) ?? makeCoachBucket();
          addRowToCoachBucket(tb, r, samples, sumPct);
          timeBuckets.set(s, tb);
        }

        // Full filtered carriage summary
        if (!matchesDow(d) || !matchesTime(s)) continue;
        totalSamples += samples;
        totalSumPct += sumPct;
        totalHigh += Number(r.high_count ?? 0);
        totalShortForm += Number(r.short_form_count ?? 0);

        if (Number(r.coach_count) === dominantCoachCount && dominantCoachCount > 0) {
          const labels = parsePgTextArray(r.coach_labels);
          const cSumArr = parsePgIntArray(r.coach_sum_pct);
          const cCntArr = parsePgIntArray(r.coach_sample_cnt);
          const cHighArr = parsePgIntArray(r.coach_high_cnt);
          if (!coachLabels && labels && labels.length === dominantCoachCount) {
            coachLabels = labels;
          }
          if (cSumArr && cCntArr && cSumArr.length === dominantCoachCount) {
            for (let i = 0; i < dominantCoachCount; i++) {
              coachSums[i] += cSumArr[i];
              coachCnts[i] += cCntArr[i];
              coachHighs[i] += cHighArr?.[i] ?? 0;
            }
          }
        }
      }

  const carriages =
    dominantCoachCount > 0 && coachCnts.some((c) => c > 0)
      ? Array.from({ length: dominantCoachCount }, (_, i) => ({
          coachNumber: coachLabels?.[i] ?? String(i + 1),
          avgPct: coachCnts[i] > 0 ? Math.round(coachSums[i] / coachCnts[i]) : 0,
          busyRatePct:
            coachCnts[i] > 0
              ? Math.round((coachHighs[i] / coachCnts[i]) * 100)
              : 0,
          sampleCount: coachCnts[i],
        }))
      : [];

  const byTimeOfDay = Array.from(timeBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([slot]) => slot >= 10) // 05:00+
    .map(([slot, b]) => {
      const hasCoaches = b.cCnts.some((c) => c > 0);
      const coaches = hasCoaches
        ? b.cSums.map((sum, idx) => ({
            coachNumber: b.labels?.[idx] ?? coachLabels?.[idx] ?? String(idx + 1),
            avgPct: b.cCnts[idx] > 0 ? Math.round(sum / b.cCnts[idx]) : 0,
          }))
        : [];
      const coachAvgs = b.cCnts
        .map((c, idx) => (c > 0 ? Math.round(b.cSums[idx] / c) : null))
        .filter((v): v is number => v != null);
      return {
        slot30m: slot,
        label: slot30mLabel(slot),
        avgPct: Math.round(b.sumPct / b.samples),
        busyRatePct: b.samples > 0 ? Math.round((b.highCount / b.samples) * 100) : 0,
        busiestCoachPct: coachAvgs.length > 0 ? Math.max(...coachAvgs) : null,
        quietestCoachPct: coachAvgs.length > 0 ? Math.min(...coachAvgs) : null,
        sampleCount: b.samples,
        coaches,
      };
    });

  const buildBucketCoaches = (b: CoachBucket | undefined) => {
    if (!b || !b.cCnts.some((c) => c > 0)) return [];
    return b.cSums.map((sum, idx) => ({
      coachNumber: b.labels?.[idx] ?? coachLabels?.[idx] ?? String(idx + 1),
      avgPct: b.cCnts[idx] > 0 ? Math.round(sum / b.cCnts[idx]) : 0,
    }));
  };

  const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byDayOfWeek = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const b = dowBuckets.get(d);
    return {
      dow: d,
      label: dowLabels[d],
      avgPct: b && b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      busyRatePct:
        b && b.samples > 0 ? Math.round((b.highCount / b.samples) * 100) : 0,
      sampleCount: b?.samples ?? 0,
      coaches: buildBucketCoaches(b),
    };
  });

  const byMonth = Array.from(monthBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, b]) => ({
      yearMonth: ym,
      label: ym,
      avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      sampleCount: b.samples,
      coaches: buildBucketCoaches(b),
    }));

  const stationBuckets = new Map<string, CoachBucket>();
  for (const r of stationRollupRes.rows as Array<Record<string, unknown>>) {
    const tpl = String(r.tiploc);
    const samples = Number(r.sample_count ?? 0);
    const sumPct = Number(r.sum_pct ?? 0);
    if (samples <= 0) continue;
    const sb = stationBuckets.get(tpl) ?? makeCoachBucket();
    addRowToCoachBucket(sb, r, samples, sumPct);
    stationBuckets.set(tpl, sb);
  }

  const byStation = resolvedCanonical
    .map((cs) => {
      const b = stationBuckets.get(cs.tiploc);
      const st = resolveStation(cs.tiploc);
      if (!b || b.samples <= 0) return null;
      return {
        stopSeq: cs.stopSeq,
        tiploc: cs.tiploc,
        crs: st.crs,
        stationName: st.name,
        avgPct: Math.round(b.sumPct / b.samples),
        sampleCount: b.samples,
        isOrigin: fromTiplocSet.has(cs.tiploc),
        isDest: toTiplocSet.has(cs.tiploc),
        coaches: buildBucketCoaches(b),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const baseHeadline = computeHistoryHeadline({
    byTimeOfDay,
    carriages,
    byStation,
  });

  // Aggregate route-level quietest daytime slot & busiest/quietest day
  const daytimeSlots = byTimeOfDay.filter(
    (s) => s.slot30m >= 12 && s.slot30m <= 42 && s.sampleCount >= 3,
  );
  const quietestSlot =
    daytimeSlots.length > 0
      ? daytimeSlots.reduce((best, cur) =>
          cur.avgPct < best.avgPct ? cur : best,
        )
      : null;
  const nonZeroDays = byDayOfWeek.filter((d) => d.sampleCount > 0);
  const sortedDays = [...nonZeroDays].sort((a, b) => a.avgPct - b.avgPct);
  const headline = baseHeadline
    ? {
        ...baseHeadline,
        quietestSlotLabel: quietestSlot?.label ?? null,
        quietestPct: quietestSlot?.avgPct ?? null,
        busiestDay: sortedDays.at(-1)
          ? { label: sortedDays.at(-1)!.label, avgPct: sortedDays.at(-1)!.avgPct }
          : null,
        quietestDay: sortedDays[0]
          ? { label: sortedDays[0].label, avgPct: sortedDays[0].avgPct }
          : null,
      }
    : null;

  const tripSeen = new Set<string>();
  const trips: CorridorTripAggregateRow[] = [];
  for (const r of tripsRes.rows as Array<Record<string, unknown>>) {
    const depTs = r.dep_ts ? new Date(String(r.dep_ts)) : null;
    if (!depTs || Number.isNaN(depTs.getTime())) continue;
    const info = getUkSlotInfo(depTs);
    if (!matchesTime(info.slot30m)) continue;
    const uid = String(r.uid);
    if (tripSeen.has(uid)) continue;
    tripSeen.add(uid);
    const tocCode = String(r.toc_code ?? "UNK");
    trips.push({
      uid,
      depTimeHm: info.hmLabel,
      tocCode,
      operatorShortName: resolveOperator(tocCode).shortName,
      avgPct: Number(r.avg_pct ?? 0),
      p90Pct: r.p90_pct != null ? Number(r.p90_pct) : null,
      sampleCount: Number(r.sample_count ?? 0),
      latestRid: r.latest_rid ? String(r.latest_rid) : null,
    });
  }
  trips.sort((a, b) => a.depTimeHm.localeCompare(b.depTimeHm));

  return {
    from: { code: fromCode, name: fromResolved.name, crs: fromResolved.crs },
    to: { code: toCode, name: toResolved.name, crs: toResolved.crs },
    filters: { dow, timeBand, month },
    availableMonths,
    totalSamples,
    overallAvgPct:
      totalSamples > 0 ? Math.round(totalSumPct / totalSamples) : null,
    busyRatePct:
      totalSamples > 0 ? Math.round((totalHigh / totalSamples) * 100) : null,
    shortFormRatePct:
      totalSamples > 0 ? Math.round((totalShortForm / totalSamples) * 100) : null,
    carriages,
    byTimeOfDay,
    byDayOfWeek,
    byMonth,
    byStation,
    trips,
    headline,
    originStation,
    destStation,
  };
    },
    { ttlSec: 1800, swrSec: 3600 },
  );
}

const DAY_KEY_TO_DOWS: Record<string, number[]> = {
  mon: [0],
  tue: [1],
  wed: [2],
  thu: [3],
  fri: [4],
  sat: [5],
  sun: [6],
  twt: [1, 2, 3],
  weekday: [0, 1, 2, 3, 4],
};

function matchesStationDowFilter(d: number, dowFilter: string): boolean {
  if (dowFilter === "all") return true;
  if (dowFilter === "weekday") return d >= 0 && d <= 4;
  if (dowFilter === "weekend") return d === 5 || d === 6;
  const parsed = Number.parseInt(dowFilter, 10);
  return Number.isFinite(parsed) ? d === parsed : true;
}

function matchesSlot15mTimeBand(s15: number, timeBand: string): boolean {
  if (timeBand === "all") return true;
  if (timeBand === "am_peak") return s15 >= 28 && s15 <= 39; // 07:00 - 09:59
  if (timeBand === "midday") return s15 >= 40 && s15 <= 63; // 10:00 - 15:59
  if (timeBand === "pm_peak") return s15 >= 64 && s15 <= 75; // 16:00 - 18:59
  if (timeBand === "evening") return s15 >= 76; // 19:00+
  return true;
}

export async function getStationCrowdingDetail({
  stationQuery,
  dow = "all",
  timeBand = "all",
  month = "all",
}: {
  stationQuery: string;
  dow?: string;
  timeBand?: string;
  month?: string;
}): Promise<StationCrowdingDetailResult | null> {
  const st = resolveStationFromQuery(stationQuery);
  if (!st) return null;

  const code = st.crs ?? st.tiploc;
  return cachedQuery(
    `station:detail:${code}:${dow}:${timeBand}:${month}`,
    async () => {
      const tiplocs = getTiplocsForStationCode(code);
      const tflMap = resolveTflMapping(code) ?? resolveTflMapping(st.tiploc);
      const allTiplocs = Array.from(
        new Set([...tiplocs, ...(tflMap?.tiplocs ?? [])]),
      );
      const tplSql = sql.join(
        allTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );

      const [liveRes, profRes] = await Promise.all([
        db.execute(sql`
          SELECT percentage_of_baseline, time_local, updated_at
          FROM station_live_crowding
          WHERE tiploc IN (${tplSql})
          ORDER BY updated_at DESC
          LIMIT 1
        `),
        db.execute(sql`
          SELECT source, period_key, dow_group, slot_15m, sample_count, avg_crowding_pct
          FROM station_crowding_profiles
          WHERE tiploc IN (${tplSql})
            AND avg_crowding_pct IS NOT NULL
        `),
      ]);

      const realNow = new Date();
      const liveRow = liveRes.rows[0] as Record<string, unknown> | undefined;
      const liveUpdatedAt = liveRow?.updated_at
        ? new Date(String(liveRow.updated_at))
        : null;
      const isFreshLive =
        liveUpdatedAt != null &&
        realNow.getTime() - liveUpdatedAt.getTime() < 25 * 60_000;

      const allRows = profRes.rows as Array<Record<string, unknown>>;
      const sourcesPresent = new Set<string>(allRows.map((r) => String(r.source)));

      // Monthly curve & available months come from monthly-granular sources
      const monthSource = sourcesPresent.has("rdm_rollups")
        ? "rdm_rollups"
        : sourcesPresent.has("darwin_stops")
          ? "darwin_stops"
          : null;

      const availableMonths = monthSource
        ? Array.from(
            new Set(
              allRows
                .filter(
                  (r) =>
                    String(r.source) === monthSource &&
                    /^\d{4}-\d{2}$/.test(String(r.period_key)),
                )
                .map((r) => String(r.period_key)),
            ),
          ).sort((a, b) => b.localeCompare(a))
        : [];

      let tflBaselineMaxPct = 0;
      for (const r of allRows) {
        if (String(r.source) === "tfl_baseline") {
          tflBaselineMaxPct = Math.max(
            tflBaselineMaxPct,
            Number(r.avg_crowding_pct ?? 0),
          );
        }
      }
      const activeCurveSource =
        month !== "all" && monthSource
          ? monthSource
          : pickPreferredStationProfileSource({
              hasNumbat: sourcesPresent.has("tfl_numbat"),
              hasTflBaseline: sourcesPresent.has("tfl_baseline"),
              tflBaselineMaxPct,
              hasRdmRollups: sourcesPresent.has("rdm_rollups"),
              hasDarwinStops: sourcesPresent.has("darwin_stops"),
            });

      const stepMinutes: 15 | 30 | 60 =
        activeCurveSource === "rdm_rollups" ? 30 : 15;

      const timeBuckets = new Map<number, { weightedSum: number; weight: number }>();
      const dowBuckets = new Map<number, { weightedSum: number; weight: number }>();
      const monthBuckets = new Map<string, { weightedSum: number; weight: number }>();
      const dayTimeBuckets = Array.from(
        { length: 7 },
        () => new Map<number, { weightedSum: number; weight: number }>(),
      );
      let overallWeighted = 0;
      let overallWeight = 0;

      for (const r of allRows) {
        const src = String(r.source);
        const pk = String(r.period_key);
        const dg = String(r.dow_group).toLowerCase();
        const s15 = Number(r.slot_15m);
        const pct = Number(r.avg_crowding_pct);
        const weight = Math.max(1, Number(r.sample_count ?? 1));
        const dows = DAY_KEY_TO_DOWS[dg];
        if (!dows || !Number.isFinite(pct) || s15 < 20 || s15 > 95) continue;

        // Month breakdown (from monthSource, respects dow, timeBand & optional year filter)
        if (
          src === monthSource &&
          /^\d{4}-\d{2}$/.test(pk) &&
          (month.length === 4 ? pk.startsWith(`${month}-`) : true)
        ) {
          if (
            matchesSlot15mTimeBand(s15, timeBand) &&
            dows.some((d) => matchesStationDowFilter(d, dow))
          ) {
            const mb = monthBuckets.get(pk) ?? { weightedSum: 0, weight: 0 };
            mb.weightedSum += pct * weight;
            mb.weight += weight;
            monthBuckets.set(pk, mb);
          }
        }

        if (src !== activeCurveSource) continue;
        if (
          month !== "all" &&
          (month.length === 4 ? !pk.startsWith(`${month}-`) : pk !== month)
        ) {
          continue;
        }

        // Accumulate per-weekday curves regardless of dow filter for Overlay / 7-panels comparison
        for (const d of dows) {
          const dtMap = dayTimeBuckets[d];
          if (dtMap) {
            const prev = dtMap.get(s15) ?? { weightedSum: 0, weight: 0 };
            prev.weightedSum += pct * weight;
            prev.weight += weight;
            dtMap.set(s15, prev);
          }
        }

        // Day-of-week breakdown (respects month & timeBand)
        if (matchesSlot15mTimeBand(s15, timeBand)) {
          for (const d of dows) {
            const dbkt = dowBuckets.get(d) ?? { weightedSum: 0, weight: 0 };
            dbkt.weightedSum += pct * weight;
            dbkt.weight += weight;
            dowBuckets.set(d, dbkt);
          }
        }

        // Time-of-day breakdown (respects month & dow filter; expand matching days cleanly)
        const matchingDowsCount = dows.filter((d) =>
          matchesStationDowFilter(d, dow),
        ).length;
        if (matchingDowsCount > 0) {
          const effWeight = weight * matchingDowsCount;
          const tb = timeBuckets.get(s15) ?? { weightedSum: 0, weight: 0 };
          tb.weightedSum += pct * effWeight;
          tb.weight += effWeight;
          timeBuckets.set(s15, tb);

          if (matchesSlot15mTimeBand(s15, timeBand)) {
            overallWeighted += pct * effWeight;
            overallWeight += effWeight;
          }
        }
      }

      const byTimeOfDay = Array.from(timeBuckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([s15, b]) => {
          const minuteOfDay = s15 * 15;
          return {
            slot: s15,
            minuteOfDay,
            label: `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(minuteOfDay % 60).padStart(2, "0")}`,
            avgPct: b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
            sampleCount: b.weight,
          };
        });

      const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const byDayOfWeek = [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const b = dowBuckets.get(d);
        return {
          dow: d,
          label: dowLabels[d],
          avgPct: b && b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
          sampleCount: b?.weight ?? 0,
        };
      });

      const byDayTimeCurves = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        dow: d,
        label: dowLabels[d],
        points: Array.from(dayTimeBuckets[d].entries())
          .sort((a, b) => a[0] - b[0])
          .map(([s15, b]) => {
            const minuteOfDay = s15 * 15;
            return {
              slot: s15,
              minuteOfDay,
              label: `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(minuteOfDay % 60).padStart(2, "0")}`,
              avgPct: b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
            };
          }),
      }));

      const todayDow = getUkSlotInfo(realNow).dow;

      const byMonth = Array.from(monthBuckets.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([ym, b]) => ({
          yearMonth: ym,
          label: ym,
          avgPct: b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
          sampleCount: b.weight,
        }));

      const tflLivePct =
        isFreshLive && liveRow?.percentage_of_baseline != null
          ? Number(liveRow.percentage_of_baseline)
          : null;
      const darwinLive =
        tflLivePct == null
          ? await fetchRecentDarwinStationLive(allTiplocs, realNow)
          : null;

      return {
        station: { code, name: st.name, crs: st.crs },
        filters: { dow, timeBand, month },
        livePct: tflLivePct ?? darwinLive?.pct ?? null,
        liveUpdatedLabel:
          tflLivePct != null && liveRow?.time_local
            ? String(liveRow.time_local).slice(11, 16)
            : darwinLive?.updatedLabel ?? null,
        liveSource:
          tflLivePct != null
            ? "tfl_live"
            : darwinLive != null
              ? "darwin_live"
              : null,
        source: activeCurveSource as StationCrowdingDetailResult["source"],
        stepMinutes,
        availableMonths,
        overallAvgPct:
          overallWeight > 0 ? Math.round(overallWeighted / overallWeight) : null,
        byTimeOfDay,
        byDayOfWeek,
        byMonth,
        todayDow,
        byDayTimeCurves,
      };
    },
    { ttlSec: 300, swrSec: 600 },
  );
}

export async function getCrowdingHubData(cityId?: string | null): Promise<{
  activePerCarriageTrains: Array<{
    rid: string;
    tocCode: string;
    operatorShortName: string;
    originName: string;
    destName: string;
    liveLoadingPct: number;
    coachCount: number;
    coaches: CoachCrowdingPoint[];
    weighedAtName: string | null;
  }>;
  operatorStats: Array<{
    tocCode: string;
    name: string;
    tier: "Per-carriage" | "Whole-train" | "Formation only";
    runs7d: number;
    stopsWithLoading7d: number;
    avgPct: number | null;
  }>;
}> {
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `crowding:hub:v1:${normalizedCityId}`,
    async () => {
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      const cityFilterSql =
        activeCity && cityTiplocs.length > 0
          ? (() => {
              const arr = sql`ARRAY[${sql.join(
                cityTiplocs.map((t) => sql`${t}`),
                sql`, `,
              )}]::text[]`;
              return sql`AND (
                sr.origin_tiploc = ANY(${arr})
                OR sr.dest_tiploc = ANY(${arr})
                OR EXISTS (
                  SELECT 1
                  FROM service_stops ss
                  WHERE ss.rid = sr.rid
                    AND ss.is_cancelled = false
                    AND ss.tiploc = ANY(${arr})
                )
              )`;
            })()
          : sql``;
      const [activeRes, snapRes] = await Promise.all([
        activeCity && cityTiplocs.length === 0
          ? Promise.resolve({ rows: [] })
          : db.execute(sql`
              SELECT
                sr.rid,
                sr.toc_code,
                sr.origin_tiploc,
                sr.dest_tiploc,
                sr.live_loading_pct,
                sr.live_loading_coaches,
                sr.live_loading_tiploc,
                sr.carriage_count
              FROM service_runs sr
              WHERE sr.live_loading_coaches IS NOT NULL
                AND sr.status = 'running'
                AND sr.live_loading_updated_at >= NOW() - INTERVAL '20 minutes'
                ${cityFilterSql}
              ORDER BY sr.live_loading_updated_at DESC
              LIMIT 8
            `),
        db.execute(sql`
          SELECT payload
          FROM crowding_network_snapshots
          WHERE key = 'hub_operators'
          LIMIT 1
        `),
      ]);

      const activePerCarriageTrains = (
        activeRes.rows as Array<Record<string, unknown>>
      ).map((r) => {
        const toc = String(r.toc_code);
        const coachesRaw = Array.isArray(r.live_loading_coaches)
          ? (r.live_loading_coaches as Array<{ coachNumber: string; loadingPct: number }>)
          : [];
        return {
          rid: String(r.rid),
          tocCode: toc,
          operatorShortName: resolveOperator(toc).shortName,
          originName: resolveStation(String(r.origin_tiploc)).name,
          destName: resolveStation(String(r.dest_tiploc)).name,
          liveLoadingPct: Number(r.live_loading_pct ?? 0),
          coachCount: coachesRaw.length || Number(r.carriage_count ?? 0),
          coaches: coachesRaw.map((c) => ({
            coachNumber: c.coachNumber,
            loadingPct: c.loadingPct,
          })),
          weighedAtName: r.live_loading_tiploc
            ? resolveStation(String(r.live_loading_tiploc)).name
            : null,
        };
      });

      const snapPayload = (
        snapRes.rows[0] as { payload?: unknown } | undefined
      )?.payload;
      let snapRows: HubOperatorSnapshotRow[] = Array.isArray(snapPayload)
        ? (snapPayload as HubOperatorSnapshotRow[])
        : [];

      if (snapRows.length === 0) {
        const fallbackRes = await db.execute(sql`
          SELECT
            c.toc_code,
            SUM(c.sample_count)::bigint AS stops_with_load,
            COALESCE(SUM(c.sample_count) FILTER (WHERE c.coach_sum_pct IS NOT NULL), 0)::bigint AS coach_samples,
            ROUND(SUM(c.sum_pct)::numeric / NULLIF(SUM(c.sample_count), 0))::int AS avg_pct
          FROM crowding_slot_profiles c
          WHERE c.sample_count > 0
          GROUP BY c.toc_code
          ORDER BY coach_samples DESC, stops_with_load DESC
        `);
        snapRows = (fallbackRes.rows as Array<Record<string, unknown>>).map(
          (r) => ({
            tocCode: String(r.toc_code),
            stopsWithLoad: Number(r.stops_with_load ?? 0),
            coachSamples: Number(r.coach_samples ?? 0),
            avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
          }),
        );
      }

      const operatorStats = mapHubOperatorSnapshotRows(snapRows);

      return { activePerCarriageTrains, operatorStats };
    },
    { ttlSec: 30, swrSec: 120 },
  );
}

export interface HomeLivePreviewTrain {
  rid: string;
  tocCode: string;
  operatorShortName: string;
  originName: string;
  destName: string;
  corridorSlug: string;
  depTimeHm: string;
  liveLoadingPct: number;
  coachCount: number;
  coaches: CoachCrowdingPoint[];
  weighedAtName: string | null;
  quietestCoach: { coachNumber: string; loadingPct: number } | null;
}

export function selectDiversePreviewTrains(
  candidates: ReadonlyArray<Omit<HomeLivePreviewTrain, "quietestCoach">>,
  limit = 4,
): HomeLivePreviewTrain[] {
  if (candidates.length === 0 || limit <= 0) return [];

  const withQuietest = (
    c: Omit<HomeLivePreviewTrain, "quietestCoach">,
  ): HomeLivePreviewTrain => {
    let quietestCoach: { coachNumber: string; loadingPct: number } | null = null;
    if (c.coaches.length >= 2) {
      let min = c.coaches[0];
      let max = c.coaches[0];
      for (const coach of c.coaches) {
        if (coach.loadingPct < min.loadingPct) min = coach;
        if (coach.loadingPct > max.loadingPct) max = coach;
      }
      if (max.loadingPct - min.loadingPct >= 8) {
        quietestCoach = {
          coachNumber: min.coachNumber,
          loadingPct: min.loadingPct,
        };
      }
    }
    return { ...c, quietestCoach };
  };

  const hasMultiCoach = (c: Omit<HomeLivePreviewTrain, "quietestCoach">) =>
    c.coaches.length >= 3;

  const sorted = [...candidates].sort((a, b) => {
    const aMulti = hasMultiCoach(a) ? 1 : 0;
    const bMulti = hasMultiCoach(b) ? 1 : 0;
    if (aMulti !== bMulti) return bMulti - aMulti;
    return b.coaches.length - a.coaches.length;
  });

  const picked: HomeLivePreviewTrain[] = [];
  const pickedRids = new Set<string>();
  const usedCorridors = new Set<string>();
  const usedTocs = new Set<string>();

  // Pass 1: unique operator + unique corridor
  for (const c of sorted) {
    if (picked.length >= limit) break;
    const corridorKey = `${c.originName}->${c.destName}`;
    if (usedCorridors.has(corridorKey) || usedTocs.has(c.tocCode)) continue;
    picked.push(withQuietest(c));
    pickedRids.add(c.rid);
    usedCorridors.add(corridorKey);
    usedTocs.add(c.tocCode);
  }

  // Pass 2: unique corridor (allow repeat operator)
  for (const c of sorted) {
    if (picked.length >= limit) break;
    if (pickedRids.has(c.rid)) continue;
    const corridorKey = `${c.originName}->${c.destName}`;
    if (usedCorridors.has(corridorKey)) continue;
    picked.push(withQuietest(c));
    pickedRids.add(c.rid);
    usedCorridors.add(corridorKey);
  }

  // Pass 3: fill remaining if pool is tiny
  for (const c of sorted) {
    if (picked.length >= limit) break;
    if (pickedRids.has(c.rid)) continue;
    picked.push(withQuietest(c));
    pickedRids.add(c.rid);
  }

  return picked;
}

function formatPreviewDepHm(val: unknown): string {
  if (!val) return "-";
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export async function getHomeLivePreviewTrains(
  cityId?: string | null,
  limit = 4,
): Promise<HomeLivePreviewTrain[]> {
  const normalizedCityId = parseSiteCityId(cityId);
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit)));
  const activeCity = getSiteCityById(normalizedCityId);

  return cachedQuery(
    `home:live-preview:v1:${normalizedCityId}:${safeLimit}`,
    async () => {
      const excludedTocs = sqlExcludedTocs();
      const mapRow = (
        r: Record<string, unknown>,
      ): Omit<HomeLivePreviewTrain, "quietestCoach"> => {
        const toc = String(r.toc_code);
        const coachesRaw = Array.isArray(r.live_loading_coaches)
          ? (r.live_loading_coaches as Array<{
              coachNumber: string;
              loadingPct: number;
            }>)
          : [];
        const originName = resolveStation(String(r.origin_tiploc)).name;
        const destName = resolveStation(String(r.dest_tiploc)).name;
        return {
          rid: String(r.rid),
          tocCode: toc,
          operatorShortName: resolveOperator(toc).shortName,
          originName,
          destName,
          corridorSlug: buildCorridorSlug(originName, destName),
          depTimeHm: formatPreviewDepHm(
            r.actual_departure ?? r.scheduled_departure,
          ),
          liveLoadingPct: Math.max(
            0,
            Math.min(100, Math.round(Number(r.live_loading_pct ?? 0))),
          ),
          coachCount: coachesRaw.length || Number(r.carriage_count ?? 0),
          coaches: coachesRaw.map((c) => ({
            coachNumber: String(c.coachNumber),
            loadingPct: Math.max(0, Math.min(100, Math.round(Number(c.loadingPct)))),
          })),
          weighedAtName: r.live_loading_tiploc
            ? resolveStation(String(r.live_loading_tiploc)).name
            : null,
        };
      };

      const fetchCandidates = async (
        tiplocs: string[] | null,
        requirePerCarriage: boolean,
      ): Promise<Array<Omit<HomeLivePreviewTrain, "quietestCoach">>> => {
        const cityFilterSql =
          tiplocs && tiplocs.length > 0
            ? (() => {
                const arr = sql`ARRAY[${sql.join(
                  tiplocs.map((t) => sql`${t}`),
                  sql`, `,
                )}]::text[]`;
                return sql`AND (
                  sr.origin_tiploc = ANY(${arr})
                  OR sr.dest_tiploc = ANY(${arr})
                  OR EXISTS (
                    SELECT 1
                    FROM service_stops ss
                    WHERE ss.rid = sr.rid
                      AND ss.is_cancelled = false
                      AND ss.tiploc = ANY(${arr})
                  )
                )`;
              })()
            : sql``;
        const loadFilterSql = requirePerCarriage
          ? sql`AND sr.live_loading_coaches IS NOT NULL`
          : sql`AND sr.live_loading_pct IS NOT NULL`;

        const res = await db.execute(sql`
          SELECT
            sr.rid,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.scheduled_departure,
            sr.actual_departure,
            sr.live_loading_pct,
            sr.live_loading_coaches,
            sr.live_loading_tiploc,
            sr.carriage_count
          FROM service_runs sr
          WHERE sr.status = 'running'
            AND sr.is_cancelled = false
            AND sr.live_loading_updated_at >= NOW() - INTERVAL '30 minutes'
            AND sr.toc_code NOT IN (${excludedTocs})
            ${loadFilterSql}
            ${cityFilterSql}
          ORDER BY sr.live_loading_updated_at DESC
          LIMIT 32
        `);
        return (res.rows as Array<Record<string, unknown>>).map(mapRow);
      };

      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length > 0) {
        const cityRows = await fetchCandidates(cityTiplocs, true);
        if (cityRows.length > 0) {
          return selectDiversePreviewTrains(cityRows, safeLimit);
        }
      }

      const nationalCoachRows = await fetchCandidates(null, true);
      if (nationalCoachRows.length > 0) {
        return selectDiversePreviewTrains(nationalCoachRows, safeLimit);
      }

      const nationalTrainRows = await fetchCandidates(null, false);
      return selectDiversePreviewTrains(nationalTrainRows, safeLimit);
    },
    { ttlSec: 30, swrSec: 120 },
  );
}
