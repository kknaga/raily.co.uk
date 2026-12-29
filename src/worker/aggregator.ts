import { sql } from "drizzle-orm";
import { db } from "@/db";
import {
  crowdingStopRollups,
  crowdingUidProfiles,
  stationCrowdingProfiles,
} from "@/db/schema";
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

export async function finalizeStaleRunningServices(): Promise<number> {
  const res = await db.execute(sql`
    UPDATE service_runs
    SET
      status = CASE WHEN is_cancelled THEN 'cancelled' ELSE 'completed' END,
      live_loading_pct = NULL,
      live_loading_coaches = NULL,
      live_loading_tiploc = NULL,
      live_loading_updated_at = NULL,
      updated_at = NOW()
    WHERE status = 'running'
      AND COALESCE(scheduled_arrival, scheduled_departure, updated_at) < NOW() - INTERVAL '6 hours'
  `);
  return Number(res.rowCount ?? 0);
}

export async function refreshDailyRollups(dates: string[]): Promise<void> {
  await finalizeStaleRunningServices();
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
    WHEN sr.toc_code = 'CS' OR LOWER(COALESCE(sr.train_class, '')) IN ('class 66', 'class 73', 'class 92', 'mark 5', 'mk5') THEN 18
    WHEN sr.train_class = 'Class 139' THEN 1
    WHEN sr.train_class = 'Class 484' THEN 2
    WHEN sr.train_class = 'Class 231' THEN 4
    WHEN sr.train_class IN ('Class 67', 'Class 68') THEN 5
    WHEN sr.train_class IN ('Class 170', 'Class 185', 'Class 320', 'Class 323', 'Class 717') THEN 6
    WHEN sr.train_class = 'Class 807' THEN 7
    WHEN sr.train_class = 'Class 345' THEN 9
    WHEN sr.train_class IN ('Class 220', 'Class 221', 'Class 222', 'Class 701', 'Class 720', 'Class 730', 'Class 800', 'Class 801', 'Class 802', 'Class 803', 'Class 805', 'Class 810') THEN 10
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
  const plausibleCarriagesSql = sql`
    sr.carriage_count BETWEEN (${minCarriagesSql}) AND (${maxCarriagesSql})
    AND (COALESCE(sr.train_class, '') NOT IN ('Class 185', 'Class 320', 'Class 323') OR sr.carriage_count IN (3, 6))
    AND (COALESCE(sr.train_class, '') <> 'Class 231' OR sr.carriage_count = 4)
    AND (COALESCE(sr.train_class, '') <> 'Class 345' OR sr.carriage_count = 9)
    AND (COALESCE(sr.train_class, '') <> 'Class 484' OR sr.carriage_count = 2)
    AND (COALESCE(sr.train_class, '') <> 'Class 717' OR sr.carriage_count = 6)
    AND (COALESCE(sr.train_class, '') <> 'Class 745' OR sr.carriage_count = 12)
    AND (COALESCE(sr.train_class, '') <> 'Class 807' OR sr.carriage_count = 7)
    AND COALESCE(sr.total_seats, 0) <= (${maxSeatsSql})
    AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
  `;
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
            WHERE (${plausibleCarriagesSql})
          )::int,
          COALESCE(
            SUM(sr.carriage_count) FILTER (
              WHERE (${plausibleCarriagesSql})
            ),
            0
          )::int,
          ROUND(
            AVG(sr.carriage_count) FILTER (
              WHERE (${plausibleCarriagesSql})
            )
          )::int,
          MAX(sr.carriage_count) FILTER (
            WHERE (${plausibleCarriagesSql})
          )::int,
          COUNT(*) FILTER (
            WHERE (${plausibleCarriagesSql})
              AND (${plausibleSeatsSql})
          )::int,
          COALESCE(
            SUM(sr.total_seats) FILTER (
              WHERE (${plausibleCarriagesSql})
                AND (${plausibleSeatsSql})
            ),
            0
          )::int,
          ROUND(
            AVG(sr.total_seats) FILTER (
              WHERE (${plausibleCarriagesSql})
                AND (${plausibleSeatsSql})
            )
          )::int,
          MAX(sr.total_seats) FILTER (
            WHERE (${plausibleCarriagesSql})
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
            AND (${plausibleCarriagesSql})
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

const UK_DATETIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const UK_WEEKDAY_MAP: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

export function getUkDowAndSlot(
  dt: Date,
): { dow: number; slot30m: number; slot15m: number; yearMonth: string } {
  const parts: Record<string, string> = {};
  for (const p of UK_DATETIME_FMT.formatToParts(dt)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const dow = UK_WEEKDAY_MAP[parts.weekday ?? "Mon"] ?? 0;
  const hour = Number(parts.hour === "24" ? "0" : parts.hour ?? "0");
  const minute = Number(parts.minute ?? "0");
  const slot30m = hour * 2 + (minute >= 30 ? 1 : 0);
  const slot15m = hour * 4 + Math.floor(minute / 15);
  const yearMonth = `${parts.year}-${parts.month}`;
  return { dow, slot30m, slot15m, yearMonth };
}

function dowToGroup(dow: number): "weekday" | "sat" | "sun" {
  if (dow === 5) return "sat";
  if (dow === 6) return "sun";
  return "weekday";
}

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

export interface CrowdingRollupBucket {
  yearMonth: string;
  dow: number;
  slot30m: number;
  routeId: number;
  tiploc: string;
  tocCode: string;
  coachCount: number;
  sampleCount: number;
  sumPct: number;
  highCount: number;
  veryHighCount: number;
  shortFormCount: number;
  coachLabels: string[] | null;
  coachSumPct: number[] | null;
  coachSampleCnt: number[] | null;
  coachHighCnt: number[] | null;
}

export function accumulateCrowdingRollupSample(
  bucket: CrowdingRollupBucket,
  pct: number,
  labels: string[] | null,
  loads: number[] | null,
): void {
  bucket.sampleCount += 1;
  bucket.sumPct += pct;
  if (pct >= 70) bucket.highCount += 1;
  if (pct >= 85) bucket.veryHighCount += 1;

  const hasValidCoachLoads = Boolean(
    loads &&
      loads.length > 0 &&
      loads.some((v) => Number.isFinite(v) && v >= 0 && v <= 100),
  );
  if (!hasValidCoachLoads || !loads) return;

  if (!bucket.coachSumPct || !bucket.coachSampleCnt || !bucket.coachHighCnt) {
    bucket.coachSumPct = new Array<number>(loads.length).fill(0);
    bucket.coachSampleCnt = new Array<number>(loads.length).fill(0);
    bucket.coachHighCnt = new Array<number>(loads.length).fill(0);
  }
  if (bucket.coachSumPct.length !== loads.length) return;

  if (!bucket.coachLabels && labels && labels.length === loads.length) {
    bucket.coachLabels = labels;
  }
  for (let i = 0; i < loads.length; i++) {
    const cPct = loads[i];
    if (Number.isFinite(cPct) && cPct >= 0 && cPct <= 100) {
      bucket.coachSumPct[i] += cPct;
      bucket.coachSampleCnt[i] += 1;
      if (cPct >= 70) bucket.coachHighCnt[i] += 1;
    }
  }
}

export interface UidCrowdingBucket {
  uid: string;
  tiploc: string;
  dowGroup: "weekday" | "sat" | "sun";
  tocCode: string;
  coachCount: number;
  pcts: number[];
  coachLabels: string[] | null;
  coachLists: number[][];
}

export function accumulateUidCrowdingSample(
  bucket: UidCrowdingBucket,
  pct: number,
  coachCount: number,
  labels: string[] | null,
  loads: number[] | null,
): void {
  bucket.pcts.push(pct);
  if (bucket.coachCount === 0 && coachCount > 0) {
    bucket.coachCount = coachCount;
  }

  const hasValidCoachLoads = Boolean(
    loads &&
      loads.length > 0 &&
      loads.some((v) => Number.isFinite(v) && v >= 0 && v <= 100),
  );
  if (!hasValidCoachLoads || !loads) return;

  if (bucket.coachLists.length === 0) {
    bucket.coachLists = loads.map(() => []);
    bucket.coachCount = loads.length;
  }
  if (bucket.coachLists.length !== loads.length) return;

  if (!bucket.coachLabels && labels && labels.length === loads.length) {
    bucket.coachLabels = labels;
  }
  for (let i = 0; i < loads.length; i++) {
    const cPct = loads[i];
    if (Number.isFinite(cPct) && cPct >= 0 && cPct <= 100) {
      bucket.coachLists[i].push(cPct);
    }
  }
}

/**
 * Rolls up observed stop-level & per-carriage loading readings into permanent
 * multi-dimensional crowding tables (`crowding_stop_rollups`, `station_crowding_profiles`)
 * and refreshes rolling 90-day per-UID profiles (`crowding_uid_profiles`).
 * Partitions by TOC and streams flushes to cap peak V8 heap usage.
 */
export async function refreshCrowdingRollups(
  dates: string[],
  options?: { shouldAbort?: () => boolean },
): Promise<void> {
  const shouldAbort = options?.shouldAbort;
  const excludedTocsSql = sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );

  const affectedMonths = new Set<string>();
  for (const d of dates) {
    if (d.length >= 7) affectedMonths.add(d.slice(0, 7));
  }

  const tomorrowUk = addCalendarDays(getTodayUkDateStr(), 1);
  for (const yearMonth of affectedMonths) {
    if (shouldAbort?.()) return;
    const monthStart = `${yearMonth}-01`;
    const [yr, mo] = yearMonth.split("-").map(Number);
    const nextMonthDate = new Date(Date.UTC(yr, mo, 1))
      .toISOString()
      .slice(0, 10);
    const monthEndExclusive =
      nextMonthDate < tomorrowUk ? nextMonthDate : tomorrowUk;

    const monthTocRes = await db.execute(sql`
      SELECT DISTINCT sr.toc_code
      FROM service_stops st
      INNER JOIN service_runs sr ON sr.rid = st.rid
      WHERE st.service_date >= ${monthStart}
        AND st.service_date < ${monthEndExclusive}
        AND (st.loading_pct IS NOT NULL OR st.coach_loadings IS NOT NULL)
        AND sr.route_id IS NOT NULL
        AND NOT sr.is_cancelled
        AND NOT st.is_cancelled
        AND sr.toc_code NOT IN (${excludedTocsSql})
        AND COALESCE(st.scheduled_dep, st.scheduled_arr) IS NOT NULL
    `);
    const monthTocs = (monthTocRes.rows as Array<{ toc_code?: unknown }>)
      .map((r) => String(r.toc_code ?? "").trim())
      .filter(Boolean);

    const stationMap = new Map<
      string,
      {
        periodKey: string;
        dowGroup: string;
        slot15m: number;
        tiploc: string;
        count: number;
        sumPct: number;
        peakPct: number;
      }
    >();

    // Process one TOC at a time so rollupMap only holds a single operator per month
    for (const monthToc of monthTocs) {
      if (shouldAbort?.()) return;
      const rollupMap = new Map<string, CrowdingRollupBucket>();

      for (
        let day = monthStart;
        day < monthEndExclusive;
        day = addCalendarDays(day, 1)
      ) {
        if (shouldAbort?.()) return;
        const stopRes = await db.execute(sql`
          SELECT
            sr.route_id,
            st.tiploc,
            sr.toc_code,
            COALESCE(sr.carriage_count, array_length(st.coach_loadings, 1), 0)::int AS coach_count,
            COALESCE(st.scheduled_dep, st.scheduled_arr) AS sched_ts,
            st.loading_pct,
            st.coach_labels,
            st.coach_loadings
          FROM service_stops st
          INNER JOIN service_runs sr ON sr.rid = st.rid
          WHERE st.service_date = ${day}
            AND sr.toc_code = ${monthToc}
            AND (st.loading_pct IS NOT NULL OR st.coach_loadings IS NOT NULL)
            AND sr.route_id IS NOT NULL
            AND NOT sr.is_cancelled
            AND NOT st.is_cancelled
            AND sr.toc_code NOT IN (${excludedTocsSql})
            AND COALESCE(st.scheduled_dep, st.scheduled_arr) IS NOT NULL
        `);

        for (const row of stopRes.rows as Array<Record<string, unknown>>) {
          const schedRaw = row.sched_ts;
          const dt =
            schedRaw instanceof Date ? schedRaw : new Date(String(schedRaw));
          if (Number.isNaN(dt.getTime())) continue;

          const { dow, slot30m, slot15m, yearMonth: ukYm } = getUkDowAndSlot(dt);
          const effectiveYm = ukYm || yearMonth;
          const routeId = Number(row.route_id);
          const tiploc = String(row.tiploc);
          const tocCode = String(row.toc_code);
          const labels = parsePgTextArray(row.coach_labels);
          const loads = parsePgIntArray(row.coach_loadings);
          const validLoads =
            loads?.filter((v) => Number.isFinite(v) && v >= 0 && v <= 100) ?? [];
          const pctRaw =
            row.loading_pct != null
              ? Number(row.loading_pct)
              : validLoads.length > 0
                ? Math.round(
                    validLoads.reduce((a, b) => a + b, 0) / validLoads.length,
                  )
                : null;
          if (pctRaw == null || !Number.isFinite(pctRaw)) continue;
          const pct = pctRaw;
          const coachCount =
            loads && loads.length > 0
              ? loads.length
              : Math.max(0, Number(row.coach_count ?? 0));

          const rKey = `${effectiveYm}|${dow}|${slot30m}|${routeId}|${tiploc}|${tocCode}|${coachCount}`;
          let bucket = rollupMap.get(rKey);
          if (!bucket) {
            bucket = {
              yearMonth: effectiveYm,
              dow,
              slot30m,
              routeId,
              tiploc,
              tocCode,
              coachCount,
              sampleCount: 0,
              sumPct: 0,
              highCount: 0,
              veryHighCount: 0,
              shortFormCount: 0,
              coachLabels: null,
              coachSumPct: null,
              coachSampleCnt: null,
              coachHighCnt: null,
            };
            rollupMap.set(rKey, bucket);
          }

          accumulateCrowdingRollupSample(bucket, pct, labels, loads);

          const dowGrp = dowToGroup(dow);
          const sKey = `${effectiveYm}|${dowGrp}|${slot15m}|${tiploc}`;
          let sBucket = stationMap.get(sKey);
          if (!sBucket) {
            sBucket = {
              periodKey: effectiveYm,
              dowGroup: dowGrp,
              slot15m,
              tiploc,
              count: 0,
              sumPct: 0,
              peakPct: 0,
            };
            stationMap.set(sKey, sBucket);
          }
          sBucket.count += 1;
          sBucket.sumPct += pct;
          if (pct > sBucket.peakPct) sBucket.peakPct = pct;
        }
        await new Promise<void>((r) => setImmediate(r));
      }

      if (shouldAbort?.()) {
        rollupMap.clear();
        return;
      }

      if (rollupMap.size > 0) {
        await db.transaction(async (tx) => {
          const now = new Date();
          const flushRollupChunk = async (
            chunk: Array<typeof crowdingStopRollups.$inferInsert>,
          ) => {
            if (chunk.length === 0) return;
            if (yearMonth >= "2026-12") {
              await tx
                .insert(crowdingStopRollups)
                .values(chunk)
                .onConflictDoUpdate({
                  target: [
                    crowdingStopRollups.yearMonth,
                    crowdingStopRollups.dow,
                    crowdingStopRollups.slot30m,
                    crowdingStopRollups.routeId,
                    crowdingStopRollups.tiploc,
                    crowdingStopRollups.tocCode,
                    crowdingStopRollups.coachCount,
                  ],
                  set: {
                    sampleCount: sql`excluded.sample_count`,
                    sumPct: sql`excluded.sum_pct`,
                    highCount: sql`excluded.high_count`,
                    veryHighCount: sql`excluded.very_high_count`,
                    coachLabels: sql`excluded.coach_labels`,
                    coachSumPct: sql`excluded.coach_sum_pct`,
                    coachSampleCnt: sql`excluded.coach_sample_cnt`,
                    coachHighCnt: sql`excluded.coach_high_cnt`,
                    updatedAt: now,
                  },
                });
            } else {
              // Preserve full-month RDM historical rollups for pre-2026-12 months.
              await tx
                .insert(crowdingStopRollups)
                .values(chunk)
                .onConflictDoNothing();
            }
          };

          if (yearMonth >= "2026-12") {
            // Scope delete to this single Darwin TOC so historical RDM operators
            // (e.g. XC, NT, LE) in the same month are never wiped.
            await tx.execute(sql`
              DELETE FROM crowding_stop_rollups
              WHERE year_month = ${yearMonth}
                AND toc_code = ${monthToc}
            `);
          }

          let rollupBatch: Array<typeof crowdingStopRollups.$inferInsert> = [];
          for (const [key, b] of rollupMap) {
            rollupBatch.push({
              yearMonth: b.yearMonth,
              dow: b.dow,
              slot30m: b.slot30m,
              routeId: b.routeId,
              tiploc: b.tiploc,
              tocCode: b.tocCode,
              coachCount: b.coachCount,
              sampleCount: b.sampleCount,
              sumPct: b.sumPct,
              highCount: b.highCount,
              veryHighCount: b.veryHighCount,
              shortFormCount: b.shortFormCount,
              coachLabels: b.coachLabels,
              coachSumPct:
                b.coachSumPct && b.coachSumPct.length > 0 ? b.coachSumPct : null,
              coachSampleCnt:
                b.coachSampleCnt && b.coachSampleCnt.length > 0
                  ? b.coachSampleCnt
                  : null,
              coachHighCnt:
                b.coachHighCnt && b.coachHighCnt.length > 0
                  ? b.coachHighCnt
                  : null,
              updatedAt: now,
            });
            rollupMap.delete(key);
            if (rollupBatch.length >= 250) {
              await flushRollupChunk(rollupBatch);
              rollupBatch = [];
            }
          }
          if (rollupBatch.length > 0) {
            await flushRollupChunk(rollupBatch);
          }
        });
      }
      rollupMap.clear();
      await new Promise<void>((r) => setImmediate(r));
    }

    if (shouldAbort?.()) {
      stationMap.clear();
      return;
    }

    await db.transaction(async (tx) => {
      const now = new Date();
      await tx.execute(sql`
        DELETE FROM station_crowding_profiles
        WHERE source = 'darwin_stops'
          AND period_key = ${yearMonth}
      `);
      let stBatch: Array<typeof stationCrowdingProfiles.$inferInsert> = [];
      for (const [key, s] of stationMap) {
        stBatch.push({
          source: "darwin_stops",
          periodKey: s.periodKey,
          dowGroup: s.dowGroup,
          slot15m: s.slot15m,
          tiploc: s.tiploc,
          sampleCount: s.count,
          avgCrowdingPct: Math.round(s.sumPct / s.count),
          peakCrowdingPct: s.peakPct,
          boardersAvg: null,
          alightersAvg: null,
          updatedAt: now,
        });
        stationMap.delete(key);
        if (stBatch.length >= 300) {
          await tx
            .insert(stationCrowdingProfiles)
            .values(stBatch)
            .onConflictDoNothing();
          stBatch = [];
        }
      }
      if (stBatch.length > 0) {
        await tx
          .insert(stationCrowdingProfiles)
          .values(stBatch)
          .onConflictDoNothing();
      }
    });
    stationMap.clear();
  }

  if (shouldAbort?.()) return;

  // Refresh rolling 90-day per-UID profiles partitioned by TOC in 7-day chunks to cap peak heap
  const todayUk = getTodayUkDateStr();
  const cutoff90d = addCalendarDays(todayUk, -90);

  const tocRes = await db.execute(sql`
    SELECT DISTINCT sr.toc_code
    FROM service_stops st
    INNER JOIN service_runs sr ON sr.rid = st.rid
    WHERE st.service_date >= ${cutoff90d}
      AND (st.loading_pct IS NOT NULL OR st.coach_loadings IS NOT NULL)
      AND NOT sr.is_cancelled
      AND NOT st.is_cancelled
      AND sr.toc_code NOT IN (${excludedTocsSql})
  `);
  const activeTocs = (tocRes.rows as Array<{ toc_code?: unknown }>)
    .map((r) => String(r.toc_code ?? "").trim())
    .filter(Boolean);

  for (const activeToc of activeTocs) {
    if (shouldAbort?.()) return;
    const uidMap = new Map<string, UidCrowdingBucket>();
    for (
      let chunkStart = cutoff90d;
      chunkStart <= todayUk;
      chunkStart = addCalendarDays(chunkStart, 7)
    ) {
      if (shouldAbort?.()) {
        uidMap.clear();
        return;
      }
      const chunkEnd = addCalendarDays(chunkStart, 7);
      const uidRes = await db.execute(sql`
        SELECT
          sr.uid,
          st.tiploc,
          sr.toc_code,
          COALESCE(sr.carriage_count, array_length(st.coach_loadings, 1), 0)::int AS coach_count,
          COALESCE(st.scheduled_dep, st.scheduled_arr) AS sched_ts,
          st.loading_pct,
          st.coach_labels,
          st.coach_loadings
        FROM service_stops st
        INNER JOIN service_runs sr ON sr.rid = st.rid
        WHERE st.service_date >= ${chunkStart}
          AND st.service_date < ${chunkEnd}
          AND sr.toc_code = ${activeToc}
          AND (st.loading_pct IS NOT NULL OR st.coach_loadings IS NOT NULL)
          AND NOT sr.is_cancelled
          AND NOT st.is_cancelled
          AND sr.toc_code NOT IN (${excludedTocsSql})
          AND COALESCE(st.scheduled_dep, st.scheduled_arr) IS NOT NULL
      `);

      for (const row of uidRes.rows as Array<Record<string, unknown>>) {
        const schedRaw = row.sched_ts;
        const dt =
          schedRaw instanceof Date ? schedRaw : new Date(String(schedRaw));
        if (Number.isNaN(dt.getTime())) continue;
        const { dow } = getUkDowAndSlot(dt);
        const dowGroup = dowToGroup(dow);
        const uid = String(row.uid);
        const tiploc = String(row.tiploc);
        const tocCode = String(row.toc_code);
        const labels = parsePgTextArray(row.coach_labels);
        const loads = parsePgIntArray(row.coach_loadings);
        const validLoads =
          loads?.filter((v) => Number.isFinite(v) && v >= 0 && v <= 100) ?? [];
        const pct =
          row.loading_pct != null
            ? Number(row.loading_pct)
            : validLoads.length > 0
              ? Math.round(
                  validLoads.reduce((a, b) => a + b, 0) / validLoads.length,
                )
              : null;
        if (pct == null || !Number.isFinite(pct)) continue;
        const coachCount =
          loads && loads.length > 0
            ? loads.length
            : Math.max(0, Number(row.coach_count ?? 0));

        const key = `${uid}|${tiploc}|${dowGroup}`;
        let b = uidMap.get(key);
        if (!b) {
          b = {
            uid,
            tiploc,
            dowGroup,
            tocCode,
            coachCount,
            pcts: [],
            coachLabels: null,
            coachLists: [],
          };
          uidMap.set(key, b);
        }
        accumulateUidCrowdingSample(b, pct, coachCount, labels, loads);
      }
      await new Promise<void>((r) => setImmediate(r));
    }

    // Stream-flush and delete uidMap entries in chunks of 300 so peak heap never doubles
    const now = new Date();
    let uidBatch: Array<typeof crowdingUidProfiles.$inferInsert> = [];
    let batchCount = 0;

    const flushUidBatch = async (
      batch: Array<typeof crowdingUidProfiles.$inferInsert>,
    ) => {
      if (batch.length === 0) return;
      await db
        .insert(crowdingUidProfiles)
        .values(batch)
        .onConflictDoUpdate({
          target: [
            crowdingUidProfiles.uid,
            crowdingUidProfiles.tiploc,
            crowdingUidProfiles.dowGroup,
          ],
          set: {
            tocCode: sql`excluded.toc_code`,
            coachCount: sql`excluded.coach_count`,
            sampleCount: sql`excluded.sample_count`,
            avgPct: sql`excluded.avg_pct`,
            p90Pct: sql`excluded.p90_pct`,
            coachLabels: sql`excluded.coach_labels`,
            coachAvgPct: sql`excluded.coach_avg_pct`,
            coachP90Pct: sql`excluded.coach_p90_pct`,
            updatedAt: now,
          },
        });
      batchCount += 1;
      if (batchCount % 5 === 0) {
        await new Promise<void>((r) => setImmediate(r));
      }
    };

    for (const [key, b] of uidMap) {
      if (shouldAbort?.()) {
        uidMap.clear();
        return;
      }
      const sorted = b.pcts.sort((a, c) => a - c);
      const avgPct = Math.round(
        sorted.reduce((acc, v) => acc + v, 0) / sorted.length,
      );
      const p90Pct =
        sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
      const coachAvgPct =
        b.coachLists.length > 0
          ? b.coachLists.map((list) =>
              list.length > 0
                ? Math.round(list.reduce((acc, v) => acc + v, 0) / list.length)
                : avgPct,
            )
          : null;
      const coachP90Pct =
        b.coachLists.length > 0
          ? b.coachLists.map((list) => {
              if (list.length === 0) return p90Pct;
              const s = list.sort((a, c) => a - c);
              return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))];
            })
          : null;
      uidBatch.push({
        uid: b.uid,
        tiploc: b.tiploc,
        dowGroup: b.dowGroup,
        tocCode: b.tocCode,
        coachCount: b.coachCount,
        sampleCount: b.pcts.length,
        avgPct,
        p90Pct,
        coachLabels: b.coachLabels,
        coachAvgPct,
        coachP90Pct,
        shortFormRatePct: 0,
        updatedAt: now,
      });
      uidMap.delete(key);
      if (uidBatch.length >= 300) {
        await flushUidBatch(uidBatch);
        uidBatch = [];
      }
    }
    if (uidBatch.length > 0) {
      await flushUidBatch(uidBatch);
    }
    uidMap.clear();
  }
}
