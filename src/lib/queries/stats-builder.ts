import { sql } from "drizzle-orm";
import { db } from "@/db";
import { crowdingNetworkSnapshots } from "@/db/schema";
import {
  addCalendarDays,
  getTodayUkDateStr,
  isExcludedToc,
} from "@/lib/rail/operators";
import { displayStationName, resolveStation } from "@/lib/rail/stations";
import { sqlExcludedTocs, sqlValidStatDateClause } from "./leaderboards";
import { buildCorridorSlug } from "./crowding";

export interface MacroCubeRow {
  yearMonth: string;
  dow: number;
  band: string;
  tocCode: string;
  samples: number;
  sumPct: number;
  highCnt: number;
  veryHighCnt?: number;
}

export interface HourlyCubeRow {
  hour: number;
  dow: number;
  tocCode: string;
  yr: string;
  samples: number;
  sumPct: number;
  highCnt: number;
  veryHighCnt: number;
}

export interface RouteCubeRow {
  routeId: number;
  tocCode: string;
  originName: string;
  destName: string;
  corridorSlug: string;
  dayGrp: "weekday" | "weekend";
  band: string;
  yr: string;
  samples: number;
  sumPct: number;
  highCnt: number;
  veryHighCnt?: number;
}

export interface TopServiceCubeRow {
  uid: string;
  depTimeHm: string;
  originName: string;
  destName: string;
  corridorSlug: string;
  tocCode: string;
  dowGroup: "weekday" | "sat" | "sun";
  band: string;
  avgPct: number;
  p90Pct: number;
  samples: number;
}

export interface ReliabilityOperatorRow {
  tocCode: string;
  evaluatedRuns: number;
  onTime3mPct: number;
  cancelRatePct: number;
  dr15OrCancelPct: number;
  shortFormRatePct: number | null;
}

export interface ReliabilityDayRow {
  dow: number;
  label: string;
  evaluatedRuns: number;
  cancelRatePct: number;
  dr15OrCancelPct: number;
}

export interface ReliabilityStationRow {
  code: string;
  name: string;
  avgDailyCalls: number;
  evaluatedCalls: number;
  cancelRatePct: number;
  delayRatePct: number;
}

export interface ReliabilitySnapshotPayload {
  periodDays: number;
  evaluatedRuns: number;
  cancelRatePct: number;
  dr15OrCancelPct: number;
  byOperator: ReliabilityOperatorRow[];
  byDayOfWeek: ReliabilityDayRow[];
  worstMajorStations: ReliabilityStationRow[];
}

export interface HubOperatorSnapshotRow {
  tocCode: string;
  stopsWithLoad: number;
  coachSamples: number;
  avgPct: number | null;
}

async function withSeqScanAgg<T>(
  fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL work_mem = '128MB'`);
    await tx.execute(sql`SET LOCAL enable_indexscan = off`);
    await tx.execute(sql`SET LOCAL enable_bitmapscan = off`);
    return fn(tx);
  });
}

async function upsertSnapshot(key: string, payload: unknown): Promise<void> {
  const jsonStr = JSON.stringify(payload);
  await db
    .insert(crowdingNetworkSnapshots)
    .values({
      key,
      payload,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: crowdingNetworkSnapshots.key,
      set: {
        payload: sql`${jsonStr}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

/**
 * Computes and stores compact JSONB network statistics cubes into
 * `crowding_network_snapshots` so `/stats` filters execute in <2 ms.
 */
export async function refreshNetworkCrowdingStats(): Promise<{
  macroRows: number;
  hourlyRows: number;
  routeRows: number;
  topServiceRows: number;
  elapsedMs: number;
}> {
  const startedAt = Date.now();
  const excludedTocs = sqlExcludedTocs();

  // Load route metadata once (~17 ms) outside withSeqScanAgg so SQL cubes avoid JOINs.
  const routesRes = await db.execute(sql`
    SELECT id, origin_tiploc, dest_tiploc, origin_name, dest_name
    FROM routes
  `);
  const routeMap = new Map<
    number,
    {
      originTiploc: string;
      destTiploc: string;
      originName: string;
      destName: string;
      corridorSlug: string;
      routeLabel: string;
    }
  >();
  for (const r of routesRes.rows as Array<Record<string, unknown>>) {
    const originTiploc = String(r.origin_tiploc);
    const destTiploc = String(r.dest_tiploc);
    if (originTiploc === destTiploc) continue;
    const originName = displayStationName(originTiploc, r.origin_name);
    const destName = displayStationName(destTiploc, r.dest_name);
    routeMap.set(Number(r.id), {
      originTiploc,
      destTiploc,
      originName,
      destName,
      corridorSlug: buildCorridorSlug(originName, destName),
      routeLabel: `${originName} → ${destName}`,
    });
  }

  // 1. Macro cube across all rollups
  const macroRes = await withSeqScanAgg((tx) =>
    tx.execute(sql`
      SELECT
        year_month,
        dow,
        CASE
          WHEN slot_30m BETWEEN 14 AND 19 THEN 'am_peak'
          WHEN slot_30m BETWEEN 20 AND 31 THEN 'midday'
          WHEN slot_30m BETWEEN 32 AND 37 THEN 'pm_peak'
          WHEN slot_30m >= 38 THEN 'evening'
          ELSE 'early'
        END AS band,
        toc_code,
        SUM(sample_count)::bigint AS samples,
        SUM(sum_pct)::bigint AS sum_pct,
        SUM(high_count)::bigint AS high_cnt,
        SUM(very_high_count)::bigint AS very_high_cnt,
        COALESCE(SUM(sample_count) FILTER (WHERE coach_sum_pct IS NOT NULL), 0)::bigint AS coach_samples
      FROM crowding_stop_rollups
      WHERE toc_code NOT IN (${excludedTocs})
      GROUP BY 1, 2, 3, 4
    `),
  );

  const macroRows: MacroCubeRow[] = [];
  const hubOpTotals = new Map<
    string,
    { stopsWithLoad: number; sumPct: number; coachSamples: number }
  >();
  for (const r of macroRes.rows as Array<Record<string, unknown>>) {
    const tocCode = String(r.toc_code);
    if (isExcludedToc(tocCode)) continue;
    const samples = Number(r.samples ?? 0);
    const sumPct = Number(r.sum_pct ?? 0);
    const coachSamples = Number(r.coach_samples ?? 0);

    macroRows.push({
      yearMonth: String(r.year_month),
      dow: Number(r.dow),
      band: String(r.band),
      tocCode,
      samples,
      sumPct,
      highCnt: Number(r.high_cnt ?? 0),
      veryHighCnt: Number(r.very_high_cnt ?? 0),
    });

    if (samples > 0) {
      const opAgg = hubOpTotals.get(tocCode) ?? {
        stopsWithLoad: 0,
        sumPct: 0,
        coachSamples: 0,
      };
      opAgg.stopsWithLoad += samples;
      opAgg.sumPct += sumPct;
      opAgg.coachSamples += coachSamples;
      hubOpTotals.set(tocCode, opAgg);
    }
  }

  const hubOperatorRows: HubOperatorSnapshotRow[] = Array.from(
    hubOpTotals.entries(),
  )
    .map(([tocCode, agg]) => ({
      tocCode,
      stopsWithLoad: agg.stopsWithLoad,
      coachSamples: agg.coachSamples,
      avgPct:
        agg.stopsWithLoad > 0
          ? Math.round(agg.sumPct / agg.stopsWithLoad)
          : null,
    }))
    .sort(
      (a, b) =>
        b.coachSamples - a.coachSamples || b.stopsWithLoad - a.stopsWithLoad,
    );

  // 2. Hourly cube (hours 5..23 by dow, tocCode, yr) for Busiest & Quietest Hours
  const hourlyRes = await withSeqScanAgg((tx) =>
    tx.execute(sql`
      SELECT
        FLOOR(slot_30m / 2)::int AS hr,
        dow,
        toc_code,
        LEFT(year_month, 4) AS yr,
        SUM(sample_count)::bigint AS samples,
        SUM(sum_pct)::bigint AS sum_pct,
        SUM(high_count)::bigint AS high_cnt,
        SUM(very_high_count)::bigint AS very_high_cnt
      FROM crowding_stop_rollups
      WHERE toc_code NOT IN (${excludedTocs})
        AND slot_30m >= 10
      GROUP BY 1, 2, 3, 4
    `),
  );

  const hourlyRows: HourlyCubeRow[] = [];
  for (const r of hourlyRes.rows as Array<Record<string, unknown>>) {
    const tocCode = String(r.toc_code);
    if (isExcludedToc(tocCode)) continue;
    const samples = Number(r.samples ?? 0);
    if (samples <= 0) continue;
    hourlyRows.push({
      hour: Number(r.hr),
      dow: Number(r.dow),
      tocCode,
      yr: String(r.yr),
      samples,
      sumPct: Number(r.sum_pct ?? 0),
      highCnt: Number(r.high_cnt ?? 0),
      veryHighCnt: Number(r.very_high_cnt ?? 0),
    });
  }

  // 3. Single-pass route cube -> select top 350 route+TOC pairs
  const rCubeRes = await withSeqScanAgg((tx) =>
    tx.execute(sql`
      SELECT
        route_id,
        toc_code,
        CASE WHEN dow <= 4 THEN 'weekday' ELSE 'weekend' END AS day_grp,
        CASE
          WHEN slot_30m BETWEEN 14 AND 19 THEN 'am_peak'
          WHEN slot_30m BETWEEN 20 AND 31 THEN 'midday'
          WHEN slot_30m BETWEEN 32 AND 37 THEN 'pm_peak'
          WHEN slot_30m >= 38 THEN 'evening'
          ELSE 'early'
        END AS band,
        LEFT(year_month, 4) AS yr,
        SUM(sample_count)::bigint AS samples,
        SUM(sum_pct)::bigint AS sum_pct,
        SUM(high_count)::bigint AS high_cnt,
        SUM(very_high_count)::bigint AS very_high_cnt
      FROM crowding_stop_rollups
      WHERE toc_code NOT IN (${excludedTocs})
      GROUP BY 1, 2, 3, 4, 5
      HAVING SUM(sample_count) >= 50
    `),
  );

  const pairTotals = new Map<string, number>();
  const candidateRouteRows: RouteCubeRow[] = [];

  for (const r of rCubeRes.rows as Array<Record<string, unknown>>) {
    const routeId = Number(r.route_id);
    const tocCode = String(r.toc_code);
    if (isExcludedToc(tocCode)) continue;
    const meta = routeMap.get(routeId);
    if (!meta) continue;
    const samples = Number(r.samples ?? 0);
    const pairKey = `${routeId}|${tocCode}`;
    pairTotals.set(pairKey, (pairTotals.get(pairKey) ?? 0) + samples);
    candidateRouteRows.push({
      routeId,
      tocCode,
      originName: meta.originName,
      destName: meta.destName,
      corridorSlug: meta.corridorSlug,
      dayGrp: String(r.day_grp) === "weekend" ? "weekend" : "weekday",
      band: String(r.band),
      yr: String(r.yr),
      samples,
      sumPct: Number(r.sum_pct ?? 0),
      highCnt: Number(r.high_cnt ?? 0),
      veryHighCnt: Number(r.very_high_cnt ?? 0),
    });
  }

  const topPairKeys = new Set(
    Array.from(pairTotals.entries())
      .filter(([, total]) => total >= 300)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 350)
      .map(([k]) => k),
  );
  const routeRows = candidateRouteRows.filter((r) =>
    topPairKeys.has(`${r.routeId}|${r.tocCode}`),
  );

  // 4. Britain's Most Overcrowded Trains (Top 250 daily services from crowding_uid_profiles)
  const topSvcRes = await db.execute(sql`
    WITH uid_peaks AS (
      SELECT
        uid,
        dow_group,
        toc_code,
        MAX(avg_pct)::int AS peak_avg_pct,
        MAX(COALESCE(p90_pct, avg_pct))::int AS peak_p90_pct,
        MAX(sample_count)::int AS samples
      FROM crowding_uid_profiles
      WHERE sample_count >= 8
        AND avg_pct IS NOT NULL
        AND toc_code NOT IN (${excludedTocs})
      GROUP BY uid, dow_group, toc_code
      ORDER BY peak_avg_pct DESC, samples DESC
      LIMIT 400
    ),
    latest_run AS (
      SELECT DISTINCT ON (sr.uid)
        sr.uid,
        sr.origin_tiploc,
        sr.dest_tiploc,
        sr.scheduled_departure
      FROM service_runs sr
      INNER JOIN (SELECT DISTINCT uid FROM uid_peaks) u ON u.uid = sr.uid
      WHERE NOT sr.is_cancelled
        AND sr.scheduled_departure IS NOT NULL
      ORDER BY sr.uid, sr.service_date DESC
    )
    SELECT
      p.uid,
      p.dow_group,
      p.toc_code,
      p.peak_avg_pct,
      p.peak_p90_pct,
      p.samples,
      lr.origin_tiploc,
      lr.dest_tiploc,
      lr.scheduled_departure
    FROM uid_peaks p
    INNER JOIN latest_run lr ON lr.uid = p.uid
    ORDER BY p.peak_avg_pct DESC, p.samples DESC
    LIMIT 250
  `);

  const topServiceRows: TopServiceCubeRow[] = [];
  const hmFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  for (const r of topSvcRes.rows as Array<Record<string, unknown>>) {
    const tocCode = String(r.toc_code);
    if (isExcludedToc(tocCode)) continue;
    const origTpl = String(r.origin_tiploc ?? "");
    const destTpl = String(r.dest_tiploc ?? "");
    if (!origTpl || !destTpl || origTpl === destTpl) continue;
    const origSt = resolveStation(origTpl);
    const destSt = resolveStation(destTpl);
    const depDt = r.scheduled_departure
      ? new Date(String(r.scheduled_departure))
      : null;
    if (!depDt || Number.isNaN(depDt.getTime())) continue;
    const depTimeHm = hmFmt.format(depDt);
    const [hh, mm] = depTimeHm.split(":").map(Number);
    const slot30m = (hh === 24 ? 0 : hh) * 2 + (mm >= 30 ? 1 : 0);
    const band =
      slot30m >= 14 && slot30m <= 19
        ? "am_peak"
        : slot30m >= 20 && slot30m <= 31
          ? "midday"
          : slot30m >= 32 && slot30m <= 37
            ? "pm_peak"
            : slot30m >= 38
              ? "evening"
              : "early";
    const dgRaw = String(r.dow_group);
    const dowGroup: TopServiceCubeRow["dowGroup"] =
      dgRaw === "sat" ? "sat" : dgRaw === "sun" ? "sun" : "weekday";

    topServiceRows.push({
      uid: String(r.uid),
      depTimeHm,
      originName: origSt.name,
      destName: destSt.name,
      corridorSlug: buildCorridorSlug(origSt.name, destSt.name),
      tocCode,
      dowGroup,
      band,
      avgPct: Number(r.peak_avg_pct ?? 0),
      p90Pct: Number(r.peak_p90_pct ?? 0),
      samples: Number(r.samples ?? 0),
    });
  }

  // 5. Reliability & Cancellation snapshot (last 30d) for UK Press Metrics
  const todayUk = getTodayUkDateStr();
  const since30d = addCalendarDays(todayUk, -30);

  const [opRelRes, dowRelRes, stRelRes, shortFormRes] = await Promise.all([
    db.execute(sql`
      SELECT
        toc_code,
        SUM(evaluated_runs)::bigint AS eval_runs,
        SUM(on_time_3m_runs)::bigint AS ot3_runs,
        SUM(cancelled_runs + part_cancelled_runs)::bigint AS canc_runs,
        SUM(dr_eligible_runs)::bigint AS dr_runs
      FROM daily_operator_stats
      WHERE stat_date >= ${since30d}
        AND stat_date <= ${todayUk}
        AND ${sqlValidStatDateClause(sql`stat_date`, todayUk)}
        AND toc_code NOT IN (${excludedTocs})
      GROUP BY toc_code
    `),
    db.execute(sql`
      SELECT
        ((EXTRACT(ISODOW FROM stat_date::date)::int + 6) % 7) AS dow,
        SUM(evaluated_runs)::bigint AS eval_runs,
        SUM(cancelled_runs + part_cancelled_runs)::bigint AS canc_runs,
        SUM(dr_eligible_runs)::bigint AS dr_runs
      FROM daily_operator_stats
      WHERE stat_date >= ${since30d}
        AND stat_date <= ${todayUk}
        AND ${sqlValidStatDateClause(sql`stat_date`, todayUk)}
        AND toc_code NOT IN (${excludedTocs})
      GROUP BY 1
      ORDER BY 1 ASC
    `),
    db.execute(sql`
      SELECT
        tiploc,
        MAX(station_name) AS station_name,
        MAX(crs) AS crs,
        COUNT(DISTINCT stat_date)::int AS active_days,
        SUM(total_calls)::bigint AS total_calls,
        SUM(evaluated_calls)::bigint AS eval_calls,
        SUM(cancelled_calls)::bigint AS canc_calls,
        SUM(delayed_calls)::bigint AS delay_calls
      FROM daily_station_stats
      WHERE stat_date >= ${since30d}
        AND stat_date <= ${todayUk}
        AND ${sqlValidStatDateClause(sql`stat_date`, todayUk)}
      GROUP BY tiploc
      HAVING SUM(evaluated_calls) >= 3000
    `),
    db.execute(sql`
      WITH uid_med AS (
        SELECT
          uid,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY carriage_count) AS med_cars
        FROM service_runs
        WHERE service_date >= ${since30d}
          AND service_date <= ${todayUk}
          AND carriage_count IS NOT NULL
          AND carriage_count > 0
          AND toc_code NOT IN (${excludedTocs})
        GROUP BY uid
        HAVING COUNT(*) >= 5
      )
      SELECT
        sr.toc_code,
        COUNT(*)::bigint AS total_with_cars,
        COUNT(*) FILTER (WHERE sr.carriage_count < m.med_cars)::bigint AS short_runs
      FROM service_runs sr
      INNER JOIN uid_med m ON m.uid = sr.uid
      WHERE sr.service_date >= ${since30d}
        AND sr.service_date <= ${todayUk}
        AND sr.carriage_count IS NOT NULL
        AND sr.carriage_count > 0
      GROUP BY sr.toc_code
    `),
  ]);

  const shortFormMap = new Map<string, number>();
  for (const r of shortFormRes.rows as Array<Record<string, unknown>>) {
    const total = Number(r.total_with_cars ?? 0);
    const shortRuns = Number(r.short_runs ?? 0);
    if (total >= 20) {
      shortFormMap.set(String(r.toc_code), Math.round((shortRuns / total) * 100));
    }
  }

  let totalRelEval = 0;
  let totalRelCanc = 0;
  let totalRelDr = 0;
  const relByOperator: ReliabilityOperatorRow[] = [];
  for (const r of opRelRes.rows as Array<Record<string, unknown>>) {
    const tocCode = String(r.toc_code);
    if (isExcludedToc(tocCode)) continue;
    const evalRuns = Number(r.eval_runs ?? 0);
    if (evalRuns <= 0) continue;
    const ot3 = Number(r.ot3_runs ?? 0);
    const canc = Number(r.canc_runs ?? 0);
    const dr = Number(r.dr_runs ?? 0);
    totalRelEval += evalRuns;
    totalRelCanc += canc;
    totalRelDr += dr;
    relByOperator.push({
      tocCode,
      evaluatedRuns: evalRuns,
      onTime3mPct: Number(((ot3 / evalRuns) * 100).toFixed(1)),
      cancelRatePct: Number(((canc / evalRuns) * 100).toFixed(1)),
      dr15OrCancelPct: Number(((dr / evalRuns) * 100).toFixed(1)),
      shortFormRatePct: shortFormMap.get(tocCode) ?? null,
    });
  }

  const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const relByDayOfWeek: ReliabilityDayRow[] = [];
  for (const r of dowRelRes.rows as Array<Record<string, unknown>>) {
    const dow = Number(r.dow);
    const evalRuns = Number(r.eval_runs ?? 0);
    const canc = Number(r.canc_runs ?? 0);
    const dr = Number(r.dr_runs ?? 0);
    relByDayOfWeek.push({
      dow,
      label: dowLabels[dow] ?? "Mon",
      evaluatedRuns: evalRuns,
      cancelRatePct:
        evalRuns > 0 ? Number(((canc / evalRuns) * 100).toFixed(1)) : 0,
      dr15OrCancelPct:
        evalRuns > 0 ? Number(((dr / evalRuns) * 100).toFixed(1)) : 0,
    });
  }

  const worstMajorStations: ReliabilityStationRow[] = (
    stRelRes.rows as Array<Record<string, unknown>>
  )
    .map((r) => {
      const tpl = String(r.tiploc);
      const st = resolveStation(tpl);
      const activeDays = Math.max(1, Number(r.active_days ?? 1));
      const totalCalls = Number(r.total_calls ?? 0);
      const evalCalls = Number(r.eval_calls ?? 0);
      const cancCalls = Number(r.canc_calls ?? 0);
      const delayCalls = Number(r.delay_calls ?? 0);
      const avgDailyCalls = Math.round(totalCalls / activeDays);
      return {
        code: st.crs ?? (r.crs ? String(r.crs) : tpl),
        name: st.name || String(r.station_name ?? tpl),
        avgDailyCalls,
        evaluatedCalls: evalCalls,
        cancelRatePct:
          evalCalls > 0 ? Number(((cancCalls / evalCalls) * 100).toFixed(1)) : 0,
        delayRatePct:
          evalCalls > 0 ? Number(((delayCalls / evalCalls) * 100).toFixed(1)) : 0,
      };
    })
    .filter((s) => s.avgDailyCalls >= 100)
    .sort((a, b) => b.cancelRatePct - a.cancelRatePct || b.delayRatePct - a.delayRatePct)
    .slice(0, 10);

  const reliabilityPayload: ReliabilitySnapshotPayload = {
    periodDays: 30,
    evaluatedRuns: totalRelEval,
    cancelRatePct:
      totalRelEval > 0 ? Number(((totalRelCanc / totalRelEval) * 100).toFixed(1)) : 0,
    dr15OrCancelPct:
      totalRelEval > 0 ? Number(((totalRelDr / totalRelEval) * 100).toFixed(1)) : 0,
    byOperator: relByOperator,
    byDayOfWeek: relByDayOfWeek,
    worstMajorStations,
  };

  await Promise.all([
    upsertSnapshot("macro_cube", macroRows),
    upsertSnapshot("hourly_cube", hourlyRows),
    upsertSnapshot("route_cube", routeRows),
    upsertSnapshot("top_services_cube", topServiceRows),
    upsertSnapshot("reliability_cube", reliabilityPayload),
    upsertSnapshot("hub_operators", hubOperatorRows),
    db.execute(sql`
      DELETE FROM crowding_network_snapshots
      WHERE key IN ('coach_gap_cube', 'drop_cube')
    `),
  ]);

  return {
    macroRows: macroRows.length,
    hourlyRows: hourlyRows.length,
    routeRows: routeRows.length,
    topServiceRows: topServiceRows.length,
    elapsedMs: Date.now() - startedAt,
  };
}

/**
 * Rebuilds the compact `crowding_slot_profiles` and `crowding_month_profiles`
 * tables from `crowding_stop_rollups` sequentially using MVCC-safe
 * temp-table + DELETE + clustered INSERT so web readers are never blocked.
 */
export async function refreshCrowdingProfileTables(): Promise<{
  slotRows: number;
  monthRows: number;
  elapsedMs: number;
}> {
  const startedAt = Date.now();

  const slotRows = await withSeqScanAgg(async (tx) => {
    await tx.execute(sql`
      CREATE TEMP TABLE tmp_slot_profiles ON COMMIT DROP AS
      WITH base AS (
        SELECT
          route_id,
          tiploc,
          dow,
          slot_30m,
          toc_code,
          coach_count,
          SUM(sample_count)::int AS sample_count,
          SUM(sum_pct)::int AS sum_pct,
          SUM(high_count)::int AS high_count,
          SUM(very_high_count)::int AS very_high_count,
          SUM(short_form_count)::int AS short_form_count
        FROM crowding_stop_rollups
        WHERE sample_count > 0
        GROUP BY route_id, tiploc, dow, slot_30m, toc_code, coach_count
      ),
      coach_elem AS (
        SELECT
          route_id,
          tiploc,
          dow,
          slot_30m,
          toc_code,
          coach_count,
          u.ord::int AS ord,
          MAX(coach_labels[u.ord::int]) AS label,
          SUM(u.c_sum)::int AS c_sum,
          SUM(u.c_cnt)::int AS c_cnt,
          SUM(COALESCE(coach_high_cnt[u.ord::int], 0))::int AS c_high
        FROM crowding_stop_rollups
        CROSS JOIN LATERAL unnest(coach_sum_pct, coach_sample_cnt) WITH ORDINALITY AS u(c_sum, c_cnt, ord)
        WHERE sample_count > 0
          AND coach_count > 0
          AND coach_sum_pct IS NOT NULL
          AND coach_sample_cnt IS NOT NULL
          AND cardinality(coach_sum_pct) = coach_count
          AND cardinality(coach_sample_cnt) = coach_count
        GROUP BY route_id, tiploc, dow, slot_30m, toc_code, coach_count, u.ord
      ),
      coach_arrays AS (
        SELECT
          route_id,
          tiploc,
          dow,
          slot_30m,
          toc_code,
          coach_count,
          array_agg(COALESCE(NULLIF(label, ''), ord::text) ORDER BY ord) AS coach_labels,
          array_agg(c_sum ORDER BY ord) AS coach_sum_pct,
          array_agg(c_cnt ORDER BY ord) AS coach_sample_cnt,
          array_agg(c_high ORDER BY ord) AS coach_high_cnt
        FROM coach_elem
        GROUP BY route_id, tiploc, dow, slot_30m, toc_code, coach_count
      )
      SELECT
        b.route_id,
        b.tiploc,
        b.dow,
        b.slot_30m,
        b.toc_code,
        b.coach_count,
        b.sample_count,
        b.sum_pct,
        b.high_count,
        b.very_high_count,
        b.short_form_count,
        ca.coach_labels,
        ca.coach_sum_pct,
        ca.coach_sample_cnt,
        ca.coach_high_cnt
      FROM base b
      LEFT JOIN coach_arrays ca
        ON ca.route_id = b.route_id
        AND ca.tiploc = b.tiploc
        AND ca.dow = b.dow
        AND ca.slot_30m = b.slot_30m
        AND ca.toc_code = b.toc_code
        AND ca.coach_count = b.coach_count
    `);

    await tx.execute(sql`DELETE FROM crowding_slot_profiles`);
    const ins = await tx.execute(sql`
      INSERT INTO crowding_slot_profiles (
        route_id, tiploc, dow, slot_30m, toc_code, coach_count,
        sample_count, sum_pct, high_count, very_high_count, short_form_count,
        coach_labels, coach_sum_pct, coach_sample_cnt, coach_high_cnt, updated_at
      )
      SELECT
        route_id, tiploc, dow, slot_30m, toc_code, coach_count,
        sample_count, sum_pct, high_count, very_high_count, short_form_count,
        coach_labels, coach_sum_pct, coach_sample_cnt, coach_high_cnt, NOW()
      FROM tmp_slot_profiles
      ORDER BY route_id, tiploc, dow, slot_30m, toc_code, coach_count
    `);
    return Number(ins.rowCount ?? 0);
  });

  await db.execute(sql`ANALYZE crowding_slot_profiles`);

  const monthRows = await withSeqScanAgg(async (tx) => {
    await tx.execute(sql`
      CREATE TEMP TABLE tmp_month_profiles ON COMMIT DROP AS
      WITH mapped AS (
        SELECT
          route_id,
          tiploc,
          year_month,
          CASE WHEN dow <= 4 THEN 'weekday' ELSE 'weekend' END AS dow_grp,
          CASE
            WHEN slot_30m BETWEEN 14 AND 19 THEN 'am_peak'
            WHEN slot_30m BETWEEN 20 AND 31 THEN 'midday'
            WHEN slot_30m BETWEEN 32 AND 37 THEN 'pm_peak'
            WHEN slot_30m >= 38 THEN 'evening'
            ELSE 'early'
          END AS time_band,
          toc_code,
          coach_count,
          sample_count,
          sum_pct,
          high_count,
          short_form_count,
          coach_labels,
          coach_sum_pct,
          coach_sample_cnt,
          coach_high_cnt
        FROM crowding_stop_rollups
        WHERE sample_count > 0
      ),
      base AS (
        SELECT
          route_id,
          tiploc,
          year_month,
          dow_grp,
          time_band,
          toc_code,
          coach_count,
          SUM(sample_count)::int AS sample_count,
          SUM(sum_pct)::int AS sum_pct,
          SUM(high_count)::int AS high_count,
          SUM(short_form_count)::int AS short_form_count
        FROM mapped
        GROUP BY route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count
      ),
      coach_elem AS (
        SELECT
          route_id,
          tiploc,
          year_month,
          dow_grp,
          time_band,
          toc_code,
          coach_count,
          u.ord::int AS ord,
          MAX(coach_labels[u.ord::int]) AS label,
          SUM(u.c_sum)::int AS c_sum,
          SUM(u.c_cnt)::int AS c_cnt,
          SUM(COALESCE(coach_high_cnt[u.ord::int], 0))::int AS c_high
        FROM mapped
        CROSS JOIN LATERAL unnest(coach_sum_pct, coach_sample_cnt) WITH ORDINALITY AS u(c_sum, c_cnt, ord)
        WHERE coach_count > 0
          AND coach_sum_pct IS NOT NULL
          AND coach_sample_cnt IS NOT NULL
          AND cardinality(coach_sum_pct) = coach_count
          AND cardinality(coach_sample_cnt) = coach_count
        GROUP BY route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count, u.ord
      ),
      coach_arrays AS (
        SELECT
          route_id,
          tiploc,
          year_month,
          dow_grp,
          time_band,
          toc_code,
          coach_count,
          array_agg(COALESCE(NULLIF(label, ''), ord::text) ORDER BY ord) AS coach_labels,
          array_agg(c_sum ORDER BY ord) AS coach_sum_pct,
          array_agg(c_cnt ORDER BY ord) AS coach_sample_cnt,
          array_agg(c_high ORDER BY ord) AS coach_high_cnt
        FROM coach_elem
        GROUP BY route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count
      )
      SELECT
        b.route_id,
        b.tiploc,
        b.year_month,
        b.dow_grp,
        b.time_band,
        b.toc_code,
        b.coach_count,
        b.sample_count,
        b.sum_pct,
        b.high_count,
        b.short_form_count,
        ca.coach_labels,
        ca.coach_sum_pct,
        ca.coach_sample_cnt,
        ca.coach_high_cnt
      FROM base b
      LEFT JOIN coach_arrays ca
        ON ca.route_id = b.route_id
        AND ca.tiploc = b.tiploc
        AND ca.year_month = b.year_month
        AND ca.dow_grp = b.dow_grp
        AND ca.time_band = b.time_band
        AND ca.toc_code = b.toc_code
        AND ca.coach_count = b.coach_count
    `);

    await tx.execute(sql`DELETE FROM crowding_month_profiles`);
    const ins = await tx.execute(sql`
      INSERT INTO crowding_month_profiles (
        route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count,
        sample_count, sum_pct, high_count, short_form_count,
        coach_labels, coach_sum_pct, coach_sample_cnt, coach_high_cnt, updated_at
      )
      SELECT
        route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count,
        sample_count, sum_pct, high_count, short_form_count,
        coach_labels, coach_sum_pct, coach_sample_cnt, coach_high_cnt, NOW()
      FROM tmp_month_profiles
      ORDER BY route_id, tiploc, year_month, dow_grp, time_band, toc_code, coach_count
    `);
    return Number(ins.rowCount ?? 0);
  });

  await db.execute(sql`ANALYZE crowding_month_profiles`);

  return {
    slotRows,
    monthRows,
    elapsedMs: Date.now() - startedAt,
  };
}
