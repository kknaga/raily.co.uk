import { sql } from "drizzle-orm";
import { db } from "@/db";
import {
  addCalendarDays,
  EXCLUDED_TOC_CODES,
  getTodayUkDateStr,
  LONG_DISTANCE_TOC_CODES,
} from "@/lib/rail/operators";
import { resolveStation } from "@/lib/rail/stations";

export function getRecentDates(days = 2, now: Date = new Date()): string[] {
  const today = getTodayUkDateStr(now);
  const dates: string[] = [];
  for (let i = 0; i < days; i++) {
    dates.push(addCalendarDays(today, -i));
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
  const maxCarriagesSql = sql`CASE
    WHEN sr.toc_code = 'ES' OR sr.train_class = 'Class 373' THEN 20
    WHEN sr.train_class = 'Class 374' THEN 16
    WHEN sr.toc_code = 'CS' OR LOWER(COALESCE(sr.train_class, '')) IN ('class 66', 'class 67', 'class 73', 'class 92', 'mark 5', 'mk5') THEN 18
    WHEN sr.train_class = 'Class 139' THEN 1
    WHEN sr.train_class IN ('Class 323', 'Class 717') THEN 6
    WHEN sr.train_class = 'Class 345' THEN 9
    WHEN sr.train_class IN ('Class 701', 'Class 720', 'Class 730', 'Class 800', 'Class 801', 'Class 802', 'Class 803', 'Class 805', 'Class 807', 'Class 810') THEN 10
    WHEN sr.train_class IN ('Class 91', 'Class 390') THEN 11
    ELSE 12
  END`;
  const minCarriagesSql = sql`CASE
    WHEN sr.train_class IN ('Class 57', 'Class 67', 'Class 68', 'Class 91') THEN 2
    ELSE 1
  END`;
  const maxSeatsSql = sql`CASE
    WHEN sr.toc_code IN ('ES', 'CS') OR sr.train_class IN ('Class 373', 'Class 374') THEN 1400
    ELSE 1250
  END`;
  const minSeatsPerCarSql = sql`CASE
    WHEN sr.toc_code = 'CS' OR LOWER(COALESCE(sr.train_class, '')) IN ('class 139', 'class 755', 'class 756', 'class 231', 'class 57', 'class 66', 'class 67', 'class 73', 'class 92', 'mark 5', 'mk5') THEN 0
    WHEN sr.train_class = 'Class 158' THEN 55
    WHEN sr.train_class = 'Class 166' THEN 60
    WHEN sr.train_class = 'Class 170' THEN 48
    WHEN sr.train_class = 'Class 450' THEN 55
    WHEN sr.train_class = 'Class 458' THEN 48
    WHEN sr.carriage_count >= 2 THEN 35
    ELSE 15
  END`;
  const plausibleSeatsSql = sql`
    sr.total_seats BETWEEN 1 AND (${maxSeatsSql})
    AND sr.total_seats <= sr.carriage_count * 125
    AND sr.total_seats >= sr.carriage_count * (${minSeatsPerCarSql})
  `;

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
          avg_duration_min, avg_scheduled_duration_min,
          sched_duration_runs, sum_sched_duration_min,
          min_duration_min, max_duration_min,
          carriages_runs, sum_carriages, avg_carriages, max_carriages,
          seats_runs, sum_seats, avg_seats, max_seats,
          updated_at
        )
        SELECT
          sr.service_date,
          sr.route_id,
          sr.toc_code,
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
               OR (
                 (sr.is_cancelled OR sr.is_part_cancelled)
                 AND (
                   sr.actual_arrival IS NOT NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
                 )
               )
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
              AND sr.delay_min <= 2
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
          GREATEST(
            COALESCE(
              MAX(sr.delay_min) FILTER (
                WHERE NOT sr.is_cancelled
                  AND sr.actual_arrival IS NOT NULL
              ),
              0
            ),
            0
          )::int,
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
          COUNT(*) FILTER (
            WHERE sr.is_part_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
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
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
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
          COUNT(*) FILTER (
            WHERE sr.scheduled_duration_min IS NOT NULL
              AND sr.scheduled_duration_min > 0
          )::int,
          COALESCE(
            SUM(sr.scheduled_duration_min) FILTER (
              WHERE sr.scheduled_duration_min IS NOT NULL
                AND sr.scheduled_duration_min > 0
            ),
            0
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
          COUNT(*) FILTER (
            WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
              AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
              AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
              AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
          )::int,
          COALESCE(
            SUM(sr.carriage_count) FILTER (
              WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
                AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
                AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
                AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
            ),
            0
          )::int,
          ROUND(
            AVG(sr.carriage_count) FILTER (
              WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
                AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
                AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
                AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
            )
          )::int,
          MAX(sr.carriage_count) FILTER (
            WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
              AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
              AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
              AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
          )::int,
          COUNT(*) FILTER (
            WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
              AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
              AND (${plausibleSeatsSql})
          )::int,
          COALESCE(
            SUM(sr.total_seats) FILTER (
              WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
                AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
                AND (${plausibleSeatsSql})
            ),
            0
          )::int,
          ROUND(
            AVG(sr.total_seats) FILTER (
              WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
                AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
                AND (${plausibleSeatsSql})
            )
          )::int,
          MAX(sr.total_seats) FILTER (
            WHERE sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
              AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
              AND (${plausibleSeatsSql})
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
          sched_duration_runs = EXCLUDED.sched_duration_runs,
          sum_sched_duration_min = EXCLUDED.sum_sched_duration_min,
          min_duration_min = EXCLUDED.min_duration_min,
          max_duration_min = EXCLUDED.max_duration_min,
          carriages_runs = EXCLUDED.carriages_runs,
          sum_carriages = EXCLUDED.sum_carriages,
          avg_carriages = EXCLUDED.avg_carriages,
          max_carriages = EXCLUDED.max_carriages,
          seats_runs = EXCLUDED.seats_runs,
          sum_seats = EXCLUDED.sum_seats,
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
          loading_reported_runs, sum_loading_pct, avg_loading_pct, updated_at
        )
        SELECT
          sr.service_date,
          sr.toc_code,
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
               OR (
                 (sr.is_cancelled OR sr.is_part_cancelled)
                 AND (
                   sr.actual_arrival IS NOT NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
                 )
               )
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
              AND sr.delay_min <= 2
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
          GREATEST(
            COALESCE(
              MAX(sr.delay_min) FILTER (
                WHERE NOT sr.is_cancelled
                  AND sr.actual_arrival IS NOT NULL
              ),
              0
            ),
            0
          )::int,
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
          COUNT(*) FILTER (
            WHERE sr.is_part_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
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
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
          COUNT(*) FILTER (WHERE sr.live_loading_pct IS NOT NULL)::int,
          COALESCE(SUM(sr.live_loading_pct) FILTER (WHERE sr.live_loading_pct IS NOT NULL), 0)::int,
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
          sum_loading_pct = EXCLUDED.sum_loading_pct,
          avg_loading_pct = EXCLUDED.avg_loading_pct,
          updated_at = NOW()
      `);

      // 3. Daily Station Stats
      await tx.execute(sql`
        DELETE FROM daily_station_stats
        WHERE stat_date = ${statDate}
      `);

      const stationRows = await tx.execute(sql`
        SELECT
          st.tiploc AS tiploc,
          COUNT(*)::int AS total_calls,
          COUNT(*) FILTER (
            WHERE NOT st.is_cancelled
              AND (st.actual_arr IS NOT NULL OR st.actual_dep IS NOT NULL)
          )::int AS observed_calls,
          COUNT(*) FILTER (
            WHERE (
              NOT st.is_cancelled
              AND (st.actual_arr IS NOT NULL OR st.actual_dep IS NOT NULL)
            ) OR (
              st.is_cancelled
              AND (
                COALESCE(st.scheduled_dep, st.scheduled_arr) IS NULL
                OR COALESCE(st.scheduled_dep, st.scheduled_arr) <= NOW()
              )
            )
          )::int AS evaluated_calls,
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
          COUNT(*) FILTER (
            WHERE st.is_cancelled
              AND (
                COALESCE(st.scheduled_dep, st.scheduled_arr) IS NULL
                OR COALESCE(st.scheduled_dep, st.scheduled_arr) <= NOW()
              )
          )::int AS cancelled_calls
        FROM service_stops st
        INNER JOIN service_runs sr ON sr.rid = st.rid
        WHERE st.service_date = ${statDate}
          AND sr.toc_code NOT IN (${excludedTocsSql})
        GROUP BY st.tiploc
      `);

      for (const row of stationRows.rows as Array<{
        tiploc: string;
        total_calls: number;
        observed_calls: number;
        evaluated_calls: number;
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
            total_calls, observed_calls, evaluated_calls,
            origin_count, dest_count,
            delayed_calls, total_delay_min, cancelled_calls, updated_at
          )
          VALUES (
            ${statDate}, ${row.tiploc}, ${resolved.name}, ${resolved.crs},
            ${row.total_calls}, ${row.observed_calls}, ${row.evaluated_calls},
            ${row.origin_count}, ${row.dest_count},
            ${row.delayed_calls}, ${row.total_delay_min}, ${row.cancelled_calls}, NOW()
          )
          ON CONFLICT (stat_date, tiploc) DO UPDATE SET
            station_name = EXCLUDED.station_name,
            crs = EXCLUDED.crs,
            total_calls = EXCLUDED.total_calls,
            observed_calls = EXCLUDED.observed_calls,
            evaluated_calls = EXCLUDED.evaluated_calls,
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
        WITH valid_fleet_runs AS (
          SELECT
            sr.train_class,
            sr.carriage_count,
            CASE
              WHEN (${plausibleSeatsSql}) THEN sr.total_seats
              ELSE NULL
            END AS total_seats
          FROM service_runs sr
          WHERE sr.service_date = ${statDate}
            AND sr.train_class IS NOT NULL
            AND sr.toc_code NOT IN (${excludedTocsSql})
            AND sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
            AND (COALESCE(sr.train_class, '') <> 'Class 323' OR sr.carriage_count IN (3, 6))
            AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
            AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
        ),
        formation_buckets AS (
          SELECT
            train_class,
            carriage_count,
            COUNT(*)::int AS runs,
            COUNT(*) FILTER (WHERE total_seats IS NOT NULL AND total_seats > 0)::int AS seat_runs,
            COALESCE(SUM(total_seats) FILTER (WHERE total_seats IS NOT NULL AND total_seats > 0), 0)::int AS sum_seats,
            (MODE() WITHIN GROUP (ORDER BY total_seats) FILTER (WHERE total_seats IS NOT NULL AND total_seats > 0))::int AS mode_seats
          FROM valid_fleet_runs
          GROUP BY train_class, carriage_count
        ),
        fleet_formations AS (
          SELECT
            train_class,
            SUM(runs)::int AS carriages_runs,
            SUM(runs * carriage_count)::int AS sum_carriages,
            ROUND(SUM(runs * carriage_count)::numeric / NULLIF(SUM(runs), 0))::int AS avg_carriages,
            MAX(carriage_count)::int AS max_carriages,
            SUM(seat_runs)::int AS seats_runs,
            SUM(sum_seats)::int AS sum_seats,
            ROUND(SUM(sum_seats)::numeric / NULLIF(SUM(seat_runs), 0))::int AS avg_seats,
            MAX(mode_seats)::int AS max_seats,
            jsonb_object_agg(
              carriage_count::text,
              jsonb_build_object(
                'runs', runs,
                'seatRuns', seat_runs,
                'sumSeats', sum_seats,
                'modeSeats', mode_seats
              )
            ) AS formation_counts
          FROM formation_buckets
          GROUP BY train_class
        ),
        consistent_seat_max AS (
          SELECT
            train_class,
            MAX(total_seats) FILTER (WHERE total_seats IS NOT NULL AND total_seats > 0)::int AS max_seats
          FROM valid_fleet_runs
          GROUP BY train_class
        ),
        fleet_unique_defects AS (
          SELECT
            train_class,
            COUNT(DISTINCT (defect_code, defect_desc))::int AS unique_defects
          FROM (
            SELECT
              sr.train_class,
              COALESCE(d->>'code', '') AS defect_code,
              COALESCE(d->>'description', '') AS defect_desc
            FROM service_runs sr
            INNER JOIN consist_allocations ca
              ON ca.rid = sr.rid
              AND (ca.train_class IS NULL OR ca.train_class = sr.train_class)
            CROSS JOIN LATERAL jsonb_array_elements(COALESCE(ca.defects_json, '[]'::jsonb)) d
            WHERE sr.service_date = ${statDate}
              AND sr.train_class IS NOT NULL
              AND sr.toc_code NOT IN (${excludedTocsSql})
          ) raw_defects
          WHERE defect_code <> '' OR defect_desc <> ''
          GROUP BY train_class
        )
        INSERT INTO daily_fleet_stats (
          stat_date, train_class, fleet_ids, toc_codes,
          total_runs, evaluated_runs, completed_runs,
          on_time_1m_runs, on_time_3m_runs, ppm_runs,
          delayed_runs, total_delay_min,
          cancelled_runs, part_cancelled_runs, dr15_runs,
          carriages_runs, sum_carriages, avg_carriages, max_carriages,
          seats_runs, sum_seats, avg_seats, max_seats,
          formation_counts,
          total_defects, runs_with_defects, updated_at
        )
        SELECT
          sr.service_date,
          sr.train_class,
          COALESCE(jsonb_agg(DISTINCT sr.fleet_id) FILTER (WHERE sr.fleet_id IS NOT NULL), '[]'::jsonb),
          COALESCE(jsonb_agg(DISTINCT sr.toc_code), '[]'::jsonb),
          COUNT(*)::int,
          COUNT(*) FILTER (
            WHERE (sr.actual_arrival IS NOT NULL AND sr.delay_min IS NOT NULL)
               OR (
                 (sr.is_cancelled OR sr.is_part_cancelled)
                 AND (
                   sr.actual_arrival IS NOT NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                   OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
                 )
               )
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
              AND sr.delay_min <= 2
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
          COUNT(*) FILTER (
            WHERE sr.is_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
          COUNT(*) FILTER (
            WHERE sr.is_part_cancelled
              AND (
                sr.actual_arrival IS NOT NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) IS NULL
                OR COALESCE(sr.scheduled_arrival, sr.scheduled_departure) <= NOW()
              )
          )::int,
          COUNT(*) FILTER (
            WHERE NOT sr.is_cancelled
              AND sr.actual_arrival IS NOT NULL
              AND sr.delay_min >= 15
          )::int,
          COALESCE(MAX(ff.carriages_runs), 0)::int,
          COALESCE(MAX(ff.sum_carriages), 0)::int,
          MAX(ff.avg_carriages)::int,
          MAX(ff.max_carriages)::int,
          COALESCE(MAX(ff.seats_runs), 0)::int,
          COALESCE(MAX(ff.sum_seats), 0)::int,
          MAX(ff.avg_seats)::int,
          MAX(csm.max_seats)::int,
          (ARRAY_AGG(ff.formation_counts))[1],
          COALESCE(MAX(fud.unique_defects), 0)::int,
          COUNT(*) FILTER (WHERE sr.defect_count > 0)::int,
          NOW()
        FROM service_runs sr
        LEFT JOIN fleet_formations ff ON ff.train_class = sr.train_class
        LEFT JOIN consistent_seat_max csm ON csm.train_class = sr.train_class
        LEFT JOIN fleet_unique_defects fud ON fud.train_class = sr.train_class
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
          carriages_runs = EXCLUDED.carriages_runs,
          sum_carriages = EXCLUDED.sum_carriages,
          avg_carriages = EXCLUDED.avg_carriages,
          max_carriages = EXCLUDED.max_carriages,
          seats_runs = EXCLUDED.seats_runs,
          sum_seats = EXCLUDED.sum_seats,
          avg_seats = EXCLUDED.avg_seats,
          max_seats = EXCLUDED.max_seats,
          formation_counts = EXCLUDED.formation_counts,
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
  const cutoffDate = addCalendarDays(getTodayUkDateStr(), -retentionDays);

  const stopsRes = await db.execute(sql`
    DELETE FROM service_stops
    WHERE service_date < ${cutoffDate}
  `);

  const consistsRes = await db.execute(sql`
    DELETE FROM consist_allocations
    WHERE service_date < ${cutoffDate}
  `);

  return {
    deletedStops: stopsRes.rowCount ?? 0,
    deletedConsists: consistsRes.rowCount ?? 0,
  };
}
