import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { workerHeartbeats } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import {
  getCityTiplocs,
  getSiteCityById,
  parseSiteCityId,
} from "@/lib/rail/cities";
import {
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "@/lib/rail/consist-validation";
import {
  summarizeObservedFormations,
  type DailyFormationCountsMap,
  type ObservedFormation,
} from "@/lib/rail/formations";
import {
  EXCLUDED_TOC_CODES,
  getTodayUkDateStr,
  offsetUkDateStr,
  resolveOperator,
} from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import { buildCorridorSlug } from "@/lib/saved-rail";
import {
  displayStationName,
  isClosedStationCrs,
  isNationalRailCrs,
  resolveStation,
  resolveStationByCode,
  TIPLOC_OVERRIDES,
} from "@/lib/rail/stations";

export type TimeWindow = "24h" | "7d" | "30d" | "90d";

export function parseTimeWindow(raw: string | string[] | undefined): TimeWindow {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (val === "24h" || val === "7d" || val === "30d" || val === "90d") {
    return val;
  }
  return "7d";
}

export function windowToDays(window: TimeWindow): number {
  switch (window) {
    case "24h":
      return 1;
    case "7d":
      return 7;
    case "30d":
      return 30;
    case "90d":
      return 90;
  }
}

export function getCutoffDateStr(window: TimeWindow): string {
  return offsetUkDateStr(-(windowToDays(window) - 1));
}

export function sqlExcludedTocs(): SQL {
  return sql.join(
    EXCLUDED_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );
}

function sqlCityTiplocArray(tiplocs: string[]): SQL {
  return sql`ARRAY[${sql.join(
    tiplocs.map((t) => sql`${t}`),
    sql`, `,
  )}]::text[]`;
}

/**
 * Excludes historical partial-outage days where fewer than 35% of network
 * services had evaluated actuals (preventing pre-planned schedule cancellations
 * from spiking KPI cancellation rates), while always keeping `today`.
 */
export function sqlValidStatDateClause(dateColumn: SQL, today: string): SQL {
  const excludedTocs = sqlExcludedTocs();
  return sql`(${dateColumn} = ${today} OR ${dateColumn} IN (
    SELECT _vd.stat_date
    FROM daily_operator_stats _vd
    WHERE _vd.stat_date <= ${today}
      AND _vd.toc_code NOT IN (${excludedTocs})
    GROUP BY _vd.stat_date
    HAVING SUM(_vd.evaluated_runs)::float / NULLIF(SUM(_vd.total_runs), 0) >= 0.35
  ))`;
}

export function effectiveStationCrsSql(columnRef: SQL = sql`tiploc`, crsRef: SQL = sql`crs`): SQL {
  const whenClauses = Object.entries(TIPLOC_OVERRIDES)
    .filter(([, entry]) => Boolean(entry.crs))
    .map(([tiploc, entry]) => sql`WHEN ${columnRef} = ${tiploc} THEN ${entry.crs}`);
  if (whenClauses.length === 0) return crsRef;
  return sql`CASE ${sql.join(whenClauses, sql` `)} ELSE ${crsRef} END`;
}

export interface DailyStationTotalRow {
  active_days?: number;
  full_days?: number;
  full_day_calls?: number | string;
  all_day_calls?: number | string;
}

/**
 * Computes an unbiased active-days denominator by weighting partial current or
 * startup days according to their share of a full network day's station calls.
 */
export function computeEffectiveActiveDays(
  row: DailyStationTotalRow | undefined,
  maxWindowDays: number,
): number {
  const activeDays = Math.min(
    maxWindowDays,
    Math.max(Number(row?.active_days ?? 1), 1),
  );
  const fullDays = Number(row?.full_days ?? 0);
  const fullDayCalls = Number(row?.full_day_calls ?? 0);
  const allDayCalls = Number(row?.all_day_calls ?? 0);
  if (fullDays <= 0 || fullDayCalls <= 0 || allDayCalls <= 0) {
    return activeDays;
  }
  const avgFullDayCalls = fullDayCalls / fullDays;
  const equivalentDays = allDayCalls / avgFullDayCalls;
  return Math.max(1, Math.min(activeDays, equivalentDays));
}

export interface RollupCountInputs {
  totalRuns: number;
  evaluatedRuns: number;
  completedRuns: number;
  onTime1mRuns: number;
  onTime3mRuns: number;
  onTime5mRuns: number;
  ppmRuns: number;
  totalDelayMin: number;
  cancelledRuns: number;
  partCancelledRuns: number;
  drEligibleRuns: number;
}

export interface ComputedRollupMetrics {
  onTime1mPct: number;
  onTime3mPct: number;
  onTime5mPct: number;
  ppmPct: number;
  avgDelayMin: number;
  cancelRatePct: number;
  drEligiblePct: number;
}

/**
 * Computes consistent punctuality, cancellation, delay, and Delay Repay rates
 * over evaluated (concluded) runs, using the ORR Cancellations Score weighting
 * (full + 0.5 * part) and confirmed arrival counts for average delay.
 */
export function computeRollupMetrics(
  counts: RollupCountInputs,
): ComputedRollupMetrics {
  const evaluated = Math.max(counts.evaluatedRuns, 0);
  const completed = Math.max(counts.completedRuns, 0);
  const weightedCancels = counts.cancelledRuns + 0.5 * counts.partCancelledRuns;

  return {
    onTime1mPct:
      evaluated > 0
        ? Number(((counts.onTime1mRuns / evaluated) * 100).toFixed(1))
        : 0,
    onTime3mPct:
      evaluated > 0
        ? Number(((counts.onTime3mRuns / evaluated) * 100).toFixed(1))
        : 0,
    onTime5mPct:
      evaluated > 0
        ? Number(((counts.onTime5mRuns / evaluated) * 100).toFixed(1))
        : 0,
    ppmPct:
      evaluated > 0
        ? Number(((counts.ppmRuns / evaluated) * 100).toFixed(1))
        : 0,
    avgDelayMin:
      completed > 0
        ? Number((counts.totalDelayMin / completed).toFixed(1))
        : 0,
    cancelRatePct:
      evaluated > 0
        ? Number(((weightedCancels / evaluated) * 100).toFixed(1))
        : 0,
    drEligiblePct:
      evaluated > 0
        ? Number(((counts.drEligibleRuns / evaluated) * 100).toFixed(1))
        : 0,
  };
}

export interface NetworkSummary {
  totalRuns: number;
  evaluatedRuns: number;
  onTime1mPct: number;
  onTime3mPct: number;
  ppmPct: number;
  avgDelayMin: number;
  cancelledRuns: number;
  partCancelledRuns: number;
  cancellationPct: number;
  drEligibleRuns: number;
  activeRoutes: number;
  activeOperators: number;
  latestDate: string | null;
}

export interface RouteLeaderboardRow {
  routeId: number;
  slug: string;
  originName: string;
  destName: string;
  originCrs: string | null;
  destCrs: string | null;
  isCircular: boolean;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  delayRepayThresholdMin: number;
  totalRuns: number;
  evaluatedRuns: number;
  delayedRuns: number;
  totalDelayMin: number;
  avgDelayMin: number;
  maxDelayMin: number;
  cancelledRuns: number;
  partCancelledRuns: number;
  cancelRatePct: number;
  onTime1mPct: number;
  onTime3mPct: number;
  onTime5mPct: number;
  ppmPct: number;
  dr15Runs: number;
  dr30Runs: number;
  dr60Runs: number;
  drEligibleRuns: number;
  avgDurationMin: number | null;
  avgScheduledDurationMin: number | null;
  avgCarriages: number | null;
  avgSeats: number | null;
}

export interface OperatorLeaderboardRow {
  tocCode: string;
  name: string;
  shortName: string;
  delayRepayMin: number;
  ppmThresholdMin: 5 | 10;
  totalRuns: number;
  evaluatedRuns: number;
  delayedRuns: number;
  avgDelayMin: number;
  maxDelayMin: number;
  cancelledRuns: number;
  partCancelledRuns: number;
  cancelRatePct: number;
  onTime1mPct: number;
  onTime3mPct: number;
  onTime5mPct: number;
  ppmPct: number;
  dr15Runs: number;
  dr30Runs: number;
  dr60Runs: number;
  drEligibleRuns: number;
  loadingReportedRuns: number;
  avgLoadingPct: number | null;
  isLowSample: boolean;
}

export interface DelayedServiceRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorShortName: string;
  routeSlug: string | null;
  originName: string;
  destName: string;
  scheduledDeparture: string | null;
  delayMin: number;
  isCancelled: boolean;
  reasonText: string | null;
  delayRepayTier: string;
  delayRepayEligible: boolean;
  trainClass: string | null;
  carriageCount: number | null;
}

export interface ReasonBreakdownRow {
  code: number;
  description: string;
  kind: "cancel" | "late";
  occurrences: number;
  sharePct: number;
}

export interface JourneyDurationRow {
  routeId: number;
  slug: string;
  originName: string;
  destName: string;
  originCrs: string | null;
  destCrs: string | null;
  isCircular: boolean;
  tocCode: string;
  operatorShortName: string;
  totalRuns: number;
  avgDurationMin: number;
  avgScheduledDurationMin: number | null;
  minDurationMin: number | null;
  maxDurationMin: number | null;
  durationRuns: number;
}

export interface TrainSizeRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  scheduledDeparture: string | null;
  tocCode: string;
  operatorShortName: string;
  routeSlug: string | null;
  originName: string;
  destName: string;
  carriageCount: number;
  totalSeats: number | null;
  totalLengthMm: number | null;
  trainClass: string | null;
  unitNumbers: string[];
}

export interface FleetReliabilityRow {
  trainClass: string;
  fleetIds: string[];
  tocCodes: string[];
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
  avgSeats: number | null;
  formations: ObservedFormation[];
  primaryCarriages: number | null;
  primarySeats: number | null;
  isLowSample: boolean;
  totalDefects: number;
  runsWithDefects: number;
}

export interface LiveLoadingRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  routeSlug: string | null;
  originName: string;
  destName: string;
  liveLoadingPct: number;
  liveLoadingLocation: string | null;
  liveLoadingUpdatedAt: string | null;
  carriageCount: number | null;
  trainClass: string | null;
  coaches: Array<{ coachNumber: string; loadingPct: number }>;
}

export interface StationFrequencyRow {
  tiploc: string;
  stationName: string;
  crs: string | null;
  totalCalls: number;
  avgCallsPerDay: number;
  originCount: number;
  destCount: number;
  delayedCalls: number;
  avgDelayMin: number;
  cancelledCalls: number;
}

export function computeAdaptiveOperatorMinRuns(
  networkEvaluatedRuns: number,
  window: TimeWindow,
): number {
  if (networkEvaluatedRuns < 400) return 1;
  if (networkEvaluatedRuns < 2500) return 5;
  return window === "24h" ? 15 : 25;
}

export function computeAdaptiveFleetMinRuns(
  networkEvaluatedRuns: number,
  window: TimeWindow,
): number {
  if (networkEvaluatedRuns < 400) return 1;
  if (networkEvaluatedRuns < 2500) return 5;
  return window === "24h" ? 20 : 25;
}

async function getNetworkEvaluatedRuns(
  cutoff: string,
  today: string,
): Promise<number> {
  return cachedQuery(
    `lb:net-eval:${cutoff}:${today}`,
    async () => {
      const excludedTocs = sqlExcludedTocs();
      try {
        const res = await db.execute(sql`
          SELECT COALESCE(SUM(evaluated_runs), 0)::int AS total
          FROM daily_operator_stats
          WHERE stat_date >= ${cutoff}
            AND stat_date <= ${today}
            AND toc_code NOT IN (${excludedTocs})
        `);
        return Number(
          (res.rows[0] as { total?: number } | undefined)?.total ?? 0,
        );
      } catch {
        return 0;
      }
    },
    { ttlSec: 60, swrSec: 180 },
  );
}

async function getAdaptiveMinRuns(window: TimeWindow = "7d"): Promise<number> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `lb:min-runs:${window}:${today}`,
    async () => {
      try {
        const excludedTocs = sqlExcludedTocs();
        const res = await db.execute(sql`
          SELECT COALESCE(SUM(evaluated_runs), 0)::int AS total
          FROM daily_operator_stats
          WHERE stat_date <= ${today}
            AND toc_code NOT IN (${excludedTocs})
        `);
        const total = Number(
          (res.rows[0] as { total?: number } | undefined)?.total ?? 0,
        );
        if (total < 400) return 1;
        if (total < 2500) return 3;
        if (window === "24h") return 5;
        return total >= 10_000 ? 10 : 5;
      } catch {
        return 1;
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export async function getFeedHeartbeats() {
  return cachedQuery(
    "lb:heartbeats",
    async () => {
      try {
        const rows = await db.select().from(workerHeartbeats);
        return rows.map((r) => ({
          feedName: r.feedName,
          status: r.status,
          lastMessageAt: r.lastMessageAt?.toISOString() ?? null,
          lastFlushAt: r.lastFlushAt?.toISOString() ?? null,
          messagesProcessed: r.messagesProcessed,
          activeInMemory: r.activeInMemory,
          lastError: r.lastError,
        }));
      } catch {
        return [];
      }
    },
    { ttlSec: 15, swrSec: 30 },
  );
}

export async function getNetworkSummary(
  window: TimeWindow,
  cityId?: string | null,
): Promise<NetworkSummary> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:net-summary:${window}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      try {
        const tiplocs = activeCity ? getCityTiplocs(activeCity) : [];
        const cityArraySql =
          activeCity && tiplocs.length > 0 ? sqlCityTiplocArray(tiplocs) : null;

        if (activeCity && !cityArraySql) {
          return {
            totalRuns: 0,
            evaluatedRuns: 0,
            onTime1mPct: 0,
            onTime3mPct: 0,
            ppmPct: 0,
            avgDelayMin: 0,
            cancelledRuns: 0,
            partCancelledRuns: 0,
            cancellationPct: 0,
            drEligibleRuns: 0,
            activeRoutes: 0,
            activeOperators: 0,
            latestDate: null,
          };
        }

        const [aggRes, routeCountRes] = cityArraySql
          ? await Promise.all([
              db.execute(sql`
                SELECT
                  COALESCE(SUM(d.total_runs), 0)::int AS total_runs,
                  COALESCE(SUM(d.evaluated_runs), 0)::int AS evaluated_runs,
                  COALESCE(SUM(d.completed_runs), 0)::int AS completed_runs,
                  COALESCE(SUM(d.on_time_1m_runs), 0)::int AS on_time_1m_runs,
                  COALESCE(SUM(d.on_time_3m_runs), 0)::int AS on_time_3m_runs,
                  COALESCE(SUM(d.on_time_5m_runs), 0)::int AS on_time_5m_runs,
                  COALESCE(SUM(d.ppm_runs), 0)::int AS ppm_runs,
                  COALESCE(SUM(d.total_delay_min), 0)::int AS total_delay_min,
                  COALESCE(SUM(d.cancelled_runs), 0)::int AS cancelled_runs,
                  COALESCE(SUM(d.part_cancelled_runs), 0)::int AS part_cancelled_runs,
                  COALESCE(SUM(d.dr_eligible_runs), 0)::int AS dr_eligible_runs,
                  COUNT(DISTINCT d.toc_code)::int AS active_operators,
                  MAX(d.stat_date) AS latest_date
                FROM daily_route_stats d
                INNER JOIN routes r ON r.id = d.route_id
                WHERE d.stat_date >= ${cutoff}
                  AND d.stat_date <= ${today}
                  AND ${sqlValidStatDateClause(sql`d.stat_date`, today)}
                  AND d.toc_code NOT IN (${excludedTocs})
                  AND (r.origin_tiploc = ANY(${cityArraySql}) OR r.dest_tiploc = ANY(${cityArraySql}))
              `),
              db.execute(sql`
                SELECT COUNT(DISTINCT d.route_id)::int AS active_routes
                FROM daily_route_stats d
                INNER JOIN routes r ON r.id = d.route_id
                WHERE d.stat_date >= ${cutoff}
                  AND d.stat_date <= ${today}
                  AND ${sqlValidStatDateClause(sql`d.stat_date`, today)}
                  AND d.toc_code NOT IN (${excludedTocs})
                  AND (r.origin_tiploc = ANY(${cityArraySql}) OR r.dest_tiploc = ANY(${cityArraySql}))
              `),
            ])
          : await Promise.all([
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
                  COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
                  COALESCE(SUM(part_cancelled_runs), 0)::int AS part_cancelled_runs,
                  COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
                  COUNT(DISTINCT toc_code)::int AS active_operators,
                  MAX(stat_date) AS latest_date
                FROM daily_operator_stats
                WHERE stat_date >= ${cutoff}
                  AND stat_date <= ${today}
                  AND ${sqlValidStatDateClause(sql`stat_date`, today)}
                  AND toc_code NOT IN (${excludedTocs})
              `),
              db.execute(sql`
                SELECT COUNT(DISTINCT route_id)::int AS active_routes
                FROM daily_route_stats
                WHERE stat_date >= ${cutoff}
                  AND stat_date <= ${today}
                  AND ${sqlValidStatDateClause(sql`stat_date`, today)}
                  AND toc_code NOT IN (${excludedTocs})
              `),
            ]);

        const row = aggRes.rows[0] as Record<string, unknown> | undefined;
        const totalRuns = Number(row?.total_runs ?? 0);
        const evaluatedRuns = Number(row?.evaluated_runs ?? 0);
        const completedRuns = Number(row?.completed_runs ?? 0);
        const cancelledRuns = Number(row?.cancelled_runs ?? 0);
        const partCancelledRuns = Number(row?.part_cancelled_runs ?? 0);
        const drEligibleRuns = Number(row?.dr_eligible_runs ?? 0);

        const metrics = computeRollupMetrics({
          totalRuns,
          evaluatedRuns,
          completedRuns,
          onTime1mRuns: Number(row?.on_time_1m_runs ?? 0),
          onTime3mRuns: Number(row?.on_time_3m_runs ?? 0),
          onTime5mRuns: Number(row?.on_time_5m_runs ?? 0),
          ppmRuns: Number(row?.ppm_runs ?? 0),
          totalDelayMin: Number(row?.total_delay_min ?? 0),
          cancelledRuns,
          partCancelledRuns,
          drEligibleRuns,
        });

        return {
          totalRuns,
          evaluatedRuns,
          onTime1mPct: metrics.onTime1mPct,
          onTime3mPct: metrics.onTime3mPct,
          ppmPct: metrics.ppmPct,
          avgDelayMin: metrics.avgDelayMin,
          cancelledRuns,
          partCancelledRuns,
          cancellationPct: metrics.cancelRatePct,
          drEligibleRuns,
          activeRoutes: Number(
            (routeCountRes.rows[0] as { active_routes?: number } | undefined)
              ?.active_routes ?? 0,
          ),
          activeOperators: Number(row?.active_operators ?? 0),
          latestDate:
            typeof row?.latest_date === "string" ? row.latest_date : null,
        };
      } catch {
        return {
          totalRuns: 0,
          evaluatedRuns: 0,
          onTime1mPct: 0,
          onTime3mPct: 0,
          ppmPct: 0,
          avgDelayMin: 0,
          cancelledRuns: 0,
          partCancelledRuns: 0,
          cancellationPct: 0,
          drEligibleRuns: 0,
          activeRoutes: 0,
          activeOperators: 0,
          latestDate: null,
        };
      }
    },
    { ttlSec: 60, swrSec: 180 },
  );
}

export type RouteSortMetric =
  | "delayed_count"
  | "avg_delay"
  | "total_delay_min"
  | "cancelled"
  | "punctual"
  | "delay_repay";

export async function getRouteLeaderboard(
  window: TimeWindow,
  sortBy: RouteSortMetric,
  limit = 50,
  cityId?: string | null,
): Promise<RouteLeaderboardRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:routes:${window}:${sortBy}:${limit}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      const rawMinRuns = await getAdaptiveMinRuns(window);
      const minRuns = activeCity
        ? Math.min(rawMinRuns, window === "24h" ? 1 : 3)
        : rawMinRuns;
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityFilterSql =
        cityTiplocs.length > 0
          ? (() => {
              const arr = sqlCityTiplocArray(cityTiplocs);
              return sql`AND (r.origin_tiploc = ANY(${arr}) OR r.dest_tiploc = ANY(${arr}))`;
            })()
          : sql``;

      const orderSql =
        sortBy === "avg_delay"
          ? sql`ORDER BY (SUM(d.total_delay_min)::float / GREATEST(SUM(d.completed_runs), 1)) DESC, SUM(d.evaluated_runs) DESC`
          : sortBy === "total_delay_min"
            ? sql`ORDER BY SUM(d.total_delay_min) DESC, SUM(d.delayed_runs) DESC`
            : sortBy === "cancelled"
              ? sql`ORDER BY ((SUM(d.cancelled_runs) + 0.5 * SUM(d.part_cancelled_runs))::float / GREATEST(SUM(d.evaluated_runs), 1)) DESC, SUM(d.cancelled_runs) DESC`
              : sortBy === "punctual"
                ? sql`ORDER BY (SUM(d.ppm_runs)::float / GREATEST(SUM(d.evaluated_runs), 1)) DESC, (SUM(d.on_time_3m_runs)::float / GREATEST(SUM(d.evaluated_runs), 1)) DESC`
                : sortBy === "delay_repay"
                  ? sql`ORDER BY SUM(d.dr_eligible_runs) DESC, (SUM(d.dr15_runs) + SUM(d.dr30_runs) + SUM(d.dr60_runs)) DESC`
                  : sql`ORDER BY SUM(d.delayed_runs) DESC, SUM(d.total_delay_min) DESC`;

      try {
        const effectiveOriginCrs = effectiveStationCrsSql(
          sql`r.origin_tiploc`,
          sql`r.origin_crs`,
        );
        const effectiveDestCrs = effectiveStationCrsSql(
          sql`r.dest_tiploc`,
          sql`r.dest_crs`,
        );
        const res = await db.execute(sql`
          WITH base_route_toc AS (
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
              d.toc_code,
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
            WHERE d.stat_date >= ${cutoff}
              AND d.stat_date <= ${today}
              AND ${sqlValidStatDateClause(sql`d.stat_date`, today)}
              AND d.toc_code NOT IN (${excludedTocs})
              ${cityFilterSql}
            GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs, r.is_circular, d.toc_code
          ),
          route_totals AS (
            SELECT
              route_id,
              slug,
              origin_tiploc,
              dest_tiploc,
              origin_name,
              dest_name,
              origin_crs,
              dest_crs,
              canon_origin,
              canon_dest,
              is_circular,
              SUM(total_runs)::int AS total_runs,
              SUM(evaluated_runs)::int AS evaluated_runs,
              SUM(completed_runs)::int AS completed_runs,
              SUM(delayed_runs)::int AS delayed_runs,
              SUM(total_delay_min)::int AS total_delay_min,
              MAX(max_delay_min)::int AS max_delay_min,
              SUM(cancelled_runs)::int AS cancelled_runs,
              SUM(part_cancelled_runs)::int AS part_cancelled_runs,
              SUM(on_time_1m_runs)::int AS on_time_1m_runs,
              SUM(on_time_3m_runs)::int AS on_time_3m_runs,
              SUM(on_time_5m_runs)::int AS on_time_5m_runs,
              SUM(ppm_runs)::int AS ppm_runs,
              SUM(dr15_runs)::int AS dr15_runs,
              SUM(dr30_runs)::int AS dr30_runs,
              SUM(dr60_runs)::int AS dr60_runs,
              SUM(dr_eligible_runs)::int AS dr_eligible_runs,
              SUM(total_duration_min)::bigint AS total_duration_min,
              SUM(duration_runs)::bigint AS duration_runs,
              SUM(sum_sched_duration_min)::bigint AS sum_sched_duration_min,
              SUM(sched_duration_runs)::bigint AS sched_duration_runs,
              AVG(fallback_sched_dur) AS fallback_sched_dur,
              SUM(sum_carriages)::bigint AS sum_carriages,
              SUM(carriages_runs)::bigint AS carriages_runs,
              AVG(fallback_carriages) AS fallback_carriages,
              SUM(sum_seats)::bigint AS sum_seats,
              SUM(seats_runs)::bigint AS seats_runs,
              AVG(fallback_seats) AS fallback_seats
            FROM base_route_toc
            GROUP BY route_id, slug, origin_tiploc, dest_tiploc, origin_name, dest_name, origin_crs, dest_crs, canon_origin, canon_dest, is_circular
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
                SUM(total_runs)::int AS toc_runs
              FROM base_route_toc
              GROUP BY canon_origin, canon_dest, is_circular, toc_code
            ) t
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
          HAVING SUM(d.evaluated_runs) >= ${minRuns}
          ${orderSql}
          LIMIT ${limit}
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) =>
          mapRouteLeaderboardRow(row),
        );
      } catch {
        return [];
      }
    },
    { ttlSec: 60, swrSec: 180 },
  );
}

export function mapRouteLeaderboardRow(
  row: Record<string, unknown>,
  overrideTocCode?: string,
): RouteLeaderboardRow {
  const tocCode = overrideTocCode ?? String(row.toc_code ?? "UNK");
  const op = resolveOperator(tocCode);
  const originTiploc = String(row.origin_tiploc ?? "");
  const destTiploc = String(row.dest_tiploc ?? "");
  const origin = resolveStation(originTiploc);
  const dest = resolveStation(destTiploc);
  const totalRuns = Number(row.total_runs ?? 0);
  const evaluatedRuns = Number(row.evaluated_runs ?? 0);
  const completedRuns = Number(row.completed_runs ?? 0);
  const cancelledRuns = Number(row.cancelled_runs ?? 0);
  const partCancelledRuns = Number(row.part_cancelled_runs ?? 0);
  const totalDelayMin = Number(row.total_delay_min ?? 0);
  const drEligibleRuns = Number(row.dr_eligible_runs ?? 0);

  const metrics = computeRollupMetrics({
    totalRuns,
    evaluatedRuns,
    completedRuns,
    onTime1mRuns: Number(row.on_time_1m_runs ?? 0),
    onTime3mRuns: Number(row.on_time_3m_runs ?? 0),
    onTime5mRuns: Number(row.on_time_5m_runs ?? 0),
    ppmRuns: Number(row.ppm_runs ?? 0),
    totalDelayMin,
    cancelledRuns,
    partCancelledRuns,
    drEligibleRuns,
  });

  return {
    routeId: Number(row.route_id),
    slug: String(row.slug),
    originName: displayStationName(originTiploc, row.origin_name),
    destName: displayStationName(destTiploc, row.dest_name),
    originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
    destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
    isCircular: Boolean(row.is_circular) || originTiploc === destTiploc,
    tocCode,
    operatorName: op.name,
    operatorShortName: op.shortName,
    delayRepayThresholdMin: op.delayRepayMin,
    totalRuns,
    evaluatedRuns,
    delayedRuns: Number(row.delayed_runs ?? 0),
    totalDelayMin,
    avgDelayMin: metrics.avgDelayMin,
    maxDelayMin: Number(row.max_delay_min ?? 0),
    cancelledRuns,
    partCancelledRuns,
    cancelRatePct: metrics.cancelRatePct,
    onTime1mPct: metrics.onTime1mPct,
    onTime3mPct: metrics.onTime3mPct,
    onTime5mPct: metrics.onTime5mPct,
    ppmPct: metrics.ppmPct,
    dr15Runs: Number(row.dr15_runs ?? 0),
    dr30Runs: Number(row.dr30_runs ?? 0),
    dr60Runs: Number(row.dr60_runs ?? 0),
    drEligibleRuns,
    avgDurationMin:
      row.avg_duration_min != null ? Number(row.avg_duration_min) : null,
    avgScheduledDurationMin:
      row.avg_scheduled_duration_min != null
        ? Number(row.avg_scheduled_duration_min)
        : null,
    avgCarriages:
      row.avg_carriages != null ? Number(row.avg_carriages) : null,
    avgSeats: row.avg_seats != null ? Number(row.avg_seats) : null,
  };
}

export async function getOperatorLeaderboard(
  window: TimeWindow,
  sortBy: "punctual" | "cancelled" | "delayed" | "delay_repay",
  options?: { includeLowSample?: boolean; minRuns?: number; cityId?: string | null },
): Promise<OperatorLeaderboardRow[]> {
  const today = getTodayUkDateStr();
  const includeLowSample = Boolean(options?.includeLowSample);
  const minRunsKey = options?.minRuns ?? "auto";
  const normalizedCityId = parseSiteCityId(options?.cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:operators:${window}:${sortBy}:${includeLowSample}:${minRunsKey}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityArraySql =
        cityTiplocs.length > 0 ? sqlCityTiplocArray(cityTiplocs) : null;
      const networkEvaluated =
        options?.minRuns != null || activeCity != null
          ? 0
          : await getNetworkEvaluatedRuns(cutoff, today);
      const minRuns = activeCity
        ? 1
        : options?.minRuns ?? computeAdaptiveOperatorMinRuns(networkEvaluated, window);
      const havingMinRuns =
        !includeLowSample && sortBy !== "delay_repay" ? minRuns : 1;

      const baseOrderSql =
        sortBy === "cancelled"
          ? sql`((SUM(cancelled_runs) + 0.5 * SUM(part_cancelled_runs))::float / GREATEST(SUM(evaluated_runs), 1)) DESC, SUM(cancelled_runs) DESC`
          : sortBy === "delayed"
            ? sql`(SUM(total_delay_min)::float / GREATEST(SUM(completed_runs), 1)) DESC`
            : sortBy === "delay_repay"
              ? sql`SUM(dr_eligible_runs) DESC`
              : sql`(SUM(ppm_runs)::float / GREATEST(SUM(evaluated_runs), 1)) DESC, SUM(evaluated_runs) DESC`;

      const orderSql =
        includeLowSample && sortBy !== "delay_repay"
          ? sql`ORDER BY CASE WHEN SUM(evaluated_runs) >= ${minRuns} THEN 0 ELSE 1 END ASC, ${baseOrderSql}`
          : sql`ORDER BY ${baseOrderSql}`;

      try {
        const res = cityArraySql
          ? await db.execute(sql`
              SELECT
                d.toc_code,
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
                0::int AS loading_reported_runs,
                NULL::int AS avg_loading_pct
              FROM daily_route_stats d
              INNER JOIN routes r ON r.id = d.route_id
              WHERE d.stat_date >= ${cutoff}
                AND d.stat_date <= ${today}
                AND ${sqlValidStatDateClause(sql`d.stat_date`, today)}
                AND d.toc_code NOT IN (${excludedTocs})
                AND (r.origin_tiploc = ANY(${cityArraySql}) OR r.dest_tiploc = ANY(${cityArraySql}))
              GROUP BY d.toc_code
              HAVING SUM(d.evaluated_runs) >= ${havingMinRuns}
              ${orderSql}
            `)
          : await db.execute(sql`
              SELECT
                toc_code,
                SUM(total_runs)::int AS total_runs,
                SUM(evaluated_runs)::int AS evaluated_runs,
                SUM(completed_runs)::int AS completed_runs,
                SUM(delayed_runs)::int AS delayed_runs,
                SUM(total_delay_min)::int AS total_delay_min,
                MAX(max_delay_min)::int AS max_delay_min,
                SUM(cancelled_runs)::int AS cancelled_runs,
                SUM(part_cancelled_runs)::int AS part_cancelled_runs,
                SUM(on_time_1m_runs)::int AS on_time_1m_runs,
                SUM(on_time_3m_runs)::int AS on_time_3m_runs,
                SUM(on_time_5m_runs)::int AS on_time_5m_runs,
                SUM(ppm_runs)::int AS ppm_runs,
                SUM(dr15_runs)::int AS dr15_runs,
                SUM(dr30_runs)::int AS dr30_runs,
                SUM(dr60_runs)::int AS dr60_runs,
                SUM(dr_eligible_runs)::int AS dr_eligible_runs,
                SUM(loading_reported_runs)::int AS loading_reported_runs,
                CASE WHEN SUM(loading_reported_runs) > 0
                  THEN ROUND(SUM(sum_loading_pct)::numeric / SUM(loading_reported_runs))::int
                  ELSE ROUND(AVG(avg_loading_pct))::int
                END AS avg_loading_pct
              FROM daily_operator_stats
              WHERE stat_date >= ${cutoff}
                AND stat_date <= ${today}
                AND ${sqlValidStatDateClause(sql`stat_date`, today)}
                AND toc_code NOT IN (${excludedTocs})
              GROUP BY toc_code
              HAVING SUM(evaluated_runs) >= ${havingMinRuns}
              ${orderSql}
            `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const tocCode = String(row.toc_code);
          const op = resolveOperator(tocCode);
          const totalRuns = Number(row.total_runs ?? 0);
          const evaluatedRuns = Number(row.evaluated_runs ?? 0);
          const completedRuns = Number(row.completed_runs ?? 0);
          const cancelledRuns = Number(row.cancelled_runs ?? 0);
          const partCancelledRuns = Number(row.part_cancelled_runs ?? 0);
          const totalDelayMin = Number(row.total_delay_min ?? 0);
          const drEligibleRuns = Number(row.dr_eligible_runs ?? 0);

          const metrics = computeRollupMetrics({
            totalRuns,
            evaluatedRuns,
            completedRuns,
            onTime1mRuns: Number(row.on_time_1m_runs ?? 0),
            onTime3mRuns: Number(row.on_time_3m_runs ?? 0),
            onTime5mRuns: Number(row.on_time_5m_runs ?? 0),
            ppmRuns: Number(row.ppm_runs ?? 0),
            totalDelayMin,
            cancelledRuns,
            partCancelledRuns,
            drEligibleRuns,
          });

          return {
            tocCode,
            name: op.name,
            shortName: op.shortName,
            delayRepayMin: op.delayRepayMin,
            ppmThresholdMin: op.ppmThresholdMin,
            totalRuns,
            evaluatedRuns,
            delayedRuns: Number(row.delayed_runs ?? 0),
            avgDelayMin: metrics.avgDelayMin,
            maxDelayMin: Number(row.max_delay_min ?? 0),
            cancelledRuns,
            partCancelledRuns,
            cancelRatePct: metrics.cancelRatePct,
            onTime1mPct: metrics.onTime1mPct,
            onTime3mPct: metrics.onTime3mPct,
            onTime5mPct: metrics.onTime5mPct,
            ppmPct: metrics.ppmPct,
            dr15Runs: Number(row.dr15_runs ?? 0),
            dr30Runs: Number(row.dr30_runs ?? 0),
            dr60Runs: Number(row.dr60_runs ?? 0),
            drEligibleRuns,
            loadingReportedRuns: Number(row.loading_reported_runs ?? 0),
            avgLoadingPct:
              row.avg_loading_pct != null ? Number(row.avg_loading_pct) : null,
            isLowSample: evaluatedRuns < minRuns,
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 60, swrSec: 180 },
  );
}

export async function getMostDelayedServices(
  window: TimeWindow,
  limit = 25,
  cityId?: string | null,
): Promise<DelayedServiceRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:most-delayed:${window}:${limit}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityFilterSql =
        cityTiplocs.length > 0
          ? (() => {
              const arr = sqlCityTiplocArray(cityTiplocs);
              return sql`AND (sr.origin_tiploc = ANY(${arr}) OR sr.dest_tiploc = ANY(${arr}))`;
            })()
          : sql``;
      try {
        const res = await db.execute(sql`
          SELECT
            sr.rid,
            sr.uid,
            sr.headcode,
            sr.service_date,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.scheduled_departure,
            sr.delay_min,
            sr.is_cancelled,
            sr.cancel_reason_code,
            sr.late_reason_code,
            sr.delay_repay_tier,
            sr.delay_repay_eligible,
            sr.train_class,
            sr.carriage_count,
            r.slug AS route_slug,
            r.origin_name,
            r.dest_name
          FROM service_runs sr
          LEFT JOIN routes r ON r.id = sr.route_id
          WHERE sr.service_date >= ${cutoff}
            AND sr.service_date <= ${today}
            AND sr.toc_code NOT IN (${excludedTocs})
            AND sr.actual_arrival IS NOT NULL
            AND sr.delay_min IS NOT NULL
            AND sr.delay_min > 0
            AND NOT sr.is_cancelled
            ${cityFilterSql}
          ORDER BY sr.delay_min DESC, sr.service_date DESC
          LIMIT ${limit}
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const tocCode = String(row.toc_code ?? "UNK");
          const op = resolveOperator(tocCode);
          const reasonCode =
            row.late_reason_code != null
              ? Number(row.late_reason_code)
              : row.cancel_reason_code != null
                ? Number(row.cancel_reason_code)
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
            scheduledDeparture: row.scheduled_departure
              ? new Date(String(row.scheduled_departure)).toISOString()
              : null,
            delayMin: Number(row.delay_min ?? 0),
            isCancelled: Boolean(row.is_cancelled),
            reasonText: resolveReason(reasonCode, Boolean(row.is_cancelled) ? "cancel" : "late"),
            delayRepayTier: String(row.delay_repay_tier ?? "none"),
            delayRepayEligible: Boolean(row.delay_repay_eligible),
            trainClass: row.train_class ? String(row.train_class) : null,
            carriageCount:
              row.carriage_count != null ? Number(row.carriage_count) : null,
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 60, swrSec: 180 },
  );
}

export async function getReasonBreakdown(
  window: TimeWindow,
  kind: "cancel" | "late",
  limit = 15,
): Promise<ReasonBreakdownRow[]> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `lb:reasons:${window}:${kind}:${limit}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      try {
        const res =
          kind === "cancel"
            ? await db.execute(sql`
                SELECT
                  cancel_reason_code AS code,
                  COUNT(*)::int AS cnt,
                  SUM(COUNT(*)) OVER()::int AS total_coded
                FROM service_runs
                WHERE service_date >= ${cutoff}
                  AND service_date <= ${today}
                  AND toc_code NOT IN (${excludedTocs})
                  AND cancel_reason_code IS NOT NULL
                  AND (is_cancelled OR is_part_cancelled)
                GROUP BY cancel_reason_code
                ORDER BY cnt DESC
                LIMIT ${limit}
              `)
            : await db.execute(sql`
                SELECT
                  late_reason_code AS code,
                  COUNT(*)::int AS cnt,
                  SUM(COUNT(*)) OVER()::int AS total_coded
                FROM service_runs
                WHERE service_date >= ${cutoff}
                  AND service_date <= ${today}
                  AND toc_code NOT IN (${excludedTocs})
                  AND late_reason_code IS NOT NULL
                  AND actual_arrival IS NOT NULL
                  AND COALESCE(delay_min, 0) > 0
                GROUP BY late_reason_code
                ORDER BY cnt DESC
                LIMIT ${limit}
              `);

        const totalCoded =
          Number(
            (res.rows[0] as { total_coded?: number } | undefined)?.total_coded ?? 0,
          ) || 1;
        const rows = (res.rows as Array<{ code: number; cnt: number }>)
          .map((r) => {
            const description = resolveReason(Number(r.code), kind);
            return description
              ? {
                  code: Number(r.code),
                  description,
                  occurrences: Number(r.cnt),
                }
              : null;
          })
          .filter(
            (r): r is { code: number; description: string; occurrences: number } =>
              r !== null,
          );
        return rows.map((r) => ({
          code: r.code,
          description: r.description,
          kind,
          occurrences: r.occurrences,
          sharePct: Number(((r.occurrences / totalCoded) * 100).toFixed(1)),
        }));
      } catch {
        return [];
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export async function getJourneyDurationLeaderboard(
  window: TimeWindow,
  direction: "longest" | "shortest",
  limit = 25,
  cityId?: string | null,
): Promise<JourneyDurationRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:duration:${window}:${direction}:${limit}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      const rawMinRuns = await getAdaptiveMinRuns(window);
      const minRuns = activeCity
        ? Math.min(rawMinRuns, window === "24h" ? 1 : 3)
        : rawMinRuns;
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityFilterSql =
        cityTiplocs.length > 0
          ? (() => {
              const arr = sqlCityTiplocArray(cityTiplocs);
              return sql`AND (r.origin_tiploc = ANY(${arr}) OR r.dest_tiploc = ANY(${arr}))`;
            })()
          : sql``;
      const durationMinRuns = Math.min(
        minRuns,
        window === "24h" ? 1 : window === "7d" ? 3 : 5,
      );
      const orderSql =
        direction === "longest"
          ? sql`ORDER BY COALESCE(ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int, ROUND(AVG(d.avg_scheduled_duration_min))::int) DESC, MAX(d.max_duration_min) DESC`
          : sql`ORDER BY COALESCE(ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int, ROUND(AVG(d.avg_scheduled_duration_min))::int) ASC, MIN(d.min_duration_min) ASC`;

      const circularFilter =
        direction === "shortest"
          ? sql`AND NOT r.is_circular AND r.origin_tiploc <> r.dest_tiploc`
          : sql``;

      try {
        const effectiveOriginCrs = effectiveStationCrsSql(
          sql`r.origin_tiploc`,
          sql`r.origin_crs`,
        );
        const effectiveDestCrs = effectiveStationCrsSql(
          sql`r.dest_tiploc`,
          sql`r.dest_crs`,
        );
        const res = await db.execute(sql`
          WITH base_route_toc AS (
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
              d.toc_code,
              SUM(d.total_runs)::int AS total_runs,
              SUM(d.duration_runs)::bigint AS duration_runs,
              SUM(d.total_duration_min)::bigint AS total_duration_min,
              SUM(d.sched_duration_runs)::bigint AS sched_duration_runs,
              SUM(d.sum_sched_duration_min)::bigint AS sum_sched_duration_min,
              AVG(d.avg_scheduled_duration_min) AS avg_scheduled_duration_min,
              MIN(d.min_duration_min)::int AS min_duration_min,
              MAX(d.max_duration_min)::int AS max_duration_min
            FROM daily_route_stats d
            INNER JOIN routes r ON r.id = d.route_id
            WHERE d.stat_date >= ${cutoff}
              AND d.stat_date <= ${today}
              AND ${sqlValidStatDateClause(sql`d.stat_date`, today)}
              AND d.toc_code NOT IN (${excludedTocs})
              ${circularFilter}
              ${cityFilterSql}
            GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs, r.is_circular, d.toc_code
          ),
          route_totals AS (
            SELECT
              route_id,
              slug,
              origin_tiploc,
              dest_tiploc,
              origin_name,
              dest_name,
              origin_crs,
              dest_crs,
              canon_origin,
              canon_dest,
              is_circular,
              SUM(total_runs)::int AS total_runs,
              SUM(duration_runs)::bigint AS duration_runs,
              SUM(total_duration_min)::bigint AS total_duration_min,
              SUM(sched_duration_runs)::bigint AS sched_duration_runs,
              SUM(sum_sched_duration_min)::bigint AS sum_sched_duration_min,
              AVG(avg_scheduled_duration_min) AS avg_scheduled_duration_min,
              MIN(min_duration_min)::int AS min_duration_min,
              MAX(max_duration_min)::int AS max_duration_min
            FROM base_route_toc
            GROUP BY route_id, slug, origin_tiploc, dest_tiploc, origin_name, dest_name, origin_crs, dest_crs, canon_origin, canon_dest, is_circular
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
                SUM(total_runs)::int AS toc_runs
              FROM base_route_toc
              GROUP BY canon_origin, canon_dest, is_circular, toc_code
            ) t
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
            SUM(d.duration_runs)::int AS duration_runs,
            COALESCE(
              ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
              ROUND(AVG(d.avg_scheduled_duration_min))::int
            ) AS avg_duration_min,
            CASE WHEN SUM(d.sched_duration_runs) > 0
              THEN ROUND(SUM(d.sum_sched_duration_min)::numeric / SUM(d.sched_duration_runs))::int
              ELSE ROUND(AVG(d.avg_scheduled_duration_min))::int
            END AS avg_scheduled_duration_min,
            MIN(d.min_duration_min)::int AS min_duration_min,
            MAX(d.max_duration_min)::int AS max_duration_min
          FROM route_totals d
          LEFT JOIN route_primary_toc rpt
            ON rpt.canon_origin = d.canon_origin
            AND rpt.canon_dest = d.canon_dest
            AND rpt.is_circular = d.is_circular
          WHERE (d.duration_runs > 0 OR d.avg_scheduled_duration_min > 0)
          GROUP BY d.canon_origin, d.canon_dest, d.is_circular
          HAVING SUM(d.total_runs) >= ${durationMinRuns}
            AND COALESCE(
              ROUND(SUM(d.total_duration_min)::numeric / NULLIF(SUM(d.duration_runs), 0))::int,
              ROUND(AVG(d.avg_scheduled_duration_min))::int
            ) > 0
          ${orderSql}
          LIMIT ${limit}
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const tocCode = String(row.toc_code ?? "UNK");
          const op = resolveOperator(tocCode);
          const originTiploc = String(row.origin_tiploc ?? "");
          const destTiploc = String(row.dest_tiploc ?? "");
          const origin = resolveStation(originTiploc);
          const dest = resolveStation(destTiploc);
          const avgDuration = Number(row.avg_duration_min ?? 0);
          const durationRuns = Number(row.duration_runs ?? 0);
          return {
            routeId: Number(row.route_id),
            slug: String(row.slug),
            originName: displayStationName(originTiploc, row.origin_name),
            destName: displayStationName(destTiploc, row.dest_name),
            originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
            destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
            isCircular: Boolean(row.is_circular) || originTiploc === destTiploc,
            tocCode,
            operatorShortName: op.shortName,
            totalRuns: Number(row.total_runs ?? 0),
            avgDurationMin: avgDuration,
            avgScheduledDurationMin:
              row.avg_scheduled_duration_min != null
                ? Number(row.avg_scheduled_duration_min)
                : null,
            minDurationMin:
              durationRuns > 0 && row.min_duration_min != null
                ? Number(row.min_duration_min)
                : null,
            maxDurationMin:
              durationRuns > 0 && row.max_duration_min != null
                ? Number(row.max_duration_min)
                : null,
            durationRuns,
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export async function getTrainSizeLeaderboard(
  window: TimeWindow,
  order: "biggest" | "smallest",
  limit = 20,
  cityId?: string | null,
): Promise<TrainSizeRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:train-size:${window}:${order}:${limit}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const excludedTocs = sqlExcludedTocs();
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityFilterSql =
        cityTiplocs.length > 0
          ? (() => {
              const arr = sqlCityTiplocArray(cityTiplocs);
              return sql`AND (sr.origin_tiploc = ANY(${arr}) OR sr.dest_tiploc = ANY(${arr}))`;
            })()
          : sql``;
      const fetchLimit = Math.max(limit * 6, 120);
      const dedupSeatOrderSql =
        order === "biggest"
          ? sql`sr.total_seats DESC NULLS LAST`
          : sql`sr.total_seats ASC NULLS LAST`;
      const orderSql =
        order === "biggest"
          ? sql`ORDER BY carriage_count DESC, total_seats DESC NULLS LAST, service_date DESC`
          : sql`ORDER BY carriage_count ASC, total_seats ASC NULLS LAST, service_date DESC`;
      const outerOrderSql =
        order === "biggest"
          ? sql`ORDER BY t.carriage_count DESC, t.total_seats DESC NULLS LAST, t.service_date DESC`
          : sql`ORDER BY t.carriage_count ASC, t.total_seats ASC NULLS LAST, t.service_date DESC`;

      try {
        const res = await db.execute(sql`
          WITH dedup AS (
            SELECT DISTINCT ON (sr.route_id, COALESCE(sr.train_class, sr.toc_code), sr.carriage_count)
              sr.rid,
              sr.uid,
              sr.headcode,
              sr.service_date,
              sr.scheduled_departure,
              sr.toc_code,
              sr.origin_tiploc,
              sr.dest_tiploc,
              sr.route_id,
              sr.carriage_count,
              sr.total_seats,
              sr.total_length_mm,
              sr.train_class,
              sr.unit_numbers
            FROM service_runs sr
            WHERE sr.service_date >= ${cutoff}
              AND sr.service_date <= ${today}
              AND sr.toc_code NOT IN (${excludedTocs})
              AND sr.carriage_count IS NOT NULL
              ${cityFilterSql}
              AND sr.carriage_count BETWEEN 1 AND (
                CASE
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
                END
              )
              AND (COALESCE(sr.train_class, '') NOT IN ('Class 185', 'Class 320', 'Class 323') OR sr.carriage_count IN (3, 6))
              AND (COALESCE(sr.train_class, '') <> 'Class 231' OR sr.carriage_count = 4)
              AND (COALESCE(sr.train_class, '') <> 'Class 345' OR sr.carriage_count = 9)
              AND (COALESCE(sr.train_class, '') <> 'Class 484' OR sr.carriage_count = 2)
              AND (COALESCE(sr.train_class, '') <> 'Class 717' OR sr.carriage_count = 6)
              AND (COALESCE(sr.train_class, '') <> 'Class 745' OR sr.carriage_count = 12)
              AND (COALESCE(sr.train_class, '') <> 'Class 807' OR sr.carriage_count = 7)
              AND COALESCE(sr.total_seats, 0) <= (CASE WHEN sr.toc_code IN ('ES', 'CS') OR sr.train_class IN ('Class 373', 'Class 374') THEN 1400 ELSE 1250 END)
              AND COALESCE(sr.total_seats, 0) <= sr.carriage_count * 125
              AND (
                sr.actual_arrival IS NOT NULL
                OR sr.actual_departure IS NOT NULL
                OR sr.scheduled_departure IS NULL
                OR sr.scheduled_departure <= NOW()
              )
            ORDER BY
              sr.route_id,
              COALESCE(sr.train_class, sr.toc_code),
              sr.carriage_count,
              ${dedupSeatOrderSql},
              sr.service_date DESC
          ),
          top_dedup AS (
            SELECT *
            FROM dedup
            ${orderSql}
            LIMIT ${fetchLimit}
          )
          SELECT
            t.rid,
            t.uid,
            t.headcode,
            t.service_date,
            t.scheduled_departure,
            t.toc_code,
            t.origin_tiploc,
            t.dest_tiploc,
            t.carriage_count,
            t.total_seats,
            t.total_length_mm,
            t.train_class,
            t.unit_numbers,
            r.slug AS route_slug,
            r.origin_name,
            r.dest_name
          FROM top_dedup t
          LEFT JOIN routes r ON r.id = t.route_id
          ${outerOrderSql}
        `);

        const rows = (res.rows as Array<Record<string, unknown>>)
          .map((row) => {
            const tocCode = String(row.toc_code ?? "UNK");
            const op = resolveOperator(tocCode);
            const originTiploc = String(row.origin_tiploc ?? "");
            const destTiploc = String(row.dest_tiploc ?? "");
            const carriageCount = Number(row.carriage_count);
            const rawSeats =
              row.total_seats != null ? Number(row.total_seats) : null;
            const trainClass = row.train_class ? String(row.train_class) : null;
            const seatsValid =
              rawSeats != null &&
              isPlausibleSeatCount({
                carriageCount,
                totalSeats: rawSeats,
                tocCode,
                trainClass,
              });
            return {
              rid: String(row.rid),
              uid: String(row.uid),
              headcode: row.headcode ? String(row.headcode) : null,
              serviceDate: String(row.service_date),
              scheduledDeparture: row.scheduled_departure
                ? new Date(String(row.scheduled_departure)).toISOString()
                : null,
              tocCode,
              operatorShortName: op.shortName,
              routeSlug: row.route_slug ? String(row.route_slug) : null,
              originName: displayStationName(originTiploc, row.origin_name),
              destName: displayStationName(destTiploc, row.dest_name),
              carriageCount,
              totalSeats: seatsValid ? rawSeats : null,
              totalLengthMm:
                row.total_length_mm != null ? Number(row.total_length_mm) : null,
              trainClass,
              unitNumbers: Array.isArray(row.unit_numbers)
                ? (row.unit_numbers as string[])
                : [],
            };
          })
          .filter((r) =>
            isPlausibleFormation({
              carriageCount: r.carriageCount,
              totalSeats: r.totalSeats,
              totalLengthMm: r.totalLengthMm,
              tocCode: r.tocCode,
              trainClass: r.trainClass,
            }),
          );

        rows.sort((a, b) => {
          const carDiff =
            order === "biggest"
              ? b.carriageCount - a.carriageCount
              : a.carriageCount - b.carriageCount;
          if (carDiff !== 0) return carDiff;
          const seatA = a.totalSeats ?? (order === "biggest" ? -1 : 999_999);
          const seatB = b.totalSeats ?? (order === "biggest" ? -1 : 999_999);
          return order === "biggest" ? seatB - seatA : seatA - seatB;
        });

        return rows.slice(0, limit);
      } catch {
        return [];
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export async function getFleetReliabilityLeaderboard(
  window: TimeWindow,
  cityId?: string | null,
): Promise<FleetReliabilityRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:fleet:${window}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      try {
        const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
        if (activeCity && cityTiplocs.length === 0) return [];
        const cityFilterSql =
          cityTiplocs.length > 0
            ? (() => {
                const arr = sqlCityTiplocArray(cityTiplocs);
                return sql`AND d.train_class IN (
                  SELECT DISTINCT sr.train_class
                  FROM service_runs sr
                  WHERE sr.service_date >= ${cutoff}
                    AND sr.service_date <= ${today}
                    AND sr.train_class IS NOT NULL
                    AND (sr.origin_tiploc = ANY(${arr}) OR sr.dest_tiploc = ANY(${arr}))
                )`;
              })()
            : sql``;
        const networkEvaluated = await getNetworkEvaluatedRuns(cutoff, today);
        const minRuns = computeAdaptiveFleetMinRuns(networkEvaluated, window);
        const res = await db.execute(sql`
          SELECT
            train_class,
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
            CASE WHEN SUM(seats_runs) > 0
              THEN ROUND(SUM(sum_seats)::numeric / SUM(seats_runs))::int
              ELSE ROUND(AVG(avg_seats))::int
            END AS avg_seats,
            COALESCE(
              jsonb_agg(d.formation_counts) FILTER (WHERE d.formation_counts IS NOT NULL),
              '[]'::jsonb
            ) AS daily_formation_counts,
            COALESCE(MAX(total_defects), 0)::int AS total_defects,
            SUM(runs_with_defects)::int AS runs_with_defects,
            (
              SELECT COALESCE(jsonb_agg(DISTINCT f), '[]'::jsonb)
              FROM daily_fleet_stats df2, jsonb_array_elements_text(df2.fleet_ids) f
              WHERE df2.train_class = d.train_class AND df2.stat_date >= ${cutoff} AND df2.stat_date <= ${today}
            ) AS fleet_ids,
            (
              SELECT COALESCE(jsonb_agg(DISTINCT t), '[]'::jsonb)
              FROM daily_fleet_stats df3, jsonb_array_elements_text(df3.toc_codes) t
              WHERE df3.train_class = d.train_class AND df3.stat_date >= ${cutoff} AND df3.stat_date <= ${today}
            ) AS toc_codes
          FROM daily_fleet_stats d
          WHERE stat_date >= ${cutoff}
            AND stat_date <= ${today}
            ${cityFilterSql}
          GROUP BY train_class
          ORDER BY
            CASE WHEN SUM(evaluated_runs) >= ${minRuns} THEN 0 ELSE 1 END ASC,
            SUM(evaluated_runs) DESC,
            SUM(total_runs) DESC
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const totalRuns = Number(row.total_runs ?? 0);
          const evaluatedRuns = Number(row.evaluated_runs ?? 0);
          const completedRuns = Number(row.completed_runs ?? 0);
          const cancelledRuns = Number(row.cancelled_runs ?? 0);
          const partCancelledRuns = Number(row.part_cancelled_runs ?? 0);
          const totalDelayMin = Number(row.total_delay_min ?? 0);
          const dr15Runs = Number(row.dr15_runs ?? 0);
          const avgCarriages =
            row.avg_carriages != null ? Number(row.avg_carriages) : null;
          const avgSeats = row.avg_seats != null ? Number(row.avg_seats) : null;
          const dailyFormationCounts = Array.isArray(row.daily_formation_counts)
            ? (row.daily_formation_counts as DailyFormationCountsMap[])
            : [];
          const formationSummary = summarizeObservedFormations(dailyFormationCounts, {
            avgCarriages,
            avgSeats,
          });

          const metrics = computeRollupMetrics({
            totalRuns,
            evaluatedRuns,
            completedRuns,
            onTime1mRuns: Number(row.on_time_1m_runs ?? 0),
            onTime3mRuns: Number(row.on_time_3m_runs ?? 0),
            onTime5mRuns: 0,
            ppmRuns: Number(row.ppm_runs ?? 0),
            totalDelayMin,
            cancelledRuns,
            partCancelledRuns,
            drEligibleRuns: dr15Runs,
          });

          return {
            trainClass: String(row.train_class),
            fleetIds: Array.isArray(row.fleet_ids)
              ? (row.fleet_ids as string[])
              : [],
            tocCodes: Array.isArray(row.toc_codes)
              ? (row.toc_codes as string[])
              : [],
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
            avgSeats,
            formations: formationSummary.formations,
            primaryCarriages: formationSummary.primaryCarriages,
            primarySeats: formationSummary.primarySeats,
            isLowSample: evaluatedRuns < minRuns,
            totalDefects: Number(row.total_defects ?? 0),
            runsWithDefects: Number(row.runs_with_defects ?? 0),
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export async function getLiveLoadingServices(
  limit = 50,
): Promise<LiveLoadingRow[]> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `lb:live-loading:${limit}:${today}`,
    async () => {
      const excludedTocs = sqlExcludedTocs();
      const yesterday = offsetUkDateStr(-1);
      try {
        const res = await db.execute(sql`
          SELECT
            sr.rid,
            sr.uid,
            sr.headcode,
            sr.service_date,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.live_loading_pct,
            sr.live_loading_coaches,
            sr.live_loading_tiploc,
            sr.live_loading_updated_at,
            sr.carriage_count,
            sr.train_class,
            r.slug AS route_slug,
            r.origin_name,
            r.dest_name
          FROM service_runs sr
          LEFT JOIN routes r ON r.id = sr.route_id
          WHERE sr.live_loading_pct IS NOT NULL
            AND sr.toc_code NOT IN (${excludedTocs})
            AND sr.service_date >= ${yesterday}
            AND sr.service_date <= ${today}
            AND sr.live_loading_updated_at >= NOW() - INTERVAL '30 minutes'
            AND sr.status <> 'completed'
            AND NOT sr.is_cancelled
            AND (
              sr.status = 'running'
              OR (
                sr.scheduled_departure IS NOT NULL
                AND sr.scheduled_departure <= NOW() + INTERVAL '15 minutes'
                AND sr.live_loading_updated_at >= sr.scheduled_departure - INTERVAL '20 minutes'
                AND (sr.scheduled_arrival IS NULL OR sr.scheduled_arrival >= NOW() - INTERVAL '10 minutes')
              )
            )
          ORDER BY sr.live_loading_updated_at DESC NULLS LAST, sr.live_loading_pct DESC
          LIMIT ${limit}
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const tocCode = String(row.toc_code ?? "UNK");
          const op = resolveOperator(tocCode);
          const locTiploc = row.live_loading_tiploc
            ? String(row.live_loading_tiploc)
            : null;
          const locName = locTiploc ? resolveStation(locTiploc).name : null;

          return {
            rid: String(row.rid),
            uid: String(row.uid),
            headcode: row.headcode ? String(row.headcode) : null,
            serviceDate: String(row.service_date),
            tocCode,
            operatorName: op.name,
            operatorShortName: op.shortName,
            routeSlug: row.route_slug ? String(row.route_slug) : null,
            originName: displayStationName(String(row.origin_tiploc), row.origin_name),
            destName: displayStationName(String(row.dest_tiploc), row.dest_name),
            liveLoadingPct: Number(row.live_loading_pct ?? 0),
            liveLoadingLocation: locName,
            liveLoadingUpdatedAt: row.live_loading_updated_at
              ? new Date(String(row.live_loading_updated_at)).toISOString()
              : null,
            carriageCount:
              row.carriage_count != null ? Number(row.carriage_count) : null,
            trainClass: row.train_class ? String(row.train_class) : null,
            coaches: Array.isArray(row.live_loading_coaches)
              ? (row.live_loading_coaches as Array<{
                  coachNumber: string;
                  loadingPct: number;
                }>)
              : [],
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 30, swrSec: 60 },
  );
}

export async function getStationFrequencyLeaderboard(
  window: TimeWindow,
  direction: "busiest" | "quietest",
  limit = 40,
  cityId?: string | null,
): Promise<StationFrequencyRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  const activeCity = getSiteCityById(normalizedCityId);
  return cachedQuery(
    `lb:station-freq:${window}:${direction}:${limit}:${normalizedCityId}:${today}`,
    async () => {
      const cutoff = getCutoffDateStr(window);
      const days = windowToDays(window);
      const crsExpr = effectiveStationCrsSql();
      const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
      if (activeCity && cityTiplocs.length === 0) return [];
      const cityFilterSql =
        cityTiplocs.length > 0
          ? sql`AND tiploc = ANY(${sqlCityTiplocArray(cityTiplocs)})`
          : sql``;
      const orderSql =
        direction === "busiest"
          ? sql`ORDER BY SUM(total_calls) DESC, effective_crs ASC`
          : sql`ORDER BY SUM(total_calls) ASC, effective_crs ASC`;

      try {
        const [activeDaysRes, res] = await Promise.all([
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
            WITH station_rows AS (
              SELECT
                tiploc,
                ${crsExpr} AS effective_crs,
                total_calls,
                observed_calls,
                evaluated_calls,
                origin_count,
                dest_count,
                delayed_calls,
                total_delay_min,
                cancelled_calls
              FROM daily_station_stats
              WHERE stat_date >= ${cutoff}
                AND stat_date <= ${today}
                ${cityFilterSql}
            )
            SELECT
              effective_crs AS crs,
              (ARRAY_AGG(tiploc ORDER BY total_calls DESC))[1] AS tiploc,
              SUM(total_calls)::int AS total_calls,
              SUM(observed_calls)::int AS observed_calls,
              SUM(evaluated_calls)::int AS evaluated_calls,
              SUM(origin_count)::int AS origin_count,
              SUM(dest_count)::int AS dest_count,
              SUM(delayed_calls)::int AS delayed_calls,
              SUM(total_delay_min)::int AS total_delay_min,
              SUM(cancelled_calls)::int AS cancelled_calls
            FROM station_rows
            WHERE effective_crs IS NOT NULL
              AND LEFT(effective_crs, 1) <> 'X'
            GROUP BY effective_crs
            HAVING SUM(total_calls) > 0
            ${orderSql}
            LIMIT 5000
          `),
        ]);

        const windowActiveDays = computeEffectiveActiveDays(
          activeDaysRes.rows[0] as DailyStationTotalRow | undefined,
          days,
        );

        return (res.rows as Array<Record<string, unknown>>)
          .map((row) => {
            const crs = row.crs ? String(row.crs) : null;
            const rawTiploc = String(row.tiploc ?? "");
            const canonical = crs ? resolveStationByCode(crs) : null;
            const resolvedCrs = canonical?.crs ?? crs;
            if (!isNationalRailCrs(resolvedCrs)) return null;
            if (direction === "quietest" && isClosedStationCrs(resolvedCrs)) {
              return null;
            }
            const tiploc = canonical?.known ? canonical.tiploc : rawTiploc;
            const totalCalls = Number(row.total_calls ?? 0);
            const observedCalls = Number(row.observed_calls ?? 0);
            const evaluatedCalls = Number(row.evaluated_calls ?? 0);
            const delayDenom =
              observedCalls > 0
                ? observedCalls
                : evaluatedCalls === 0
                  ? totalCalls
                  : 0;
            return {
              tiploc,
              stationName: canonical?.known
                ? canonical.name
                : displayStationName(tiploc, crs),
              crs: resolvedCrs,
              totalCalls,
              avgCallsPerDay: Math.round(totalCalls / windowActiveDays),
              originCount: Number(row.origin_count ?? 0),
              destCount: Number(row.dest_count ?? 0),
              delayedCalls: Number(row.delayed_calls ?? 0),
              avgDelayMin:
                delayDenom > 0
                  ? Number(
                      (Number(row.total_delay_min ?? 0) / delayDenom).toFixed(1),
                    )
                  : 0,
              cancelledCalls: Number(row.cancelled_calls ?? 0),
            };
          })
          .filter((r): r is StationFrequencyRow => r !== null)
          .slice(0, limit);
      } catch {
        return [];
      }
    },
    { ttlSec: 120, swrSec: 300 },
  );
}

export interface LatestDisruptionRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorShortName: string;
  claimUrl: string;
  routeSlug: string | null;
  originName: string;
  destName: string;
  scheduledDeparture: string | null;
  delayMin: number | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  reasonText: string | null;
  delayRepayTier: string;
  delayRepayEligible: boolean;
  trainClass: string | null;
}

export async function getLatestDisruptions(
  limit = 8,
): Promise<LatestDisruptionRow[]> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `lb:latest-disruptions:${limit}:${today}`,
    async () => {
      const excludedTocs = sqlExcludedTocs();
      const recentCutoff = offsetUkDateStr(-3);
      try {
        const res = await db.execute(sql`
          SELECT
            sr.rid,
            sr.uid,
            sr.headcode,
            sr.service_date,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.scheduled_departure,
            sr.delay_min,
            sr.is_cancelled,
            sr.is_part_cancelled,
            sr.cancel_reason_code,
            sr.late_reason_code,
            sr.delay_repay_tier,
            sr.delay_repay_eligible,
            sr.train_class,
            r.slug AS route_slug,
            r.origin_name,
            r.dest_name
          FROM service_runs sr
          LEFT JOIN routes r ON r.id = sr.route_id
          WHERE sr.toc_code NOT IN (${excludedTocs})
            AND sr.service_date >= ${recentCutoff}
            AND sr.service_date <= ${today}
            AND (
              sr.actual_arrival IS NOT NULL
              OR (sr.scheduled_departure IS NOT NULL AND sr.scheduled_departure <= NOW())
            )
            AND (
              sr.is_cancelled
              OR sr.is_part_cancelled
              OR (sr.actual_arrival IS NOT NULL AND COALESCE(sr.delay_min, 0) >= 15)
            )
          ORDER BY COALESCE(sr.actual_arrival, sr.scheduled_departure) DESC NULLS LAST, sr.service_date DESC
          LIMIT ${limit}
        `);

        return (res.rows as Array<Record<string, unknown>>).map((row) => {
          const tocCode = String(row.toc_code ?? "UNK");
          const op = resolveOperator(tocCode);
          const isCancelled = Boolean(row.is_cancelled);
          const reasonCode = isCancelled
            ? row.cancel_reason_code != null
              ? Number(row.cancel_reason_code)
              : null
            : row.late_reason_code != null
              ? Number(row.late_reason_code)
              : row.cancel_reason_code != null
                ? Number(row.cancel_reason_code)
                : null;

          return {
            rid: String(row.rid),
            uid: String(row.uid),
            headcode: row.headcode ? String(row.headcode) : null,
            serviceDate: String(row.service_date),
            tocCode,
            operatorShortName: op.shortName,
            claimUrl: op.claimUrl,
            routeSlug: row.route_slug ? String(row.route_slug) : null,
            originName: displayStationName(String(row.origin_tiploc), row.origin_name),
            destName: displayStationName(String(row.dest_tiploc), row.dest_name),
            scheduledDeparture: row.scheduled_departure
              ? new Date(String(row.scheduled_departure)).toISOString()
              : null,
            delayMin: row.delay_min != null ? Number(row.delay_min) : null,
            isCancelled,
            isPartCancelled: Boolean(row.is_part_cancelled),
            reasonText: resolveReason(
              reasonCode,
              isCancelled || Boolean(row.is_part_cancelled) ? "cancel" : "late",
            ),
            delayRepayTier: String(row.delay_repay_tier ?? "none"),
            delayRepayEligible: Boolean(row.delay_repay_eligible),
            trainClass: row.train_class ? String(row.train_class) : null,
          };
        });
      } catch {
        return [];
      }
    },
    { ttlSec: 30, swrSec: 60 },
  );
}

export interface NetworkRecords {
  worstDelay: {
    rid: string;
    originName: string;
    destName: string;
    delayMin: number;
    operatorShortName: string;
    serviceDate: string;
  } | null;
  mostClaimableRoute: {
    slug: string;
    originName: string;
    destName: string;
    drEligibleRuns: number;
    drEligiblePct: number;
  } | null;
  longestJourney: {
    slug: string;
    originName: string;
    destName: string;
    avgDurationMin: number;
  } | null;
  biggestTrain: {
    rid: string;
    originName: string;
    destName: string;
    carriageCount: number;
    totalSeats: number | null;
    trainClass: string | null;
  } | null;
  busiestStation: {
    code: string;
    stationName: string;
    avgCallsPerDay: number;
  } | null;
}

export async function getNetworkRecords(
  window: TimeWindow,
): Promise<NetworkRecords> {
  const [delayedServices, drRoutes, longestJourneys, biggestTrains, stations] =
    await Promise.all([
      getMostDelayedServices(window, 1),
      getRouteLeaderboard(window, "delay_repay", 1),
      getJourneyDurationLeaderboard(window, "longest", 1),
      getTrainSizeLeaderboard(window, "biggest", 1),
      getStationFrequencyLeaderboard(window, "busiest", 1),
    ]);

  const topDelay = delayedServices[0];
  const topDr = drRoutes[0];
  const topLong = longestJourneys[0];
  const topBig = biggestTrains[0];
  const topStation = stations[0];

  return {
    worstDelay: topDelay
      ? {
          rid: topDelay.rid,
          originName: topDelay.originName,
          destName: topDelay.destName,
          delayMin: topDelay.delayMin,
          operatorShortName: topDelay.operatorShortName,
          serviceDate: topDelay.serviceDate,
        }
      : null,
    mostClaimableRoute:
      topDr && topDr.drEligibleRuns > 0
        ? {
            slug: topDr.slug,
            originName: topDr.originName,
            destName: topDr.destName,
            drEligibleRuns: topDr.drEligibleRuns,
            drEligiblePct: Number(
              (
                (topDr.drEligibleRuns /
                  Math.max(topDr.evaluatedRuns, 1)) *
                100
              ).toFixed(1),
            ),
          }
        : null,
    longestJourney: topLong
      ? {
          slug: topLong.slug,
          originName: topLong.originName,
          destName: topLong.destName,
          avgDurationMin: topLong.avgDurationMin,
        }
      : null,
    biggestTrain: topBig
      ? {
          rid: topBig.rid,
          originName: topBig.originName,
          destName: topBig.destName,
          carriageCount: topBig.carriageCount,
          totalSeats: topBig.totalSeats,
          trainClass: topBig.trainClass,
        }
      : null,
    busiestStation: topStation
      ? {
          code: topStation.crs ?? topStation.tiploc,
          stationName: topStation.stationName,
          avgCallsPerDay: topStation.avgCallsPerDay,
        }
      : null,
  };
}

export async function getLastDataUpdatedAt(): Promise<string | null> {
  return cachedQuery(
    "lb:last-updated",
    async () => {
      try {
        const hbRes = await db.execute(sql`
          SELECT MAX(last_flush_at) AS latest_update
          FROM worker_heartbeats
        `);
        const hbVal = (hbRes.rows[0] as { latest_update?: unknown } | undefined)
          ?.latest_update;
        if (hbVal) {
          return new Date(String(hbVal)).toISOString();
        }
        const res = await db.execute(sql`
          SELECT MAX(updated_at) AS latest_update
          FROM daily_operator_stats
        `);
        const val = (res.rows[0] as { latest_update?: unknown } | undefined)
          ?.latest_update;
        return val ? new Date(String(val)).toISOString() : null;
      } catch {
        return null;
      }
    },
    { ttlSec: 30, swrSec: 60 },
  );
}

export interface ArchiveCoverage {
  earliestDate: string | null;
  latestDate: string | null;
  activeDays: number;
}

export async function getArchiveCoverage(): Promise<ArchiveCoverage> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `archive:coverage:${today}`,
    async () => {
      try {
        const res = await db.execute(sql`
          SELECT
            MIN(stat_date) AS earliest_date,
            MAX(stat_date) AS latest_date,
            COUNT(DISTINCT stat_date)::int AS active_days
          FROM daily_operator_stats
          WHERE stat_date <= ${today}
            AND ${sqlValidStatDateClause(sql`stat_date`, today)}
        `);
        const row = res.rows[0] as
          | {
              earliest_date?: unknown;
              latest_date?: unknown;
              active_days?: unknown;
            }
          | undefined;
        return {
          earliestDate:
            typeof row?.earliest_date === "string" ? row.earliest_date : null,
          latestDate:
            typeof row?.latest_date === "string" ? row.latest_date : null,
          activeDays: Number(row?.active_days ?? 0),
        };
      } catch {
        return { earliestDate: null, latestDate: null, activeDays: 0 };
      }
    },
    { ttlSec: 300, swrSec: 600 },
  );
}

export async function getPopularQuickLinks(): Promise<
  Array<{ label: string; href: string }>
> {
  const today = getTodayUkDateStr();
  return cachedQuery(
    `lb:popular-quick-links:${today}`,
    async () => {
      const links: Array<{ label: string; href: string }> = [];
      const excludedTocs = sqlExcludedTocs();
      const crsExpr = effectiveStationCrsSql();
      try {
        const [topRoutes, topStations] = await Promise.all([
          db.execute(sql`
            SELECT r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name
            FROM daily_route_stats d
            INNER JOIN routes r ON r.id = d.route_id
            WHERE NOT r.is_circular
              AND r.origin_tiploc <> r.dest_tiploc
              AND d.stat_date <= ${today}
              AND d.toc_code NOT IN (${excludedTocs})
            GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name
            ORDER BY SUM(d.total_runs) DESC
            LIMIT 3
          `),
          db.execute(sql`
            WITH station_rows AS (
              SELECT tiploc, ${crsExpr} AS effective_crs, total_calls
              FROM daily_station_stats
              WHERE stat_date <= ${today}
            )
            SELECT
              effective_crs AS crs,
              (ARRAY_AGG(tiploc ORDER BY total_calls DESC))[1] AS tiploc
            FROM station_rows
            WHERE effective_crs IS NOT NULL
              AND LEFT(effective_crs, 1) <> 'X'
            GROUP BY effective_crs
            ORDER BY SUM(total_calls) DESC
            LIMIT 3
          `),
        ]);

        for (const r of topRoutes.rows as Array<Record<string, unknown>>) {
          const originName = displayStationName(
            String(r.origin_tiploc ?? ""),
            r.origin_name,
          );
          const destName = displayStationName(
            String(r.dest_tiploc ?? ""),
            r.dest_name,
          );
          links.push({
            label: `${originName} to ${destName}`,
            href:
              originName !== destName
                ? `/crowding/${buildCorridorSlug(originName, destName)}`
                : `/route/${r.slug}`,
          });
        }
        for (const s of topStations.rows as Array<Record<string, unknown>>) {
          const crs = s.crs ? String(s.crs) : null;
          const tiploc = String(s.tiploc ?? "");
          const resolved = crs ? resolveStationByCode(crs) : resolveStation(tiploc);
          const code = resolved?.crs ?? crs ?? tiploc;
          const name = resolved?.known
            ? resolved.name
            : displayStationName(tiploc, crs);
          links.push({
            label: `${name} (${code})`,
            href: `/station/${code}`,
          });
        }
      } catch {
        // Ignore when DB is empty
      }
      return links;
    },
    { ttlSec: 300, swrSec: 600 },
  );
}
