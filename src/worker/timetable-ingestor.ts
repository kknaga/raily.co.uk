import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  plannedSchedules,
  plannedScheduleStops,
  routes,
  serviceRuns,
  serviceStops,
  timetableIngestLog,
} from "@/db/schema";
import {
  parseDarwinTimetableStream,
  type ParsedDarwinTimetableJourney,
} from "@/lib/feeds/darwin-timetable-parser";
import {
  parseNwrScheduleStream,
  type NwrScheduleCancelEvent,
  type NwrScheduleDeleteEvent,
  type NwrScheduleUpsertEvent,
} from "@/lib/feeds/nwr-schedule-parser";
import {
  extractDarwinTimetableMeta,
  type LandingZoneClient,
  type LandingZoneObject,
} from "@/lib/gcs/landing-zone";
import {
  addCalendarDays,
  computeDelayRepay,
  getTodayUkDateStr,
} from "@/lib/rail/operators";
import {
  buildMissingRouteRows,
  collectUniqueRoutePairs,
  type RoutePair,
} from "./flusher";
import type { TrainStateStore } from "./state-store";

export interface TimetableIngestSummary {
  darwinIngestedObject: string | null;
  darwinJourneysProcessed: number;
  nwrFullIngestedObject: string | null;
  nwrFullRecordsProcessed: number;
  nwrUpdatesApplied: number;
  nwrUpdateRecordsProcessed: number;
}

class RouteIdCache {
  private readonly routeIdByPair = new Map<string, number>();
  private readonly existingSlugs = new Set<string>();
  private loaded = false;

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const existing = await db
      .select({
        id: routes.id,
        originTiploc: routes.originTiploc,
        destTiploc: routes.destTiploc,
        slug: routes.slug,
      })
      .from(routes);

    for (const row of existing) {
      this.routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
      this.existingSlugs.add(row.slug);
    }
    this.loaded = true;
  }

  async resolvePairs(pairs: ReadonlyArray<RoutePair>): Promise<Map<string, number>> {
    await this.ensureLoaded();
    const pairMap = collectUniqueRoutePairs(pairs);
    if (pairMap.size === 0) return this.routeIdByPair;

    const missing = buildMissingRouteRows(
      pairMap,
      this.routeIdByPair,
      this.existingSlugs,
    );

    for (let i = 0; i < missing.length; i += 100) {
      const chunk = missing.slice(i, i + 100);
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
        this.routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
      }
    }

    const stillMissing = Array.from(pairMap.keys()).some(
      (key) => !this.routeIdByPair.has(key),
    );
    if (stillMissing) {
      const refreshed = await db
        .select({
          id: routes.id,
          originTiploc: routes.originTiploc,
          destTiploc: routes.destTiploc,
        })
        .from(routes);
      for (const row of refreshed) {
        this.routeIdByPair.set(`${row.originTiploc}|${row.destTiploc}`, row.id);
      }
    }

    return this.routeIdByPair;
  }
}

const ACTIVE_HYDRATION_WINDOW_MS = 6 * 3600 * 1000;

/**
 * Matches `hydrateActiveServicesFromDb`'s [-6h, +6h] window so daily
 * PPTimetable ingests persist all journeys to PostgreSQL without inflating
 * worker RAM with tens of thousands of far-future services.
 */
export function isJourneyInActiveHydrationWindow(
  j: Pick<
    ParsedDarwinTimetableJourney,
    "ssd" | "scheduledDeparture" | "scheduledArrival"
  >,
  now: Date = new Date(),
): boolean {
  const todayUk = getTodayUkDateStr(now);
  const yesterdayUk = addCalendarDays(todayUk, -1);
  if (j.ssd < yesterdayUk) return false;

  const arrRef = j.scheduledArrival ?? j.scheduledDeparture;
  const depRef = j.scheduledDeparture ?? j.scheduledArrival;
  if (!arrRef && !depRef) {
    return j.ssd === todayUk;
  }

  const nowMs = now.getTime();
  const minMs = nowMs - ACTIVE_HYDRATION_WINDOW_MS;
  const maxMs = nowMs + ACTIVE_HYDRATION_WINDOW_MS;
  if (arrRef && arrRef.getTime() < minMs) return false;
  if (depRef && depRef.getTime() > maxMs) return false;
  return true;
}

async function flushDarwinBatch(
  batch: ParsedDarwinTimetableJourney[],
  routeCache: RouteIdCache,
  todayUk: string,
  store?: TrainStateStore,
): Promise<number> {
  if (batch.length === 0) return 0;

  const deduped = new Map<string, ParsedDarwinTimetableJourney>();
  for (const j of batch) {
    deduped.set(j.rid, j);
  }
  const items = Array.from(deduped.values());
  const routeMap = await routeCache.resolvePairs(items);
  const now = new Date();

  const runRows = items.map((j) => {
    const dr = computeDelayRepay(null, false, j.tocCode);
    return {
      rid: j.rid,
      uid: j.uid,
      headcode: j.headcode,
      serviceDate: j.ssd,
      tocCode: j.tocCode,
      routeId: routeMap.get(`${j.originTiploc}|${j.destTiploc}`) ?? null,
      originTiploc: j.originTiploc,
      destTiploc: j.destTiploc,
      scheduledDeparture: j.scheduledDeparture,
      scheduledArrival: j.scheduledArrival,
      scheduledDurationMin: j.scheduledDurationMin,
      delayRepayTier: dr.tier,
      delayRepayEligible: dr.eligible,
      status: "scheduled",
      updatedAt: now,
    };
  });

  for (let i = 0; i < runRows.length; i += 150) {
    await db
      .insert(serviceRuns)
      .values(runRows.slice(i, i + 150))
      .onConflictDoNothing({ target: serviceRuns.rid });
  }

  const stopRows = items.flatMap((j) =>
    j.stops.map((s) => ({
      rid: j.rid,
      stopSeq: s.stopSeq,
      serviceDate: j.ssd,
      tiploc: s.tiploc,
      stopType: s.stopType,
      scheduledArr: s.scheduledArr,
      scheduledDep: s.scheduledDep,
      platform: s.platform,
      isCancelled: s.isCancelled,
      updatedAt: now,
    })),
  );

  for (let i = 0; i < stopRows.length; i += 350) {
    await db
      .insert(serviceStops)
      .values(stopRows.slice(i, i + 350))
      .onConflictDoNothing({ target: [serviceStops.rid, serviceStops.stopSeq] });
  }

  if (store) {
    for (const j of items) {
      if (
        j.ssd < todayUk ||
        !isJourneyInActiveHydrationWindow(j, now) ||
        store.getService(j.rid)
      ) {
        continue;
      }
      const dr = computeDelayRepay(null, false, j.tocCode);
      store.hydrateService({
        rid: j.rid,
        uid: j.uid,
        headcode: j.headcode,
        serviceDate: j.ssd,
        tocCode: j.tocCode,
        originTiploc: j.originTiploc,
        destTiploc: j.destTiploc,
        scheduledDeparture: j.scheduledDeparture,
        scheduledArrival: j.scheduledArrival,
        actualDeparture: null,
        actualArrival: null,
        delayMin: null,
        maxDelayMin: null,
        isCancelled: false,
        isPartCancelled: false,
        cancelReasonCode: null,
        lateReasonCode: null,
        delayRepayTier: dr.tier,
        delayRepayEligible: dr.eligible,
        carriageCount: null,
        totalSeats: null,
        totalLengthMm: null,
        fleetId: null,
        trainClass: null,
        unitNumbers: null,
        defectCount: 0,
        liveLoadingPct: null,
        liveLoadingCoaches: null,
        liveLoadingTiploc: null,
        liveLoadingUpdatedAt: null,
        status: "scheduled",
        stops: j.stops.map((s) => ({
          stopSeq: s.stopSeq,
          tiploc: s.tiploc,
          stopType: s.stopType,
          scheduledArr: s.scheduledArr,
          scheduledDep: s.scheduledDep,
          actualArr: null,
          actualDep: null,
          delayArrMin: null,
          delayDepMin: null,
          platform: s.platform,
          isCancelled: s.isCancelled,
          loadingPct: null,
        })),
        stopsReplaced: false,
        deactivated: false,
        lastUpdatedAt: now,
      });
    }
  }

  return items.length;
}

async function flushNwrMutations(
  deletes: NwrScheduleDeleteEvent[],
  writes: Array<NwrScheduleUpsertEvent | NwrScheduleCancelEvent>,
  routeCache: RouteIdCache,
  stamp: Date,
): Promise<void> {
  if (deletes.length > 0) {
    for (let i = 0; i < deletes.length; i += 100) {
      const chunk = deletes.slice(i, i + 100);
      const tupleList = sql.join(
        chunk.map((d) => sql`(${d.uid}, ${d.startDate}, ${d.stpIndicator})`),
        sql`, `,
      );
      await db.execute(sql`
        DELETE FROM planned_schedules
        WHERE (uid, start_date, stp_indicator) IN (${tupleList})
      `);
    }
  }

  if (writes.length === 0) return;

  const deduped = new Map<
    string,
    NwrScheduleUpsertEvent | NwrScheduleCancelEvent
  >();
  for (const item of writes) {
    deduped.set(`${item.uid}|${item.startDate}|${item.stpIndicator}`, item);
  }
  const uniqueWrites = Array.from(deduped.values());

  const upsertItems = uniqueWrites.filter(
    (w): w is NwrScheduleUpsertEvent => w.kind === "upsert",
  );
  const routeMap = await routeCache.resolvePairs(upsertItems);

  const scheduleRows = uniqueWrites.map((w) => {
    if (w.kind === "cancel") {
      return {
        uid: w.uid,
        startDate: w.startDate,
        stpIndicator: w.stpIndicator,
        endDate: w.endDate,
        daysMask: w.daysMask,
        bankHolidayRunning: w.bankHolidayRunning,
        headcode: null,
        tocCode: null,
        trainCategory: null,
        originTiploc: null,
        destTiploc: null,
        routeId: null,
        depTimeHhmm: null,
        arrTimeHhmm: null,
        durationMin: null,
        updatedAt: stamp,
      };
    }

    return {
      uid: w.uid,
      startDate: w.startDate,
      stpIndicator: w.stpIndicator,
      endDate: w.endDate,
      daysMask: w.daysMask,
      bankHolidayRunning: w.bankHolidayRunning,
      headcode: w.headcode,
      tocCode: w.tocCode,
      trainCategory: w.trainCategory,
      originTiploc: w.originTiploc,
      destTiploc: w.destTiploc,
      routeId: routeMap.get(`${w.originTiploc}|${w.destTiploc}`) ?? null,
      depTimeHhmm: w.depTimeHhmm,
      arrTimeHhmm: w.arrTimeHhmm,
      durationMin: w.durationMin,
      updatedAt: stamp,
    };
  });

  for (let i = 0; i < scheduleRows.length; i += 150) {
    await db
      .insert(plannedSchedules)
      .values(scheduleRows.slice(i, i + 150))
      .onConflictDoUpdate({
        target: [
          plannedSchedules.uid,
          plannedSchedules.startDate,
          plannedSchedules.stpIndicator,
        ],
        set: {
          endDate: sql`excluded.end_date`,
          daysMask: sql`excluded.days_mask`,
          bankHolidayRunning: sql`excluded.bank_holiday_running`,
          headcode: sql`excluded.headcode`,
          tocCode: sql`excluded.toc_code`,
          trainCategory: sql`excluded.train_category`,
          originTiploc: sql`excluded.origin_tiploc`,
          destTiploc: sql`excluded.dest_tiploc`,
          routeId: sql`excluded.route_id`,
          depTimeHhmm: sql`excluded.dep_time_hhmm`,
          arrTimeHhmm: sql`excluded.arr_time_hhmm`,
          durationMin: sql`excluded.duration_min`,
          updatedAt: stamp,
        },
      });
  }

  if (upsertItems.length > 0) {
    for (let i = 0; i < upsertItems.length; i += 100) {
      const chunk = upsertItems.slice(i, i + 100);
      const tupleList = sql.join(
        chunk.map((u) => sql`(${u.uid}, ${u.startDate}, ${u.stpIndicator})`),
        sql`, `,
      );
      await db.execute(sql`
        DELETE FROM planned_schedule_stops
        WHERE (uid, start_date, stp_indicator) IN (${tupleList})
      `);
    }

    const stopRows = upsertItems.flatMap((u) =>
      u.stops.map((s) => ({
        uid: u.uid,
        startDate: u.startDate,
        stpIndicator: u.stpIndicator,
        stopSeq: s.stopSeq,
        tiploc: s.tiploc,
        arrHhmm: s.arrHhmm,
        depHhmm: s.depHhmm,
        platform: s.platform,
      })),
    );

    for (let i = 0; i < stopRows.length; i += 400) {
      await db
        .insert(plannedScheduleStops)
        .values(stopRows.slice(i, i + 400))
        .onConflictDoNothing();
    }
  }
}

async function recordIngestLog(
  obj: LandingZoneObject,
  fileSequence: number | null,
  recordsProcessed: number,
): Promise<void> {
  const now = new Date();
  await db
    .insert(timetableIngestLog)
    .values({
      objectName: obj.name,
      generation: obj.generation,
      sourceKind: obj.sourceKind,
      fileSequence,
      recordsProcessed,
      ingestedAt: now,
    })
    .onConflictDoUpdate({
      target: timetableIngestLog.objectName,
      set: {
        generation: obj.generation,
        sourceKind: obj.sourceKind,
        fileSequence,
        recordsProcessed,
        ingestedAt: now,
      },
    });
}

async function pruneStalePlannedSchedules(todayUk: string): Promise<void> {
  await db
    .delete(plannedSchedules)
    .where(lt(plannedSchedules.endDate, todayUk));
  await db.execute(sql`
    DELETE FROM planned_schedules c
    WHERE c.stp_indicator = 'C'
      AND NOT EXISTS (
        SELECT 1
        FROM planned_schedules p
        WHERE p.uid = c.uid
          AND p.stp_indicator <> 'C'
      )
  `);
}

function pickLatestDarwinTimetable(
  objects: LandingZoneObject[],
): LandingZoneObject | null {
  const candidates = objects
    .filter((o) => o.sourceKind === "darwin-timetable")
    .map((o) => ({ obj: o, meta: extractDarwinTimetableMeta(o.name) }))
    .sort((a, b) => {
      const va = a.meta?.version ?? 0;
      const vb = b.meta?.version ?? 0;
      if (vb !== va) return vb - va;
      const ta = a.meta?.ttid ?? "";
      const tb = b.meta?.ttid ?? "";
      if (tb !== ta) return tb.localeCompare(ta);
      return (b.obj.updatedAt ?? "").localeCompare(a.obj.updatedAt ?? "");
    });
  return candidates[0]?.obj ?? null;
}

function pickLatestByUpdatedAt(
  objects: LandingZoneObject[],
  kind: LandingZoneObject["sourceKind"],
): LandingZoneObject | null {
  const matches = objects
    .filter((o) => o.sourceKind === kind)
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return matches[0] ?? null;
}

/**
 * Ingests the latest Darwin PPTimetable snapshot (today/tomorrow baseline) and
 * NWR Schedule full + incremental updates from GCS into PostgreSQL.
 */
export async function ingestLandingZoneTimetables({
  client,
  store,
  logger = console,
}: {
  client: Pick<LandingZoneClient, "listObjects" | "openReadStream">;
  store?: TrainStateStore;
  logger?: Pick<Console, "log" | "warn" | "error">;
}): Promise<TimetableIngestSummary> {
  const todayUk = getTodayUkDateStr();
  const routeCache = new RouteIdCache();

  const [objects, existingLogs] = await Promise.all([
    client.listObjects(),
    db.select().from(timetableIngestLog),
  ]);
  const logByObject = new Map(existingLogs.map((l) => [l.objectName, l]));

  const summary: TimetableIngestSummary = {
    darwinIngestedObject: null,
    darwinJourneysProcessed: 0,
    nwrFullIngestedObject: null,
    nwrFullRecordsProcessed: 0,
    nwrUpdatesApplied: 0,
    nwrUpdateRecordsProcessed: 0,
  };

  // Phase 1: Latest Darwin PPTimetable XML
  const latestDarwin = pickLatestDarwinTimetable(objects);
  if (latestDarwin) {
    const prevLog = logByObject.get(latestDarwin.name);
    if (!prevLog || prevLog.generation !== latestDarwin.generation) {
      logger.log(
        `[worker:gcs] Ingesting Darwin timetable ${latestDarwin.name}...`,
      );
      let batch: ParsedDarwinTimetableJourney[] = [];
      let total = 0;
      for await (const journey of parseDarwinTimetableStream(
        client.openReadStream(latestDarwin.name),
      )) {
        batch.push(journey);
        if (batch.length >= 250) {
          total += await flushDarwinBatch(batch, routeCache, todayUk, store);
          batch = [];
        }
      }
      if (batch.length > 0) {
        total += await flushDarwinBatch(batch, routeCache, todayUk, store);
      }
      await recordIngestLog(latestDarwin, null, total);
      summary.darwinIngestedObject = latestDarwin.name;
      summary.darwinJourneysProcessed = total;
      logger.log(
        `[worker:gcs] Ingested ${total} passenger journeys from ${latestDarwin.name}.`,
      );
    }
  }

  // Phase 2: Latest NWR Full Schedule NDJSON
  const latestFull = pickLatestByUpdatedAt(objects, "nwr-full");
  let fullSequence: number | null =
    latestFull != null ? (logByObject.get(latestFull.name)?.fileSequence ?? null) : null;

  if (latestFull) {
    const prevLog = logByObject.get(latestFull.name);
    if (!prevLog || prevLog.generation !== latestFull.generation) {
      logger.log(
        `[worker:gcs] Ingesting NWR full timetable ${latestFull.name}...`,
      );
      const batchStartedAt = new Date();
      let deletes: NwrScheduleDeleteEvent[] = [];
      let writes: Array<NwrScheduleUpsertEvent | NwrScheduleCancelEvent> = [];
      let total = 0;
      let headerSeq: number | null = null;

      for await (const ev of parseNwrScheduleStream(
        client.openReadStream(latestFull.name),
        { minEndDate: todayUk },
      )) {
        if (ev.kind === "header") {
          headerSeq = ev.sequence;
          continue;
        }
        if (ev.kind === "delete") {
          deletes.push(ev);
        } else {
          writes.push(ev);
        }
        if (deletes.length + writes.length >= 250) {
          await flushNwrMutations(deletes, writes, routeCache, batchStartedAt);
          total += deletes.length + writes.length;
          deletes = [];
          writes = [];
        }
      }
      if (deletes.length + writes.length > 0) {
        await flushNwrMutations(deletes, writes, routeCache, batchStartedAt);
        total += deletes.length + writes.length;
      }

      await db
        .delete(plannedSchedules)
        .where(lt(plannedSchedules.updatedAt, batchStartedAt));
      await pruneStalePlannedSchedules(todayUk);

      await recordIngestLog(latestFull, headerSeq, total);
      fullSequence = headerSeq;
      summary.nwrFullIngestedObject = latestFull.name;
      summary.nwrFullRecordsProcessed = total;
      logger.log(
        `[worker:gcs] Ingested ${total} NWR full schedule records from ${latestFull.name} (seq=${headerSeq ?? "-"}).`,
      );
    }
  }

  // Phase 3: NWR Daily Updates newer than latestFull
  const updateObjects = objects
    .filter((o) => {
      if (o.sourceKind !== "nwr-update") return false;
      const prev = logByObject.get(o.name);
      if (prev && prev.generation === o.generation) return false;
      if (
        latestFull?.updatedAt &&
        o.updatedAt &&
        o.updatedAt <= latestFull.updatedAt
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => (a.updatedAt ?? "").localeCompare(b.updatedAt ?? ""));

  for (const updObj of updateObjects) {
    logger.log(`[worker:gcs] Processing NWR update ${updObj.name}...`);
    const stamp = new Date();
    let deletes: NwrScheduleDeleteEvent[] = [];
    let writes: Array<NwrScheduleUpsertEvent | NwrScheduleCancelEvent> = [];
    let total = 0;
    let headerSeq: number | null = null;
    let skippedStale = false;

    for await (const ev of parseNwrScheduleStream(
      client.openReadStream(updObj.name),
      { minEndDate: todayUk },
    )) {
      if (ev.kind === "header") {
        headerSeq = ev.sequence;
        if (
          fullSequence != null &&
          headerSeq != null &&
          headerSeq <= fullSequence
        ) {
          skippedStale = true;
          break;
        }
        continue;
      }
      if (ev.kind === "delete") {
        deletes.push(ev);
      } else {
        writes.push(ev);
      }
      if (deletes.length + writes.length >= 250) {
        await flushNwrMutations(deletes, writes, routeCache, stamp);
        total += deletes.length + writes.length;
        deletes = [];
        writes = [];
      }
    }

    if (!skippedStale && deletes.length + writes.length > 0) {
      await flushNwrMutations(deletes, writes, routeCache, stamp);
      total += deletes.length + writes.length;
    }

    await recordIngestLog(updObj, headerSeq, total);
    if (skippedStale) {
      logger.log(
        `[worker:gcs] Skipped stale NWR update ${updObj.name} (seq=${headerSeq} <= full seq=${fullSequence}).`,
      );
    } else {
      summary.nwrUpdatesApplied += 1;
      summary.nwrUpdateRecordsProcessed += total;
      logger.log(
        `[worker:gcs] Applied ${total} NWR update records from ${updObj.name} (seq=${headerSeq ?? "-"}).`,
      );
    }
  }

  if (updateObjects.length > 0) {
    await pruneStalePlannedSchedules(todayUk);
  }

  return summary;
}
