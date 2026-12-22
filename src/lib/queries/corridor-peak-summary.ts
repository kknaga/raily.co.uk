import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import { resolveOperator } from "@/lib/rail/operators";
import { getTiplocsForStationCode } from "@/lib/rail/stations";
import {
  describeUkTravelDay,
  formatPeakSummaryDayHeading,
  getHistoricalDemandContext,
  getSameMonthYearMonths,
  type UkCalendarRegion,
  type UkSpecialDayKind,
} from "@/lib/rail/uk-calendar";

export { formatPeakSummaryDayHeading };
import { getCorridorRouteIds } from "./crowding";

export interface PeakSlotRollupRow {
  dow: number;
  slot_30m: number;
  toc_code?: string;
  sample_count: number;
  sum_pct: number;
  high_count: number;
  very_high_count: number;
}

export interface CorridorPeakWindow {
  startSlot30m: number;
  endSlot30m: number; // exclusive (e.g. 18 => 09:00)
  startHm: string;
  endHm: string;
  label: string;
  focusHm: string;
  avgPct: number;
  peakSlotAvgPct: number;
  highRatePct: number;
  nearFullRatePct: number;
  sampleCount: number;
}

export type CorridorPeakSeverity = "shutdown" | "quiet" | "moderate" | "busy";

export interface CorridorDayPeakSummary {
  serviceDate: string;
  dayName: string;
  dayShort: string;
  region: UkCalendarRegion;
  specialKind: UkSpecialDayKind;
  specialLabel: string | null;
  impactNote: string | null;
  isHolidayPattern: boolean;
  severity: CorridorPeakSeverity;
  peakWindows: CorridorPeakWindow[];
  peakAvgPct: number | null;
  peakHighRatePct: number | null;
  peakNearFullRatePct: number | null;
  totalSamples: number;
  usedFallbackDow: boolean;
}

const CREDIBILITY_K = 6;
const BANK_HOLIDAY_SAT_FALLBACK_FACTOR = 0.85;
const LOGIT_SCALE = 8;
const MIN_DISPLAY_SLOT = 10; // 05:00
const MAX_DISPLAY_SLOT = 47; // 23:30–00:00
const MIN_TOTAL_SAMPLES = 8;
const MIN_DISTINCT_SLOTS = 2;

const MAJOR_SCOTTISH_CRS = new Set([
  "EDB",
  "HYM",
  "GLC",
  "GLQ",
  "ABD",
  "DEE",
  "INV",
  "STG",
  "PTH",
  "FKG",
  "FKK",
  "AYR",
  "PYG",
  "KMK",
  "DMF",
  "MLG",
  "OBN",
  "FTW",
  "DUN",
]);

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function clampPct(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

function sigmoid(x: number): number {
  if (x >= 20) return 1;
  if (x <= -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

function slot30mToHm(slot: number): string {
  if (slot >= 48) return "00:00";
  const clamped = Math.max(0, Math.floor(slot));
  const hh = Math.floor(clamped / 2);
  const mm = clamped % 2 === 0 ? "00" : "30";
  return `${String(hh).padStart(2, "0")}:${mm}`;
}

/**
 * Detects whether a corridor should follow Scotland or England & Wales bank holiday
 * and school vacation calendars.
 */
export function detectCorridorCalendarRegion(
  fromCode: string,
  toCode: string,
  tocCodes?: ReadonlyArray<string>,
): UkCalendarRegion {
  const knownTocs = (tocCodes ?? [])
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t && t !== "UNK");

  if (knownTocs.length > 0) {
    return knownTocs.every(
      (toc) => resolveOperator(toc).ppmSector === "scotland",
    )
      ? "scotland"
      : "england_wales";
  }

  const fromUp = fromCode.trim().toUpperCase();
  const toUp = toCode.trim().toUpperCase();
  if (MAJOR_SCOTTISH_CRS.has(fromUp) && MAJOR_SCOTTISH_CRS.has(toUp)) {
    return "scotland";
  }
  return "england_wales";
}

/**
 * Smoothly shifts an empirical tail exceedance rate (e.g. >=70% or >=85%) when the
 * calendar demand multiplier adjusts the expected mean crowding level.
 */
export function shiftExceedanceRate({
  baseRate,
  baseAvgPct,
  adjustedAvgPct,
  thresholdPct,
}: {
  baseRate: number;
  baseAvgPct: number;
  adjustedAvgPct: number;
  thresholdPct: number;
}): number {
  const safeBase = clamp01(Number.isFinite(baseRate) ? baseRate : 0);
  const delta = adjustedAvgPct - baseAvgPct;
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) {
    return safeBase;
  }

  if (safeBase <= 0.02) {
    if (delta <= 0) return safeBase;
    if (adjustedAvgPct < thresholdPct - 18) return 0;
    const baseLogit = Math.max(
      Math.log(0.05 / 0.95),
      (baseAvgPct - thresholdPct) / LOGIT_SCALE - 1.2,
    );
    return clamp01(sigmoid(baseLogit + delta / LOGIT_SCALE));
  }

  if (safeBase >= 0.98) {
    if (delta >= 0) return safeBase;
    const baseLogit = Math.min(
      Math.log(0.95 / 0.05),
      (baseAvgPct - thresholdPct) / LOGIT_SCALE + 1.2,
    );
    return clamp01(sigmoid(baseLogit + delta / LOGIT_SCALE));
  }

  const baseLogit = Math.log(safeBase / (1 - safeBase));
  return clamp01(sigmoid(baseLogit + delta / LOGIT_SCALE));
}

interface SlotAgg {
  samples: number;
  sumPct: number;
  highCount: number;
  veryHighCount: number;
}

interface ComputedSlot {
  slot30m: number;
  samples: number;
  adjustedAvgPct: number;
  highRate: number;
  veryHighRate: number;
}

function aggregateBySlot(rows: ReadonlyArray<PeakSlotRollupRow>): Map<number, SlotAgg> {
  const map = new Map<number, SlotAgg>();
  for (const r of rows) {
    const slot = Number(r.slot_30m);
    if (
      !Number.isFinite(slot) ||
      slot < MIN_DISPLAY_SLOT ||
      slot > MAX_DISPLAY_SLOT
    ) {
      continue;
    }
    const n = Number(r.sample_count ?? 0);
    if (!Number.isFinite(n) || n <= 0) continue;
    const cur = map.get(slot) ?? {
      samples: 0,
      sumPct: 0,
      highCount: 0,
      veryHighCount: 0,
    };
    cur.samples += n;
    cur.sumPct += Number(r.sum_pct ?? 0);
    cur.highCount += Math.max(0, Math.min(n, Number(r.high_count ?? 0)));
    cur.veryHighCount += Math.max(0, Math.min(n, Number(r.very_high_count ?? 0)));
    map.set(slot, cur);
  }
  return map;
}

function sumAggSamples(map: Map<number, SlotAgg>): number {
  let total = 0;
  for (const v of map.values()) total += v.samples;
  return total;
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function blendSlotSeries({
  sameMonthRows,
  allYearRows,
  serviceDate,
  region,
  extraMultiplier,
}: {
  sameMonthRows: ReadonlyArray<PeakSlotRollupRow>;
  allYearRows: ReadonlyArray<PeakSlotRollupRow>;
  serviceDate: string;
  region: UkCalendarRegion;
  extraMultiplier: number;
}): ComputedSlot[] {
  const monthMap = aggregateBySlot(sameMonthRows);
  const allMap = aggregateBySlot(allYearRows);
  const slotKeys = Array.from(
    new Set([...monthMap.keys(), ...allMap.keys()]),
  ).sort((a, b) => a - b);

  const out: ComputedSlot[] = [];
  for (const slot30m of slotKeys) {
    const m = monthMap.get(slot30m);
    const a = allMap.get(slot30m);
    const nM = m?.samples ?? 0;
    const nA = a?.samples ?? 0;
    if (nM <= 0 && nA <= 0) continue;

    const w = nM > 0 ? nM / (nM + CREDIBILITY_K) : 0;
    const mAvg = nM > 0 ? m!.sumPct / nM : 0;
    const aAvg = nA > 0 ? a!.sumPct / nA : 0;
    const baseAvg = nM > 0 && nA > 0 ? w * mAvg + (1 - w) * aAvg : nM > 0 ? mAvg : aAvg;

    const mHigh = nM > 0 ? m!.highCount / nM : 0;
    const aHigh = nA > 0 ? a!.highCount / nA : 0;
    const baseHigh = nM > 0 && nA > 0 ? w * mHigh + (1 - w) * aHigh : nM > 0 ? mHigh : aHigh;

    const mVeryHigh = nM > 0 ? m!.veryHighCount / nM : 0;
    const aVeryHigh = nA > 0 ? a!.veryHighCount / nA : 0;
    const baseVeryHigh =
      nM > 0 && nA > 0
        ? w * mVeryHigh + (1 - w) * aVeryHigh
        : nM > 0
          ? mVeryHigh
          : aVeryHigh;

    const ctx = getHistoricalDemandContext(serviceDate, slot30m, { region });
    const adjustedAvgPct = Math.max(
      0,
      Math.min(100, baseAvg * ctx.scaleFactor * extraMultiplier),
    );
    const highRate = shiftExceedanceRate({
      baseRate: baseHigh,
      baseAvgPct: baseAvg,
      adjustedAvgPct,
      thresholdPct: 70,
    });
    const rawVeryHigh = shiftExceedanceRate({
      baseRate: baseVeryHigh,
      baseAvgPct: baseAvg,
      adjustedAvgPct,
      thresholdPct: 85,
    });
    const veryHighRate = Math.min(highRate, rawVeryHigh);

    // crowding_slot_profiles subsumes crowding_stop_rollups, so use max rather than sum.
    out.push({
      slot30m,
      samples: Math.max(nA, nM),
      adjustedAvgPct,
      highRate,
      veryHighRate,
    });
  }

  return out;
}

function summarizeRun(slots: ComputedSlot[]): CorridorPeakWindow {
  const startSlot30m = slots[0].slot30m;
  const endSlot30m = slots[slots.length - 1].slot30m + 1;
  const startHm = slot30mToHm(startSlot30m);
  const endHm = slot30mToHm(endSlot30m);

  let totalSamples = 0;
  let weightedAvg = 0;
  let weightedHigh = 0;
  let weightedVeryHigh = 0;
  let peakSlot = slots[0];

  for (const s of slots) {
    totalSamples += s.samples;
    weightedAvg += s.adjustedAvgPct * s.samples;
    weightedHigh += s.highRate * s.samples;
    weightedVeryHigh += s.veryHighRate * s.samples;
    if (
      s.adjustedAvgPct > peakSlot.adjustedAvgPct ||
      (s.adjustedAvgPct === peakSlot.adjustedAvgPct &&
        s.veryHighRate > peakSlot.veryHighRate)
    ) {
      peakSlot = s;
    }
  }

  const avgPct = totalSamples > 0 ? clampPct(weightedAvg / totalSamples) : 0;
  const highRatePct =
    totalSamples > 0 ? clampPct((weightedHigh / totalSamples) * 100) : 0;
  const nearFullRatePct =
    totalSamples > 0
      ? Math.min(highRatePct, clampPct((weightedVeryHigh / totalSamples) * 100))
      : 0;

  return {
    startSlot30m,
    endSlot30m,
    startHm,
    endHm,
    label: `${startHm}–${endHm}`,
    focusHm: slot30mToHm(peakSlot.slot30m),
    avgPct,
    peakSlotAvgPct: clampPct(peakSlot.adjustedAvgPct),
    highRatePct,
    nearFullRatePct,
    sampleCount: totalSamples,
  };
}

/**
 * Pure calendar-aware corridor peak window & near-full frequency computation.
 */
export function computeCorridorDayPeakSummary({
  serviceDate,
  region,
  sameMonthRows,
  allYearRows,
  fallbackWeekdayRows,
}: {
  serviceDate: string;
  region: UkCalendarRegion;
  sameMonthRows: ReadonlyArray<PeakSlotRollupRow>;
  allYearRows: ReadonlyArray<PeakSlotRollupRow>;
  fallbackWeekdayRows?: ReadonlyArray<PeakSlotRollupRow>;
}): CorridorDayPeakSummary | null {
  const dayInfo = describeUkTravelDay(serviceDate, { region });

  if (dayInfo.isShutdown) {
    return {
      serviceDate: dayInfo.serviceDate,
      dayName: dayInfo.dayName,
      dayShort: dayInfo.dayShort,
      region: dayInfo.region,
      specialKind: dayInfo.specialKind,
      specialLabel: dayInfo.specialLabel,
      impactNote: dayInfo.impactNote,
      isHolidayPattern: true,
      severity: "shutdown",
      peakWindows: [],
      peakAvgPct: null,
      peakHighRatePct: null,
      peakNearFullRatePct: null,
      totalSamples: 0,
      usedFallbackDow: false,
    };
  }

  const filterDow = (rows: ReadonlyArray<PeakSlotRollupRow>, dow: number) =>
    rows.filter((r) => Number(r.dow) === dow);

  const exactMonth = filterDow(sameMonthRows, dayInfo.effectiveDow);
  const exactAll = filterDow(allYearRows, dayInfo.effectiveDow);
  let slotSeries = blendSlotSeries({
    sameMonthRows: exactMonth,
    allYearRows: exactAll,
    serviceDate: dayInfo.serviceDate,
    region: dayInfo.region,
    extraMultiplier: 1,
  });
  let totalSamples = slotSeries.reduce((acc, s) => acc + s.samples, 0);
  let usedFallbackDow = false;

  // Bank holiday / Sunday -> Saturday fallback when Sunday service data is missing or sparse
  if (
    dayInfo.effectiveDow === 6 &&
    (totalSamples < 10 || slotSeries.length < 3)
  ) {
    const satMonth = filterDow(sameMonthRows, 5);
    const satAll = filterDow(allYearRows, 5);
    const satSeries = blendSlotSeries({
      sameMonthRows: satMonth,
      allYearRows: satAll,
      serviceDate: dayInfo.serviceDate,
      region: dayInfo.region,
      extraMultiplier: BANK_HOLIDAY_SAT_FALLBACK_FACTOR,
    });
    const satSamples = satSeries.reduce((acc, s) => acc + s.samples, 0);
    if (satSamples > totalSamples) {
      slotSeries = satSeries;
      totalSamples = satSamples;
      usedFallbackDow = true;
    }
  }

  // Sparse weekday -> pooled Mon-Fri fallback
  if (
    dayInfo.effectiveDow <= 4 &&
    (totalSamples < 10 || slotSeries.length < 3) &&
    fallbackWeekdayRows &&
    fallbackWeekdayRows.length > 0
  ) {
    const pooledWeekday = fallbackWeekdayRows.filter((r) => {
      const d = Number(r.dow);
      return d >= 0 && d <= 4;
    });
    const pooledAgg = aggregateBySlot(pooledWeekday);
    const pooledSamples = sumAggSamples(pooledAgg);
    if (pooledSamples >= 10) {
      slotSeries = blendSlotSeries({
        sameMonthRows: [],
        allYearRows: pooledWeekday,
        serviceDate: dayInfo.serviceDate,
        region: dayInfo.region,
        extraMultiplier: 1,
      });
      totalSamples = slotSeries.reduce((acc, s) => acc + s.samples, 0);
      usedFallbackDow = true;
    }
  }

  if (totalSamples < MIN_TOTAL_SAMPLES || slotSeries.length < MIN_DISTINCT_SLOTS) {
    return null;
  }

  const slotByIdx = new Map<number, ComputedSlot>();
  for (const s of slotSeries) slotByIdx.set(s.slot30m, s);

  const dayMaxAvg = Math.max(...slotSeries.map((s) => s.adjustedAvgPct));
  const dayMaxHigh = Math.max(...slotSeries.map((s) => s.highRate));
  const dayMaxVeryHigh = Math.max(...slotSeries.map((s) => s.veryHighRate));
  const dayMedianAvg = computeMedian(slotSeries.map((s) => s.adjustedAvgPct));

  if (dayMaxAvg < 45 && dayMaxHigh < 0.15 && dayMaxVeryHigh < 0.05) {
    return {
      serviceDate: dayInfo.serviceDate,
      dayName: dayInfo.dayName,
      dayShort: dayInfo.dayShort,
      region: dayInfo.region,
      specialKind: dayInfo.specialKind,
      specialLabel: dayInfo.specialLabel,
      impactNote: dayInfo.impactNote,
      isHolidayPattern: dayInfo.isHolidayPattern,
      severity: "quiet",
      peakWindows: [],
      peakAvgPct: clampPct(dayMaxAvg),
      peakHighRatePct: clampPct(dayMaxHigh * 100),
      peakNearFullRatePct: clampPct(dayMaxVeryHigh * 100),
      totalSamples,
      usedFallbackDow,
    };
  }

  const peakCutoff =
    dayMaxAvg >= 60
      ? Math.min(dayMaxAvg - 3, Math.max(55, dayMaxAvg * 0.76, dayMedianAvg + 10))
      : Math.min(dayMaxAvg - 2, Math.max(42, dayMaxAvg * 0.82, dayMedianAvg + 8));

  const eligibleSlots = slotSeries
    .filter(
      (s) =>
        s.adjustedAvgPct >= peakCutoff ||
        s.veryHighRate >= 0.15 ||
        (dayMaxAvg < 55 && s.highRate >= 0.3),
    )
    .sort((a, b) => a.slot30m - b.slot30m);

  // Fallback safeguard if threshold leaves nothing
  if (eligibleSlots.length === 0) {
    const busiest = slotSeries.reduce((best, cur) =>
      cur.adjustedAvgPct > best.adjustedAvgPct ? cur : best,
    );
    eligibleSlots.push(busiest);
  }

  // Group eligible slots into contiguous runs, bridging a 1-slot gap when unobserved
  // or within 4 pct points of peakCutoff.
  const runs: ComputedSlot[][] = [];
  for (const s of eligibleSlots) {
    const prevRun = runs[runs.length - 1];
    if (!prevRun) {
      runs.push([s]);
      continue;
    }
    const last = prevRun[prevRun.length - 1];
    const diff = s.slot30m - last.slot30m;
    if (diff === 1) {
      prevRun.push(s);
      continue;
    }
    if (diff === 2) {
      const gapSlot = slotByIdx.get(last.slot30m + 1);
      if (!gapSlot || gapSlot.adjustedAvgPct >= peakCutoff - 4) {
        if (gapSlot) prevRun.push(gapSlot);
        prevRun.push(s);
        continue;
      }
    }
    runs.push([s]);
  }

  // Trim overly broad (>10 slots = 5h) runs down to <=8 slots (4h) from the lower-avg end.
  const trimmedRuns = runs.map((run) => {
    let cur = run;
    if (cur.length > 10) {
      while (cur.length > 8) {
        const first = cur[0];
        const last = cur[cur.length - 1];
        if (first.adjustedAvgPct <= last.adjustedAvgPct) {
          cur = cur.slice(1);
        } else {
          cur = cur.slice(0, -1);
        }
      }
    }
    return cur;
  });

  const windowCandidates = trimmedRuns.map(summarizeRun);
  const ranked = [...windowCandidates].sort((a, b) => {
    if (b.peakSlotAvgPct !== a.peakSlotAvgPct) {
      return b.peakSlotAvgPct - a.peakSlotAvgPct;
    }
    if (b.nearFullRatePct !== a.nearFullRatePct) {
      return b.nearFullRatePct - a.nearFullRatePct;
    }
    return b.avgPct - a.avgPct;
  });

  const selected: CorridorPeakWindow[] = [];
  if (ranked[0]) {
    selected.push(ranked[0]);
  }
  if (
    ranked[1] &&
    (ranked[1].peakSlotAvgPct >= 52 ||
      ranked[1].highRatePct >= 25 ||
      ranked[1].nearFullRatePct >= 10) &&
    ranked[1].peakSlotAvgPct >= ranked[0].peakSlotAvgPct * 0.78
  ) {
    selected.push(ranked[1]);
  }

  selected.sort((a, b) => a.startSlot30m - b.startSlot30m);

  let aggSamples = 0;
  let aggAvg = 0;
  let aggHigh = 0;
  let aggNearFull = 0;
  for (const w of selected) {
    aggSamples += w.sampleCount;
    aggAvg += w.avgPct * w.sampleCount;
    aggHigh += w.highRatePct * w.sampleCount;
    aggNearFull += w.nearFullRatePct * w.sampleCount;
  }

  const peakAvgPct = aggSamples > 0 ? clampPct(aggAvg / aggSamples) : null;
  const peakHighRatePct =
    aggSamples > 0 ? clampPct(aggHigh / aggSamples) : null;
  const peakNearFullRatePct =
    aggSamples > 0 && peakHighRatePct != null
      ? Math.min(peakHighRatePct, clampPct(aggNearFull / aggSamples))
      : null;

  const isBusy = selected.some(
    (w) =>
      w.peakSlotAvgPct >= 65 || w.highRatePct >= 35 || w.nearFullRatePct >= 12,
  );

  return {
    serviceDate: dayInfo.serviceDate,
    dayName: dayInfo.dayName,
    dayShort: dayInfo.dayShort,
    region: dayInfo.region,
    specialKind: dayInfo.specialKind,
    specialLabel: dayInfo.specialLabel,
    impactNote: dayInfo.impactNote,
    isHolidayPattern: dayInfo.isHolidayPattern,
    severity: isBusy ? "busy" : "moderate",
    peakWindows: selected,
    peakAvgPct,
    peakHighRatePct,
    peakNearFullRatePct,
    totalSamples,
    usedFallbackDow,
  };
}

function mapPeakRollupRow(raw: Record<string, unknown>): PeakSlotRollupRow {
  return {
    dow: Number(raw.dow ?? 0),
    slot_30m: Number(raw.slot_30m ?? 0),
    toc_code: raw.toc_code != null ? String(raw.toc_code) : undefined,
    sample_count: Number(raw.sample_count ?? 0),
    sum_pct: Number(raw.sum_pct ?? 0),
    high_count: Number(raw.high_count ?? 0),
    very_high_count: Number(raw.very_high_count ?? 0),
  };
}

/**
 * Fetches and caches a calendar-aware peak-time and near-full summary for a
 * directed corridor on a specific UK service date.
 */
export async function getCorridorDayPeakSummary({
  fromCode,
  toCode,
  serviceDate,
  extraRouteIds,
  observedTocs,
}: {
  fromCode: string;
  toCode: string;
  serviceDate: string;
  extraRouteIds?: ReadonlyArray<number>;
  observedTocs?: ReadonlyArray<string>;
}): Promise<CorridorDayPeakSummary | null> {
  const cleanFrom = fromCode.trim().toUpperCase();
  const cleanTo = toCode.trim().toUpperCase();
  const cleanDate = serviceDate.trim();
  if (!cleanFrom || !cleanTo || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return null;
  }

  return cachedQuery(
    `corridor:peak-day:v1:${cleanFrom}:${cleanTo}:${cleanDate}`,
    async () => {
      const initialRegion = detectCorridorCalendarRegion(
        cleanFrom,
        cleanTo,
        observedTocs,
      );
      const initialDayInfo = describeUkTravelDay(cleanDate, {
        region: initialRegion,
      });

      if (initialDayInfo.isShutdown) {
        return computeCorridorDayPeakSummary({
          serviceDate: cleanDate,
          region: initialRegion,
          sameMonthRows: [],
          allYearRows: [],
        });
      }

      const fromTiplocs = getTiplocsForStationCode(cleanFrom);
      if (fromTiplocs.length === 0) return null;

      const discoveredRouteIds = await getCorridorRouteIds(cleanFrom, cleanTo);
      const mergedRouteIds = Array.from(
        new Set([...discoveredRouteIds, ...(extraRouteIds ?? [])]),
      )
        .filter((id) => Number.isFinite(id) && id > 0)
        .slice(0, 120);

      if (mergedRouteIds.length === 0) return null;

      const yearMonths = getSameMonthYearMonths(cleanDate);
      const fromTiplocSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const routeIdSql = sql.join(
        mergedRouteIds.map((id) => sql`${id}`),
        sql`, `,
      );

      const fetchForDayInfo = async (effectiveDow: number) => {
        const dows = effectiveDow === 6 ? [6, 5] : [effectiveDow];
        const dowSql = sql.join(
          dows.map((d) => sql`${d}`),
          sql`, `,
        );

        const sameMonthPromise =
          yearMonths.length > 0
            ? db.execute(sql`
                SELECT
                  dow,
                  slot_30m,
                  toc_code,
                  SUM(sample_count)::int AS sample_count,
                  SUM(sum_pct)::int AS sum_pct,
                  SUM(high_count)::int AS high_count,
                  SUM(very_high_count)::int AS very_high_count
                FROM crowding_stop_rollups
                WHERE route_id IN (${routeIdSql})
                  AND tiploc IN (${fromTiplocSql})
                  AND year_month IN (${sql.join(yearMonths.map((ym) => sql`${ym}`), sql`, `)})
                  AND dow IN (${dowSql})
                  AND slot_30m >= ${MIN_DISPLAY_SLOT}
                GROUP BY dow, slot_30m, toc_code
              `)
            : Promise.resolve({ rows: [] });

        const allYearPromise = db.execute(sql`
          SELECT
            dow,
            slot_30m,
            toc_code,
            SUM(sample_count)::int AS sample_count,
            SUM(sum_pct)::int AS sum_pct,
            SUM(high_count)::int AS high_count,
            SUM(very_high_count)::int AS very_high_count
          FROM crowding_slot_profiles
          WHERE route_id IN (${routeIdSql})
            AND tiploc IN (${fromTiplocSql})
            AND dow IN (${dowSql})
            AND slot_30m >= ${MIN_DISPLAY_SLOT}
          GROUP BY dow, slot_30m, toc_code
        `);

        const [monthRes, allRes] = await Promise.all([
          sameMonthPromise,
          allYearPromise,
        ]);

        return {
          sameMonthRows: (monthRes.rows as Array<Record<string, unknown>>).map(
            mapPeakRollupRow,
          ),
          allYearRows: (allRes.rows as Array<Record<string, unknown>>).map(
            mapPeakRollupRow,
          ),
        };
      };

      let region = initialRegion;
      let dayInfo = initialDayInfo;
      let fetched = await fetchForDayInfo(dayInfo.effectiveDow);

      // Refine Scotland vs England & Wales using TOCs observed in rollup history if needed
      if (!observedTocs || observedTocs.length === 0) {
        const rollupTocs = Array.from(
          new Set(
            [...fetched.sameMonthRows, ...fetched.allYearRows]
              .map((r) => r.toc_code)
              .filter((t): t is string => Boolean(t)),
          ),
        );
        if (rollupTocs.length > 0) {
          const refinedRegion = detectCorridorCalendarRegion(
            cleanFrom,
            cleanTo,
            rollupTocs,
          );
          if (refinedRegion !== region) {
            region = refinedRegion;
            const refinedInfo = describeUkTravelDay(cleanDate, { region });
            if (refinedInfo.effectiveDow !== dayInfo.effectiveDow) {
              dayInfo = refinedInfo;
              fetched = await fetchForDayInfo(dayInfo.effectiveDow);
            } else {
              dayInfo = refinedInfo;
            }
          }
        }
      }

      // Check if we need pooled weekday fallback (only when exact weekday is sparse)
      let fallbackWeekdayRows: PeakSlotRollupRow[] | undefined;
      if (dayInfo.effectiveDow <= 4) {
        const exactAgg = aggregateBySlot([
          ...fetched.sameMonthRows,
          ...fetched.allYearRows,
        ]);
        const exactAllOnly = aggregateBySlot(
          fetched.allYearRows.filter((r) => r.dow === dayInfo.effectiveDow),
        );
        const exactSamples = Math.max(
          sumAggSamples(exactAllOnly),
          sumAggSamples(
            aggregateBySlot(
              fetched.sameMonthRows.filter((r) => r.dow === dayInfo.effectiveDow),
            ),
          ),
        );
        if (exactSamples < 10 || exactAgg.size < 3) {
          const fbRes = await db.execute(sql`
            SELECT
              dow,
              slot_30m,
              SUM(sample_count)::int AS sample_count,
              SUM(sum_pct)::int AS sum_pct,
              SUM(high_count)::int AS high_count,
              SUM(very_high_count)::int AS very_high_count
            FROM crowding_slot_profiles
            WHERE route_id IN (${routeIdSql})
              AND tiploc IN (${fromTiplocSql})
              AND dow BETWEEN 0 AND 4
              AND slot_30m >= ${MIN_DISPLAY_SLOT}
            GROUP BY dow, slot_30m
          `);
          fallbackWeekdayRows = (
            fbRes.rows as Array<Record<string, unknown>>
          ).map(mapPeakRollupRow);
        }
      }

      return computeCorridorDayPeakSummary({
        serviceDate: cleanDate,
        region,
        sameMonthRows: fetched.sameMonthRows,
        allYearRows: fetched.allYearRows,
        fallbackWeekdayRows,
      });
    },
    { ttlSec: 900, swrSec: 3600 },
  );
}
