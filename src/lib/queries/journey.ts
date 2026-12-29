import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import {
  computeDelayRepay,
  getTodayUkDateStr,
  isFutureService,
  isLongDistanceOperator,
  LONG_DISTANCE_TOC_CODES,
  resolveOperator,
  type DelayRepayTier,
  type RailOperator,
} from "@/lib/rail/operators";
import { isPlausibleSeatCount } from "@/lib/rail/consist-validation";
import { resolveReason } from "@/lib/rail/reasons";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
} from "@/lib/rail/stations";
import {
  computeDayCadence,
  parseDateParam,
  type DayCadenceSummary,
} from "@/lib/rail/cadence";
import { getCutoffDateStr, sqlExcludedTocs, type TimeWindow } from "./leaderboards";
import { getPlannedServicesForJourneyDate } from "./planned-timetables";
import { resolveDisplayRunStatus } from "./profiles";
import { getUidEnrichmentMap } from "./board";
import { classifyFormationDelta, type FormationDeltaStatus } from "@/lib/rail/intelligence";

export interface JourneyStationRef {
  code: string;
  tiploc: string;
  name: string;
  crs: string | null;
}

export interface JourneyServiceRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  delayRepayThresholdMin: 15 | 30 | 60;
  claimUrl: string;
  routeSlug: string | null;
  isExactRoute: boolean;
  trainOriginName: string;
  trainDestName: string;
  scheduledDeparture: string | null;
  actualDeparture: string | null;
  scheduledArrival: string | null;
  actualArrival: string | null;
  depPlatform: string | null;
  arrPlatform: string | null;
  scheduledDurationMin: number | null;
  actualDurationMin: number | null;
  arrivalDelayMin: number | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  reasonText: string | null;
  delayRepayTier: DelayRepayTier;
  delayRepayEligible: boolean;
  trainClass: string | null;
  carriageCount: number | null;
  totalSeats: number | null;
  usualCarriages?: number | null;
  carriageSamples?: number;
  formationDelta?: FormationDeltaStatus | null;
  uidPpmPct?: number | null;
  uidAvgDelayMin?: number | null;
  uidEvaluatedRuns?: number;
  depPlatformSource?: "live" | "scheduled" | null;
  status: string;
  isFuture?: boolean;
}

export interface JourneyOperatorSummary {
  operator: RailOperator;
  totalRuns: number;
  evaluatedRuns: number;
  drEligibleRuns: number;
  avgDelayMin: number;
  ppmPct: number;
}

export interface JourneyLookupSummary {
  totalRuns: number;
  evaluatedRuns: number;
  onTime3mPct: number;
  ppmPct: number;
  avgDelayMin: number;
  maxDelayMin: number;
  cancelledRuns: number;
  partCancelledRuns: number;
  cancelRatePct: number;
  drEligibleRuns: number;
  dr15Runs: number;
  dr30Runs: number;
  dr60Runs: number;
  drEligiblePct: number;
  avgDurationMin: number | null;
  avgScheduledDurationMin: number | null;
}

export interface JourneyLookupResult {
  from: JourneyStationRef;
  to: JourneyStationRef;
  date: string | null;
  mode: "day" | "window";
  scheduleSource: "live" | "planned";
  todayUk: string;
  nowIso: string;
  window: TimeWindow;
  exactRouteSlug: string | null;
  cadence: DayCadenceSummary | null;
  services: JourneyServiceRow[];
  summary: JourneyLookupSummary;
  operators: JourneyOperatorSummary[];
}

export function summarizeJourneyServices(rows: JourneyServiceRow[]): {
  summary: JourneyLookupSummary;
  operators: JourneyOperatorSummary[];
} {
  let evaluatedRuns = 0;
  let completedRuns = 0;
  let onTime3mRuns = 0;
  let ppmRuns = 0;
  let totalDelayMin = 0;
  let maxDelayMin = 0;
  let cancelledRuns = 0;
  let partCancelledRuns = 0;
  let drEligibleRuns = 0;
  let dr15Runs = 0;
  let dr30Runs = 0;
  let dr60Runs = 0;
  let actualDurationSum = 0;
  let actualDurationCount = 0;
  let schedDurationSum = 0;
  let schedDurationCount = 0;

  const byOperator = new Map<
    string,
    {
      operator: RailOperator;
      totalRuns: number;
      evaluatedRuns: number;
      completedRuns: number;
      ppmRuns: number;
      totalDelayMin: number;
      drEligibleRuns: number;
    }
  >();

  for (const r of rows) {
    const op = resolveOperator(r.tocCode);
    const bucket = byOperator.get(op.code) ?? {
      operator: op,
      totalRuns: 0,
      evaluatedRuns: 0,
      completedRuns: 0,
      ppmRuns: 0,
      totalDelayMin: 0,
      drEligibleRuns: 0,
    };
    bucket.totalRuns += 1;

    const isCompleted =
      !r.isCancelled && r.actualArrival != null && r.arrivalDelayMin != null;
    const isDueCancelled = r.isCancelled && !r.isFuture;
    const isDuePartCancelled = r.isPartCancelled && !r.isFuture;
    const isEvaluated = isDueCancelled || isDuePartCancelled || isCompleted;

    if (isDueCancelled) cancelledRuns += 1;
    if (isDuePartCancelled) partCancelledRuns += 1;

    if (isEvaluated) {
      evaluatedRuns += 1;
      bucket.evaluatedRuns += 1;
    }

    if (isCompleted && r.arrivalDelayMin != null) {
      completedRuns += 1;
      bucket.completedRuns += 1;
      const delay = Math.max(0, r.arrivalDelayMin);
      totalDelayMin += delay;
      bucket.totalDelayMin += delay;
      if (delay > maxDelayMin) maxDelayMin = delay;

      if (!r.isPartCancelled) {
        if (r.arrivalDelayMin <= 2) onTime3mRuns += 1;
        const ppmThreshold = isLongDistanceOperator(r.tocCode) ? 9 : 4;
        if (r.arrivalDelayMin <= ppmThreshold) {
          ppmRuns += 1;
          bucket.ppmRuns += 1;
        }
      }

      if (r.arrivalDelayMin >= 15) dr15Runs += 1;
      if (r.arrivalDelayMin >= 30) dr30Runs += 1;
      if (r.arrivalDelayMin >= 60) dr60Runs += 1;
    }

    if (r.delayRepayEligible && !r.isFuture) {
      drEligibleRuns += 1;
      bucket.drEligibleRuns += 1;
    }

    if (!r.isCancelled && r.actualDurationMin != null && r.actualDurationMin > 0) {
      actualDurationSum += r.actualDurationMin;
      actualDurationCount += 1;
    }
    if (r.scheduledDurationMin != null && r.scheduledDurationMin > 0) {
      schedDurationSum += r.scheduledDurationMin;
      schedDurationCount += 1;
    }

    byOperator.set(op.code, bucket);
  }

  const weightedCancels = cancelledRuns + 0.5 * partCancelledRuns;

  const summary: JourneyLookupSummary = {
    totalRuns: rows.length,
    evaluatedRuns,
    onTime3mPct:
      evaluatedRuns > 0
        ? Number(((onTime3mRuns / evaluatedRuns) * 100).toFixed(1))
        : 0,
    ppmPct:
      evaluatedRuns > 0
        ? Number(((ppmRuns / evaluatedRuns) * 100).toFixed(1))
        : 0,
    avgDelayMin:
      completedRuns > 0
        ? Number((totalDelayMin / completedRuns).toFixed(1))
        : 0,
    maxDelayMin,
    cancelledRuns,
    partCancelledRuns,
    cancelRatePct:
      evaluatedRuns > 0
        ? Number(((weightedCancels / evaluatedRuns) * 100).toFixed(1))
        : 0,
    drEligibleRuns,
    dr15Runs,
    dr30Runs,
    dr60Runs,
    drEligiblePct:
      evaluatedRuns > 0
        ? Number(((drEligibleRuns / evaluatedRuns) * 100).toFixed(1))
        : 0,
    avgDurationMin:
      actualDurationCount > 0
        ? Math.round(actualDurationSum / actualDurationCount)
        : null,
    avgScheduledDurationMin:
      schedDurationCount > 0
        ? Math.round(schedDurationSum / schedDurationCount)
        : null,
  };

  const operators: JourneyOperatorSummary[] = Array.from(byOperator.values())
    .sort((a, b) => b.totalRuns - a.totalRuns)
    .map((b) => ({
      operator: b.operator,
      totalRuns: b.totalRuns,
      evaluatedRuns: b.evaluatedRuns,
      drEligibleRuns: b.drEligibleRuns,
      avgDelayMin:
        b.completedRuns > 0
          ? Number((b.totalDelayMin / b.completedRuns).toFixed(1))
          : 0,
      ppmPct:
        b.evaluatedRuns > 0
          ? Number(((b.ppmRuns / b.evaluatedRuns) * 100).toFixed(1))
          : 0,
    }));

  return { summary, operators };
}

function diffMinutes(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
  const mins = Math.round((endMs - startMs) / 60_000);
  return mins >= 1 && mins <= 1440 ? mins : null;
}

function toIsoStringOrNull(val: unknown): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function getJourneyLookup({
  fromQuery,
  toQuery,
  date,
  window,
  mode,
}: {
  fromQuery: string;
  toQuery: string;
  date?: string;
  window?: TimeWindow;
  mode?: "day" | "window";
}): Promise<JourneyLookupResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;
  const validDate = parseDateParam(date);
  const effectiveMode: "day" | "window" =
    validDate || mode === "day" || (!mode && !window) ? "day" : "window";
  const effectiveWindow: TimeWindow = window ?? "7d";
  const now = new Date();
  const today = getTodayUkDateStr(now);
  const effectiveDate = effectiveMode === "day" ? (validDate ?? today) : null;

  return cachedQuery(
    `journey:${fromCode.toUpperCase()}:${toCode.toUpperCase()}:${effectiveMode}:${effectiveDate ?? effectiveWindow}:${today}`,
    () =>
      loadJourneyLookup(
        fromResolved,
        toResolved,
        fromCode,
        toCode,
        effectiveDate,
        effectiveMode,
        effectiveWindow,
        today,
        now,
      ),
    { ttlSec: 60, swrSec: 180 },
  );
}

async function loadJourneyLookup(
  fromResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  toResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  fromCode: string,
  toCode: string,
  effectiveDate: string | null,
  effectiveMode: "day" | "window",
  window: TimeWindow,
  today: string,
  now: Date,
): Promise<JourneyLookupResult | null> {
  const cutoff = getCutoffDateStr(window);

  const fromTiplocs = getTiplocsForStationCode(fromCode);
  const toTiplocs = getTiplocsForStationCode(toCode);
  const fromTiplocSet = new Set(fromTiplocs);
  const toTiplocSet = new Set(toTiplocs);

  const fromTiplocSql = sql.join(
    fromTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const toTiplocSql = sql.join(
    toTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );

  const dateFilterSql =
    effectiveMode === "day" && effectiveDate
      ? sql`s1.service_date = ${effectiveDate}`
      : sql`s1.service_date >= ${cutoff} AND s1.service_date <= ${today}`;
  const orderLimitSql =
    effectiveMode === "day"
      ? sql`ORDER BY dep_scheduled ASC NULLS LAST LIMIT 500`
      : sql`ORDER BY service_date DESC, dep_scheduled DESC NULLS LAST LIMIT 200`;

  const fromRef: JourneyStationRef = {
    code: fromCode,
    tiploc: fromResolved.tiploc,
    name: fromResolved.name,
    crs: fromResolved.crs,
  };
  const toRef: JourneyStationRef = {
    code: toCode,
    tiploc: toResolved.tiploc,
    name: toResolved.name,
    crs: toResolved.crs,
  };

  let exactRouteSlug: string | null = null;
  const services: JourneyServiceRow[] = [];
  let summaryFromAll: {
    summary: JourneyLookupSummary;
    operators: JourneyOperatorSummary[];
  } | null = null;

  const excludedTocs = sqlExcludedTocs();
  const longDistSql = sql.join(
    LONG_DISTANCE_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );
  try {
    const runAggQuery = () =>
      db.execute(sql`
        WITH matched AS (
          SELECT DISTINCT ON (sr.rid)
            sr.service_date,
            sr.toc_code,
            (sr.is_cancelled OR s1.is_cancelled OR s2.is_cancelled) AS seg_cancelled,
            COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
            COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
            COALESCE(s2.scheduled_arr, s2.scheduled_dep) AS arr_scheduled,
            COALESCE(s2.actual_arr, s2.actual_dep) AS arr_actual,
            COALESCE(s2.delay_arr_min, s2.delay_dep_min) AS arr_delay_min
          FROM service_stops s1
          INNER JOIN service_stops s2
            ON s2.rid = s1.rid
            AND s2.stop_seq > s1.stop_seq
            AND s2.service_date = s1.service_date
          INNER JOIN service_runs sr ON sr.rid = s1.rid
          WHERE s1.tiploc IN (${fromTiplocSql})
            AND s2.tiploc IN (${toTiplocSql})
            AND ${dateFilterSql}
            AND sr.toc_code NOT IN (${excludedTocs})
          ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
        )
        SELECT
          toc_code,
          COUNT(*)::int AS total_runs,
          COUNT(*) FILTER (
            WHERE (
              seg_cancelled
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
            ) OR (arr_actual IS NOT NULL AND arr_delay_min IS NOT NULL)
          )::int AS evaluated_runs,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min IS NOT NULL)::int AS completed_runs,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min IS NOT NULL AND arr_delay_min <= 2)::int AS on_time_3m_runs,
          COUNT(*) FILTER (
            WHERE NOT seg_cancelled
              AND arr_actual IS NOT NULL
              AND arr_delay_min IS NOT NULL
              AND (
                (toc_code IN (${longDistSql}) AND arr_delay_min <= 9)
                OR (toc_code NOT IN (${longDistSql}) AND arr_delay_min <= 4)
              )
          )::int AS ppm_runs,
          COUNT(*) FILTER (
            WHERE seg_cancelled
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
          )::int AS cancelled_runs,
          COALESCE(SUM(GREATEST(arr_delay_min, 0)) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min IS NOT NULL), 0)::int AS total_delay_min,
          COALESCE(MAX(GREATEST(arr_delay_min, 0)) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min IS NOT NULL), 0)::int AS max_delay_min,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min >= 15)::int AS dr15_runs,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min >= 30)::int AS dr30_runs,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND arr_delay_min >= 60)::int AS dr60_runs,
          COUNT(*) FILTER (
            WHERE NOT seg_cancelled
              AND arr_actual IS NOT NULL
              AND arr_delay_min >= 15
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
          )::int AS dr15_due_runs,
          COUNT(*) FILTER (
            WHERE NOT seg_cancelled
              AND arr_actual IS NOT NULL
              AND arr_delay_min >= 30
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
          )::int AS dr30_due_runs,
          COUNT(*) FILTER (
            WHERE NOT seg_cancelled
              AND arr_actual IS NOT NULL
              AND arr_delay_min >= 60
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
          )::int AS dr60_due_runs,
          COUNT(*) FILTER (
            WHERE seg_cancelled
              AND (COALESCE(arr_scheduled, dep_scheduled) IS NULL OR COALESCE(arr_scheduled, dep_scheduled) <= NOW())
          )::int AS dr_cancel_due_runs,
          COALESCE(SUM(EXTRACT(EPOCH FROM (arr_actual - dep_actual)) / 60.0) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND dep_actual IS NOT NULL AND arr_actual > dep_actual), 0)::float AS actual_dur_sum,
          COUNT(*) FILTER (WHERE NOT seg_cancelled AND arr_actual IS NOT NULL AND dep_actual IS NOT NULL AND arr_actual > dep_actual)::int AS actual_dur_cnt,
          COALESCE(SUM(EXTRACT(EPOCH FROM (arr_scheduled - dep_scheduled)) / 60.0) FILTER (WHERE arr_scheduled IS NOT NULL AND dep_scheduled IS NOT NULL AND arr_scheduled > dep_scheduled), 0)::float AS sched_dur_sum,
          COUNT(*) FILTER (WHERE arr_scheduled IS NOT NULL AND dep_scheduled IS NOT NULL AND arr_scheduled > dep_scheduled)::int AS sched_dur_cnt
        FROM matched
        GROUP BY toc_code
      `);

    const [routeRes, callsRes, initialAggRes] = await Promise.all([
      db.execute(sql`
        SELECT slug
        FROM routes
        WHERE origin_tiploc IN (${fromTiplocSql})
          AND dest_tiploc IN (${toTiplocSql})
        ORDER BY id ASC
        LIMIT 1
      `),
      db.execute(sql`
        WITH matched AS (
          SELECT DISTINCT ON (sr.rid)
            sr.rid,
            sr.uid,
            sr.headcode,
            sr.service_date,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.is_cancelled AS run_cancelled,
            sr.is_part_cancelled,
            sr.cancel_reason_code,
            sr.late_reason_code,
            sr.carriage_count,
            sr.total_seats,
            sr.train_class,
            sr.status,
            r.slug AS route_slug,
            r.origin_name AS route_origin_name,
            r.dest_name AS route_dest_name,
            COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
            COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
            s1.platform AS dep_platform,
            s1.is_cancelled AS dep_cancelled,
            COALESCE(s2.scheduled_arr, s2.scheduled_dep) AS arr_scheduled,
            COALESCE(s2.actual_arr, s2.actual_dep) AS arr_actual,
            s2.delay_arr_min AS arr_delay_min,
            s2.delay_dep_min AS arr_fallback_delay_min,
            s2.platform AS arr_platform,
            s2.is_cancelled AS arr_cancelled
          FROM service_stops s1
          INNER JOIN service_stops s2
            ON s2.rid = s1.rid
            AND s2.stop_seq > s1.stop_seq
            AND s2.service_date = s1.service_date
          INNER JOIN service_runs sr ON sr.rid = s1.rid
          LEFT JOIN routes r ON r.id = sr.route_id
          WHERE s1.tiploc IN (${fromTiplocSql})
            AND s2.tiploc IN (${toTiplocSql})
            AND ${dateFilterSql}
            AND sr.toc_code NOT IN (${excludedTocs})
          ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
        )
        SELECT *
        FROM matched
        ${orderLimitSql}
      `),
      // Day mode usually has <500 rows, so summarize from callsRes to avoid a duplicate self-join
      effectiveMode === "window" ? runAggQuery() : Promise.resolve(null),
    ]);

    const aggRes =
      initialAggRes ??
      (callsRes.rows.length >= 500 ? await runAggQuery() : { rows: [] });

    exactRouteSlug =
      (routeRes.rows[0] as { slug?: string } | undefined)?.slug ?? null;

    if (aggRes.rows.length > 0) {
      let totalRuns = 0;
      let evaluatedRuns = 0;
      let completedRuns = 0;
      let onTime3mRuns = 0;
      let ppmRuns = 0;
      let cancelledRuns = 0;
      let totalDelayMin = 0;
      let maxDelayMin = 0;
      let dr15Runs = 0;
      let dr30Runs = 0;
      let dr60Runs = 0;
      let drEligibleRuns = 0;
      let actualDurSum = 0;
      let actualDurCnt = 0;
      let schedDurSum = 0;
      let schedDurCnt = 0;
      const byOp = new Map<
        string,
        {
          operator: RailOperator;
          totalRuns: number;
          evaluatedRuns: number;
          completedRuns: number;
          ppmRuns: number;
          cancelledRuns: number;
          drEligibleRuns: number;
          totalDelayMin: number;
        }
      >();

      for (const r of aggRes.rows as Array<Record<string, unknown>>) {
        const tocCode = String(r.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        const tocTotal = Number(r.total_runs ?? 0);
        const tocEval = Number(r.evaluated_runs ?? 0);
        const tocComp = Number(r.completed_runs ?? 0);
        const tocCanc = Number(r.cancelled_runs ?? 0);
        const tocDelay = Number(r.total_delay_min ?? 0);
        const tocDrElig =
          Number(r.dr_cancel_due_runs ?? 0) +
          (op.delayRepayMin <= 15
            ? Number(r.dr15_due_runs ?? 0)
            : op.delayRepayMin <= 30
              ? Number(r.dr30_due_runs ?? 0)
              : Number(r.dr60_due_runs ?? 0));

        totalRuns += tocTotal;
        evaluatedRuns += tocEval;
        completedRuns += tocComp;
        onTime3mRuns += Number(r.on_time_3m_runs ?? 0);
        ppmRuns += Number(r.ppm_runs ?? 0);
        cancelledRuns += tocCanc;
        totalDelayMin += tocDelay;
        maxDelayMin = Math.max(maxDelayMin, Number(r.max_delay_min ?? 0));
        dr15Runs += Number(r.dr15_runs ?? 0);
        dr30Runs += Number(r.dr30_runs ?? 0);
        dr60Runs += Number(r.dr60_runs ?? 0);
        drEligibleRuns += tocDrElig;
        actualDurSum += Number(r.actual_dur_sum ?? 0);
        actualDurCnt += Number(r.actual_dur_cnt ?? 0);
        schedDurSum += Number(r.sched_dur_sum ?? 0);
        schedDurCnt += Number(r.sched_dur_cnt ?? 0);

        const bucket = byOp.get(op.code) ?? {
          operator: op,
          totalRuns: 0,
          evaluatedRuns: 0,
          completedRuns: 0,
          ppmRuns: 0,
          cancelledRuns: 0,
          drEligibleRuns: 0,
          totalDelayMin: 0,
        };
        bucket.totalRuns += tocTotal;
        bucket.evaluatedRuns += tocEval;
        bucket.completedRuns += tocComp;
        bucket.ppmRuns += Number(r.ppm_runs ?? 0);
        bucket.cancelledRuns += tocCanc;
        bucket.drEligibleRuns += tocDrElig;
        bucket.totalDelayMin += tocDelay;
        byOp.set(op.code, bucket);
      }

      const operators: JourneyOperatorSummary[] = Array.from(byOp.values())
        .map((b) => ({
          operator: b.operator,
          totalRuns: b.totalRuns,
          evaluatedRuns: b.evaluatedRuns,
          ppmPct:
            b.evaluatedRuns > 0
              ? Number(((b.ppmRuns / b.evaluatedRuns) * 100).toFixed(1))
              : 0,
          avgDelayMin:
            b.completedRuns > 0
              ? Number((b.totalDelayMin / b.completedRuns).toFixed(1))
              : 0,
          cancelledRuns: b.cancelledRuns,
          drEligibleRuns: b.drEligibleRuns,
        }))
        .sort((a, b) => b.totalRuns - a.totalRuns);

      summaryFromAll = {
        summary: {
          totalRuns,
          evaluatedRuns,
          onTime3mPct:
            evaluatedRuns > 0
              ? Number(((onTime3mRuns / evaluatedRuns) * 100).toFixed(1))
              : 0,
          ppmPct:
            evaluatedRuns > 0
              ? Number(((ppmRuns / evaluatedRuns) * 100).toFixed(1))
              : 0,
          avgDelayMin:
            completedRuns > 0
              ? Number((totalDelayMin / completedRuns).toFixed(1))
              : 0,
          maxDelayMin,
          cancelledRuns,
          partCancelledRuns: 0,
          cancelRatePct:
            evaluatedRuns > 0
              ? Number(((cancelledRuns / evaluatedRuns) * 100).toFixed(1))
              : 0,
          dr15Runs,
          dr30Runs,
          dr60Runs,
          drEligibleRuns,
          drEligiblePct:
            evaluatedRuns > 0
              ? Number(((drEligibleRuns / evaluatedRuns) * 100).toFixed(1))
              : 0,
          avgDurationMin:
            actualDurCnt > 0 ? Math.round(actualDurSum / actualDurCnt) : null,
          avgScheduledDurationMin:
            schedDurCnt > 0 ? Math.round(schedDurSum / schedDurCnt) : null,
        },
        operators,
      };
    }

    for (const row of callsRes.rows as Array<Record<string, unknown>>) {
      const tocCode = String(row.toc_code ?? "UNK");
      const op = resolveOperator(tocCode);
      const isCancelled = Boolean(
        row.run_cancelled || row.dep_cancelled || row.arr_cancelled,
      );
      const isPartCancelled = false;

      const scheduledDeparture = toIsoStringOrNull(row.dep_scheduled);
      const actualDeparture = toIsoStringOrNull(row.dep_actual);
      const scheduledArrival = toIsoStringOrNull(row.arr_scheduled);
      const actualArrival = toIsoStringOrNull(row.arr_actual);

      const rawArrDelay =
        row.arr_delay_min != null
          ? Number(row.arr_delay_min)
          : row.arr_fallback_delay_min != null
            ? Number(row.arr_fallback_delay_min)
            : null;
      const arrivalDelayMin = isCancelled ? null : rawArrDelay;
      const dr = computeDelayRepay(arrivalDelayMin, isCancelled, tocCode);

      const scheduledDurationMin = diffMinutes(scheduledDeparture, scheduledArrival);
      const actualDurationMin = isCancelled
        ? null
        : diffMinutes(actualDeparture, actualArrival);

      const reasonCode =
        isCancelled || isPartCancelled
          ? (row.cancel_reason_code ?? row.late_reason_code)
          : row.late_reason_code;
      const reasonText =
        reasonCode != null
          ? resolveReason(
              Number(reasonCode),
              isCancelled || isPartCancelled ? "cancel" : "late",
            )
          : null;

      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      const isExactRoute =
        fromTiplocSet.has(originTiploc) && toTiplocSet.has(destTiploc);

      if (!exactRouteSlug && isExactRoute && row.route_slug) {
        exactRouteSlug = String(row.route_slug);
      }

      const trainClass = row.train_class ? String(row.train_class) : null;
      const carriageCount =
        row.carriage_count != null ? Number(row.carriage_count) : null;
      const rawSeats = row.total_seats != null ? Number(row.total_seats) : null;
      const seatsValid = isPlausibleSeatCount({
        carriageCount,
        totalSeats: rawSeats,
        tocCode,
        trainClass,
      });
      const serviceDateStr = String(row.service_date);
      const displayStatus = resolveDisplayRunStatus(
        {
          status: String(row.status ?? "scheduled"),
          isCancelled,
          isPartCancelled,
          actualArrival,
          scheduledArrival,
          scheduledDeparture,
          serviceDate: serviceDateStr,
        },
        today,
        now.getTime(),
      );

      services.push({
        rid: String(row.rid),
        uid: String(row.uid),
        headcode: row.headcode ? String(row.headcode) : null,
        serviceDate: serviceDateStr,
        tocCode,
        operatorName: op.name,
        operatorShortName: op.shortName,
        delayRepayThresholdMin: op.delayRepayMin,
        claimUrl: op.claimUrl,
        routeSlug: row.route_slug ? String(row.route_slug) : null,
        isExactRoute,
        trainOriginName: originTiploc
          ? displayStationName(originTiploc, row.route_origin_name)
          : resolveStation(fromResolved.tiploc).name,
        trainDestName: destTiploc
          ? displayStationName(destTiploc, row.route_dest_name)
          : resolveStation(toResolved.tiploc).name,
        scheduledDeparture,
        actualDeparture,
        scheduledArrival,
        actualArrival,
        depPlatform: row.dep_platform ? String(row.dep_platform) : null,
        arrPlatform: row.arr_platform ? String(row.arr_platform) : null,
        scheduledDurationMin,
        actualDurationMin,
        arrivalDelayMin,
        isCancelled,
        isPartCancelled,
        reasonText,
        delayRepayTier: dr.tier,
        delayRepayEligible: dr.eligible,
        trainClass,
        carriageCount,
        totalSeats: seatsValid ? rawSeats : null,
        status: displayStatus,
        isFuture: isFutureService(serviceDateStr, scheduledDeparture, now),
      });
    }
  } catch {
    // Graceful empty fallback if DB is unreachable or unseeded
  }

  let scheduleSource: "live" | "planned" = "live";
  if (
    effectiveMode === "day" &&
    effectiveDate &&
    effectiveDate >= today &&
    services.length === 0
  ) {
    const planned = await getPlannedServicesForJourneyDate({
      fromTiploc: fromResolved.tiploc,
      toTiploc: toResolved.tiploc,
      fromTiplocs,
      toTiplocs,
      selectedDate: effectiveDate,
    });
    if (planned.length > 0) {
      services.push(...planned);
      scheduleSource = "planned";
      if (!exactRouteSlug) {
        exactRouteSlug = planned.find((s) => s.isExactRoute && s.routeSlug)?.routeSlug ?? null;
      }
    }
  }

  if (services.length > 0) {
    const enrichmentMap = await getUidEnrichmentMap({
      uids: services.map((s) => s.uid),
      beforeDate: effectiveDate ?? today,
      stationTiplocs: fromTiplocs,
    });
    for (const s of services) {
      const info = enrichmentMap.get(s.uid);
      if (!s.depPlatform && info?.scheduledPlatform) {
        s.depPlatform = info.scheduledPlatform;
        s.depPlatformSource = "scheduled";
      } else if (s.depPlatform) {
        s.depPlatformSource = scheduleSource === "planned" ? "scheduled" : "live";
      } else {
        s.depPlatformSource = null;
      }
      const delta = classifyFormationDelta(
        s.carriageCount,
        info?.usualCarriages ?? null,
        info?.carriageSamples ?? 0,
      );
      s.usualCarriages = info?.usualCarriages ?? null;
      s.carriageSamples = info?.carriageSamples ?? 0;
      s.formationDelta = delta?.status ?? null;
      s.uidPpmPct = info?.ppmPct ?? null;
      s.uidAvgDelayMin = info?.avgDelayMin ?? null;
      s.uidEvaluatedRuns = info?.evaluatedRuns ?? 0;
    }
  }

  const { summary, operators } =
    scheduleSource === "planned" || !summaryFromAll
      ? summarizeJourneyServices(services)
      : summaryFromAll;
  const cadence =
    effectiveMode === "day" ? computeDayCadence(services) : null;

  return {
    from: fromRef,
    to: toRef,
    date: effectiveDate,
    mode: effectiveMode,
    scheduleSource,
    todayUk: today,
    nowIso: now.toISOString(),
    window,
    exactRouteSlug,
    cadence,
    services,
    summary,
    operators,
  };
}
