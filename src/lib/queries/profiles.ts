import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { consistAllocations, routes, serviceRuns, serviceStops } from "@/db/schema";
import { resolveOperator, type RailOperator } from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationByCode,
} from "@/lib/rail/stations";
import { trainClassToSlug } from "@/lib/format";
import {
  getCutoffDateStr,
  type ReasonBreakdownRow,
  type RouteLeaderboardRow,
  type TimeWindow,
} from "./leaderboards";

export interface RouteProfileData {
  route: {
    id: number;
    slug: string;
    originTiploc: string;
    destTiploc: string;
    originName: string;
    destName: string;
    originCrs: string | null;
    destCrs: string | null;
  };
  reverseRouteSlug: string | null;
  primaryOperator: RailOperator;
  summary: {
    totalRuns: number;
    onTime3mPct: number;
    onTime5mPct: number;
    avgDelayMin: number;
    maxDelayMin: number;
    cancelledRuns: number;
    cancelRatePct: number;
    dr15Runs: number;
    dr30Runs: number;
    dr60Runs: number;
    drEligibleRuns: number;
    delayRepayRatePct: number;
    avgDurationMin: number | null;
    avgCarriages: number | null;
    avgSeats: number | null;
    commonClasses: string[];
  };
  topReasons: ReasonBreakdownRow[];
  recentRuns: Array<{
    rid: string;
    uid: string;
    headcode: string | null;
    serviceDate: string;
    tocCode: string;
    operatorShortName: string;
    scheduledDeparture: string | null;
    scheduledArrival: string | null;
    actualArrival: string | null;
    scheduledDurationMin: number | null;
    actualDurationMin: number | null;
    delayMin: number | null;
    isCancelled: boolean;
    isPartCancelled: boolean;
    reasonText: string | null;
    delayRepayTier: string;
    delayRepayEligible: boolean;
    carriageCount: number | null;
    totalSeats: number | null;
    trainClass: string | null;
    liveLoadingPct: number | null;
    status: string;
  }>;
}

export async function getRouteProfile(
  slug: string,
  window: TimeWindow,
): Promise<RouteProfileData | null> {
  try {
    let routeRows = await db
      .select()
      .from(routes)
      .where(eq(routes.slug, slug))
      .limit(1);
    if (!routeRows[0]) {
      routeRows = await db
        .select()
        .from(routes)
        .where(
          sql`LOWER(${routes.originTiploc}) || '-to-' || LOWER(${routes.destTiploc}) = ${slug.toLowerCase()}`,
        )
        .limit(1);
    }
    const route = routeRows[0];
    if (!route) return null;

    const cutoff = getCutoffDateStr(window);

    const [aggRes, classRes, runsRes, reverseRes, reasonRes] = await Promise.all([
      db.execute(sql`
        SELECT
          MAX(toc_code) AS toc_code,
          COALESCE(SUM(total_runs), 0)::int AS total_runs,
          COALESCE(SUM(on_time_3m_runs), 0)::int AS on_time_3m_runs,
          COALESCE(SUM(on_time_5m_runs), 0)::int AS on_time_5m_runs,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(MAX(max_delay_min), 0)::int AS max_delay_min,
          COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
          COALESCE(SUM(dr15_runs), 0)::int AS dr15_runs,
          COALESCE(SUM(dr30_runs), 0)::int AS dr30_runs,
          COALESCE(SUM(dr60_runs), 0)::int AS dr60_runs,
          COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
          ROUND(AVG(avg_duration_min))::int AS avg_duration_min,
          ROUND(AVG(avg_carriages))::int AS avg_carriages,
          ROUND(AVG(avg_seats))::int AS avg_seats
        FROM daily_route_stats
        WHERE route_id = ${route.id}
          AND stat_date >= ${cutoff}
      `),
      db.execute(sql`
        SELECT train_class, COUNT(*)::int AS cnt
        FROM service_runs
        WHERE route_id = ${route.id}
          AND service_date >= ${cutoff}
          AND train_class IS NOT NULL
        GROUP BY train_class
        ORDER BY cnt DESC
        LIMIT 5
      `),
      db
        .select()
        .from(serviceRuns)
        .where(eq(serviceRuns.routeId, route.id))
        .orderBy(desc(serviceRuns.serviceDate), desc(serviceRuns.scheduledDeparture))
        .limit(60),
      db
        .select({ slug: routes.slug })
        .from(routes)
        .where(
          and(
            eq(routes.originTiploc, route.destTiploc),
            eq(routes.destTiploc, route.originTiploc),
          ),
        )
        .limit(1),
      db.execute(sql`
        SELECT
          COALESCE(late_reason_code, cancel_reason_code) AS code,
          CASE WHEN is_cancelled THEN 'cancel' ELSE 'late' END AS kind,
          COUNT(*)::int AS cnt
        FROM service_runs
        WHERE route_id = ${route.id}
          AND service_date >= ${cutoff}
          AND COALESCE(late_reason_code, cancel_reason_code) IS NOT NULL
        GROUP BY COALESCE(late_reason_code, cancel_reason_code), CASE WHEN is_cancelled THEN 'cancel' ELSE 'late' END
        ORDER BY cnt DESC
        LIMIT 5
      `),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const tocCode = String(
      agg?.toc_code ?? runsRes[0]?.tocCode ?? "UNK",
    );
    const totalRuns = Number(agg?.total_runs ?? runsRes.length);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);
    const drEligibleRuns = Number(agg?.dr_eligible_runs ?? 0);

    const reasonRows = (
      reasonRes.rows as Array<{
        code: number;
        kind: "cancel" | "late";
        cnt: number;
      }>
    )
      .map((r) => {
        const description = resolveReason(Number(r.code));
        return description
          ? {
              code: Number(r.code),
              description,
              kind: r.kind,
              occurrences: Number(r.cnt),
            }
          : null;
      })
      .filter(
        (
          r,
        ): r is {
          code: number;
          description: string;
          kind: "cancel" | "late";
          occurrences: number;
        } => r !== null,
      );
    const reasonTotal =
      reasonRows.reduce((acc, r) => acc + r.occurrences, 0) || 1;
    const originResolved = resolveStation(route.originTiploc);
    const destResolved = resolveStation(route.destTiploc);

    return {
      route: {
        id: route.id,
        slug: route.slug,
        originTiploc: route.originTiploc,
        destTiploc: route.destTiploc,
        originName: displayStationName(route.originTiploc, route.originName),
        destName: displayStationName(route.destTiploc, route.destName),
        originCrs: originResolved.crs ?? route.originCrs,
        destCrs: destResolved.crs ?? route.destCrs,
      },
      reverseRouteSlug: reverseRes[0]?.slug ?? null,
      primaryOperator: resolveOperator(tocCode),
      summary: {
        totalRuns,
        onTime3mPct:
          totalRuns > 0
            ? Number(
                ((Number(agg?.on_time_3m_runs ?? 0) / totalRuns) * 100).toFixed(
                  1,
                ),
              )
            : 0,
        onTime5mPct:
          totalRuns > 0
            ? Number(
                ((Number(agg?.on_time_5m_runs ?? 0) / totalRuns) * 100).toFixed(
                  1,
                ),
              )
            : 0,
        avgDelayMin:
          totalRuns > 0
            ? Number((Number(agg?.total_delay_min ?? 0) / nonCancelled).toFixed(1))
            : 0,
        maxDelayMin: Number(agg?.max_delay_min ?? 0),
        cancelledRuns,
        cancelRatePct:
          totalRuns > 0
            ? Number(((cancelledRuns / totalRuns) * 100).toFixed(1))
            : 0,
        dr15Runs: Number(agg?.dr15_runs ?? 0),
        dr30Runs: Number(agg?.dr30_runs ?? 0),
        dr60Runs: Number(agg?.dr60_runs ?? 0),
        drEligibleRuns,
        delayRepayRatePct:
          totalRuns > 0
            ? Number(((drEligibleRuns / totalRuns) * 100).toFixed(1))
            : 0,
        avgDurationMin:
          agg?.avg_duration_min != null ? Number(agg.avg_duration_min) : null,
        avgCarriages:
          agg?.avg_carriages != null ? Number(agg.avg_carriages) : null,
        avgSeats: agg?.avg_seats != null ? Number(agg.avg_seats) : null,
        commonClasses: (classRes.rows as Array<{ train_class: string }>).map(
          (r) => r.train_class,
        ),
      },
      topReasons: reasonRows.map((r) => ({
        code: r.code,
        description: r.description,
        kind: r.kind,
        occurrences: r.occurrences,
        sharePct: Number(((r.occurrences / reasonTotal) * 100).toFixed(1)),
      })),
      recentRuns: runsRes.map((run) => {
        const op = resolveOperator(run.tocCode);
        return {
          rid: run.rid,
          uid: run.uid,
          headcode: run.headcode,
          serviceDate: run.serviceDate,
          tocCode: run.tocCode,
          operatorShortName: op.shortName,
          scheduledDeparture: run.scheduledDeparture?.toISOString() ?? null,
          scheduledArrival: run.scheduledArrival?.toISOString() ?? null,
          actualArrival: run.actualArrival?.toISOString() ?? null,
          scheduledDurationMin: run.scheduledDurationMin,
          actualDurationMin: run.actualDurationMin,
          delayMin: run.delayMin,
          isCancelled: run.isCancelled,
          isPartCancelled: run.isPartCancelled,
          reasonText: resolveReason(
            run.isCancelled ? run.cancelReasonCode : run.lateReasonCode,
          ),
          delayRepayTier: run.delayRepayTier,
          delayRepayEligible: run.delayRepayEligible,
          carriageCount: run.carriageCount,
          totalSeats: run.totalSeats,
          trainClass: run.trainClass,
          liveLoadingPct: run.liveLoadingPct,
          status: run.status,
        };
      }),
    };
  } catch {
    return null;
  }
}
export interface TrainProfileData {
  lookupKind: "rid" | "uid";
  rid: string | null;
  uid: string;
  headcode: string | null;
  operator: RailOperator;
  routeSlug: string | null;
  originName: string;
  destName: string;
  originTiploc: string;
  destTiploc: string;
  originCrs: string | null;
  destCrs: string | null;
  latestRun: {
    rid: string;
    serviceDate: string;
    scheduledDeparture: string | null;
    scheduledArrival: string | null;
    actualDeparture: string | null;
    actualArrival: string | null;
    scheduledDurationMin: number | null;
    actualDurationMin: number | null;
    delayMin: number | null;
    isCancelled: boolean;
    reasonText: string | null;
    reasonCode: number | null;
    delayRepayTier: string;
    delayRepayEligible: boolean;
    carriageCount: number | null;
    totalSeats: number | null;
    totalLengthMm: number | null;
    totalWeightTonnes: number | null;
    maxSpeedMph: number | null;
    coreId: string | null;
    fleetId: string | null;
    trainClass: string | null;
    unitNumbers: string[];
    defectCount: number;
    liveLoadingPct: number | null;
    liveLoadingCoaches: Array<{ coachNumber: string; loadingPct: number }>;
    status: string;
  };
  stops: Array<{
    stopSeq: number;
    tiploc: string;
    stationName: string;
    crs: string | null;
    stopType: string;
    scheduledArr: string | null;
    scheduledDep: string | null;
    actualArr: string | null;
    actualDep: string | null;
    delayArrMin: number | null;
    delayDepMin: number | null;
    platform: string | null;
    isCancelled: boolean;
    loadingPct: number | null;
  }>;
  consistDefects: Array<{
    code: string | null;
    description: string | null;
    status: string | null;
  }>;
  history: Array<{
    rid: string;
    serviceDate: string;
    delayMin: number | null;
    isCancelled: boolean;
    delayRepayTier: string;
    delayRepayEligible: boolean;
    carriageCount: number | null;
    trainClass: string | null;
    status: string;
  }>;
  historySummary: {
    totalRuns: number;
    onTime3mPct: number;
    avgDelayMin: number;
    cancelledRuns: number;
  };
}

export async function getTrainProfile(
  id: string,
): Promise<TrainProfileData | null> {
  try {
    const cleanId = decodeURIComponent(id).trim();
    const byRid = await db
      .select()
      .from(serviceRuns)
      .where(eq(serviceRuns.rid, cleanId))
      .limit(1);

    let lookupKind: "rid" | "uid" = "rid";
    let targetRun = byRid[0];

    if (!targetRun) {
      lookupKind = "uid";
      const byUid = await db
        .select()
        .from(serviceRuns)
        .where(eq(serviceRuns.uid, cleanId))
        .orderBy(desc(serviceRuns.serviceDate))
        .limit(1);
      targetRun = byUid[0];
    }

    if (!targetRun) return null;

    const [routeRows, stopRows, consistRows, historyRows] = await Promise.all([
      targetRun.routeId
        ? db
            .select()
            .from(routes)
            .where(eq(routes.id, targetRun.routeId))
            .limit(1)
        : Promise.resolve([]),
      db
        .select()
        .from(serviceStops)
        .where(eq(serviceStops.rid, targetRun.rid))
        .orderBy(serviceStops.stopSeq),
      db
        .select()
        .from(consistAllocations)
        .where(eq(consistAllocations.rid, targetRun.rid))
        .limit(1),
      db
        .select()
        .from(serviceRuns)
        .where(eq(serviceRuns.uid, targetRun.uid))
        .orderBy(desc(serviceRuns.serviceDate))
        .limit(30),
    ]);

    const route = routeRows[0];
    const origin = resolveStation(targetRun.originTiploc);
    const dest = resolveStation(targetRun.destTiploc);
    const totalHistory = historyRows.length;
    const onTimeCount = historyRows.filter(
      (r) => !r.isCancelled && r.delayMin != null && r.delayMin <= 3,
    ).length;
    const cancelledCount = historyRows.filter((r) => r.isCancelled).length;
    const delaySum = historyRows.reduce(
      (acc, r) => acc + (!r.isCancelled && r.delayMin ? Math.max(0, r.delayMin) : 0),
      0,
    );

    const consist = consistRows[0];
    const reasonCode = targetRun.isCancelled
      ? targetRun.cancelReasonCode
      : targetRun.lateReasonCode;

    return {
      lookupKind,
      rid: lookupKind === "rid" ? targetRun.rid : null,
      uid: targetRun.uid,
      headcode: targetRun.headcode,
      operator: resolveOperator(targetRun.tocCode),
      routeSlug: route?.slug ?? null,
      originName: displayStationName(targetRun.originTiploc, route?.originName),
      destName: displayStationName(targetRun.destTiploc, route?.destName),
      originTiploc: targetRun.originTiploc,
      destTiploc: targetRun.destTiploc,
      originCrs: origin.crs ?? route?.originCrs ?? null,
      destCrs: dest.crs ?? route?.destCrs ?? null,
      latestRun: {
        rid: targetRun.rid,
        serviceDate: targetRun.serviceDate,
        scheduledDeparture: targetRun.scheduledDeparture?.toISOString() ?? null,
        scheduledArrival: targetRun.scheduledArrival?.toISOString() ?? null,
        actualDeparture: targetRun.actualDeparture?.toISOString() ?? null,
        actualArrival: targetRun.actualArrival?.toISOString() ?? null,
        scheduledDurationMin: targetRun.scheduledDurationMin,
        actualDurationMin: targetRun.actualDurationMin,
        delayMin: targetRun.delayMin,
        isCancelled: targetRun.isCancelled,
        reasonText: resolveReason(reasonCode),
        reasonCode,
        delayRepayTier: targetRun.delayRepayTier,
        delayRepayEligible: targetRun.delayRepayEligible,
        carriageCount: targetRun.carriageCount,
        totalSeats: targetRun.totalSeats,
        totalLengthMm: targetRun.totalLengthMm,
        totalWeightTonnes: consist?.totalWeightTonnes ?? null,
        maxSpeedMph: consist?.maxSpeedMph ?? null,
        coreId: consist?.coreId ?? null,
        fleetId: targetRun.fleetId,
        trainClass: targetRun.trainClass,
        unitNumbers: targetRun.unitNumbers ?? [],
        defectCount: targetRun.defectCount,
        liveLoadingPct: targetRun.liveLoadingPct,
        liveLoadingCoaches: targetRun.liveLoadingCoaches ?? [],
        status: targetRun.status,
      },
      stops: stopRows.map((s) => {
        const st = resolveStation(s.tiploc);
        return {
          stopSeq: s.stopSeq,
          tiploc: s.tiploc,
          stationName: st.name,
          crs: st.crs,
          stopType: s.stopType,
          scheduledArr: s.scheduledArr?.toISOString() ?? null,
          scheduledDep: s.scheduledDep?.toISOString() ?? null,
          actualArr: s.actualArr?.toISOString() ?? null,
          actualDep: s.actualDep?.toISOString() ?? null,
          delayArrMin: s.delayArrMin,
          delayDepMin: s.delayDepMin,
          platform: s.platform,
          isCancelled: s.isCancelled,
          loadingPct: s.loadingPct,
        };
      }),
      consistDefects: consistRows[0]?.defectsJson ?? [],
      history: historyRows.map((h) => ({
        rid: h.rid,
        serviceDate: h.serviceDate,
        delayMin: h.delayMin,
        isCancelled: h.isCancelled,
        delayRepayTier: h.delayRepayTier,
        delayRepayEligible: h.delayRepayEligible,
        carriageCount: h.carriageCount,
        trainClass: h.trainClass,
        status: h.status,
      })),
      historySummary: {
        totalRuns: totalHistory,
        onTime3mPct:
          totalHistory > 0
            ? Number(((onTimeCount / totalHistory) * 100).toFixed(1))
            : 0,
        avgDelayMin:
          totalHistory > 0
            ? Number(
                (delaySum / Math.max(totalHistory - cancelledCount, 1)).toFixed(
                  1,
                ),
              )
            : 0,
        cancelledRuns: cancelledCount,
      },
    };
  } catch {
    return null;
  }
}
export interface OperatorProfileData {
  operator: RailOperator;
  summary: {
    totalRuns: number;
    onTime3mPct: number;
    onTime5mPct: number;
    avgDelayMin: number;
    maxDelayMin: number;
    cancelledRuns: number;
    cancelRatePct: number;
    dr15Runs: number;
    dr30Runs: number;
    dr60Runs: number;
    drEligibleRuns: number;
    loadingReportedRuns: number;
    avgLoadingPct: number | null;
  };
  topDelayedRoutes: RouteLeaderboardRow[];
  topPunctualRoutes: RouteLeaderboardRow[];
  reasons: ReasonBreakdownRow[];
}

export async function getOperatorProfile(
  toc: string,
  window: TimeWindow,
): Promise<OperatorProfileData | null> {
  const code = toc.trim().toUpperCase();
  const operator = resolveOperator(code);
  const cutoff = getCutoffDateStr(window);

  try {
    const [aggRes, delayedRes, punctualRes, reasonsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          COALESCE(SUM(total_runs), 0)::int AS total_runs,
          COALESCE(SUM(on_time_3m_runs), 0)::int AS on_time_3m_runs,
          COALESCE(SUM(on_time_5m_runs), 0)::int AS on_time_5m_runs,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(MAX(max_delay_min), 0)::int AS max_delay_min,
          COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
          COALESCE(SUM(dr15_runs), 0)::int AS dr15_runs,
          COALESCE(SUM(dr30_runs), 0)::int AS dr30_runs,
          COALESCE(SUM(dr60_runs), 0)::int AS dr60_runs,
          COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
          COALESCE(SUM(loading_reported_runs), 0)::int AS loading_reported_runs,
          ROUND(AVG(avg_loading_pct))::int AS avg_loading_pct
        FROM daily_operator_stats
        WHERE toc_code = ${code}
          AND stat_date >= ${cutoff}
      `),
      db.execute(sql`
        SELECT
          r.id AS route_id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
          ${code} AS toc_code,
          SUM(d.total_runs)::int AS total_runs,
          SUM(d.delayed_runs)::int AS delayed_runs,
          SUM(d.total_delay_min)::int AS total_delay_min,
          MAX(d.max_delay_min)::int AS max_delay_min,
          SUM(d.cancelled_runs)::int AS cancelled_runs,
          SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
          SUM(d.dr15_runs)::int AS dr15_runs,
          SUM(d.dr30_runs)::int AS dr30_runs,
          SUM(d.dr60_runs)::int AS dr60_runs,
          SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
          ROUND(AVG(d.avg_duration_min))::int AS avg_duration_min,
          ROUND(AVG(d.avg_carriages))::int AS avg_carriages,
          ROUND(AVG(d.avg_seats))::int AS avg_seats
        FROM daily_route_stats d
        INNER JOIN routes r ON r.id = d.route_id
        WHERE d.toc_code = ${code} AND d.stat_date >= ${cutoff}
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
        ORDER BY SUM(d.delayed_runs) DESC, SUM(d.total_delay_min) DESC
        LIMIT 15
      `),
      db.execute(sql`
        SELECT
          r.id AS route_id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
          ${code} AS toc_code,
          SUM(d.total_runs)::int AS total_runs,
          SUM(d.delayed_runs)::int AS delayed_runs,
          SUM(d.total_delay_min)::int AS total_delay_min,
          MAX(d.max_delay_min)::int AS max_delay_min,
          SUM(d.cancelled_runs)::int AS cancelled_runs,
          SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
          SUM(d.dr15_runs)::int AS dr15_runs,
          SUM(d.dr30_runs)::int AS dr30_runs,
          SUM(d.dr60_runs)::int AS dr60_runs,
          SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
          ROUND(AVG(d.avg_duration_min))::int AS avg_duration_min,
          ROUND(AVG(d.avg_carriages))::int AS avg_carriages,
          ROUND(AVG(d.avg_seats))::int AS avg_seats
        FROM daily_route_stats d
        INNER JOIN routes r ON r.id = d.route_id
        WHERE d.toc_code = ${code} AND d.stat_date >= ${cutoff}
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
        ORDER BY (SUM(d.on_time_3m_runs)::float / GREATEST(SUM(d.total_runs), 1)) DESC
        LIMIT 15
      `),
      db.execute(sql`
        SELECT
          COALESCE(late_reason_code, cancel_reason_code) AS code,
          CASE WHEN is_cancelled THEN 'cancel' ELSE 'late' END AS kind,
          COUNT(*)::int AS cnt
        FROM service_runs
        WHERE toc_code = ${code}
          AND service_date >= ${cutoff}
          AND COALESCE(late_reason_code, cancel_reason_code) IS NOT NULL
        GROUP BY COALESCE(late_reason_code, cancel_reason_code), CASE WHEN is_cancelled THEN 'cancel' ELSE 'late' END
        ORDER BY cnt DESC
        LIMIT 10
      `),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const totalRuns = Number(agg?.total_runs ?? 0);
    if (totalRuns === 0 && operator.name.startsWith("Operator ")) {
      return null;
    }
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);

    const mapRoute = (row: Record<string, unknown>): RouteLeaderboardRow => {
      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      const origin = resolveStation(originTiploc);
      const dest = resolveStation(destTiploc);
      const tr = Number(row.total_runs ?? 0);
      const cr = Number(row.cancelled_runs ?? 0);
      const nc = Math.max(tr - cr, 1);
      const td = Number(row.total_delay_min ?? 0);
      return {
        routeId: Number(row.route_id),
        slug: String(row.slug),
        originName: displayStationName(originTiploc, row.origin_name),
        destName: displayStationName(destTiploc, row.dest_name),
        originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
        destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
        tocCode: code,
        operatorName: operator.name,
        operatorShortName: operator.shortName,
        delayRepayThresholdMin: operator.delayRepayMin,
        totalRuns: tr,
        delayedRuns: Number(row.delayed_runs ?? 0),
        totalDelayMin: td,
        avgDelayMin: Number((td / nc).toFixed(1)),
        maxDelayMin: Number(row.max_delay_min ?? 0),
        cancelledRuns: cr,
        cancelRatePct: Number(((cr / Math.max(tr, 1)) * 100).toFixed(1)),
        onTime3mPct: Number(((Number(row.on_time_3m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1)),
        onTime5mPct: Number(((Number(row.on_time_5m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1)),
        dr15Runs: Number(row.dr15_runs ?? 0),
        dr30Runs: Number(row.dr30_runs ?? 0),
        dr60Runs: Number(row.dr60_runs ?? 0),
        drEligibleRuns: Number(row.dr_eligible_runs ?? 0),
        avgDurationMin: row.avg_duration_min != null ? Number(row.avg_duration_min) : null,
        avgCarriages: row.avg_carriages != null ? Number(row.avg_carriages) : null,
        avgSeats: row.avg_seats != null ? Number(row.avg_seats) : null,
      };
    };

    const reasonRows = (
      reasonsRes.rows as Array<{
        code: number;
        kind: "cancel" | "late";
        cnt: number;
      }>
    )
      .map((r) => {
        const description = resolveReason(Number(r.code));
        return description
          ? {
              code: Number(r.code),
              description,
              kind: r.kind,
              occurrences: Number(r.cnt),
            }
          : null;
      })
      .filter(
        (
          r,
        ): r is {
          code: number;
          description: string;
          kind: "cancel" | "late";
          occurrences: number;
        } => r !== null,
      );
    const reasonTotal =
      reasonRows.reduce((a, r) => a + r.occurrences, 0) || 1;

    return {
      operator,
      summary: {
        totalRuns,
        onTime3mPct:
          totalRuns > 0
            ? Number(((Number(agg?.on_time_3m_runs ?? 0) / totalRuns) * 100).toFixed(1))
            : 0,
        onTime5mPct:
          totalRuns > 0
            ? Number(((Number(agg?.on_time_5m_runs ?? 0) / totalRuns) * 100).toFixed(1))
            : 0,
        avgDelayMin:
          totalRuns > 0
            ? Number((Number(agg?.total_delay_min ?? 0) / nonCancelled).toFixed(1))
            : 0,
        maxDelayMin: Number(agg?.max_delay_min ?? 0),
        cancelledRuns,
        cancelRatePct:
          totalRuns > 0 ? Number(((cancelledRuns / totalRuns) * 100).toFixed(1)) : 0,
        dr15Runs: Number(agg?.dr15_runs ?? 0),
        dr30Runs: Number(agg?.dr30_runs ?? 0),
        dr60Runs: Number(agg?.dr60_runs ?? 0),
        drEligibleRuns: Number(agg?.dr_eligible_runs ?? 0),
        loadingReportedRuns: Number(agg?.loading_reported_runs ?? 0),
        avgLoadingPct:
          agg?.avg_loading_pct != null ? Number(agg.avg_loading_pct) : null,
      },
      topDelayedRoutes: (delayedRes.rows as Array<Record<string, unknown>>).map(mapRoute),
      topPunctualRoutes: (punctualRes.rows as Array<Record<string, unknown>>).map(mapRoute),
      reasons: reasonRows.map((r) => ({
        code: r.code,
        description: r.description,
        kind: r.kind,
        occurrences: r.occurrences,
        sharePct: Number(((r.occurrences / reasonTotal) * 100).toFixed(1)),
      })),
    };
  } catch {
    return null;
  }
}

export interface StationProfileData {
  station: {
    code: string;
    tiploc: string;
    tiplocs: string[];
    name: string;
    crs: string | null;
  };
  summary: {
    totalCalls: number;
    avgCallsPerDay: number;
    originCount: number;
    destCount: number;
    avgDelayMin: number;
    cancelledCalls: number;
    cancelRatePct: number;
  };
  routes: RouteLeaderboardRow[];
  recentCalls: Array<{
    rid: string;
    uid: string;
    headcode: string | null;
    serviceDate: string;
    tocCode: string;
    operatorShortName: string;
    routeSlug: string | null;
    originName: string;
    destName: string;
    stopType: string;
    platform: string | null;
    scheduledTime: string | null;
    actualTime: string | null;
    delayMin: number | null;
    isCancelled: boolean;
    trainClass: string | null;
  }>;
}

export async function getStationProfile(
  rawCode: string,
  window: TimeWindow,
): Promise<StationProfileData | null> {
  const resolved = resolveStationByCode(rawCode);
  if (!resolved) return null;

  const tiplocs = getTiplocsForStationCode(rawCode);
  const cutoff = getCutoffDateStr(window);

  try {
    const [statRes, routesRes, callsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          MAX(station_name) AS station_name,
          MAX(crs) AS crs,
          COALESCE(SUM(total_calls), 0)::int AS total_calls,
          COALESCE(SUM(origin_count), 0)::int AS origin_count,
          COALESCE(SUM(dest_count), 0)::int AS dest_count,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(SUM(cancelled_calls), 0)::int AS cancelled_calls,
          COUNT(DISTINCT stat_date)::int AS active_days
        FROM daily_station_stats
        WHERE tiploc IN (${sql.join(tiplocs.map((t) => sql`${t}`), sql`, `)})
          AND stat_date >= ${cutoff}
      `),
      db.execute(sql`
        SELECT
          r.id AS route_id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
          MAX(d.toc_code) AS toc_code,
          SUM(d.total_runs)::int AS total_runs,
          SUM(d.delayed_runs)::int AS delayed_runs,
          SUM(d.total_delay_min)::int AS total_delay_min,
          MAX(d.max_delay_min)::int AS max_delay_min,
          SUM(d.cancelled_runs)::int AS cancelled_runs,
          SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
          SUM(d.dr15_runs)::int AS dr15_runs,
          SUM(d.dr30_runs)::int AS dr30_runs,
          SUM(d.dr60_runs)::int AS dr60_runs,
          SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
          ROUND(AVG(d.avg_duration_min))::int AS avg_duration_min,
          ROUND(AVG(d.avg_carriages))::int AS avg_carriages,
          ROUND(AVG(d.avg_seats))::int AS avg_seats
        FROM daily_route_stats d
        INNER JOIN routes r ON r.id = d.route_id
        WHERE (
          r.origin_tiploc IN (${sql.join(tiplocs.map((t) => sql`${t}`), sql`, `)})
          OR r.dest_tiploc IN (${sql.join(tiplocs.map((t) => sql`${t}`), sql`, `)})
        )
          AND d.stat_date >= ${cutoff}
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
        ORDER BY SUM(d.total_runs) DESC
        LIMIT 25
      `),
      db.execute(sql`
        SELECT
          st.rid,
          st.stop_type,
          st.platform,
          st.scheduled_arr,
          st.scheduled_dep,
          st.actual_arr,
          st.actual_dep,
          st.delay_arr_min,
          st.delay_dep_min,
          st.is_cancelled,
          sr.uid,
          sr.headcode,
          sr.service_date,
          sr.toc_code,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.train_class,
          r.slug AS route_slug,
          r.origin_name,
          r.dest_name
        FROM service_stops st
        INNER JOIN service_runs sr ON sr.rid = st.rid
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE st.tiploc IN (${sql.join(tiplocs.map((t) => sql`${t}`), sql`, `)})
        ORDER BY st.service_date DESC, COALESCE(st.scheduled_dep, st.scheduled_arr) DESC NULLS LAST
        LIMIT 25
      `),
    ]);

    const agg = statRes.rows[0] as Record<string, unknown> | undefined;
    const totalCalls = Number(agg?.total_calls ?? 0);
    if (!resolved.known && totalCalls === 0 && callsRes.rows.length === 0) {
      return null;
    }

    const activeDays = Math.max(Number(agg?.active_days ?? 1), 1);
    const cancelledCalls = Number(agg?.cancelled_calls ?? 0);

    const routesList: RouteLeaderboardRow[] = (
      routesRes.rows as Array<Record<string, unknown>>
    ).map((row) => {
      const tocCode = String(row.toc_code ?? "UNK");
      const op = resolveOperator(tocCode);
      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      const origin = resolveStation(originTiploc);
      const dest = resolveStation(destTiploc);
      const tr = Number(row.total_runs ?? 0);
      const cr = Number(row.cancelled_runs ?? 0);
      const nc = Math.max(tr - cr, 1);
      const td = Number(row.total_delay_min ?? 0);

      return {
        routeId: Number(row.route_id),
        slug: String(row.slug),
        originName: displayStationName(originTiploc, row.origin_name),
        destName: displayStationName(destTiploc, row.dest_name),
        originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
        destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
        tocCode,
        operatorName: op.name,
        operatorShortName: op.shortName,
        delayRepayThresholdMin: op.delayRepayMin,
        totalRuns: tr,
        delayedRuns: Number(row.delayed_runs ?? 0),
        totalDelayMin: td,
        avgDelayMin: Number((td / nc).toFixed(1)),
        maxDelayMin: Number(row.max_delay_min ?? 0),
        cancelledRuns: cr,
        cancelRatePct: Number(((cr / Math.max(tr, 1)) * 100).toFixed(1)),
        onTime3mPct: Number(
          ((Number(row.on_time_3m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1),
        ),
        onTime5mPct: Number(
          ((Number(row.on_time_5m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1),
        ),
        dr15Runs: Number(row.dr15_runs ?? 0),
        dr30Runs: Number(row.dr30_runs ?? 0),
        dr60Runs: Number(row.dr60_runs ?? 0),
        drEligibleRuns: Number(row.dr_eligible_runs ?? 0),
        avgDurationMin:
          row.avg_duration_min != null ? Number(row.avg_duration_min) : null,
        avgCarriages:
          row.avg_carriages != null ? Number(row.avg_carriages) : null,
        avgSeats: row.avg_seats != null ? Number(row.avg_seats) : null,
      };
    });

    const recentCalls = (
      callsRes.rows as Array<Record<string, unknown>>
    ).map((row) => {
      const tocCode = String(row.toc_code ?? "UNK");
      const op = resolveOperator(tocCode);
      const sched = row.scheduled_dep ?? row.scheduled_arr;
      const actual = row.actual_dep ?? row.actual_arr;
      const delay =
        row.delay_dep_min != null
          ? Number(row.delay_dep_min)
          : row.delay_arr_min != null
            ? Number(row.delay_arr_min)
            : null;

      return {
        rid: String(row.rid),
        uid: String(row.uid),
        headcode: row.headcode ? String(row.headcode) : null,
        serviceDate: String(row.service_date),
        tocCode,
        operatorShortName: op.shortName,
        routeSlug: row.route_slug ? String(row.route_slug) : null,
        originName: displayStationName(String(row.origin_tiploc), row.origin_name),
        destName: displayStationName(String(row.dest_tiploc), row.dest_name),
        stopType: String(row.stop_type),
        platform: row.platform ? String(row.platform) : null,
        scheduledTime: sched ? new Date(String(sched)).toISOString() : null,
        actualTime: actual ? new Date(String(actual)).toISOString() : null,
        delayMin: delay,
        isCancelled: Boolean(row.is_cancelled),
        trainClass: row.train_class ? String(row.train_class) : null,
      };
    });

    return {
      station: {
        code: resolved.crs ?? resolved.tiploc,
        tiploc: resolved.tiploc,
        tiplocs,
        name: resolved.known
          ? resolved.name
          : agg?.station_name
            ? String(agg.station_name)
            : resolved.name,
        crs: resolved.crs ?? (agg?.crs ? String(agg.crs) : null),
      },
      summary: {
        totalCalls,
        avgCallsPerDay: Math.round(totalCalls / activeDays),
        originCount: Number(agg?.origin_count ?? 0),
        destCount: Number(agg?.dest_count ?? 0),
        avgDelayMin:
          totalCalls > 0
            ? Number((Number(agg?.total_delay_min ?? 0) / totalCalls).toFixed(1))
            : 0,
        cancelledCalls,
        cancelRatePct:
          totalCalls > 0
            ? Number(((cancelledCalls / totalCalls) * 100).toFixed(1))
            : 0,
      },
      routes: routesList,
      recentCalls,
    };
  } catch {
    return null;
  }
}

export interface TrainClassProfileData {
  trainClass: string;
  slug: string;
  fleetIds: string[];
  operators: RailOperator[];
  summary: {
    totalRuns: number;
    onTime3mPct: number;
    avgDelayMin: number;
    cancelledRuns: number;
    cancelRatePct: number;
    dr15Runs: number;
    avgCarriages: number | null;
    maxCarriages: number | null;
    avgSeats: number | null;
    maxSeats: number | null;
    totalDefects: number;
    runsWithDefects: number;
  };
  topRoutes: RouteLeaderboardRow[];
  recentRuns: Array<{
    rid: string;
    uid: string;
    headcode: string | null;
    serviceDate: string;
    tocCode: string;
    operatorShortName: string;
    routeSlug: string | null;
    originName: string;
    destName: string;
    delayMin: number | null;
    isCancelled: boolean;
    carriageCount: number | null;
    totalSeats: number | null;
    unitNumbers: string[];
    defectCount: number;
  }>;
  recentDefects: Array<{
    serviceDate: string;
    headcode: string;
    unitNumbers: string[];
    defects: Array<{
      code: string | null;
      description: string | null;
      status: string | null;
    }>;
  }>;
}

export async function getTrainClassProfile(
  slug: string,
  window: TimeWindow,
): Promise<TrainClassProfileData | null> {
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const cutoff = getCutoffDateStr(window);

  try {
    const classNamesRes = await db.execute(sql`
      SELECT DISTINCT train_class
      FROM daily_fleet_stats
    `);
    const allClasses = (
      classNamesRes.rows as Array<{ train_class: string }>
    ).map((r) => r.train_class);

    const matchedClass = allClasses.find(
      (c) =>
        trainClassToSlug(c) === cleanSlug ||
        c.toLowerCase() === cleanSlug,
    );
    if (!matchedClass) return null;

    const [aggRes, routesRes, runsRes, defectsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          SUM(total_runs)::int AS total_runs,
          SUM(on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(total_delay_min)::int AS total_delay_min,
          SUM(cancelled_runs)::int AS cancelled_runs,
          SUM(dr15_runs)::int AS dr15_runs,
          ROUND(AVG(avg_carriages))::int AS avg_carriages,
          MAX(max_carriages)::int AS max_carriages,
          ROUND(AVG(avg_seats))::int AS avg_seats,
          MAX(max_seats)::int AS max_seats,
          SUM(total_defects)::int AS total_defects,
          SUM(runs_with_defects)::int AS runs_with_defects,
          (
            SELECT COALESCE(jsonb_agg(DISTINCT f), '[]'::jsonb)
            FROM daily_fleet_stats df2, jsonb_array_elements_text(df2.fleet_ids) f
            WHERE df2.train_class = ${matchedClass} AND df2.stat_date >= ${cutoff}
          ) AS fleet_ids,
          (
            SELECT COALESCE(jsonb_agg(DISTINCT t), '[]'::jsonb)
            FROM daily_fleet_stats df3, jsonb_array_elements_text(df3.toc_codes) t
            WHERE df3.train_class = ${matchedClass} AND df3.stat_date >= ${cutoff}
          ) AS toc_codes
        FROM daily_fleet_stats
        WHERE train_class = ${matchedClass}
          AND stat_date >= ${cutoff}
      `),
      db.execute(sql`
        SELECT
          r.id AS route_id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
          MAX(sr.toc_code) AS toc_code,
          COUNT(*)::int AS total_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min > 0)::int AS delayed_runs,
          COALESCE(SUM(GREATEST(sr.delay_min, 0)) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min IS NOT NULL), 0)::int AS total_delay_min,
          COALESCE(MAX(sr.delay_min) FILTER (WHERE NOT sr.is_cancelled), 0)::int AS max_delay_min,
          COUNT(*) FILTER (WHERE sr.is_cancelled)::int AS cancelled_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min <= 3)::int AS on_time_3m_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min <= 5)::int AS on_time_5m_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min >= 15)::int AS dr15_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min >= 30)::int AS dr30_runs,
          COUNT(*) FILTER (WHERE NOT sr.is_cancelled AND sr.delay_min >= 60)::int AS dr60_runs,
          COUNT(*) FILTER (WHERE sr.delay_repay_eligible)::int AS dr_eligible_runs,
          ROUND(AVG(COALESCE(sr.actual_duration_min, sr.scheduled_duration_min)))::int AS avg_duration_min,
          ROUND(AVG(sr.carriage_count))::int AS avg_carriages,
          ROUND(AVG(sr.total_seats))::int AS avg_seats
        FROM service_runs sr
        INNER JOIN routes r ON r.id = sr.route_id
        WHERE sr.train_class = ${matchedClass}
          AND sr.service_date >= ${cutoff}
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
        ORDER BY COUNT(*) DESC
        LIMIT 20
      `),
      db.execute(sql`
        SELECT
          sr.rid, sr.uid, sr.headcode, sr.service_date, sr.toc_code,
          sr.origin_tiploc, sr.dest_tiploc, sr.delay_min, sr.is_cancelled,
          sr.carriage_count, sr.total_seats, sr.unit_numbers, sr.defect_count,
          r.slug AS route_slug, r.origin_name, r.dest_name
        FROM service_runs sr
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE sr.train_class = ${matchedClass}
        ORDER BY sr.service_date DESC, sr.scheduled_departure DESC NULLS LAST
        LIMIT 25
      `),
      db
        .select({
          serviceDate: consistAllocations.serviceDate,
          headcode: consistAllocations.headcode,
          unitNumbers: consistAllocations.unitNumbers,
          defectsJson: consistAllocations.defectsJson,
        })
        .from(consistAllocations)
        .where(
          and(
            eq(consistAllocations.trainClass, matchedClass),
            sql`${consistAllocations.defectCount} > 0`,
          ),
        )
        .orderBy(desc(consistAllocations.serviceDate))
        .limit(12),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const totalRuns = Number(agg?.total_runs ?? 0);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);
    const tocCodes = Array.isArray(agg?.toc_codes)
      ? (agg.toc_codes as string[])
      : [];

    return {
      trainClass: matchedClass,
      slug: trainClassToSlug(matchedClass),
      fleetIds: Array.isArray(agg?.fleet_ids)
        ? (agg.fleet_ids as string[])
        : [],
      operators: tocCodes.map((c) => resolveOperator(c)),
      summary: {
        totalRuns,
        onTime3mPct:
          totalRuns > 0
            ? Number(((Number(agg?.on_time_3m_runs ?? 0) / totalRuns) * 100).toFixed(1))
            : 0,
        avgDelayMin:
          totalRuns > 0
            ? Number((Number(agg?.total_delay_min ?? 0) / nonCancelled).toFixed(1))
            : 0,
        cancelledRuns,
        cancelRatePct:
          totalRuns > 0 ? Number(((cancelledRuns / totalRuns) * 100).toFixed(1)) : 0,
        dr15Runs: Number(agg?.dr15_runs ?? 0),
        avgCarriages:
          agg?.avg_carriages != null ? Number(agg.avg_carriages) : null,
        maxCarriages:
          agg?.max_carriages != null ? Number(agg.max_carriages) : null,
        avgSeats: agg?.avg_seats != null ? Number(agg.avg_seats) : null,
        maxSeats: agg?.max_seats != null ? Number(agg.max_seats) : null,
        totalDefects: Number(agg?.total_defects ?? 0),
        runsWithDefects: Number(agg?.runs_with_defects ?? 0),
      },
      topRoutes: (routesRes.rows as Array<Record<string, unknown>>).map((row) => {
        const tocCode = String(row.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        const tr = Number(row.total_runs ?? 0);
        const cr = Number(row.cancelled_runs ?? 0);
        const nc = Math.max(tr - cr, 1);
        const td = Number(row.total_delay_min ?? 0);
        const originTiploc = String(row.origin_tiploc ?? "");
        const destTiploc = String(row.dest_tiploc ?? "");
        const origin = resolveStation(originTiploc);
        const dest = resolveStation(destTiploc);
        return {
          routeId: Number(row.route_id),
          slug: String(row.slug),
          originName: displayStationName(originTiploc, row.origin_name),
          destName: displayStationName(destTiploc, row.dest_name),
          originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
          destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
          tocCode,
          operatorName: op.name,
          operatorShortName: op.shortName,
          delayRepayThresholdMin: op.delayRepayMin,
          totalRuns: tr,
          delayedRuns: Number(row.delayed_runs ?? 0),
          totalDelayMin: td,
          avgDelayMin: Number((td / nc).toFixed(1)),
          maxDelayMin: Number(row.max_delay_min ?? 0),
          cancelledRuns: cr,
          cancelRatePct: Number(((cr / Math.max(tr, 1)) * 100).toFixed(1)),
          onTime3mPct: Number(((Number(row.on_time_3m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1)),
          onTime5mPct: Number(((Number(row.on_time_5m_runs ?? 0) / Math.max(tr, 1)) * 100).toFixed(1)),
          dr15Runs: Number(row.dr15_runs ?? 0),
          dr30Runs: Number(row.dr30_runs ?? 0),
          dr60Runs: Number(row.dr60_runs ?? 0),
          drEligibleRuns: Number(row.dr_eligible_runs ?? 0),
          avgDurationMin: row.avg_duration_min != null ? Number(row.avg_duration_min) : null,
          avgCarriages: row.avg_carriages != null ? Number(row.avg_carriages) : null,
          avgSeats: row.avg_seats != null ? Number(row.avg_seats) : null,
        };
      }),
      recentRuns: (runsRes.rows as Array<Record<string, unknown>>).map((row) => {
        const tocCode = String(row.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        return {
          rid: String(row.rid),
          uid: String(row.uid),
          headcode: row.headcode ? String(row.headcode) : null,
          serviceDate: String(row.service_date),
          tocCode,
          operatorShortName: op.shortName,
          routeSlug: row.route_slug ? String(row.route_slug) : null,
          originName: displayStationName(String(row.origin_tiploc), row.origin_name),
          destName: displayStationName(String(row.dest_tiploc), row.dest_name),
          delayMin: row.delay_min != null ? Number(row.delay_min) : null,
          isCancelled: Boolean(row.is_cancelled),
          carriageCount: row.carriage_count != null ? Number(row.carriage_count) : null,
          totalSeats: row.total_seats != null ? Number(row.total_seats) : null,
          unitNumbers: Array.isArray(row.unit_numbers) ? (row.unit_numbers as string[]) : [],
          defectCount: Number(row.defect_count ?? 0),
        };
      }),
      recentDefects: defectsRes.map((d) => ({
        serviceDate: d.serviceDate,
        headcode: d.headcode,
        unitNumbers: d.unitNumbers ?? [],
        defects: d.defectsJson ?? [],
      })),
    };
  } catch {
    return null;
  }
}

void inArray;
