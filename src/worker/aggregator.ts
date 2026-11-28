import { sql } from "drizzle-orm";
import { db } from "@/db";
import {
  EXCLUDED_TOC_CODES,
  getTodayUkDateStr,
  LONG_DISTANCE_TOC_CODES,
} from "@/lib/rail/operators";
import { resolveStation } from "@/lib/rail/stations";

function formatDateYmd(date: Date): string {
  return getTodayUkDateStr(date);
}

export function getRecentDates(days = 2): string[] {
  const dates: string[] = [];
  const now = new Date();
  for (let i = 0; i < days; i++) {
    const d = new Date(now.getTime() - i * 86_400_000);
    dates.push(formatDateYmd(d));
  }
  return dates;
}

export async function refreshDailyRollups(dates: string[]): Promise<void> {
  const longDistSql = sql.join(
    LONG_DISTANCE_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );
  const excludedTocsSql = sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );

  for (const statDate of dates) {
    await db.transaction(async (tx) => {
      // 1. Daily Route Stats (keyed per date, route, and operator)
      await tx.execute(sql`
        DELETE FROM daily_route_stats
        WHERE stat_date = ${statDate}
      `);

      await tx.execute(sql`
        INSERT INTO daily_route_stats (
          stat_date, route_id, toc_code,
          total_runs, evaluated_runs, completed_runs,
          on_time_1m_runs, on_time_3m_runs, on_time_5m_runs, ppm_runs,
          delayed_runs, total_delay_min, max_delay_min,
          cancelled_runs, part_cancelled_runs,
          dr15_runs, dr30_runs, dr60_runs, dr_eligible_runs,
          duration_runs, total_duration_min,
          avg_duration_min, avg_scheduled_duration_min, min_duration_min, max_duration_min,
          avg_carriages, max_carriages, avg_seats, max_seats,
          updated_at
        )
        SELECT
          sr.service_date,
          sr.route_id,
          sr.toc_code,
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
               OR sr.is_part_cancelled
               OR (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 0
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 3
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 4
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND (
                (sr.toc_code IN (${longDistSql}) AND sr.delay_min <= 9)
                OR (sr.toc_code NOT IN (${longDistSql}) AND sr.delay_min <= 4)
              )
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min > 0
          )::int,
          COALESCE(
            SUM(GREATEST(sr.delay_min, 0)) FILTER (
              WHERE NOT sr.is_cancelled
                AND sr.actual_arrival IS NOT NULL
                AND sr.delay_min IS NOT NULL
            ),
            0
          )::int,
          COALESCE(
            MAX(sr.delay_min) FILTER (
              WHERE NOT sr.is_cancelled
                AND sr.actual_arrival IS NOT NULL
            ),
            0
          )::int,
          COUNT(*) FILTER (WHERE sr.is_cancelled)::int,
          COUNT(*) FILTER (WHERE sr.is_part_cancelled)::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 15
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 30
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 60
          )::int,
          COUNT(*) FILTER (
            WHERE sr.delay_repay_eligible
              AND (
                sr.actual_arrival IS NOT NULL
                OR sr.scheduled_departure IS NULL
                OR sr.scheduled_departure <= NOW()
              )
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_duration_min IS NOT NULL
              AND sr.actual_duration_min > 0
          )::int,
          COALESCE(
            SUM(sr.actual_duration_min) FILTER (
              WHERE NOT sr.is_cancelled
                AND NOT sr.is_part_cancelled
                AND sr.actual_duration_min IS NOT NULL
                AND sr.actual_duration_min > 0
            ),
            0
          )::int,
          ROUND(
            AVG(sr.actual_duration_min) FILTER (
              WHERE NOT sr.is_cancelled
                AND NOT sr.is_part_cancelled
                AND sr.actual_duration_min IS NOT NULL
                AND sr.actual_duration_min > 0
            )
          )::int,
          ROUND(
            AVG(sr.scheduled_duration_min) FILTER (
              WHERE sr.scheduled_duration_min IS NOT NULL
                AND sr.scheduled_duration_min > 0
            )
          )::int,
          MIN(sr.actual_duration_min) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_duration_min IS NOT NULL
              AND sr.actual_duration_min > 0
          )::int,
          MAX(sr.actual_duration_min) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_duration_min IS NOT NULL
              AND sr.actual_duration_min > 0
          )::int,
          ROUND(
            AVG(sr.carriage_count) FILTER (
              WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
                AND COALESCE(sr.total_seats, 0) <= 1250
            )
          )::int,
          MAX(sr.carriage_count) FILTER (
            WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
              AND COALESCE(sr.total_seats, 0) <= 1250
          )::int,
          ROUND(
            AVG(sr.total_seats) FILTER (
              WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
                AND sr.total_seats BETWEEN 1 AND 1250
            )
          )::int,
          MAX(sr.total_seats) FILTER (
            WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
              AND sr.total_seats BETWEEN 1 AND 1250
          )::int,
          NOW()
        FROM service_runs sr
        WHERE sr.service_date = ${statDate}
          AND sr.route_id IS NOT NULL
          AND sr.toc_code NOT IN (${excludedTocsSql})
        GROUP BY sr.service_date, sr.route_id, sr.toc_code
        ON CONFLICT (stat_date, route_id, toc_code) DO UPDATE SET
          total_runs = EXCLUDED.total_runs,
          evaluated_runs = EXCLUDED.evaluated_runs,
          completed_runs = EXCLUDED.completed_runs,
          on_time_1m_runs = EXCLUDED.on_time_1m_runs,
          on_time_3m_runs = EXCLUDED.on_time_3m_runs,
          on_time_5m_runs = EXCLUDED.on_time_5m_runs,
          ppm_runs = EXCLUDED.ppm_runs,
          delayed_runs = EXCLUDED.delayed_runs,
          total_delay_min = EXCLUDED.total_delay_min,
          max_delay_min = EXCLUDED.max_delay_min,
          cancelled_runs = EXCLUDED.cancelled_runs,
          part_cancelled_runs = EXCLUDED.part_cancelled_runs,
          dr15_runs = EXCLUDED.dr15_runs,
          dr30_runs = EXCLUDED.dr30_runs,
          dr60_runs = EXCLUDED.dr60_runs,
          dr_eligible_runs = EXCLUDED.dr_eligible_runs,
          duration_runs = EXCLUDED.duration_runs,
          total_duration_min = EXCLUDED.total_duration_min,
          avg_duration_min = EXCLUDED.avg_duration_min,
          avg_scheduled_duration_min = EXCLUDED.avg_scheduled_duration_min,
          min_duration_min = EXCLUDED.min_duration_min,
          max_duration_min = EXCLUDED.max_duration_min,
          avg_carriages = EXCLUDED.avg_carriages,
          max_carriages = EXCLUDED.max_carriages,
          avg_seats = EXCLUDED.avg_seats,
          max_seats = EXCLUDED.max_seats,
          updated_at = NOW()
      `);

      // 2. Daily Operator Stats
      await tx.execute(sql`
        DELETE FROM daily_operator_stats
        WHERE stat_date = ${statDate}
      `);

      await tx.execute(sql`
        INSERT INTO daily_operator_stats (
          stat_date, toc_code,
          total_runs, evaluated_runs, completed_runs,
          on_time_1m_runs, on_time_3m_runs, on_time_5m_runs, ppm_runs,
          delayed_runs, total_delay_min, max_delay_min,
          cancelled_runs, part_cancelled_runs,
          dr15_runs, dr30_runs, dr60_runs, dr_eligible_runs,
          loading_reported_runs, avg_loading_pct, updated_at
        )
        SELECT
          sr.service_date,
          sr.toc_code,
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
               OR sr.is_part_cancelled
               OR (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 0
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 3
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 4
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND (
                (sr.toc_code IN (${longDistSql}) AND sr.delay_min <= 9)
                OR (sr.toc_code NOT IN (${longDistSql}) AND sr.delay_min <= 4)
              )
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min > 0
          )::int,
          COALESCE(
            SUM(GREATEST(sr.delay_min, 0)) FILTER (
              WHERE NOT sr.is_cancelled
                AND sr.actual_arrival IS NOT NULL
                AND sr.delay_min IS NOT NULL
            ),
            0
          )::int,
          COALESCE(
            MAX(sr.delay_min) FILTER (
              WHERE NOT sr.is_cancelled
                AND sr.actual_arrival IS NOT NULL
            ),
            0
          )::int,
          COUNT(*) FILTER (WHERE sr.is_cancelled)::int,
          COUNT(*) FILTER (WHERE sr.is_part_cancelled)::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 15
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 30
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 60
          )::int,
          COUNT(*) FILTER (
            WHERE sr.delay_repay_eligible
              AND (
                sr.actual_arrival IS NOT NULL
                OR sr.scheduled_departure IS NULL
                OR sr.scheduled_departure <= NOW()
              )
          )::int,
          COUNT(*) FILTER (WHERE sr.live_loading_pct IS NOT NULL)::int,
          ROUND(AVG(sr.live_loading_pct))::int,
          NOW()
        FROM service_runs sr
        WHERE sr.service_date = ${statDate}
          AND sr.toc_code NOT IN (${excludedTocsSql})
        GROUP BY sr.service_date, sr.toc_code
        ON CONFLICT (stat_date, toc_code) DO UPDATE SET
          total_runs = EXCLUDED.total_runs,
          evaluated_runs = EXCLUDED.evaluated_runs,
          completed_runs = EXCLUDED.completed_runs,
          on_time_1m_runs = EXCLUDED.on_time_1m_runs,
          on_time_3m_runs = EXCLUDED.on_time_3m_runs,
          on_time_5m_runs = EXCLUDED.on_time_5m_runs,
          ppm_runs = EXCLUDED.ppm_runs,
          delayed_runs = EXCLUDED.delayed_runs,
          total_delay_min = EXCLUDED.total_delay_min,
          max_delay_min = EXCLUDED.max_delay_min,
          cancelled_runs = EXCLUDED.cancelled_runs,
          part_cancelled_runs = EXCLUDED.part_cancelled_runs,
          dr15_runs = EXCLUDED.dr15_runs,
          dr30_runs = EXCLUDED.dr30_runs,
          dr60_runs = EXCLUDED.dr60_runs,
          dr_eligible_runs = EXCLUDED.dr_eligible_runs,
          loading_reported_runs = EXCLUDED.loading_reported_runs,
          avg_loading_pct = EXCLUDED.avg_loading_pct,
          updated_at = NOW()
      `);

      // 3. Daily Station Stats (only valid non-UNK services with actuals or cancellations)
      await tx.execute(sql`
        DELETE FROM daily_station_stats
        WHERE stat_date = ${statDate}
      `);

      const stationRows = await tx.execute(sql`
        SELECT
          st.tiploc AS tiploc,
          COUNT(*)::int AS total_calls,
          COUNT(*) FILTER (WHERE st.stop_type = 'OR')::int AS origin_count,
          COUNT(*) FILTER (WHERE st.stop_type = 'DT')::int AS dest_count,
          COUNT(*) FILTER (
            WHERE NOT st.is_cancelled
              AND (st.actual_arr IS NOT NULL OR st.actual_dep IS NOT NULL)
              AND COALESCE(st.delay_arr_min, st.delay_dep_min, 0) > 0
          )::int AS delayed_calls,
          COALESCE(
            SUM(GREATEST(COALESCE(st.delay_arr_min, st.delay_dep_min, 0), 0)) FILTER (
              WHERE NOT st.is_cancelled
                AND (st.actual_arr IS NOT NULL OR st.actual_dep IS NOT NULL)
            ),
            0
          )::int AS total_delay_min,
          COUNT(*) FILTER (WHERE st.is_cancelled)::int AS cancelled_calls
        FROM service_stops st
        INNER JOIN service_runs sr ON sr.rid = st.rid
        WHERE st.service_date = ${statDate}
          AND sr.toc_code NOT IN (${excludedTocsSql})
        GROUP BY st.tiploc
      `);

      for (const row of stationRows.rows as Array<{
        tiploc: string;
        total_calls: number;
        origin_count: number;
        dest_count: number;
        delayed_calls: number;
        total_delay_min: number;
        cancelled_calls: number;
      }>) {
        const resolved = resolveStation(row.tiploc);
        await tx.execute(sql`
          INSERT INTO daily_station_stats (
            stat_date, tiploc, station_name, crs,
            total_calls, origin_count, dest_count,
            delayed_calls, total_delay_min, cancelled_calls, updated_at
          )
          VALUES (
            ${statDate}, ${row.tiploc}, ${resolved.name}, ${resolved.crs},
            ${row.total_calls}, ${row.origin_count}, ${row.dest_count},
            ${row.delayed_calls}, ${row.total_delay_min}, ${row.cancelled_calls}, NOW()
          )
          ON CONFLICT (stat_date, tiploc) DO UPDATE SET
            station_name = EXCLUDED.station_name,
            crs = EXCLUDED.crs,
            total_calls = EXCLUDED.total_calls,
            origin_count = EXCLUDED.origin_count,
            dest_count = EXCLUDED.dest_count,
            delayed_calls = EXCLUDED.delayed_calls,
            total_delay_min = EXCLUDED.total_delay_min,
            cancelled_calls = EXCLUDED.cancelled_calls,
            updated_at = NOW()
        `);
      }

      // 4. Daily Fleet / Train Class Stats
      await tx.execute(sql`
        DELETE FROM daily_fleet_stats
        WHERE stat_date = ${statDate}
      `);

      await tx.execute(sql`
        INSERT INTO daily_fleet_stats (
          stat_date, train_class, fleet_ids, toc_codes,
          total_runs, evaluated_runs, completed_runs,
          on_time_1m_runs, on_time_3m_runs, ppm_runs,
          delayed_runs, total_delay_min,
          cancelled_runs, part_cancelled_runs, dr15_runs,
          avg_carriages, max_carriages, avg_seats, max_seats,
          total_defects, runs_with_defects, updated_at
        )
        SELECT
          sr.service_date,
          sr.train_class,
          COALESCE(jsonb_agg(DISTINCT sr.fleet_id) FILTER (WHERE sr.fleet_id IS NOT NULL), '[]'::jsonb),
          COALESCE(jsonb_agg(DISTINCT sr.toc_code), '[]'::jsonb),
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
               OR sr.is_part_cancelled
               OR (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 0
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min <= 3
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND NOT sr.is_part_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND (
                (sr.toc_code IN (${longDistSql}) AND sr.delay_min <= 9)
                OR (sr.toc_code NOT IN (${longDistSql}) AND sr.delay_min <= 4)
              )
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min IS NOT NULL
              AND sr.delay_min > 0
          )::int,
          COALESCE(
            SUM(GREATEST(sr.delay_min, 0)) FILTER (
              WHERE NOT sr.is_cancelled
                AND sr.actual_arrival IS NOT NULL
                AND sr.delay_min IS NOT NULL
            ),
            0
          )::int,
          COUNT(*) FILTER (WHERE sr.is_cancelled)::int,
          COUNT(*) FILTER (WHERE sr.is_part_cancelled)::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 15
          )::int,
          ROUND(
            AVG(sr.carriage_count) FILTER (
              WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
                AND COALESCE(sr.total_seats, 0) <= 1250
            )
          )::int,
          MAX(sr.carriage_count) FILTER (
            WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
              AND COALESCE(sr.total_seats, 0) <= 1250
          )::int,
          ROUND(
            AVG(sr.total_seats) FILTER (
              WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
                AND sr.total_seats BETWEEN 1 AND 1250
            )
          )::int,
          MAX(sr.total_seats) FILTER (
            WHERE sr.carriage_count BETWEEN 1 AND (CASE WHEN sr.toc_code = 'ES' THEN 18 WHEN sr.toc_code = 'CS' THEN 16 ELSE 12 END)
              AND sr.total_seats BETWEEN 1 AND 1250
          )::int,
          COALESCE(SUM(sr.defect_count), 0)::int,
          COUNT(*) FILTER (WHERE sr.defect_count > 0)::int,
          NOW()
        FROM service_runs sr
        WHERE sr.service_date = ${statDate}
          AND sr.train_class IS NOT NULL
          AND sr.toc_code NOT IN (${excludedTocsSql})
        GROUP BY sr.service_date, sr.train_class
        ON CONFLICT (stat_date, train_class) DO UPDATE SET
          fleet_ids = EXCLUDED.fleet_ids,
          toc_codes = EXCLUDED.toc_codes,
          total_runs = EXCLUDED.total_runs,
          evaluated_runs = EXCLUDED.evaluated_runs,
          completed_runs = EXCLUDED.completed_runs,
          on_time_1m_runs = EXCLUDED.on_time_1m_runs,
          on_time_3m_runs = EXCLUDED.on_time_3m_runs,
          ppm_runs = EXCLUDED.ppm_runs,
          delayed_runs = EXCLUDED.delayed_runs,
          total_delay_min = EXCLUDED.total_delay_min,
          cancelled_runs = EXCLUDED.cancelled_runs,
          part_cancelled_runs = EXCLUDED.part_cancelled_runs,
          dr15_runs = EXCLUDED.dr15_runs,
          avg_carriages = EXCLUDED.avg_carriages,
          max_carriages = EXCLUDED.max_carriages,
          avg_seats = EXCLUDED.avg_seats,
          max_seats = EXCLUDED.max_seats,
          total_defects = EXCLUDED.total_defects,
          runs_with_defects = EXCLUDED.runs_with_defects,
          updated_at = NOW()
      `);
    });
  }
}

export async function pruneOldStopsAndConsists(
  retentionDays: number,
): Promise<{ deletedStops: number; deletedConsists: number }> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000);
  const cutoffStr = formatDateYmd(cutoff);

  const stopsRes = await db.execute(sql`
    DELETE FROM service_stops
    WHERE service_date < ${cutoffStr}
  `);

  const consistsRes = await db.execute(sql`
    DELETE FROM consist_allocations
    WHERE service_date < ${cutoffStr}
  `);

  return {
    deletedStops: stopsRes.rowCount ?? 0,
    deletedConsists: consistsRes.rowCount ?? 0,
  };
}
