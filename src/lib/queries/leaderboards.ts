import { sql } from "drizzle-orm";
import { db } from "@/db";
import { workerHeartbeats } from "@/db/schema";
import { resolveOperator } from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import { displayStationName, resolveStation } from "@/lib/rail/stations";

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
  const days = windowToDays(window);
  const d = new Date(Date.now() - (days - 1) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export interface NetworkSummary {
  totalRuns: number;
  onTimePct: number;
  ppmPct: number;
  avgDelayMin: number;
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
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  delayRepayThresholdMin: number;
  totalRuns: number;
  delayedRuns: number;
  totalDelayMin: number;
  avgDelayMin: number;
  maxDelayMin: number;
  cancelledRuns: number;
  cancelRatePct: number;
  onTime3mPct: number;
  onTime5mPct: number;
  dr15Runs: number;
  dr30Runs: number;
  dr60Runs: number;
  drEligibleRuns: number;
  avgDurationMin: number | null;
  avgCarriages: number | null;
  avgSeats: number | null;
}

export interface OperatorLeaderboardRow {
  tocCode: string;
  name: string;
  shortName: string;
  delayRepayMin: number;
  totalRuns: number;
  delayedRuns: number;
  avgDelayMin: number;
  maxDelayMin: number;
  cancelledRuns: number;
  cancelRatePct: number;
  onTime3mPct: number;
  onTime5mPct: number;
  dr15Runs: number;
  dr30Runs: number;
  dr60Runs: number;
  drEligibleRuns: number;
  loadingReportedRuns: number;
  avgLoadingPct: number | null;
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
  tocCode: string;
  operatorShortName: string;
  totalRuns: number;
  avgDurationMin: number;
  minDurationMin: number;
  maxDurationMin: number;
}

export interface TrainSizeRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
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
  onTime3mPct: number;
  avgDelayMin: number;
  cancelledRuns: number;
  cancelRatePct: number;
  dr15Runs: number;
  avgCarriages: number | null;
  avgSeats: number | null;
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

async function getAdaptiveMinRuns(): Promise<number> {
  try {
    const res = await db.execute(sql`
      SELECT COALESCE(SUM(total_runs), 0)::int AS total
      FROM daily_operator_stats
    `);
    const total = Number(
      (res.rows[0] as { total?: number } | undefined)?.total ?? 0,
    );
    if (total < 400) return 1;
    if (total < 2500) return 3;
    return 5;
  } catch {
    return 1;
  }
}

export async function getFeedHeartbeats() {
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
}

export async function getNetworkSummary(
  window: TimeWindow,
): Promise<NetworkSummary> {
  const cutoff = getCutoffDateStr(window);
  try {
    const [aggRes, routeCountRes] = await Promise.all([
      db.execute(sql`
        SELECT
          COALESCE(SUM(total_runs), 0)::int AS total_runs,
          COALESCE(SUM(on_time_3m_runs), 0)::int AS on_time_3m_runs,
          COALESCE(SUM(on_time_5m_runs), 0)::int AS on_time_5m_runs,
          COALESCE(SUM(total_delay_min), 0)::int AS total_delay_min,
          COALESCE(SUM(cancelled_runs), 0)::int AS cancelled_runs,
          COALESCE(SUM(dr_eligible_runs), 0)::int AS dr_eligible_runs,
          COUNT(DISTINCT toc_code)::int AS active_operators,
          MAX(stat_date) AS latest_date
        FROM daily_operator_stats
        WHERE stat_date >= ${cutoff}
      `),
      db.execute(sql`
        SELECT COUNT(DISTINCT route_id)::int AS active_routes
        FROM daily_route_stats
        WHERE stat_date >= ${cutoff}
      `),
    ]);

    const row = aggRes.rows[0] as Record<string, unknown> | undefined;
    const totalRuns = Number(row?.total_runs ?? 0);
    const cancelledRuns = Number(row?.cancelled_runs ?? 0);
    const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);

    return {
      totalRuns,
      onTimePct:
        totalRuns > 0
          ? Number(
              ((Number(row?.on_time_3m_runs ?? 0) / nonCancelled) * 100).toFixed(
                1,
              ),
            )
          : 0,
      ppmPct:
        totalRuns > 0
          ? Number(
              ((Number(row?.on_time_5m_runs ?? 0) / totalRuns) * 100).toFixed(1),
            )
          : 0,
      avgDelayMin:
        totalRuns > 0
          ? Number((Number(row?.total_delay_min ?? 0) / nonCancelled).toFixed(1))
          : 0,
      cancellationPct:
        totalRuns > 0
          ? Number(((cancelledRuns / totalRuns) * 100).toFixed(1))
          : 0,
      drEligibleRuns: Number(row?.dr_eligible_runs ?? 0),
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
      onTimePct: 0,
      ppmPct: 0,
      avgDelayMin: 0,
      cancellationPct: 0,
      drEligibleRuns: 0,
      activeRoutes: 0,
      activeOperators: 0,
      latestDate: null,
    };
  }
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
): Promise<RouteLeaderboardRow[]> {
  const cutoff = getCutoffDateStr(window);
  const minRuns = await getAdaptiveMinRuns();

  const orderSql =
    sortBy === "avg_delay"
      ? sql`ORDER BY (SUM(d.total_delay_min)::float / GREATEST(SUM(d.total_runs) - SUM(d.cancelled_runs), 1)) DESC, SUM(d.total_runs) DESC`
      : sortBy === "total_delay_min"
        ? sql`ORDER BY SUM(d.total_delay_min) DESC, SUM(d.delayed_runs) DESC`
        : sortBy === "cancelled"
          ? sql`ORDER BY (SUM(d.cancelled_runs)::float / GREATEST(SUM(d.total_runs), 1)) DESC, SUM(d.cancelled_runs) DESC`
          : sortBy === "punctual"
            ? sql`ORDER BY (SUM(d.on_time_3m_runs)::float / GREATEST(SUM(d.total_runs), 1)) DESC, (SUM(d.total_delay_min)::float / GREATEST(SUM(d.total_runs), 1)) ASC`
            : sortBy === "delay_repay"
              ? sql`ORDER BY SUM(d.dr_eligible_runs) DESC, (SUM(d.dr15_runs) + SUM(d.dr30_runs) + SUM(d.dr60_runs)) DESC`
              : sql`ORDER BY SUM(d.delayed_runs) DESC, SUM(d.total_delay_min) DESC`;

  try {
    const res = await db.execute(sql`
      SELECT
        r.id AS route_id,
        r.slug,
        r.origin_tiploc,
        r.dest_tiploc,
        r.origin_name,
        r.dest_name,
        r.origin_crs,
        r.dest_crs,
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
      WHERE d.stat_date >= ${cutoff}
      GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
      HAVING SUM(d.total_runs) >= ${minRuns}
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
      const totalRuns = Number(row.total_runs ?? 0);
      const cancelledRuns = Number(row.cancelled_runs ?? 0);
      const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);
      const totalDelayMin = Number(row.total_delay_min ?? 0);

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
        totalRuns,
        delayedRuns: Number(row.delayed_runs ?? 0),
        totalDelayMin,
        avgDelayMin: Number((totalDelayMin / nonCancelled).toFixed(1)),
        maxDelayMin: Number(row.max_delay_min ?? 0),
        cancelledRuns,
        cancelRatePct: Number(((cancelledRuns / Math.max(totalRuns, 1)) * 100).toFixed(1)),
        onTime3mPct: Number(((Number(row.on_time_3m_runs ?? 0) / Math.max(totalRuns, 1)) * 100).toFixed(1)),
        onTime5mPct: Number(((Number(row.on_time_5m_runs ?? 0) / Math.max(totalRuns, 1)) * 100).toFixed(1)),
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
  } catch {
    return [];
  }
}

export async function getOperatorLeaderboard(
  window: TimeWindow,
  sortBy: "punctual" | "cancelled" | "delayed" | "delay_repay",
): Promise<OperatorLeaderboardRow[]> {
  const cutoff = getCutoffDateStr(window);

  const orderSql =
    sortBy === "cancelled"
      ? sql`ORDER BY (SUM(cancelled_runs)::float / GREATEST(SUM(total_runs), 1)) DESC, SUM(cancelled_runs) DESC`
      : sortBy === "delayed"
        ? sql`ORDER BY (SUM(total_delay_min)::float / GREATEST(SUM(total_runs) - SUM(cancelled_runs), 1)) DESC`
        : sortBy === "delay_repay"
          ? sql`ORDER BY SUM(dr_eligible_runs) DESC`
          : sql`ORDER BY (SUM(on_time_3m_runs)::float / GREATEST(SUM(total_runs), 1)) DESC, SUM(total_runs) DESC`;

  try {
    const res = await db.execute(sql`
      SELECT
        toc_code,
        SUM(total_runs)::int AS total_runs,
        SUM(delayed_runs)::int AS delayed_runs,
        SUM(total_delay_min)::int AS total_delay_min,
        MAX(max_delay_min)::int AS max_delay_min,
        SUM(cancelled_runs)::int AS cancelled_runs,
        SUM(on_time_3m_runs)::int AS on_time_3m_runs,
        SUM(on_time_5m_runs)::int AS on_time_5m_runs,
        SUM(dr15_runs)::int AS dr15_runs,
        SUM(dr30_runs)::int AS dr30_runs,
        SUM(dr60_runs)::int AS dr60_runs,
        SUM(dr_eligible_runs)::int AS dr_eligible_runs,
        SUM(loading_reported_runs)::int AS loading_reported_runs,
        ROUND(AVG(avg_loading_pct))::int AS avg_loading_pct
      FROM daily_operator_stats
      WHERE stat_date >= ${cutoff}
      GROUP BY toc_code
      HAVING SUM(total_runs) >= 1
      ${orderSql}
    `);

    return (res.rows as Array<Record<string, unknown>>).map((row) => {
      const tocCode = String(row.toc_code);
      const op = resolveOperator(tocCode);
      const totalRuns = Number(row.total_runs ?? 0);
      const cancelledRuns = Number(row.cancelled_runs ?? 0);
      const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);
      const totalDelayMin = Number(row.total_delay_min ?? 0);

      return {
        tocCode,
        name: op.name,
        shortName: op.shortName,
        delayRepayMin: op.delayRepayMin,
        totalRuns,
        delayedRuns: Number(row.delayed_runs ?? 0),
        avgDelayMin: Number((totalDelayMin / nonCancelled).toFixed(1)),
        maxDelayMin: Number(row.max_delay_min ?? 0),
        cancelledRuns,
        cancelRatePct: Number(((cancelledRuns / Math.max(totalRuns, 1)) * 100).toFixed(1)),
        onTime3mPct: Number(((Number(row.on_time_3m_runs ?? 0) / Math.max(totalRuns, 1)) * 100).toFixed(1)),
        onTime5mPct: Number(((Number(row.on_time_5m_runs ?? 0) / Math.max(totalRuns, 1)) * 100).toFixed(1)),
        dr15Runs: Number(row.dr15_runs ?? 0),
        dr30Runs: Number(row.dr30_runs ?? 0),
        dr60Runs: Number(row.dr60_runs ?? 0),
        drEligibleRuns: Number(row.dr_eligible_runs ?? 0),
        loadingReportedRuns: Number(row.loading_reported_runs ?? 0),
        avgLoadingPct:
          row.avg_loading_pct != null ? Number(row.avg_loading_pct) : null,
      };
    });
  } catch {
    return [];
  }
}

export async function getMostDelayedServices(
  window: TimeWindow,
  limit = 25,
): Promise<DelayedServiceRow[]> {
  const cutoff = getCutoffDateStr(window);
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
        AND sr.delay_min IS NOT NULL
        AND sr.delay_min > 0
        AND NOT sr.is_cancelled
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
        reasonText: resolveReason(reasonCode),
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
}

export async function getReasonBreakdown(
  window: TimeWindow,
  kind: "cancel" | "late",
  limit = 15,
): Promise<ReasonBreakdownRow[]> {
  const cutoff = getCutoffDateStr(window);
  try {
    const res =
      kind === "cancel"
        ? await db.execute(sql`
            SELECT cancel_reason_code AS code, COUNT(*)::int AS cnt
            FROM service_runs
            WHERE service_date >= ${cutoff}
              AND cancel_reason_code IS NOT NULL
              AND (is_cancelled OR is_part_cancelled)
            GROUP BY cancel_reason_code
            ORDER BY cnt DESC
            LIMIT ${limit}
          `)
        : await db.execute(sql`
            SELECT late_reason_code AS code, COUNT(*)::int AS cnt
            FROM service_runs
            WHERE service_date >= ${cutoff}
              AND late_reason_code IS NOT NULL
              AND COALESCE(delay_min, 0) > 0
            GROUP BY late_reason_code
            ORDER BY cnt DESC
            LIMIT ${limit}
          `);

    const rows = (res.rows as Array<{ code: number; cnt: number }>)
      .map((r) => {
        const description = resolveReason(Number(r.code));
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
    const total = rows.reduce((acc, r) => acc + r.occurrences, 0) || 1;
    return rows.map((r) => ({
      code: r.code,
      description: r.description,
      kind,
      occurrences: r.occurrences,
      sharePct: Number(((r.occurrences / total) * 100).toFixed(1)),
    }));
  } catch {
    return [];
  }
}

export async function getJourneyDurationLeaderboard(
  window: TimeWindow,
  direction: "longest" | "shortest",
  limit = 25,
): Promise<JourneyDurationRow[]> {
  const cutoff = getCutoffDateStr(window);
  const minRuns = await getAdaptiveMinRuns();
  const orderSql =
    direction === "longest"
      ? sql`ORDER BY ROUND(AVG(d.avg_duration_min)) DESC, MAX(d.max_duration_min) DESC`
      : sql`ORDER BY ROUND(AVG(d.avg_duration_min)) ASC, MIN(d.min_duration_min) ASC`;

  try {
    const res = await db.execute(sql`
      SELECT
        r.id AS route_id,
        r.slug,
        r.origin_tiploc,
        r.dest_tiploc,
        r.origin_name,
        r.dest_name,
        r.origin_crs,
        r.dest_crs,
        MAX(d.toc_code) AS toc_code,
        SUM(d.total_runs)::int AS total_runs,
        ROUND(AVG(d.avg_duration_min))::int AS avg_duration_min,
        MIN(d.min_duration_min)::int AS min_duration_min,
        MAX(d.max_duration_min)::int AS max_duration_min
      FROM daily_route_stats d
      INNER JOIN routes r ON r.id = d.route_id
      WHERE d.stat_date >= ${cutoff}
        AND d.avg_duration_min IS NOT NULL
        AND d.avg_duration_min > 0
      GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name, r.origin_crs, r.dest_crs
      HAVING SUM(d.total_runs) >= ${minRuns}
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
      return {
        routeId: Number(row.route_id),
        slug: String(row.slug),
        originName: displayStationName(originTiploc, row.origin_name),
        destName: displayStationName(destTiploc, row.dest_name),
        originCrs: origin.crs ?? (row.origin_crs ? String(row.origin_crs) : null),
        destCrs: dest.crs ?? (row.dest_crs ? String(row.dest_crs) : null),
        tocCode,
        operatorShortName: op.shortName,
        totalRuns: Number(row.total_runs ?? 0),
        avgDurationMin: Number(row.avg_duration_min ?? 0),
        minDurationMin: Number(row.min_duration_min ?? row.avg_duration_min ?? 0),
        maxDurationMin: Number(row.max_duration_min ?? row.avg_duration_min ?? 0),
      };
    });
  } catch {
    return [];
  }
}

export async function getTrainSizeLeaderboard(
  window: TimeWindow,
  order: "biggest" | "smallest",
  limit = 20,
): Promise<TrainSizeRow[]> {
  const cutoff = getCutoffDateStr(window);
  const orderSql =
    order === "biggest"
      ? sql`ORDER BY sr.carriage_count DESC, COALESCE(sr.total_seats, 0) DESC, sr.service_date DESC`
      : sql`ORDER BY sr.carriage_count ASC, COALESCE(sr.total_seats, 999999) ASC, sr.service_date DESC`;

  try {
    const res = await db.execute(sql`
      SELECT DISTINCT ON (sr.uid, sr.carriage_count, sr.total_seats)
        sr.rid,
        sr.uid,
        sr.headcode,
        sr.service_date,
        sr.toc_code,
        sr.origin_tiploc,
        sr.dest_tiploc,
        sr.carriage_count,
        sr.total_seats,
        sr.total_length_mm,
        sr.train_class,
        sr.unit_numbers,
        r.slug AS route_slug,
        r.origin_name,
        r.dest_name
      FROM service_runs sr
      LEFT JOIN routes r ON r.id = sr.route_id
      WHERE sr.service_date >= ${cutoff}
        AND sr.carriage_count IS NOT NULL
        AND sr.carriage_count > 0
      ORDER BY sr.uid, sr.carriage_count, sr.total_seats, sr.service_date DESC
    `);

    const rows = (res.rows as Array<Record<string, unknown>>).map((row) => {
      const tocCode = String(row.toc_code ?? "UNK");
      const op = resolveOperator(tocCode);
      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      return {
        rid: String(row.rid),
        uid: String(row.uid),
        headcode: row.headcode ? String(row.headcode) : null,
        serviceDate: String(row.service_date),
        tocCode,
        operatorShortName: op.shortName,
        routeSlug: row.route_slug ? String(row.route_slug) : null,
        originName: displayStationName(originTiploc, row.origin_name),
        destName: displayStationName(destTiploc, row.dest_name),
        carriageCount: Number(row.carriage_count),
        totalSeats: row.total_seats != null ? Number(row.total_seats) : null,
        totalLengthMm:
          row.total_length_mm != null ? Number(row.total_length_mm) : null,
        trainClass: row.train_class ? String(row.train_class) : null,
        unitNumbers: Array.isArray(row.unit_numbers)
          ? (row.unit_numbers as string[])
          : [],
      };
    });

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

    void orderSql;
    return rows.slice(0, limit);
  } catch {
    return [];
  }
}

export async function getFleetReliabilityLeaderboard(
  window: TimeWindow,
): Promise<FleetReliabilityRow[]> {
  const cutoff = getCutoffDateStr(window);
  try {
    const res = await db.execute(sql`
      SELECT
        train_class,
        SUM(total_runs)::int AS total_runs,
        SUM(on_time_3m_runs)::int AS on_time_3m_runs,
        SUM(total_delay_min)::int AS total_delay_min,
        SUM(cancelled_runs)::int AS cancelled_runs,
        SUM(dr15_runs)::int AS dr15_runs,
        ROUND(AVG(avg_carriages))::int AS avg_carriages,
        ROUND(AVG(avg_seats))::int AS avg_seats,
        SUM(total_defects)::int AS total_defects,
        SUM(runs_with_defects)::int AS runs_with_defects,
        (
          SELECT COALESCE(jsonb_agg(DISTINCT f), '[]'::jsonb)
          FROM daily_fleet_stats df2, jsonb_array_elements_text(df2.fleet_ids) f
          WHERE df2.train_class = d.train_class AND df2.stat_date >= ${cutoff}
        ) AS fleet_ids,
        (
          SELECT COALESCE(jsonb_agg(DISTINCT t), '[]'::jsonb)
          FROM daily_fleet_stats df3, jsonb_array_elements_text(df3.toc_codes) t
          WHERE df3.train_class = d.train_class AND df3.stat_date >= ${cutoff}
        ) AS toc_codes
      FROM daily_fleet_stats d
      WHERE stat_date >= ${cutoff}
      GROUP BY train_class
      ORDER BY SUM(total_runs) DESC
    `);

    return (res.rows as Array<Record<string, unknown>>).map((row) => {
      const totalRuns = Number(row.total_runs ?? 0);
      const cancelledRuns = Number(row.cancelled_runs ?? 0);
      const nonCancelled = Math.max(totalRuns - cancelledRuns, 1);
      const totalDelayMin = Number(row.total_delay_min ?? 0);

      return {
        trainClass: String(row.train_class),
        fleetIds: Array.isArray(row.fleet_ids)
          ? (row.fleet_ids as string[])
          : [],
        tocCodes: Array.isArray(row.toc_codes)
          ? (row.toc_codes as string[])
          : [],
        totalRuns,
        onTime3mPct: Number(
          ((Number(row.on_time_3m_runs ?? 0) / Math.max(totalRuns, 1)) * 100).toFixed(1),
        ),
        avgDelayMin: Number((totalDelayMin / nonCancelled).toFixed(1)),
        cancelledRuns,
        cancelRatePct: Number(
          ((cancelledRuns / Math.max(totalRuns, 1)) * 100).toFixed(1),
        ),
        dr15Runs: Number(row.dr15_runs ?? 0),
        avgCarriages:
          row.avg_carriages != null ? Number(row.avg_carriages) : null,
        avgSeats: row.avg_seats != null ? Number(row.avg_seats) : null,
        totalDefects: Number(row.total_defects ?? 0),
        runsWithDefects: Number(row.runs_with_defects ?? 0),
      };
    });
  } catch {
    return [];
  }
}

export async function getLiveLoadingServices(
  limit = 50,
): Promise<LiveLoadingRow[]> {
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
}

export async function getStationFrequencyLeaderboard(
  window: TimeWindow,
  direction: "busiest" | "quietest",
  limit = 40,
): Promise<StationFrequencyRow[]> {
  const cutoff = getCutoffDateStr(window);
  const days = windowToDays(window);
  const orderSql =
    direction === "busiest"
      ? sql`ORDER BY SUM(total_calls) DESC`
      : sql`ORDER BY SUM(total_calls) ASC, station_name ASC`;

  try {
    const res = await db.execute(sql`
      SELECT
        tiploc,
        MAX(station_name) AS station_name,
        MAX(crs) AS crs,
        SUM(total_calls)::int AS total_calls,
        SUM(origin_count)::int AS origin_count,
        SUM(dest_count)::int AS dest_count,
        SUM(delayed_calls)::int AS delayed_calls,
        SUM(total_delay_min)::int AS total_delay_min,
        SUM(cancelled_calls)::int AS cancelled_calls,
        COUNT(DISTINCT stat_date)::int AS active_days
      FROM daily_station_stats
      WHERE stat_date >= ${cutoff}
        AND crs IS NOT NULL
      GROUP BY tiploc
      HAVING SUM(total_calls) > 0
      ${orderSql}
      LIMIT ${limit}
    `);

    return (res.rows as Array<Record<string, unknown>>).map((row) => {
      const tiploc = String(row.tiploc);
      const resolved = resolveStation(tiploc);
      const totalCalls = Number(row.total_calls ?? 0);
      const activeDays = Math.max(Number(row.active_days ?? 1), 1);
      const divisor = Math.min(days, activeDays);
      return {
        tiploc,
        stationName: displayStationName(tiploc, row.station_name),
        crs: resolved.crs ?? (row.crs ? String(row.crs) : null),
        totalCalls,
        avgCallsPerDay: Math.round(totalCalls / divisor),
        originCount: Number(row.origin_count ?? 0),
        destCount: Number(row.dest_count ?? 0),
        delayedCalls: Number(row.delayed_calls ?? 0),
        avgDelayMin:
          totalCalls > 0
            ? Number((Number(row.total_delay_min ?? 0) / totalCalls).toFixed(1))
            : 0,
        cancelledCalls: Number(row.cancelled_calls ?? 0),
      };
    });
  } catch {
    return [];
  }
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
      WHERE (sr.is_cancelled OR sr.is_part_cancelled OR COALESCE(sr.delay_min, 0) >= 15)
      ORDER BY sr.service_date DESC, sr.scheduled_departure DESC NULLS LAST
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
        reasonText: resolveReason(reasonCode),
        delayRepayTier: String(row.delay_repay_tier ?? "none"),
        delayRepayEligible: Boolean(row.delay_repay_eligible),
        trainClass: row.train_class ? String(row.train_class) : null,
      };
    });
  } catch {
    return [];
  }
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
              ((topDr.drEligibleRuns / Math.max(topDr.totalRuns, 1)) * 100).toFixed(1),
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
  try {
    const res = await db.execute(sql`
      SELECT MAX(updated_at) AS latest_update
      FROM service_runs
    `);
    const val = (res.rows[0] as { latest_update?: unknown } | undefined)
      ?.latest_update;
    return val ? new Date(String(val)).toISOString() : null;
  } catch {
    return null;
  }
}

export async function getPopularQuickLinks(): Promise<
  Array<{ label: string; href: string }>
> {
  const links: Array<{ label: string; href: string }> = [];
  try {
    const [topRoutes, topStations] = await Promise.all([
      db.execute(sql`
        SELECT r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name
        FROM daily_route_stats d
        INNER JOIN routes r ON r.id = d.route_id
        GROUP BY r.id, r.slug, r.origin_tiploc, r.dest_tiploc, r.origin_name, r.dest_name
        ORDER BY SUM(d.total_runs) DESC
        LIMIT 3
      `),
      db.execute(sql`
        SELECT tiploc, MAX(station_name) AS station_name, MAX(crs) AS crs
        FROM daily_station_stats
        WHERE crs IS NOT NULL
        GROUP BY tiploc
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
        href: `/route/${r.slug}`,
      });
    }
    for (const s of topStations.rows as Array<Record<string, unknown>>) {
      const tiploc = String(s.tiploc ?? "");
      const resolved = resolveStation(tiploc);
      const code = resolved.crs ?? (s.crs ? String(s.crs) : tiploc);
      const name = displayStationName(tiploc, s.station_name);
      links.push({
        label: `${name} (${code})`,
        href: `/station/${code}`,
      });
    }
  } catch {
    // Ignore when DB is empty
  }
  return links;
}
