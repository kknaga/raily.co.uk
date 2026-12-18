import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cachedQuery } from "@/lib/cache";
import {
  addCalendarDays,
  getTodayUkDateStr,
  resolveOperator,
} from "@/lib/rail/operators";
import {
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
} from "@/lib/rail/stations";
import { sqlExcludedTocs } from "./leaderboards";

export interface TripCoachAvg {
  coachNumber: string;
  avgPct: number;
}

export interface TripHistoryStopRow {
  stopSeq: number;
  tiploc: string;
  crs: string | null;
  stationName: string;
  scheduledTime: string | null;
  avgPct: number | null;
  sampleCount: number;
  coaches: TripCoachAvg[];
  isOrigin: boolean;
  isDest: boolean;
  inUserSegment: boolean;
}

export interface TripHistoryDayRow {
  dow: number;
  label: string;
  avgPct: number;
  sampleCount: number;
  coaches: TripCoachAvg[];
}

export interface TripHistoryMonthRow {
  yearMonth: string;
  label: string;
  avgPct: number;
  sampleCount: number;
  coaches: TripCoachAvg[];
}

export interface TripRecentRunRow {
  rid: string;
  serviceDate: string;
  dow: number;
  dowLabel: string;
  carriageCount: number | null;
  isShortFormed: boolean;
  delayMin: number | null;
  isCancelled: boolean;
  isPartCancelled: boolean;
  status: string;
  avgLoadingPct: number | null;
}

export interface TripCrowdingHistoryResult {
  uid: string;
  from: { code: string; name: string; crs: string | null };
  to: { code: string; name: string; crs: string | null };
  depTimeHm: string;
  tocCode: string;
  operatorShortName: string;
  filters: {
    dow: string; // all | weekday | weekend | 0..6
    year: string; // all | YYYY
  };
  availableYears: string[];
  hasPerCarriage: boolean;
  totalSamples: number;
  summary: {
    quietestCoach: TripCoachAvg | null;
    busiestCoach: TripCoachAvg | null;
    busiestDay: { label: string; avgPct: number } | null;
    quietestDay: { label: string; avgPct: number } | null;
    boardingAvgPct: number | null;
    peakStop: { stationName: string; avgPct: number } | null;
    onTime3mPct: number;
    cancelRatePct: number;
    shortFormRatePct: number | null;
    typicalCarriages: number | null;
    evaluatedRuns: number;
  };
  byStop: TripHistoryStopRow[];
  byDayOfWeek: TripHistoryDayRow[];
  byMonth: TripHistoryMonthRow[];
  recentRuns: TripRecentRunRow[];
}

const DOW_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parsePgIntArray(val: unknown): number[] | null {
  if (Array.isArray(val)) return val.map(Number);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => Number.parseInt(s, 10));
  }
  return null;
}

function parsePgTextArray(val: unknown): string[] | null {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === "string" && val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1);
    if (!inner) return [];
    return inner.split(",").map((s) => s.replace(/^"|"$/g, ""));
  }
  return null;
}

function getUkDowFromDateStr(dateStr: string): number {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return 0;
  const iso = dt.getUTCDay(); // 0=Sun..6=Sat
  return iso === 0 ? 6 : iso - 1; // 0=Mon..6=Sun
}

function formatUkHm(val: unknown): string | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function hmToSlot30m(hm: string): number {
  const [hh, mm] = hm.split(":").map(Number);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return 16;
  return Math.max(0, Math.min(47, hh * 2 + (mm >= 30 ? 1 : 0)));
}

function matchesDowFilter(dow: number, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "weekday") return dow >= 0 && dow <= 4;
  if (filter === "weekend") return dow === 5 || dow === 6;
  const parsed = Number.parseInt(filter, 10);
  return Number.isFinite(parsed) ? dow === parsed : true;
}

function medianInt(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export async function getTripCrowdingHistory({
  uid,
  fromCode,
  toCode,
  depTimeHm,
  dow = "all",
  year = "all",
}: {
  uid: string;
  fromCode?: string | null;
  toCode?: string | null;
  depTimeHm?: string | null;
  dow?: string;
  year?: string;
}): Promise<TripCrowdingHistoryResult | null> {
  const cleanUid = uid.trim();
  if (!cleanUid) return null;

  const cleanFrom = fromCode?.trim().toUpperCase() || "";
  const cleanTo = toCode?.trim().toUpperCase() || "";

  return cachedQuery(
    `trip:history:${cleanUid}:${cleanFrom}:${cleanTo}:${dow}:${year}`,
    async () => {
      const now = new Date();
      const todayUk = getTodayUkDateStr(now);
      const cutoff90d = addCalendarDays(todayUk, -90);
      const excludedTocs = sqlExcludedTocs();

      const runsRes = await db.execute(sql`
        SELECT
          rid, uid, service_date, toc_code, route_id,
          origin_tiploc, dest_tiploc,
          scheduled_departure, scheduled_arrival, actual_arrival,
          delay_min, is_cancelled, is_part_cancelled,
          carriage_count, status
        FROM service_runs
        WHERE uid = ${cleanUid}
          AND service_date >= ${cutoff90d}
          AND service_date <= ${todayUk}
          AND toc_code NOT IN (${excludedTocs})
        ORDER BY service_date DESC, scheduled_departure DESC NULLS LAST
        LIMIT 95
      `);

      const runs = runsRes.rows as Array<Record<string, unknown>>;
      if (runs.length === 0) return null;

      const latestRun = runs[0];
      const tocCode = String(latestRun.toc_code ?? "UNK");
      const routeId =
        latestRun.route_id != null ? Number(latestRun.route_id) : null;
      const runOriginSt = resolveStation(String(latestRun.origin_tiploc ?? ""));
      const runDestSt = resolveStation(String(latestRun.dest_tiploc ?? ""));

      const fromResolved = cleanFrom
        ? resolveStationFromQuery(cleanFrom)
        : null;
      const toResolved = cleanTo ? resolveStationFromQuery(cleanTo) : null;

      const effFrom = fromResolved
        ? {
            code: fromResolved.crs ?? fromResolved.tiploc,
            name: fromResolved.name,
            crs: fromResolved.crs,
          }
        : {
            code: runOriginSt.crs ?? runOriginSt.tiploc,
            name: runOriginSt.name,
            crs: runOriginSt.crs,
          };
      const effTo = toResolved
        ? {
            code: toResolved.crs ?? toResolved.tiploc,
            name: toResolved.name,
            crs: toResolved.crs,
          }
        : {
            code: runDestSt.crs ?? runDestSt.tiploc,
            name: runDestSt.name,
            crs: runDestSt.crs,
          };

      const fromTiplocs = new Set(getTiplocsForStationCode(effFrom.code));
      const toTiplocs = new Set(getTiplocsForStationCode(effTo.code));
      const fromTiplocSql = sql.join(
        Array.from(fromTiplocs).map((t) => sql`${t}`),
        sql`, `,
      );

      // Compute typical carriage count across all 90d runs of this UID
      const allCarriageCounts = runs
        .map((r) => (r.carriage_count != null ? Number(r.carriage_count) : null))
        .filter((v): v is number => v != null && v > 0);
      const typicalCarriages =
        allCarriageCounts.length >= 3 ? medianInt(allCarriageCounts) : null;

      const rids = runs.map((r) => String(r.rid));
      const stopsRes = await db.execute(sql`
        SELECT
          rid, stop_seq, tiploc,
          scheduled_dep, scheduled_arr,
          loading_pct, coach_labels, coach_loadings, is_cancelled
        FROM service_stops
        WHERE rid IN (${sql.join(rids.map((id) => sql`${id}`), sql`, `)})
        ORDER BY rid ASC, stop_seq ASC
      `);

      const stopsByRid = new Map<string, Array<Record<string, unknown>>>();
      for (const s of stopsRes.rows as Array<Record<string, unknown>>) {
        const rid = String(s.rid);
        const list = stopsByRid.get(rid) ?? [];
        list.push(s);
        stopsByRid.set(rid, list);
      }

      // Canonical stop template from most complete non-cancelled run
      const templateRun =
        runs.find((r) => !r.is_cancelled && (stopsByRid.get(String(r.rid))?.length ?? 0) >= 2) ??
        latestRun;
      const templateStops = stopsByRid.get(String(templateRun.rid)) ?? [];
      const fromTemplateStop = templateStops.find((s) =>
        fromTiplocs.has(String(s.tiploc)),
      );
      const toTemplateStop = templateStops.find(
        (s) =>
          (!fromTemplateStop ||
            Number(s.stop_seq) > Number(fromTemplateStop.stop_seq)) &&
          toTiplocs.has(String(s.tiploc)),
      );

      const effDepHm =
        depTimeHm && /^\d{2}:\d{2}$/.test(depTimeHm)
          ? depTimeHm
          : formatUkHm(
              fromTemplateStop?.scheduled_dep ??
                fromTemplateStop?.scheduled_arr ??
                latestRun.scheduled_departure,
            ) ?? "08:00";
      const depSlot30m = hmToSlot30m(effDepHm);

      // Determine dominant coach count across UID stop readings
      const coachFreq = new Map<number, number>();
      for (const s of stopsRes.rows as Array<Record<string, unknown>>) {
        const loads = parsePgIntArray(s.coach_loadings);
        if (loads && loads.length > 0) {
          coachFreq.set(loads.length, (coachFreq.get(loads.length) ?? 0) + 1);
        }
      }
      const dominantCoachCount =
        Array.from(coachFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

      type CoachAgg = {
        samples: number;
        sumPct: number;
        labels: string[] | null;
        cSums: number[];
        cCnts: number[];
      };
      const makeAgg = (cc: number): CoachAgg => ({
        samples: 0,
        sumPct: 0,
        labels: null,
        cSums: new Array(cc).fill(0),
        cCnts: new Array(cc).fill(0),
      });

      const stopBuckets = new Map<string, CoachAgg>();
      const dowBuckets = new Map<number, CoachAgg>();
      const monthBuckets = new Map<string, CoachAgg>();

      let totalSamples = 0;
      let evaluatedRuns = 0;
      let onTime3mCount = 0;
      let cancelledCount = 0;
      let carriageMeasuredRuns = 0;
      let shortFormedRuns = 0;
      const recentRuns: TripRecentRunRow[] = [];

      const nowMs = now.getTime();
      for (const r of runs) {
        const serviceDate = String(r.service_date);
        const runYear = serviceDate.slice(0, 4);
        const runDow = getUkDowFromDateStr(serviceDate);
        const rid = String(r.rid);
        const runStops = stopsByRid.get(rid) ?? [];

        const matchesYear = year === "all" || runYear === year;
        const matchesDow = matchesDowFilter(runDow, dow);

        // Compute stop-level load summary for this run (prioritize boarding stop, else average of segment)
        let runLoadSum = 0;
        let runLoadCnt = 0;
        let boardingLoadPct: number | null = null;

        for (const s of runStops) {
          if (s.is_cancelled) continue;
          const tpl = String(s.tiploc);
          const labels = parsePgTextArray(s.coach_labels);
          const loads = parsePgIntArray(s.coach_loadings);
          const validLoads =
            loads?.filter((v) => Number.isFinite(v) && v >= 0 && v <= 100) ?? [];
          const pct =
            s.loading_pct != null
              ? Number(s.loading_pct)
              : validLoads.length > 0
                ? Math.round(
                    validLoads.reduce((a, b) => a + b, 0) / validLoads.length,
                  )
                : null;
          if (pct == null || !Number.isFinite(pct)) continue;

          if (fromTiplocs.has(tpl) && boardingLoadPct == null) {
            boardingLoadPct = pct;
          }
          runLoadSum += pct;
          runLoadCnt += 1;

          // Accumulate into DoW buckets (respecting year; boarding stop preferred or all stops if no boarding stop match)
          if (matchesYear && (fromTiplocs.has(tpl) || !fromTemplateStop)) {
            const dbkt = dowBuckets.get(runDow) ?? makeAgg(dominantCoachCount);
            dbkt.samples += 1;
            dbkt.sumPct += pct;
            if (
              dominantCoachCount > 0 &&
              loads &&
              loads.length === dominantCoachCount
            ) {
              if (!dbkt.labels && labels && labels.length === dominantCoachCount) {
                dbkt.labels = labels;
              }
              for (let i = 0; i < dominantCoachCount; i++) {
                dbkt.cSums[i] += loads[i];
                dbkt.cCnts[i] += 1;
              }
            }
            dowBuckets.set(runDow, dbkt);
          }

          // Accumulate into per-stop buckets (respecting year & dow)
          if (matchesYear && matchesDow) {
            const sbkt = stopBuckets.get(tpl) ?? makeAgg(dominantCoachCount);
            sbkt.samples += 1;
            sbkt.sumPct += pct;
            if (
              dominantCoachCount > 0 &&
              loads &&
              loads.length === dominantCoachCount
            ) {
              if (!sbkt.labels && labels && labels.length === dominantCoachCount) {
                sbkt.labels = labels;
              }
              for (let i = 0; i < dominantCoachCount; i++) {
                sbkt.cSums[i] += loads[i];
                sbkt.cCnts[i] += 1;
              }
            }
            stopBuckets.set(tpl, sbkt);
            if (fromTiplocs.has(tpl)) totalSamples += 1;
          }
        }

        if (!matchesYear || !matchesDow) continue;

        // Reliability & short-forming stats for matching runs
        const isCanc = Boolean(r.is_cancelled);
        const isPart = Boolean(r.is_part_cancelled);
        const schedRef = r.scheduled_arrival ?? r.scheduled_departure;
        const schedMs = schedRef ? new Date(String(schedRef)).getTime() : null;
        const hasConcluded =
          r.actual_arrival != null ||
          ((isCanc || isPart) && (schedMs == null || schedMs <= nowMs));

        if (hasConcluded) {
          evaluatedRuns += 1;
          if (isCanc || isPart) {
            cancelledCount += 1;
          } else if (r.delay_min != null && Number(r.delay_min) <= 2) {
            onTime3mCount += 1;
          }
        }

        const cc = r.carriage_count != null ? Number(r.carriage_count) : null;
        const isShortFormed = Boolean(
          typicalCarriages && cc != null && cc > 0 && cc < typicalCarriages,
        );
        if (cc != null && cc > 0 && typicalCarriages) {
          carriageMeasuredRuns += 1;
          if (isShortFormed) shortFormedRuns += 1;
        }

        if (recentRuns.length < 30) {
          recentRuns.push({
            rid,
            serviceDate,
            dow: runDow,
            dowLabel: DOW_LABELS[runDow] ?? "Mon",
            carriageCount: cc,
            isShortFormed,
            delayMin: r.delay_min != null ? Number(r.delay_min) : null,
            isCancelled: isCanc,
            isPartCancelled: isPart,
            status: String(r.status ?? "scheduled"),
            avgLoadingPct:
              boardingLoadPct ??
              (runLoadCnt > 0 ? Math.round(runLoadSum / runLoadCnt) : null),
          });
        }
      }

      // Multi-year monthly series (and available years) from crowding_stop_rollups for route+slot+origin
      const availableYearsSet = new Set<string>(
        runs.map((r) => String(r.service_date).slice(0, 4)),
      );

      if (routeId != null) {
        const dowSql =
          dow === "all"
            ? sql``
            : dow === "weekday"
              ? sql`AND dow BETWEEN 0 AND 4`
              : dow === "weekend"
                ? sql`AND dow IN (5, 6)`
                : Number.isFinite(Number.parseInt(dow, 10))
                  ? sql`AND dow = ${Number.parseInt(dow, 10)}`
                  : sql``;
        const yearSql =
          year !== "all" && /^\d{4}$/.test(year)
            ? sql`AND year_month >= ${`${year}-01`} AND year_month <= ${`${year}-12`}`
            : sql``;

        const [availYrRes, monthRes] = await Promise.all([
          db.execute(sql`
            SELECT DISTINCT LEFT(year_month, 4) AS yr
            FROM crowding_stop_rollups
            WHERE route_id = ${routeId}
              AND tiploc IN (${fromTiplocSql})
              AND slot_30m = ${depSlot30m}
            ORDER BY yr DESC
          `),
          db.execute(sql`
            SELECT
              year_month,
              coach_count,
              sample_count,
              sum_pct,
              coach_labels,
              coach_sum_pct,
              coach_sample_cnt
            FROM crowding_stop_rollups
            WHERE route_id = ${routeId}
              AND tiploc IN (${fromTiplocSql})
              AND slot_30m BETWEEN ${Math.max(0, depSlot30m - 1)} AND ${Math.min(47, depSlot30m + 1)}
              ${dowSql}
              ${yearSql}
          `),
        ]);

        for (const r of availYrRes.rows as Array<{ yr?: string }>) {
          if (r.yr) availableYearsSet.add(String(r.yr));
        }

        const mRows = monthRes.rows as Array<Record<string, unknown>>;
        const monthDomCc =
          dominantCoachCount > 0
            ? dominantCoachCount
            : (() => {
                const freq = new Map<number, number>();
                for (const r of mRows) {
                  const cc = Number(r.coach_count ?? 0);
                  if (cc > 0) {
                    freq.set(cc, (freq.get(cc) ?? 0) + Number(r.sample_count ?? 0));
                  }
                }
                return (
                  Array.from(freq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ??
                  0
                );
              })();

        for (const r of mRows) {
          const ym = String(r.year_month);
          const samples = Number(r.sample_count ?? 0);
          const sumPct = Number(r.sum_pct ?? 0);
          if (samples <= 0) continue;
          const mb = monthBuckets.get(ym) ?? makeAgg(monthDomCc);
          mb.samples += samples;
          mb.sumPct += sumPct;
          const cc = Number(r.coach_count ?? 0);
          const labels = parsePgTextArray(r.coach_labels);
          const cSum = parsePgIntArray(r.coach_sum_pct);
          const cCnt = parsePgIntArray(r.coach_sample_cnt);
          if (
            monthDomCc > 0 &&
            cc === monthDomCc &&
            cSum &&
            cCnt &&
            cSum.length === monthDomCc
          ) {
            if (!mb.labels && labels && labels.length === monthDomCc) {
              mb.labels = labels;
            }
            for (let i = 0; i < monthDomCc; i++) {
              mb.cSums[i] += cSum[i];
              mb.cCnts[i] += cCnt[i];
            }
          }
          monthBuckets.set(ym, mb);
        }
      }

      const toCoachList = (agg: CoachAgg | undefined): TripCoachAvg[] => {
        if (!agg || !agg.cCnts.some((c) => c > 0)) return [];
        return agg.cSums.map((sum, idx) => ({
          coachNumber: agg.labels?.[idx] ?? String(idx + 1),
          avgPct: agg.cCnts[idx] > 0 ? Math.round(sum / agg.cCnts[idx]) : 0,
        }));
      };

      const fromSeq = fromTemplateStop
        ? Number(fromTemplateStop.stop_seq)
        : Number(templateStops[0]?.stop_seq ?? 0);
      const toSeq = toTemplateStop
        ? Number(toTemplateStop.stop_seq)
        : Number(templateStops[templateStops.length - 1]?.stop_seq ?? fromSeq);

      const byStop: TripHistoryStopRow[] = templateStops.map((s) => {
        const seq = Number(s.stop_seq);
        const tpl = String(s.tiploc);
        const st = resolveStation(tpl);
        const agg = stopBuckets.get(tpl);
        return {
          stopSeq: seq,
          tiploc: tpl,
          crs: st.crs,
          stationName: st.name,
          scheduledTime: formatUkHm(s.scheduled_dep ?? s.scheduled_arr),
          avgPct:
            agg && agg.samples > 0 ? Math.round(agg.sumPct / agg.samples) : null,
          sampleCount: agg?.samples ?? 0,
          coaches: toCoachList(agg),
          isOrigin: seq === fromSeq,
          isDest: seq === toSeq,
          inUserSegment: seq >= fromSeq && seq <= toSeq,
        };
      });

      const byDayOfWeek: TripHistoryDayRow[] = DOW_LABELS.map((label, d) => {
        const agg = dowBuckets.get(d);
        return {
          dow: d,
          label,
          avgPct:
            agg && agg.samples > 0 ? Math.round(agg.sumPct / agg.samples) : 0,
          sampleCount: agg?.samples ?? 0,
          coaches: toCoachList(agg),
        };
      });

      const byMonth: TripHistoryMonthRow[] = Array.from(monthBuckets.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([ym, agg]) => ({
          yearMonth: ym,
          label: ym,
          avgPct: agg.samples > 0 ? Math.round(agg.sumPct / agg.samples) : 0,
          sampleCount: agg.samples,
          coaches: toCoachList(agg),
        }));

      // Summary insights
      const boardingStopRow =
        byStop.find((s) => s.isOrigin) ??
        byStop.find((s) => s.avgPct != null) ??
        null;
      const boardingCoaches = boardingStopRow?.coaches ?? [];
      const sortedCoaches = [...boardingCoaches].sort(
        (a, b) => a.avgPct - b.avgPct,
      );
      const quietestCoach = sortedCoaches[0] ?? null;
      const busiestCoach = sortedCoaches.at(-1) ?? null;

      const nonZeroDays = byDayOfWeek.filter((d) => d.sampleCount > 0);
      const sortedDays = [...nonZeroDays].sort((a, b) => a.avgPct - b.avgPct);
      const quietestDay = sortedDays[0]
        ? { label: sortedDays[0].label, avgPct: sortedDays[0].avgPct }
        : null;
      const busiestDay = sortedDays.at(-1)
        ? { label: sortedDays.at(-1)!.label, avgPct: sortedDays.at(-1)!.avgPct }
        : null;

      const segmentWithAvg = byStop.filter(
        (s) => s.inUserSegment && s.avgPct != null,
      );
      const peakStopRow = segmentWithAvg.reduce<TripHistoryStopRow | null>(
        (best, cur) =>
          !best || (cur.avgPct ?? -1) > (best.avgPct ?? -1) ? cur : best,
        null,
      );

      const hasPerCarriage =
        byStop.some((s) => s.coaches.length > 0) ||
        byDayOfWeek.some((d) => d.coaches.length > 0) ||
        byMonth.some((m) => m.coaches.length > 0);

      const availableYears = Array.from(availableYearsSet)
        .filter((y) => /^\d{4}$/.test(y))
        .sort((a, b) => b.localeCompare(a));

      return {
        uid: cleanUid,
        from: effFrom,
        to: effTo,
        depTimeHm: effDepHm,
        tocCode,
        operatorShortName: resolveOperator(tocCode).shortName,
        filters: { dow, year },
        availableYears,
        hasPerCarriage,
        totalSamples:
          totalSamples > 0
            ? totalSamples
            : byMonth.reduce((acc, m) => acc + m.sampleCount, 0),
        summary: {
          quietestCoach,
          busiestCoach,
          busiestDay,
          quietestDay,
          boardingAvgPct: boardingStopRow?.avgPct ?? null,
          peakStop:
            peakStopRow && peakStopRow.avgPct != null
              ? {
                  stationName: peakStopRow.stationName,
                  avgPct: peakStopRow.avgPct,
                }
              : null,
          onTime3mPct:
            evaluatedRuns > 0
              ? Number(((onTime3mCount / evaluatedRuns) * 100).toFixed(1))
              : 0,
          cancelRatePct:
            evaluatedRuns > 0
              ? Number(((cancelledCount / evaluatedRuns) * 100).toFixed(1))
              : 0,
          shortFormRatePct:
            carriageMeasuredRuns > 0
              ? Math.round((shortFormedRuns / carriageMeasuredRuns) * 100)
              : null,
          typicalCarriages,
          evaluatedRuns,
        },
        byStop,
        byDayOfWeek,
        byMonth,
        recentRuns,
      };
    },
    { ttlSec: 120, swrSec: 300 },
  );
}
