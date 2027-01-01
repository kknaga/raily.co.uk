import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import { getIsoDayOfWeek, hhmmToDate, resolveStpPrecedence } from "@/lib/queries/planned-timetables";
import { parseDateParam } from "@/lib/rail/cadence";
import { resolveDisplayRunStatus } from "@/lib/queries/profiles";
import {
  getCutoffDateStr,
  sqlExcludedTocs,
} from "@/lib/queries/leaderboards";
import {
  getCityTiplocs,
  getSiteCityById,
  parseSiteCityId,
} from "@/lib/rail/cities";
import { isPlausibleFormation, isPlausibleSeatCount } from "@/lib/rail/consist-validation";
import { classifyFormationDelta, type FormationDeltaStatus } from "@/lib/rail/intelligence";
import {
  addCalendarDays,
  canonicalizeTocCode,
  getTodayUkDateStr,
  LONG_DISTANCE_TOC_CODES,
  resolveOperator,
} from "@/lib/rail/operators";
import { resolveReason } from "@/lib/rail/reasons";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationByCode,
} from "@/lib/rail/stations";

export type BoardType = "departures" | "arrivals";

export interface UidEnrichment {
  evaluatedRuns: number;
  ppmPct: number | null;
  avgDelayMin: number | null;
  drEligiblePct: number | null;
  usualCarriages: number | null;
  carriageSamples: number;
  scheduledPlatform: string | null;
}

export interface StationBoardRow {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorShortName: string;
  originName: string;
  destName: string;
  counterpartName: string;
  counterpartCode: string | null;
  routeSlug: string | null;
  scheduledTime: string | null;
  actualTime: string | null;
  delayMin: number | null;
  platform: string | null;
  platformSource: "live" | "scheduled" | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  status: string;
  trainClass: string | null;
  carriageCount: number | null;
  totalSeats: number | null;
  usualCarriages: number | null;
  carriageSamples: number;
  formationDelta: FormationDeltaStatus | null;
  uidPpmPct: number | null;
  uidAvgDelayMin: number | null;
  uidEvaluatedRuns: number;
  reasonText: string | null;
}

export interface StationBoardData {
  station: {
    code: string;
    tiploc: string;
    tiplocs: string[];
    name: string;
    crs: string | null;
  };
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  nowIso: string;
  scheduleSource: "live" | "planned";
  rows: StationBoardRow[];
}

export interface ShortFormedServiceRow {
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
  trainClass: string | null;
  carriageCount: number;
  usualCarriages: number;
  carriageSamples: number;
  totalSeats: number | null;
  delayMin: number | null;
  isCancelled: boolean;
  status: string;
}

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function getUidEnrichmentMap({
  uids,
  beforeDate,
  stationTiplocs,
}: {
  uids: string[];
  beforeDate: string;
  stationTiplocs?: string[];
}): Promise<Map<string, UidEnrichment>> {
  const uniqueUids = Array.from(
    new Set(uids.map((u) => u.trim()).filter(Boolean)),
  ).slice(0, 250);
  const map = new Map<string, UidEnrichment>();
  if (uniqueUids.length === 0) return map;

  const cutoff = addCalendarDays(beforeDate, -30);
  const uidsSql = sql.join(
    uniqueUids.map((u) => sql`${u}`),
    sql`, `,
  );
  const longDistSql = sql.join(
    LONG_DISTANCE_TOC_CODES.map((c) => sql`${c}`),
    sql`, `,
  );
  const isoDow = getIsoDayOfWeek(beforeDate);

  try {
    const statsPromise = db.execute(sql`
      SELECT
        uid,
        COUNT(*) FILTER (
          WHERE is_cancelled
            OR is_part_cancelled
            OR (actual_arrival IS NOT NULL AND delay_min IS NOT NULL)
        )::int AS evaluated_runs,
        COUNT(*) FILTER (
          WHERE NOT is_cancelled
            AND NOT is_part_cancelled
            AND actual_arrival IS NOT NULL
            AND delay_min IS NOT NULL
        )::int AS completed_runs,
        COUNT(*) FILTER (
          WHERE NOT is_cancelled
            AND NOT is_part_cancelled
            AND actual_arrival IS NOT NULL
            AND delay_min IS NOT NULL
            AND (
              (toc_code IN (${longDistSql}) AND delay_min <= 9)
              OR (toc_code NOT IN (${longDistSql}) AND delay_min <= 4)
            )
        )::int AS ppm_runs,
        COALESCE(
          SUM(GREATEST(delay_min, 0)) FILTER (
            WHERE NOT is_cancelled
              AND NOT is_part_cancelled
              AND actual_arrival IS NOT NULL
              AND delay_min IS NOT NULL
          ),
          0
        )::int AS total_delay_min,
        COUNT(*) FILTER (WHERE delay_repay_eligible)::int AS dr_runs,
        PERCENTILE_DISC(0.5) WITHIN GROUP (ORDER BY carriage_count)
          FILTER (WHERE NOT is_cancelled AND carriage_count BETWEEN 1 AND (CASE WHEN toc_code = 'CS' THEN 18 ELSE 12 END)) AS usual_carriages,
        COUNT(*) FILTER (WHERE NOT is_cancelled AND carriage_count BETWEEN 1 AND (CASE WHEN toc_code = 'CS' THEN 18 ELSE 12 END))::int AS carriage_samples
      FROM service_runs
      WHERE uid IN (${uidsSql})
        AND service_date >= ${cutoff}
        AND service_date < ${beforeDate}
      GROUP BY uid
    `);

    const tiplocs = stationTiplocs?.filter(Boolean) ?? [];
    const platPromise =
      tiplocs.length > 0 && isoDow
        ? db.execute(sql`
            SELECT DISTINCT ON (ps.uid)
              ps.uid,
              pss.platform
            FROM planned_schedule_stops pss
            INNER JOIN planned_schedules ps
              ON ps.uid = pss.uid
              AND ps.start_date = pss.start_date
              AND ps.stp_indicator = pss.stp_indicator
            WHERE pss.tiploc IN (${sql.join(tiplocs.map((t) => sql`${t}`), sql`, `)})
              AND pss.uid IN (${uidsSql})
              AND pss.platform IS NOT NULL
              AND ps.stp_indicator <> 'C'
              AND ps.start_date <= ${beforeDate}
              AND ps.end_date >= ${beforeDate}
              AND SUBSTRING(ps.days_mask, ${isoDow}, 1) = '1'
              AND NOT EXISTS (
                SELECT 1
                FROM planned_schedules c
                WHERE c.uid = ps.uid
                  AND c.stp_indicator = 'C'
                  AND c.start_date <= ${beforeDate}
                  AND c.end_date >= ${beforeDate}
                  AND SUBSTRING(c.days_mask, ${isoDow}, 1) = '1'
              )
            ORDER BY
              ps.uid,
              CASE ps.stp_indicator WHEN 'O' THEN 3 WHEN 'N' THEN 2 WHEN 'P' THEN 1 ELSE 0 END DESC,
              ps.start_date DESC
          `)
        : Promise.resolve({ rows: [] as Array<Record<string, unknown>> });

    const [statsRes, platRes] = await Promise.all([statsPromise, platPromise]);

    const platMap = new Map<string, string>();
    for (const r of platRes.rows as Array<{ uid?: string; platform?: string | null }>) {
      if (r.uid && r.platform) {
        platMap.set(String(r.uid), String(r.platform));
      }
    }

    for (const r of statsRes.rows as Array<Record<string, unknown>>) {
      const uid = String(r.uid ?? "");
      if (!uid) continue;
      const evaluatedRuns = Number(r.evaluated_runs ?? 0);
      const completedRuns = Number(r.completed_runs ?? 0);
      const ppmRuns = Number(r.ppm_runs ?? 0);
      const totalDelayMin = Number(r.total_delay_min ?? 0);
      const drRuns = Number(r.dr_runs ?? 0);
      const usualCarriages =
        r.usual_carriages != null ? Number(r.usual_carriages) : null;
      const carriageSamples = Number(r.carriage_samples ?? 0);

      map.set(uid, {
        evaluatedRuns,
        ppmPct:
          evaluatedRuns > 0
            ? Number(((ppmRuns / evaluatedRuns) * 100).toFixed(1))
            : null,
        avgDelayMin:
          completedRuns > 0
            ? Number((totalDelayMin / completedRuns).toFixed(1))
            : null,
        drEligiblePct:
          evaluatedRuns > 0
            ? Number(((drRuns / evaluatedRuns) * 100).toFixed(1))
            : null,
        usualCarriages,
        carriageSamples,
        scheduledPlatform: platMap.get(uid) ?? null,
      });
    }

    for (const [uid, plat] of platMap.entries()) {
      if (!map.has(uid)) {
        map.set(uid, {
          evaluatedRuns: 0,
          ppmPct: null,
          avgDelayMin: null,
          drEligiblePct: null,
          usualCarriages: null,
          carriageSamples: 0,
          scheduledPlatform: plat,
        });
      }
    }
  } catch {
    // Return partial/empty enrichment gracefully if DB is unavailable
  }

  return map;
}

export async function getStationBoard({
  stationCode,
  date,
  boardType = "departures",
}: {
  stationCode: string;
  date?: string | null;
  boardType?: BoardType;
}): Promise<StationBoardData | null> {
  const station = resolveStationByCode(stationCode);
  if (!station) return null;

  const tiplocs = getTiplocsForStationCode(stationCode);
  const effectiveCode = station.crs ?? station.tiploc;
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const selectedDate = parseDateParam(date) ?? todayUk;

  return cachedQuery(
    `board:${effectiveCode.toUpperCase()}:${boardType}:${selectedDate}:${todayUk}`,
    () =>
      loadStationBoard({
        station: {
          code: effectiveCode,
          tiploc: station.tiploc,
          tiplocs,
          name: station.name,
          crs: station.crs,
        },
        boardType,
        selectedDate,
        todayUk,
        now,
      }),
    { ttlSec: 30, swrSec: 90 },
  );
}

async function loadStationBoard({
  station,
  boardType,
  selectedDate,
  todayUk,
  now,
}: {
  station: StationBoardData["station"];
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  now: Date;
}): Promise<StationBoardData> {
  const excludedTocs = sqlExcludedTocs();
  const tiplocsSql = sql.join(
    station.tiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const stopTypeFilter =
    boardType === "departures"
      ? sql`st.stop_type <> 'DT'`
      : sql`st.stop_type <> 'OR'`;
  const orderExpr =
    boardType === "departures"
      ? sql`COALESCE(st.scheduled_dep, st.scheduled_arr) ASC NULLS LAST`
      : sql`COALESCE(st.scheduled_arr, st.scheduled_dep) ASC NULLS LAST`;

  const rows: StationBoardRow[] = [];
  let scheduleSource: "live" | "planned" = "live";

  try {
    const liveRes = await db.execute(sql`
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
        st.is_cancelled AS stop_cancelled,
        sr.uid,
        sr.headcode,
        sr.service_date,
        sr.toc_code,
        sr.origin_tiploc,
        sr.dest_tiploc,
        sr.scheduled_arrival AS run_scheduled_arrival,
        sr.scheduled_departure AS run_scheduled_departure,
        sr.actual_arrival AS run_actual_arrival,
        sr.is_cancelled AS run_cancelled,
        sr.is_part_cancelled,
        sr.cancel_reason_code,
        sr.late_reason_code,
        sr.carriage_count,
        sr.total_seats,
        sr.total_length_mm,
        sr.train_class,
        sr.status,
        r.slug AS route_slug,
        r.origin_name,
        r.dest_name,
        r.origin_crs,
        r.dest_crs
      FROM service_stops st
      INNER JOIN service_runs sr ON sr.rid = st.rid
      LEFT JOIN routes r ON r.id = sr.route_id
      WHERE st.tiploc IN (${tiplocsSql})
        AND st.service_date = ${selectedDate}
        AND ${stopTypeFilter}
        AND sr.toc_code NOT IN (${excludedTocs})
      ORDER BY ${orderExpr}
      LIMIT 500
    `);

    const rawLive = liveRes.rows as Array<Record<string, unknown>>;

    if (rawLive.length > 0) {
      const seenRids = new Set<string>();
      const deduped = rawLive.filter((r) => {
        const rid = String(r.rid);
        if (seenRids.has(rid)) return false;
        seenRids.add(rid);
        return true;
      });

      const uids = deduped.map((r) => String(r.uid ?? ""));
      const enrichmentMap = await getUidEnrichmentMap({
        uids,
        beforeDate: selectedDate,
        stationTiplocs: station.tiplocs,
      });

      for (const r of deduped) {
        const rid = String(r.rid);
        const uid = String(r.uid ?? "");
        const tocCode = String(r.toc_code ?? "UNK");
        const op = resolveOperator(tocCode);
        const originTiploc = String(r.origin_tiploc ?? "");
        const destTiploc = String(r.dest_tiploc ?? "");
        const originResolved = resolveStation(originTiploc);
        const destResolved = resolveStation(destTiploc);
        const originName = displayStationName(originTiploc, r.origin_name);
        const destName = displayStationName(destTiploc, r.dest_name);

        const isCancelled = Boolean(r.run_cancelled || r.stop_cancelled);
        const isPartCancelled = Boolean(r.is_part_cancelled);
        const scheduledTime =
          boardType === "departures"
            ? toIsoOrNull(r.scheduled_dep ?? r.scheduled_arr)
            : toIsoOrNull(r.scheduled_arr ?? r.scheduled_dep);
        const actualTime =
          boardType === "departures"
            ? toIsoOrNull(r.actual_dep ?? r.actual_arr)
            : toIsoOrNull(r.actual_arr ?? r.actual_dep);
        const rawDelay =
          boardType === "departures"
            ? (r.delay_dep_min ?? r.delay_arr_min)
            : (r.delay_arr_min ?? r.delay_dep_min);
        const delayMin =
          !isCancelled && rawDelay != null ? Number(rawDelay) : null;

        const uidInfo = enrichmentMap.get(uid);
        const livePlatform = r.platform ? String(r.platform) : null;
        const scheduledPlatform = uidInfo?.scheduledPlatform ?? null;
        const platform = livePlatform ?? scheduledPlatform;
        const platformSource: "live" | "scheduled" | null = livePlatform
          ? "live"
          : scheduledPlatform
            ? "scheduled"
            : null;

        const trainClass = r.train_class ? String(r.train_class) : null;
        const rawCars =
          r.carriage_count != null ? Number(r.carriage_count) : null;
        const rawSeats = r.total_seats != null ? Number(r.total_seats) : null;
        const rawLen =
          r.total_length_mm != null ? Number(r.total_length_mm) : null;
        const plausibleCars =
          rawCars != null &&
          isPlausibleFormation({
            carriageCount: rawCars,
            totalSeats: rawSeats,
            totalLengthMm: rawLen,
            tocCode,
            trainClass,
          })
            ? rawCars
            : null;
        const plausibleSeats =
          plausibleCars != null &&
          isPlausibleSeatCount({
            carriageCount: plausibleCars,
            totalSeats: rawSeats,
            tocCode,
            trainClass,
          })
            ? rawSeats
            : null;

        const usualCarriages = uidInfo?.usualCarriages ?? null;
        const carriageSamples = uidInfo?.carriageSamples ?? 0;
        const deltaResult = classifyFormationDelta(
          plausibleCars,
          usualCarriages,
          carriageSamples,
        );

        const reasonCode =
          isCancelled || isPartCancelled
            ? (r.cancel_reason_code ?? r.late_reason_code)
            : r.late_reason_code;
        const reasonText =
          reasonCode != null
            ? resolveReason(
                Number(reasonCode),
                isCancelled || isPartCancelled ? "cancel" : "late",
              )
            : null;

        const status = resolveDisplayRunStatus(
          {
            status: String(r.status ?? "scheduled"),
            isCancelled,
            isPartCancelled,
            actualArrival: toIsoOrNull(r.run_actual_arrival),
            scheduledArrival: toIsoOrNull(r.run_scheduled_arrival),
            scheduledDeparture: toIsoOrNull(r.run_scheduled_departure),
            serviceDate: selectedDate,
          },
          todayUk,
          now.getTime(),
        );

        rows.push({
          rid,
          uid,
          headcode: r.headcode ? String(r.headcode) : null,
          serviceDate: selectedDate,
          tocCode,
          operatorShortName: op.shortName,
          originName,
          destName,
          counterpartName: boardType === "departures" ? destName : originName,
          counterpartCode:
            boardType === "departures"
              ? (destResolved.crs ?? (r.dest_crs ? String(r.dest_crs) : null))
              : (originResolved.crs ??
                (r.origin_crs ? String(r.origin_crs) : null)),
          routeSlug: r.route_slug ? String(r.route_slug) : null,
          scheduledTime,
          actualTime,
          delayMin,
          platform,
          platformSource,
          isCancelled,
          isPartCancelled,
          status,
          trainClass,
          carriageCount: plausibleCars,
          totalSeats: plausibleSeats,
          usualCarriages,
          carriageSamples,
          formationDelta: deltaResult?.status ?? null,
          uidPpmPct: uidInfo?.ppmPct ?? null,
          uidAvgDelayMin: uidInfo?.avgDelayMin ?? null,
          uidEvaluatedRuns: uidInfo?.evaluatedRuns ?? 0,
          reasonText,
        });
      }
    } else {
      const plannedRows = await loadPlannedStationBoard({
        tiplocs: station.tiplocs,
        boardType,
        selectedDate,
      });
      if (plannedRows.length > 0) {
        scheduleSource = "planned";
        rows.push(...plannedRows);
      }
    }
  } catch {
    // Graceful empty fallback if DB is unreachable
  }

  return {
    station,
    boardType,
    selectedDate,
    todayUk,
    nowIso: now.toISOString(),
    scheduleSource,
    rows,
  };
}

async function loadPlannedStationBoard({
  tiplocs,
  boardType,
  selectedDate,
}: {
  tiplocs: string[];
  boardType: BoardType;
  selectedDate: string;
}): Promise<StationBoardRow[]> {
  const isoDow = getIsoDayOfWeek(selectedDate);
  if (!isoDow || tiplocs.length === 0) return [];

  const excludedTocs = sqlExcludedTocs();
  const tiplocsSql = sql.join(
    tiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const timeCondition =
    boardType === "departures"
      ? sql`pss.dep_hhmm IS NOT NULL`
      : sql`pss.arr_hhmm IS NOT NULL`;

  const res = await db.execute(sql`
    SELECT DISTINCT ON (ps.uid, ps.start_date, ps.stp_indicator)
      ps.uid,
      ps.start_date,
      ps.stp_indicator,
      ps.headcode,
      ps.toc_code,
      ps.origin_tiploc,
      ps.dest_tiploc,
      ps.dep_time_hhmm AS origin_dep_hhmm,
      pss.arr_hhmm,
      pss.dep_hhmm,
      pss.platform,
      r.slug AS route_slug,
      r.origin_name,
      r.dest_name,
      r.origin_crs,
      r.dest_crs
    FROM planned_schedule_stops pss
    INNER JOIN planned_schedules ps
      ON ps.uid = pss.uid
      AND ps.start_date = pss.start_date
      AND ps.stp_indicator = pss.stp_indicator
    LEFT JOIN routes r ON r.id = ps.route_id
    WHERE pss.tiploc IN (${tiplocsSql})
      AND ${timeCondition}
      AND ps.stp_indicator <> 'C'
      AND ps.start_date <= ${selectedDate}
      AND ps.end_date >= ${selectedDate}
      AND SUBSTRING(ps.days_mask, ${isoDow}, 1) = '1'
      AND ps.toc_code IS NOT NULL
      AND ps.toc_code NOT IN (${excludedTocs})
    ORDER BY ps.uid, ps.start_date, ps.stp_indicator, pss.stop_seq ASC
  `);

  const rawRows = res.rows as Array<Record<string, unknown>>;
  if (rawRows.length === 0) return [];

  const candidates = rawRows.map((row) => ({
    row,
    uid: String(row.uid),
    startDate: String(row.start_date),
    stpIndicator: String(row.stp_indicator),
  }));
  const uniqueUids = Array.from(new Set(candidates.map((c) => c.uid)));

  const uidsSql = sql.join(
    uniqueUids.map((u) => sql`${u}`),
    sql`, `,
  );
  const cancelRes = await db.execute(sql`
    SELECT DISTINCT uid
    FROM planned_schedules
    WHERE uid IN (${uidsSql})
      AND stp_indicator = 'C'
      AND start_date <= ${selectedDate}
      AND end_date >= ${selectedDate}
      AND SUBSTRING(days_mask, ${isoDow}, 1) = '1'
  `);
  const cancelledUids = new Set(
    (cancelRes.rows as Array<{ uid: string }>).map((r) => String(r.uid)),
  );
  const resolved = resolveStpPrecedence(candidates, cancelledUids);

  const headcodes = Array.from(
    new Set(
      resolved
        .map((c) => (c.row.headcode ? String(c.row.headcode).toUpperCase() : null))
        .filter((h): h is string => Boolean(h)),
    ),
  );

  const [enrichmentMap, consistRes] = await Promise.all([
    getUidEnrichmentMap({ uids: uniqueUids, beforeDate: selectedDate }),
    headcodes.length > 0
      ? db.execute(sql`
          SELECT
            headcode,
            origin_tiploc,
            dest_tiploc,
            origin_date_time,
            responsible_ru,
            train_class,
            carriage_count,
            total_seats,
            total_length_mm
          FROM consist_allocations
          WHERE service_date = ${selectedDate}
            AND headcode IN (${sql.join(headcodes.map((h) => sql`${h}`), sql`, `)})
        `)
      : Promise.resolve({ rows: [] as Array<Record<string, unknown>> }),
  ]);

  interface PlannedConsistCandidate {
    originDateTimeMs: number | null;
    responsibleRu: string | null;
    trainClass: string | null;
    carriageCount: number | null;
    totalSeats: number | null;
    totalLengthMm: number | null;
  }

  const consistsByJoinKey = new Map<string, PlannedConsistCandidate[]>();
  for (const c of consistRes.rows as Array<Record<string, unknown>>) {
    const hc = c.headcode ? String(c.headcode).toUpperCase() : null;
    const orig = c.origin_tiploc ? String(c.origin_tiploc).toUpperCase() : null;
    const dest = c.dest_tiploc ? String(c.dest_tiploc).toUpperCase() : null;
    if (!hc || !orig || !dest) continue;
    const key = `${hc}|${orig}|${dest}`;
    const originDtMs = c.origin_date_time
      ? Date.parse(String(c.origin_date_time))
      : Number.NaN;
    const list = consistsByJoinKey.get(key) ?? [];
    list.push({
      originDateTimeMs: Number.isFinite(originDtMs) ? originDtMs : null,
      responsibleRu: c.responsible_ru ? String(c.responsible_ru) : null,
      trainClass: c.train_class ? String(c.train_class) : null,
      carriageCount: c.carriage_count != null ? Number(c.carriage_count) : null,
      totalSeats: c.total_seats != null ? Number(c.total_seats) : null,
      totalLengthMm: c.total_length_mm != null ? Number(c.total_length_mm) : null,
    });
    consistsByJoinKey.set(key, list);
  }

  const mapped: StationBoardRow[] = resolved.map(({ row, uid }) => {
    const tocCode = String(row.toc_code ?? "UNK");
    const op = resolveOperator(tocCode);
    const originTiploc = String(row.origin_tiploc ?? "");
    const destTiploc = String(row.dest_tiploc ?? "");
    const originResolved = resolveStation(originTiploc);
    const destResolved = resolveStation(destTiploc);
    const originName = displayStationName(originTiploc, row.origin_name);
    const destName = displayStationName(destTiploc, row.dest_name);

    const originAnchor = hhmmToDate(
      selectedDate,
      row.origin_dep_hhmm ? String(row.origin_dep_hhmm) : null,
    );
    const timeHhmm =
      boardType === "departures"
        ? (row.dep_hhmm ?? row.arr_hhmm)
        : (row.arr_hhmm ?? row.dep_hhmm);
    const dt = hhmmToDate(
      selectedDate,
      timeHhmm ? String(timeHhmm) : null,
      originAnchor,
    );

    const headcode = row.headcode ? String(row.headcode).toUpperCase() : null;
    const joinKey =
      headcode && originTiploc && destTiploc
        ? `${headcode}|${originTiploc.toUpperCase()}|${destTiploc.toUpperCase()}`
        : null;
    const candidatesForRun = joinKey ? (consistsByJoinKey.get(joinKey) ?? []) : [];
    const canonicalSvcToc = canonicalizeTocCode(tocCode);
    const anchorMs = originAnchor?.getTime() ?? null;
    let consist: PlannedConsistCandidate | undefined;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const cand of candidatesForRun) {
      if (cand.responsibleRu && /^[A-Z]{2}$/i.test(cand.responsibleRu.trim())) {
        if (canonicalizeTocCode(cand.responsibleRu) !== canonicalSvcToc) {
          continue;
        }
      }
      if (anchorMs != null && cand.originDateTimeMs != null) {
        const diff = Math.abs(anchorMs - cand.originDateTimeMs);
        if (diff > 10 * 60_000) continue;
        if (diff < bestDiff) {
          bestDiff = diff;
          consist = cand;
        }
      } else if (!consist) {
        consist = cand;
      }
    }
    const trainClass = consist?.trainClass ?? null;
    const plausibleCars =
      consist?.carriageCount != null &&
      isPlausibleFormation({
        carriageCount: consist.carriageCount,
        totalSeats: consist.totalSeats,
        totalLengthMm: consist.totalLengthMm,
        tocCode,
        trainClass,
      })
        ? consist.carriageCount
        : null;
    const plausibleSeats =
      plausibleCars != null &&
      isPlausibleSeatCount({
        carriageCount: plausibleCars,
        totalSeats: consist?.totalSeats ?? null,
        tocCode,
        trainClass,
      })
        ? (consist?.totalSeats ?? null)
        : null;

    const uidInfo = enrichmentMap.get(uid);
    const usualCarriages = uidInfo?.usualCarriages ?? null;
    const carriageSamples = uidInfo?.carriageSamples ?? 0;
    const deltaResult = classifyFormationDelta(
      plausibleCars,
      usualCarriages,
      carriageSamples,
    );
    const plat = row.platform ? String(row.platform) : null;

    return {
      rid: uid,
      uid,
      headcode,
      serviceDate: selectedDate,
      tocCode,
      operatorShortName: op.shortName,
      originName,
      destName,
      counterpartName: boardType === "departures" ? destName : originName,
      counterpartCode:
        boardType === "departures"
          ? (destResolved.crs ?? (row.dest_crs ? String(row.dest_crs) : null))
          : (originResolved.crs ??
            (row.origin_crs ? String(row.origin_crs) : null)),
      routeSlug: row.route_slug ? String(row.route_slug) : null,
      scheduledTime: dt?.toISOString() ?? null,
      actualTime: null,
      delayMin: null,
      platform: plat,
      platformSource: plat ? "scheduled" : null,
      isCancelled: false,
      isPartCancelled: false,
      status: "scheduled",
      trainClass,
      carriageCount: plausibleCars,
      totalSeats: plausibleSeats,
      usualCarriages,
      carriageSamples,
      formationDelta: deltaResult?.status ?? null,
      uidPpmPct: uidInfo?.ppmPct ?? null,
      uidAvgDelayMin: uidInfo?.avgDelayMin ?? null,
      uidEvaluatedRuns: uidInfo?.evaluatedRuns ?? 0,
      reasonText: null,
    };
  });

  return mapped
    .sort((a, b) => (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? ""))
    .slice(0, 500);
}

export async function getShortFormedServices(
  limit = 12,
  cityId?: string | null,
): Promise<ShortFormedServiceRow[]> {
  const today = getTodayUkDateStr();
  const normalizedCityId = parseSiteCityId(cityId);
  return cachedQuery(
    `short-formed:${today}:${limit}:${normalizedCityId}`,
    () => loadShortFormedServices(today, limit, normalizedCityId),
    { ttlSec: 180, swrSec: 600 },
  );
}

export async function getShortFormedBaselines(
  targetDate: string,
): Promise<Map<string, { usualCarriages: number; carriageSamples: number }>> {
  return cachedQuery(
    `short-formed:baselines:${targetDate}`,
    async () => {
      const excludedTocs = sqlExcludedTocs();
      const cutoff = getCutoffDateStr("30d");
      const res = await db.execute(sql`
        SELECT
          uid,
          PERCENTILE_DISC(0.5) WITHIN GROUP (ORDER BY carriage_count)::int AS usual_carriages,
          COUNT(*)::int AS carriage_samples
        FROM service_runs
        WHERE service_date >= ${cutoff}
          AND service_date < ${targetDate}
          AND NOT is_cancelled
          AND carriage_count BETWEEN 1 AND (CASE WHEN toc_code = 'CS' THEN 18 ELSE 12 END)
          AND toc_code NOT IN (${excludedTocs})
        GROUP BY uid
        HAVING COUNT(*) >= 3
      `);
      const map = new Map<
        string,
        { usualCarriages: number; carriageSamples: number }
      >();
      for (const r of res.rows as Array<Record<string, unknown>>) {
        map.set(String(r.uid), {
          usualCarriages: Number(r.usual_carriages ?? 0),
          carriageSamples: Number(r.carriage_samples ?? 0),
        });
      }
      return map;
    },
    { ttlSec: 1800, swrSec: 3600 },
  );
}

async function loadShortFormedServices(
  today: string,
  limit: number,
  cityId = "all",
): Promise<ShortFormedServiceRow[]> {
  const excludedTocs = sqlExcludedTocs();
  const activeCity = getSiteCityById(cityId);
  const cityTiplocs = activeCity ? getCityTiplocs(activeCity) : [];
  if (activeCity && cityTiplocs.length === 0) return [];
  const cityFilterSql =
    cityTiplocs.length > 0
      ? (() => {
          const arr = sql`ARRAY[${sql.join(
            cityTiplocs.map((t) => sql`${t}`),
            sql`, `,
          )}]::text[]`;
          return sql`AND (sr.origin_tiploc = ANY(${arr}) OR sr.dest_tiploc = ANY(${arr}))`;
        })()
      : sql``;
  try {
    const todayCheck = await db.execute(sql`
      SELECT COUNT(*)::int AS cnt
      FROM service_runs
      WHERE service_date = ${today}
        AND carriage_count > 0
        AND toc_code NOT IN (${excludedTocs})
    `);
    const todayCount = Number(
      (todayCheck.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0,
    );

    let targetDate = today;
    if (todayCount < 50) {
      const latestRes = await db.execute(sql`
        SELECT MAX(service_date) AS latest_date
        FROM service_runs
        WHERE carriage_count > 0
          AND toc_code NOT IN (${excludedTocs})
      `);
      const latest = (latestRes.rows[0] as { latest_date?: string | null } | undefined)
        ?.latest_date;
      if (latest) {
        targetDate = String(latest);
      }
    }

    const [baselines, res] = await Promise.all([
      getShortFormedBaselines(targetDate),
      db.execute(sql`
        SELECT
          sr.rid,
          sr.uid,
          sr.headcode,
          sr.service_date,
          sr.toc_code,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.scheduled_departure,
          sr.scheduled_arrival,
          sr.actual_arrival,
          sr.train_class,
          sr.carriage_count,
          sr.total_seats,
          sr.total_length_mm,
          sr.delay_min,
          sr.is_cancelled,
          sr.is_part_cancelled,
          sr.status,
          r.slug AS route_slug,
          r.origin_name,
          r.dest_name
        FROM service_runs sr
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE sr.service_date = ${targetDate}
          AND NOT sr.is_cancelled
          AND sr.carriage_count > 0
          AND sr.toc_code NOT IN (${excludedTocs})
          ${cityFilterSql}
      `),
    ]);

    const candidates: Array<{
      r: Record<string, unknown>;
      usualCarriages: number;
      carriageSamples: number;
      delta: number;
    }> = [];
    for (const r of res.rows as Array<Record<string, unknown>>) {
      const b = baselines.get(String(r.uid));
      if (!b) continue;
      const cc = Number(r.carriage_count ?? 0);
      if (cc < b.usualCarriages) {
        candidates.push({
          r,
          usualCarriages: b.usualCarriages,
          carriageSamples: b.carriageSamples,
          delta: b.usualCarriages - cc,
        });
      }
    }
    candidates.sort((a, b) => {
      if (b.delta !== a.delta) return b.delta - a.delta;
      const ta = toIsoOrNull(a.r.scheduled_departure) ?? "";
      const tb = toIsoOrNull(b.r.scheduled_departure) ?? "";
      return tb.localeCompare(ta);
    });

    const rows: ShortFormedServiceRow[] = [];
    for (const item of candidates.slice(0, limit * 2)) {
      const r = item.r;
      const tocCode = String(r.toc_code ?? "UNK");
      const trainClass = r.train_class ? String(r.train_class) : null;
      const carriageCount = Number(r.carriage_count ?? 0);
      const usualCarriages = item.usualCarriages;
      const rawSeats = r.total_seats != null ? Number(r.total_seats) : null;
      const rawLen =
        r.total_length_mm != null ? Number(r.total_length_mm) : null;

      if (
        !isPlausibleFormation({
          carriageCount,
          totalSeats: rawSeats,
          totalLengthMm: rawLen,
          tocCode,
          trainClass,
        })
      ) {
        continue;
      }

      const op = resolveOperator(tocCode);
      const seatsValid = isPlausibleSeatCount({
        carriageCount,
        totalSeats: rawSeats,
        tocCode,
        trainClass,
      });

      rows.push({
        rid: String(r.rid),
        uid: String(r.uid),
        headcode: r.headcode ? String(r.headcode) : null,
        serviceDate: String(r.service_date),
        tocCode,
        operatorShortName: op.shortName,
        routeSlug: r.route_slug ? String(r.route_slug) : null,
        originName: displayStationName(String(r.origin_tiploc ?? ""), r.origin_name),
        destName: displayStationName(String(r.dest_tiploc ?? ""), r.dest_name),
        scheduledDeparture: toIsoOrNull(r.scheduled_departure),
        trainClass,
        carriageCount,
        usualCarriages,
        carriageSamples: item.carriageSamples,
        totalSeats: seatsValid ? rawSeats : null,
        delayMin: r.delay_min != null ? Number(r.delay_min) : null,
        isCancelled: Boolean(r.is_cancelled),
        status: resolveDisplayRunStatus(
          {
            status: String(r.status ?? "scheduled"),
            isCancelled: Boolean(r.is_cancelled),
            isPartCancelled: Boolean(r.is_part_cancelled),
            actualArrival: toIsoOrNull(r.actual_arrival),
            scheduledArrival: toIsoOrNull(r.scheduled_arrival),
            scheduledDeparture: toIsoOrNull(r.scheduled_departure),
            serviceDate: String(r.service_date),
          },
          today,
        ),
      });
    }

    return rows.slice(0, limit);
  } catch {
    return [];
  }
}
