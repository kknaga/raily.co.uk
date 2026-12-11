import "dotenv/config";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import {
  consistAllocations,
  serviceRuns,
  serviceStops,
  type ServiceStopRow,
} from "@/db/schema";
import { normalizeTrainClass } from "@/lib/feeds/consist-parser";
import {
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "@/lib/rail/consist-validation";
import {
  computeDelayRepay,
  EXCLUDED_TOC_CODES,
  getTodayUkDateStr,
} from "@/lib/rail/operators";
import { isNonRailLocation, isOperationalNonStation } from "@/lib/rail/stations";
import { refreshDailyRollups } from "@/worker/aggregator";
import {
  actualDurationMinutes,
  backfillConsistAllocations,
  backfillStoredStationNames,
  ensureRouteIdsForPairs,
  sanitizeCorruptedStopActuals,
  scheduledDurationMinutes,
} from "@/worker/flusher";

type Mode = "dry-run" | "apply" | "reset";

function parseMode(argv: string[]): Mode {
  if (argv.includes("--reset")) return "reset";
  if (argv.includes("--apply")) return "apply";
  return "dry-run";
}

function diffMinutes(actual: Date | null, scheduled: Date | null): number | null {
  if (!actual || !scheduled) return null;
  return Math.trunc((actual.getTime() - scheduled.getTime()) / 60_000);
}

function stopTypeRank(stopType: string): number {
  if (stopType === "OR") return 0;
  if (stopType === "IP") return 1;
  return 2;
}

function sortCleanedStops(stops: ServiceStopRow[]): ServiceStopRow[] {
  return [...stops].sort((a, b) => {
    const timeA = (a.scheduledArr ?? a.scheduledDep)?.getTime() ?? null;
    const timeB = (b.scheduledArr ?? b.scheduledDep)?.getTime() ?? null;
    if (timeA != null && timeB != null && timeA !== timeB) {
      return timeA - timeB;
    }
    const rankDiff = stopTypeRank(a.stopType) - stopTypeRank(b.stopType);
    if (rankDiff !== 0) return rankDiff;
    return a.stopSeq - b.stopSeq;
  });
}

async function runDryRun() {
  const today = getTodayUkDateStr();
  const excludedTocsSql = sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );

  const stats = await db.execute(sql`
    SELECT
      (SELECT COUNT(*)::int FROM service_runs) AS total_runs,
      (SELECT COUNT(*)::int FROM service_runs WHERE toc_code = 'UNK') AS unk_runs,
      (SELECT COUNT(*)::int FROM service_runs WHERE toc_code IN (${excludedTocsSql})) AS excluded_toc_runs,
      (SELECT COUNT(*)::int FROM service_runs WHERE service_date > ${today}) AS future_service_runs,
      (SELECT COUNT(*)::int FROM service_runs
       WHERE carriage_count > (CASE WHEN toc_code = 'ES' THEN 20 WHEN toc_code = 'CS' THEN 18 ELSE 12 END)
          OR total_seats > (CASE WHEN toc_code IN ('ES', 'CS') THEN 1400 ELSE 1250 END)
      ) AS implausible_consist_runs,
      (SELECT COUNT(*)::int FROM service_runs WHERE toc_code NOT IN (${excludedTocsSql}) AND route_id IS NULL) AS runs_missing_route_id,
      (SELECT COUNT(*)::int FROM service_runs sr
       INNER JOIN routes r ON r.id = sr.route_id
       WHERE sr.toc_code NOT IN (${excludedTocsSql})
         AND (sr.origin_tiploc <> r.origin_tiploc OR sr.dest_tiploc <> r.dest_tiploc)
      ) AS runs_mismatched_route_id,
      (SELECT COUNT(*)::int FROM service_runs sr
       WHERE sr.origin_tiploc = sr.dest_tiploc
         AND (SELECT COUNT(*) FROM service_stops st WHERE st.rid = sr.rid) < 3
      ) AS invalid_same_station_runs,
      (SELECT COUNT(*)::int FROM service_runs sr
       WHERE NOT EXISTS (SELECT 1 FROM service_stops st WHERE st.rid = sr.rid)
      ) AS runs_without_stops,
      (SELECT COUNT(*)::int FROM service_stops
       WHERE scheduled_arr IS NULL AND scheduled_dep IS NULL
      ) AS non_schedule_stops,
      (SELECT COUNT(*)::int FROM service_stops
       WHERE (
         actual_arr IS NOT NULL
         AND scheduled_arr IS NOT NULL
         AND delay_arr_min IS NOT NULL
         AND ABS(ROUND(EXTRACT(EPOCH FROM (actual_arr - scheduled_arr)) / 60.0) - delay_arr_min) > 2
       ) OR (
         actual_dep IS NOT NULL
         AND scheduled_dep IS NOT NULL
         AND delay_dep_min IS NOT NULL
         AND ABS(ROUND(EXTRACT(EPOCH FROM (actual_dep - scheduled_dep)) / 60.0) - delay_dep_min) > 2
       )
      ) AS corrupted_stop_actuals,
      (SELECT COUNT(*)::int FROM service_stops st
       WHERE EXISTS (
         SELECT 1 FROM service_stops dt
         WHERE dt.rid = st.rid AND dt.stop_type = 'DT' AND st.stop_seq > dt.stop_seq
       )
      ) AS trailing_stops_after_dt,
      (SELECT COUNT(*)::int FROM routes r
       WHERE NOT EXISTS (SELECT 1 FROM service_runs sr WHERE sr.route_id = r.id)
      ) AS empty_routes,
      (SELECT COUNT(*)::int FROM consist_allocations
       WHERE rid IS NULL AND (origin_tiploc ~ '^[0-9]+$' OR dest_tiploc ~ '^[0-9]+$')
      ) AS numeric_stanox_consists,
      (SELECT COUNT(DISTINCT service_date)::int FROM service_runs WHERE toc_code NOT IN (${excludedTocsSql}) AND service_date <= ${today}) AS valid_dates
  `);

  console.log("[db:repair] Dry-run summary (no changes made):");
  console.log(stats.rows[0]);
  console.log(
    "\nRun `npm run db:repair -- --apply` to clean corrupted rows and rebuild rollups, or `--reset` to truncate all data.",
  );
}

async function runReset() {
  console.log("[db:repair] Resetting all rail data tables...");
  await db.execute(sql`
    TRUNCATE TABLE
      daily_route_stats,
      daily_operator_stats,
      daily_station_stats,
      daily_fleet_stats,
      service_stops,
      consist_allocations,
      service_runs,
      routes
    RESTART IDENTITY CASCADE
  `);
  console.log("[db:repair] Reset complete.");
}

async function runApply() {
  const today = getTodayUkDateStr();
  const excludedTocsSql = sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );

  console.log("[db:repair] Step 1/5: Removing excluded TOCs, non-rail services, and invalid single-stop runs...");
  const endpointRes = await db.execute(sql`
    SELECT DISTINCT origin_tiploc AS tiploc FROM service_runs
    UNION
    SELECT DISTINCT dest_tiploc AS tiploc FROM service_runs
  `);
  const nonRailEndpoints = (endpointRes.rows as Array<{ tiploc: string }>)
    .map((r) => r.tiploc)
    .filter((t) => isNonRailLocation(t));

  const nonRailEndpointClause =
    nonRailEndpoints.length > 0
      ? sql`OR sr.origin_tiploc IN (${sql.join(nonRailEndpoints.map((t) => sql`${t}`), sql`, `)}) OR sr.dest_tiploc IN (${sql.join(nonRailEndpoints.map((t) => sql`${t}`), sql`, `)})`
      : sql``;

  const deletedRuns = await db.execute(sql`
    DELETE FROM service_runs sr
    WHERE sr.toc_code IN (${excludedTocsSql})
       OR sr.headcode ~ '^[0345678]'
       ${nonRailEndpointClause}
       OR (
         sr.origin_tiploc = sr.dest_tiploc
         AND (SELECT COUNT(*) FROM service_stops st WHERE st.rid = sr.rid) < 3
       )
       OR NOT EXISTS (SELECT 1 FROM service_stops st WHERE st.rid = sr.rid)
  `);
  console.log(`[db:repair] Deleted ${deletedRuns.rowCount ?? 0} invalid/non-rail service_runs.`);

  const clearedConsistAllocations = await db.execute(sql`
    UPDATE consist_allocations
    SET
      carriage_count = NULL,
      total_seats = NULL,
      total_length_mm = NULL,
      total_weight_tonnes = NULL,
      updated_at = NOW()
    WHERE carriage_count > (
      CASE
        WHEN train_class IN ('Class 373', 'Class 374') THEN 20
        WHEN train_class IN ('Class 92', 'Class 73', 'Class 66') THEN 18
        WHEN train_class IN ('Class 91', 'Class 390') THEN 11
        WHEN train_class IN ('Class 220', 'Class 221', 'Class 222', 'Class 701', 'Class 720', 'Class 730', 'Class 800', 'Class 801', 'Class 802', 'Class 803', 'Class 805', 'Class 810') THEN 10
        WHEN train_class = 'Class 345' THEN 9
        WHEN train_class = 'Class 807' THEN 7
        WHEN train_class IN ('Class 170', 'Class 185', 'Class 320', 'Class 323', 'Class 717') THEN 6
        WHEN train_class IN ('Class 67', 'Class 68') THEN 5
        WHEN train_class = 'Class 231' THEN 4
        WHEN train_class = 'Class 484' THEN 2
        WHEN train_class = 'Class 139' THEN 1
        ELSE 12
      END
    )
       OR (train_class IN ('Class 185', 'Class 320', 'Class 323') AND carriage_count IS NOT NULL AND carriage_count NOT IN (3, 6))
       OR (train_class = 'Class 231' AND carriage_count IS NOT NULL AND carriage_count <> 4)
       OR (train_class = 'Class 345' AND carriage_count IS NOT NULL AND carriage_count <> 9)
       OR (train_class = 'Class 484' AND carriage_count IS NOT NULL AND carriage_count <> 2)
       OR (train_class = 'Class 717' AND carriage_count IS NOT NULL AND carriage_count <> 6)
       OR (train_class = 'Class 745' AND carriage_count IS NOT NULL AND carriage_count <> 12)
       OR (train_class = 'Class 807' AND carriage_count IS NOT NULL AND carriage_count <> 7)
       OR total_seats > 1400
       OR total_length_mm > 420000
  `);
  console.log(
    `[db:repair] Cleared implausible formation metrics on ${clearedConsistAllocations.rowCount ?? 0} consist_allocations.`,
  );

  // Clear leaked Class 444/701 seats on Class 450 and orphaned CS Class 390 misjoins
  await db.execute(sql`
    UPDATE consist_allocations
    SET total_seats = NULL, updated_at = NOW()
    WHERE train_class = 'Class 450'
      AND total_seats IN (323, 483, 540)
  `);
  await db.execute(sql`
    UPDATE service_runs
    SET total_seats = NULL, updated_at = NOW()
    WHERE train_class = 'Class 450'
      AND total_seats IN (323, 483, 540)
  `);
  await db.execute(sql`
    UPDATE service_runs
    SET
      carriage_count = NULL,
      total_seats = NULL,
      total_length_mm = NULL,
      fleet_id = NULL,
      train_class = NULL,
      unit_numbers = NULL,
      defect_count = 0,
      updated_at = NOW()
    WHERE toc_code = 'CS'
      AND train_class = 'Class 390'
  `);

  // Normalize historical pre-fix carriage counts inflated by Mark 4 DVTs or FLIRT power packs
  await db.execute(sql`
    UPDATE consist_allocations
    SET
      carriage_count = CASE
        WHEN train_class = 'Class 91' AND carriage_count = 8 AND total_seats BETWEEN 380 AND 430 THEN 7
        WHEN train_class = 'Class 67' AND carriage_count IN (6, 7) AND total_seats BETWEEN 260 AND 310 THEN 5
        WHEN train_class = 'Class 755' AND carriage_count = 4 AND total_seats BETWEEN 120 AND 165 THEN 3
        WHEN train_class = 'Class 755' AND carriage_count = 5 AND total_seats BETWEEN 180 AND 230 THEN 4
        WHEN train_class = 'Class 755' AND carriage_count = 8 AND total_seats BETWEEN 270 AND 305 THEN 6
        WHEN train_class = 'Class 755' AND carriage_count = 9 AND total_seats BETWEEN 330 AND 365 THEN 7
        WHEN train_class = 'Class 755' AND carriage_count = 10 AND total_seats BETWEEN 385 AND 425 THEN 8
        WHEN train_class = 'Class 756' AND carriage_count = 4 AND total_seats BETWEEN 150 AND 195 THEN 3
        WHEN train_class = 'Class 756' AND carriage_count = 5 AND total_seats BETWEEN 200 AND 250 THEN 4
        WHEN train_class = 'Class 231' AND carriage_count = 5 AND total_seats BETWEEN 140 AND 195 THEN 4
        ELSE carriage_count
      END,
      updated_at = NOW()
    WHERE (train_class = 'Class 91' AND carriage_count = 8 AND total_seats BETWEEN 380 AND 430)
       OR (train_class = 'Class 67' AND carriage_count IN (6, 7) AND total_seats BETWEEN 260 AND 310)
       OR (train_class = 'Class 755' AND carriage_count = 4 AND total_seats BETWEEN 120 AND 165)
       OR (train_class = 'Class 755' AND carriage_count = 5 AND total_seats BETWEEN 180 AND 230)
       OR (train_class = 'Class 755' AND carriage_count = 8 AND total_seats BETWEEN 270 AND 305)
       OR (train_class = 'Class 755' AND carriage_count = 9 AND total_seats BETWEEN 330 AND 365)
       OR (train_class = 'Class 755' AND carriage_count = 10 AND total_seats BETWEEN 385 AND 425)
       OR (train_class = 'Class 756' AND carriage_count = 4 AND total_seats BETWEEN 150 AND 195)
       OR (train_class = 'Class 756' AND carriage_count = 5 AND total_seats BETWEEN 200 AND 250)
       OR (train_class = 'Class 231' AND carriage_count = 5 AND total_seats BETWEEN 140 AND 195)
  `);
  await db.execute(sql`
    UPDATE service_runs
    SET
      carriage_count = CASE
        WHEN train_class = 'Class 91' AND carriage_count = 8 AND total_seats BETWEEN 380 AND 430 THEN 7
        WHEN train_class = 'Class 67' AND carriage_count IN (6, 7) AND total_seats BETWEEN 260 AND 310 THEN 5
        WHEN train_class = 'Class 755' AND carriage_count = 4 AND total_seats BETWEEN 120 AND 165 THEN 3
        WHEN train_class = 'Class 755' AND carriage_count = 5 AND total_seats BETWEEN 180 AND 230 THEN 4
        WHEN train_class = 'Class 755' AND carriage_count = 8 AND total_seats BETWEEN 270 AND 305 THEN 6
        WHEN train_class = 'Class 755' AND carriage_count = 9 AND total_seats BETWEEN 330 AND 365 THEN 7
        WHEN train_class = 'Class 755' AND carriage_count = 10 AND total_seats BETWEEN 385 AND 425 THEN 8
        WHEN train_class = 'Class 756' AND carriage_count = 4 AND total_seats BETWEEN 150 AND 195 THEN 3
        WHEN train_class = 'Class 756' AND carriage_count = 5 AND total_seats BETWEEN 200 AND 250 THEN 4
        WHEN train_class = 'Class 231' AND carriage_count = 5 AND total_seats BETWEEN 140 AND 195 THEN 4
        ELSE carriage_count
      END,
      updated_at = NOW()
    WHERE (train_class = 'Class 91' AND carriage_count = 8 AND total_seats BETWEEN 380 AND 430)
       OR (train_class = 'Class 67' AND carriage_count IN (6, 7) AND total_seats BETWEEN 260 AND 310)
       OR (train_class = 'Class 755' AND carriage_count = 4 AND total_seats BETWEEN 120 AND 165)
       OR (train_class = 'Class 755' AND carriage_count = 5 AND total_seats BETWEEN 180 AND 230)
       OR (train_class = 'Class 755' AND carriage_count = 8 AND total_seats BETWEEN 270 AND 305)
       OR (train_class = 'Class 755' AND carriage_count = 9 AND total_seats BETWEEN 330 AND 365)
       OR (train_class = 'Class 755' AND carriage_count = 10 AND total_seats BETWEEN 385 AND 425)
       OR (train_class = 'Class 756' AND carriage_count = 4 AND total_seats BETWEEN 150 AND 195)
       OR (train_class = 'Class 756' AND carriage_count = 5 AND total_seats BETWEEN 200 AND 250)
       OR (train_class = 'Class 231' AND carriage_count = 5 AND total_seats BETWEEN 140 AND 195)
  `);

  // Clear time-mismatched consist joins (e.g. same headcode on different departures/TOCs)
  const clearedMismatchedRuns = await db.execute(sql`
    UPDATE service_runs sr
    SET
      carriage_count = NULL,
      total_seats = NULL,
      total_length_mm = NULL,
      fleet_id = NULL,
      train_class = NULL,
      unit_numbers = NULL,
      defect_count = 0,
      updated_at = NOW()
    FROM consist_allocations ca
    WHERE ca.rid = sr.rid
      AND ca.origin_date_time IS NOT NULL
      AND sr.scheduled_departure IS NOT NULL
      AND ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) > 600
  `);
  const unlinkedMismatchedConsists = await db.execute(sql`
    UPDATE consist_allocations ca
    SET rid = NULL, updated_at = NOW()
    FROM service_runs sr
    WHERE ca.rid = sr.rid
      AND ca.origin_date_time IS NOT NULL
      AND sr.scheduled_departure IS NOT NULL
      AND ABS(EXTRACT(EPOCH FROM (sr.scheduled_departure - ca.origin_date_time))) > 600
  `);

  // Normalize unmapped or misclassified FleetIds like LHC/S and G91/M via fleetId & unit numbers
  const rawClassRuns = await db
    .select({
      rid: serviceRuns.rid,
      fleetId: serviceRuns.fleetId,
      trainClass: serviceRuns.trainClass,
      unitNumbers: serviceRuns.unitNumbers,
    })
    .from(serviceRuns)
    .where(
      or(
        inArray(serviceRuns.trainClass, ["LHC/S", "MK5/A", "MK5A", "Class 501", "Class 202"]),
        inArray(serviceRuns.fleetId, ["LHC/S", "G91/M", "MK5/A", "MK5A"]),
      ),
    );
  for (const row of rawClassRuns) {
    const normalized = normalizeTrainClass(
      row.fleetId,
      row.unitNumbers ?? [],
      [],
    );
    if (normalized && normalized !== row.trainClass) {
      await db
        .update(serviceRuns)
        .set({ trainClass: normalized, updatedAt: new Date() })
        .where(eq(serviceRuns.rid, row.rid));
    }
  }
  const rawClassConsists = await db
    .select({
      id: consistAllocations.id,
      fleetId: consistAllocations.fleetId,
      trainClass: consistAllocations.trainClass,
      unitNumbers: consistAllocations.unitNumbers,
    })
    .from(consistAllocations)
    .where(
      or(
        inArray(consistAllocations.trainClass, ["LHC/S", "MK5/A", "MK5A", "Class 501", "Class 202"]),
        inArray(consistAllocations.fleetId, ["LHC/S", "G91/M", "MK5/A", "MK5A"]),
      ),
    );
  for (const row of rawClassConsists) {
    const normalized = normalizeTrainClass(
      row.fleetId,
      row.unitNumbers ?? [],
      [],
    );
    if (normalized && normalized !== row.trainClass) {
      await db
        .update(consistAllocations)
        .set({ trainClass: normalized, updatedAt: new Date() })
        .where(eq(consistAllocations.id, row.id));
    }
  }

  const normalizedRunClasses = await db.execute(sql`
    UPDATE service_runs
    SET
      train_class = 'Class ' || LTRIM(SUBSTRING(train_class FROM 7), '0'),
      updated_at = NOW()
    WHERE train_class ~ '^Class 0+[1-9][0-9]*$'
  `);
  const normalizedConsistClasses = await db.execute(sql`
    UPDATE consist_allocations
    SET
      train_class = 'Class ' || LTRIM(SUBSTRING(train_class FROM 7), '0'),
      updated_at = NOW()
    WHERE train_class ~ '^Class 0+[1-9][0-9]*$'
  `);

  // Unlink class-mismatched consists (e.g. Class 91/Mk4 matched onto Class 801)
  const unlinkedClassMismatchedConsists = await db.execute(sql`
    UPDATE consist_allocations ca
    SET rid = NULL, updated_at = NOW()
    FROM service_runs sr
    WHERE ca.rid = sr.rid
      AND ca.train_class IS NOT NULL
      AND sr.train_class IS NOT NULL
      AND ca.train_class <> sr.train_class
  `);

  // Clear historical loco/coaching defects leaked into mixed DMU+loco allocations (e.g. 197 + 67 + HD04)
  await db.execute(sql`
    UPDATE consist_allocations
    SET
      defects_json = '[]'::jsonb,
      defect_count = 0,
      updated_at = NOW()
    WHERE defect_count > 0
      AND train_class IS NOT NULL
      AND train_class NOT IN ('Class 57', 'Class 67', 'Class 68', 'Class 91')
      AND jsonb_typeof(unit_numbers) = 'array'
      AND EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(unit_numbers) u
        WHERE u ~ '^(67[0-9]{3}|HD[0-9]{2}|NL[0-9]{2}|BN[0-9]{2})$'
      )
  `);

  // Recompute service_runs.defect_count from class-compatible consist_allocations
  const recomputedDefects = await db.execute(sql`
    UPDATE service_runs sr
    SET
      defect_count = COALESCE((
        SELECT MAX(ca.defect_count)
        FROM consist_allocations ca
        WHERE ca.rid = sr.rid
          AND (ca.train_class IS NULL OR sr.train_class IS NULL OR ca.train_class = sr.train_class)
      ), 0),
      updated_at = NOW()
    WHERE sr.defect_count <> COALESCE((
      SELECT MAX(ca.defect_count)
      FROM consist_allocations ca
      WHERE ca.rid = sr.rid
        AND (ca.train_class IS NULL OR sr.train_class IS NULL OR ca.train_class = sr.train_class)
    ), 0)
  `);

  // Clear partial GEMINI seat counts on consist_allocations while retaining carriage counts
  const partialConsists = await db
    .select({
      id: consistAllocations.id,
      carriageCount: consistAllocations.carriageCount,
      totalSeats: consistAllocations.totalSeats,
      trainClass: consistAllocations.trainClass,
    })
    .from(consistAllocations)
    .where(sql`${consistAllocations.totalSeats} IS NOT NULL AND ${consistAllocations.totalSeats} > 0`);
  let clearedPartialConsistSeats = 0;
  for (const row of partialConsists) {
    if (
      !isPlausibleSeatCount({
        carriageCount: row.carriageCount,
        totalSeats: row.totalSeats,
        trainClass: row.trainClass,
        allowExtendedUnjoined: true,
      })
    ) {
      await db
        .update(consistAllocations)
        .set({ totalSeats: null, updatedAt: new Date() })
        .where(eq(consistAllocations.id, row.id));
      clearedPartialConsistSeats += 1;
    }
  }

  // Clear live loading leaked from historical/future/completed/cancelled schedules
  const clearedFutureLoading = await db.execute(sql`
    UPDATE service_runs
    SET
      live_loading_pct = NULL,
      live_loading_tiploc = NULL,
      live_loading_coaches = NULL,
      live_loading_updated_at = NULL,
      updated_at = NOW()
    WHERE (live_loading_pct IS NOT NULL OR live_loading_updated_at IS NOT NULL)
      AND (
        status IN ('completed', 'cancelled')
        OR is_cancelled = true
        OR (status = 'scheduled' AND scheduled_departure > NOW() + INTERVAL '15 minutes')
        OR live_loading_updated_at < NOW() - INTERVAL '2 hours'
      )
  `);
  console.log(
    `[db:repair] Cleared ${clearedMismatchedRuns.rowCount ?? 0} time-mismatched consists (unlinked ${unlinkedMismatchedConsists.rowCount ?? 0} time + ${unlinkedClassMismatchedConsists.rowCount ?? 0} class mismatched), recomputed ${recomputedDefects.rowCount ?? 0} defect counts, cleared ${clearedPartialConsistSeats} partial GEMINI seat rows, normalized ${rawClassRuns.length} LHC/S + ${(normalizedRunClasses.rowCount ?? 0) + (normalizedConsistClasses.rowCount ?? 0)} zero-padded classes, and cleared ${clearedFutureLoading.rowCount ?? 0} stale/future loading leaks.`,
  );

  console.log("[db:repair] Step 2/5: Pruning corrupted, trailing, and spurious OR/DT stop times...");
  const distinctTiplocRes = await db.execute(sql`
    SELECT DISTINCT tiploc FROM service_stops
  `);
  const operationalTiplocs = (
    distinctTiplocRes.rows as Array<{ tiploc: string }>
  )
    .map((r) => r.tiploc)
    .filter((t) => isOperationalNonStation(t));
  let deletedOperationalStops = 0;
  if (operationalTiplocs.length > 0) {
    const delOpRes = await db
      .delete(serviceStops)
      .where(inArray(serviceStops.tiploc, operationalTiplocs));
    deletedOperationalStops = delOpRes.rowCount ?? 0;
  }
  const deletedNullStops = await db.execute(sql`
    DELETE FROM service_stops
    WHERE scheduled_arr IS NULL AND scheduled_dep IS NULL
  `);
  const deletedTrailingStops = await db.execute(sql`
    DELETE FROM service_stops st
    WHERE NOT st.is_cancelled
      AND EXISTS (
        SELECT 1 FROM service_stops dt
        WHERE dt.rid = st.rid AND dt.stop_type = 'DT' AND st.stop_seq > dt.stop_seq
      )
  `);
  const clearedCancelledStopActuals = await db.execute(sql`
    UPDATE service_stops
    SET actual_arr = NULL, actual_dep = NULL, delay_arr_min = NULL, delay_dep_min = NULL, updated_at = NOW()
    WHERE is_cancelled = true
      AND (actual_arr IS NOT NULL OR actual_dep IS NOT NULL OR delay_arr_min IS NOT NULL OR delay_dep_min IS NOT NULL)
  `);
  const clearedOrArr = await db.execute(sql`
    UPDATE service_stops
    SET scheduled_arr = NULL, actual_arr = NULL, delay_arr_min = NULL
    WHERE stop_type = 'OR'
      AND scheduled_dep IS NOT NULL
      AND (scheduled_arr IS NOT NULL OR actual_arr IS NOT NULL)
  `);
  const clearedDtDep = await db.execute(sql`
    UPDATE service_stops
    SET scheduled_dep = NULL, actual_dep = NULL, delay_dep_min = NULL
    WHERE stop_type = 'DT'
      AND scheduled_arr IS NOT NULL
      AND (scheduled_dep IS NOT NULL OR actual_dep IS NOT NULL)
  `);
  const clearedInvertedIpArr = await db.execute(sql`
    UPDATE service_stops
    SET scheduled_arr = NULL
    WHERE stop_type = 'IP'
      AND scheduled_arr IS NOT NULL
      AND scheduled_dep IS NOT NULL
      AND scheduled_arr > scheduled_dep
      AND actual_arr IS NULL
  `);
  const clearedMismatchedArr = await db.execute(sql`
    UPDATE service_stops
    SET
      actual_arr = NULL,
      delay_arr_min = NULL,
      platform = CASE WHEN actual_dep IS NULL THEN NULL ELSE platform END
    WHERE actual_arr IS NOT NULL
      AND scheduled_arr IS NOT NULL
      AND delay_arr_min IS NOT NULL
      AND ABS(ROUND(EXTRACT(EPOCH FROM (actual_arr - scheduled_arr)) / 60.0) - delay_arr_min) > 2
  `);
  const clearedMismatchedDep = await db.execute(sql`
    UPDATE service_stops
    SET
      actual_dep = NULL,
      delay_dep_min = NULL,
      platform = CASE WHEN actual_arr IS NULL THEN NULL ELSE platform END
    WHERE actual_dep IS NOT NULL
      AND scheduled_dep IS NOT NULL
      AND delay_dep_min IS NOT NULL
      AND ABS(ROUND(EXTRACT(EPOCH FROM (actual_dep - scheduled_dep)) / 60.0) - delay_dep_min) > 2
  `);
  console.log(
    `[db:repair] Deleted ${deletedNullStops.rowCount ?? 0} non-schedule stops, ${deletedOperationalStops} operational non-station stops, ${deletedTrailingStops.rowCount ?? 0} trailing stops; cleared ${clearedCancelledStopActuals.rowCount ?? 0} cancelled stop actuals, ${clearedOrArr.rowCount ?? 0} OR arrivals, ${clearedDtDep.rowCount ?? 0} DT departures, ${clearedInvertedIpArr.rowCount ?? 0} inverted IP arrivals, ${clearedMismatchedArr.rowCount ?? 0} mismatched stop arrivals, and ${clearedMismatchedDep.rowCount ?? 0} mismatched stop departures.`,
  );

  console.log("[db:repair] Step 3/5: Recomputing service_runs metrics and repairing route_id by date...");
  const dateRows = await db.execute(sql`
    SELECT DISTINCT service_date
    FROM service_runs
    ORDER BY service_date ASC
  `);
  const rawDates = (dateRows.rows as Array<{ service_date: string }>).map(
    (r) => r.service_date,
  );

  let updatedCount = 0;
  let prunedShortCount = 0;
  let sanitizedStopCount = 0;

  for (const serviceDate of rawDates) {
    const [runsForDate, stopsForDate] = await Promise.all([
      db
        .select()
        .from(serviceRuns)
        .where(eq(serviceRuns.serviceDate, serviceDate)),
      db
        .select()
        .from(serviceStops)
        .where(eq(serviceStops.serviceDate, serviceDate)),
    ]);

    const stopsByRid = new Map<string, ServiceStopRow[]>();
    for (const stop of stopsForDate) {
      const list = stopsByRid.get(stop.rid);
      if (list) {
        list.push(stop);
      } else {
        stopsByRid.set(stop.rid, [stop]);
      }
    }

    const surviving: Array<{
      run: (typeof runsForDate)[number];
      stops: ServiceStopRow[];
    }> = [];
    const pairs: Array<{ originTiploc: string; destTiploc: string }> = [];
    const now = new Date();

    for (const run of runsForDate) {
      const rawStops = stopsByRid.get(run.rid) ?? [];
      const sortedStops = sortCleanedStops(rawStops);
      if (
        sortedStops.length < 2 ||
        (sortedStops[0].tiploc === sortedStops[sortedStops.length - 1].tiploc &&
          sortedStops.length < 3)
      ) {
        await db.delete(serviceRuns).where(eq(serviceRuns.rid, run.rid));
        prunedShortCount += 1;
        continue;
      }

      const needsSeqReorder = sortedStops.some((s, idx) => s.stopSeq !== idx);
      if (needsSeqReorder) {
        await db.transaction(async (tx) => {
          await tx.execute(sql`
            UPDATE service_stops
            SET stop_seq = stop_seq + 10000
            WHERE rid = ${run.rid}
          `);
          for (let idx = 0; idx < sortedStops.length; idx++) {
            const s = sortedStops[idx];
            await tx
              .update(serviceStops)
              .set({ stopSeq: idx, updatedAt: now })
              .where(
                and(
                  eq(serviceStops.rid, run.rid),
                  eq(serviceStops.stopSeq, s.stopSeq + 10000),
                ),
              );
            s.stopSeq = idx;
          }
        });
      }

      const { stops, modifiedIndices } = sanitizeCorruptedStopActuals(sortedStops);
      for (const idx of modifiedIndices) {
        const stop = stops[idx];
        await db
          .update(serviceStops)
          .set({
            actualArr: stop.actualArr,
            actualDep: stop.actualDep,
            delayArrMin: stop.delayArrMin,
            delayDepMin: stop.delayDepMin,
            platform: stop.platform,
            updatedAt: now,
          })
          .where(
            and(
              eq(serviceStops.rid, run.rid),
              eq(serviceStops.stopSeq, stop.stopSeq),
            ),
          );
        sanitizedStopCount += 1;
      }

      surviving.push({ run, stops });
      pairs.push({
        originTiploc: stops[0].tiploc,
        destTiploc: stops[stops.length - 1].tiploc,
      });
    }

    const routeIdByPair = await ensureRouteIdsForPairs(pairs);

    for (const { run, stops } of surviving) {
      const first = stops[0];
      const last = stops[stops.length - 1];
      const allCancelled = stops.every((s) => s.isCancelled);
      const anyCancelled = stops.some((s) => s.isCancelled);
      const nonCancelledCount = stops.filter((s) => !s.isCancelled).length;
      const hasAnyActual = stops.some(
        (s) => s.actualArr != null || s.actualDep != null,
      );

      // ORR methodology: losing >50% of scheduled stops counts as a full cancellation
      const isCancelled =
        allCancelled ||
        (stops.length >= 2 && nonCancelledCount < stops.length / 2);
      const isPartCancelled = !isCancelled && anyCancelled;

      const actualDeparture = !first.isCancelled
        ? (first.actualDep ?? first.actualArr)
        : null;
      const actualArrival = !last.isCancelled
        ? (last.actualArr ?? last.actualDep)
        : null;

      const scheduledDeparture =
        first.scheduledDep ?? first.scheduledArr ?? run.scheduledDeparture;
      const scheduledArrival =
        last.scheduledArr ?? last.scheduledDep ?? run.scheduledArrival;

      const delayMin =
        !isCancelled && actualArrival != null
          ? diffMinutes(actualArrival, last.scheduledArr ?? last.scheduledDep)
          : null;

      let maxDelayMin: number | null = null;
      for (const s of stops) {
        if (s.isCancelled) continue;
        for (const d of [s.delayArrMin, s.delayDepMin]) {
          if (d != null && (maxDelayMin == null || d > maxDelayMin)) {
            maxDelayMin = d;
          }
        }
      }

      const schedDuration = scheduledDurationMinutes(
        scheduledDeparture,
        scheduledArrival,
      );
      const actDuration = actualDurationMinutes(
        { isCancelled, isPartCancelled, actualDeparture, actualArrival },
        schedDuration,
      );

      const expectedRefMs = (scheduledArrival ?? scheduledDeparture)?.getTime() ?? null;
      const isStaleRunning =
        run.serviceDate < today ||
        (expectedRefMs != null && expectedRefMs < now.getTime() - 6 * 3600_000);
      const status = isCancelled
        ? "cancelled"
        : actualArrival != null
          ? "completed"
          : hasAnyActual && !isStaleRunning
            ? "running"
            : "scheduled";

      const dr = computeDelayRepay(
        delayMin,
        isCancelled || last.isCancelled,
        run.tocCode,
      );

      const routeId =
        routeIdByPair.get(`${first.tiploc}|${last.tiploc}`) ?? null;
      const plausibleFormation = isPlausibleFormation({
        carriageCount: run.carriageCount,
        totalSeats: run.totalSeats,
        totalLengthMm: run.totalLengthMm,
        tocCode: run.tocCode,
        trainClass: run.trainClass,
      });
      const plausibleSeats =
        plausibleFormation &&
        isPlausibleSeatCount({
          carriageCount: run.carriageCount,
          totalSeats: run.totalSeats,
          tocCode: run.tocCode,
          trainClass: run.trainClass,
        });

      await db
        .update(serviceRuns)
        .set({
          routeId,
          originTiploc: first.tiploc,
          destTiploc: last.tiploc,
          scheduledDeparture,
          scheduledArrival,
          actualDeparture,
          actualArrival,
          scheduledDurationMin: schedDuration,
          actualDurationMin: actDuration,
          delayMin,
          maxDelayMin,
          isCancelled,
          isPartCancelled,
          delayRepayTier: dr.tier,
          delayRepayEligible: dr.eligible,
          carriageCount: plausibleFormation ? run.carriageCount : null,
          totalSeats: plausibleSeats ? run.totalSeats : null,
          totalLengthMm: plausibleFormation ? run.totalLengthMm : null,
          status,
          updatedAt: now,
        })
        .where(eq(serviceRuns.rid, run.rid));

      updatedCount += 1;
    }
  }
  console.log(
    `[db:repair] Recomputed ${updatedCount} service_runs (pruned ${prunedShortCount} invalid runs${sanitizedStopCount > 0 ? `, sanitized ${sanitizedStopCount} non-monotonic stops` : ""}).`,
  );

  console.log("[db:repair] Step 4/5: Removing empty routes and backfilling station metadata...");
  const deletedRoutes = await db.execute(sql`
    DELETE FROM routes r
    WHERE NOT EXISTS (SELECT 1 FROM service_runs sr WHERE sr.route_id = r.id)
  `);
  const backfilled = await backfillStoredStationNames();
  console.log(
    `[db:repair] Deleted ${deletedRoutes.rowCount ?? 0} empty routes; updated ${backfilled.routesUpdated} route metadata rows.`,
  );

  const deletedStanoxConsists = await db.execute(sql`
    DELETE FROM consist_allocations
    WHERE rid IS NULL
      AND (origin_tiploc ~ '^[0-9]+$' OR dest_tiploc ~ '^[0-9]+$')
  `);
  await backfillConsistAllocations();
  console.log(
    `[db:repair] Deleted ${deletedStanoxConsists.rowCount ?? 0} unlinked numeric-STANOX consist rows and backfilled consist allocations.`,
  );

  console.log("[db:repair] Step 5/5: Rebuilding all daily rollup tables...");
  await db.execute(sql`
    TRUNCATE TABLE
      daily_route_stats,
      daily_operator_stats,
      daily_station_stats,
      daily_fleet_stats
  `);

  const dateRes = await db.execute(sql`
    SELECT DISTINCT service_date
    FROM service_runs
    WHERE service_date <= ${today}
    ORDER BY service_date ASC
  `);
  const dates = (dateRes.rows as Array<{ service_date: string }>).map(
    (r) => r.service_date,
  );
  if (dates.length > 0) {
    await refreshDailyRollups(dates);
  }
  console.log(`[db:repair] Rebuilt rollups for ${dates.length} date(s). Done!`);
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  if (mode === "reset") {
    await runReset();
  } else if (mode === "apply") {
    await runApply();
  } else {
    await runDryRun();
  }
  await closeDb();
}

main().catch(async (err) => {
  console.error("[db:repair] Failed:", err);
  await closeDb();
  process.exit(1);
});
