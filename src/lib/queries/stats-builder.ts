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

function parseIntArr(val: unknown): number[] | null {
  if (Array.isArray(val)) return val.map(Number);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => Number.parseInt(s, 10));
  }
  return null;
}

function parseStrArr(val: unknown): string[] | null {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => s.replace(/^"|"$/g, ""));
  }
  return null;
}

function slotToBand(slot: number): string {
  if (slot >= 14 && slot <= 19) return "am_peak";
  if (slot >= 20 && slot <= 31) return "midday";
  if (slot >= 32 && slot <= 37) return "pm_peak";
  if (slot >= 38) return "evening";
  return "early";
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

  // 1. Macro cube across all rollups
  const macroRes = await db.execute(sql`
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
      SUM(high_count)::bigint AS high_cnt
    FROM crowding_stop_rollups
    WHERE toc_code NOT IN (${excludedTocs})
    GROUP BY 1, 2, 3, 4
  `);

  const macroRows: MacroCubeRow[] = (
    macroRes.rows as Array<Record<string, unknown>>
  )
    .filter((r) => !isExcludedToc(String(r.toc_code)))
    .map((r) => ({
      yearMonth: String(r.year_month),
      dow: Number(r.dow),
      band: String(r.band),
      tocCode: String(r.toc_code),
      samples: Number(r.samples ?? 0),
      sumPct: Number(r.sum_pct ?? 0),
      highCnt: Number(r.high_cnt ?? 0),
    }));

  // 2. Top 350 route+TOC pairs -> fast indexed route_cube
  const topPairsRes = await db.execute(sql`
    SELECT route_id, toc_code, SUM(sample_count)::bigint AS total_samples
    FROM crowding_stop_rollups
    WHERE toc_code NOT IN (${excludedTocs})
    GROUP BY 1, 2
    HAVING SUM(sample_count) >= 300
    ORDER BY 3 DESC
    LIMIT 350
  `);
  const topRouteIds = Array.from(
    new Set(
      (topPairsRes.rows as Array<Record<string, unknown>>).map((r) =>
        Number(r.route_id),
      ),
    ),
  );

  let routeRows: RouteCubeRow[] = [];
  if (topRouteIds.length > 0) {
    const routeSql = sql.join(
      topRouteIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const rCubeRes = await db.execute(sql`
      SELECT
        c.route_id,
        c.toc_code,
        r.origin_tiploc,
        r.dest_tiploc,
        r.origin_name,
        r.dest_name,
        CASE WHEN c.dow <= 4 THEN 'weekday' ELSE 'weekend' END AS day_grp,
        CASE
          WHEN c.slot_30m BETWEEN 14 AND 19 THEN 'am_peak'
          WHEN c.slot_30m BETWEEN 20 AND 31 THEN 'midday'
          WHEN c.slot_30m BETWEEN 32 AND 37 THEN 'pm_peak'
          WHEN c.slot_30m >= 38 THEN 'evening'
          ELSE 'early'
        END AS band,
        LEFT(c.year_month, 4) AS yr,
        SUM(c.sample_count)::bigint AS samples,
        SUM(c.sum_pct)::bigint AS sum_pct,
        SUM(c.high_count)::bigint AS high_cnt
      FROM crowding_stop_rollups c
      INNER JOIN routes r ON r.id = c.route_id
      WHERE c.route_id IN (${routeSql})
        AND c.toc_code NOT IN (${excludedTocs})
      GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
      HAVING SUM(c.sample_count) >= 50
    `);

    routeRows = (rCubeRes.rows as Array<Record<string, unknown>>)
      .filter((r) => String(r.origin_tiploc) !== String(r.dest_tiploc))
      .map((r) => {
        const originName = displayStationName(
          String(r.origin_tiploc),
          r.origin_name,
        );
        const destName = displayStationName(String(r.dest_tiploc), r.dest_name);
        return {
          routeId: Number(r.route_id),
          tocCode: String(r.toc_code),
          originName,
          destName,
          corridorSlug: buildCorridorSlug(originName, destName),
          dayGrp: (String(r.day_grp) === "weekend"
            ? "weekend"
            : "weekday") as "weekday" | "weekend",
          band: String(r.band),
          yr: String(r.yr),
          samples: Number(r.samples ?? 0),
          sumPct: Number(r.sum_pct ?? 0),
          highCnt: Number(r.high_cnt ?? 0),
        };
      });
  }

  // 3. Coach-gap cube across per-carriage rows
  const coachRes = await db.execute(sql`
    SELECT
      c.route_id,
      c.tiploc,
      c.toc_code,
      c.dow,
      c.slot_30m,
      LEFT(c.year_month, 4) AS yr,
      c.coach_count,
      c.sample_count,
      c.coach_labels,
      c.coach_sum_pct,
      c.coach_sample_cnt,
      r.origin_tiploc,
      r.dest_tiploc,
      r.origin_name,
      r.dest_name
    FROM crowding_stop_rollups c
    INNER JOIN routes r ON r.id = c.route_id
    WHERE c.coach_sample_cnt IS NOT NULL
      AND c.coach_count >= 4
      AND c.toc_code NOT IN (${excludedTocs})
  `);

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
    labels: string[] | null;
    sums: number[];
    cnts: number[];
  };
  const coachAggMap = new Map<string, CoachAgg>();
  for (const r of coachRes.rows as Array<Record<string, unknown>>) {
    const cc = Number(r.coach_count);
    const sums = parseIntArr(r.coach_sum_pct);
    const cnts = parseIntArr(r.coach_sample_cnt);
    const labels = parseStrArr(r.coach_labels);
    if (!sums || !cnts || sums.length !== cc || cnts.length !== cc) continue;
    if (String(r.origin_tiploc) === String(r.dest_tiploc)) continue;

    const dayGrp: "weekday" | "weekend" =
      Number(r.dow) <= 4 ? "weekday" : "weekend";
    const band = slotToBand(Number(r.slot_30m));
    const yr = String(r.yr);
    const routeId = Number(r.route_id);
    const tpl = String(r.tiploc);
    const toc = String(r.toc_code);
    const key = `${routeId}|${tpl}|${toc}|${dayGrp}|${band}|${yr}|${cc}`;

    let bucket = coachAggMap.get(key);
    if (!bucket) {
      const originName = displayStationName(
        String(r.origin_tiploc),
        r.origin_name,
      );
      const destName = displayStationName(String(r.dest_tiploc), r.dest_name);
      bucket = {
        routeId,
        tiploc: tpl,
        stationName: resolveStation(tpl).name,
        routeLabel: `${originName} → ${destName}`,
        corridorSlug: buildCorridorSlug(originName, destName),
        tocCode: toc,
        dayGrp,
        band,
        yr,
        samples: 0,
        labels: labels && labels.length === cc ? labels : null,
        sums: new Array<number>(cc).fill(0),
        cnts: new Array<number>(cc).fill(0),
      };
      coachAggMap.set(key, bucket);
    }
    bucket.samples += Number(r.sample_count ?? 0);
    if (!bucket.labels && labels && labels.length === cc) {
      bucket.labels = labels;
    }
    for (let i = 0; i < cc; i++) {
      bucket.sums[i] += sums[i] ?? 0;
      bucket.cnts[i] += cnts[i] ?? 0;
    }
  }

  const coachGapCandidates: CoachGapCubeRow[] = [];
  for (const b of coachAggMap.values()) {
    if (b.samples < 40 || !b.cnts.every((c) => c > 0)) continue;
    const coaches = b.sums.map((sum, idx) => ({
      coachNumber: b.labels?.[idx] ?? String(idx + 1),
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
  const top40RouteIds = topRouteIds.slice(0, 40);
  const dropCandidates: DropCubeRow[] = [];
  if (top40RouteIds.length > 0) {
    const r40Sql = sql.join(
      top40RouteIds.map((id) => sql`${id}`),
      sql`, `,
    );
    const repRunsRes = await db.execute(sql`
      SELECT DISTINCT ON (sr.route_id)
        sr.route_id,
        sr.rid,
        r.origin_tiploc,
        r.dest_tiploc,
        r.origin_name,
        r.dest_name
      FROM service_runs sr
      INNER JOIN routes r ON r.id = sr.route_id
      WHERE sr.route_id IN (${r40Sql})
        AND NOT sr.is_cancelled
      ORDER BY sr.route_id, sr.service_date DESC, COALESCE(sr.carriage_count, 0) DESC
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
        const rid = String(rr.rid);
        const stops = stopsByRid.get(rid) ?? [];
        if (stops.length < 2) continue;
        const originName = displayStationName(
          String(rr.origin_tiploc),
          rr.origin_name,
        );
        const destName = displayStationName(String(rr.dest_tiploc), rr.dest_name);
        repByRoute.set(Number(rr.route_id), {
          routeLabel: `${originName} → ${destName}`,
          corridorSlug: buildCorridorSlug(originName, destName),
          stops,
        });
      }

      const stopStatsRes = await db.execute(sql`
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
      `);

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
  ]);

  return {
    macroRows: macroRows.length,
    routeRows: routeRows.length,
    coachGapRows: coachGapRows.length,
    dropRows: dropRows.length,
    elapsedMs: Date.now() - startedAt,
  };
}
