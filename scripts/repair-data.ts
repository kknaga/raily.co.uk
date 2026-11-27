import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { serviceRuns, serviceStops } from "@/db/schema";
import { computeDelayRepay } from "@/lib/rail/operators";
import { resolveStation } from "@/lib/rail/stations";
import { refreshDailyRollups } from "@/worker/aggregator";
import {
  actualDurationMinutes,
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
  return Math.round((actual.getTime() - scheduled.getTime()) / 60_000);
}

async function runDryRun() {
  const stats = await db.execute(sql`
    SELECT
      (SELECT COUNT(*)::int FROM service_runs) AS total_runs,
      (SELECT COUNT(*)::int FROM service_runs WHERE toc_code = 'UNK') AS unk_runs,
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
      (SELECT COUNT(*)::int FROM service_stops st
       WHERE EXISTS (
         SELECT 1 FROM service_stops dt
         WHERE dt.rid = st.rid AND dt.stop_type = 'DT' AND st.stop_seq > dt.stop_seq
       )
      ) AS trailing_stops_after_dt,
      (SELECT COUNT(*)::int FROM routes r
       WHERE NOT EXISTS (SELECT 1 FROM service_runs sr WHERE sr.route_id = r.id)
      ) AS empty_routes,
      (SELECT COUNT(DISTINCT service_date)::int FROM service_runs WHERE toc_code <> 'UNK') AS valid_dates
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
  console.log("[db:repair] Step 1/5: Removing orphan UNK and invalid single-stop runs...");
  const deletedRuns = await db.execute(sql`
    DELETE FROM service_runs sr
    WHERE sr.toc_code = 'UNK'
       OR (
         sr.origin_tiploc = sr.dest_tiploc
         AND (SELECT COUNT(*) FROM service_stops st WHERE st.rid = sr.rid) < 3
       )
       OR NOT EXISTS (SELECT 1 FROM service_stops st WHERE st.rid = sr.rid)
  `);
  console.log(`[db:repair] Deleted ${deletedRuns.rowCount ?? 0} invalid service_runs.`);

  console.log("[db:repair] Step 2/5: Pruning corrupted and trailing passing-point stops...");
  const deletedNullStops = await db.execute(sql`
    DELETE FROM service_stops
    WHERE scheduled_arr IS NULL AND scheduled_dep IS NULL
  `);
  const deletedTrailingStops = await db.execute(sql`
    DELETE FROM service_stops st
    WHERE EXISTS (
      SELECT 1 FROM service_stops dt
      WHERE dt.rid = st.rid AND dt.stop_type = 'DT' AND st.stop_seq > dt.stop_seq
    )
  `);
  console.log(
    `[db:repair] Deleted ${deletedNullStops.rowCount ?? 0} non-schedule stops and ${deletedTrailingStops.rowCount ?? 0} trailing stops.`,
  );

  console.log("[db:repair] Step 3/5: Recomputing service_runs metrics from cleaned stops...");
  const allRuns = await db.select().from(serviceRuns);
  let updatedCount = 0;

  for (const run of allRuns) {
    const stops = await db
      .select()
      .from(serviceStops)
      .where(eq(serviceStops.rid, run.rid))
      .orderBy(serviceStops.stopSeq);

    if (stops.length < 2) {
      await db.delete(serviceRuns).where(eq(serviceRuns.rid, run.rid));
      continue;
    }

    const first = stops[0];
    const last = stops[stops.length - 1];
    const allCancelled = stops.every((s) => s.isCancelled);
    const anyCancelled = stops.some((s) => s.isCancelled);
    const hasAnyActual = stops.some(
      (s) => s.actualArr != null || s.actualDep != null,
    );

    const isCancelled = allCancelled;
    const isPartCancelled = !allCancelled && anyCancelled;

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

    const status = isCancelled
      ? "cancelled"
      : actualArrival != null
        ? "completed"
        : hasAnyActual
          ? "running"
          : "scheduled";

    const dr = computeDelayRepay(
      delayMin,
      isCancelled || isPartCancelled,
      run.tocCode,
    );

    await db
      .update(serviceRuns)
      .set({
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
        status,
        updatedAt: new Date(),
      })
      .where(eq(serviceRuns.rid, run.rid));

    updatedCount += 1;
  }
  console.log(`[db:repair] Recomputed ${updatedCount} service_runs.`);

  console.log("[db:repair] Step 4/5: Flagging circular routes and removing empty routes...");
  const routeRows = await db.execute(sql`
    SELECT id, origin_tiploc, dest_tiploc FROM routes
  `);
  for (const r of routeRows.rows as Array<{
    id: number;
    origin_tiploc: string;
    dest_tiploc: string;
  }>) {
    const o = resolveStation(r.origin_tiploc);
    const d = resolveStation(r.dest_tiploc);
    const circular = r.origin_tiploc === r.dest_tiploc || o.name === d.name;
    await db.execute(sql`
      UPDATE routes SET is_circular = ${circular} WHERE id = ${r.id}
    `);
  }
  const deletedRoutes = await db.execute(sql`
    DELETE FROM routes r
    WHERE NOT EXISTS (SELECT 1 FROM service_runs sr WHERE sr.route_id = r.id)
  `);
  console.log(`[db:repair] Deleted ${deletedRoutes.rowCount ?? 0} empty routes.`);

  console.log("[db:repair] Step 5/5: Rebuilding all daily rollup tables...");
  await db.execute(sql`
    TRUNCATE TABLE
      daily_route_stats,
      daily_operator_stats,
      daily_station_stats,
      daily_fleet_stats
  `);

  const dateRes = await db.execute(sql`
    SELECT DISTINCT service_date FROM service_runs ORDER BY service_date ASC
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
