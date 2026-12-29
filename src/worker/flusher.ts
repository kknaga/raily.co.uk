import { and, eq, gte, inArray, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  consistAllocations,
  routes,
  serviceRuns,
  serviceStops,
  workerHeartbeats,
} from "@/db/schema";
import type { ParsedConsistAllocation } from "@/lib/feeds/consist-parser";
import {
  addCalendarDays,
  computeDelayRepay,
  EXCLUDED_TOC_CODES,
  getTodayUkDateStr,
  isExcludedToc,
} from "@/lib/rail/operators";
import { buildRouteSlug, resolveStation } from "@/lib/rail/stations";
import type {
  ActiveServiceState,
  ActiveStopState,
  DrainedBatch,
  TrainStateStore,
} from "./state-store";

const CHUNK_SIZE = 150;

function chunkArray<T>(items: T[], size = CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function scheduledDurationMinutes(
  start: Date | null,
  end: Date | null,
): number | null {
  if (!start || !end) return null;
  const mins = Math.round((end.getTime() - start.getTime()) / 60_000);
  return mins >= 1 && mins <= 1440 ? mins : null;
}

export function actualDurationMinutes(
  svc: Pick<
    ActiveServiceState,
    "isCancelled" | "isPartCancelled" | "actualDeparture" | "actualArrival"
  >,
  scheduledMin: number | null,
): number | null {
  if (
    svc.isCancelled ||
    svc.isPartCancelled ||
    !svc.actualDeparture ||
    !svc.actualArrival
  ) {
    return null;
  }
  const mins = Math.round(
    (svc.actualArrival.getTime() - svc.actualDeparture.getTime()) / 60_000,
  );
  if (mins < 1 || mins > 1440) return null;
  if (scheduledMin != null && scheduledMin >= 30) {
    if (mins < Math.floor(scheduledMin * 0.65) || mins > scheduledMin + 480) {
      return null;
    }
  } else if (scheduledMin != null && scheduledMin >= 10) {
    if (mins < Math.floor(scheduledMin * 0.5) || mins > scheduledMin + 480) {
      return null;
    }
  } else if (scheduledMin != null && scheduledMin >= 4) {
    if (mins < Math.ceil(scheduledMin * 0.65) || mins > scheduledMin + 480) {
      return null;
    }
  }
  return mins;
}

export interface StopActualFields {
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  actualArr: Date | null;
  actualDep: Date | null;
  delayArrMin: number | null;
  delayDepMin: number | null;
  platform: string | null;
}

/**
 * Sanitizes corrupted stop actuals (e.g., grafted mid-route actuals from early
 * TS-before-schedule ingestion) by clearing delay-mismatched and non-monotonic
 * actual timestamps without mutating the input array.
 */
export function sanitizeCorruptedStopActuals<T extends StopActualFields>(
  stops: ReadonlyArray<T>,
): { stops: T[]; modifiedIndices: number[] } {
  const cloned = stops.map((s) => ({ ...s }));
  const hadActual = stops.map((s) => s.actualArr != null || s.actualDep != null);
  const modified = new Set<number>();

  // Pass 1: delay-vs-timestamp consistency and arr/dep inversion on the same stop
  for (let i = 0; i < cloned.length; i++) {
    const s = cloned[i];

    if (s.actualArr != null && s.scheduledArr != null && s.delayArrMin != null) {
      const expectedDelay = Math.round(
        (s.actualArr.getTime() - s.scheduledArr.getTime()) / 60_000,
      );
      if (Math.abs(expectedDelay - s.delayArrMin) > 2) {
        s.actualArr = null;
        s.delayArrMin = null;
        modified.add(i);
      }
    }

    if (s.actualDep != null && s.scheduledDep != null && s.delayDepMin != null) {
      const expectedDelay = Math.round(
        (s.actualDep.getTime() - s.scheduledDep.getTime()) / 60_000,
      );
      if (Math.abs(expectedDelay - s.delayDepMin) > 2) {
        s.actualDep = null;
        s.delayDepMin = null;
        modified.add(i);
      }
    }

    if (
      s.actualArr != null &&
      s.actualDep != null &&
      s.actualDep.getTime() < s.actualArr.getTime() - 2 * 60_000
    ) {
      const arrDev =
        s.scheduledArr != null
          ? Math.abs(s.actualArr.getTime() - s.scheduledArr.getTime())
          : Number.POSITIVE_INFINITY;
      const depDev =
        s.scheduledDep != null
          ? Math.abs(s.actualDep.getTime() - s.scheduledDep.getTime())
          : Number.POSITIVE_INFINITY;

      if (
        !Number.isFinite(arrDev) ||
        !Number.isFinite(depDev) ||
        Math.abs(arrDev - depDev) <= 15 * 60_000
      ) {
        s.actualArr = null;
        s.delayArrMin = null;
        s.actualDep = null;
        s.delayDepMin = null;
      } else if (arrDev > depDev) {
        s.actualArr = null;
        s.delayArrMin = null;
      } else {
        s.actualDep = null;
        s.delayDepMin = null;
      }
      modified.add(i);
    }
  }

  // Pass 2: cross-stop monotonicity along chronological stop order
  for (let pass = 0; pass < cloned.length; pass++) {
    let foundViolation = false;

    for (let i = 0; i < cloned.length; i++) {
      const si = cloned[i];
      const tI = si.actualDep ?? si.actualArr;
      if (!tI) continue;

      for (let j = i + 1; j < cloned.length; j++) {
        const sj = cloned[j];
        const tJ = sj.actualArr ?? sj.actualDep;
        if (!tJ) continue;

        if (tI.getTime() > tJ.getTime() + 2 * 60_000) {
          const schedI = si.scheduledDep ?? si.scheduledArr;
          const schedJ = sj.scheduledArr ?? sj.scheduledDep;
          const devI = schedI
            ? Math.abs(tI.getTime() - schedI.getTime())
            : Number.POSITIVE_INFINITY;
          const devJ = schedJ
            ? Math.abs(tJ.getTime() - schedJ.getTime())
            : Number.POSITIVE_INFINITY;

          const clearIdx = devI >= devJ ? i : j;
          const target = cloned[clearIdx];
          target.actualArr = null;
          target.actualDep = null;
          target.delayArrMin = null;
          target.delayDepMin = null;
          modified.add(clearIdx);
          foundViolation = true;
          break;
        }
      }

      if (foundViolation) break;
    }

    if (!foundViolation) break;
  }

  // Pass 3: impossible inter-stop speed/compression (e.g. >45m scheduled leg run in <55% time)
  for (let pass = 0; pass < cloned.length; pass++) {
    let foundViolation = false;
    const timedIndices: number[] = [];
    for (let i = 0; i < cloned.length; i++) {
      const s = cloned[i];
      if (s.actualArr != null || s.actualDep != null) {
        timedIndices.push(i);
      }
    }

    for (let k = 0; k + 1 < timedIndices.length; k++) {
      const i = timedIndices[k];
      const j = timedIndices[k + 1];
      const si = cloned[i];
      const sj = cloned[j];
      const tI = si.actualDep ?? si.actualArr;
      const tJ = sj.actualArr ?? sj.actualDep;
      const schedI = si.scheduledDep ?? si.scheduledArr;
      const schedJ = sj.scheduledArr ?? sj.scheduledDep;
      if (!tI || !tJ || !schedI || !schedJ) continue;

      const schedDeltaMin = (schedJ.getTime() - schedI.getTime()) / 60_000;
      const actDeltaMin = (tJ.getTime() - tI.getTime()) / 60_000;
      if (schedDeltaMin >= 45 && actDeltaMin < Math.floor(schedDeltaMin * 0.55)) {
        const devI = Math.abs(tI.getTime() - schedI.getTime());
        const devJ = Math.abs(tJ.getTime() - schedJ.getTime());
        const clearIdx = devI >= devJ ? i : j;
        const target = cloned[clearIdx];
        target.actualArr = null;
        target.actualDep = null;
        target.delayArrMin = null;
        target.delayDepMin = null;
        modified.add(clearIdx);
        foundViolation = true;
        break;
      }
    }

    if (!foundViolation) break;
  }

  for (const idx of modified) {
    const s = cloned[idx];
    if (hadActual[idx] && s.actualArr == null && s.actualDep == null) {
      s.platform = null;
    }
  }

  const modifiedIndices = Array.from(modified).sort((a, b) => a - b);
  return { stops: cloned, modifiedIndices };
}

export function isValidServiceForDb(
  svc: Pick<ActiveServiceState, "stops" | "tocCode" | "originTiploc" | "destTiploc">,
): boolean {
  if (svc.stops.length < 2) return false;
  if (isExcludedToc(svc.tocCode)) return false;
  if (svc.originTiploc === svc.destTiploc && svc.stops.length < 3) return false;
  const origin = resolveStation(svc.originTiploc);
  const dest = resolveStation(svc.destTiploc);
  if (!origin.crs || !dest.crs) return false;
  return true;
}

export interface RoutePair {
  originTiploc: string;
  destTiploc: string;
}

export interface NewRouteRow {
  originTiploc: string;
  destTiploc: string;
  slug: string;
  originName: string;
  destName: string;
  originCrs: string | null;
  destCrs: string | null;
  isCircular: boolean;
}

export function collectUniqueRoutePairs(
  pairs: ReadonlyArray<RoutePair>,
): Map<string, RoutePair> {
  const pairMap = new Map<string, RoutePair>();
  for (const pair of pairs) {
    const key = `${pair.originTiploc}|${pair.destTiploc}`;
    if (!pairMap.has(key)) {
      pairMap.set(key, {
        originTiploc: pair.originTiploc,
        destTiploc: pair.destTiploc,
      });
    }
  }
  return pairMap;
}

export function buildMissingRouteRows(
  pairMap: Map<string, RoutePair>,
  routeIdByPair: Map<string, number>,
  existingSlugs: Set<string>,
): NewRouteRow[] {
  const missing: NewRouteRow[] = [];

  for (const [key, pair] of pairMap.entries()) {
    if (routeIdByPair.has(key)) continue;
    const origin = resolveStation(pair.originTiploc);
    const dest = resolveStation(pair.destTiploc);
    if (!origin.crs || !dest.crs) continue;
    let slug = buildRouteSlug(pair.originTiploc, pair.destTiploc);
    if (existingSlugs.has(slug)) {
      slug = `${slug}-${pair.originTiploc.toLowerCase()}-${pair.destTiploc.toLowerCase()}`;
    }
    existingSlugs.add(slug);
    const isCircular =
      pair.originTiploc === pair.destTiploc || origin.name === dest.name;
    missing.push({
      originTiploc: pair.originTiploc,
      destTiploc: pair.destTiploc,
      slug,
      originName: origin.name,
      destName: dest.name,
      originCrs: origin.crs,
      destCrs: dest.crs,
      isCircular,
    });
  }

  return missing;
}

const CONSIST_BACKFILL_INTERVAL_MS = 180_000;

interface PersistentRouteIdCache {
  loaded: boolean;
  byPair: Map<string, number>;
  slugs: Set<string>;
}

const routeIdCache: PersistentRouteIdCache = {
  loaded: false,
  byPair: new Map<string, number>(),
  slugs: new Set<string>(),
};

let lastConsistBackfillMs = 0;

export function clearRouteIdCache(): void {
  routeIdCache.loaded = false;
  routeIdCache.byPair.clear();
  routeIdCache.slugs.clear();
}

export async function ensureRouteIdsForPairs(
  pairs: ReadonlyArray<RoutePair>,
): Promise<Map<string, number>> {
  const pairMap = collectUniqueRoutePairs(pairs);
  const routeIdByPair = new Map<string, number>();
  if (pairMap.size === 0) return routeIdByPair;

  if (!routeIdCache.loaded) {
    const existing = await db
      .select({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
        slug: routes.slug,
      })
      .from(routes);

    routeIdCache.byPair.clear();
    routeIdCache.slugs.clear();
    for (const row of existing) {
      routeIdCache.byPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
      routeIdCache.slugs.add(row.slug);
    }
    routeIdCache.loaded = true;
  }

  for (const key of pairMap.keys()) {
    const cachedId = routeIdCache.byPair.get(key);
    if (cachedId !== undefined) {
      routeIdByPair.set(key, cachedId);
    }
  }

  const missing = buildMissingRouteRows(
    pairMap,
    routeIdByPair,
    routeIdCache.slugs,
  );

  for (const chunk of chunkArray(missing, 100)) {
    const inserted = await db
      .insert(routes)
      .values(chunk)
      .onConflictDoNothing()
      .returning({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
        slug: routes.slug,
      });

    for (const row of inserted) {
      const key = `${row.originTiploc}|${row.destTiploc}`;
      routeIdCache.byPair.set(key, row.id);
      routeIdCache.slugs.add(row.slug);
      routeIdByPair.set(key, row.id);
    }
  }

  // Re-fetch any concurrent inserts for pairs still missing from our map
  const hasUnresolved = Array.from(pairMap.keys()).some(
    (key) => !routeIdByPair.has(key),
  );
  if (hasUnresolved) {
    const refreshed = await db
      .select({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
        slug: routes.slug,
      })
      .from(routes);
    routeIdCache.byPair.clear();
    routeIdCache.slugs.clear();
    for (const row of refreshed) {
      const key = `${row.originTiploc}|${row.destTiploc}`;
      routeIdCache.byPair.set(key, row.id);
      routeIdCache.slugs.add(row.slug);
      if (pairMap.has(key)) {
        routeIdByPair.set(key, row.id);
      }
    }
  }

  return routeIdByPair;
}

async function ensureRouteIds(
  services: ActiveServiceState[],
): Promise<Map<string, number>> {
  return ensureRouteIdsForPairs(services);
}

export interface StopUpsertRow {
  rid: string;
  stopSeq: number;
  serviceDate: string;
  tiploc: string;
  stopType: string;
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  actualArr: Date | null;
  actualDep: Date | null;
  delayArrMin: number | null;
  delayDepMin: number | null;
  platform: string | null;
  isCancelled: boolean;
  loadingPct: number | null;
  coachLabels: string[] | null;
  coachLoadings: number[] | null;
  loadingCategory: string | null;
  typicalLoadingPct: number | null;
  updatedAt: Date;
}

/**
 * Selects only stops that actually need to be upserted for each dirty service.
 * When `dirtyStopSeqsByRid` is omitted (legacy callers), flushes all stops.
 * Replaced schedules and stops sanitized during flush always include their affected stops.
 */
export function collectStopRowsForFlush(
  services: ReadonlyArray<ActiveServiceState>,
  dirtyStopSeqsByRid: Map<string, Set<number> | "all"> | undefined,
  replacedRids: ReadonlySet<string>,
  sanitizedStopSeqsByRid: ReadonlyMap<string, ReadonlySet<number>>,
  now: Date,
): StopUpsertRow[] {
  const stopByKey = new Map<string, StopUpsertRow>();

  for (const svc of services) {
    const flushAll =
      replacedRids.has(svc.rid) ||
      !dirtyStopSeqsByRid ||
      dirtyStopSeqsByRid.get(svc.rid) === "all";
    const dirtySeqs = !flushAll
      ? (dirtyStopSeqsByRid.get(svc.rid) as Set<number> | undefined)
      : undefined;
    const sanitizedSeqs = sanitizedStopSeqsByRid.get(svc.rid);

    if (
      !flushAll &&
      (!dirtySeqs || dirtySeqs.size === 0) &&
      (!sanitizedSeqs || sanitizedSeqs.size === 0)
    ) {
      continue;
    }

    for (const stop of svc.stops) {
      if (
        !flushAll &&
        !dirtySeqs?.has(stop.stopSeq) &&
        !sanitizedSeqs?.has(stop.stopSeq)
      ) {
        continue;
      }
      stopByKey.set(`${svc.rid}|${stop.stopSeq}`, {
        rid: svc.rid,
        stopSeq: stop.stopSeq,
        serviceDate: svc.serviceDate,
        tiploc: stop.tiploc,
        stopType: stop.stopType,
        scheduledArr: stop.scheduledArr,
        scheduledDep: stop.scheduledDep,
        actualArr: stop.actualArr,
        actualDep: stop.actualDep,
        delayArrMin: stop.delayArrMin,
        delayDepMin: stop.delayDepMin,
        platform: stop.platform,
        isCancelled: stop.isCancelled,
        loadingPct: stop.loadingPct,
        coachLabels: stop.coachLabels ?? null,
        coachLoadings: stop.coachLoadings ?? null,
        loadingCategory: stop.loadingCategory ?? null,
        typicalLoadingPct: stop.typicalLoadingPct ?? null,
        updatedAt: now,
      });
    }
  }

  return Array.from(stopByKey.values());
}

export async function flushBatchToDb(
  batch: DrainedBatch,
  store?: TrainStateStore,
): Promise<{
  runsFlushed: number;
  stopsFlushed: number;
  consistsFlushed: number;
}> {
  const deletedRids = batch.deletedRids ?? [];
  const deletedAllocationKeys = batch.deletedAllocationKeys ?? [];
  const deletedTrainKeys = batch.deletedTrainKeys ?? [];

  for (const chunk of chunkArray(deletedRids, 100)) {
    await db.delete(serviceRuns).where(inArray(serviceRuns.rid, chunk));
  }
  for (const chunk of chunkArray(deletedAllocationKeys, 100)) {
    await db
      .delete(consistAllocations)
      .where(inArray(consistAllocations.allocationKey, chunk));
  }
  for (const tk of deletedTrainKeys) {
    await db
      .delete(consistAllocations)
      .where(
        and(
          eq(consistAllocations.serviceDate, tk.serviceDate),
          eq(consistAllocations.headcode, tk.headcode),
        ),
      );
  }

  const validServices = batch.services.filter(isValidServiceForDb);

  if (validServices.length === 0 && batch.consists.length === 0) {
    return { runsFlushed: 0, stopsFlushed: 0, consistsFlushed: 0 };
  }

  // Sanitize any non-monotonic or delay-mismatched stop actuals before flushing
  const sanitizedStopSeqsByRid = new Map<string, Set<number>>();
  const dirtyStopSeqsByRid = batch.dirtyStopSeqsByRid;
  for (const svc of validServices) {
    const dirtySeqs = dirtyStopSeqsByRid?.get(svc.rid);
    if (
      dirtyStopSeqsByRid &&
      !svc.stopsReplaced &&
      dirtySeqs !== "all" &&
      (!dirtySeqs || dirtySeqs.size === 0)
    ) {
      continue;
    }
    const { stops: cleanedStops, modifiedIndices } =
      sanitizeCorruptedStopActuals(svc.stops);
    if (modifiedIndices.length > 0) {
      svc.stops = cleanedStops;
      sanitizedStopSeqsByRid.set(
        svc.rid,
        new Set(modifiedIndices.map((idx) => cleanedStops[idx].stopSeq)),
      );
      const first = cleanedStops[0];
      const last = cleanedStops[cleanedStops.length - 1];
      const hasAnyActual = cleanedStops.some(
        (s) => s.actualArr != null || s.actualDep != null,
      );
      svc.actualDeparture = !first.isCancelled
        ? (first.actualDep ?? first.actualArr)
        : null;
      svc.actualArrival = !last.isCancelled
        ? (last.actualArr ?? last.actualDep)
        : null;
      const schedArr = last.scheduledArr ?? last.scheduledDep;
      const rawDelayMin =
        !svc.isCancelled && !last.isCancelled && svc.actualArrival && schedArr
          ? Math.trunc(
              (svc.actualArrival.getTime() - schedArr.getTime()) / 60_000,
            )
          : null;
      svc.delayMin =
        rawDelayMin != null && svc.tocCode !== "CS" && rawDelayMin < -45
          ? null
          : rawDelayMin;
      let maxStopDelay: number | null = null;
      for (const s of cleanedStops) {
        if (s.isCancelled) continue;
        for (const d of [s.delayArrMin, s.delayDepMin]) {
          if (d != null && (maxStopDelay == null || d > maxStopDelay)) {
            maxStopDelay = d;
          }
        }
      }
      svc.maxDelayMin = maxStopDelay;
      svc.status = svc.isCancelled
        ? "cancelled"
        : svc.actualArrival != null
          ? "completed"
          : hasAnyActual
            ? "running"
            : "scheduled";
      const dr = computeDelayRepay(
        svc.delayMin,
        svc.isCancelled || last.isCancelled,
        svc.tocCode,
      );
      svc.delayRepayTier = dr.tier;
      svc.delayRepayEligible = dr.eligible;
    }
  }

  const routeIdByPair = await ensureRouteIds(validServices);
  const now = new Date();

  const runValues = validServices.map((svc) => {
    const schedDuration = scheduledDurationMinutes(
      svc.scheduledDeparture,
      svc.scheduledArrival,
    );
    const actDuration = actualDurationMinutes(svc, schedDuration);

    return {
      rid: svc.rid,
      uid: svc.uid,
      headcode: svc.headcode,
      serviceDate: svc.serviceDate,
      tocCode: svc.tocCode,
      routeId:
        routeIdByPair.get(`${svc.originTiploc}|${svc.destTiploc}`) ?? null,
      originTiploc: svc.originTiploc,
      destTiploc: svc.destTiploc,
      scheduledDeparture: svc.scheduledDeparture,
      scheduledArrival: svc.scheduledArrival,
      actualDeparture: svc.actualDeparture,
      actualArrival: svc.actualArrival,
      scheduledDurationMin: schedDuration,
      actualDurationMin: actDuration,
      delayMin: svc.delayMin,
      maxDelayMin: svc.maxDelayMin,
      isCancelled: svc.isCancelled,
      isPartCancelled: svc.isPartCancelled,
      cancelReasonCode: svc.cancelReasonCode,
      lateReasonCode: svc.lateReasonCode,
      delayRepayTier: svc.delayRepayTier,
      delayRepayEligible: svc.delayRepayEligible,
      carriageCount: svc.carriageCount,
      totalSeats: svc.totalSeats,
      totalLengthMm: svc.totalLengthMm,
      fleetId: svc.fleetId,
      trainClass: svc.trainClass,
      unitNumbers: svc.unitNumbers,
      coachMeta: svc.coachMeta ?? null,
      defectCount: svc.defectCount,
      liveLoadingPct: svc.liveLoadingPct,
      liveLoadingCoaches: svc.liveLoadingCoaches,
      liveLoadingTiploc: svc.liveLoadingTiploc,
      liveLoadingSource: svc.liveLoadingSource ?? null,
      typicalLoadingPct: svc.typicalLoadingPct ?? null,
      liveLoadingUpdatedAt: svc.liveLoadingUpdatedAt,
      status: svc.status,
      updatedAt: now,
    };
  });

  for (const chunk of chunkArray(runValues, 100)) {
    await db
      .insert(serviceRuns)
      .values(chunk)
      .onConflictDoUpdate({
        target: serviceRuns.rid,
        set: {
          headcode: sql`COALESCE(excluded.headcode, ${serviceRuns.headcode})`,
          tocCode: sql`CASE WHEN excluded.toc_code = 'UNK' THEN ${serviceRuns.tocCode} ELSE excluded.toc_code END`,
          routeId: sql`COALESCE(excluded.route_id, ${serviceRuns.routeId})`,
          originTiploc: sql`excluded.origin_tiploc`,
          destTiploc: sql`excluded.dest_tiploc`,
          scheduledDeparture: sql`COALESCE(excluded.scheduled_departure, ${serviceRuns.scheduledDeparture})`,
          scheduledArrival: sql`COALESCE(excluded.scheduled_arrival, ${serviceRuns.scheduledArrival})`,
          actualDeparture: sql`excluded.actual_departure`,
          actualArrival: sql`excluded.actual_arrival`,
          scheduledDurationMin: sql`COALESCE(excluded.scheduled_duration_min, ${serviceRuns.scheduledDurationMin})`,
          actualDurationMin: sql`excluded.actual_duration_min`,
          delayMin: sql`excluded.delay_min`,
          maxDelayMin: sql`excluded.max_delay_min`,
          isCancelled: sql`excluded.is_cancelled`,
          isPartCancelled: sql`excluded.is_part_cancelled`,
          cancelReasonCode: sql`excluded.cancel_reason_code`,
          lateReasonCode: sql`COALESCE(excluded.late_reason_code, ${serviceRuns.lateReasonCode})`,
          delayRepayTier: sql`excluded.delay_repay_tier`,
          delayRepayEligible: sql`excluded.delay_repay_eligible`,
          carriageCount: sql`CASE
            WHEN excluded.train_class IS NULL
              AND (
                ${serviceRuns.trainClass} IS NOT NULL
                OR (${serviceRuns.totalSeats} IS NOT NULL AND ${serviceRuns.totalSeats} > 0)
              )
            THEN ${serviceRuns.carriageCount}
            ELSE COALESCE(excluded.carriage_count, ${serviceRuns.carriageCount})
          END`,
          totalSeats: sql`CASE
            WHEN excluded.train_class IS NOT NULL THEN excluded.total_seats
            ELSE COALESCE(excluded.total_seats, ${serviceRuns.totalSeats})
          END`,
          totalLengthMm: sql`COALESCE(excluded.total_length_mm, ${serviceRuns.totalLengthMm})`,
          fleetId: sql`COALESCE(excluded.fleet_id, ${serviceRuns.fleetId})`,
          trainClass: sql`COALESCE(excluded.train_class, ${serviceRuns.trainClass})`,
          unitNumbers: sql`COALESCE(excluded.unit_numbers, ${serviceRuns.unitNumbers})`,
          coachMeta: sql`COALESCE(excluded.coach_meta, ${serviceRuns.coachMeta})`,
          defectCount: sql`CASE WHEN excluded.train_class IS NOT NULL THEN excluded.defect_count ELSE ${serviceRuns.defectCount} END`,
          liveLoadingPct: sql`CASE
            WHEN excluded.status IN ('completed', 'cancelled') OR excluded.is_cancelled THEN NULL
            ELSE COALESCE(excluded.live_loading_pct, ${serviceRuns.liveLoadingPct})
          END`,
          liveLoadingCoaches: sql`CASE
            WHEN excluded.status IN ('completed', 'cancelled') OR excluded.is_cancelled THEN NULL
            ELSE COALESCE(excluded.live_loading_coaches, ${serviceRuns.liveLoadingCoaches})
          END`,
          liveLoadingTiploc: sql`CASE
            WHEN excluded.status IN ('completed', 'cancelled') OR excluded.is_cancelled THEN NULL
            ELSE COALESCE(excluded.live_loading_tiploc, ${serviceRuns.liveLoadingTiploc})
          END`,
          liveLoadingSource: sql`CASE
            WHEN excluded.status IN ('completed', 'cancelled') OR excluded.is_cancelled THEN NULL
            ELSE COALESCE(excluded.live_loading_source, ${serviceRuns.liveLoadingSource})
          END`,
          typicalLoadingPct: sql`COALESCE(excluded.typical_loading_pct, ${serviceRuns.typicalLoadingPct})`,
          liveLoadingUpdatedAt: sql`CASE
            WHEN excluded.status IN ('completed', 'cancelled') OR excluded.is_cancelled THEN NULL
            ELSE COALESCE(excluded.live_loading_updated_at, ${serviceRuns.liveLoadingUpdatedAt})
          END`,
          status: sql`excluded.status`,
          updatedAt: now,
        },
      });
  }

  // Prune stale stops whenever a service's schedule was replaced or shortened
  const replacedServices = validServices.filter((svc) => svc.stopsReplaced);
  const replacedRids = new Set(replacedServices.map((svc) => svc.rid));
  for (const chunk of chunkArray(replacedServices, 25)) {
    await Promise.all(
      chunk.map(async (svc) => {
        await db.execute(sql`
          DELETE FROM service_stops
          WHERE rid = ${svc.rid}
            AND stop_seq >= ${svc.stops.length}
        `);
        svc.stopsReplaced = false;
      }),
    );
  }

  const stopValues = collectStopRowsForFlush(
    validServices,
    dirtyStopSeqsByRid,
    replacedRids,
    sanitizedStopSeqsByRid,
    now,
  );

  for (const chunk of chunkArray(stopValues, 200)) {
    await db
      .insert(serviceStops)
      .values(chunk)
      .onConflictDoUpdate({
        target: [serviceStops.rid, serviceStops.stopSeq],
        set: {
          tiploc: sql`excluded.tiploc`,
          stopType: sql`excluded.stop_type`,
          scheduledArr: sql`excluded.scheduled_arr`,
          scheduledDep: sql`excluded.scheduled_dep`,
          actualArr: sql`excluded.actual_arr`,
          actualDep: sql`excluded.actual_dep`,
          delayArrMin: sql`excluded.delay_arr_min`,
          delayDepMin: sql`excluded.delay_dep_min`,
          platform: sql`excluded.platform`,
          isCancelled: sql`excluded.is_cancelled`,
          loadingPct: sql`CASE WHEN ${serviceStops.tiploc} = excluded.tiploc THEN COALESCE(excluded.loading_pct, ${serviceStops.loadingPct}) ELSE excluded.loading_pct END`,
          coachLabels: sql`CASE WHEN ${serviceStops.tiploc} = excluded.tiploc THEN COALESCE(excluded.coach_labels, ${serviceStops.coachLabels}) ELSE excluded.coach_labels END`,
          coachLoadings: sql`CASE WHEN ${serviceStops.tiploc} = excluded.tiploc THEN COALESCE(excluded.coach_loadings, ${serviceStops.coachLoadings}) ELSE excluded.coach_loadings END`,
          loadingCategory: sql`CASE WHEN ${serviceStops.tiploc} = excluded.tiploc THEN COALESCE(excluded.loading_category, ${serviceStops.loadingCategory}) ELSE excluded.loading_category END`,
          typicalLoadingPct: sql`CASE WHEN ${serviceStops.tiploc} = excluded.tiploc THEN COALESCE(excluded.typical_loading_pct, ${serviceStops.typicalLoadingPct}) ELSE excluded.typical_loading_pct END`,
          updatedAt: now,
        },
      });
  }

  await upsertConsists(batch.consists, now);

  // Backfill newly stored consist allocations immediately when consists arrive,
  // or at most every 3 minutes when only service_runs flushed.
  const nowMs = Date.now();
  if (
    batch.consists.length > 0 ||
    (validServices.length > 0 &&
      nowMs - lastConsistBackfillMs >= CONSIST_BACKFILL_INTERVAL_MS)
  ) {
    lastConsistBackfillMs = nowMs;
    await backfillConsistAllocations(store, { lookbackDays: 2 });
  }

  return {
    runsFlushed: runValues.length,
    stopsFlushed: stopValues.length,
    consistsFlushed: batch.consists.length,
  };
}

interface BackfilledConsistRow {
  rid: string;
  carriage_count: number | null;
  total_seats: number | null;
  total_length_mm: number | null;
  fleet_id: string | null;
  train_class: string | null;
  unit_numbers: string[] | null;
  defect_count: number;
}

function syncReturnedConsistRows(
  rows: unknown[],
  store?: TrainStateStore,
): void {
  if (!store || rows.length === 0) return;
  for (const row of rows as BackfilledConsistRow[]) {
    store.syncBackfilledConsist(row.rid, {
      carriageCount: row.carriage_count,
      totalSeats: row.total_seats,
      totalLengthMm: row.total_length_mm,
      fleetId: row.fleet_id,
      trainClass: row.train_class,
      unitNumbers: Array.isArray(row.unit_numbers) ? row.unit_numbers : null,
      defectCount: Number(row.defect_count ?? 0),
    });
  }
}

export async function backfillConsistAllocations(
  store?: TrainStateStore,
  options?: { lookbackDays?: number },
): Promise<void> {
  const lookbackDays = options?.lookbackDays;
  const minServiceDate =
    lookbackDays != null
      ? addCalendarDays(getTodayUkDateStr(), -Math.max(0, lookbackDays))
      : null;
  const dateFilterSql = minServiceDate
    ? sql`AND sr.service_date >= ${minServiceDate} AND ca.service_date >= ${minServiceDate}`
    : sql``;

  const effectiveClassExpr = sql`COALESCE(ca.train_class, sr.train_class, '')`;
  const maxCarriagesExpr = sql`CASE
    WHEN sr.toc_code = 'ES' OR ${effectiveClassExpr} = 'Class 373' THEN 20
    WHEN ${effectiveClassExpr} = 'Class 374' THEN 16
    WHEN sr.toc_code = 'CS' OR LOWER(${effectiveClassExpr}) IN ('class 66', 'class 73', 'class 92', 'mark 5', 'mk5') THEN 18
    WHEN ${effectiveClassExpr} = 'Class 139' THEN 1
    WHEN ${effectiveClassExpr} = 'Class 484' THEN 2
    WHEN ${effectiveClassExpr} = 'Class 231' THEN 4
    WHEN ${effectiveClassExpr} IN ('Class 67', 'Class 68') THEN 5
    WHEN ${effectiveClassExpr} IN ('Class 170', 'Class 185', 'Class 320', 'Class 323', 'Class 717') THEN 6
    WHEN ${effectiveClassExpr} = 'Class 807' THEN 7
    WHEN ${effectiveClassExpr} = 'Class 345' THEN 9
    WHEN ${effectiveClassExpr} IN ('Class 220', 'Class 221', 'Class 222', 'Class 701', 'Class 720', 'Class 730', 'Class 800', 'Class 801', 'Class 802', 'Class 803', 'Class 805', 'Class 810') THEN 10
    WHEN ${effectiveClassExpr} IN ('Class 91', 'Class 390') THEN 11
    ELSE 12
  END`;
  const minCarriagesExpr = sql`CASE
    WHEN ${effectiveClassExpr} IN ('Class 57', 'Class 67', 'Class 68', 'Class 91') THEN 2
    ELSE 1
  END`;
  const maxSeatsExpr = sql`CASE
    WHEN sr.toc_code IN ('ES', 'CS') OR ${effectiveClassExpr} IN ('Class 373', 'Class 374') THEN 1400
    ELSE 1250
  END`;
  const maxLengthExpr = sql`CASE
    WHEN sr.toc_code IN ('ES', 'CS') OR ${effectiveClassExpr} IN ('Class 373', 'Class 374') THEN 420000
    ELSE 300000
  END`;
  const plausibleConsistCond = sql`
    ca.carriage_count BETWEEN (${minCarriagesExpr}) AND (${maxCarriagesExpr})
    AND (${effectiveClassExpr} NOT IN ('Class 185', 'Class 320', 'Class 323') OR ca.carriage_count IN (3, 6))
    AND (${effectiveClassExpr} <> 'Class 231' OR ca.carriage_count = 4)
    AND (${effectiveClassExpr} <> 'Class 345' OR ca.carriage_count = 9)
    AND (${effectiveClassExpr} <> 'Class 484' OR ca.carriage_count = 2)
    AND (${effectiveClassExpr} <> 'Class 717' OR ca.carriage_count = 6)
    AND (${effectiveClassExpr} <> 'Class 745' OR ca.carriage_count = 12)
    AND (${effectiveClassExpr} <> 'Class 807' OR ca.carriage_count = 7)
    AND COALESCE(ca.total_seats, 0) <= (${maxSeatsExpr})
    AND COALESCE(ca.total_seats, 0) <= ca.carriage_count * 125
    AND COALESCE(ca.total_length_mm, 0) <= (${maxLengthExpr})
  `;
  const minSeatsPerCarExpr = sql`CASE
    WHEN sr.toc_code = 'CS' OR LOWER(${effectiveClassExpr}) IN ('class 139', 'class 755', 'class 756', 'class 231', 'class 57', 'class 66', 'class 67', 'class 73', 'class 92', 'mark 5', 'mk5') THEN 0
    WHEN ${effectiveClassExpr} = 'Class 158' THEN 55
    WHEN ${effectiveClassExpr} = 'Class 166' THEN 60
    WHEN ${effectiveClassExpr} = 'Class 170' THEN 48
    WHEN ${effectiveClassExpr} = 'Class 450' THEN 55
    WHEN ${effectiveClassExpr} = 'Class 458' THEN 48
    WHEN ca.carriage_count >= 2 THEN 35
    ELSE 15
  END`;
  const plausibleSeatsCond = sql`
    ${plausibleConsistCond}
    AND ca.total_seats > 0
    AND ca.total_seats >= ca.carriage_count * (${minSeatsPerCarExpr})
  `;
  const compatibleTocAndClassCond = sql`
    (
      ca.responsible_ru IS NULL
      OR ca.responsible_ru !~ '^[A-Za-z]{2}$'
      OR (
        CASE UPPER(ca.responsible_ru)
          WHEN 'GA' THEN 'LE'
          WHEN 'EC' THEN 'GR'
          WHEN 'LN' THEN 'LM'
          WHEN 'WM' THEN 'LM'
          WHEN 'TF' THEN 'AW'
          ELSE UPPER(ca.responsible_ru)
        END
      ) = sr.toc_code
    )
    AND (sr.train_class IS NULL OR ca.train_class IS NULL OR sr.train_class = ca.train_class)
  `;

  const primaryRes = await db.execute(sql`
    UPDATE service_runs sr
    SET
      carriage_count = CASE
        WHEN ${plausibleConsistCond} THEN COALESCE(ca.carriage_count, sr.carriage_count)
        ELSE sr.carriage_count
      END,
      total_seats = CASE
        WHEN ${plausibleSeatsCond} THEN ca.total_seats
        WHEN sr.train_class IS NOT NULL AND ca.train_class IS NOT NULL AND sr.train_class = ca.train_class AND sr.carriage_count = ca.carriage_count THEN sr.total_seats
        ELSE NULL
      END,
      total_length_mm = CASE
        WHEN ${plausibleConsistCond} THEN COALESCE(ca.total_length_mm, sr.total_length_mm)
        ELSE sr.total_length_mm
      END,
      fleet_id = COALESCE(ca.fleet_id, sr.fleet_id),
      train_class = COALESCE(ca.train_class, sr.train_class),
      unit_numbers = COALESCE(ca.unit_numbers, sr.unit_numbers),
      defect_count = ca.defect_count,
      updated_at = NOW()
    FROM consist_allocations ca
    WHERE (ca.rid IS NULL OR ca.rid = sr.rid)
      ${dateFilterSql}
      AND sr.service_date = ca.service_date
      AND sr.headcode = ca.headcode
      AND sr.origin_tiploc = ca.origin_tiploc
      AND sr.dest_tiploc = ca.dest_tiploc
      AND ${compatibleTocAndClassCond}
      AND (
        ca.origin_date_time IS NULL
        OR sr.scheduled_departure IS NULL
        OR ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) <= 600
      )
      AND (sr.train_class IS NULL OR sr.total_seats IS NULL)
      AND (ca.train_class IS NOT NULL OR ca.total_seats IS NOT NULL)
    RETURNING sr.rid, sr.carriage_count, sr.total_seats, sr.total_length_mm, sr.fleet_id, sr.train_class, sr.unit_numbers, sr.defect_count
  `);
  syncReturnedConsistRows(primaryRes.rows, store);

  await db.execute(sql`
    UPDATE consist_allocations ca
    SET rid = sr.rid
    FROM service_runs sr
    WHERE ca.rid IS NULL
      ${dateFilterSql}
      AND sr.service_date = ca.service_date
      AND sr.headcode = ca.headcode
      AND sr.origin_tiploc = ca.origin_tiploc
      AND sr.dest_tiploc = ca.dest_tiploc
      AND ${compatibleTocAndClassCond}
      AND (
        ca.origin_date_time IS NULL
        OR sr.scheduled_departure IS NULL
        OR ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) <= 600
      )
  `);

  // Secondary fallback for truncated/part-cancelled runs where origin or dest shifted
  const fallbackRes = await db.execute(sql`
    UPDATE service_runs sr
    SET
      carriage_count = CASE
        WHEN ${plausibleConsistCond} THEN COALESCE(ca.carriage_count, sr.carriage_count)
        ELSE sr.carriage_count
      END,
      total_seats = CASE
        WHEN ${plausibleSeatsCond} THEN ca.total_seats
        WHEN sr.train_class IS NOT NULL AND ca.train_class IS NOT NULL AND sr.train_class = ca.train_class AND sr.carriage_count = ca.carriage_count THEN sr.total_seats
        ELSE NULL
      END,
      total_length_mm = CASE
        WHEN ${plausibleConsistCond} THEN COALESCE(ca.total_length_mm, sr.total_length_mm)
        ELSE sr.total_length_mm
      END,
      fleet_id = COALESCE(ca.fleet_id, sr.fleet_id),
      train_class = COALESCE(ca.train_class, sr.train_class),
      unit_numbers = COALESCE(ca.unit_numbers, sr.unit_numbers),
      defect_count = ca.defect_count,
      updated_at = NOW()
    FROM consist_allocations ca
    WHERE ca.rid IS NULL
      ${dateFilterSql}
      AND sr.service_date = ca.service_date
      AND sr.headcode = ca.headcode
      AND (sr.origin_tiploc = ca.origin_tiploc OR sr.dest_tiploc = ca.dest_tiploc)
      AND ${compatibleTocAndClassCond}
      AND ca.origin_date_time IS NOT NULL
      AND sr.scheduled_departure IS NOT NULL
      AND ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) <= 300
      AND (sr.train_class IS NULL OR sr.total_seats IS NULL)
      AND (ca.train_class IS NOT NULL OR ca.total_seats IS NOT NULL)
    RETURNING sr.rid, sr.carriage_count, sr.total_seats, sr.total_length_mm, sr.fleet_id, sr.train_class, sr.unit_numbers, sr.defect_count
  `);
  syncReturnedConsistRows(fallbackRes.rows, store);

  await db.execute(sql`
    UPDATE consist_allocations ca
    SET rid = sr.rid
    FROM service_runs sr
    WHERE ca.rid IS NULL
      ${dateFilterSql}
      AND sr.service_date = ca.service_date
      AND sr.headcode = ca.headcode
      AND (sr.origin_tiploc = ca.origin_tiploc OR sr.dest_tiploc = ca.dest_tiploc)
      AND ${compatibleTocAndClassCond}
      AND ca.origin_date_time IS NOT NULL
      AND sr.scheduled_departure IS NOT NULL
      AND ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) <= 300
  `);
}

/**
 * Loads recent active/today scheduled services and stops from PostgreSQL into
 * TrainStateStore at startup so restarts mid-day do not orphan TS updates.
 */
export async function hydrateActiveServicesFromDb(
  store: TrainStateStore,
): Promise<number> {
  const now = new Date();
  const today = getTodayUkDateStr(now);
  const yesterday = addCalendarDays(today, -1);
  const sixHoursAgo = new Date(now.getTime() - 6 * 3600 * 1000);
  const sixHoursAhead = new Date(now.getTime() + 6 * 3600 * 1000);
  const ninetyMinAgo = new Date(now.getTime() - 90 * 60 * 1000);

  const runs = await db
    .select()
    .from(serviceRuns)
    .where(
      and(
        gte(serviceRuns.serviceDate, yesterday),
        notInArray(serviceRuns.tocCode, [...EXCLUDED_TOC_CODES]),
        sql`COALESCE(${serviceRuns.scheduledArrival}, ${serviceRuns.scheduledDeparture}, ${serviceRuns.updatedAt}) >= ${sixHoursAgo}`,
        sql`(${serviceRuns.scheduledDeparture} IS NULL OR COALESCE(${serviceRuns.scheduledDeparture}, ${serviceRuns.scheduledArrival}) <= ${sixHoursAhead})`,
        or(
          eq(serviceRuns.status, "scheduled"),
          eq(serviceRuns.status, "running"),
          gte(serviceRuns.updatedAt, ninetyMinAgo),
        ),
      ),
    );

  if (runs.length === 0) return 0;

  const stopsByRid = new Map<string, ActiveStopState[]>();
  const rids = runs.map((r) => r.rid);
  for (const ridChunk of chunkArray(rids, 500)) {
    const stopRows = await db
      .select()
      .from(serviceStops)
      .where(inArray(serviceStops.rid, ridChunk))
      .orderBy(serviceStops.rid, serviceStops.stopSeq);

    for (const row of stopRows) {
      const arr = stopsByRid.get(row.rid) ?? [];
      arr.push({
        stopSeq: row.stopSeq,
        tiploc: row.tiploc,
        stopType: (row.stopType as "OR" | "IP" | "DT") || "IP",
        scheduledArr: row.scheduledArr,
        scheduledDep: row.scheduledDep,
        actualArr: row.actualArr,
        actualDep: row.actualDep,
        delayArrMin: row.delayArrMin,
        delayDepMin: row.delayDepMin,
        platform: row.platform,
        isCancelled: row.isCancelled,
        loadingPct: row.loadingPct,
        coachLabels: row.coachLabels,
        coachLoadings: row.coachLoadings,
        loadingCategory: row.loadingCategory,
        typicalLoadingPct: row.typicalLoadingPct,
      });
      stopsByRid.set(row.rid, arr);
    }
  }

  let hydrated = 0;
  for (const run of runs) {
    const stops = stopsByRid.get(run.rid);
    if (!stops || stops.length < 2) continue;
    if (run.originTiploc === run.destTiploc && stops.length < 3) continue;

    store.hydrateService({
      rid: run.rid,
      uid: run.uid,
      headcode: run.headcode,
      serviceDate: run.serviceDate,
      tocCode: run.tocCode,
      originTiploc: run.originTiploc,
      destTiploc: run.destTiploc,
      scheduledDeparture: run.scheduledDeparture,
      scheduledArrival: run.scheduledArrival,
      actualDeparture: run.actualDeparture,
      actualArrival: run.actualArrival,
      delayMin: run.delayMin,
      maxDelayMin: run.maxDelayMin,
      isCancelled: run.isCancelled,
      isPartCancelled: run.isPartCancelled,
      cancelReasonCode: run.cancelReasonCode,
      lateReasonCode: run.lateReasonCode,
      delayRepayTier: run.delayRepayTier,
      delayRepayEligible: run.delayRepayEligible,
      carriageCount: run.carriageCount,
      totalSeats: run.totalSeats,
      totalLengthMm: run.totalLengthMm,
      fleetId: run.fleetId,
      trainClass: run.trainClass,
      unitNumbers: run.unitNumbers,
      coachMeta: run.coachMeta,
      defectCount: run.defectCount,
      liveLoadingPct: run.liveLoadingPct,
      liveLoadingCoaches: run.liveLoadingCoaches,
      liveLoadingTiploc: run.liveLoadingTiploc,
      liveLoadingSource: run.liveLoadingSource,
      typicalLoadingPct: run.typicalLoadingPct,
      liveLoadingUpdatedAt: run.liveLoadingUpdatedAt,
      status:
        (run.status as ActiveServiceState["status"]) ?? "scheduled",
      stops,
      stopsReplaced: false,
      deactivated: false,
      lastUpdatedAt: run.updatedAt,
    });
    hydrated += 1;
  }

  return hydrated;
}

async function upsertConsists(
  consists: ParsedConsistAllocation[],
  now: Date,
): Promise<void> {
  if (consists.length === 0) return;

  const rows = consists.map((c) => ({
    allocationKey: c.allocationKey,
    serviceDate: c.serviceDate,
    headcode: c.headcode,
    coreId: c.coreId,
    responsibleRu: c.responsibleRu,
    originTiploc: c.originTiploc,
    destTiploc: c.destTiploc,
    originDateTime: c.originDateTime,
    destDateTime: c.destDateTime,
    unitNumbers: c.unitNumbers,
    fleetId: c.fleetId,
    trainClass: c.trainClass,
    carriageCount: c.carriageCount || null,
    totalSeats: c.totalSeats || null,
    totalLengthMm: c.totalLengthMm || null,
    totalWeightTonnes: c.totalWeightTonnes || null,
    maxSpeedMph: c.maxSpeedMph,
    defectCount: c.defectCount,
    defectsJson: c.defects,
    updatedAt: now,
  }));

  for (const chunk of chunkArray(rows, 100)) {
    await db
      .insert(consistAllocations)
      .values(chunk)
      .onConflictDoUpdate({
        target: consistAllocations.allocationKey,
        set: {
          coreId: sql`COALESCE(excluded.core_id, ${consistAllocations.coreId})`,
          responsibleRu: sql`COALESCE(excluded.responsible_ru, ${consistAllocations.responsibleRu})`,
          unitNumbers: sql`excluded.unit_numbers`,
          fleetId: sql`COALESCE(excluded.fleet_id, ${consistAllocations.fleetId})`,
          trainClass: sql`COALESCE(excluded.train_class, ${consistAllocations.trainClass})`,
          carriageCount: sql`CASE
            WHEN excluded.train_class IS DISTINCT FROM ${consistAllocations.trainClass}
              OR excluded.carriage_count IS DISTINCT FROM ${consistAllocations.carriageCount}
              OR excluded.unit_numbers IS DISTINCT FROM ${consistAllocations.unitNumbers}
            THEN excluded.carriage_count
            ELSE COALESCE(excluded.carriage_count, ${consistAllocations.carriageCount})
          END`,
          totalSeats: sql`CASE
            WHEN excluded.train_class IS DISTINCT FROM ${consistAllocations.trainClass}
              OR excluded.carriage_count IS DISTINCT FROM ${consistAllocations.carriageCount}
              OR excluded.unit_numbers IS DISTINCT FROM ${consistAllocations.unitNumbers}
            THEN excluded.total_seats
            ELSE COALESCE(excluded.total_seats, ${consistAllocations.totalSeats})
          END`,
          totalLengthMm: sql`CASE
            WHEN excluded.train_class IS DISTINCT FROM ${consistAllocations.trainClass}
              OR excluded.carriage_count IS DISTINCT FROM ${consistAllocations.carriageCount}
              OR excluded.unit_numbers IS DISTINCT FROM ${consistAllocations.unitNumbers}
            THEN excluded.total_length_mm
            ELSE COALESCE(excluded.total_length_mm, ${consistAllocations.totalLengthMm})
          END`,
          totalWeightTonnes: sql`CASE
            WHEN excluded.train_class IS DISTINCT FROM ${consistAllocations.trainClass}
              OR excluded.carriage_count IS DISTINCT FROM ${consistAllocations.carriageCount}
              OR excluded.unit_numbers IS DISTINCT FROM ${consistAllocations.unitNumbers}
            THEN excluded.total_weight_tonnes
            ELSE COALESCE(excluded.total_weight_tonnes, ${consistAllocations.totalWeightTonnes})
          END`,
          maxSpeedMph: sql`CASE
            WHEN excluded.train_class IS DISTINCT FROM ${consistAllocations.trainClass}
              OR excluded.carriage_count IS DISTINCT FROM ${consistAllocations.carriageCount}
              OR excluded.unit_numbers IS DISTINCT FROM ${consistAllocations.unitNumbers}
            THEN excluded.max_speed_mph
            ELSE COALESCE(excluded.max_speed_mph, ${consistAllocations.maxSpeedMph})
          END`,
          defectCount: sql`excluded.defect_count`,
          defectsJson: sql`excluded.defects_json`,
          updatedAt: now,
        },
      });
  }
}

export async function updateHeartbeat(
  feedName: "darwin" | "consist",
  data: {
    status: string;
    lastMessageAt: Date | null;
    lastFlushAt?: Date | null;
    messagesProcessed: number;
    activeInMemory: number;
    lastError: string | null;
  },
): Promise<void> {
  const now = new Date();
  await db
    .insert(workerHeartbeats)
    .values({
      feedName,
      status: data.status,
      lastMessageAt: data.lastMessageAt,
      lastFlushAt: data.lastFlushAt ?? now,
      messagesProcessed: data.messagesProcessed,
      activeInMemory: data.activeInMemory,
      lastError: data.lastError,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: workerHeartbeats.feedName,
      set: {
        status: data.status,
        lastMessageAt: data.lastMessageAt,
        lastFlushAt: data.lastFlushAt ?? now,
        messagesProcessed: data.messagesProcessed,
        activeInMemory: data.activeInMemory,
        lastError: data.lastError,
        updatedAt: now,
      },
    });
}

export async function getAllHeartbeats() {
  return db
    .select()
    .from(workerHeartbeats)
    .orderBy(eq(workerHeartbeats.feedName, "darwin"));
}

/**
 * Updates already-stored routes and daily_station_stats rows whenever the
 * local CORPUS station lookup resolves a more readable name, CRS, or slug.
 */
export async function backfillStoredStationNames(): Promise<{
  routesUpdated: number;
  stationsUpdated: number;
}> {
  let routesUpdated = 0;
  let stationsUpdated = 0;

  const existingRoutes = await db
    .select({
      id: routes.id,
      originTiploc: routes.originTiploc,
      destTiploc: routes.destTiploc,
      slug: routes.slug,
      originName: routes.originName,
      destName: routes.destName,
      originCrs: routes.originCrs,
      destCrs: routes.destCrs,
      isCircular: routes.isCircular,
    })
    .from(routes);

  const usedSlugs = new Set(existingRoutes.map((r) => r.slug));

  for (const r of existingRoutes) {
    const origin = resolveStation(r.originTiploc);
    const dest = resolveStation(r.destTiploc);
    const isCircular =
      r.originTiploc === r.destTiploc || origin.name === dest.name;
    if (!origin.known && !dest.known && isCircular === r.isCircular) continue;

    const slugSuffix = `${r.originTiploc.toLowerCase()}-${r.destTiploc.toLowerCase()}`;
    let nextSlug = r.slug;
    const candidateSlug = buildRouteSlug(r.originTiploc, r.destTiploc);
    const disambiguatedSlug = `${candidateSlug}-${slugSuffix}`;
    if (
      candidateSlug !== r.slug &&
      !usedSlugs.has(candidateSlug)
    ) {
      usedSlugs.delete(r.slug);
      usedSlugs.add(candidateSlug);
      nextSlug = candidateSlug;
    } else if (
      candidateSlug !== r.slug &&
      r.slug !== disambiguatedSlug &&
      !usedSlugs.has(disambiguatedSlug)
    ) {
      usedSlugs.delete(r.slug);
      usedSlugs.add(disambiguatedSlug);
      nextSlug = disambiguatedSlug;
    }

    const needsUpdate =
      origin.name !== r.originName ||
      dest.name !== r.destName ||
      origin.crs !== r.originCrs ||
      dest.crs !== r.destCrs ||
      nextSlug !== r.slug ||
      isCircular !== r.isCircular;

    if (needsUpdate) {
      await db
        .update(routes)
        .set({
          slug: nextSlug,
          originName: origin.name,
          destName: dest.name,
          originCrs: origin.crs,
          destCrs: dest.crs,
          isCircular,
        })
        .where(eq(routes.id, r.id));
      routesUpdated += 1;
    }
  }

  if (routesUpdated > 0) {
    clearRouteIdCache();
  }

  const stationRows = await db.execute(sql`
    SELECT DISTINCT tiploc, station_name, crs
    FROM daily_station_stats
  `);

  for (const row of stationRows.rows as Array<{
    tiploc: string;
    station_name: string;
    crs: string | null;
  }>) {
    const resolved = resolveStation(row.tiploc);
    if (!resolved.known) continue;
    if (resolved.name !== row.station_name || resolved.crs !== row.crs) {
      await db.execute(sql`
        UPDATE daily_station_stats
        SET station_name = ${resolved.name},
            crs = ${resolved.crs}
        WHERE tiploc = ${row.tiploc}
      `);
      stationsUpdated += 1;
    }
  }

  return { routesUpdated, stationsUpdated };
}
