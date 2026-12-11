import { sql } from "drizzle-orm";
import { db } from "@/db";
import { parseDarwinTime } from "@/lib/feeds/darwin-parser";
import type { JourneyServiceRow } from "@/lib/queries/journey";
import { sqlExcludedTocs } from "@/lib/queries/leaderboards";
import type { RouteProfileData, TrainProfileData } from "@/lib/queries/profiles";
import { getTodayUkDateStr, resolveOperator } from "@/lib/rail/operators";
import { displayStationName, resolveStation } from "@/lib/rail/stations";

const STP_RANK: Record<string, number> = {
  O: 3,
  N: 2,
  P: 1,
};

/**
 * Returns ISO weekday 1 (Monday) through 7 (Sunday) for a YYYY-MM-DD date string.
 */
export function getIsoDayOfWeek(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const noonUtc = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0),
  );
  if (Number.isNaN(noonUtc.getTime())) return null;
  const day = noonUtc.getUTCDay();
  return day === 0 ? 7 : day;
}

/**
 * Applies CIF/Darwin STP precedence (C cancels the UID, otherwise O > N > P,
 * tie-breaking by latest startDate).
 */
export function resolveStpPrecedence<
  T extends { uid: string; stpIndicator: string; startDate: string },
>(candidates: ReadonlyArray<T>, cancelledUids: ReadonlySet<string>): T[] {
  const bestByUid = new Map<string, T>();

  for (const cand of candidates) {
    if (cancelledUids.has(cand.uid)) continue;
    const rank = STP_RANK[cand.stpIndicator] ?? 0;
    if (rank === 0) continue;

    const existing = bestByUid.get(cand.uid);
    if (!existing) {
      bestByUid.set(cand.uid, cand);
      continue;
    }

    const existingRank = STP_RANK[existing.stpIndicator] ?? 0;
    if (
      rank > existingRank ||
      (rank === existingRank && cand.startDate > existing.startDate)
    ) {
      bestByUid.set(cand.uid, cand);
    }
  }

  return Array.from(bestByUid.values());
}

export function hhmmToDate(
  dateStr: string,
  hhmm: string | null | undefined,
  anchor?: Date | null,
): Date | null {
  if (!hhmm || !/^\d{4}$/.test(hhmm)) return null;
  return parseDarwinTime(
    dateStr,
    `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`,
    anchor,
  );
}

export function hhmmToUtcIso(
  dateStr: string,
  hhmm: string | null | undefined,
  anchor?: Date | null,
): string | null {
  return hhmmToDate(dateStr, hhmm, anchor)?.toISOString() ?? null;
}

function diffMinutes(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
  const mins = Math.round((endMs - startMs) / 60_000);
  return mins >= 1 && mins <= 1440 ? mins : null;
}

async function fetchCancelledUidsForDate(
  uids: string[],
  selectedDate: string,
  isoDow: number,
): Promise<Set<string>> {
  if (uids.length === 0) return new Set();
  const uidsSql = sql.join(
    uids.map((u) => sql`${u}`),
    sql`, `,
  );
  const res = await db.execute(sql`
    SELECT DISTINCT uid
    FROM planned_schedules
    WHERE uid IN (${uidsSql})
      AND stp_indicator = 'C'
      AND start_date <= ${selectedDate}
      AND end_date >= ${selectedDate}
      AND SUBSTRING(days_mask, ${isoDow}, 1) = '1'
  `);
  return new Set(
    (res.rows as Array<{ uid: string }>).map((r) => String(r.uid)),
  );
}

export async function getPlannedRunsForRouteDate(
  routeIds: number | number[],
  selectedDate: string,
): Promise<RouteProfileData["recentRuns"]> {
  const isoDow = getIsoDayOfWeek(selectedDate);
  const ids = Array.isArray(routeIds) ? routeIds : [routeIds];
  if (!isoDow || ids.length === 0) return [];

  try {
    const excludedTocs = sqlExcludedTocs();
    const routeIdsSql = sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    );
    const res = await db.execute(sql`
      SELECT
        uid,
        start_date,
        stp_indicator,
        headcode,
        toc_code,
        dep_time_hhmm,
        arr_time_hhmm,
        duration_min
      FROM planned_schedules
      WHERE route_id IN (${routeIdsSql})
        AND stp_indicator <> 'C'
        AND start_date <= ${selectedDate}
        AND end_date >= ${selectedDate}
        AND SUBSTRING(days_mask, ${isoDow}, 1) = '1'
        AND toc_code IS NOT NULL
        AND toc_code NOT IN (${excludedTocs})
    `);

    const rawRows = res.rows as Array<{
      uid: string;
      start_date: string;
      stp_indicator: string;
      headcode: string | null;
      toc_code: string;
      dep_time_hhmm: string | null;
      arr_time_hhmm: string | null;
      duration_min: number | null;
    }>;
    if (rawRows.length === 0) return [];

    const candidates = rawRows.map((r) => ({
      ...r,
      startDate: String(r.start_date),
      stpIndicator: String(r.stp_indicator),
    }));
    const uniqueUids = Array.from(new Set(candidates.map((c) => c.uid)));
    const cancelledUids = await fetchCancelledUidsForDate(
      uniqueUids,
      selectedDate,
      isoDow,
    );
    const resolved = resolveStpPrecedence(candidates, cancelledUids);

    return resolved
      .map((r) => {
        const tocCode = String(r.toc_code);
        const op = resolveOperator(tocCode);
        const depDate = hhmmToDate(selectedDate, r.dep_time_hhmm);
        const arrDate = hhmmToDate(selectedDate, r.arr_time_hhmm, depDate);
        const schedDepIso = depDate?.toISOString() ?? null;
        const schedArrIso = arrDate?.toISOString() ?? null;

        return {
          rid: r.uid,
          uid: r.uid,
          headcode: r.headcode,
          serviceDate: selectedDate,
          tocCode,
          operatorShortName: op.shortName,
          scheduledDeparture: schedDepIso,
          scheduledArrival: schedArrIso,
          actualArrival: null,
          scheduledDurationMin:
            r.duration_min != null ? Number(r.duration_min) : null,
          actualDurationMin: null,
          delayMin: null,
          isCancelled: false,
          isPartCancelled: false,
          reasonText: null,
          delayRepayTier: "none",
          delayRepayEligible: false,
          carriageCount: null,
          totalSeats: null,
          trainClass: null,
          liveLoadingPct: null,
          status: "scheduled",
          isFuture: true,
        };
      })
      .sort((a, b) =>
        (a.scheduledDeparture ?? "").localeCompare(b.scheduledDeparture ?? ""),
      );
  } catch {
    return [];
  }
}

export async function getPlannedServicesForJourneyDate({
  fromTiploc,
  toTiploc,
  fromTiplocs,
  toTiplocs,
  selectedDate,
}: {
  fromTiploc: string;
  toTiploc: string;
  fromTiplocs: string[];
  toTiplocs: string[];
  selectedDate: string;
}): Promise<JourneyServiceRow[]> {
  const isoDow = getIsoDayOfWeek(selectedDate);
  if (!isoDow || fromTiplocs.length === 0 || toTiplocs.length === 0) return [];

  try {
    const excludedTocs = sqlExcludedTocs();
    const fromSql = sql.join(
      fromTiplocs.map((t) => sql`${t}`),
      sql`, `,
    );
    const toSql = sql.join(
      toTiplocs.map((t) => sql`${t}`),
      sql`, `,
    );
    const fromSet = new Set(fromTiplocs);
    const toSet = new Set(toTiplocs);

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
        r.slug AS route_slug,
        r.origin_name AS route_origin_name,
        r.dest_name AS route_dest_name,
        s1.dep_hhmm AS s1_dep,
        s1.arr_hhmm AS s1_arr,
        s1.platform AS dep_platform,
        s2.arr_hhmm AS s2_arr,
        s2.dep_hhmm AS s2_dep,
        s2.platform AS arr_platform
      FROM planned_schedule_stops s1
      INNER JOIN planned_schedule_stops s2
        ON s2.uid = s1.uid
        AND s2.start_date = s1.start_date
        AND s2.stp_indicator = s1.stp_indicator
        AND s2.stop_seq > s1.stop_seq
      INNER JOIN planned_schedules ps
        ON ps.uid = s1.uid
        AND ps.start_date = s1.start_date
        AND ps.stp_indicator = s1.stp_indicator
      LEFT JOIN routes r ON r.id = ps.route_id
      WHERE s1.tiploc IN (${fromSql})
        AND s2.tiploc IN (${toSql})
        AND ps.stp_indicator <> 'C'
        AND ps.start_date <= ${selectedDate}
        AND ps.end_date >= ${selectedDate}
        AND SUBSTRING(ps.days_mask, ${isoDow}, 1) = '1'
        AND ps.toc_code IS NOT NULL
        AND ps.toc_code NOT IN (${excludedTocs})
      ORDER BY ps.uid, ps.start_date, ps.stp_indicator, s1.stop_seq ASC, s2.stop_seq ASC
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
    const cancelledUids = await fetchCancelledUidsForDate(
      uniqueUids,
      selectedDate,
      isoDow,
    );
    const resolved = resolveStpPrecedence(candidates, cancelledUids);

    const services: JourneyServiceRow[] = resolved.map(({ row, uid }) => {
      const tocCode = String(row.toc_code ?? "UNK");
      const op = resolveOperator(tocCode);
      const originAnchor = hhmmToDate(
        selectedDate,
        row.origin_dep_hhmm ? String(row.origin_dep_hhmm) : null,
      );
      const depDate = hhmmToDate(
        selectedDate,
        (row.s1_dep ?? row.s1_arr) ? String(row.s1_dep ?? row.s1_arr) : null,
        originAnchor,
      );
      const arrDate = hhmmToDate(
        selectedDate,
        (row.s2_arr ?? row.s2_dep) ? String(row.s2_arr ?? row.s2_dep) : null,
        depDate ?? originAnchor,
      );
      const scheduledDeparture = depDate?.toISOString() ?? null;
      const scheduledArrival = arrDate?.toISOString() ?? null;

      const originTiploc = String(row.origin_tiploc ?? "");
      const destTiploc = String(row.dest_tiploc ?? "");
      const isExactRoute =
        fromSet.has(originTiploc) && toSet.has(destTiploc);

      return {
        rid: uid,
        uid,
        headcode: row.headcode ? String(row.headcode) : null,
        serviceDate: selectedDate,
        tocCode,
        operatorName: op.name,
        operatorShortName: op.shortName,
        delayRepayThresholdMin: op.delayRepayMin,
        claimUrl: op.claimUrl,
        routeSlug: row.route_slug ? String(row.route_slug) : null,
        isExactRoute,
        trainOriginName: originTiploc
          ? displayStationName(originTiploc, row.route_origin_name)
          : resolveStation(fromTiploc).name,
        trainDestName: destTiploc
          ? displayStationName(destTiploc, row.route_dest_name)
          : resolveStation(toTiploc).name,
        scheduledDeparture,
        actualDeparture: null,
        scheduledArrival,
        actualArrival: null,
        depPlatform: row.dep_platform ? String(row.dep_platform) : null,
        arrPlatform: row.arr_platform ? String(row.arr_platform) : null,
        scheduledDurationMin: diffMinutes(scheduledDeparture, scheduledArrival),
        actualDurationMin: null,
        arrivalDelayMin: null,
        isCancelled: false,
        isPartCancelled: false,
        reasonText: null,
        delayRepayTier: "none",
        delayRepayEligible: false,
        trainClass: null,
        carriageCount: null,
        totalSeats: null,
        status: "scheduled",
        isFuture: true,
      };
    });

    return services.sort((a, b) =>
      (a.scheduledDeparture ?? "").localeCompare(b.scheduledDeparture ?? ""),
    );
  } catch {
    return [];
  }
}

export async function getPlannedTrainFallback(
  uid: string,
): Promise<TrainProfileData | null> {
  const cleanUid = uid.trim().toUpperCase();
  if (!cleanUid) return null;

  try {
    const today = getTodayUkDateStr();
    const excludedTocs = sqlExcludedTocs();
    const schedRes = await db.execute(sql`
      SELECT
        ps.uid,
        ps.start_date,
        ps.stp_indicator,
        ps.end_date,
        ps.headcode,
        ps.toc_code,
        ps.origin_tiploc,
        ps.dest_tiploc,
        ps.route_id,
        ps.dep_time_hhmm,
        ps.arr_time_hhmm,
        ps.duration_min,
        r.slug AS route_slug,
        r.origin_name AS route_origin_name,
        r.dest_name AS route_dest_name,
        r.origin_crs AS route_origin_crs,
        r.dest_crs AS route_dest_crs,
        r.is_circular AS route_is_circular
      FROM planned_schedules ps
      LEFT JOIN routes r ON r.id = ps.route_id
      WHERE ps.uid = ${cleanUid}
        AND ps.stp_indicator <> 'C'
        AND ps.end_date >= ${today}
        AND ps.toc_code IS NOT NULL
        AND ps.toc_code NOT IN (${excludedTocs})
      ORDER BY
        CASE ps.stp_indicator WHEN 'O' THEN 3 WHEN 'N' THEN 2 WHEN 'P' THEN 1 ELSE 0 END DESC,
        ps.start_date DESC
      LIMIT 1
    `);

    const sched = schedRes.rows[0] as Record<string, unknown> | undefined;
    if (!sched) return null;

    const startDate = String(sched.start_date);
    const stpIndicator = String(sched.stp_indicator);
    const targetDate = startDate > today ? startDate : today;
    const tocCode = String(sched.toc_code);
    const originTiploc = String(sched.origin_tiploc ?? "");
    const destTiploc = String(sched.dest_tiploc ?? "");

    const stopsRes = await db.execute(sql`
      SELECT stop_seq, tiploc, arr_hhmm, dep_hhmm, platform
      FROM planned_schedule_stops
      WHERE uid = ${cleanUid}
        AND start_date = ${startDate}
        AND stp_indicator = ${stpIndicator}
      ORDER BY stop_seq ASC
    `);

    const stopRows = stopsRes.rows as Array<{
      stop_seq: number;
      tiploc: string;
      arr_hhmm: string | null;
      dep_hhmm: string | null;
      platform: string | null;
    }>;

    let anchor: Date | null = hhmmToDate(
      targetDate,
      sched.dep_time_hhmm ? String(sched.dep_time_hhmm) : null,
    );
    const mappedStops = stopRows.map((s, idx) => {
      const st = resolveStation(s.tiploc);
      const arrDt = hhmmToDate(targetDate, s.arr_hhmm, anchor);
      if (!anchor && arrDt) anchor = arrDt;
      const depDt = hhmmToDate(targetDate, s.dep_hhmm, anchor);
      if (!anchor && depDt) anchor = depDt;

      const stopType =
        idx === 0 ? "OR" : idx === stopRows.length - 1 ? "DT" : "IP";

      return {
        stopSeq: Number(s.stop_seq),
        tiploc: s.tiploc,
        stationName: st.name,
        crs: st.crs,
        stopType,
        scheduledArr: arrDt?.toISOString() ?? null,
        scheduledDep: depDt?.toISOString() ?? null,
        actualArr: null,
        actualDep: null,
        delayArrMin: null,
        delayDepMin: null,
        platform: s.platform,
        isCancelled: false,
        loadingPct: null,
      };
    });

    const schedDepDt = hhmmToDate(
      targetDate,
      sched.dep_time_hhmm ? String(sched.dep_time_hhmm) : null,
    );
    const schedArrDt = hhmmToDate(
      targetDate,
      sched.arr_time_hhmm ? String(sched.arr_time_hhmm) : null,
      schedDepDt,
    );
    const origin = resolveStation(originTiploc);
    const dest = resolveStation(destTiploc);

    return {
      lookupKind: "uid",
      rid: null,
      uid: cleanUid,
      headcode: sched.headcode ? String(sched.headcode) : null,
      operator: resolveOperator(tocCode),
      routeSlug: sched.route_slug ? String(sched.route_slug) : null,
      isCircular:
        Boolean(sched.route_is_circular) || originTiploc === destTiploc,
      originName: displayStationName(originTiploc, sched.route_origin_name),
      destName: displayStationName(destTiploc, sched.route_dest_name),
      originTiploc,
      destTiploc,
      originCrs: origin.crs ?? (sched.route_origin_crs ? String(sched.route_origin_crs) : null),
      destCrs: dest.crs ?? (sched.route_dest_crs ? String(sched.route_dest_crs) : null),
      latestRun: {
        rid: cleanUid,
        serviceDate: targetDate,
        scheduledDeparture: schedDepDt?.toISOString() ?? null,
        scheduledArrival: schedArrDt?.toISOString() ?? null,
        actualDeparture: null,
        actualArrival: null,
        scheduledDurationMin:
          sched.duration_min != null ? Number(sched.duration_min) : null,
        actualDurationMin: null,
        delayMin: null,
        isCancelled: false,
        isPartCancelled: false,
        reasonText: null,
        reasonCode: null,
        delayRepayTier: "none",
        delayRepayEligible: false,
        carriageCount: null,
        totalSeats: null,
        totalLengthMm: null,
        totalWeightTonnes: null,
        maxSpeedMph: null,
        coreId: null,
        fleetId: null,
        trainClass: null,
        unitNumbers: [],
        defectCount: 0,
        liveLoadingPct: null,
        liveLoadingCoaches: [],
        status: "scheduled",
      },
      stops: mappedStops,
      consistDefects: [],
      history: [],
      historySummary: {
        totalRuns: 0,
        evaluatedRuns: 0,
        onTime3mPct: 0,
        ppmPct: 0,
        avgDelayMin: 0,
        cancelledRuns: 0,
        partCancelledRuns: 0,
      },
      routeTimetable: null,
    };
  } catch {
    return null;
  }
}
