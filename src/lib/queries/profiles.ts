import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { consistAllocations, routes, serviceRuns, serviceStops } from "@/db/schema";
import { resolveOperator, type RailOperator } from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import { resolveStation } from "@/lib/rail/stations";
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
    avgDurationMin: number | null;
    avgCarriages: number | null;
    avgSeats: number | null;
    commonClasses: string[];
  };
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
    const routeRows = await db
      .select()
      .from(routes)
      .where(eq(routes.slug, slug))
      .limit(1);
    const route = routeRows[0];
    if (!route) return null;

    const cutoff = getCutoffDateStr(window);

    const [aggRes, classRes, runsRes] = await Promise.all([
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
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const tocCode = String(
      agg?.toc_code ?? runsRes[0]?.tocCode ?? "UNK",
    );
    const totalRuns = Number(agg?.total_runs ?? runsRes.length);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);

    return {
      route: {
        id: route.id,
        slug: route.slug,
        originTiploc: route.originTiploc,
        destTiploc: route.destTiploc,
        originName: route.originName,
        destName: route.destName,
        originCrs: route.originCrs,
        destCrs: route.destCrs,
      },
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
        drEligibleRuns: Number(agg?.dr_eligible_runs ?? 0),
        avgDurationMin:
          agg?.avg_duration_min != null ? Number(agg.avg_duration_min) : null,
        avgCarriages:
          agg?.avg_carriages != null ? Number(agg.avg_carriages) : null,
        avgSeats: agg?.avg_seats != null ? Number(agg.avg_seats) : null,
        commonClasses: (classRes.rows as Array<{ train_class: string }>).map(
          (r) => r.train_class,
        ),
      },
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
    delayRepayTier: string;
    delayRepayEligible: boolean;
    carriageCount: number | null;
    totalSeats: number | null;
    totalLengthMm: number | null;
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

    return {
      lookupKind,
      rid: lookupKind === "rid" ? targetRun.rid : null,
      uid: targetRun.uid,
      headcode: targetRun.headcode,
      operator: resolveOperator(targetRun.tocCode),
      routeSlug: route?.slug ?? null,
      originName: route?.originName ?? origin.name,
      destName: route?.destName ?? dest.name,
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
        reasonText: resolveReason(
          targetRun.isCancelled
            ? targetRun.cancelReasonCode
            : targetRun.lateReasonCode,
        ),
        delayRepayTier: targetRun.delayRepayTier,
        delayRepayEligible: targetRun.delayRepayEligible,
        carriageCount: targetRun.carriageCount,
        totalSeats: targetRun.totalSeats,
        totalLengthMm: targetRun.totalLengthMm,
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
          r.id AS route_id, r.slug, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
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
        GROUP BY r.id, r.slug, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
        ORDER BY SUM(d.delayed_runs) DESC, SUM(d.total_delay_min) DESC
        LIMIT 15
      `),
      db.execute(sql`
        SELECT
          r.id AS route_id, r.slug, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs,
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
        GROUP BY r.id, r.slug, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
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
      const tr = Number(row.total_runs ?? 0);
      const cr = Number(row.cancelled_runs ?? 0);
      const nc = Math.max(tr - cr, 1);
      const td = Number(row.total_delay_min ?? 0);
      return {
        routeId: Number(row.route_id),
        slug: String(row.slug),
        originName: String(row.origin_name),
        destName: String(row.dest_name),
        originCrs: row.origin_crs ? String(row.origin_crs) : null,
        destCrs: row.dest_crs ? String(row.dest_crs) : null,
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

    const reasonRows = reasonsRes.rows as Array<{
      code: number;
      kind: "cancel" | "late";
      cnt: number;
    }>;
    const reasonTotal = reasonRows.reduce((a, r) => a + Number(r.cnt), 0) || 1;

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
        code: Number(r.code),
        description: resolveReason(Number(r.code)) ?? `Reason code ${r.code}`,
        kind: r.kind,
        occurrences: Number(r.cnt),
        sharePct: Number(((Number(r.cnt) / reasonTotal) * 100).toFixed(1)),
      })),
    };
  } catch {
    return null;
  }
}
