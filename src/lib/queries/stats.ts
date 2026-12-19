import { db } from "@/db";
import { crowdingNetworkSnapshots } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import {
  getCityCrsSet,
  getSiteCityById,
  matchesCityRouteOrService,
  parseSiteCityId,
} from "@/lib/rail/cities";
import { resolveOperator } from "@/lib/rail/operators";
import type {
  HourlyCubeRow,
  MacroCubeRow,
  ReliabilityDayRow,
  ReliabilityOperatorRow,
  ReliabilitySnapshotPayload,
  ReliabilityStationRow,
  RouteCubeRow,
  TopServiceCubeRow,
} from "./stats-builder";

export function formatOneInX(pct: number | null | undefined): string | null {
  if (pct == null || !Number.isFinite(pct) || pct < 2 || pct > 55) return null;
  const denom = Math.round(100 / pct);
  if (denom < 2 || denom > 50) return null;
  return `1 in ${denom}`;
}

export interface NetworkCrowdingStatsResult {
  hasData: boolean;
  updatedAtIso: string | null;
  filters: {
    toc: string;
    dow: string;
    timeBand: string;
    year: string;
    city: string;
  };
  cityLabel: string;
  availableTocs: Array<{ tocCode: string; name: string; shortName: string }>;
  availableYears: string[];
  headline: {
    totalSamples: number;
    overallAvgPct: number | null;
    busyRatePct: number | null;
    veryBusyRatePct: number | null;
    wfhGapPct: number | null;
    tueThuAvgPct: number | null;
    monFriAvgPct: number | null;
    busiestDay: { label: string; avgPct: number } | null;
    quietestDay: { label: string; avgPct: number } | null;
    busiestMonth: { yearMonth: string; avgPct: number } | null;
    quietestMonth: { yearMonth: string; avgPct: number } | null;
    crunchHour: { label: string; avgPct: number } | null;
    quietestDaytimeHour: { label: string; avgPct: number } | null;
    postPeakDropPct: number | null;
  };
  byHour: Array<{
    hour: number;
    label: string;
    avgPct: number;
    busyRatePct: number;
    sampleCount: number;
  }>;
  byDayOfWeek: Array<{
    dow: number;
    label: string;
    avgPct: number;
    busyRatePct: number;
    sampleCount: number;
  }>;
  byMonth: Array<{
    yearMonth: string;
    avgPct: number;
    sampleCount: number;
  }>;
  byOperator: Array<{
    tocCode: string;
    name: string;
    shortName: string;
    avgPct: number;
    busyRatePct: number;
    samples: number;
    onTime3mPct: number | null;
    cancelRatePct: number | null;
    dr15OrCancelPct: number | null;
    shortFormRatePct: number | null;
  }>;
  busiestRoutes: Array<{
    routeId: number;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    avgPct: number;
    busyRatePct: number;
    samples: number;
  }>;
  quietestRoutes: Array<{
    routeId: number;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    avgPct: number;
    busyRatePct: number;
    samples: number;
  }>;
  topOvercrowdedTrains: Array<{
    uid: string;
    depTimeHm: string;
    originName: string;
    destName: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    avgPct: number;
    p90Pct: number;
    samples: number;
  }>;
  reliability: {
    hasData: boolean;
    periodDays: number;
    evaluatedRuns: number;
    cancelRatePct: number;
    dr15OrCancelPct: number;
    sundayCancelPct: number | null;
    weekdayCancelPct: number | null;
    sundayMultiplier: number | null;
    byDayOfWeek: ReliabilityDayRow[];
    worstMajorStations: ReliabilityStationRow[];
  };
}

interface SnapshotBundle {
  updatedAtIso: string | null;
  macro: MacroCubeRow[];
  hourly: HourlyCubeRow[];
  routes: RouteCubeRow[];
  topServices: TopServiceCubeRow[];
  reliability: ReliabilitySnapshotPayload | null;
}

async function loadSnapshotBundle(): Promise<SnapshotBundle> {
  return cachedQuery(
    "stats:snapshots:v2",
    async () => {
      try {
        const rows = await db.select().from(crowdingNetworkSnapshots);
        let updatedAtIso: string | null = null;
        let macro: MacroCubeRow[] = [];
        let hourly: HourlyCubeRow[] = [];
        let routes: RouteCubeRow[] = [];
        let topServices: TopServiceCubeRow[] = [];
        let reliability: ReliabilitySnapshotPayload | null = null;

        for (const r of rows) {
          if (r.updatedAt) {
            const iso = r.updatedAt.toISOString();
            if (!updatedAtIso || iso > updatedAtIso) updatedAtIso = iso;
          }
          if (r.key === "macro_cube" && Array.isArray(r.payload)) {
            macro = r.payload as MacroCubeRow[];
          } else if (r.key === "hourly_cube" && Array.isArray(r.payload)) {
            hourly = r.payload as HourlyCubeRow[];
          } else if (r.key === "route_cube" && Array.isArray(r.payload)) {
            routes = r.payload as RouteCubeRow[];
          } else if (
            r.key === "top_services_cube" &&
            Array.isArray(r.payload)
          ) {
            topServices = r.payload as TopServiceCubeRow[];
          } else if (
            r.key === "reliability_cube" &&
            r.payload &&
            typeof r.payload === "object"
          ) {
            reliability = r.payload as ReliabilitySnapshotPayload;
          }
        }
        return {
          updatedAtIso,
          macro,
          hourly,
          routes,
          topServices,
          reliability,
        };
      } catch {
        return {
          updatedAtIso: null,
          macro: [],
          hourly: [],
          routes: [],
          topServices: [],
          reliability: null,
        };
      }
    },
    { ttlSec: 300, swrSec: 900 },
  );
}

function matchesDowNum(d: number, dow: string): boolean {
  if (dow === "all") return true;
  if (dow === "weekday") return d >= 0 && d <= 4;
  if (dow === "weekend") return d === 5 || d === 6;
  const parsed = Number.parseInt(dow, 10);
  return Number.isFinite(parsed) ? d === parsed : true;
}

function matchesDayGrp(dayGrp: "weekday" | "weekend", dow: string): boolean {
  if (dow === "all") return true;
  if (dow === "weekday") return dayGrp === "weekday";
  if (dow === "weekend") return dayGrp === "weekend";
  const parsed = Number.parseInt(dow, 10);
  if (!Number.isFinite(parsed)) return true;
  return parsed <= 4 ? dayGrp === "weekday" : dayGrp === "weekend";
}

function matchesServiceDowGroup(
  dg: "weekday" | "sat" | "sun",
  dow: string,
): boolean {
  if (dow === "all") return true;
  if (dow === "weekday") return dg === "weekday";
  if (dow === "weekend") return dg === "sat" || dg === "sun";
  const parsed = Number.parseInt(dow, 10);
  if (!Number.isFinite(parsed)) return true;
  if (parsed === 5) return dg === "sat";
  if (parsed === 6) return dg === "sun";
  return dg === "weekday";
}

export async function getNetworkCrowdingStats({
  toc = "all",
  dow = "all",
  timeBand = "all",
  year = "all",
  city = "all",
}: {
  toc?: string;
  dow?: string;
  timeBand?: string;
  year?: string;
  city?: string;
} = {}): Promise<NetworkCrowdingStatsResult> {
  const normalizedCityId = parseSiteCityId(city);
  const activeCity = getSiteCityById(normalizedCityId);
  const cityLabel = activeCity ? activeCity.label : "All UK";
  const bundle = await loadSnapshotBundle();
  const hasData = bundle.macro.length > 0;

  const tocSet = new Set<string>();
  const yearSet = new Set<string>();
  for (const r of bundle.macro) {
    tocSet.add(r.tocCode);
    yearSet.add(r.yearMonth.slice(0, 4));
  }
  const availableTocs = Array.from(tocSet)
    .map((tocCode) => {
      const op = resolveOperator(tocCode);
      return { tocCode, name: op.name, shortName: op.shortName };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  const emptyReliability: NetworkCrowdingStatsResult["reliability"] = {
    hasData: false,
    periodDays: 30,
    evaluatedRuns: 0,
    cancelRatePct: 0,
    dr15OrCancelPct: 0,
    sundayCancelPct: null,
    weekdayCancelPct: null,
    sundayMultiplier: null,
    byDayOfWeek: [],
    worstMajorStations: [],
  };

  if (!hasData) {
    return {
      hasData: false,
      updatedAtIso: null,
      filters: { toc, dow, timeBand, year, city: normalizedCityId },
      cityLabel,
      availableTocs: [],
      availableYears: [],
      headline: {
        totalSamples: 0,
        overallAvgPct: null,
        busyRatePct: null,
        veryBusyRatePct: null,
        wfhGapPct: null,
        tueThuAvgPct: null,
        monFriAvgPct: null,
        busiestDay: null,
        quietestDay: null,
        busiestMonth: null,
        quietestMonth: null,
        crunchHour: null,
        quietestDaytimeHour: null,
        postPeakDropPct: null,
      },
      byHour: [],
      byDayOfWeek: [],
      byMonth: [],
      byOperator: [],
      busiestRoutes: [],
      quietestRoutes: [],
      topOvercrowdedTrains: [],
      reliability: emptyReliability,
    };
  }

  let totalSamples = 0;
  let totalSumPct = 0;
  let totalHigh = 0;
  let totalVeryHigh = 0;
  const dowMap = new Map<number, { samples: number; sumPct: number; high: number }>();
  const monthMap = new Map<string, { samples: number; sumPct: number }>();
  const opMap = new Map<string, { samples: number; sumPct: number; high: number }>();

  for (const r of bundle.macro) {
    if (toc !== "all" && r.tocCode !== toc) continue;
    if (timeBand !== "all" && r.band !== timeBand) continue;
    if (year !== "all" && !r.yearMonth.startsWith(`${year}-`)) continue;

    const ob = opMap.get(r.tocCode) ?? { samples: 0, sumPct: 0, high: 0 };
    if (matchesDowNum(r.dow, dow)) {
      ob.samples += r.samples;
      ob.sumPct += r.sumPct;
      ob.high += r.highCnt;
      opMap.set(r.tocCode, ob);
    }

    const dbkt = dowMap.get(r.dow) ?? { samples: 0, sumPct: 0, high: 0 };
    dbkt.samples += r.samples;
    dbkt.sumPct += r.sumPct;
    dbkt.high += r.highCnt;
    dowMap.set(r.dow, dbkt);

    if (!matchesDowNum(r.dow, dow)) continue;

    totalSamples += r.samples;
    totalSumPct += r.sumPct;
    totalHigh += r.highCnt;
    totalVeryHigh += r.veryHighCnt ?? 0;

    const mb = monthMap.get(r.yearMonth) ?? { samples: 0, sumPct: 0 };
    mb.samples += r.samples;
    mb.sumPct += r.sumPct;
    monthMap.set(r.yearMonth, mb);
  }

  // Hourly aggregation (for crunch hour & quietest hours)
  const hourMap = new Map<number, { samples: number; sumPct: number; high: number }>();
  for (const h of bundle.hourly) {
    if (toc !== "all" && h.tocCode !== toc) continue;
    if (!matchesDowNum(h.dow, dow)) continue;
    if (year !== "all" && h.yr !== year) continue;
    const hb = hourMap.get(h.hour) ?? { samples: 0, sumPct: 0, high: 0 };
    hb.samples += h.samples;
    hb.sumPct += h.sumPct;
    hb.high += h.highCnt;
    hourMap.set(h.hour, hb);
  }
  const byHour = Array.from(hourMap.entries())
    .filter(([hr]) => hr >= 5 && hr <= 23)
    .sort((a, b) => a[0] - b[0])
    .map(([hr, b]) => ({
      hour: hr,
      label: `${String(hr).padStart(2, "0")}:00`,
      avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      busyRatePct: b.samples > 0 ? Math.round((b.high / b.samples) * 100) : 0,
      sampleCount: b.samples,
    }));

  const daytimeHours = byHour.filter((h) => h.hour >= 7 && h.hour <= 20 && h.sampleCount >= 20);
  const crunchHourRow =
    daytimeHours.length > 0
      ? daytimeHours.reduce((b, c) => (c.avgPct > b.avgPct ? c : b), daytimeHours[0])
      : null;
  const quietestHourRow =
    daytimeHours.length > 0
      ? daytimeHours.reduce((b, c) => (c.avgPct < b.avgPct ? c : b), daytimeHours[0])
      : null;

  const amPeakHours = byHour.filter((h) => h.hour === 8);
  const postPeakHours = byHour.filter((h) => h.hour >= 10 && h.hour <= 15);
  let postPeakDropPct: number | null = null;
  if (amPeakHours.length > 0 && postPeakHours.length > 0) {
    const amAvg = amPeakHours[0].avgPct;
    const postSum = postPeakHours.reduce((a, b) => a + b.avgPct, 0);
    const postAvg = Math.round(postSum / postPeakHours.length);
    if (amAvg > 0 && amAvg > postAvg) {
      postPeakDropPct = Math.round(((amAvg - postAvg) / amAvg) * 100);
    }
  }

  const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byDayOfWeek = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const b = dowMap.get(d);
    const s = b?.samples ?? 0;
    return {
      dow: d,
      label: dowLabels[d],
      avgPct: s > 0 ? Math.round((b?.sumPct ?? 0) / s) : 0,
      busyRatePct: s > 0 ? Math.round(((b?.high ?? 0) / s) * 100) : 0,
      sampleCount: s,
    };
  });

  // TWaT hybrid-work gap: Tue–Thu vs Mon/Fri
  let tueThuS = 0;
  let tueThuSum = 0;
  let monFriS = 0;
  let monFriSum = 0;
  for (const d of [1, 2, 3]) {
    const b = dowMap.get(d);
    if (b) {
      tueThuS += b.samples;
      tueThuSum += b.sumPct;
    }
  }
  for (const d of [0, 4]) {
    const b = dowMap.get(d);
    if (b) {
      monFriS += b.samples;
      monFriSum += b.sumPct;
    }
  }
  const tueThuAvgPct = tueThuS > 0 ? Math.round(tueThuSum / tueThuS) : null;
  const monFriAvgPct = monFriS > 0 ? Math.round(monFriSum / monFriS) : null;
  const wfhGapPct =
    tueThuAvgPct != null && monFriAvgPct != null
      ? tueThuAvgPct - monFriAvgPct
      : null;

  const byMonth = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, b]) => ({
      yearMonth: ym,
      avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      sampleCount: b.samples,
    }));

  const relOpMap = new Map<string, ReliabilityOperatorRow>();
  for (const r of bundle.reliability?.byOperator ?? []) {
    relOpMap.set(r.tocCode, r);
  }

  const byOperator = Array.from(opMap.entries())
    .map(([tocCode, b]) => {
      const op = resolveOperator(tocCode);
      const rel = relOpMap.get(tocCode);
      return {
        tocCode,
        name: op.name,
        shortName: op.shortName,
        avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
        busyRatePct: b.samples > 0 ? Math.round((b.high / b.samples) * 100) : 0,
        samples: b.samples,
        onTime3mPct: rel?.onTime3mPct ?? null,
        cancelRatePct: rel?.cancelRatePct ?? null,
        dr15OrCancelPct: rel?.dr15OrCancelPct ?? null,
        shortFormRatePct: rel?.shortFormRatePct ?? null,
      };
    })
    .filter((o) => o.samples > 0)
    .sort((a, b) => b.avgPct - a.avgPct || b.samples - a.samples);

  const nonZeroDays = byDayOfWeek.filter((d) => d.sampleCount > 0);
  const sortedDays = [...nonZeroDays].sort((a, b) => a.avgPct - b.avgPct);
  const busiestDay = sortedDays.at(-1)
    ? { label: sortedDays.at(-1)!.label, avgPct: sortedDays.at(-1)!.avgPct }
    : null;
  const quietestDay = sortedDays[0]
    ? { label: sortedDays[0].label, avgPct: sortedDays[0].avgPct }
    : null;

  const sortedMonths = [...byMonth].sort((a, b) => a.avgPct - b.avgPct);
  const busiestMonth = sortedMonths.at(-1)
    ? {
        yearMonth: sortedMonths.at(-1)!.yearMonth,
        avgPct: sortedMonths.at(-1)!.avgPct,
      }
    : null;
  const quietestMonth = sortedMonths[0]
    ? { yearMonth: sortedMonths[0].yearMonth, avgPct: sortedMonths[0].avgPct }
    : null;

  // Routes ranking
  const routeAgg = new Map<
    string,
    {
      routeId: number;
      routeLabel: string;
      corridorSlug: string;
      tocCode: string;
      samples: number;
      sumPct: number;
      highCnt: number;
    }
  >();
  for (const r of bundle.routes) {
    if (toc !== "all" && r.tocCode !== toc) continue;
    if (!matchesDayGrp(r.dayGrp, dow)) continue;
    if (timeBand !== "all" && r.band !== timeBand) continue;
    if (year !== "all" && r.yr !== year) continue;
    if (activeCity && !matchesCityRouteOrService(activeCity, r)) continue;
    const k = `${r.corridorSlug}|${r.tocCode}`;
    const prev = routeAgg.get(k) ?? {
      routeId: r.routeId,
      routeLabel: `${r.originName} → ${r.destName}`,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      samples: 0,
      sumPct: 0,
      highCnt: 0,
    };
    prev.samples += r.samples;
    prev.sumPct += r.sumPct;
    prev.highCnt += r.highCnt;
    routeAgg.set(k, prev);
  }
  const minBusiestRouteSamples = activeCity ? 20 : 150;
  const minQuietestRouteSamples = activeCity ? 40 : 300;
  const rankedRoutes = Array.from(routeAgg.values())
    .filter((r) => r.samples >= minBusiestRouteSamples)
    .map((r) => ({
      routeId: r.routeId,
      routeLabel: r.routeLabel,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      operatorShortName: resolveOperator(r.tocCode).shortName,
      avgPct: Math.round(r.sumPct / r.samples),
      busyRatePct: Math.round((r.highCnt / r.samples) * 100),
      samples: r.samples,
    }));

  const busiestRoutes = [...rankedRoutes]
    .sort((a, b) => b.avgPct - a.avgPct || b.samples - a.samples)
    .slice(0, 10);
  const quietestRoutes = [...rankedRoutes]
    .filter((r) => r.samples >= minQuietestRouteSamples)
    .sort((a, b) => a.avgPct - b.avgPct || b.samples - a.samples)
    .slice(0, 10);

  // Top 10 Most Overcrowded Named Trains (deduplicated by uid)
  const seenUid = new Set<string>();
  const topOvercrowdedTrains: NetworkCrowdingStatsResult["topOvercrowdedTrains"] =
    [];
  for (const s of bundle.topServices) {
    if (toc !== "all" && s.tocCode !== toc) continue;
    if (!matchesServiceDowGroup(s.dowGroup, dow)) continue;
    if (timeBand !== "all" && s.band !== timeBand) continue;
    if (activeCity && !matchesCityRouteOrService(activeCity, s)) continue;
    if (seenUid.has(s.uid)) continue;
    seenUid.add(s.uid);
    topOvercrowdedTrains.push({
      uid: s.uid,
      depTimeHm: s.depTimeHm,
      originName: s.originName,
      destName: s.destName,
      corridorSlug: s.corridorSlug,
      tocCode: s.tocCode,
      operatorShortName: resolveOperator(s.tocCode).shortName,
      avgPct: s.avgPct,
      p90Pct: s.p90Pct,
      samples: s.samples,
    });
    if (topOvercrowdedTrains.length >= 10) break;
  }

  // Reliability summary (Sunday vs Weekday cancellation gap + worst major stations)
  let reliability: NetworkCrowdingStatsResult["reliability"] = emptyReliability;
  if (bundle.reliability && bundle.reliability.evaluatedRuns > 0) {
    const rel = bundle.reliability;
    const sunRow = rel.byDayOfWeek.find((d) => d.dow === 6) ?? null;
    const wkdayRows = rel.byDayOfWeek.filter((d) => d.dow >= 0 && d.dow <= 4);
    const wkdayEval = wkdayRows.reduce((a, b) => a + b.evaluatedRuns, 0);
    const wkdayWeightedCanc = wkdayRows.reduce(
      (a, b) => a + b.cancelRatePct * b.evaluatedRuns,
      0,
    );
    const weekdayCancelPct =
      wkdayEval > 0 ? Number((wkdayWeightedCanc / wkdayEval).toFixed(1)) : null;
    const sundayCancelPct = sunRow ? sunRow.cancelRatePct : null;
    const sundayMultiplier =
      sundayCancelPct != null && weekdayCancelPct != null && weekdayCancelPct > 0
        ? Number((sundayCancelPct / weekdayCancelPct).toFixed(1))
        : null;
    const cityCrsSet = activeCity ? getCityCrsSet(activeCity) : null;
    reliability = {
      hasData: true,
      periodDays: rel.periodDays,
      evaluatedRuns: rel.evaluatedRuns,
      cancelRatePct: rel.cancelRatePct,
      dr15OrCancelPct: rel.dr15OrCancelPct,
      sundayCancelPct,
      weekdayCancelPct,
      sundayMultiplier,
      byDayOfWeek: rel.byDayOfWeek,
      worstMajorStations: cityCrsSet
        ? rel.worstMajorStations.filter((st) =>
            cityCrsSet.has(st.code.trim().toUpperCase()),
          )
        : rel.worstMajorStations,
    };
  }

  return {
    hasData: true,
    updatedAtIso: bundle.updatedAtIso,
    filters: { toc, dow, timeBand, year, city: normalizedCityId },
    cityLabel,
    availableTocs,
    availableYears,
    headline: {
      totalSamples,
      overallAvgPct:
        totalSamples > 0 ? Math.round(totalSumPct / totalSamples) : null,
      busyRatePct:
        totalSamples > 0 ? Math.round((totalHigh / totalSamples) * 100) : null,
      veryBusyRatePct:
        totalSamples > 0
          ? Math.round((totalVeryHigh / totalSamples) * 100)
          : null,
      wfhGapPct,
      tueThuAvgPct,
      monFriAvgPct,
      busiestDay,
      quietestDay,
      busiestMonth,
      quietestMonth,
      crunchHour: crunchHourRow
        ? { label: crunchHourRow.label, avgPct: crunchHourRow.avgPct }
        : null,
      quietestDaytimeHour: quietestHourRow
        ? { label: quietestHourRow.label, avgPct: quietestHourRow.avgPct }
        : null,
      postPeakDropPct,
    },
    byHour,
    byDayOfWeek,
    byMonth,
    byOperator,
    busiestRoutes,
    quietestRoutes,
    topOvercrowdedTrains,
    reliability,
  };
}
