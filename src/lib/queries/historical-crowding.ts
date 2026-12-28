import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { CoachMetaEntry } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { resolveOperator } from "@/lib/rail/operators";
import {
  getHistoricalDemandContext,
  getSameMonthYearMonths,
  type HistoricalDemandContext,
} from "@/lib/rail/uk-calendar";
import type { LiveCoachReading } from "./live-trips";

export interface HistoricalLookupTarget {
  key: string;
  serviceDate: string;
  slot30m: number;
  routeId: number | null;
  uid: string;
  tocCode: string;
  tiploc: string;
  preferredCoachCount: number | null;
  coachMeta: CoachMetaEntry[];
  corridorRouteIds?: number[];
}

export interface HistoricalCrowdingEstimate {
  coaches: LiveCoachReading[];
  wholeTrainPct: number | null;
  summaryPct: number | null;
  sampleCount?: number;
  isDirectionFallback?: boolean;
}

export interface HistoricalRollupRow {
  route_id: number;
  tiploc: string;
  toc_code: string;
  dow: number;
  slot_30m: number;
  coach_count: number;
  sample_count: number;
  sum_pct: number;
  coach_labels: string[] | null;
  coach_sum_pct: number[] | null;
  coach_sample_cnt: number[] | null;
}

export interface HistoricalUidRow {
  uid: string;
  tiploc: string;
  dow_group: string;
  toc_code: string;
  coach_count: number;
  sample_count: number;
  avg_pct: number | null;
  coach_labels: string[] | null;
  coach_avg_pct: number[] | null;
}

const CREDIBILITY_K = 6;
const BANK_HOLIDAY_SAT_FALLBACK_FACTOR = 0.85;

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

function clampPct(val: number): number {
  return Math.max(0, Math.min(100, Math.round(val)));
}

interface AggregatedCoachBucket {
  coachCount: number;
  samples: number;
  labels: string[] | null;
  sums: number[];
  cnts: number[];
}

interface AggregatedScopeStats {
  samples: number;
  sumPct: number;
  avgPct: number;
  coachBuckets: Map<number, AggregatedCoachBucket>;
}

function aggregateRollupRows(rows: HistoricalRollupRow[]): AggregatedScopeStats {
  let samples = 0;
  let sumPct = 0;
  const coachBuckets = new Map<number, AggregatedCoachBucket>();

  for (const r of rows) {
    const n = Number(r.sample_count ?? 0);
    if (!Number.isFinite(n) || n <= 0) continue;
    const s = Number(r.sum_pct ?? 0);
    samples += n;
    sumPct += s;

    const cc = Number(r.coach_count ?? 0);
    const cSums = r.coach_sum_pct;
    const cCnts = r.coach_sample_cnt;
    if (
      cc > 0 &&
      Array.isArray(cSums) &&
      Array.isArray(cCnts) &&
      cSums.length === cc &&
      cCnts.length === cc &&
      cCnts.some((c) => Number.isFinite(c) && c > 0)
    ) {
      let bucket = coachBuckets.get(cc);
      if (!bucket) {
        bucket = {
          coachCount: cc,
          samples: 0,
          labels:
            Array.isArray(r.coach_labels) && r.coach_labels.length === cc
              ? r.coach_labels
              : null,
          sums: new Array<number>(cc).fill(0),
          cnts: new Array<number>(cc).fill(0),
        };
        coachBuckets.set(cc, bucket);
      }
      bucket.samples += n;
      if (
        !bucket.labels &&
        Array.isArray(r.coach_labels) &&
        r.coach_labels.length === cc
      ) {
        bucket.labels = r.coach_labels;
      }
      for (let i = 0; i < cc; i++) {
        const cv = Number(cSums[i] ?? 0);
        const cn = Number(cCnts[i] ?? 0);
        if (Number.isFinite(cv) && Number.isFinite(cn) && cn > 0) {
          bucket.sums[i] += cv;
          bucket.cnts[i] += cn;
        }
      }
    }
  }

  return {
    samples,
    sumPct,
    avgPct: samples > 0 ? sumPct / samples : 0,
    coachBuckets,
  };
}

function selectPreferredCoachBucket(
  monthBuckets: Map<number, AggregatedCoachBucket>,
  allBuckets: Map<number, AggregatedCoachBucket>,
  preferredCoachCount: number | null,
): {
  monthBucket: AggregatedCoachBucket | null;
  allBucket: AggregatedCoachBucket | null;
} {
  const allKeys = new Set<number>([
    ...monthBuckets.keys(),
    ...allBuckets.keys(),
  ]);
  if (allKeys.size === 0) {
    return { monthBucket: null, allBucket: null };
  }

  if (preferredCoachCount != null && preferredCoachCount > 0) {
    const mb = monthBuckets.get(preferredCoachCount) ?? null;
    const ab = allBuckets.get(preferredCoachCount) ?? null;
    if (mb || ab) {
      return { monthBucket: mb, allBucket: ab };
    }
  }

  let bestCc = -1;
  let bestScore = -1;
  for (const cc of allKeys) {
    const score =
      (allBuckets.get(cc)?.samples ?? 0) + (monthBuckets.get(cc)?.samples ?? 0);
    if (score > bestScore) {
      bestScore = score;
      bestCc = cc;
    }
  }

  return {
    monthBucket: monthBuckets.get(bestCc) ?? null,
    allBucket: allBuckets.get(bestCc) ?? null,
  };
}

function applyCoachMeta(
  coaches: Array<{ coachNumber: string; loadingPct: number }>,
  coachMeta: CoachMetaEntry[],
): LiveCoachReading[] {
  const metaMap = new Map<string, CoachMetaEntry>();
  for (const m of coachMeta) {
    if (m.coachNumber) metaMap.set(m.coachNumber.toUpperCase(), m);
  }
  return coaches.map((c) => {
    const meta = metaMap.get(c.coachNumber.toUpperCase());
    return {
      coachNumber: c.coachNumber,
      loadingPct: c.loadingPct,
      coachClass: meta?.coachClass ?? null,
      toiletType: meta?.toiletType ?? null,
    };
  });
}

interface ScopedEstimate {
  estimate: HistoricalCrowdingEstimate;
  samples: number;
  coachSamples: number;
}

function buildEstimateFromScope(
  sameMonthRows: HistoricalRollupRow[],
  allYearRows: HistoricalRollupRow[],
  preferredCoachCount: number | null,
  coachMeta: CoachMetaEntry[],
  multiplier: number,
): ScopedEstimate | null {
  const mStats = aggregateRollupRows(sameMonthRows);
  const aStats = aggregateRollupRows(allYearRows);
  if (mStats.samples <= 0 && aStats.samples <= 0) return null;

  const nM = mStats.samples;
  const nAll = aStats.samples;
  const samples = nM + nAll;
  const wWhole = nM > 0 ? nM / (nM + CREDIBILITY_K) : 0;
  const basePct =
    nM > 0 && nAll > 0
      ? wWhole * mStats.avgPct + (1 - wWhole) * aStats.avgPct
      : nM > 0
        ? mStats.avgPct
        : aStats.avgPct;

  const { monthBucket, allBucket } = selectPreferredCoachBucket(
    mStats.coachBuckets,
    aStats.coachBuckets,
    preferredCoachCount,
  );

  const rawCoaches: Array<{ coachNumber: string; loadingPct: number }> = [];

  if (monthBucket && allBucket && monthBucket.coachCount === allBucket.coachCount) {
    const cc = monthBucket.coachCount;
    const labels = monthBucket.labels ?? allBucket.labels;
    for (let i = 0; i < cc; i++) {
      const cntM = monthBucket.cnts[i] ?? 0;
      const cntA = allBucket.cnts[i] ?? 0;
      if (cntM <= 0 && cntA <= 0) {
        rawCoaches.push({
          coachNumber: labels?.[i] ?? String(i + 1),
          loadingPct: clampPct(basePct * multiplier),
        });
        continue;
      }
      const avgM = cntM > 0 ? monthBucket.sums[i] / cntM : 0;
      const avgA = cntA > 0 ? allBucket.sums[i] / cntA : 0;
      const w = cntM > 0 ? cntM / (cntM + CREDIBILITY_K) : 0;
      const blended =
        cntM > 0 && cntA > 0
          ? w * avgM + (1 - w) * avgA
          : cntM > 0
            ? avgM
            : avgA;
      rawCoaches.push({
        coachNumber: labels?.[i] ?? String(i + 1),
        loadingPct: clampPct(blended * multiplier),
      });
    }
  } else if (monthBucket) {
    const cc = monthBucket.coachCount;
    const labels = monthBucket.labels;
    for (let i = 0; i < cc; i++) {
      const cntM = monthBucket.cnts[i] ?? 0;
      const avgM = cntM > 0 ? monthBucket.sums[i] / cntM : basePct;
      rawCoaches.push({
        coachNumber: labels?.[i] ?? String(i + 1),
        loadingPct: clampPct(avgM * multiplier),
      });
    }
  } else if (allBucket) {
    const cc = allBucket.coachCount;
    const labels = allBucket.labels;
    const seasonalRatio =
      nM > 0 && nAll > 0 && aStats.avgPct >= 3
        ? Math.max(0.65, Math.min(1.45, basePct / aStats.avgPct))
        : 1;
    for (let i = 0; i < cc; i++) {
      const cntA = allBucket.cnts[i] ?? 0;
      const avgA = cntA > 0 ? allBucket.sums[i] / cntA : basePct;
      rawCoaches.push({
        coachNumber: labels?.[i] ?? String(i + 1),
        loadingPct: clampPct(avgA * seasonalRatio * multiplier),
      });
    }
  }

  if (rawCoaches.length > 0) {
    const coaches = applyCoachMeta(rawCoaches, coachMeta);
    const summaryPct = clampPct(
      coaches.reduce((acc, c) => acc + c.loadingPct, 0) / coaches.length,
    );
    const coachSamples =
      (monthBucket?.samples ?? 0) + (allBucket?.samples ?? 0) || samples;
    return {
      estimate: {
        coaches,
        wholeTrainPct: null,
        summaryPct,
      },
      samples,
      coachSamples,
    };
  }

  const clampedWholePct = clampPct(basePct * multiplier);
  return {
    estimate: {
      coaches: [],
      wholeTrainPct: clampedWholePct,
      summaryPct: clampedWholePct,
    },
    samples,
    coachSamples: 0,
  };
}

function buildEstimateFromUidRow(
  uidRow: HistoricalUidRow,
  coachMeta: CoachMetaEntry[],
  multiplier: number,
): ScopedEstimate | null {
  if (uidRow.sample_count <= 0) return null;

  const avgArr = uidRow.coach_avg_pct;
  const cc = Number(uidRow.coach_count ?? 0);
  if (Array.isArray(avgArr) && avgArr.length > 0 && (cc <= 0 || avgArr.length === cc)) {
    const rawCoaches = avgArr.map((pct, i) => ({
      coachNumber: uidRow.coach_labels?.[i] ?? String(i + 1),
      loadingPct: clampPct(Number(pct) * multiplier),
    }));
    const coaches = applyCoachMeta(rawCoaches, coachMeta);
    const summaryPct = clampPct(
      coaches.reduce((acc, c) => acc + c.loadingPct, 0) / coaches.length,
    );
    return {
      estimate: {
        coaches,
        wholeTrainPct: null,
        summaryPct,
      },
      samples: uidRow.sample_count,
      coachSamples: uidRow.sample_count,
    };
  }

  if (uidRow.avg_pct == null || !Number.isFinite(Number(uidRow.avg_pct))) {
    return null;
  }
  const clampedWholePct = clampPct(Number(uidRow.avg_pct) * multiplier);
  return {
    estimate: {
      coaches: [],
      wholeTrainPct: clampedWholePct,
      summaryPct: clampedWholePct,
    },
    samples: uidRow.sample_count,
    coachSamples: 0,
  };
}

function projectCoachProfileOntoWholeTrain(
  primaryWhole: ScopedEstimate,
  donor: ScopedEstimate,
): HistoricalCrowdingEstimate {
  const primaryPct =
    primaryWhole.estimate.summaryPct ?? primaryWhole.estimate.wholeTrainPct ?? 0;
  const donorCoaches = donor.estimate.coaches;
  const donorMean =
    donorCoaches.reduce((acc, c) => acc + c.loadingPct, 0) / donorCoaches.length;
  const nP = Math.max(1, primaryWhole.samples);
  const nD = Math.max(1, donor.coachSamples || donor.samples);
  const w = nP / (nP + Math.min(CREDIBILITY_K, nD));
  const targetMean = w * primaryPct + (1 - w) * donorMean;

  const coaches: LiveCoachReading[] =
    donorMean >= 3
      ? (() => {
          const ratio = Math.max(0.4, Math.min(2.5, targetMean / donorMean));
          return donorCoaches.map((c) => ({
            ...c,
            loadingPct: clampPct(c.loadingPct * ratio),
          }));
        })()
      : (() => {
          const delta = targetMean - donorMean;
          return donorCoaches.map((c) => ({
            ...c,
            loadingPct: clampPct(c.loadingPct + delta),
          }));
        })();

  const summaryPct = clampPct(
    coaches.reduce((acc, c) => acc + c.loadingPct, 0) / coaches.length,
  );
  return {
    coaches,
    wholeTrainPct: null,
    summaryPct,
  };
}

function hasAnySamples(rows: HistoricalRollupRow[]): boolean {
  return rows.some((r) => Number(r.sample_count ?? 0) > 0);
}

/**
 * Pure Empirical Bayes historical crowding estimator with direction-safe scope
 * priority, coach-count isolation, and Bank Holiday Sunday->Saturday fallback.
 */
export function computeBlendedHistoricalEstimate(
  target: HistoricalLookupTarget,
  ctx: HistoricalDemandContext,
  sameMonthRows: HistoricalRollupRow[],
  allYearRows: HistoricalRollupRow[],
  uidRow: HistoricalUidRow | null,
): HistoricalCrowdingEstimate | null {
  if (ctx.suppress) return null;

  const corridorSet =
    target.corridorRouteIds && target.corridorRouteIds.length > 0
      ? new Set(target.corridorRouteIds)
      : null;
  const slot = Math.max(0, Math.min(47, Math.floor(target.slot30m)));
  const minNeighborSlot = Math.max(0, slot - 1);
  const maxNeighborSlot = Math.min(47, slot + 1);

  const filterRows = (
    rows: HistoricalRollupRow[],
    pred: (r: HistoricalRollupRow) => boolean,
  ): HistoricalRollupRow[] => rows.filter(pred);

  const baseMatch = (r: HistoricalRollupRow, dow: number) =>
    r.tiploc === target.tiploc &&
    r.toc_code === target.tocCode &&
    Number(r.dow) === dow;

  const isExactSlot = (r: HistoricalRollupRow) => Number(r.slot_30m) === slot;
  const isNeighborSlot = (r: HistoricalRollupRow) => {
    const s = Number(r.slot_30m);
    return s >= minNeighborSlot && s <= maxNeighborSlot;
  };
  const isExactRoute = (r: HistoricalRollupRow) =>
    target.routeId != null && Number(r.route_id) === target.routeId;
  const isCorridorRoute = (r: HistoricalRollupRow) =>
    corridorSet != null && corridorSet.has(Number(r.route_id));

  const tryScope = (
    pred: (r: HistoricalRollupRow) => boolean,
    extraMultiplier = 1,
  ): ScopedEstimate | null => {
    const mRows = filterRows(sameMonthRows, pred);
    const aRows = filterRows(allYearRows, pred);
    if (!hasAnySamples(mRows) && !hasAnySamples(aRows)) return null;
    return buildEstimateFromScope(
      mRows,
      aRows,
      target.preferredCoachCount,
      target.coachMeta,
      ctx.scaleFactor * extraMultiplier,
    );
  };

  let wholeFallback: ScopedEstimate | null = null;
  const accept = (hit: ScopedEstimate | null): HistoricalCrowdingEstimate | null => {
    if (!hit) return null;
    if (hit.estimate.coaches.length > 0) {
      if (!wholeFallback) {
        return {
          ...hit.estimate,
          sampleCount: hit.samples,
          isDirectionFallback: false,
        };
      }
      const coachCountCompatible =
        target.preferredCoachCount == null ||
        target.preferredCoachCount <= 0 ||
        hit.estimate.coaches.length === target.preferredCoachCount;
      if (coachCountCompatible) {
        return {
          ...projectCoachProfileOntoWholeTrain(wholeFallback, hit),
          sampleCount: Math.max(wholeFallback.samples, hit.samples),
          isDirectionFallback: false,
        };
      }
      return null;
    }
    if (!wholeFallback) {
      wholeFallback = hit;
    }
    return null;
  };

  // 1. Exact route_id + exact slot30m
  if (target.routeId != null) {
    const hit = accept(
      tryScope(
        (r) => baseMatch(r, ctx.effectiveDow) && isExactRoute(r) && isExactSlot(r),
      ),
    );
    if (hit) return hit;
  }

  // 2. Same-direction corridorRouteIds + exact slot30m
  if (corridorSet) {
    const hit = accept(
      tryScope(
        (r) => baseMatch(r, ctx.effectiveDow) && isCorridorRoute(r) && isExactSlot(r),
      ),
    );
    if (hit) return hit;
  }

  // 3. Exact route_id + neighbor slot30m ± 1
  if (target.routeId != null) {
    const hit = accept(
      tryScope(
        (r) => baseMatch(r, ctx.effectiveDow) && isExactRoute(r) && isNeighborSlot(r),
      ),
    );
    if (hit) return hit;
  }

  // 4. Same-direction corridorRouteIds + neighbor slot30m ± 1
  if (corridorSet) {
    const hit = accept(
      tryScope(
        (r) =>
          baseMatch(r, ctx.effectiveDow) && isCorridorRoute(r) && isNeighborSlot(r),
      ),
    );
    if (hit) return hit;
  }

  // 5. Bank Holiday Sunday->Saturday fallback (for routes with no Sunday timetable)
  if (ctx.effectiveDow === 6) {
    if (target.routeId != null) {
      const hit = accept(
        tryScope(
          (r) => baseMatch(r, 5) && isExactRoute(r) && isExactSlot(r),
          BANK_HOLIDAY_SAT_FALLBACK_FACTOR,
        ),
      );
      if (hit) return hit;
    }
    if (corridorSet) {
      const hit = accept(
        tryScope(
          (r) => baseMatch(r, 5) && isCorridorRoute(r) && isExactSlot(r),
          BANK_HOLIDAY_SAT_FALLBACK_FACTOR,
        ),
      );
      if (hit) return hit;
    }
  }

  // 6. Per-UID profile (strictly blocked on bank holidays / festive eves / twixmas)
  if (
    ctx.allowUidProfile &&
    uidRow &&
    uidRow.uid === target.uid &&
    uidRow.tiploc === target.tiploc &&
    uidRow.dow_group === ctx.effectiveDowGroup
  ) {
    const hit = accept(
      buildEstimateFromUidRow(uidRow, target.coachMeta, ctx.scaleFactor),
    );
    if (hit) return hit;
  }

  // Do not allow mixed/opposite-direction Scope 7 to override or donate to a
  // direction-safe Scope 1–6 whole-train estimate.
  if (wholeFallback) {
    const wf = wholeFallback as ScopedEstimate;
    return {
      ...wf.estimate,
      sampleCount: wf.samples,
      isDirectionFallback: false,
    };
  }

  // 7. Last-resort fallback: station + operator + effectiveDow + exact slot30m
  const lastResort = tryScope(
    (r) => baseMatch(r, ctx.effectiveDow) && isExactSlot(r),
  );
  if (lastResort) {
    return {
      ...lastResort.estimate,
      sampleCount: lastResort.samples,
      isDirectionFallback: true,
    };
  }

  return null;
}

function mapRollupRow(raw: Record<string, unknown>): HistoricalRollupRow {
  return {
    route_id: Number(raw.route_id ?? 0),
    tiploc: String(raw.tiploc ?? ""),
    toc_code: String(raw.toc_code ?? ""),
    dow: Number(raw.dow ?? 0),
    slot_30m: Number(raw.slot_30m ?? 0),
    coach_count: Number(raw.coach_count ?? 0),
    sample_count: Number(raw.sample_count ?? 0),
    sum_pct: Number(raw.sum_pct ?? 0),
    coach_labels: parsePgTextArray(raw.coach_labels),
    coach_sum_pct: parsePgIntArray(raw.coach_sum_pct),
    coach_sample_cnt: parsePgIntArray(raw.coach_sample_cnt),
  };
}

function mapUidRow(raw: Record<string, unknown>): HistoricalUidRow {
  return {
    uid: String(raw.uid ?? ""),
    tiploc: String(raw.tiploc ?? ""),
    dow_group: String(raw.dow_group ?? ""),
    toc_code: String(raw.toc_code ?? ""),
    coach_count: Number(raw.coach_count ?? 0),
    sample_count: Number(raw.sample_count ?? 0),
    avg_pct: raw.avg_pct != null ? Number(raw.avg_pct) : null,
    coach_labels: parsePgTextArray(raw.coach_labels),
    coach_avg_pct: parsePgIntArray(raw.coach_avg_pct),
  };
}

/**
 * Batch-resolves calendar-aware historical crowding estimates using indexed
 * `crowding_stop_rollups`, `crowding_slot_profiles`, and `crowding_uid_profiles`
 * queries with short in-process caching.
 */
export async function resolveHistoricalCrowdingBatch(
  targets: HistoricalLookupTarget[],
): Promise<Map<string, HistoricalCrowdingEstimate>> {
  const result = new Map<string, HistoricalCrowdingEstimate>();
  if (targets.length === 0) return result;

  const activeItems: Array<{
    target: HistoricalLookupTarget;
    ctx: HistoricalDemandContext;
  }> = [];

  for (const target of targets) {
    if (!target.tiploc || !target.tocCode) continue;
    const region =
      resolveOperator(target.tocCode).ppmSector === "scotland"
        ? "scotland"
        : "england_wales";
    const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m, {
      region,
    });
    if (ctx.suppress) continue;
    activeItems.push({ target, ctx });
  }

  if (activeItems.length === 0) return result;

  const tiplocSet = new Set<string>();
  const yearMonthSet = new Set<string>();
  const dowSet = new Set<number>();
  const slotSet = new Set<number>();
  const uidSet = new Set<string>();
  const dowGroupSet = new Set<string>();
  const routeIdSet = new Set<number>();
  let allHaveRouteId = true;
  let needUidQuery = false;

  for (const { target, ctx } of activeItems) {
    tiplocSet.add(target.tiploc);
    for (const ym of getSameMonthYearMonths(target.serviceDate)) {
      yearMonthSet.add(ym);
    }
    dowSet.add(ctx.effectiveDow);
    if (ctx.effectiveDow === 6) {
      // Include Saturday (5) for Bank Holiday Sunday->Saturday fallback
      dowSet.add(5);
    }
    const clampedSlot = Math.max(0, Math.min(47, Math.floor(target.slot30m)));
    slotSet.add(clampedSlot);
    if (clampedSlot > 0) slotSet.add(clampedSlot - 1);
    if (clampedSlot < 47) slotSet.add(clampedSlot + 1);

    if (ctx.allowUidProfile && target.uid) {
      needUidQuery = true;
      uidSet.add(target.uid);
      dowGroupSet.add(ctx.effectiveDowGroup);
    }

    if (target.routeId != null) {
      routeIdSet.add(target.routeId);
    } else {
      allHaveRouteId = false;
    }
  }

  const singleRouteId =
    allHaveRouteId && routeIdSet.size === 1
      ? Array.from(routeIdSet)[0] ?? null
      : null;

  const tiplocs = Array.from(tiplocSet).sort();
  const yearMonths = Array.from(yearMonthSet).sort();
  const dows = Array.from(dowSet).sort((a, b) => a - b);
  const slots = Array.from(slotSet).sort((a, b) => a - b);
  const uids = Array.from(uidSet).sort();
  const dowGroups = Array.from(dowGroupSet).sort();

  const cacheSignature = JSON.stringify({
    r: singleRouteId,
    t: tiplocs,
    ym: yearMonths,
    d: dows,
    s: slots,
    u: needUidQuery ? uids : [],
    dg: needUidQuery ? dowGroups : [],
  });
  const cacheHash = crypto
    .createHash("sha1")
    .update(cacheSignature)
    .digest("hex")
    .slice(0, 16);

  const fetched = await cachedQuery(
    `hist:crowd:${cacheHash}`,
    async () => {
      const tiplocSql = sql.join(
        tiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const ymSql = sql.join(
        yearMonths.map((ym) => sql`${ym}`),
        sql`, `,
      );
      const dowSql = sql.join(
        dows.map((d) => sql`${d}`),
        sql`, `,
      );
      const slotSql = sql.join(
        slots.map((s) => sql`${s}`),
        sql`, `,
      );

      const sameMonthPromise =
        yearMonths.length > 0
          ? singleRouteId != null
            ? db.execute(sql`
                SELECT
                  route_id, tiploc, toc_code, dow, slot_30m, coach_count,
                  sample_count, sum_pct, coach_labels, coach_sum_pct, coach_sample_cnt
                FROM crowding_stop_rollups
                WHERE route_id = ${singleRouteId}
                  AND tiploc IN (${tiplocSql})
                  AND year_month IN (${ymSql})
                  AND dow IN (${dowSql})
                  AND slot_30m IN (${slotSql})
              `)
            : db.execute(sql`
                SELECT
                  route_id, tiploc, toc_code, dow, slot_30m, coach_count,
                  sample_count, sum_pct, coach_labels, coach_sum_pct, coach_sample_cnt
                FROM crowding_stop_rollups
                WHERE tiploc IN (${tiplocSql})
                  AND year_month IN (${ymSql})
                  AND dow IN (${dowSql})
                  AND slot_30m IN (${slotSql})
              `)
          : Promise.resolve({ rows: [] });

      const allYearPromise =
        singleRouteId != null
          ? db.execute(sql`
              SELECT
                route_id, tiploc, toc_code, dow, slot_30m, coach_count,
                sample_count, sum_pct, coach_labels, coach_sum_pct, coach_sample_cnt
              FROM crowding_slot_profiles
              WHERE route_id = ${singleRouteId}
                AND tiploc IN (${tiplocSql})
                AND dow IN (${dowSql})
                AND slot_30m IN (${slotSql})
            `)
          : db.execute(sql`
              SELECT
                route_id, tiploc, toc_code, dow, slot_30m, coach_count,
                sample_count, sum_pct, coach_labels, coach_sum_pct, coach_sample_cnt
              FROM crowding_slot_profiles
              WHERE tiploc IN (${tiplocSql})
                AND dow IN (${dowSql})
                AND slot_30m IN (${slotSql})
            `);

      const uidPromise =
        needUidQuery && uids.length > 0 && dowGroups.length > 0
          ? db.execute(sql`
              SELECT
                uid, tiploc, dow_group, toc_code, coach_count,
                sample_count, avg_pct, coach_labels, coach_avg_pct
              FROM crowding_uid_profiles
              WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
                AND tiploc IN (${tiplocSql})
                AND dow_group IN (${sql.join(dowGroups.map((g) => sql`${g}`), sql`, `)})
            `)
          : Promise.resolve({ rows: [] });

      const [sameMonthRes, allYearRes, uidRes] = await Promise.all([
        sameMonthPromise,
        allYearPromise,
        uidPromise,
      ]);

      return {
        sameMonthRows: (sameMonthRes.rows as Array<Record<string, unknown>>).map(
          mapRollupRow,
        ),
        allYearRows: (allYearRes.rows as Array<Record<string, unknown>>).map(
          mapRollupRow,
        ),
        uidRows: (uidRes.rows as Array<Record<string, unknown>>).map(mapUidRow),
      };
    },
    { ttlSec: 600, swrSec: 1800 },
  );

  // Index by tiploc|tocCode for fast lookup across active targets
  const monthByTipToc = new Map<string, HistoricalRollupRow[]>();
  for (const r of fetched.sameMonthRows) {
    const k = `${r.tiploc}|${r.toc_code}`;
    const list = monthByTipToc.get(k) ?? [];
    list.push(r);
    monthByTipToc.set(k, list);
  }

  const allByTipToc = new Map<string, HistoricalRollupRow[]>();
  for (const r of fetched.allYearRows) {
    const k = `${r.tiploc}|${r.toc_code}`;
    const list = allByTipToc.get(k) ?? [];
    list.push(r);
    allByTipToc.set(k, list);
  }

  const uidMap = new Map<string, HistoricalUidRow>();
  for (const r of fetched.uidRows) {
    uidMap.set(`${r.uid}|${r.tiploc}|${r.dow_group}`, r);
  }

  for (const { target, ctx } of activeItems) {
    const tipTocKey = `${target.tiploc}|${target.tocCode}`;
    const mRows = monthByTipToc.get(tipTocKey) ?? [];
    const aRows = allByTipToc.get(tipTocKey) ?? [];
    const uidRow = ctx.allowUidProfile
      ? uidMap.get(`${target.uid}|${target.tiploc}|${ctx.effectiveDowGroup}`) ??
        null
      : null;

    const estimate = computeBlendedHistoricalEstimate(
      target,
      ctx,
      mRows,
      aRows,
      uidRow,
    );
    if (estimate) {
      result.set(target.key, estimate);
    }
  }

  return result;
}
