import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { consistAllocations, routes, serviceRuns, serviceStops } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import {
  canonicalizeTocCode,
  getTodayUkDateStr,
  getTocCodesForCanonical,
  isExcludedToc,
  isFutureService,
  isLongDistanceOperator,
  LONG_DISTANCE_TOC_CODES,
  offsetUkDateStr,
  resolveOperator,
  type RailOperator,
} from "@/lib/rail/operators";
import {
  computeDayCadence,
  parseDateParam,
  partitionTripsByNow,
  type DayCadenceSummary,
} from "@/lib/rail/cadence";
import {
  getPlannedRunsForRouteDate,
  getPlannedTrainFallback,
} from "./planned-timetables";
import {
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "@/lib/rail/consist-validation";
import {
  summarizeObservedFormations,
  type DailyFormationCountsMap,
  type ObservedFormation,
} from "@/lib/rail/formations";
import { resolveReason } from "@/lib/rail/reasons";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationByCode,
} from "@/lib/rail/stations";
import { trainClassToSlug } from "@/lib/format";
import {
  computeEffectiveActiveDays,
  computeRollupMetrics,
  effectiveStationCrsSql,
  getCutoffDateStr,
  mapRouteLeaderboardRow,
  sqlExcludedTocs,
  sqlValidStatDateClause,
  windowToDays,
  type DailyStationTotalRow,
  type ReasonBreakdownRow,
  type RouteLeaderboardRow,
  type TimeWindow,
} from "./leaderboards";

function toEpochMs(value: Date | string | null | undefined): number | null {
  if (value == null) return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Converts past or stalled `"running"` and `"scheduled"` states whose expected
 * arrival (or departure +15m) has elapsed without live arrival confirmation
 * into `"unconfirmed"` so they render as muted `"No live data"` instead of
 * `"In progress"` or `"Scheduled"`.
 */
export function resolveDisplayRunStatus(
  run: {
    status: string;
    isCancelled: boolean;
    isPartCancelled: boolean;
    actualArrival: Date | string | null;
    scheduledArrival: Date | string | null;
    scheduledDeparture: Date | string | null;
    serviceDate: string;
  },
  today: string,
  nowMs = Date.now(),
): string {
  if (
    run.isCancelled ||
    run.isPartCancelled ||
    run.actualArrival != null
  ) {
    return run.status;
  }

  const schedArrMs = toEpochMs(run.scheduledArrival);
  const schedDepMs = toEpochMs(run.scheduledDeparture);

  if (run.status === "running") {
    const expectedRefMs = schedArrMs ?? schedDepMs;
    const isStale =
      expectedRefMs != null
        ? expectedRefMs < nowMs - 6 * 3600_000
        : run.serviceDate < today;
    return isStale ? "unconfirmed" : run.status;
  }

  if (run.status === "scheduled") {
    if (schedArrMs != null && schedArrMs <= nowMs) {
      return "unconfirmed";
    }
    if (schedDepMs != null && schedDepMs <= nowMs - 15 * 60_000) {
      return "unconfirmed";
    }
    if (schedArrMs == null && schedDepMs == null && run.serviceDate < today) {
      return "unconfirmed";
    }
  }

  return run.status;
}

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
    isCircular: boolean;
  };
  reverseRouteSlug: string | null;
  primaryOperator: RailOperator;
  scheduleDate: string;
  todayUk: string;
  nowIso: string;
  latestActiveDate: string | null;
  scheduleSource: "live" | "planned";
  cadence: DayCadenceSummary;
  summary: {
    totalRuns: number;
    evaluatedRuns: number;
    onTime1mPct: number;
    onTime3mPct: number;
    onTime5mPct: number;
    ppmPct: number;
    avgDelayMin: number;
    maxDelayMin: number;
    cancelledRuns: number;
    partCancelledRuns: number;
    cancelRatePct: number;
    dr15Runs: number;
    dr30Runs: number;
    dr60Runs: number;
    drEligibleRuns: number;
    delayRepayRatePct: number;
    avgDurationMin: number | null;
    avgScheduledDurationMin: number | null;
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
    isFuture: boolean;
  }>;
}

export async function getRouteProfile(
  slug: string,
  window: TimeWindow,
  rawDate?: string | null,
): Promise<RouteProfileData | null> {
  const now = new Date();
  const today = getTodayUkDateStr(now);
  const selectedDate = parseDateParam(rawDate) ?? today;

  return cachedQuery(
    `profile:route:${slug}:${window}:${selectedDate}:${today}`,
    async () => {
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
    const excludedTocs = sqlExcludedTocs();

    const origTiplocs = getTiplocsForStationCode(route.originTiploc);
    const destTiplocs = getTiplocsForStationCode(route.destTiploc);
    const isCircular =
      route.isCircular || route.originTiploc === route.destTiploc;

    const siblingRouteRows = await db
      .select({ id: routes.id })
      .from(routes)
      .where(
        and(
          inArray(routes.originTiploc, origTiplocs),
          inArray(routes.destTiploc, destTiplocs),
          eq(routes.isCircular, isCircular),
        ),
      );
    const siblingIds = Array.from(
      new Set([route.id, ...siblingRouteRows.map((r) => r.id)]),
    );
    const siblingIdsSql = sql.join(
      siblingIds.map((id) => sql`${id}`),
      sql`, `,
    );

    const [aggRes, classRes, runsRes, reverseRes, reasonRes] = await Promise.all([
      db.execute(sql`
        SELECT
          (
            SELECT d2.toc_code
            FROM daily_route_stats d2
            WHERE d2.route_id IN (${siblingIdsSql})
              AND d2.stat_date >= ${cutoff}
              AND d2.stat_date <= ${today}
              AND d2.toc_code NOT IN (${excludedTocs})
            GROUP BY d2.toc_code
            ORDER BY SUM(d2.total_runs) DESC
            LIMIT 1
          ) AS toc_code,
          (
            SELECT MAX(d3.stat_date)
            FROM daily_route_stats d3
            WHERE d3.route_id IN (${siblingIdsSql})
              AND d3.stat_date <= ${today}
              AND d3.total_runs > 0
              AND d3.toc_code NOT IN (${excludedTocs})
          ) AS latest_active_date,
          COALESCE(SUM(total_runs), 0)::int AS total_runs,
          COALESCE(SUM(evaluated_runs), 0)::int AS evaluated_runs,
          COALESCE(SUM(completed_runs), 0)::int AS completed_runs,
          COALESCE(SUM(on_time_1m_runs), 0)::int AS on_time_1m_runs,
          COALESCE(SUM(on_time_3m_runs), 0)::int AS on_time_3m_runs,
          COALESCE(SUM(on_time_5m_runs), 0)::int AS on_time_5m_runs,
          COALESCE(SUM(ppm_runs), 0)::int AS ppm_runs,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(MAX(max_delay_min), 0)::int AS max_delay_min,
          COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
          COALESCE(SUM(part_cancelled_runs), 0)::int AS part_cancelled_runs,
          COALESCE(SUM(dr15_runs), 0)::int AS dr15_runs,
          COALESCE(SUM(dr30_runs), 0)::int AS dr30_runs,
          COALESCE(SUM(dr60_runs), 0)::int AS dr60_runs,
          COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
          COALESCE(
            ROUND(SUM(total_duration_min)::numeric / NULLIF(SUM(duration_runs), 0))::int,
            ROUND(AVG(avg_scheduled_duration_min))::int
          ) AS avg_duration_min,
          CASE WHEN SUM(sched_duration_runs) > 0
            THEN ROUND(SUM(sum_sched_duration_min)::numeric / SUM(sched_duration_runs))::int
            ELSE ROUND(AVG(avg_scheduled_duration_min))::int
          END AS avg_scheduled_duration_min,
          CASE WHEN SUM(carriages_runs) > 0
            THEN ROUND(SUM(sum_carriages)::numeric / SUM(carriages_runs))::int
            ELSE ROUND(AVG(avg_carriages))::int
          END AS avg_carriages,
          CASE WHEN SUM(seats_runs) > 0
            THEN ROUND(SUM(sum_seats)::numeric / SUM(seats_runs))::int
            ELSE ROUND(AVG(avg_seats))::int
          END AS avg_seats
        FROM daily_route_stats
        WHERE route_id IN (${siblingIdsSql})
          AND stat_date >= ${cutoff}
          AND stat_date <= ${today}
          AND ${sqlValidStatDateClause(sql`stat_date`, today)}
          AND toc_code NOT IN (${excludedTocs})
      `),
      db.execute(sql`
        SELECT train_class, COUNT(*)::int AS cnt
        FROM service_runs
        WHERE route_id IN (${siblingIdsSql})
          AND service_date >= ${cutoff}
          AND service_date <= ${today}
          AND train_class IS NOT NULL
        GROUP BY train_class
        ORDER BY cnt DESC
        LIMIT 5
      `),
      db
        .select()
        .from(serviceRuns)
        .where(
          and(
            inArray(serviceRuns.routeId, siblingIds),
            eq(serviceRuns.serviceDate, selectedDate),
            sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
          ),
        )
        .orderBy(serviceRuns.scheduledDeparture),
      db
        .select({
          slug: routes.slug,
          originTiploc: routes.originTiploc,
          destTiploc: routes.destTiploc,
        })
        .from(routes)
        .where(
          and(
            inArray(routes.originTiploc, destTiplocs),
            inArray(routes.destTiploc, origTiplocs),
          ),
        )
        .limit(10),
      db.execute(sql`
        SELECT
          CASE
            WHEN is_cancelled OR is_part_cancelled THEN COALESCE(cancel_reason_code, late_reason_code)
            ELSE COALESCE(late_reason_code, cancel_reason_code)
          END AS code,
          CASE WHEN is_cancelled OR is_part_cancelled THEN 'cancel' ELSE 'late' END AS kind,
          COUNT(*)::int AS cnt,
          SUM(COUNT(*)) OVER()::int AS total_coded
        FROM service_runs
        WHERE route_id IN (${siblingIdsSql})
          AND service_date >= ${cutoff}
          AND service_date <= ${today}
          AND toc_code NOT IN (${excludedTocs})
          AND (is_cancelled OR is_part_cancelled OR (actual_arrival IS NOT NULL AND COALESCE(delay_min, 0) > 0))
          AND (
            CASE
              WHEN is_cancelled OR is_part_cancelled THEN COALESCE(cancel_reason_code, late_reason_code)
              ELSE COALESCE(late_reason_code, cancel_reason_code)
            END
          ) IS NOT NULL
        GROUP BY 1, 2
        ORDER BY cnt DESC
        LIMIT 5
      `),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const tocCode = String(
      agg?.toc_code ?? runsRes[0]?.tocCode ?? "UNK",
    );
    const totalRuns = Number(agg?.total_runs ?? runsRes.length);
    const evaluatedRuns = Number(agg?.evaluated_runs ?? 0);
    const completedRuns = Number(agg?.completed_runs ?? 0);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const partCancelledRuns = Number(agg?.part_cancelled_runs ?? 0);
    const drEligibleRuns = Number(agg?.dr_eligible_runs ?? 0);

    const metrics = computeRollupMetrics({
      totalRuns,
      evaluatedRuns,
      completedRuns,
      onTime1mRuns: Number(agg?.on_time_1m_runs ?? 0),
      onTime3mRuns: Number(agg?.on_time_3m_runs ?? 0),
      onTime5mRuns: Number(agg?.on_time_5m_runs ?? 0),
      ppmRuns: Number(agg?.ppm_runs ?? 0),
      totalDelayMin: Number(agg?.total_delay_min ?? 0),
      cancelledRuns,
      partCancelledRuns,
      drEligibleRuns,
    });

    const exactReverse = reverseRes.find(
      (r) =>
        r.originTiploc === route.destTiploc &&
        r.destTiploc === route.originTiploc,
    );
    const reverseRouteSlug = exactReverse?.slug ?? reverseRes[0]?.slug ?? null;

    const reasonTotal =
      Number(
        (reasonRes.rows[0] as { total_coded?: number } | undefined)?.total_coded ??
          0,
      ) || 1;
    const reasonRows = (
      reasonRes.rows as Array<{
        code: number;
        kind: "cancel" | "late";
        cnt: number;
      }>
    )
      .map((r) => {
        const description = resolveReason(Number(r.code), r.kind);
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
    const originResolved = resolveStation(route.originTiploc);
    const destResolved = resolveStation(route.destTiploc);

    const nowMs = now.getTime();
    const mappedRuns = runsRes.map((run) => {
      const op = resolveOperator(run.tocCode);
      const schedDepIso = run.scheduledDeparture?.toISOString() ?? null;
      const effectiveStatus = resolveDisplayRunStatus(run, today, nowMs);
      const seatsValid = isPlausibleSeatCount({
        carriageCount: run.carriageCount,
        totalSeats: run.totalSeats,
        tocCode: run.tocCode,
        trainClass: run.trainClass,
      });
      return {
        rid: run.rid,
        uid: run.uid,
        headcode: run.headcode,
        serviceDate: run.serviceDate,
        tocCode: run.tocCode,
        operatorShortName: op.shortName,
        scheduledDeparture: schedDepIso,
        scheduledArrival: run.scheduledArrival?.toISOString() ?? null,
        actualArrival: run.actualArrival?.toISOString() ?? null,
        scheduledDurationMin: run.scheduledDurationMin,
        actualDurationMin: run.actualDurationMin,
        delayMin: run.delayMin,
        isCancelled: run.isCancelled,
        isPartCancelled: run.isPartCancelled,
        reasonText: resolveReason(
          run.isCancelled || run.isPartCancelled
            ? run.cancelReasonCode ?? run.lateReasonCode
            : run.lateReasonCode,
          run.isCancelled || run.isPartCancelled ? "cancel" : "late",
        ),
        delayRepayTier: run.delayRepayTier,
        delayRepayEligible: run.delayRepayEligible,
        carriageCount: run.carriageCount,
        totalSeats: seatsValid ? run.totalSeats : null,
        trainClass: run.trainClass,
        liveLoadingPct: run.liveLoadingPct,
        status: effectiveStatus,
        isFuture: isFutureService(run.serviceDate, schedDepIso, now),
      };
    });

    let finalRuns = mappedRuns;
    let scheduleSource: "live" | "planned" = "live";
    if (selectedDate > today && finalRuns.length === 0) {
      const plannedRuns = await getPlannedRunsForRouteDate(siblingIds, selectedDate);
      if (plannedRuns.length > 0) {
        finalRuns = plannedRuns;
        scheduleSource = "planned";
      }
    }

    const effectiveTocCode =
      tocCode !== "UNK" ? tocCode : (finalRuns[0]?.tocCode ?? "UNK");
    const cadence = computeDayCadence(finalRuns);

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
        isCircular,
      },
      reverseRouteSlug:
        !isCircular && reverseRouteSlug && reverseRouteSlug !== route.slug
          ? reverseRouteSlug
          : null,
      primaryOperator: resolveOperator(effectiveTocCode),
      scheduleDate: selectedDate,
      todayUk: today,
      nowIso: now.toISOString(),
      latestActiveDate: agg?.latest_active_date
        ? String(agg.latest_active_date)
        : null,
      scheduleSource,
      cadence,
      summary: {
        totalRuns,
        evaluatedRuns,
        onTime1mPct: metrics.onTime1mPct,
        onTime3mPct: metrics.onTime3mPct,
        onTime5mPct: metrics.onTime5mPct,
        ppmPct: metrics.ppmPct,
        avgDelayMin: metrics.avgDelayMin,
        maxDelayMin: Number(agg?.max_delay_min ?? 0),
        cancelledRuns,
        partCancelledRuns,
        cancelRatePct: metrics.cancelRatePct,
        dr15Runs: Number(agg?.dr15_runs ?? 0),
        dr30Runs: Number(agg?.dr30_runs ?? 0),
        dr60Runs: Number(agg?.dr60_runs ?? 0),
        drEligibleRuns,
        delayRepayRatePct: metrics.drEligiblePct,
        avgDurationMin:
          agg?.avg_duration_min != null ? Number(agg.avg_duration_min) : null,
        avgScheduledDurationMin:
          agg?.avg_scheduled_duration_min != null
            ? Number(agg.avg_scheduled_duration_min)
            : null,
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
      recentRuns: finalRuns,
    };
  } catch {
    return null;
  }
    },
    { ttlSec: 45, swrSec: 120, shouldCache: (v) => v !== null },
  );
}

export interface TrainProfileData {
  lookupKind: "rid" | "uid";
  rid: string | null;
  uid: string;
  headcode: string | null;
  operator: RailOperator;
  routeSlug: string | null;
  isCircular: boolean;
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
    isPartCancelled: boolean;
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
    coachLabels?: string[] | null;
    coachLoadings?: number[] | null;
  }>;
  consistDefects: Array<{
    code: string | null;
    description: string | null;
    status: string | null;
  }>;
  history: Array<{
    rid: string;
    serviceDate: string;
    scheduledDeparture: string | null;
    delayMin: number | null;
    isCancelled: boolean;
    isPartCancelled: boolean;
    delayRepayTier: string;
    delayRepayEligible: boolean;
    carriageCount: number | null;
    trainClass: string | null;
    status: string;
  }>;
  historySummary: {
    totalRuns: number;
    evaluatedRuns: number;
    onTime3mPct: number;
    ppmPct: number;
    avgDelayMin: number;
    cancelledRuns: number;
    partCancelledRuns: number;
  };
  routeTimetable: {
    date: string;
    todayUk: string;
    nowIso: string;
    isToday: boolean;
    cadence: DayCadenceSummary;
    totalOnDay: number;
    currentRid: string;
    upcoming: RoutePeerRun[];
    previous: RoutePeerRun[];
  } | null;
}

export interface RoutePeerRun {
  rid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorShortName: string;
  scheduledDeparture: string | null;
  scheduledArrival: string | null;
  actualArrival: string | null;
  delayMin: number | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  status: string;
}

export async function getTrainProfile(
  id: string,
): Promise<TrainProfileData | null> {
  const cleanId = decodeURIComponent(id).trim();
  const now = new Date();
  const today = getTodayUkDateStr(now);

  return cachedQuery(
    `profile:train:${cleanId}:${today}`,
    async () => {
  try {
    const excludedTocs = sqlExcludedTocs();
    const byRid = await db
      .select()
      .from(serviceRuns)
      .where(
        and(
          eq(serviceRuns.rid, cleanId),
          sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
        ),
      )
      .limit(1);

    let lookupKind: "rid" | "uid" = "rid";
    let targetRun = byRid[0];

    if (!targetRun) {
      lookupKind = "uid";
      const byUid = await db
        .select()
        .from(serviceRuns)
        .where(
          and(
            eq(serviceRuns.uid, cleanId),
            sql`${serviceRuns.serviceDate} <= ${today}`,
            sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
          ),
        )
        .orderBy(desc(serviceRuns.serviceDate))
        .limit(1);
      targetRun = byUid[0];

      if (!targetRun) {
        const futureByUid = await db
          .select()
          .from(serviceRuns)
          .where(
            and(
              eq(serviceRuns.uid, cleanId),
              sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
            ),
          )
          .orderBy(serviceRuns.serviceDate)
          .limit(1);
        targetRun = futureByUid[0];
      }
    }

    if (!targetRun) {
      return await getPlannedTrainFallback(cleanId);
    }

    let peerRouteIds: number[] = targetRun.routeId ? [targetRun.routeId] : [];
    if (targetRun.routeId) {
      const peerOrigTiplocs = getTiplocsForStationCode(targetRun.originTiploc);
      const peerDestTiplocs = getTiplocsForStationCode(targetRun.destTiploc);
      const targetIsCircular = targetRun.originTiploc === targetRun.destTiploc;
      const siblingPeerRoutes = await db
        .select({ id: routes.id })
        .from(routes)
        .where(
          and(
            inArray(routes.originTiploc, peerOrigTiplocs),
            inArray(routes.destTiploc, peerDestTiplocs),
            eq(routes.isCircular, targetIsCircular),
          ),
        );
      if (siblingPeerRoutes.length > 0) {
        peerRouteIds = Array.from(
          new Set([targetRun.routeId, ...siblingPeerRoutes.map((r) => r.id)]),
        );
      }
    }

    const [routeRows, stopRows, consistRows, historyRows, peerRows] =
      await Promise.all([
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
          .where(
            targetRun.trainClass != null
              ? and(
                  eq(consistAllocations.rid, targetRun.rid),
                  sql`(${consistAllocations.trainClass} IS NULL OR ${consistAllocations.trainClass} = ${targetRun.trainClass})`,
                )
              : eq(consistAllocations.rid, targetRun.rid),
          )
          .limit(1),
        db
          .select()
          .from(serviceRuns)
          .where(
            and(
              eq(serviceRuns.uid, targetRun.uid),
              sql`${serviceRuns.serviceDate} <= ${today}`,
              sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
            ),
          )
          .orderBy(desc(serviceRuns.serviceDate))
          .limit(30),
        peerRouteIds.length > 0
          ? db
              .select({
                rid: serviceRuns.rid,
                headcode: serviceRuns.headcode,
                serviceDate: serviceRuns.serviceDate,
                tocCode: serviceRuns.tocCode,
                scheduledDeparture: serviceRuns.scheduledDeparture,
                scheduledArrival: serviceRuns.scheduledArrival,
                actualArrival: serviceRuns.actualArrival,
                delayMin: serviceRuns.delayMin,
                isCancelled: serviceRuns.isCancelled,
                isPartCancelled: serviceRuns.isPartCancelled,
                status: serviceRuns.status,
              })
              .from(serviceRuns)
              .where(
                and(
                  inArray(serviceRuns.routeId, peerRouteIds),
                  eq(serviceRuns.serviceDate, targetRun.serviceDate),
                  sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
                ),
              )
              .orderBy(serviceRuns.scheduledDeparture)
          : Promise.resolve([]),
      ]);

    const route = routeRows[0];
    const origin = resolveStation(targetRun.originTiploc);
    const dest = resolveStation(targetRun.destTiploc);

    const nowMs = Date.now();
    const isDueCancel = (r: (typeof historyRows)[number]) => {
      if (!r.isCancelled && !r.isPartCancelled) return false;
      if (r.actualArrival != null) return true;
      const schedRef = r.scheduledArrival ?? r.scheduledDeparture;
      return schedRef == null || schedRef.getTime() <= nowMs;
    };
    const concluded = historyRows.filter(
      (r) => isDueCancel(r) || (r.actualArrival != null && r.delayMin != null),
    );
    const completed = historyRows.filter(
      (r) => !r.isCancelled && r.actualArrival != null && r.delayMin != null,
    );
    const onTime3mCount = concluded.filter(
      (r) =>
        !r.isCancelled &&
        !r.isPartCancelled &&
        r.actualArrival != null &&
        r.delayMin != null &&
        r.delayMin <= 2,
    ).length;
    const ppmCount = concluded.filter((r) => {
      if (r.isCancelled || r.isPartCancelled || r.actualArrival == null || r.delayMin == null) {
        return false;
      }
      const threshold = isLongDistanceOperator(r.tocCode) ? 9 : 4;
      return r.delayMin <= threshold;
    }).length;
    const cancelledCount = historyRows.filter(
      (r) => r.isCancelled && isDueCancel(r),
    ).length;
    const partCancelledCount = historyRows.filter(
      (r) => r.isPartCancelled && isDueCancel(r),
    ).length;
    const delaySum = completed.reduce(
      (acc, r) => acc + Math.max(0, r.delayMin ?? 0),
      0,
    );

    const consist = consistRows[0];
    const reasonCode =
      targetRun.isCancelled || targetRun.isPartCancelled
        ? targetRun.cancelReasonCode ?? targetRun.lateReasonCode
        : targetRun.lateReasonCode;
    const hasPlausibleFormation = isPlausibleFormation({
      carriageCount: targetRun.carriageCount,
      totalSeats: targetRun.totalSeats,
      totalLengthMm: targetRun.totalLengthMm,
      tocCode: targetRun.tocCode,
      trainClass: targetRun.trainClass,
    });
    const hasPlausibleSeats =
      hasPlausibleFormation &&
      isPlausibleSeatCount({
        carriageCount: targetRun.carriageCount,
        totalSeats: targetRun.totalSeats,
        tocCode: targetRun.tocCode,
        trainClass: targetRun.trainClass,
      });

    return {
      lookupKind,
      rid: lookupKind === "rid" ? targetRun.rid : null,
      uid: targetRun.uid,
      headcode: targetRun.headcode,
      operator: resolveOperator(targetRun.tocCode),
      routeSlug: route?.slug ?? null,
      isCircular:
        Boolean(route?.isCircular) ||
        targetRun.originTiploc === targetRun.destTiploc,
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
        isPartCancelled: targetRun.isPartCancelled,
        reasonText: resolveReason(
          reasonCode,
          targetRun.isCancelled || targetRun.isPartCancelled ? "cancel" : "late",
        ),
        reasonCode,
        delayRepayTier: targetRun.delayRepayTier,
        delayRepayEligible: targetRun.delayRepayEligible,
        carriageCount: hasPlausibleFormation ? targetRun.carriageCount : null,
        totalSeats: hasPlausibleSeats ? targetRun.totalSeats : null,
        totalLengthMm: hasPlausibleFormation ? targetRun.totalLengthMm : null,
        totalWeightTonnes: hasPlausibleFormation
          ? (consist?.totalWeightTonnes ?? null)
          : null,
        maxSpeedMph: consist?.maxSpeedMph ?? null,
        coreId: consist?.coreId ?? null,
        fleetId: targetRun.fleetId,
        trainClass: targetRun.trainClass,
        unitNumbers: targetRun.unitNumbers ?? [],
        defectCount: targetRun.defectCount,
        liveLoadingPct: targetRun.liveLoadingPct,
        liveLoadingCoaches: targetRun.liveLoadingCoaches ?? [],
        status: resolveDisplayRunStatus(targetRun, today, nowMs),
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
          coachLabels: s.coachLabels ?? null,
          coachLoadings: s.coachLoadings ?? null,
        };
      }),
      consistDefects: consistRows[0]?.defectsJson ?? [],
      history: historyRows.map((h) => ({
        rid: h.rid,
        serviceDate: h.serviceDate,
        scheduledDeparture: h.scheduledDeparture?.toISOString() ?? null,
        delayMin: h.delayMin,
        isCancelled: h.isCancelled,
        isPartCancelled: h.isPartCancelled,
        delayRepayTier: h.delayRepayTier,
        delayRepayEligible: h.delayRepayEligible,
        carriageCount: h.carriageCount,
        trainClass: h.trainClass,
        status: resolveDisplayRunStatus(h, today, nowMs),
      })),
      historySummary: {
        totalRuns: historyRows.length,
        evaluatedRuns: concluded.length,
        onTime3mPct:
          concluded.length > 0
            ? Number(((onTime3mCount / concluded.length) * 100).toFixed(1))
            : 0,
        ppmPct:
          concluded.length > 0
            ? Number(((ppmCount / concluded.length) * 100).toFixed(1))
            : 0,
        avgDelayMin:
          completed.length > 0
            ? Number((delaySum / completed.length).toFixed(1))
            : 0,
        cancelledRuns: cancelledCount,
        partCancelledRuns: partCancelledCount,
      },
      routeTimetable:
        peerRows.length > 0
          ? (() => {
              const mappedPeers: RoutePeerRun[] = peerRows.map((p) => ({
                rid: p.rid,
                headcode: p.headcode,
                serviceDate: p.serviceDate,
                tocCode: p.tocCode,
                operatorShortName: resolveOperator(p.tocCode).shortName,
                scheduledDeparture: p.scheduledDeparture?.toISOString() ?? null,
                scheduledArrival: p.scheduledArrival?.toISOString() ?? null,
                actualArrival: p.actualArrival?.toISOString() ?? null,
                delayMin: p.delayMin,
                isCancelled: p.isCancelled,
                isPartCancelled: p.isPartCancelled,
                status: resolveDisplayRunStatus(p, today, nowMs),
              }));
              const cadence = computeDayCadence(mappedPeers);
              const partition = partitionTripsByNow(
                mappedPeers,
                targetRun.serviceDate,
                now,
              );
              return {
                date: targetRun.serviceDate,
                todayUk: today,
                nowIso: now.toISOString(),
                isToday: partition.isToday,
                cadence,
                totalOnDay: mappedPeers.length,
                currentRid: targetRun.rid,
                upcoming: partition.upcoming.slice(0, 6),
                previous: partition.previous.slice(0, 4),
              };
            })()
          : null,
    };
  } catch {
    return null;
  }
    },
    { ttlSec: 20, swrSec: 60, shouldCache: (v) => v !== null },
  );
}

export interface OperatorProfileData {
  operator: RailOperator;
  summary: {
    totalRuns: number;
    evaluatedRuns: number;
    onTime1mPct: number;
    onTime3mPct: number;
    onTime5mPct: number;
    ppmPct: number;
    avgDelayMin: number;
    maxDelayMin: number;
    cancelledRuns: number;
    partCancelledRuns: number;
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
  const code = canonicalizeTocCode(toc);
  if (isExcludedToc(code)) return null;
  const operator = resolveOperator(code);
  const tocCodes = getTocCodesForCanonical(code);
  const tocCodesSql = sql.join(
    tocCodes.map((c) => sql`${c}`),
    sql`, `,
  );
  const cutoff = getCutoffDateStr(window);
  const today = getTodayUkDateStr();

  return cachedQuery(
    `profile:operator:${code}:${window}:${today}`,
    async () => {
  try {
    const effectiveOriginCrs = effectiveStationCrsSql(
      sql`r.origin_tiploc`,
      sql`r.origin_crs`,
    );
    const effectiveDestCrs = effectiveStationCrsSql(
      sql`r.dest_tiploc`,
      sql`r.dest_crs`,
    );
    const queryOperatorRoutes = (orderClause: ReturnType<typeof sql>) =>
      db.execute(sql`
        WITH route_totals AS (
          SELECT
            r.id AS route_id,
            r.slug,
            r.origin_tiploc,
            r.dest_tiploc,
            r.origin_name,
            r.dest_name,
            ${effectiveOriginCrs} AS origin_crs,
            ${effectiveDestCrs} AS dest_crs,
            COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
            COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
            r.is_circular,
            SUM(d.total_runs)::int AS total_runs,
            SUM(d.evaluated_runs)::int AS evaluated_runs,
            SUM(d.completed_runs)::int AS completed_runs,
            SUM(d.delayed_runs)::int AS delayed_runs,
            SUM(d.total_delay_min)::int AS total_delay_min,
            MAX(d.max_delay_min)::int AS max_delay_min,
            SUM(d.cancelled_runs)::int AS cancelled_runs,
            SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
            SUM(d.ppm_runs)::int AS ppm_runs,
            SUM(d.dr15_runs)::int AS dr15_runs,
            SUM(d.dr30_runs)::int AS dr30_runs,
            SUM(d.dr60_runs)::int AS dr60_runs,
            SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
            SUM(d.total_duration_min)::bigint AS total_duration_min,
            SUM(d.duration_runs)::bigint AS duration_runs,
            SUM(d.sum_sched_duration_min)::bigint AS sum_sched_duration_min,
            SUM(d.sched_duration_runs)::bigint AS sched_duration_runs,
            AVG(d.avg_scheduled_duration_min) AS fallback_sched_dur,
            SUM(d.sum_carriages)::bigint AS sum_carriages,
            SUM(d.carriages_runs)::bigint AS carriages_runs,
            AVG(d.avg_carriages) AS fallback_carriages,
            SUM(d.sum_seats)::bigint AS sum_seats,
            SUM(d.seats_runs)::bigint AS seats_runs,
            AVG(d.avg_seats) AS fallback_seats
          FROM daily_route_stats d
          INNER JOIN routes r ON r.id = d.route_id
          WHERE d.toc_code IN (${tocCodesSql}) AND d.stat_date >= ${cutoff} AND d.stat_date <= ${today}
          GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs, r.is_circular
        )
        SELECT
          (ARRAY_AGG(d.route_id ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS route_id,
          (ARRAY_AGG(d.slug ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS slug,
          (ARRAY_AGG(d.origin_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_tiploc,
          (ARRAY_AGG(d.dest_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_tiploc,
          (ARRAY_AGG(d.origin_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_name,
          (ARRAY_AGG(d.dest_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_name,
          MAX(d.origin_crs) AS origin_crs,
          MAX(d.dest_crs) AS dest_crs,
          d.is_circular,
          ${code} AS toc_code,
          SUM(d.total_runs)::int AS total_runs,
          SUM(d.evaluated_runs)::int AS evaluated_runs,
          SUM(d.completed_runs)::int AS completed_runs,
          SUM(d.delayed_runs)::int AS delayed_runs,
          SUM(d.total_delay_min)::int AS total_delay_min,
          MAX(d.max_delay_min)::int AS max_delay_min,
          SUM(d.cancelled_runs)::int AS cancelled_runs,
          SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
          SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
          SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
          SUM(d.ppm_runs)::int AS ppm_runs,
          SUM(d.dr15_runs)::int AS dr15_runs,
          SUM(d.dr30_runs)::int AS dr30_runs,
          SUM(d.dr60_runs)::int AS dr60_runs,
          SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
          COALESCE(
            ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
            ROUND(AVG(d.fallback_sched_dur))::int
          ) AS avg_duration_min,
          CASE WHEN SUM(d.sched_duration_runs) > 0
            THEN ROUND(SUM(d.sum_sched_duration_min)::numeric / SUM(d.sched_duration_runs))::int
            ELSE ROUND(AVG(d.fallback_sched_dur))::int
          END AS avg_scheduled_duration_min,
          CASE WHEN SUM(d.carriages_runs) > 0
            THEN ROUND(SUM(d.sum_carriages)::numeric / SUM(d.carriages_runs))::int
            ELSE ROUND(AVG(d.fallback_carriages))::int
          END AS avg_carriages,
          CASE WHEN SUM(d.seats_runs) > 0
            THEN ROUND(SUM(d.sum_seats)::numeric / SUM(d.seats_runs))::int
            ELSE ROUND(AVG(d.fallback_seats))::int
          END AS avg_seats
        FROM route_totals d
        GROUP BY d.canon_origin, d.canon_dest, d.is_circular
        HAVING SUM(d.evaluated_runs) >= 1
        ${orderClause}
        LIMIT 15
      `);

    const [aggRes, delayedRes, punctualRes, reasonsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          COALESCE(SUM(total_runs), 0)::int AS total_runs,
          COALESCE(SUM(evaluated_runs), 0)::int AS evaluated_runs,
          COALESCE(SUM(completed_runs), 0)::int AS completed_runs,
          COALESCE(SUM(on_time_1m_runs), 0)::int AS on_time_1m_runs,
          COALESCE(SUM(on_time_3m_runs), 0)::int AS on_time_3m_runs,
          COALESCE(SUM(on_time_5m_runs), 0)::int AS on_time_5m_runs,
          COALESCE(SUM(ppm_runs), 0)::int AS ppm_runs,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(MAX(max_delay_min), 0)::int AS max_delay_min,
          COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
          COALESCE(SUM(part_cancelled_runs), 0)::int AS part_cancelled_runs,
          COALESCE(SUM(dr15_runs), 0)::int AS dr15_runs,
          COALESCE(SUM(dr30_runs), 0)::int AS dr30_runs,
          COALESCE(SUM(dr60_runs), 0)::int AS dr60_runs,
          COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
          COALESCE(SUM(loading_reported_runs), 0)::int AS loading_reported_runs,
          CASE WHEN SUM(loading_reported_runs) > 0
            THEN ROUND(SUM(sum_loading_pct)::numeric / SUM(loading_reported_runs))::int
            ELSE ROUND(AVG(avg_loading_pct))::int
          END AS avg_loading_pct
        FROM daily_operator_stats
        WHERE toc_code IN (${tocCodesSql})
          AND stat_date >= ${cutoff}
          AND stat_date <= ${today}
          AND ${sqlValidStatDateClause(sql`stat_date`, today)}
      `),
      queryOperatorRoutes(sql`ORDER BY SUM(d.delayed_runs) DESC, SUM(d.total_delay_min) DESC`),
      queryOperatorRoutes(sql`ORDER BY (SUM(d.ppm_runs)::float / GREATEST(SUM(d.evaluated_runs), 1)) DESC, SUM(d.evaluated_runs) DESC`),
      db.execute(sql`
        SELECT
          CASE
            WHEN is_cancelled OR is_part_cancelled THEN COALESCE(cancel_reason_code, late_reason_code)
            ELSE COALESCE(late_reason_code, cancel_reason_code)
          END AS code,
          CASE WHEN is_cancelled OR is_part_cancelled THEN 'cancel' ELSE 'late' END AS kind,
          COUNT(*)::int AS cnt,
          SUM(COUNT(*)) OVER()::int AS total_coded
        FROM service_runs
        WHERE toc_code IN (${tocCodesSql})
          AND service_date >= ${cutoff}
          AND service_date <= ${today}
          AND (is_cancelled OR is_part_cancelled OR (actual_arrival IS NOT NULL AND COALESCE(delay_min, 0) > 0))
          AND (
            CASE
              WHEN is_cancelled OR is_part_cancelled THEN COALESCE(cancel_reason_code, late_reason_code)
              ELSE COALESCE(late_reason_code, cancel_reason_code)
            END
          ) IS NOT NULL
        GROUP BY 1, 2
        ORDER BY cnt DESC
        LIMIT 10
      `),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const totalRuns = Number(agg?.total_runs ?? 0);
    if (totalRuns === 0 && operator.name.startsWith("Operator ")) {
      return null;
    }
    const evaluatedRuns = Number(agg?.evaluated_runs ?? 0);
    const completedRuns = Number(agg?.completed_runs ?? 0);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const partCancelledRuns = Number(agg?.part_cancelled_runs ?? 0);
    const drEligibleRuns = Number(agg?.dr_eligible_runs ?? 0);

    const metrics = computeRollupMetrics({
      totalRuns,
      evaluatedRuns,
      completedRuns,
      onTime1mRuns: Number(agg?.on_time_1m_runs ?? 0),
      onTime3mRuns: Number(agg?.on_time_3m_runs ?? 0),
      onTime5mRuns: Number(agg?.on_time_5m_runs ?? 0),
      ppmRuns: Number(agg?.ppm_runs ?? 0),
      totalDelayMin: Number(agg?.total_delay_min ?? 0),
      cancelledRuns,
      partCancelledRuns,
      drEligibleRuns,
    });

    const reasonTotal =
      Number(
        (reasonsRes.rows[0] as { total_coded?: number } | undefined)
          ?.total_coded ?? 0,
      ) || 1;
    const reasonRows = (
      reasonsRes.rows as Array<{
        code: number;
        kind: "cancel" | "late";
        cnt: number;
      }>
    )
      .map((r) => {
        const description = resolveReason(Number(r.code), r.kind);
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

    return {
      operator,
      summary: {
        totalRuns,
        evaluatedRuns,
        onTime1mPct: metrics.onTime1mPct,
        onTime3mPct: metrics.onTime3mPct,
        onTime5mPct: metrics.onTime5mPct,
        ppmPct: metrics.ppmPct,
        avgDelayMin: metrics.avgDelayMin,
        maxDelayMin: Number(agg?.max_delay_min ?? 0),
        cancelledRuns,
        partCancelledRuns,
        cancelRatePct: metrics.cancelRatePct,
        dr15Runs: Number(agg?.dr15_runs ?? 0),
        dr30Runs: Number(agg?.dr30_runs ?? 0),
        dr60Runs: Number(agg?.dr60_runs ?? 0),
        drEligibleRuns,
        loadingReportedRuns: Number(agg?.loading_reported_runs ?? 0),
        avgLoadingPct:
          agg?.avg_loading_pct != null ? Number(agg.avg_loading_pct) : null,
      },
      topDelayedRoutes: (delayedRes.rows as Array<Record<string, unknown>>).map(
        (r) => mapRouteLeaderboardRow(r, code),
      ),
      topPunctualRoutes: (punctualRes.rows as Array<Record<string, unknown>>).map(
        (r) => mapRouteLeaderboardRow(r, code),
      ),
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
    },
    { ttlSec: 120, swrSec: 300, shouldCache: (v) => v !== null },
  );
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
    status: string;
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
  const now = new Date();
  const today = getTodayUkDateStr(now);
  const excludedTocs = sqlExcludedTocs();

  return cachedQuery(
    `profile:station:${rawCode.trim().toUpperCase()}:${window}:${today}`,
    async () => {
  try {
    const tiplocsSql = sql.join(
      tiplocs.map((t) => sql`${t}`),
      sql`, `,
    );
    const effectiveOriginCrs = effectiveStationCrsSql(
      sql`r.origin_tiploc`,
      sql`r.origin_crs`,
    );
    const effectiveDestCrs = effectiveStationCrsSql(
      sql`r.dest_tiploc`,
      sql`r.dest_crs`,
    );
    const [activeDaysRes, statRes, routesRes] = await Promise.all([
      db.execute(sql`
        WITH daily_totals AS (
          SELECT stat_date, SUM(total_calls)::bigint AS day_calls
          FROM daily_station_stats
          WHERE stat_date >= ${cutoff}
            AND stat_date <= ${today}
          GROUP BY stat_date
        ),
        peak AS (
          SELECT COALESCE(MAX(day_calls), 0) AS max_calls FROM daily_totals
        )
        SELECT
          COUNT(*)::int AS active_days,
          COUNT(*) FILTER (WHERE dt.day_calls >= p.max_calls * 0.5)::int AS full_days,
          COALESCE(SUM(dt.day_calls) FILTER (WHERE dt.day_calls >= p.max_calls * 0.5), 0)::bigint AS full_day_calls,
          COALESCE(SUM(dt.day_calls), 0)::bigint AS all_day_calls
        FROM daily_totals dt, peak p
      `),
      db.execute(sql`
        SELECT
          MAX(station_name) AS station_name,
          MAX(crs) AS crs,
          COALESCE(SUM(total_calls), 0)::int AS total_calls,
          COALESCE(SUM(observed_calls), 0)::int AS observed_calls,
          COALESCE(SUM(evaluated_calls), 0)::int AS evaluated_calls,
          COALESCE(SUM(origin_count), 0)::int AS origin_count,
          COALESCE(SUM(dest_count), 0)::int AS dest_count,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(SUM(cancelled_calls), 0)::int AS cancelled_calls
        FROM daily_station_stats
        WHERE tiploc IN (${tiplocsSql})
          AND stat_date >= ${cutoff}
          AND stat_date <= ${today}
      `),
      db.execute(sql`
        WITH route_totals AS (
          SELECT
            r.id AS route_id,
            r.slug,
            r.origin_tiploc,
            r.dest_tiploc,
            r.origin_name,
            r.dest_name,
            ${effectiveOriginCrs} AS origin_crs,
            ${effectiveDestCrs} AS dest_crs,
            COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
            COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
            r.is_circular,
            SUM(d.total_runs)::int AS total_runs,
            SUM(d.evaluated_runs)::int AS evaluated_runs,
            SUM(d.completed_runs)::int AS completed_runs,
            SUM(d.delayed_runs)::int AS delayed_runs,
            SUM(d.total_delay_min)::int AS total_delay_min,
            MAX(d.max_delay_min)::int AS max_delay_min,
            SUM(d.cancelled_runs)::int AS cancelled_runs,
            SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
            SUM(d.ppm_runs)::int AS ppm_runs,
            SUM(d.dr15_runs)::int AS dr15_runs,
            SUM(d.dr30_runs)::int AS dr30_runs,
            SUM(d.dr60_runs)::int AS dr60_runs,
            SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
            SUM(d.total_duration_min)::bigint AS total_duration_min,
            SUM(d.duration_runs)::bigint AS duration_runs,
            SUM(d.sum_sched_duration_min)::bigint AS sum_sched_duration_min,
            SUM(d.sched_duration_runs)::bigint AS sched_duration_runs,
            AVG(d.avg_scheduled_duration_min) AS fallback_sched_dur,
            SUM(d.sum_carriages)::bigint AS sum_carriages,
            SUM(d.carriages_runs)::bigint AS carriages_runs,
            AVG(d.avg_carriages) AS fallback_carriages,
            SUM(d.sum_seats)::bigint AS sum_seats,
            SUM(d.seats_runs)::bigint AS seats_runs,
            AVG(d.avg_seats) AS fallback_seats
          FROM daily_route_stats d
          INNER JOIN routes r ON r.id = d.route_id
          WHERE (
            r.origin_tiploc IN (${tiplocsSql})
            OR r.dest_tiploc IN (${tiplocsSql})
          )
            AND d.stat_date >= ${cutoff}
            AND d.stat_date <= ${today}
            AND d.toc_code NOT IN (${excludedTocs})
          GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs, r.is_circular
        ),
        route_primary_toc AS (
          SELECT DISTINCT ON (canon_origin, canon_dest, is_circular)
            canon_origin,
            canon_dest,
            is_circular,
            toc_code
          FROM (
            SELECT
              COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
              COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
              r.is_circular,
              d.toc_code,
              SUM(d.total_runs)::int AS toc_runs
            FROM daily_route_stats d
            INNER JOIN routes r ON r.id = d.route_id
            WHERE (
              r.origin_tiploc IN (${tiplocsSql})
              OR r.dest_tiploc IN (${tiplocsSql})
            )
              AND d.stat_date >= ${cutoff}
              AND d.stat_date <= ${today}
              AND d.toc_code NOT IN (${excludedTocs})
            GROUP BY 1, 2, 3, d.toc_code
          ) d2
          ORDER BY canon_origin, canon_dest, is_circular, toc_runs DESC, toc_code ASC
        )
        SELECT
          (ARRAY_AGG(d.route_id ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS route_id,
          (ARRAY_AGG(d.slug ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS slug,
          (ARRAY_AGG(d.origin_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_tiploc,
          (ARRAY_AGG(d.dest_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_tiploc,
          (ARRAY_AGG(d.origin_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_name,
          (ARRAY_AGG(d.dest_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_name,
          MAX(d.origin_crs) AS origin_crs,
          MAX(d.dest_crs) AS dest_crs,
          d.is_circular,
          MAX(rpt.toc_code) AS toc_code,
          SUM(d.total_runs)::int AS total_runs,
          SUM(d.evaluated_runs)::int AS evaluated_runs,
          SUM(d.completed_runs)::int AS completed_runs,
          SUM(d.delayed_runs)::int AS delayed_runs,
          SUM(d.total_delay_min)::int AS total_delay_min,
          MAX(d.max_delay_min)::int AS max_delay_min,
          SUM(d.cancelled_runs)::int AS cancelled_runs,
          SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
          SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
          SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
          SUM(d.ppm_runs)::int AS ppm_runs,
          SUM(d.dr15_runs)::int AS dr15_runs,
          SUM(d.dr30_runs)::int AS dr30_runs,
          SUM(d.dr60_runs)::int AS dr60_runs,
          SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
          COALESCE(
            ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
            ROUND(AVG(d.fallback_sched_dur))::int
          ) AS avg_duration_min,
          CASE WHEN SUM(d.sched_duration_runs) > 0
            THEN ROUND(SUM(d.sum_sched_duration_min)::numeric / SUM(d.sched_duration_runs))::int
            ELSE ROUND(AVG(d.fallback_sched_dur))::int
          END AS avg_scheduled_duration_min,
          CASE WHEN SUM(d.carriages_runs) > 0
            THEN ROUND(SUM(d.sum_carriages)::numeric / SUM(d.carriages_runs))::int
            ELSE ROUND(AVG(d.fallback_carriages))::int
          END AS avg_carriages,
          CASE WHEN SUM(d.seats_runs) > 0
            THEN ROUND(SUM(d.sum_seats)::numeric / SUM(d.seats_runs))::int
            ELSE ROUND(AVG(d.fallback_seats))::int
          END AS avg_seats
        FROM route_totals d
        LEFT JOIN route_primary_toc rpt
          ON rpt.canon_origin = d.canon_origin
          AND rpt.canon_dest = d.canon_dest
          AND rpt.is_circular = d.is_circular
        GROUP BY d.canon_origin, d.canon_dest, d.is_circular
        ORDER BY SUM(d.total_runs) DESC
        LIMIT 25
      `),
    ]);

    const agg = statRes.rows[0] as Record<string, unknown> | undefined;
    const totalCalls = Number(agg?.total_calls ?? 0);
    if (!resolved.known && totalCalls === 0) {
      const stopExistsRes = await db.execute(sql`
        SELECT 1
        FROM service_stops
        WHERE tiploc IN (${tiplocsSql})
          AND service_date >= ${cutoff}
          AND service_date <= ${today}
        LIMIT 1
      `);
      if (stopExistsRes.rows.length === 0) {
        return null;
      }
    }

    const windowActiveDays = computeEffectiveActiveDays(
      activeDaysRes.rows[0] as DailyStationTotalRow | undefined,
      windowToDays(window),
    );
    const observedCalls = Number(agg?.observed_calls ?? 0);
    const evaluatedCalls = Number(agg?.evaluated_calls ?? 0);
    const delayDenom =
      observedCalls > 0
        ? observedCalls
        : evaluatedCalls === 0
          ? totalCalls
          : 0;
    const cancelDenom = evaluatedCalls > 0 ? evaluatedCalls : totalCalls;
    const cancelledCalls = Number(agg?.cancelled_calls ?? 0);

    let routesList = (routesRes.rows as Array<Record<string, unknown>>).map(
      (row) => mapRouteLeaderboardRow(row),
    );

    if (routesList.length < 5 && totalCalls > 0) {
      const twoDaysAgo = offsetUkDateStr(-2);
      const recentCutoff = cutoff > twoDaysAgo ? cutoff : twoDaysAgo;
      const callingRouteIdsRes = await db.execute(sql`
        SELECT sr.route_id
        FROM service_stops st
        INNER JOIN service_runs sr ON sr.rid = st.rid
        WHERE st.tiploc IN (${tiplocsSql})
          AND st.service_date >= ${recentCutoff}
          AND st.service_date <= ${today}
          AND sr.route_id IS NOT NULL
          AND sr.toc_code NOT IN (${excludedTocs})
        ORDER BY st.service_date DESC
        LIMIT 300
      `);

      const existingRouteIds = new Set(routesList.map((r) => r.routeId));
      const candidateRouteIds = Array.from(
        new Set(
          (callingRouteIdsRes.rows as Array<{ route_id: unknown }>)
            .map((r) => Number(r.route_id))
            .filter(
              (id) => Number.isInteger(id) && id > 0 && !existingRouteIds.has(id),
            ),
        ),
      ).slice(0, 25);

      if (candidateRouteIds.length > 0) {
        const routeIdsSql = sql.join(
          candidateRouteIds.map((id) => sql`${id}`),
          sql`, `,
        );
        const throughRoutesRes = await db.execute(sql`
          WITH route_totals AS (
            SELECT
              r.id AS route_id,
              r.slug,
              r.origin_tiploc,
              r.dest_tiploc,
              r.origin_name,
              r.dest_name,
              ${effectiveOriginCrs} AS origin_crs,
              ${effectiveDestCrs} AS dest_crs,
              COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
              COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
              r.is_circular,
              SUM(d.total_runs)::int AS total_runs,
              SUM(d.evaluated_runs)::int AS evaluated_runs,
              SUM(d.completed_runs)::int AS completed_runs,
              SUM(d.delayed_runs)::int AS delayed_runs,
              SUM(d.total_delay_min)::int AS total_delay_min,
              MAX(d.max_delay_min)::int AS max_delay_min,
              SUM(d.cancelled_runs)::int AS cancelled_runs,
              SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
              SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
              SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
              SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
              SUM(d.ppm_runs)::int AS ppm_runs,
              SUM(d.dr15_runs)::int AS dr15_runs,
              SUM(d.dr30_runs)::int AS dr30_runs,
              SUM(d.dr60_runs)::int AS dr60_runs,
              SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
              SUM(d.total_duration_min)::bigint AS total_duration_min,
              SUM(d.duration_runs)::bigint AS duration_runs,
              SUM(d.sum_sched_duration_min)::bigint AS sum_sched_duration_min,
              SUM(d.sched_duration_runs)::bigint AS sched_duration_runs,
              AVG(d.avg_scheduled_duration_min) AS fallback_sched_dur,
              SUM(d.sum_carriages)::bigint AS sum_carriages,
              SUM(d.carriages_runs)::bigint AS carriages_runs,
              AVG(d.avg_carriages) AS fallback_carriages,
              SUM(d.sum_seats)::bigint AS sum_seats,
              SUM(d.seats_runs)::bigint AS seats_runs,
              AVG(d.avg_seats) AS fallback_seats
            FROM daily_route_stats d
            INNER JOIN routes r ON r.id = d.route_id
            WHERE r.id IN (${routeIdsSql})
              AND d.stat_date >= ${cutoff}
              AND d.stat_date <= ${today}
              AND d.toc_code NOT IN (${excludedTocs})
            GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs, r.is_circular
          ),
          route_primary_toc AS (
            SELECT DISTINCT ON (canon_origin, canon_dest, is_circular)
              canon_origin,
              canon_dest,
              is_circular,
              toc_code
            FROM (
              SELECT
                COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
                COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
                r.is_circular,
                d.toc_code,
                SUM(d.total_runs)::int AS toc_runs
              FROM daily_route_stats d
              INNER JOIN routes r ON r.id = d.route_id
              WHERE r.id IN (${routeIdsSql})
                AND d.stat_date >= ${cutoff}
                AND d.stat_date <= ${today}
                AND d.toc_code NOT IN (${excludedTocs})
              GROUP BY 1, 2, 3, d.toc_code
            ) d2
            ORDER BY canon_origin, canon_dest, is_circular, toc_runs DESC, toc_code ASC
          )
          SELECT
            (ARRAY_AGG(d.route_id ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS route_id,
            (ARRAY_AGG(d.slug ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS slug,
            (ARRAY_AGG(d.origin_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_tiploc,
            (ARRAY_AGG(d.dest_tiploc ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_tiploc,
            (ARRAY_AGG(d.origin_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS origin_name,
            (ARRAY_AGG(d.dest_name ORDER BY d.total_runs DESC, d.route_id ASC))[1] AS dest_name,
            MAX(d.origin_crs) AS origin_crs,
            MAX(d.dest_crs) AS dest_crs,
            d.is_circular,
            MAX(rpt.toc_code) AS toc_code,
            SUM(d.total_runs)::int AS total_runs,
            SUM(d.evaluated_runs)::int AS evaluated_runs,
            SUM(d.completed_runs)::int AS completed_runs,
            SUM(d.delayed_runs)::int AS delayed_runs,
            SUM(d.total_delay_min)::int AS total_delay_min,
            MAX(d.max_delay_min)::int AS max_delay_min,
            SUM(d.cancelled_runs)::int AS cancelled_runs,
            SUM(d.part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(d.on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(d.on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(d.on_time_5m_runs)::int AS on_time_5m_runs,
            SUM(d.ppm_runs)::int AS ppm_runs,
            SUM(d.dr15_runs)::int AS dr15_runs,
            SUM(d.dr30_runs)::int AS dr30_runs,
            SUM(d.dr60_runs)::int AS dr60_runs,
            SUM(d.dr_eligible_runs)::int AS dr_eligible_runs,
            COALESCE(
              ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
              ROUND(AVG(d.fallback_sched_dur))::int
            ) AS avg_duration_min,
            CASE WHEN SUM(d.sched_duration_runs) > 0
              THEN ROUND(SUM(d.sum_sched_duration_min)::numeric / SUM(d.sched_duration_runs))::int
              ELSE ROUND(AVG(d.fallback_sched_dur))::int
            END AS avg_scheduled_duration_min,
            CASE WHEN SUM(d.carriages_runs) > 0
              THEN ROUND(SUM(d.sum_carriages)::numeric / SUM(d.carriages_runs))::int
              ELSE ROUND(AVG(d.fallback_carriages))::int
            END AS avg_carriages,
            CASE WHEN SUM(d.seats_runs) > 0
              THEN ROUND(SUM(d.sum_seats)::numeric / SUM(d.seats_runs))::int
              ELSE ROUND(AVG(d.fallback_seats))::int
            END AS avg_seats
          FROM route_totals d
          LEFT JOIN route_primary_toc rpt
            ON rpt.canon_origin = d.canon_origin
            AND rpt.canon_dest = d.canon_dest
            AND rpt.is_circular = d.is_circular
          GROUP BY d.canon_origin, d.canon_dest, d.is_circular
          ORDER BY SUM(d.total_runs) DESC
          LIMIT 25
        `);

        const seenIds = new Set(routesList.map((r) => r.routeId));
        const seenSlugs = new Set(routesList.map((r) => r.slug));
        const extraRows = (throughRoutesRes.rows as Array<Record<string, unknown>>).map(
          (row) => mapRouteLeaderboardRow(row),
        );
        for (const row of extraRows) {
          if (seenIds.has(row.routeId) || seenSlugs.has(row.slug)) continue;
          seenIds.add(row.routeId);
          seenSlugs.add(row.slug);
          routesList.push(row);
        }
        routesList = routesList
          .sort((a, b) => b.totalRuns - a.totalRuns)
          .slice(0, 25);
      }
    }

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
        avgCallsPerDay: Math.round(totalCalls / windowActiveDays),
        originCount: Number(agg?.origin_count ?? 0),
        destCount: Number(agg?.dest_count ?? 0),
        avgDelayMin:
          delayDenom > 0
            ? Number((Number(agg?.total_delay_min ?? 0) / delayDenom).toFixed(1))
            : 0,
        cancelledCalls,
        cancelRatePct:
          cancelDenom > 0
            ? Number(((cancelledCalls / cancelDenom) * 100).toFixed(1))
            : 0,
      },
      routes: routesList,
      recentCalls: [],
    };
  } catch {
    if (!resolved.known) return null;
    return {
      station: {
        code: resolved.crs ?? resolved.tiploc,
        tiploc: resolved.tiploc,
        tiplocs,
        name: resolved.name,
        crs: resolved.crs,
      },
      summary: {
        totalCalls: 0,
        avgCallsPerDay: 0,
        originCount: 0,
        destCount: 0,
        avgDelayMin: 0,
        cancelledCalls: 0,
        cancelRatePct: 0,
      },
      routes: [],
      recentCalls: [],
    };
  }
    },
    { ttlSec: 120, swrSec: 300, shouldCache: (v) => v !== null },
  );
}

export interface TrainClassProfileData {
  trainClass: string;
  slug: string;
  fleetIds: string[];
  operators: RailOperator[];
  summary: {
    totalRuns: number;
    evaluatedRuns: number;
    onTime3mPct: number;
    ppmPct: number;
    avgDelayMin: number;
    cancelledRuns: number;
    partCancelledRuns: number;
    cancelRatePct: number;
    dr15Runs: number;
    avgCarriages: number | null;
    maxCarriages: number | null;
    avgSeats: number | null;
    maxSeats: number | null;
    formations: ObservedFormation[];
    primaryCarriages: number | null;
    primarySeats: number | null;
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
    isPartCancelled: boolean;
    status: string;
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

export interface TrainClassMetadataSummary {
  trainClass: string;
  slug: string;
  ppmPct: number;
  onTime3mPct: number;
  avgDelayMin: number;
}

/**
 * Lightweight metadata summary sourced solely from `daily_fleet_stats` so
 * `/train-class/[slug]` does not block streaming on `service_runs` or
 * `consist_allocations` scans.
 */
export async function getTrainClassMetadataSummary(
  slug: string,
): Promise<TrainClassMetadataSummary | null> {
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  if (!cleanSlug) return null;
  const today = getTodayUkDateStr();
  const cutoff = getCutoffDateStr("30d");

  return cachedQuery(
    `meta:class:${cleanSlug}:${today}`,
    async () => {
      try {
        const resolved = await resolveTrainClassSlug(cleanSlug);
        if (!resolved) return null;

        const aggRes = await db.execute(sql`
          SELECT
            SUM(total_runs)::int AS total_runs,
            SUM(evaluated_runs)::int AS evaluated_runs,
            SUM(completed_runs)::int AS completed_runs,
            SUM(on_time_1m_runs)::int AS on_time_1m_runs,
            SUM(on_time_3m_runs)::int AS on_time_3m_runs,
            SUM(ppm_runs)::int AS ppm_runs,
            SUM(total_delay_min)::int AS total_delay_min,
            SUM(cancelled_runs)::int AS cancelled_runs,
            SUM(part_cancelled_runs)::int AS part_cancelled_runs,
            SUM(dr15_runs)::int AS dr15_runs
          FROM daily_fleet_stats
          WHERE train_class = ${resolved.trainClass}
            AND stat_date >= ${cutoff}
            AND stat_date <= ${today}
        `);
        const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
        const metrics = computeRollupMetrics({
          totalRuns: Number(agg?.total_runs ?? 0),
          evaluatedRuns: Number(agg?.evaluated_runs ?? 0),
          completedRuns: Number(agg?.completed_runs ?? 0),
          onTime1mRuns: Number(agg?.on_time_1m_runs ?? 0),
          onTime3mRuns: Number(agg?.on_time_3m_runs ?? 0),
          onTime5mRuns: 0,
          ppmRuns: Number(agg?.ppm_runs ?? 0),
          totalDelayMin: Number(agg?.total_delay_min ?? 0),
          cancelledRuns: Number(agg?.cancelled_runs ?? 0),
          partCancelledRuns: Number(agg?.part_cancelled_runs ?? 0),
          drEligibleRuns: Number(agg?.dr15_runs ?? 0),
        });

        return {
          trainClass: resolved.trainClass,
          slug: resolved.slug,
          ppmPct: metrics.ppmPct,
          onTime3mPct: metrics.onTime3mPct,
          avgDelayMin: metrics.avgDelayMin,
        };
      } catch {
        return null;
      }
    },
    { ttlSec: 180, swrSec: 600, shouldCache: (v) => v !== null },
  );
}

export async function getTrainClassProfile(
  slug: string,
  window: TimeWindow,
): Promise<TrainClassProfileData | null> {
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  const cutoff = getCutoffDateStr(window);
  const now = new Date();
  const today = getTodayUkDateStr(now);
  const excludedTocs = sqlExcludedTocs();

  return cachedQuery(
    `profile:class:${cleanSlug}:${window}:${today}`,
    async () => {
  try {
    const resolvedClass = await resolveTrainClassSlug(cleanSlug);
    if (!resolvedClass) return null;
    const matchedClass = resolvedClass.trainClass;

    const longDistSql = sql.join(
      LONG_DISTANCE_TOC_CODES.map((c) => sql`${c}`),
      sql`, `,
    );
    const effectiveOriginCrs = effectiveStationCrsSql(
      sql`r.origin_tiploc`,
      sql`r.origin_crs`,
    );
    const effectiveDestCrs = effectiveStationCrsSql(
      sql`r.dest_tiploc`,
      sql`r.dest_crs`,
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
    const plausibleCarriagesSql = sql`
      sr.carriage_count BETWEEN 1 AND (${maxCarriagesSql})
      AND (COALESCE(sr.train_class, '') NOT IN ('Class 185', 'Class 320', 'Class 323') OR sr.carriage_count IN (3, 6))
      AND (COALESCE(sr.train_class, '') <> 'Class 231' OR sr.carriage_count = 4)
      AND (COALESCE(sr.train_class, '') <> 'Class 345' OR sr.carriage_count = 9)
      AND (COALESCE(sr.train_class, '') <> 'Class 484' OR sr.carriage_count = 2)
      AND (COALESCE(sr.train_class, '') <> 'Class 717' OR sr.carriage_count = 6)
      AND (COALESCE(sr.train_class, '') <> 'Class 745' OR sr.carriage_count = 12)
      AND (COALESCE(sr.train_class, '') <> 'Class 807' OR sr.carriage_count = 7)
      AND COALESCE(sr.total_seats, 0) <= (CASE WHEN sr.toc_code IN ('ES', 'CS') OR sr.train_class IN ('Class 373', 'Class 374') THEN 1400 ELSE 1250 END)
      AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
    `;

    const [aggRes, routesRes, runsRes, defectsRes] = await Promise.all([
      db.execute(sql`
        SELECT
          SUM(total_runs)::int AS total_runs,
          SUM(evaluated_runs)::int AS evaluated_runs,
          SUM(completed_runs)::int AS completed_runs,
          SUM(on_time_1m_runs)::int AS on_time_1m_runs,
          SUM(on_time_3m_runs)::int AS on_time_3m_runs,
          SUM(ppm_runs)::int AS ppm_runs,
          SUM(total_delay_min)::int AS total_delay_min,
          SUM(cancelled_runs)::int AS cancelled_runs,
          SUM(part_cancelled_runs)::int AS part_cancelled_runs,
          SUM(dr15_runs)::int AS dr15_runs,
          CASE WHEN SUM(carriages_runs) > 0
            THEN ROUND(SUM(sum_carriages)::numeric / SUM(carriages_runs))::int
            ELSE ROUND(AVG(avg_carriages))::int
          END AS avg_carriages,
          MAX(max_carriages)::int AS max_carriages,
          CASE WHEN SUM(seats_runs) > 0
            THEN ROUND(SUM(sum_seats)::numeric / SUM(seats_runs))::int
            ELSE ROUND(AVG(avg_seats))::int
          END AS avg_seats,
          MAX(max_seats)::int AS max_seats,
          COALESCE(
            jsonb_agg(formation_counts) FILTER (WHERE formation_counts IS NOT NULL),
            '[]'::jsonb
          ) AS daily_formation_counts,
          COALESCE(MAX(total_defects), 0)::int AS total_defects,
          SUM(runs_with_defects)::int AS runs_with_defects,
          (
            SELECT COALESCE(jsonb_agg(DISTINCT f), '[]'::jsonb)
            FROM daily_fleet_stats df2, jsonb_array_elements_text(df2.fleet_ids) f
            WHERE df2.train_class = ${matchedClass} AND df2.stat_date >= ${cutoff} AND df2.stat_date <= ${today}
          ) AS fleet_ids,
          (
            SELECT COALESCE(jsonb_agg(DISTINCT t), '[]'::jsonb)
            FROM daily_fleet_stats df3, jsonb_array_elements_text(df3.toc_codes) t
            WHERE df3.train_class = ${matchedClass} AND df3.stat_date >= ${cutoff} AND df3.stat_date <= ${today}
          ) AS toc_codes
        FROM daily_fleet_stats
        WHERE train_class = ${matchedClass}
          AND stat_date >= ${cutoff}
          AND stat_date <= ${today}
      `),
      db.execute(sql`
        WITH canon_runs AS (
          SELECT
            r.id AS route_id,
            r.slug,
            r.origin_tiploc,
            r.dest_tiploc,
            r.origin_name,
            r.dest_name,
            ${effectiveOriginCrs} AS origin_crs,
            ${effectiveDestCrs} AS dest_crs,
            COALESCE(${effectiveOriginCrs}, r.origin_tiploc) AS canon_origin,
            COALESCE(${effectiveDestCrs}, r.dest_tiploc) AS canon_dest,
            r.is_circular,
            sr.toc_code,
            sr.actual_arrival,
            sr.scheduled_arrival,
            sr.scheduled_departure,
            sr.delay_min,
            sr.is_cancelled,
            sr.is_part_cancelled,
            sr.delay_repay_eligible,
            sr.actual_duration_min,
            sr.scheduled_duration_min,
            sr.carriage_count,
            sr.total_seats,
            (${plausibleCarriagesSql}) AS has_plausible_cars
          FROM service_runs sr
          INNER JOIN routes r ON r.id = sr.route_id
          WHERE sr.train_class = ${matchedClass}
            AND sr.service_date >= ${cutoff}
            AND sr.service_date <= ${today}
            AND sr.toc_code NOT IN (${excludedTocs})
        ),
        route_counts AS (
          SELECT
            canon_origin,
            canon_dest,
            is_circular,
            route_id,
            slug,
            origin_tiploc,
            dest_tiploc,
            origin_name,
            dest_name,
            COUNT(*)::int AS route_runs
          FROM canon_runs
          GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
        ),
        primary_route AS (
          SELECT DISTINCT ON (canon_origin, canon_dest, is_circular)
            canon_origin,
            canon_dest,
            is_circular,
            route_id,
            slug,
            origin_tiploc,
            dest_tiploc,
            origin_name,
            dest_name
          FROM route_counts
          ORDER BY canon_origin, canon_dest, is_circular, route_runs DESC, route_id ASC
        ),
        route_primary_toc AS (
          SELECT DISTINCT ON (canon_origin, canon_dest, is_circular)
            canon_origin,
            canon_dest,
            is_circular,
            toc_code
          FROM (
            SELECT
              canon_origin,
              canon_dest,
              is_circular,
              toc_code,
              COUNT(*)::int AS toc_runs
            FROM canon_runs
            GROUP BY 1, 2, 3, 4
          ) t
          ORDER BY canon_origin, canon_dest, is_circular, toc_runs DESC, toc_code ASC
        )
        SELECT
          MAX(pr.route_id)::int AS route_id,
          MAX(pr.slug) AS slug,
          MAX(pr.origin_tiploc) AS origin_tiploc,
          MAX(pr.dest_tiploc) AS dest_tiploc,
          MAX(pr.origin_name) AS origin_name,
          MAX(pr.dest_name) AS dest_name,
          MAX(cr.origin_crs) AS origin_crs,
          MAX(cr.dest_crs) AS dest_crs,
          cr.is_circular,
          MAX(rpt.toc_code) AS toc_code,
          COUNT(*)::int AS total_runs,
          COUNT(*) FILTER (
            WHERE (cr.actual_arrival IS NOT NULL AND cr.delay_min IS NOT NULL)
               OR (
                 (cr.is_cancelled OR cr.is_part_cancelled)
                 AND (
                   cr.actual_arrival IS NOT NULL
                   OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) IS NULL
                   OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) <= NOW()
                 )
               )
          )::int AS evaluated_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min IS NOT NULL)::int AS completed_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min > 0)::int AS delayed_runs,
          COALESCE(SUM(GREATEST(cr.delay_min, 0)) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min IS NOT NULL), 0)::int AS total_delay_min,
          COALESCE(MAX(cr.delay_min) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL), 0)::int AS max_delay_min,
          COUNT(*) FILTER (
            WHERE cr.is_cancelled
              AND (
                cr.actual_arrival IS NOT NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) IS NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) <= NOW()
              )
          )::int AS cancelled_runs,
          COUNT(*) FILTER (
            WHERE cr.is_part_cancelled
              AND (
                cr.actual_arrival IS NOT NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) IS NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) <= NOW()
              )
          )::int AS part_cancelled_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND NOT cr.is_part_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min <= 0)::int AS on_time_1m_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND NOT cr.is_part_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min <= 2)::int AS on_time_3m_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND NOT cr.is_part_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min <= 4)::int AS on_time_5m_runs,
          COUNT(*) FILTER (
            WHERE NOT cr.is_cancelled
              AND NOT cr.is_part_cancelled
              AND cr.actual_arrival IS NOT NULL
              AND (
                (cr.toc_code IN (${longDistSql}) AND cr.delay_min <= 9)
                OR (cr.toc_code NOT IN (${longDistSql}) AND cr.delay_min <= 4)
              )
          )::int AS ppm_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min >= 15)::int AS dr15_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min >= 30)::int AS dr30_runs,
          COUNT(*) FILTER (WHERE NOT cr.is_cancelled AND cr.actual_arrival IS NOT NULL AND cr.delay_min >= 60)::int AS dr60_runs,
          COUNT(*) FILTER (
            WHERE cr.delay_repay_eligible
              AND (
                cr.actual_arrival IS NOT NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) IS NULL
                OR COALESCE(cr.scheduled_arrival, cr.scheduled_departure) <= NOW()
              )
          )::int AS dr_eligible_runs,
          ROUND(AVG(cr.actual_duration_min) FILTER (WHERE NOT cr.is_cancelled AND NOT cr.is_part_cancelled AND cr.actual_duration_min > 0))::int AS avg_duration_min,
          ROUND(AVG(cr.scheduled_duration_min) FILTER (WHERE cr.scheduled_duration_min > 0))::int AS avg_scheduled_duration_min,
          ROUND(AVG(cr.carriage_count) FILTER (WHERE cr.has_plausible_cars))::int AS avg_carriages,
          ROUND(AVG(cr.total_seats) FILTER (WHERE cr.has_plausible_cars AND cr.total_seats > 0))::int AS avg_seats
        FROM canon_runs cr
        LEFT JOIN primary_route pr
          ON pr.canon_origin = cr.canon_origin
          AND pr.canon_dest = cr.canon_dest
          AND pr.is_circular = cr.is_circular
        LEFT JOIN route_primary_toc rpt
          ON rpt.canon_origin = cr.canon_origin
          AND rpt.canon_dest = cr.canon_dest
          AND rpt.is_circular = cr.is_circular
        GROUP BY cr.canon_origin, cr.canon_dest, cr.is_circular
        HAVING COUNT(*) FILTER (WHERE cr.is_cancelled OR cr.is_part_cancelled OR cr.actual_arrival IS NOT NULL) >= 1
        ORDER BY COUNT(*) DESC
        LIMIT 20
      `),
      db.execute(sql`
        SELECT
          sr.rid, sr.uid, sr.headcode, sr.service_date, sr.toc_code,
          sr.origin_tiploc, sr.dest_tiploc, sr.delay_min, sr.is_cancelled,
          sr.is_part_cancelled, sr.status, sr.scheduled_departure,
          sr.scheduled_arrival, sr.actual_arrival,
          sr.carriage_count, sr.total_seats, sr.unit_numbers, sr.defect_count,
          r.slug AS route_slug, r.origin_name, r.dest_name
        FROM service_runs sr
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE sr.train_class = ${matchedClass}
          AND sr.service_date >= ${cutoff}
          AND sr.service_date <= ${today}
          AND sr.toc_code NOT IN (${excludedTocs})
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
            sql`${consistAllocations.rid} IS NOT NULL`,
            sql`${consistAllocations.headcode} !~ '^[0345678]'`,
            sql`${consistAllocations.defectCount} > 0`,
            sql`${consistAllocations.serviceDate} >= ${cutoff}`,
            sql`${consistAllocations.serviceDate} <= ${today}`,
          ),
        )
        .orderBy(desc(consistAllocations.serviceDate))
        .limit(12),
    ]);

    const agg = aggRes.rows[0] as Record<string, unknown> | undefined;
    const totalRuns = Number(agg?.total_runs ?? 0);
    const evaluatedRuns = Number(agg?.evaluated_runs ?? 0);
    const completedRuns = Number(agg?.completed_runs ?? 0);
    const cancelledRuns = Number(agg?.cancelled_runs ?? 0);
    const partCancelledRuns = Number(agg?.part_cancelled_runs ?? 0);
    const dr15Runs = Number(agg?.dr15_runs ?? 0);
    const tocCodes = Array.isArray(agg?.toc_codes)
      ? (agg.toc_codes as string[])
      : [];
    const avgCarriages =
      agg?.avg_carriages != null ? Number(agg.avg_carriages) : null;
    const avgSeats = agg?.avg_seats != null ? Number(agg.avg_seats) : null;
    const dailyFormationCounts = Array.isArray(agg?.daily_formation_counts)
      ? (agg.daily_formation_counts as DailyFormationCountsMap[])
      : [];
    const formationSummary = summarizeObservedFormations(dailyFormationCounts, {
      avgCarriages,
      avgSeats,
    });

    const metrics = computeRollupMetrics({
      totalRuns,
      evaluatedRuns,
      completedRuns,
      onTime1mRuns: Number(agg?.on_time_1m_runs ?? 0),
      onTime3mRuns: Number(agg?.on_time_3m_runs ?? 0),
      onTime5mRuns: 0,
      ppmRuns: Number(agg?.ppm_runs ?? 0),
      totalDelayMin: Number(agg?.total_delay_min ?? 0),
      cancelledRuns,
      partCancelledRuns,
      drEligibleRuns: dr15Runs,
    });

    return {
      trainClass: matchedClass,
      slug: trainClassToSlug(matchedClass),
      fleetIds: Array.isArray(agg?.fleet_ids)
        ? (agg.fleet_ids as string[])
        : [],
      operators: tocCodes.map((c) => resolveOperator(c)),
      summary: {
        totalRuns,
        evaluatedRuns,
        onTime3mPct: metrics.onTime3mPct,
        ppmPct: metrics.ppmPct,
        avgDelayMin: metrics.avgDelayMin,
        cancelledRuns,
        partCancelledRuns,
        cancelRatePct: metrics.cancelRatePct,
        dr15Runs,
        avgCarriages,
        maxCarriages:
          agg?.max_carriages != null ? Number(agg.max_carriages) : null,
        avgSeats,
        maxSeats: agg?.max_seats != null ? Number(agg.max_seats) : null,
        formations: formationSummary.formations,
        primaryCarriages: formationSummary.primaryCarriages,
        primarySeats: formationSummary.primarySeats,
        totalDefects: Number(agg?.total_defects ?? 0),
        runsWithDefects: Number(agg?.runs_with_defects ?? 0),
      },
      topRoutes: (routesRes.rows as Array<Record<string, unknown>>).map((row) =>
        mapRouteLeaderboardRow(row),
      ),
      recentRuns: (runsRes.rows as Array<Record<string, unknown>>).map((row) => {
        const tocCode = String(row.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        const carriageCount =
          row.carriage_count != null ? Number(row.carriage_count) : null;
        const rawSeats =
          row.total_seats != null ? Number(row.total_seats) : null;
        const seatsValid = isPlausibleSeatCount({
          carriageCount,
          totalSeats: rawSeats,
          tocCode,
          trainClass: matchedClass,
        });
        const serviceDate = String(row.service_date);
        const isCancelled = Boolean(row.is_cancelled);
        const isPartCancelled = Boolean(row.is_part_cancelled);
        const status = resolveDisplayRunStatus(
          {
            status: String(row.status ?? "scheduled"),
            isCancelled,
            isPartCancelled,
            actualArrival: row.actual_arrival ? new Date(String(row.actual_arrival)) : null,
            scheduledArrival: row.scheduled_arrival
              ? new Date(String(row.scheduled_arrival))
              : null,
            scheduledDeparture: row.scheduled_departure
              ? new Date(String(row.scheduled_departure))
              : null,
            serviceDate,
          },
          today,
          now.getTime(),
        );
        return {
          rid: String(row.rid),
          uid: String(row.uid),
          headcode: row.headcode ? String(row.headcode) : null,
          serviceDate,
          tocCode,
          operatorShortName: op.shortName,
          routeSlug: row.route_slug ? String(row.route_slug) : null,
          originName: displayStationName(String(row.origin_tiploc), row.origin_name),
          destName: displayStationName(String(row.dest_tiploc), row.dest_name),
          delayMin: row.delay_min != null ? Number(row.delay_min) : null,
          isCancelled,
          isPartCancelled,
          status,
          carriageCount,
          totalSeats: seatsValid ? rawSeats : null,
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
    },
    { ttlSec: 180, swrSec: 600, shouldCache: (v) => v !== null },
  );
}

export interface RouteHeaderData {
  id: number;
  slug: string;
  originTiploc: string;
  destTiploc: string;
  originName: string;
  destName: string;
  originCrs: string | null;
  destCrs: string | null;
  isCircular: boolean;
}

export async function getRouteHeaderBySlug(
  slug: string,
): Promise<RouteHeaderData | null> {
  return cachedQuery(
    `header:route:${slug}`,
    async () => {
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

        const isCircular =
          route.isCircular || route.originTiploc === route.destTiploc;

        return {
          id: route.id,
          slug: route.slug,
          originTiploc: route.originTiploc,
          destTiploc: route.destTiploc,
          originName: displayStationName(route.originTiploc, route.originName),
          destName: displayStationName(route.destTiploc, route.destName),
          originCrs: route.originCrs,
          destCrs: route.destCrs,
          isCircular,
        };
      } catch {
        return null;
      }
    },
    { ttlSec: 300, swrSec: 600, shouldCache: (v) => v !== null },
  );
}

export interface TrainHeaderData {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operator: RailOperator;
  trainClass: string | null;
  originTiploc: string;
  originName: string;
  originCrs: string | null;
  destTiploc: string;
  destName: string;
  destCrs: string | null;
  scheduledDeparture: string | null;
  boardingDeparture: string | null;
  delayRepayEligible: boolean;
}

export async function getTrainHeaderById(
  id: string,
  rawFrom?: string | null,
): Promise<TrainHeaderData | null> {
  const cleanId = decodeURIComponent(id).trim();
  const cleanFrom = rawFrom?.trim().toUpperCase() || "";
  const today = getTodayUkDateStr();

  return cachedQuery(
    `header:train:${cleanId}:${cleanFrom}:${today}`,
    async () => {
      try {
        const excludedTocs = sqlExcludedTocs();
        const byRid = await db
          .select({
            rid: serviceRuns.rid,
            uid: serviceRuns.uid,
            headcode: serviceRuns.headcode,
            serviceDate: serviceRuns.serviceDate,
            tocCode: serviceRuns.tocCode,
            trainClass: serviceRuns.trainClass,
            originTiploc: serviceRuns.originTiploc,
            destTiploc: serviceRuns.destTiploc,
            scheduledDeparture: serviceRuns.scheduledDeparture,
            delayRepayEligible: serviceRuns.delayRepayEligible,
          })
          .from(serviceRuns)
          .where(
            and(
              eq(serviceRuns.rid, cleanId),
              sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
            ),
          )
          .limit(1);

        let targetRun = byRid[0];
        if (!targetRun) {
          const byUid = await db
            .select({
              rid: serviceRuns.rid,
              uid: serviceRuns.uid,
              headcode: serviceRuns.headcode,
              serviceDate: serviceRuns.serviceDate,
              tocCode: serviceRuns.tocCode,
              trainClass: serviceRuns.trainClass,
              originTiploc: serviceRuns.originTiploc,
              destTiploc: serviceRuns.destTiploc,
              scheduledDeparture: serviceRuns.scheduledDeparture,
              delayRepayEligible: serviceRuns.delayRepayEligible,
            })
            .from(serviceRuns)
            .where(
              and(
                eq(serviceRuns.uid, cleanId),
                sql`${serviceRuns.serviceDate} <= ${today}`,
                sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
              ),
            )
            .orderBy(desc(serviceRuns.serviceDate))
            .limit(1);
          targetRun = byUid[0];

          if (!targetRun) {
            const futureByUid = await db
              .select({
                rid: serviceRuns.rid,
                uid: serviceRuns.uid,
                headcode: serviceRuns.headcode,
                serviceDate: serviceRuns.serviceDate,
                tocCode: serviceRuns.tocCode,
                trainClass: serviceRuns.trainClass,
                originTiploc: serviceRuns.originTiploc,
                destTiploc: serviceRuns.destTiploc,
                scheduledDeparture: serviceRuns.scheduledDeparture,
                delayRepayEligible: serviceRuns.delayRepayEligible,
              })
              .from(serviceRuns)
              .where(
                and(
                  eq(serviceRuns.uid, cleanId),
                  sql`${serviceRuns.tocCode} NOT IN (${excludedTocs})`,
                ),
              )
              .orderBy(serviceRuns.serviceDate)
              .limit(1);
            targetRun = futureByUid[0];
          }
        }

        if (!targetRun) {
          const fallback = await getPlannedTrainFallback(cleanId);
          if (!fallback) return null;
          return {
            rid: fallback.latestRun.rid,
            uid: fallback.uid,
            headcode: fallback.headcode,
            serviceDate: fallback.latestRun.serviceDate,
            tocCode: fallback.operator.code,
            operator: fallback.operator,
            trainClass: fallback.latestRun.trainClass,
            originTiploc: fallback.originTiploc,
            originName: fallback.originName,
            originCrs: fallback.originCrs,
            destTiploc: fallback.destTiploc,
            destName: fallback.destName,
            destCrs: fallback.destCrs,
            scheduledDeparture: fallback.latestRun.scheduledDeparture,
            boardingDeparture: fallback.latestRun.scheduledDeparture,
            delayRepayEligible: fallback.latestRun.delayRepayEligible,
          };
        }

        const originSt = resolveStation(targetRun.originTiploc);
        const destSt = resolveStation(targetRun.destTiploc);
        const scheduledDeparture =
          targetRun.scheduledDeparture?.toISOString() ?? null;
        let boardingDeparture = scheduledDeparture;

        if (cleanFrom) {
          const fromTiplocs = getTiplocsForStationCode(cleanFrom);
          if (
            fromTiplocs.length > 0 &&
            !fromTiplocs.includes(targetRun.originTiploc)
          ) {
            const stopRows = await db
              .select({
                scheduledDep: serviceStops.scheduledDep,
                scheduledArr: serviceStops.scheduledArr,
              })
              .from(serviceStops)
              .where(
                and(
                  eq(serviceStops.rid, targetRun.rid),
                  inArray(serviceStops.tiploc, fromTiplocs),
                ),
              )
              .limit(1);
            const stopTs = stopRows[0]?.scheduledDep ?? stopRows[0]?.scheduledArr;
            if (stopTs) {
              boardingDeparture = stopTs.toISOString();
            }
          }
        }

        return {
          rid: targetRun.rid,
          uid: targetRun.uid,
          headcode: targetRun.headcode,
          serviceDate: targetRun.serviceDate,
          tocCode: canonicalizeTocCode(targetRun.tocCode),
          operator: resolveOperator(targetRun.tocCode),
          trainClass: targetRun.trainClass,
          originTiploc: targetRun.originTiploc,
          originName: originSt.name,
          originCrs: originSt.crs,
          destTiploc: targetRun.destTiploc,
          destName: destSt.name,
          destCrs: destSt.crs,
          scheduledDeparture,
          boardingDeparture,
          delayRepayEligible: targetRun.delayRepayEligible,
        };
      } catch {
        return null;
      }
    },
    { ttlSec: 120, swrSec: 300, shouldCache: (v) => v !== null },
  );
}

export async function resolveTrainClassSlug(
  slug: string,
): Promise<{ slug: string; trainClass: string } | null> {
  const cleanSlug = decodeURIComponent(slug).trim().toLowerCase();
  if (!cleanSlug) return null;

  const allClasses = await cachedQuery(
    "fleet:distinct-classes",
    async () => {
      const classNamesRes = await db.execute(sql`
        SELECT DISTINCT train_class
        FROM daily_fleet_stats
      `);
      return (classNamesRes.rows as Array<{ train_class: string }>).map(
        (r) => r.train_class,
      );
    },
    { ttlSec: 600, swrSec: 1200 },
  );

  const matched = allClasses.find(
    (c) => trainClassToSlug(c) === cleanSlug || c.toLowerCase() === cleanSlug,
  );
  if (!matched) return null;

  return { slug: trainClassToSlug(matched), trainClass: matched };
}

void inArray;
