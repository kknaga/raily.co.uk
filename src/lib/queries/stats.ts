import { db } from "@/db";
import { crowdingNetworkSnapshots } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { resolveOperator } from "@/lib/rail/operators";
import type {
  CoachGapCubeRow,
  DropCubeRow,
  MacroCubeRow,
  RouteCubeRow,
} from "./stats-builder";

export interface NetworkCrowdingStatsResult {
  hasData: boolean;
  updatedAtIso: string | null;
  filters: {
    toc: string;
    dow: string;
    timeBand: string;
    year: string;
  };
  availableTocs: Array<{ tocCode: string; name: string; shortName: string }>;
  availableYears: string[];
  headline: {
    totalSamples: number;
    overallAvgPct: number | null;
    busyRatePct: number | null;
    wfhGapPct: number | null;
    tueThuAvgPct: number | null;
    monFriAvgPct: number | null;
    busiestDay: { label: string; avgPct: number } | null;
    quietestDay: { label: string; avgPct: number } | null;
    busiestMonth: { yearMonth: string; avgPct: number } | null;
    quietestMonth: { yearMonth: string; avgPct: number } | null;
  };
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
  }>;
  busiestRoutes: Array<{
    routeId: number;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    avgPct: number;
    samples: number;
  }>;
  quietestRoutes: Array<{
    routeId: number;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    avgPct: number;
    samples: number;
  }>;
  carriageImbalance: Array<{
    stationName: string;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    busiestCoach: string;
    busiestPct: number;
    quietestCoach: string;
    quietestPct: number;
    spreadPct: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
    samples: number;
  }>;
  biggestDrops: Array<{
    fromName: string;
    toName: string;
    routeLabel: string;
    corridorSlug: string;
    tocCode: string;
    operatorShortName: string;
    fromPct: number;
    toPct: number;
    deltaPct: number;
    samples: number;
  }>;
}

interface SnapshotBundle {
  updatedAtIso: string | null;
  macro: MacroCubeRow[];
  routes: RouteCubeRow[];
  coachGaps: CoachGapCubeRow[];
  drops: DropCubeRow[];
}

async function loadSnapshotBundle(): Promise<SnapshotBundle> {
  return cachedQuery(
    "stats:snapshots:v1",
    async () => {
      try {
        const rows = await db.select().from(crowdingNetworkSnapshots);
        let updatedAtIso: string | null = null;
        let macro: MacroCubeRow[] = [];
        let routes: RouteCubeRow[] = [];
        let coachGaps: CoachGapCubeRow[] = [];
        let drops: DropCubeRow[] = [];

        for (const r of rows) {
          if (r.updatedAt) {
            const iso = r.updatedAt.toISOString();
            if (!updatedAtIso || iso > updatedAtIso) updatedAtIso = iso;
          }
          if (r.key === "macro_cube" && Array.isArray(r.payload)) {
            macro = r.payload as MacroCubeRow[];
          } else if (r.key === "route_cube" && Array.isArray(r.payload)) {
            routes = r.payload as RouteCubeRow[];
          } else if (r.key === "coach_gap_cube" && Array.isArray(r.payload)) {
            coachGaps = r.payload as CoachGapCubeRow[];
          } else if (r.key === "drop_cube" && Array.isArray(r.payload)) {
            drops = r.payload as DropCubeRow[];
          }
        }
        return { updatedAtIso, macro, routes, coachGaps, drops };
      } catch {
        return {
          updatedAtIso: null,
          macro: [],
          routes: [],
          coachGaps: [],
          drops: [],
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

export async function getNetworkCrowdingStats({
  toc = "all",
  dow = "all",
  timeBand = "all",
  year = "all",
}: {
  toc?: string;
  dow?: string;
  timeBand?: string;
  year?: string;
} = {}): Promise<NetworkCrowdingStatsResult> {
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

  if (!hasData) {
    return {
      hasData: false,
      updatedAtIso: null,
      filters: { toc, dow, timeBand, year },
      availableTocs: [],
      availableYears: [],
      headline: {
        totalSamples: 0,
        overallAvgPct: null,
        busyRatePct: null,
        wfhGapPct: null,
        tueThuAvgPct: null,
        monFriAvgPct: null,
        busiestDay: null,
        quietestDay: null,
        busiestMonth: null,
        quietestMonth: null,
      },
      byDayOfWeek: [],
      byMonth: [],
      byOperator: [],
      busiestRoutes: [],
      quietestRoutes: [],
      carriageImbalance: [],
      biggestDrops: [],
    };
  }

  let totalSamples = 0;
  let totalSumPct = 0;
  let totalHigh = 0;
  const dowMap = new Map<number, { samples: number; sumPct: number; high: number }>();
  const monthMap = new Map<string, { samples: number; sumPct: number }>();
  const opMap = new Map<string, { samples: number; sumPct: number; high: number }>();

  for (const r of bundle.macro) {
    if (toc !== "all" && r.tocCode !== toc) continue;
    if (timeBand !== "all" && r.band !== timeBand) continue;
    if (year !== "all" && !r.yearMonth.startsWith(`${year}-`)) continue;

    // Operator table ignores toc filter so operators can still be compared (or keep? Keeping all TOCs when filtered by day/time/year makes switching operators effortless!)
    const ob = opMap.get(r.tocCode) ?? { samples: 0, sumPct: 0, high: 0 };
    if (matchesDowNum(r.dow, dow)) {
      ob.samples += r.samples;
      ob.sumPct += r.sumPct;
      ob.high += r.highCnt;
      opMap.set(r.tocCode, ob);
    }

    // DoW breakdown respects toc, timeBand & year (ignores dow filter so Mon–Sun WFH shape stays visible)
    const dbkt = dowMap.get(r.dow) ?? { samples: 0, sumPct: 0, high: 0 };
    dbkt.samples += r.samples;
    dbkt.sumPct += r.sumPct;
    dbkt.high += r.highCnt;
    dowMap.set(r.dow, dbkt);

    if (!matchesDowNum(r.dow, dow)) continue;

    totalSamples += r.samples;
    totalSumPct += r.sumPct;
    totalHigh += r.highCnt;

    const mb = monthMap.get(r.yearMonth) ?? { samples: 0, sumPct: 0 };
    mb.samples += r.samples;
    mb.sumPct += r.sumPct;
    monthMap.set(r.yearMonth, mb);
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

  // WFH metric: Tue-Thu average vs Mon & Fri average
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

  const byOperator = Array.from(opMap.entries())
    .map(([tocCode, b]) => {
      const op = resolveOperator(tocCode);
      return {
        tocCode,
        name: op.name,
        shortName: op.shortName,
        avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
        busyRatePct: b.samples > 0 ? Math.round((b.high / b.samples) * 100) : 0,
        samples: b.samples,
      };
    })
    .filter((o) => o.samples > 0)
    .sort((a, b) => b.samples - a.samples);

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

  // Routes ranking (aggregated across filtered dayGrp/band/yr)
  const routeAgg = new Map<
    string,
    {
      routeId: number;
      routeLabel: string;
      corridorSlug: string;
      tocCode: string;
      samples: number;
      sumPct: number;
    }
  >();
  for (const r of bundle.routes) {
    if (toc !== "all" && r.tocCode !== toc) continue;
    if (!matchesDayGrp(r.dayGrp, dow)) continue;
    if (timeBand !== "all" && r.band !== timeBand) continue;
    if (year !== "all" && r.yr !== year) continue;
    const k = `${r.corridorSlug}|${r.tocCode}`;
    const prev = routeAgg.get(k) ?? {
      routeId: r.routeId,
      routeLabel: `${r.originName} → ${r.destName}`,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      samples: 0,
      sumPct: 0,
    };
    prev.samples += r.samples;
    prev.sumPct += r.sumPct;
    routeAgg.set(k, prev);
  }
  const rankedRoutes = Array.from(routeAgg.values())
    .filter((r) => r.samples >= 150)
    .map((r) => ({
      routeId: r.routeId,
      routeLabel: r.routeLabel,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      operatorShortName: resolveOperator(r.tocCode).shortName,
      avgPct: Math.round(r.sumPct / r.samples),
      samples: r.samples,
    }));

  const busiestRoutes = [...rankedRoutes]
    .sort((a, b) => b.avgPct - a.avgPct || b.samples - a.samples)
    .slice(0, 10);
  const quietestRoutes = [...rankedRoutes]
    .filter((r) => r.samples >= 300)
    .sort((a, b) => a.avgPct - b.avgPct || b.samples - a.samples)
    .slice(0, 10);

  // Carriage imbalance ranking (deduplicated by route+station)
  const seenCoachGap = new Set<string>();
  const carriageImbalance: NetworkCrowdingStatsResult["carriageImbalance"] = [];
  const filteredCoachGaps = bundle.coachGaps
    .filter((r) => {
      if (toc !== "all" && r.tocCode !== toc) return false;
      if (!matchesDayGrp(r.dayGrp, dow)) return false;
      if (timeBand !== "all" && r.band !== timeBand) return false;
      if (year !== "all" && r.yr !== year) return false;
      return true;
    })
    .sort((a, b) => b.spreadPct - a.spreadPct || b.samples - a.samples);

  for (const r of filteredCoachGaps) {
    const dk = `${r.corridorSlug}|${r.stationName}`;
    if (seenCoachGap.has(dk)) continue;
    seenCoachGap.add(dk);
    carriageImbalance.push({
      stationName: r.stationName,
      routeLabel: r.routeLabel,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      operatorShortName: resolveOperator(r.tocCode).shortName,
      busiestCoach: r.busiestCoach,
      busiestPct: r.busiestPct,
      quietestCoach: r.quietestCoach,
      quietestPct: r.quietestPct,
      spreadPct: r.spreadPct,
      coaches: r.coaches,
      samples: r.samples,
    });
    if (carriageImbalance.length >= 10) break;
  }

  // Station-to-station biggest drops (deduplicated by pair+route)
  const seenDrop = new Set<string>();
  const biggestDrops: NetworkCrowdingStatsResult["biggestDrops"] = [];
  const filteredDrops = bundle.drops
    .filter((r) => {
      if (toc !== "all" && r.tocCode !== toc) return false;
      if (!matchesDayGrp(r.dayGrp, dow)) return false;
      if (timeBand !== "all" && r.band !== timeBand) return false;
      if (year !== "all" && r.yr !== year) return false;
      return true;
    })
    .sort((a, b) => a.deltaPct - b.deltaPct || b.samples - a.samples);

  for (const r of filteredDrops) {
    const dk = `${r.corridorSlug}|${r.fromName}|${r.toName}`;
    if (seenDrop.has(dk)) continue;
    seenDrop.add(dk);
    biggestDrops.push({
      fromName: r.fromName,
      toName: r.toName,
      routeLabel: r.routeLabel,
      corridorSlug: r.corridorSlug,
      tocCode: r.tocCode,
      operatorShortName: resolveOperator(r.tocCode).shortName,
      fromPct: r.fromPct,
      toPct: r.toPct,
      deltaPct: r.deltaPct,
      samples: r.samples,
    });
    if (biggestDrops.length >= 10) break;
  }

  return {
    hasData: true,
    updatedAtIso: bundle.updatedAtIso,
    filters: { toc, dow, timeBand, year },
    availableTocs,
    availableYears,
    headline: {
      totalSamples,
      overallAvgPct:
        totalSamples > 0 ? Math.round(totalSumPct / totalSamples) : null,
      busyRatePct:
        totalSamples > 0 ? Math.round((totalHigh / totalSamples) * 100) : null,
      wfhGapPct,
      tueThuAvgPct,
      monFriAvgPct,
      busiestDay,
      quietestDay,
      busiestMonth,
      quietestMonth,
    },
    byDayOfWeek,
    byMonth,
    byOperator,
    busiestRoutes,
    quietestRoutes,
    carriageImbalance,
    biggestDrops,
  };
}
