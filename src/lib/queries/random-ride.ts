import { sql } from "drizzle-orm";
import type { StationOption } from "@/components/StationCombobox";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import {
  computeRollupMetrics,
  effectiveStationCrsSql,
  getCutoffDateStr,
  sqlExcludedTocs,
} from "@/lib/queries/leaderboards";
import { buildDynamicNetworkRides } from "@/lib/rail/curated-rides";
import {
  getTodayUkDateStr,
  offsetUkDateStr,
  resolveOperator,
} from "@/lib/rail/operators";
import {
  filterRideCandidates,
  type ConnectionFilter,
  type DurationBucket,
  type RandomRideCandidate,
  type RandomRideLeg,
  type RandomRideMode,
  type SectorFilter,
} from "@/lib/rail/random-ride-engine";
import {
  displayStationName,
  getTiplocsForStationCode,
  isNonRailLocation,
  isOperationalNonStation,
  resolveStation,
  resolveStationFromQuery,
} from "@/lib/rail/stations";

export interface RandomRidePoolResponse {
  mode: RandomRideMode;
  originStation: StationOption | null;
  source: "live" | "mixed" | "network";
  liveCount: number;
  networkCount: number;
  totalMatching: number;
  candidates: RandomRideCandidate[];
}

function isValidPassengerStation(
  tiploc: string,
  crs: string | null | undefined,
): boolean {
  if (!tiploc) return false;
  if (isOperationalNonStation(tiploc) || isNonRailLocation(tiploc)) {
    return false;
  }
  if (crs && crs.toUpperCase().startsWith("X")) {
    return false;
  }
  return true;
}

function toCandidateFromRouteRow(
  row: Record<string, unknown>,
): RandomRideCandidate | null {
  const originTiploc = String(row.origin_tiploc ?? "").trim();
  const destTiploc = String(row.dest_tiploc ?? "").trim();
  if (!originTiploc || !destTiploc) return null;

  const originResolved = resolveStation(originTiploc);
  const destResolved = resolveStation(destTiploc);
  const originCrs =
    (row.origin_crs ? String(row.origin_crs).trim().toUpperCase() : null) ??
    originResolved.crs;
  const destCrs =
    (row.dest_crs ? String(row.dest_crs).trim().toUpperCase() : null) ??
    destResolved.crs;

  if (
    !isValidPassengerStation(originTiploc, originCrs) ||
    !isValidPassengerStation(destTiploc, destCrs)
  ) {
    return null;
  }

  const originCode = originCrs ?? originTiploc;
  const destCode = destCrs ?? destTiploc;
  if (originCode.toUpperCase() === destCode.toUpperCase()) return null;

  const tocCode = String(row.toc_code ?? "UNK");
  const op = resolveOperator(tocCode);

  const totalRuns = Number(row.total_runs ?? 0);
  const evaluatedRuns = Number(row.evaluated_runs ?? 0);
  const completedRuns = Number(row.completed_runs ?? 0);
  const metrics = computeRollupMetrics({
    totalRuns,
    evaluatedRuns,
    completedRuns,
    onTime1mRuns: Number(row.on_time_1m_runs ?? 0),
    onTime3mRuns: Number(row.on_time_3m_runs ?? 0),
    onTime5mRuns: Number(row.on_time_5m_runs ?? 0),
    ppmRuns: Number(row.ppm_runs ?? 0),
    totalDelayMin: Number(row.total_delay_min ?? 0),
    cancelledRuns: Number(row.cancelled_runs ?? 0),
    partCancelledRuns: Number(row.part_cancelled_runs ?? 0),
    drEligibleRuns: Number(row.dr_eligible_runs ?? 0),
  });

  const rawDuration =
    row.avg_duration_min != null ? Number(row.avg_duration_min) : null;
  const avgDurationMin =
    rawDuration != null && rawDuration > 0 ? rawDuration : null;
  const originName = displayStationName(originTiploc, row.origin_name);
  const destName = displayStationName(destTiploc, row.dest_name);
  const routeSlug = row.slug ? String(row.slug) : null;

  const leg: RandomRideLeg = {
    originCode,
    originName,
    destCode,
    destName,
    tocCode: op.code,
    operatorShortName: op.shortName,
    operatorAccentHex: op.accentHex,
    avgDurationMin,
    routeSlug,
  };

  return {
    id: `${originCode}-${destCode}-${op.code}-live-direct`,
    originCode,
    originName,
    originCrs,
    destCode,
    destName,
    destCrs,
    tocCode: op.code,
    operatorName: op.name,
    operatorShortName: op.shortName,
    operatorAccentHex: op.accentHex,
    delayRepayMin: op.delayRepayMin,
    ppmSector: op.ppmSector,
    routeSlug,
    avgDurationMin,
    ppmPct: evaluatedRuns >= 3 ? metrics.ppmPct : null,
    avgDelayMin: completedRuns >= 3 ? metrics.avgDelayMin : null,
    totalRuns,
    isLive: true,
    rideKind: "live-direct",
    changes: 0,
    viaNames: [],
    legs: [leg],
  };
}

function stitchLiveTwoLeg(
  legA: RandomRideCandidate,
  legB: RandomRideCandidate,
): RandomRideCandidate {
  const combinedDuration =
    legA.avgDurationMin != null && legB.avgDurationMin != null
      ? legA.avgDurationMin + legB.avgDurationMin + 12
      : null;

  const combinedRuns =
    legA.totalRuns > 0 && legB.totalRuns > 0
      ? Math.min(legA.totalRuns, legB.totalRuns)
      : Math.max(legA.totalRuns, legB.totalRuns);

  const operatorName =
    legA.tocCode === legB.tocCode
      ? legB.operatorName
      : `${legA.operatorShortName} + ${legB.operatorShortName}`;
  const operatorShortName =
    legA.tocCode === legB.tocCode
      ? legB.operatorShortName
      : `${legA.operatorShortName} / ${legB.operatorShortName}`;

  return {
    id: `${legA.originCode}-${legA.destCode}-${legB.destCode}-${legA.tocCode}-${legB.tocCode}-live-multi`,
    originCode: legA.originCode,
    originName: legA.originName,
    originCrs: legA.originCrs,
    destCode: legB.destCode,
    destName: legB.destName,
    destCrs: legB.destCrs,
    tocCode: legB.tocCode,
    operatorName,
    operatorShortName,
    operatorAccentHex: legB.operatorAccentHex,
    delayRepayMin: legB.delayRepayMin,
    ppmSector: legB.ppmSector,
    routeSlug: null,
    avgDurationMin: combinedDuration,
    ppmPct: legB.ppmPct ?? legA.ppmPct,
    avgDelayMin: null,
    totalRuns: combinedRuns,
    tagline: `Live connection via ${legA.destName}`,
    isLive: true,
    rideKind: "live-multi",
    changes: 1,
    viaNames: [legA.destName],
    legs: [
      {
        originCode: legA.originCode,
        originName: legA.originName,
        destCode: legA.destCode,
        destName: legA.destName,
        tocCode: legA.tocCode,
        operatorShortName: legA.operatorShortName,
        operatorAccentHex: legA.operatorAccentHex,
        avgDurationMin: legA.avgDurationMin,
        routeSlug: legA.routeSlug,
      },
      {
        originCode: legB.originCode,
        originName: legB.originName,
        destCode: legB.destCode,
        destName: legB.destName,
        tocCode: legB.tocCode,
        operatorShortName: legB.operatorShortName,
        operatorAccentHex: legB.operatorAccentHex,
        avgDurationMin: legB.avgDurationMin,
        routeSlug: legB.routeSlug,
      },
    ],
  };
}

export async function getRandomRidePool({
  mode = "any",
  fromQuery = null,
  duration = "all",
  sector = "all",
  toc = null,
  liveOnly = false,
  connections = "all",
}: {
  mode?: RandomRideMode;
  fromQuery?: string | null;
  duration?: DurationBucket;
  sector?: SectorFilter;
  toc?: string | null;
  liveOnly?: boolean;
  connections?: ConnectionFilter;
}): Promise<RandomRidePoolResponse> {
  const normalizedMode: RandomRideMode = mode === "from" ? "from" : "any";
  const resolvedOrigin =
    normalizedMode === "from" && fromQuery?.trim()
      ? resolveStationFromQuery(fromQuery.trim())
      : null;

  const originStation: StationOption | null = resolvedOrigin
    ? {
        code: resolvedOrigin.crs ?? resolvedOrigin.tiploc,
        name: resolvedOrigin.name,
        crs: resolvedOrigin.crs,
      }
    : null;

  if (normalizedMode === "from" && !resolvedOrigin) {
    return {
      mode: "from",
      originStation: null,
      source: "network",
      liveCount: 0,
      networkCount: 0,
      totalMatching: 0,
      candidates: [],
    };
  }

  const cutoff = getCutoffDateStr("30d");
  const today = getTodayUkDateStr();
  const originKey =
    normalizedMode === "from" && resolvedOrigin
      ? (resolvedOrigin.crs ?? resolvedOrigin.tiploc).toUpperCase()
      : "any";

  const liveCandidates = await cachedQuery(
    `random-ride:live:${normalizedMode}:${originKey}:${today}`,
    async (): Promise<RandomRideCandidate[]> => {
      const recentStopCutoff = offsetUkDateStr(-13);
      const excludedTocs = sqlExcludedTocs();
      const effectiveOriginCrs = effectiveStationCrsSql(
        sql`r.origin_tiploc`,
        sql`r.origin_crs`,
      );
      const effectiveDestCrs = effectiveStationCrsSql(
        sql`r.dest_tiploc`,
        sql`r.dest_crs`,
      );

      let result: RandomRideCandidate[] = [];

      try {
        if (normalizedMode === "any") {
      const res = await db.execute(sql`
        WITH route_totals AS (
          SELECT
            (ARRAY_AGG(r.slug ORDER BY SUM(d.total_runs) DESC))[1] AS slug,
            (ARRAY_AGG(r.origin_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS origin_tiploc,
            (ARRAY_AGG(r.dest_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS dest_tiploc,
            (ARRAY_AGG(r.origin_name ORDER BY SUM(d.total_runs) DESC))[1] AS origin_name,
            (ARRAY_AGG(r.dest_name ORDER BY SUM(d.total_runs) DESC))[1] AS dest_name,
            COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
            COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
            MAX(${effectiveOriginCrs}) AS origin_crs,
            MAX(${effectiveDestCrs}) AS dest_crs,
            (ARRAY_AGG(d.toc_code ORDER BY SUM(d.total_runs) DESC))[1] AS toc_code,
            SUM(d.total_runs)::int AS total_runs,
            SUM(d.evaluated_runs)::int AS evaluated_runs,
            SUM(d.completed_runs)::int AS completed_runs,
            SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
            SUM(d.ppm_runs)::int AS ppm_runs,
            SUM(d.total_delay_min)::int AS total_delay_min,
            SUM(d.cancelled_runs)::int AS cancelled_runs,
            SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
            COALESCE(
              ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
              ROUND(AVG(d.avg_scheduled_duration_min))::int
            ) AS avg_duration_min
          FROM daily_route_stats d
          INNER JOIN routes r ON r.id = d.route_id
          WHERE d.stat_date >= ${cutoff}
            AND d.stat_date <= ${today}
            AND d.toc_code NOT IN (${excludedTocs})
            AND NOT r.is_circular
            AND r.origin_tiploc <> r.dest_tiploc
          GROUP BY
            COALESCE(${effectiveOriginCrs}, r.origin_tiploc),
            COALESCE(${effectiveDestCrs}, r.dest_tiploc),
            d.toc_code
          HAVING SUM(d.total_runs) >= 2
        )
        SELECT DISTINCT ON (canon_origin, canon_dest) *
        FROM route_totals
        ORDER BY canon_origin, canon_dest, total_runs DESC
      `);

      const mapped = new Map<string, RandomRideCandidate>();
      for (const row of res.rows as Array<Record<string, unknown>>) {
        const candidate = toCandidateFromRouteRow(row);
        if (!candidate) continue;
        const pairKey = `${candidate.originCode}:${candidate.destCode}`;
        const existing = mapped.get(pairKey);
        if (!existing || candidate.totalRuns > existing.totalRuns) {
          mapped.set(pairKey, candidate);
        }
      }

      const directLive = Array.from(mapped.values())
        .sort((a, b) => {
          const ha =
            (a.id.charCodeAt(0) * 31 +
              a.id.charCodeAt(a.id.length - 1) * 17 +
              a.destCode.charCodeAt(0) * 13) %
            997;
          const hb =
            (b.id.charCodeAt(0) * 31 +
              b.id.charCodeAt(b.id.length - 1) * 17 +
              b.destCode.charCodeAt(0) * 13) %
            997;
          return ha - hb || b.totalRuns - a.totalRuns;
        })
        .slice(0, 400);

      // Dynamically stitch up to 60 1-change live routes sharing an interchange station
      const outboundByOrigin = new Map<string, RandomRideCandidate[]>();
      for (const r of directLive) {
        const arr = outboundByOrigin.get(r.originCode) ?? [];
        arr.push(r);
        outboundByOrigin.set(r.originCode, arr);
      }

      const multiLive: RandomRideCandidate[] = [];
      const multiSeen = new Set<string>(mapped.keys());
      for (const legA of directLive) {
        if (multiLive.length >= 60) break;
        const nextHops = outboundByOrigin.get(legA.destCode);
        if (!nextHops || nextHops.length === 0) continue;
        for (const legB of nextHops) {
          if (legB.destCode === legA.originCode) continue;
          const pairKey = `${legA.originCode}:${legB.destCode}`;
          if (multiSeen.has(pairKey)) continue;
          multiSeen.add(pairKey);
          multiLive.push(stitchLiveTwoLeg(legA, legB));
          if (multiLive.length >= 60) break;
        }
      }

      result = [...directLive, ...multiLive];
    } else if (resolvedOrigin) {
      const fromCode = resolvedOrigin.crs ?? resolvedOrigin.tiploc;
      const fromTiplocs = getTiplocsForStationCode(fromCode);
      const fromTiplocSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );

      const [routeRes, stopRes] = await Promise.all([
        db.execute(sql`
          SELECT
            (ARRAY_AGG(r.slug ORDER BY SUM(d.total_runs) DESC))[1] AS slug,
            (ARRAY_AGG(r.origin_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS origin_tiploc,
            (ARRAY_AGG(r.dest_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS dest_tiploc,
            (ARRAY_AGG(r.origin_name ORDER BY SUM(d.total_runs) DESC))[1] AS origin_name,
            (ARRAY_AGG(r.dest_name ORDER BY SUM(d.total_runs) DESC))[1] AS dest_name,
            MAX(${effectiveOriginCrs}) AS origin_crs,
            MAX(${effectiveDestCrs}) AS dest_crs,
            d.toc_code,
            SUM(d.total_runs)::int AS total_runs,
            SUM(d.evaluated_runs)::int AS evaluated_runs,
            SUM(d.completed_runs)::int AS completed_runs,
            SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
            SUM(d.ppm_runs)::int AS ppm_runs,
            SUM(d.total_delay_min)::int AS total_delay_min,
            SUM(d.cancelled_runs)::int AS cancelled_runs,
            SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
            COALESCE(
              ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
              ROUND(AVG(d.avg_scheduled_duration_min))::int
            ) AS avg_duration_min
          FROM daily_route_stats d
          INNER JOIN routes r ON r.id = d.route_id
          WHERE r.origin_tiploc IN (${fromTiplocSql})
            AND d.stat_date >= ${cutoff}
            AND d.stat_date <= ${today}
            AND d.toc_code NOT IN (${excludedTocs})
            AND NOT r.is_circular
            AND r.origin_tiploc <> r.dest_tiploc
          GROUP BY
            COALESCE(${effectiveDestCrs}, r.dest_tiploc),
            d.toc_code
          ORDER BY SUM(d.total_runs) DESC
          LIMIT 150
        `),
        db.execute(sql`
          SELECT
            s2.tiploc AS dest_tiploc,
            (ARRAY_AGG(sr.toc_code ORDER BY sr.service_date DESC))[1] AS toc_code,
            COUNT(DISTINCT sr.rid)::int AS total_runs,
            ROUND(
              AVG(
                EXTRACT(EPOCH FROM (
                  COALESCE(s2.scheduled_arr, s2.scheduled_dep) -
                  COALESCE(s1.scheduled_dep, s1.scheduled_arr)
                )) / 60.0
              ) FILTER (
                WHERE COALESCE(s2.scheduled_arr, s2.scheduled_dep) > COALESCE(s1.scheduled_dep, s1.scheduled_arr)
              )
            )::int AS avg_duration_min
          FROM service_stops s1
          INNER JOIN service_stops s2
            ON s2.rid = s1.rid
            AND s2.service_date = s1.service_date
            AND s2.stop_seq > s1.stop_seq
          INNER JOIN service_runs sr ON sr.rid = s1.rid
          WHERE s1.tiploc IN (${fromTiplocSql})
            AND s1.service_date >= ${recentStopCutoff}
            AND s1.service_date <= ${today}
            AND sr.toc_code NOT IN (${excludedTocs})
            AND NOT sr.is_cancelled
          GROUP BY s2.tiploc
          ORDER BY COUNT(DISTINCT sr.rid) DESC
          LIMIT 150
        `),
      ]);

      const directByDest = new Map<string, RandomRideCandidate>();

      for (const row of routeRes.rows as Array<Record<string, unknown>>) {
        const candidate = toCandidateFromRouteRow({
          ...row,
          origin_tiploc: resolvedOrigin.tiploc,
          origin_name: resolvedOrigin.name,
          origin_crs: resolvedOrigin.crs,
        });
        if (!candidate) continue;
        if (candidate.destCode.toUpperCase() === fromCode.toUpperCase()) {
          continue;
        }
        const existing = directByDest.get(candidate.destCode);
        if (!existing || candidate.totalRuns > existing.totalRuns) {
          directByDest.set(candidate.destCode, candidate);
        }
      }

      for (const row of stopRes.rows as Array<Record<string, unknown>>) {
        const destTiploc = String(row.dest_tiploc ?? "").trim();
        if (!destTiploc) continue;
        const destResolved = resolveStation(destTiploc);
        if (!destResolved.known) continue;
        if (!isValidPassengerStation(destTiploc, destResolved.crs)) continue;

        const destCode = destResolved.crs ?? destTiploc;
        if (destCode.toUpperCase() === fromCode.toUpperCase()) continue;

        const tocCode = String(row.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        const totalRuns = Number(row.total_runs ?? 0);
        const rawDur =
          row.avg_duration_min != null ? Number(row.avg_duration_min) : null;
        const avgDurationMin =
          rawDur != null && rawDur > 0 && rawDur <= 1440 ? rawDur : null;

        const existing = directByDest.get(destCode);
        if (!existing) {
          const leg: RandomRideLeg = {
            originCode: fromCode,
            originName: resolvedOrigin.name,
            destCode,
            destName: destResolved.name,
            tocCode: op.code,
            operatorShortName: op.shortName,
            operatorAccentHex: op.accentHex,
            avgDurationMin,
            routeSlug: null,
          };

          directByDest.set(destCode, {
            id: `${fromCode}-${destCode}-${op.code}-live-direct`,
            originCode: fromCode,
            originName: resolvedOrigin.name,
            originCrs: resolvedOrigin.crs,
            destCode,
            destName: destResolved.name,
            destCrs: destResolved.crs,
            tocCode: op.code,
            operatorName: op.name,
            operatorShortName: op.shortName,
            operatorAccentHex: op.accentHex,
            delayRepayMin: op.delayRepayMin,
            ppmSector: op.ppmSector,
            routeSlug: null,
            avgDurationMin,
            ppmPct: null,
            avgDelayMin: null,
            totalRuns,
            isLive: true,
            rideKind: "live-direct",
            changes: 0,
            viaNames: [],
            legs: [leg],
          });
        } else if (existing.avgDurationMin == null && avgDurationMin != null) {
          existing.avgDurationMin = avgDurationMin;
          if (existing.legs[0]) {
            existing.legs[0].avgDurationMin = avgDurationMin;
          }
        }
      }

      const directList = Array.from(directByDest.values());

      // Dynamic Live 1-Change Combination via top 10 direct destinations
      const multiByDest = new Map<string, RandomRideCandidate>();
      const topViaCandidates = [...directList]
        .filter((c) => Boolean(c.destCrs))
        .sort((a, b) => b.totalRuns - a.totalRuns)
        .slice(0, 10);

      if (topViaCandidates.length > 0) {
        const viaByTiploc = new Map<string, RandomRideCandidate>();
        const allViaTiplocs: string[] = [];
        for (const via of topViaCandidates) {
          const tpls = getTiplocsForStationCode(via.destCode);
          for (const tpl of tpls) {
            if (!viaByTiploc.has(tpl)) {
              viaByTiploc.set(tpl, via);
              allViaTiplocs.push(tpl);
            }
          }
        }

        if (allViaTiplocs.length > 0) {
          const viaTiplocSql = sql.join(
            allViaTiplocs.map((t) => sql`${t}`),
            sql`, `,
          );

          const onwardRes = await db.execute(sql`
            SELECT
              (ARRAY_AGG(r.slug ORDER BY SUM(d.total_runs) DESC))[1] AS slug,
              (ARRAY_AGG(r.origin_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS origin_tiploc,
              (ARRAY_AGG(r.dest_tiploc ORDER BY SUM(d.total_runs) DESC))[1] AS dest_tiploc,
              (ARRAY_AGG(r.origin_name ORDER BY SUM(d.total_runs) DESC))[1] AS origin_name,
              (ARRAY_AGG(r.dest_name ORDER BY SUM(d.total_runs) DESC))[1] AS dest_name,
              MAX(${effectiveOriginCrs}) AS origin_crs,
              MAX(${effectiveDestCrs}) AS dest_crs,
              d.toc_code,
              SUM(d.total_runs)::int AS total_runs,
              SUM(d.evaluated_runs)::int AS evaluated_runs,
              SUM(d.completed_runs)::int AS completed_runs,
              SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
              SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
              SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
              SUM(d.ppm_runs)::int AS ppm_runs,
              SUM(d.total_delay_min)::int AS total_delay_min,
              SUM(d.cancelled_runs)::int AS cancelled_runs,
              SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
              SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
              COALESCE(
                ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
                ROUND(AVG(d.avg_scheduled_duration_min))::int
              ) AS avg_duration_min
            FROM daily_route_stats d
            INNER JOIN routes r ON r.id = d.route_id
            WHERE r.origin_tiploc IN (${viaTiplocSql})
              AND d.stat_date >= ${cutoff}
              AND d.stat_date <= ${today}
              AND d.toc_code NOT IN (${excludedTocs})
              AND NOT r.is_circular
              AND r.origin_tiploc <> r.dest_tiploc
            GROUP BY
              r.origin_tiploc,
              COALESCE(${effectiveDestCrs}, r.dest_tiploc),
              d.toc_code
            HAVING SUM(d.total_runs) >= 2
            ORDER BY SUM(d.total_runs) DESC
            LIMIT 250
          `);

          for (const row of onwardRes.rows as Array<Record<string, unknown>>) {
            const legB = toCandidateFromRouteRow(row);
            if (!legB) continue;
            if (legB.destCode.toUpperCase() === fromCode.toUpperCase()) continue;
            if (directByDest.has(legB.destCode)) continue;

            const viaOriginTpl = String(row.origin_tiploc ?? "").trim().toUpperCase();
            const legA =
              viaByTiploc.get(viaOriginTpl) ??
              topViaCandidates.find((v) => v.destCode === legB.originCode);
            if (!legA || legA.destCode === legB.destCode) continue;

            const stitched = stitchLiveTwoLeg(legA, legB);
            const existing = multiByDest.get(stitched.destCode);
            if (!existing || stitched.totalRuns > existing.totalRuns) {
              multiByDest.set(stitched.destCode, stitched);
            }
          }
        }
      }

      result = [...directList, ...Array.from(multiByDest.values())];
    }
  } catch {
    result = [];
  }
  return result;
    },
    { ttlSec: 120, swrSec: 300 },
  );

  const liveFiltered = filterRideCandidates(liveCandidates, {
    duration,
    sector,
    toc,
    liveOnly: true,
    connections,
  });

  if (liveOnly) {
    return {
      mode: normalizedMode,
      originStation,
      source: "live",
      liveCount: liveFiltered.length,
      networkCount: 0,
      totalMatching: liveFiltered.length,
      candidates: liveFiltered.slice(0, 180),
    };
  }

  const excludeDestCodes = new Set<string>();
  const excludePairKeys = new Set<string>();
  for (const item of liveFiltered) {
    if (normalizedMode === "from") {
      excludeDestCodes.add(item.destCode);
    } else {
      excludePairKeys.add(`${item.originCode}:${item.destCode}`);
    }
  }

  const networkCandidates = buildDynamicNetworkRides({
    mode: normalizedMode,
    originStation,
    excludeDestCodes,
    excludePairKeys,
    duration,
    sector,
    toc,
    connections,
    maxResults: Math.max(80, 180 - liveFiltered.length),
  });

  const combined = [...liveFiltered, ...networkCandidates].slice(0, 180);
  const liveCount = combined.filter((c) => c.isLive).length;
  const networkCount = combined.length - liveCount;
  const source: RandomRidePoolResponse["source"] =
    liveCount > 0 && networkCount > 0
      ? "mixed"
      : liveCount > 0
        ? "live"
        : "network";

  return {
    mode: normalizedMode,
    originStation,
    source,
    liveCount,
    networkCount,
    totalMatching: liveFiltered.length + networkCandidates.length,
    candidates: combined,
  };
}
