import { sql } from "drizzle-orm";
import { db } from "@/db";
import { crowdingNetworkSnapshots } from "@/db/schema";
import { isExcludedToc } from "@/lib/rail/operators";
import { displayStationName, resolveStation } from "@/lib/rail/stations";
import { sqlExcludedTocs } from "./leaderboards";
import { buildCorridorSlug } from "./crowding";

export interface MacroCubeRow {
  yearMonth: string;
  dow: number;
  band: string;
  tocCode: string;
  samples: number;
  sumPct: number;
  highCnt: number;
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
}

export interface CoachGapCubeRow {
  routeId: number;
  tiploc: string;
  stationName: string;
  routeLabel: string;
  corridorSlug: string;
  tocCode: string;
  dayGrp: "weekday" | "weekend";
  band: string;
  yr: string;
  samples: number;
  busiestCoach: string;
  busiestPct: number;
  quietestCoach: string;
  quietestPct: number;
  spreadPct: number;
  coaches: Array<{ coachNumber: string; avgPct: number }>;
}

export interface DropCubeRow {
  fromName: string;
  toName: string;
  routeLabel: string;
  corridorSlug: string;
  tocCode: string;
  dayGrp: "weekday" | "weekend";
  band: string;
  yr: string;
  fromPct: number;
  toPct: number;
  deltaPct: number;
  samples: number;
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
 * Computes and stores the 4 compact JSONB network crowding cubes into
 * `crowding_network_snapshots` so `/stats` filters execute in <2 ms.
 */
export async function refreshNetworkCrowdingStats(): Promise<{
  macroRows: number;
  routeRows: number;
  coachGapRows: number;
  dropRows: number;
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

  // 2. Single-pass route cube -> select top 350 route+TOC pairs & top 40 routeIds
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
        SUM(high_count)::bigint AS high_cnt
      FROM crowding_stop_rollups
      WHERE toc_code NOT IN (${excludedTocs})
      GROUP BY 1, 2, 3, 4, 5
      HAVING SUM(sample_count) >= 50
    `),
  );

  const pairTotals = new Map<string, number>();
  const routeTotals = new Map<number, number>();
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
    routeTotals.set(routeId, (routeTotals.get(routeId) ?? 0) + samples);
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
  const top40RouteIds = Array.from(routeTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([id]) => id);

  // 3. Coach-gap cube aggregated inside Postgres across unnested coach slots
  const coachRes = await withSeqScanAgg((tx) =>
    tx.execute(sql`
      SELECT
        route_id,
        tiploc,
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
        coach_count,
        u.ord::int AS ord,
        MAX(coach_labels[u.ord::int]) AS coach_label,
        SUM(u.c_sum)::bigint AS s_sum,
        SUM(u.c_cnt)::bigint AS s_cnt,
        SUM(sample_count)::bigint AS samples
      FROM crowding_stop_rollups
      CROSS JOIN LATERAL unnest(coach_sum_pct, coach_sample_cnt) WITH ORDINALITY AS u(c_sum, c_cnt, ord)
      WHERE coach_sample_cnt IS NOT NULL
        AND coach_sum_pct IS NOT NULL
        AND coach_count >= 4
        AND cardinality(coach_sum_pct) = coach_count
        AND cardinality(coach_sample_cnt) = coach_count
        AND toc_code NOT IN (${excludedTocs})
      GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
      HAVING SUM(sample_count) >= 40
    `),
  );

  type CoachAgg = {
    routeId: number;
    tiploc: string;
    stationName: string;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    dayGrp: "weekday" | "weekend";
    band: string;
    yr: string;
    samples: number;
    labels: string[];
    sums: number[];
    cnts: number[];
  };
  const coachAggMap = new Map<string, CoachAgg>();
  for (const r of coachRes.rows as Array<Record<string, unknown>>) {
    const toc = String(r.toc_code);
    if (isExcludedToc(toc)) continue;
    const routeId = Number(r.route_id);
    const meta = routeMap.get(routeId);
    if (!meta) continue;
    const cc = Number(r.coach_count);
    const ord = Number(r.ord);
    if (!Number.isFinite(cc) || cc < 4 || ord < 1 || ord > cc) continue;

    const dayGrp: "weekday" | "weekend" =
      String(r.day_grp) === "weekend" ? "weekend" : "weekday";
    const band = String(r.band);
    const yr = String(r.yr);
    const tpl = String(r.tiploc);
    const key = `${routeId}|${tpl}|${toc}|${dayGrp}|${band}|${yr}|${cc}`;

    let bucket = coachAggMap.get(key);
    if (!bucket) {
      bucket = {
        routeId,
        tiploc: tpl,
        stationName: resolveStation(tpl).name,
        routeLabel: meta.routeLabel,
        corridorSlug: meta.corridorSlug,
        tocCode: toc,
        dayGrp,
        band,
        yr,
        samples: 0,
        labels: Array.from({ length: cc }, (_, i) => String(i + 1)),
        sums: new Array<number>(cc).fill(0),
        cnts: new Array<number>(cc).fill(0),
      };
      coachAggMap.set(key, bucket);
    }
    bucket.samples = Math.max(bucket.samples, Number(r.samples ?? 0));
    const idx = ord - 1;
    const label = r.coach_label != null ? String(r.coach_label).trim() : "";
    if (label) {
      bucket.labels[idx] = label;
    }
    bucket.sums[idx] = Number(r.s_sum ?? 0);
    bucket.cnts[idx] = Number(r.s_cnt ?? 0);
  }

  const coachGapCandidates: CoachGapCubeRow[] = [];
  for (const b of coachAggMap.values()) {
    if (b.samples < 40 || !b.cnts.every((c) => c > 0)) continue;
    const coaches = b.sums.map((sum, idx) => ({
      coachNumber: b.labels[idx] || String(idx + 1),
      avgPct: Math.round(sum / b.cnts[idx]),
    }));
    const sorted = [...coaches].sort((a, c) => a.avgPct - c.avgPct);
    const quiet = sorted[0];
    const busy = sorted[sorted.length - 1];
    const spread = busy.avgPct - quiet.avgPct;
    if (spread < 8) continue;
    coachGapCandidates.push({
      routeId: b.routeId,
      tiploc: b.tiploc,
      stationName: b.stationName,
      routeLabel: b.routeLabel,
      corridorSlug: b.corridorSlug,
      tocCode: b.tocCode,
      dayGrp: b.dayGrp,
      band: b.band,
      yr: b.yr,
      samples: b.samples,
      busiestCoach: busy.coachNumber,
      busiestPct: busy.avgPct,
      quietestCoach: quiet.coachNumber,
      quietestPct: quiet.avgPct,
      spreadPct: spread,
      coaches,
    });
  }
  coachGapCandidates.sort(
    (a, b) => b.spreadPct - a.spreadPct || b.samples - a.samples,
  );
  const coachGapRows = coachGapCandidates.slice(0, 2500);

  // 4. Station-to-station drop cube across top 40 busiest routes
  const dropCandidates: DropCubeRow[] = [];
  if (top40RouteIds.length > 0) {
    const r40Sql = sql.join(
      top40RouteIds.map((id) => sql`${id}`),
      sql`, `,
    );
    // Keep service_runs and service_stops on normal index scans
    const repRunsRes = await db.execute(sql`
      SELECT DISTINCT ON (route_id)
        route_id,
        rid
      FROM service_runs
      WHERE route_id IN (${r40Sql})
        AND NOT is_cancelled
      ORDER BY route_id, service_date DESC, COALESCE(carriage_count, 0) DESC
    `);

    const repRows = repRunsRes.rows as Array<Record<string, unknown>>;
    const repRids = repRows.map((r) => String(r.rid));
    const repByRoute = new Map<
      number,
      { routeLabel: string; corridorSlug: string; stops: string[] }
    >();

    if (repRids.length > 0) {
      const stopsRes = await db.execute(sql`
        SELECT rid, tiploc
        FROM service_stops
        WHERE rid IN (${sql.join(repRids.map((id) => sql`${id}`), sql`, `)})
        ORDER BY rid, stop_seq ASC
      `);
      const stopsByRid = new Map<string, string[]>();
      for (const s of stopsRes.rows as Array<Record<string, unknown>>) {
        const id = String(s.rid);
        const list = stopsByRid.get(id) ?? [];
        list.push(String(s.tiploc));
        stopsByRid.set(id, list);
      }
      for (const rr of repRows) {
        const routeId = Number(rr.route_id);
        const meta = routeMap.get(routeId);
        if (!meta) continue;
        const stops = stopsByRid.get(String(rr.rid)) ?? [];
        if (stops.length < 2) continue;
        repByRoute.set(routeId, {
          routeLabel: meta.routeLabel,
          corridorSlug: meta.corridorSlug,
          stops,
        });
      }

      const stopStatsRes = await withSeqScanAgg((tx) =>
        tx.execute(sql`
          SELECT
            route_id,
            tiploc,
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
            SUM(sum_pct)::bigint AS sum_pct
          FROM crowding_stop_rollups
          WHERE route_id IN (${r40Sql})
            AND toc_code NOT IN (${excludedTocs})
          GROUP BY 1, 2, 3, 4, 5, 6
          HAVING SUM(sample_count) >= 30
        `),
      );

      const sliceKeyMap = new Map<
        string,
        Map<string, { samples: number; avgPct: number }>
      >();
      for (const sr of stopStatsRes.rows as Array<Record<string, unknown>>) {
        const samples = Number(sr.samples ?? 0);
        if (samples <= 0) continue;
        const avgPct = Math.round(Number(sr.sum_pct ?? 0) / samples);
        const sk = `${sr.route_id}|${sr.toc_code}|${sr.day_grp}|${sr.band}|${sr.yr}`;
        let tplMap = sliceKeyMap.get(sk);
        if (!tplMap) {
          tplMap = new Map();
          sliceKeyMap.set(sk, tplMap);
        }
        tplMap.set(String(sr.tiploc), { samples, avgPct });
      }

      for (const [sk, tplMap] of sliceKeyMap.entries()) {
        const [rIdStr, tocCode, dayGrp, band, yr] = sk.split("|");
        const meta = repByRoute.get(Number(rIdStr));
        if (!meta) continue;
        for (let i = 1; i < meta.stops.length; i++) {
          const prevStat = tplMap.get(meta.stops[i - 1]);
          const curStat = tplMap.get(meta.stops[i]);
          if (!prevStat || !curStat) continue;
          const deltaPct = curStat.avgPct - prevStat.avgPct;
          if (deltaPct <= -6) {
            dropCandidates.push({
              fromName: resolveStation(meta.stops[i - 1]).name,
              toName: resolveStation(meta.stops[i]).name,
              routeLabel: meta.routeLabel,
              corridorSlug: meta.corridorSlug,
              tocCode,
              dayGrp: dayGrp === "weekend" ? "weekend" : "weekday",
              band,
              yr,
              fromPct: prevStat.avgPct,
              toPct: curStat.avgPct,
              deltaPct,
              samples: Math.min(prevStat.samples, curStat.samples),
            });
          }
        }
      }
      dropCandidates.sort((a, b) => a.deltaPct - b.deltaPct);
    }
  }
  const dropRows = dropCandidates.slice(0, 2500);

  await Promise.all([
    upsertSnapshot("macro_cube", macroRows),
    upsertSnapshot("route_cube", routeRows),
    upsertSnapshot("coach_gap_cube", coachGapRows),
    upsertSnapshot("drop_cube", dropRows),
    upsertSnapshot("hub_operators", hubOperatorRows),
  ]);

  return {
    macroRows: macroRows.length,
    routeRows: routeRows.length,
    coachGapRows: coachGapRows.length,
    dropRows: dropRows.length,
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
