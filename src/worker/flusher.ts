import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  consistAllocations,
  routes,
  serviceRuns,
  serviceStops,
  workerHeartbeats,
} from "@/db/schema";
import type { ParsedConsistAllocation } from "@/lib/feeds/consist-parser";
import { buildRouteSlug, resolveStation } from "@/lib/rail/stations";
import type { ActiveServiceState, DrainedBatch } from "./state-store";

const CHUNK_SIZE = 150;

function chunkArray<T>(items: T[], size = CHUNK_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function durationMinutes(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const mins = Math.round((end.getTime() - start.getTime()) / 60_000);
  return mins >= 0 && mins <= 1440 ? mins : null;
}

async function ensureRouteIds(
  services: ActiveServiceState[],
): Promise<Map<string, number>> {
  const pairMap = new Map<string, { originTiploc: string; destTiploc: string }>();
  for (const svc of services) {
    const key = `${svc.originTiploc}|${svc.destTiploc}`;
    if (!pairMap.has(key)) {
      pairMap.set(key, {
        originTiploc: svc.originTiploc,
        destTiploc: svc.destTiploc,
      });
    }
  }

  const routeIdByPair = new Map<string, number>();
  if (pairMap.size === 0) return routeIdByPair;

  const existing = await db
    .select({
      id: routes.id,
      originTiploc: routes.originTiploc,
      destTiploc: routes.destTiploc,
    })
    .from(routes);

  const existingSlugs = new Set<string>();
  for (const row of existing) {
    routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
  }

  const missing: Array<{
    originTiploc: string;
    destTiploc: string;
    slug: string;
    originName: string;
    destName: string;
    originCrs: string | null;
    destCrs: string | null;
  }> = [];

  if (pairMap.size > routeIdByPair.size) {
    const slugRows = await db.select({ slug: routes.slug }).from(routes);
    for (const s of slugRows) existingSlugs.add(s.slug);

    for (const [key, pair] of pairMap.entries()) {
      if (routeIdByPair.has(key)) continue;
      const origin = resolveStation(pair.originTiploc);
      const dest = resolveStation(pair.destTiploc);
      let slug = buildRouteSlug(pair.originTiploc, pair.destTiploc);
      if (existingSlugs.has(slug)) {
        slug = `${slug}-${pair.originTiploc.toLowerCase()}-${pair.destTiploc.toLowerCase()}`;
      }
      existingSlugs.add(slug);
      missing.push({
        originTiploc: pair.originTiploc,
        destTiploc: pair.destTiploc,
        slug,
        originName: origin.name,
        destName: dest.name,
        originCrs: origin.crs,
        destCrs: dest.crs,
      });
    }
  }

  for (const chunk of chunkArray(missing, 100)) {
    const inserted = await db
      .insert(routes)
      .values(chunk)
      .onConflictDoNothing()
      .returning({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
      });

    for (const row of inserted) {
      routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
    }
  }

  // Re-fetch any concurrent inserts
  if (routeIdByPair.size < pairMap.size) {
    const refreshed = await db
      .select({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
      })
      .from(routes);
    for (const row of refreshed) {
      routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
    }
  }

  return routeIdByPair;
}

export async function flushBatchToDb(batch: DrainedBatch): Promise<{
  runsFlushed: number;
  stopsFlushed: number;
  consistsFlushed: number;
}> {
  if (batch.services.length === 0 && batch.consists.length === 0) {
    return { runsFlushed: 0, stopsFlushed: 0, consistsFlushed: 0 };
  }

  const routeIdByPair = await ensureRouteIds(batch.services);
  const now = new Date();

  const runValues = batch.services.map((svc) => ({
    rid: svc.rid,
    uid: svc.uid,
    headcode: svc.headcode,
    serviceDate: svc.serviceDate,
    tocCode: svc.tocCode,
    routeId: routeIdByPair.get(`${svc.originTiploc}|${svc.destTiploc}`) ?? null,
    originTiploc: svc.originTiploc,
    destTiploc: svc.destTiploc,
    scheduledDeparture: svc.scheduledDeparture,
    scheduledArrival: svc.scheduledArrival,
    actualDeparture: svc.actualDeparture,
    actualArrival: svc.actualArrival,
    scheduledDurationMin: durationMinutes(
      svc.scheduledDeparture,
      svc.scheduledArrival,
    ),
    actualDurationMin: durationMinutes(
      svc.actualDeparture,
      svc.actualArrival,
    ),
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
    defectCount: svc.defectCount,
    liveLoadingPct: svc.liveLoadingPct,
    liveLoadingCoaches: svc.liveLoadingCoaches,
    liveLoadingTiploc: svc.liveLoadingTiploc,
    liveLoadingUpdatedAt: svc.liveLoadingUpdatedAt,
    status: svc.status,
    updatedAt: now,
  }));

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
          scheduledDeparture: sql`COALESCE(excluded.scheduled_departure, ${serviceRuns.scheduledDeparture})`,
          scheduledArrival: sql`COALESCE(excluded.scheduled_arrival, ${serviceRuns.scheduledArrival})`,
          actualDeparture: sql`COALESCE(excluded.actual_departure, ${serviceRuns.actualDeparture})`,
          actualArrival: sql`COALESCE(excluded.actual_arrival, ${serviceRuns.actualArrival})`,
          scheduledDurationMin: sql`COALESCE(excluded.scheduled_duration_min, ${serviceRuns.scheduledDurationMin})`,
          actualDurationMin: sql`COALESCE(excluded.actual_duration_min, ${serviceRuns.actualDurationMin})`,
          delayMin: sql`COALESCE(excluded.delay_min, ${serviceRuns.delayMin})`,
          maxDelayMin: sql`GREATEST(${serviceRuns.maxDelayMin}, excluded.max_delay_min)`,
          isCancelled: sql`excluded.is_cancelled`,
          isPartCancelled: sql`excluded.is_part_cancelled`,
          cancelReasonCode: sql`COALESCE(excluded.cancel_reason_code, ${serviceRuns.cancelReasonCode})`,
          lateReasonCode: sql`COALESCE(excluded.late_reason_code, ${serviceRuns.lateReasonCode})`,
          delayRepayTier: sql`excluded.delay_repay_tier`,
          delayRepayEligible: sql`excluded.delay_repay_eligible`,
          carriageCount: sql`COALESCE(excluded.carriage_count, ${serviceRuns.carriageCount})`,
          totalSeats: sql`COALESCE(excluded.total_seats, ${serviceRuns.totalSeats})`,
          totalLengthMm: sql`COALESCE(excluded.total_length_mm, ${serviceRuns.totalLengthMm})`,
          fleetId: sql`COALESCE(excluded.fleet_id, ${serviceRuns.fleetId})`,
          trainClass: sql`COALESCE(excluded.train_class, ${serviceRuns.trainClass})`,
          unitNumbers: sql`COALESCE(excluded.unit_numbers, ${serviceRuns.unitNumbers})`,
          defectCount: sql`GREATEST(${serviceRuns.defectCount}, excluded.defect_count)`,
          liveLoadingPct: sql`COALESCE(excluded.live_loading_pct, ${serviceRuns.liveLoadingPct})`,
          liveLoadingCoaches: sql`COALESCE(excluded.live_loading_coaches, ${serviceRuns.liveLoadingCoaches})`,
          liveLoadingTiploc: sql`COALESCE(excluded.live_loading_tiploc, ${serviceRuns.liveLoadingTiploc})`,
          liveLoadingUpdatedAt: sql`COALESCE(excluded.live_loading_updated_at, ${serviceRuns.liveLoadingUpdatedAt})`,
          status: sql`excluded.status`,
          updatedAt: now,
        },
      });
  }

  const stopByKey = new Map<
    string,
    {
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
      updatedAt: Date;
    }
  >();
  for (const svc of batch.services) {
    for (const stop of svc.stops.values()) {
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
        updatedAt: now,
      });
    }
  }
  const stopValues = Array.from(stopByKey.values());

  for (const chunk of chunkArray(stopValues, 200)) {
    await db
      .insert(serviceStops)
      .values(chunk)
      .onConflictDoUpdate({
        target: [serviceStops.rid, serviceStops.stopSeq],
        set: {
          tiploc: sql`excluded.tiploc`,
          stopType: sql`excluded.stop_type`,
          scheduledArr: sql`COALESCE(excluded.scheduled_arr, ${serviceStops.scheduledArr})`,
          scheduledDep: sql`COALESCE(excluded.scheduled_dep, ${serviceStops.scheduledDep})`,
          actualArr: sql`COALESCE(excluded.actual_arr, ${serviceStops.actualArr})`,
          actualDep: sql`COALESCE(excluded.actual_dep, ${serviceStops.actualDep})`,
          delayArrMin: sql`COALESCE(excluded.delay_arr_min, ${serviceStops.delayArrMin})`,
          delayDepMin: sql`COALESCE(excluded.delay_dep_min, ${serviceStops.delayDepMin})`,
          platform: sql`COALESCE(excluded.platform, ${serviceStops.platform})`,
          isCancelled: sql`excluded.is_cancelled`,
          loadingPct: sql`COALESCE(excluded.loading_pct, ${serviceStops.loadingPct})`,
          updatedAt: now,
        },
      });
  }

  await upsertConsists(batch.consists, now);

  // Backfill any newly stored consist allocations onto matching recent service_runs
  if (batch.consists.length > 0 || batch.services.length > 0) {
    await db.execute(sql`
      UPDATE service_runs sr
      SET
        carriage_count = COALESCE(ca.carriage_count, sr.carriage_count),
        total_seats = COALESCE(ca.total_seats, sr.total_seats),
        total_length_mm = COALESCE(ca.total_length_mm, sr.total_length_mm),
        fleet_id = COALESCE(ca.fleet_id, sr.fleet_id),
        train_class = COALESCE(ca.train_class, sr.train_class),
        unit_numbers = COALESCE(ca.unit_numbers, sr.unit_numbers),
        defect_count = GREATEST(sr.defect_count, ca.defect_count),
        updated_at = NOW()
      FROM consist_allocations ca
      WHERE sr.service_date = ca.service_date
        AND sr.headcode = ca.headcode
        AND sr.origin_tiploc = ca.origin_tiploc
        AND sr.dest_tiploc = ca.dest_tiploc
        AND sr.total_seats IS NULL
        AND ca.total_seats IS NOT NULL
    `);

    await db.execute(sql`
      UPDATE consist_allocations ca
      SET rid = sr.rid
      FROM service_runs sr
      WHERE ca.rid IS NULL
        AND sr.service_date = ca.service_date
        AND sr.headcode = ca.headcode
        AND sr.origin_tiploc = ca.origin_tiploc
        AND sr.dest_tiploc = ca.dest_tiploc
    `);
  }

  return {
    runsFlushed: runValues.length,
    stopsFlushed: stopValues.length,
    consistsFlushed: batch.consists.length,
  };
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
          carriageCount: sql`COALESCE(excluded.carriage_count, ${consistAllocations.carriageCount})`,
          totalSeats: sql`COALESCE(excluded.total_seats, ${consistAllocations.totalSeats})`,
          totalLengthMm: sql`COALESCE(excluded.total_length_mm, ${consistAllocations.totalLengthMm})`,
          totalWeightTonnes: sql`COALESCE(excluded.total_weight_tonnes, ${consistAllocations.totalWeightTonnes})`,
          maxSpeedMph: sql`COALESCE(excluded.max_speed_mph, ${consistAllocations.maxSpeedMph})`,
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
    })
    .from(routes);

  const usedSlugs = new Set(existingRoutes.map((r) => r.slug));

  for (const r of existingRoutes) {
    const origin = resolveStation(r.originTiploc);
    const dest = resolveStation(r.destTiploc);
    if (!origin.known && !dest.known) continue;

    let nextSlug = r.slug;
    const candidateSlug = buildRouteSlug(r.originTiploc, r.destTiploc);
    if (
      candidateSlug !== r.slug &&
      !usedSlugs.has(candidateSlug)
    ) {
      usedSlugs.delete(r.slug);
      usedSlugs.add(candidateSlug);
      nextSlug = candidateSlug;
    }

    const needsUpdate =
      origin.name !== r.originName ||
      dest.name !== r.destName ||
      origin.crs !== r.originCrs ||
      dest.crs !== r.destCrs ||
      nextSlug !== r.slug;

    if (needsUpdate) {
      await db
        .update(routes)
        .set({
          slug: nextSlug,
          originName: origin.name,
          destName: dest.name,
          originCrs: origin.crs,
          destCrs: dest.crs,
        })
        .where(eq(routes.id, r.id));
      routesUpdated += 1;
    }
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
