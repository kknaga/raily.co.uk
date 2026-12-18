import { sql } from "drizzle-orm";
import { db } from "@/db";
import type { CoachMetaEntry } from "@/db/schema";
import { cachedQuery } from "@/lib/cache";
import { parseDarwinTime } from "@/lib/feeds/darwin-parser";
import {
  addCalendarDays,
  getTodayUkDateStr,
  isExcludedToc,
  resolveOperator,
} from "@/lib/rail/operators";
import {
  displayStationName,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
  slugifyStation,
} from "@/lib/rail/stations";
import { resolveTflMapping } from "@/lib/rail/tfl-naptan-map";
import { sqlExcludedTocs } from "./leaderboards";

export type CrowdingTier =
  | "live_coaches"
  | "typical_coaches"
  | "live_train"
  | "typical_train"
  | "station_fallback"
  | "formation_only";

export interface CoachCrowdingPoint {
  coachNumber: string;
  loadingPct: number;
  typicalPct?: number | null;
  coachClass?: string | null;
  toiletType?: string | null;
  toiletStatus?: string | null;
}

export interface SegmentStopCrowding {
  tiploc: string;
  stationName: string;
  scheduledTime: string | null;
  loadingPct: number | null;
  typicalPct: number | null;
  isOrigin: boolean;
  isDest: boolean;
}

export interface StationCrowdingSnapshot {
  code: string;
  name: string;
  livePct: number | null;
  liveUpdatedLabel: string | null;
  typicalNowPct: number | null;
  atTrainTimePct: number | null;
  atTrainTimeLabel: string | null;
  atTrainMinuteOfDay: number | null;
  stepMinutes: 15 | 30 | 60;
  amPeakBand: string | null;
  pmPeakBand: string | null;
  source:
    | "tfl_live"
    | "tfl_numbat"
    | "tfl_baseline"
    | "rdm_rollups"
    | "darwin_stops"
    | null;
  hourlyCurve: Array<{ hour: number; label: string; pct: number }>;
  quarterHourCurve: Array<{
    slot15m: number;
    minuteOfDay: number;
    label: string;
    pct: number;
  }>;
}

export interface StationCrowdingDetailResult {
  station: { code: string; name: string; crs: string | null };
  filters: {
    dow: string; // all | weekday | weekend | 0..6
    timeBand: string; // all | am_peak | midday | pm_peak | evening
    month: string; // all | YYYY-MM
  };
  livePct: number | null;
  liveUpdatedLabel: string | null;
  source:
    | "tfl_numbat"
    | "tfl_baseline"
    | "rdm_rollups"
    | "darwin_stops"
    | null;
  stepMinutes: 15 | 30 | 60;
  availableMonths: string[];
  overallAvgPct: number | null;
  byTimeOfDay: Array<{
    slot: number;
    minuteOfDay: number;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
  byDayOfWeek: Array<{
    dow: number;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
  byMonth: Array<{
    yearMonth: string;
    label: string;
    avgPct: number;
    sampleCount: number;
  }>;
}

export interface CorridorServiceCrowding {
  rid: string;
  uid: string;
  headcode: string | null;
  serviceDate: string;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  trainClass: string | null;
  carriageCount: number | null;
  totalSeats: number | null;
  isShortFormed: boolean;
  usualCarriages: number | null;
  scheduledDeparture: string | null;
  actualDeparture: string | null;
  scheduledArrival: string | null;
  actualArrival: string | null;
  depPlatform: string | null;
  depDelayMin: number | null;
  isCancelled: boolean;
  status: string;
  trainOriginName: string;
  trainDestName: string;
  crowdingTier: CrowdingTier;
  overallPct: number | null;
  typicalOverallPct: number | null;
  weighedAtName: string | null;
  weighedAtAgoMin: number | null;
  coaches: CoachCrowdingPoint[];
  segmentStops: SegmentStopCrowding[];
}

export interface StationLiveCrowdingResult {
  station: { code: string; tiploc: string; name: string; crs: string | null };
  date: string;
  todayUk: string;
  atTime: string;
  nowIso: string;
  stationCrowding: StationCrowdingSnapshot;
  services: CorridorServiceCrowding[];
  hasPerCarriageTelemetry: boolean;
  hasTrainTelemetry: boolean;
}

export interface RollupSlotRow {
  toc_code: string;
  slot_30m: number | string;
  dow?: number | string | null;
  route_id?: number | string | null;
  coach_count?: number | string | null;
  samples?: number | string | null;
  sample_count?: number | string | null;
  sum_pct?: number | string | null;
  coach_labels?: unknown;
  coach_sum_pct?: unknown;
  coach_sample_cnt?: unknown;
}

export interface RollupSlotProfile {
  avgPct: number;
  labels: string[] | null;
  coachAvg: number[] | null;
}

export function aggregateRollupSlotMap(
  rows: RollupSlotRow[],
  preferredDow?: number,
): Map<string, RollupSlotProfile> {
  const byKey = new Map<string, RollupSlotRow[]>();
  for (const r of rows) {
    const samples = Number(r.samples ?? r.sample_count ?? 0);
    if (!Number.isFinite(samples) || samples <= 0) continue;
    const key = `${r.toc_code}|${r.slot_30m}`;
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }

  const computeFromGroup = (group: RollupSlotRow[]) => {
    let totalSamples = 0;
    let totalSum = 0;
    const byCoachCount = new Map<
      number,
      { samples: number; labels: string[] | null; sums: number[]; cnts: number[] }
    >();

    for (const r of group) {
      const samples = Number(r.samples ?? r.sample_count ?? 0);
      const sumPct = Number(r.sum_pct ?? 0);
      totalSamples += samples;
      totalSum += sumPct;

      const cc = Number(r.coach_count ?? 0);
      const cSums = parsePgIntArray(r.coach_sum_pct);
      const cCnts = parsePgIntArray(r.coach_sample_cnt);
      const cLabels = parsePgTextArray(r.coach_labels);
      if (
        cc > 0 &&
        cSums &&
        cCnts &&
        cSums.length === cc &&
        cCnts.length === cc &&
        cCnts.some((c) => c > 0)
      ) {
        let entry = byCoachCount.get(cc);
        if (!entry) {
          entry = {
            samples: 0,
            labels: cLabels && cLabels.length === cc ? cLabels : null,
            sums: new Array<number>(cc).fill(0),
            cnts: new Array<number>(cc).fill(0),
          };
          byCoachCount.set(cc, entry);
        }
        entry.samples += samples;
        if (!entry.labels && cLabels && cLabels.length === cc) {
          entry.labels = cLabels;
        }
        for (let i = 0; i < cc; i++) {
          entry.sums[i] += cSums[i] ?? 0;
          entry.cnts[i] += cCnts[i] ?? 0;
        }
      }
    }

    if (totalSamples <= 0) return null;

    let bestCoachEntry: {
      samples: number;
      labels: string[] | null;
      sums: number[];
      cnts: number[];
    } | null = null;
    for (const entry of byCoachCount.values()) {
      if (!bestCoachEntry || entry.samples > bestCoachEntry.samples) {
        bestCoachEntry = entry;
      }
    }

    const coachAvg = bestCoachEntry
      ? bestCoachEntry.sums.map((s, idx) =>
          bestCoachEntry.cnts[idx] > 0 ? Math.round(s / bestCoachEntry.cnts[idx]) : 0,
        )
      : null;

    return {
      avgPct: Math.round(totalSum / totalSamples),
      labels: bestCoachEntry?.labels ?? null,
      coachAvg,
    };
  };

  const result = new Map<string, RollupSlotProfile>();
  for (const [key, group] of byKey.entries()) {
    const exactRows =
      preferredDow != null
        ? group.filter((r) => r.dow != null && Number(r.dow) === preferredDow)
        : [];
    const primary = exactRows.length > 0 ? computeFromGroup(exactRows) : null;
    const fallback = computeFromGroup(group);
    const chosen = primary ?? fallback;
    if (!chosen) continue;
    // If exact day has whole-train only while dowGroup has per-carriage data, preserve coachAvg
    if (primary && !primary.coachAvg && fallback?.coachAvg) {
      result.set(key, {
        avgPct: primary.avgPct,
        labels: fallback.labels,
        coachAvg: fallback.coachAvg,
      });
    } else {
      result.set(key, chosen);
    }
  }

  return result;
}

export interface CorridorLiveCrowdingResult {
  from: { code: string; tiploc: string; name: string; crs: string | null };
  to: { code: string; tiploc: string; name: string; crs: string | null };
  date: string;
  todayUk: string;
  atTime: string;
  nowIso: string;
  corridorSlug: string;
  routeSlug: string | null;
  originStation: StationCrowdingSnapshot;
  destStation: StationCrowdingSnapshot;
  services: CorridorServiceCrowding[];
  hasPerCarriageTelemetry: boolean;
  hasTrainTelemetry: boolean;
}

export interface CorridorHistoryResult {
  from: { code: string; name: string; crs: string | null };
  to: { code: string; name: string; crs: string | null };
  filters: {
    dow: string; // all | weekday | 0..6
    timeBand: string; // all | am_peak | midday | pm_peak | evening
    month: string; // all | YYYY-MM
  };
  availableMonths: string[];
  totalSamples: number;
  overallAvgPct: number | null;
  shortFormRatePct: number | null;
  carriages: Array<{
    coachNumber: string;
    avgPct: number;
    busyRatePct: number;
    sampleCount: number;
  }>;
  byTimeOfDay: Array<{
    slot30m: number;
    label: string;
    avgPct: number;
    busiestCoachPct: number | null;
    quietestCoachPct: number | null;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  byDayOfWeek: Array<{
    dow: number;
    label: string;
    avgPct: number;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  byMonth: Array<{
    yearMonth: string;
    label: string;
    avgPct: number;
    sampleCount: number;
    coaches: Array<{ coachNumber: string; avgPct: number }>;
  }>;
  originStation: StationCrowdingSnapshot;
  destStation: StationCrowdingSnapshot;
}

export interface ShowcaseCorridor {
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  slug: string;
  tagline: string;
}

export const SHOWCASE_CORRIDORS: ShowcaseCorridor[] = [
  {
    fromCode: "STL",
    fromName: "Southall",
    toCode: "LST",
    toName: "London Liverpool Street",
    slug: "southall-to-london-liverpool-street",
    tagline: "Elizabeth line · 9-carriage load sensors",
  },
  {
    fromCode: "LBG",
    fromName: "London Bridge",
    toCode: "CHX",
    toName: "London Charing Cross",
    slug: "london-bridge-to-london-charing-cross",
    tagline: "Southeastern · Per-carriage telemetry",
  },
  {
    fromCode: "PAD",
    fromName: "London Paddington",
    toCode: "LST",
    toName: "London Liverpool Street",
    slug: "london-paddington-to-london-liverpool-street",
    tagline: "Elizabeth line · Cross-London core",
  },
  {
    fromCode: "ECR",
    fromName: "East Croydon",
    toCode: "LBG",
    toName: "London Bridge",
    slug: "east-croydon-to-london-bridge",
    tagline: "Southern & Thameslink · Train loading",
  },
];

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

function getUkNowHm(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

function getUkSlotInfo(dt: Date): {
  dow: number;
  dowGroup: "weekday" | "sat" | "sun";
  slot30m: number;
  slot15m: number;
  minuteOfDay: number;
  hmLabel: string;
} {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(dt)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const dow = map[parts.weekday ?? "Mon"] ?? 0;
  const hh = Number(parts.hour === "24" ? "0" : parts.hour ?? "0");
  const mm = Number(parts.minute ?? "0");
  return {
    dow,
    dowGroup: dow === 5 ? "sat" : dow === 6 ? "sun" : "weekday",
    slot30m: hh * 2 + (mm >= 30 ? 1 : 0),
    slot15m: hh * 4 + Math.floor(mm / 15),
    minuteOfDay: hh * 60 + mm,
    hmLabel: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
  };
}

export function buildCorridorSlug(fromName: string, toName: string): string {
  return `${slugifyStation(fromName)}-to-${slugifyStation(toName)}`;
}

export function resolveCorridorFromSlug(slug: string): {
  from: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
  to: NonNullable<ReturnType<typeof resolveStationFromQuery>>;
} | null {
  const clean = decodeURIComponent(slug).trim().toLowerCase();
  const idx = clean.indexOf("-to-");
  if (idx <= 0) return null;
  const left = clean.slice(0, idx).replace(/-/g, " ");
  const right = clean.slice(idx + 4).replace(/-/g, " ");
  const from = resolveStationFromQuery(left);
  const to = resolveStationFromQuery(right);
  if (!from || !to) return null;
  if ((from.crs ?? from.tiploc) === (to.crs ?? to.tiploc)) return null;
  return { from, to };
}

export async function getStationCrowdingSummary(
  codeOrTiploc: string,
  targetInstant: Date = new Date(),
  options: { isNowMode?: boolean } = {},
): Promise<StationCrowdingSnapshot> {
  const st = resolveStationFromQuery(codeOrTiploc) ?? resolveStation(codeOrTiploc);
  const code = st.crs ?? st.tiploc;
  const tiplocs = getTiplocsForStationCode(code);
  const tflMap = resolveTflMapping(code) ?? resolveTflMapping(st.tiploc);
  const allTiplocs = Array.from(
    new Set([...tiplocs, ...(tflMap?.tiplocs ?? [])]),
  );

  const tplSql = sql.join(
    allTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );

  const realNow = new Date();
  const isNowMode = options.isNowMode ?? true;
  const { dow, dowGroup, slot15m, slot30m, minuteOfDay, hmLabel } =
    getUkSlotInfo(targetInstant);
  const dayNames = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const numbatDow =
    dow === 4
      ? "fri"
      : dow === 5
        ? "sat"
        : dow === 6
          ? "sun"
          : dow === 0
            ? "mon"
            : "twt";
  const tflDay = dayNames[dow] ?? "mon";

  const [liveRes, profRes] = await Promise.all([
    db.execute(sql`
      SELECT percentage_of_baseline, time_local, am_peak_band, pm_peak_band, updated_at
      FROM station_live_crowding
      WHERE tiploc IN (${tplSql})
      ORDER BY updated_at DESC
      LIMIT 1
    `),
    db.execute(sql`
      SELECT source, dow_group, slot_15m, sample_count, avg_crowding_pct
      FROM station_crowding_profiles
      WHERE tiploc IN (${tplSql})
        AND avg_crowding_pct IS NOT NULL
        AND (
          (source = 'tfl_numbat' AND dow_group = ${numbatDow})
          OR (source = 'tfl_baseline' AND dow_group = ${tflDay})
          OR (source = 'rdm_rollups' AND dow_group = ${tflDay})
          OR (source = 'darwin_stops' AND dow_group = ${dowGroup})
        )
    `),
  ]);

  const liveRow = liveRes.rows[0] as Record<string, unknown> | undefined;
  const liveUpdatedAt = liveRow?.updated_at
    ? new Date(String(liveRow.updated_at))
    : null;
  const isFreshLive =
    isNowMode &&
    liveUpdatedAt != null &&
    realNow.getTime() - liveUpdatedAt.getTime() < 25 * 60_000;
  const livePct =
    isFreshLive && liveRow?.percentage_of_baseline != null
      ? Number(liveRow.percentage_of_baseline)
      : null;

  // Pick preferred profile source: tfl_numbat > tfl_baseline > rdm_rollups > darwin_stops
  const bySource = new Map<
    string,
    Map<number, { sumWeighted: number; weight: number }>
  >();
  for (const r of profRes.rows as Array<Record<string, unknown>>) {
    const src = String(r.source);
    const s15 = Number(r.slot_15m);
    const pct = Number(r.avg_crowding_pct);
    const w = Math.max(1, Number(r.sample_count ?? 1));
    let slotMap = bySource.get(src);
    if (!slotMap) {
      slotMap = new Map();
      bySource.set(src, slotMap);
    }
    const prev = slotMap.get(s15) ?? { sumWeighted: 0, weight: 0 };
    prev.sumWeighted += pct * w;
    prev.weight += w;
    slotMap.set(s15, prev);
  }

  const chosenSource = bySource.has("tfl_numbat")
    ? "tfl_numbat"
    : bySource.has("tfl_baseline")
      ? "tfl_baseline"
      : bySource.has("rdm_rollups")
        ? "rdm_rollups"
        : bySource.has("darwin_stops")
          ? "darwin_stops"
          : null;

  const slotMap = chosenSource ? bySource.get(chosenSource)! : new Map();
  const slotPct = (s: number): number | null => {
    const entry = slotMap.get(s);
    if (!entry || entry.weight <= 0) return null;
    return Math.round(entry.sumWeighted / entry.weight);
  };

  const stepMinutes: 15 | 30 | 60 =
    chosenSource === "rdm_rollups" ? 30 : 15;
  const atTrainTimePct =
    stepMinutes === 30 ? slotPct(slot30m * 2) : slotPct(slot15m);

  const hourlyCurve: Array<{ hour: number; label: string; pct: number }> = [];
  for (let h = 5; h <= 23; h++) {
    const vals: number[] = [];
    for (let q = 0; q < 4; q++) {
      const v = slotPct(h * 4 + q);
      if (v != null) vals.push(v);
    }
    if (vals.length > 0) {
      hourlyCurve.push({
        hour: h,
        label: `${String(h).padStart(2, "0")}:00`,
        pct: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
      });
    }
  }

  const quarterHourCurve: Array<{
    slot15m: number;
    minuteOfDay: number;
    label: string;
    pct: number;
  }> = [];
  const stepS15 = stepMinutes === 30 ? 2 : 1;
  for (let s15 = 20; s15 <= 95; s15 += stepS15) {
    const pct = slotPct(s15);
    if (pct == null) continue;
    const mOfDay = s15 * 15;
    quarterHourCurve.push({
      slot15m: s15,
      minuteOfDay: mOfDay,
      label: `${String(Math.floor(mOfDay / 60)).padStart(2, "0")}:${String(mOfDay % 60).padStart(2, "0")}`,
      pct,
    });
  }

  return {
    code,
    name: st.name,
    livePct,
    liveUpdatedLabel:
      isFreshLive && liveRow?.time_local
        ? String(liveRow.time_local).slice(11, 16)
        : null,
    typicalNowPct: atTrainTimePct,
    atTrainTimePct,
    atTrainTimeLabel: hmLabel,
    atTrainMinuteOfDay: minuteOfDay,
    stepMinutes,
    amPeakBand: liveRow?.am_peak_band ? String(liveRow.am_peak_band) : null,
    pmPeakBand: liveRow?.pm_peak_band ? String(liveRow.pm_peak_band) : null,
    source:
      livePct != null
        ? "tfl_live"
        : (chosenSource as StationCrowdingSnapshot["source"]),
    hourlyCurve,
    quarterHourCurve,
  };
}

export async function getCorridorLiveCrowding({
  fromQuery,
  toQuery,
  date,
  atTime,
  limit = 16,
}: {
  fromQuery: string;
  toQuery: string;
  date?: string | null;
  atTime?: string | null;
  limit?: number;
}): Promise<CorridorLiveCrowdingResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;
  if (fromCode.toUpperCase() === toCode.toUpperCase()) return null;

  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const effectiveDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : todayUk;
  const effectiveAtTime =
    atTime && /^\d{2}:\d{2}$/.test(atTime.trim())
      ? atTime.trim()
      : effectiveDate === todayUk
        ? getUkNowHm(now)
        : "07:30";

  const cacheKey = `corridor:live:${fromCode}:${toCode}:${effectiveDate}:${effectiveAtTime}:${limit}`;
  return cachedQuery(
    cacheKey,
    () =>
      loadCorridorLiveCrowding(
        fromResolved,
        toResolved,
        fromCode,
        toCode,
        effectiveDate,
        todayUk,
        effectiveAtTime,
        limit,
        now,
      ),
    { ttlSec: 20, swrSec: 40 },
  );
}

export function collectMatchedSlotScope(
  rows: Array<Record<string, unknown>>,
  fallbackSlot30m: number,
  fallbackDow: number,
  fallbackDowGroup: "weekday" | "sat" | "sun",
) {
  const slots = new Set<number>();
  const dows = new Set<number>();
  const dowGroups = new Set<"weekday" | "sat" | "sun">();
  let preferredDow: number | null = null;

  for (const r of rows) {
    if (r.dep_scheduled) {
      const info = getUkSlotInfo(new Date(String(r.dep_scheduled)));
      slots.add(info.slot30m);
      dowGroups.add(info.dowGroup);
      if (preferredDow == null) preferredDow = info.dow;
    } else {
      slots.add(fallbackSlot30m);
      dowGroups.add(fallbackDowGroup);
    }
  }

  if (slots.size === 0) slots.add(fallbackSlot30m);
  if (dowGroups.size === 0) dowGroups.add(fallbackDowGroup);

  for (const grp of dowGroups) {
    if (grp === "sat") dows.add(5);
    else if (grp === "sun") dows.add(6);
    else {
      for (let d = 0; d <= 4; d++) dows.add(d);
    }
  }

  const slotList = Array.from(slots);
  const dowList = Array.from(dows);
  const groupList = Array.from(dowGroups);

  return {
    preferredDow: preferredDow ?? fallbackDow,
    slotsSql: sql.join(
      slotList.map((s) => sql`${s}`),
      sql`, `,
    ),
    dowsSql: sql.join(
      dowList.map((d) => sql`${d}`),
      sql`, `,
    ),
    dowGroupsSql: sql.join(
      groupList.map((g) => sql`${g}`),
      sql`, `,
    ),
  };
}

async function loadCorridorLiveCrowding(
  fromResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  toResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  fromCode: string,
  toCode: string,
  effectiveDate: string,
  todayUk: string,
  effectiveAtTime: string,
  limit: number,
  now: Date,
): Promise<CorridorLiveCrowdingResult> {
  const fromTiplocs = getTiplocsForStationCode(fromCode);
  const toTiplocs = getTiplocsForStationCode(toCode);
  const fromTiplocSql = sql.join(
    fromTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const toTiplocSql = sql.join(
    toTiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const excludedTocs = sqlExcludedTocs();

  const targetInstant =
    parseDarwinTime(effectiveDate, effectiveAtTime) ?? now;
  const windowStart = new Date(targetInstant.getTime() - 5 * 60_000);
  const windowEnd = new Date(targetInstant.getTime() + 24 * 60 * 60_000);
  const prevDate = addCalendarDays(effectiveDate, -1);
  const nextDate = addCalendarDays(effectiveDate, 1);
  const { dow, dowGroup, slot30m } = getUkSlotInfo(targetInstant);

  const [routeRes, callsRes] = await Promise.all([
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
          sr.route_id,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.train_class,
          sr.carriage_count,
          sr.total_seats,
          sr.coach_meta,
          sr.status,
          sr.is_cancelled AS run_cancelled,
          sr.live_loading_pct,
          sr.live_loading_coaches,
          sr.live_loading_tiploc,
          sr.live_loading_updated_at,
          sr.typical_loading_pct AS run_typical_pct,
          r.origin_name AS route_origin_name,
          r.dest_name AS route_dest_name,
          s1.stop_seq AS from_seq,
          s2.stop_seq AS to_seq,
          s1.tiploc AS from_tiploc,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
          s1.platform AS dep_platform,
          s1.delay_dep_min,
          s1.is_cancelled AS dep_cancelled,
          s1.loading_pct AS from_loading_pct,
          s1.coach_labels AS from_coach_labels,
          s1.coach_loadings AS from_coach_loadings,
          s1.typical_loading_pct AS from_typical_pct,
          COALESCE(s2.scheduled_arr, s2.scheduled_dep) AS arr_scheduled,
          COALESCE(s2.actual_arr, s2.actual_dep) AS arr_actual,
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
          AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
          AND sr.toc_code NOT IN (${excludedTocs})
        ORDER BY sr.rid, s1.stop_seq ASC, s2.stop_seq ASC
      )
      SELECT *
      FROM matched
      WHERE COALESCE(dep_actual, dep_scheduled) >= ${windowStart}
        AND COALESCE(dep_actual, dep_scheduled) < ${windowEnd}
      ORDER BY COALESCE(dep_scheduled, dep_actual) ASC NULLS LAST
      LIMIT ${limit}
    `),
  ]);

  const rows = callsRes.rows as Array<Record<string, unknown>>;
  const isNowMode =
    effectiveDate === todayUk &&
    Math.abs(targetInstant.getTime() - now.getTime()) < 20 * 60_000;
  const firstRow = rows[0];
  const firstDepInstant = firstRow?.dep_scheduled
    ? new Date(String(firstRow.dep_scheduled))
    : targetInstant;
  const firstArrInstant = firstRow?.arr_scheduled
    ? new Date(String(firstRow.arr_scheduled))
    : firstDepInstant;

  const rids = rows.map((r) => String(r.rid));
  const uids = Array.from(new Set(rows.map((r) => String(r.uid))));
  const matchedRouteIds = Array.from(
    new Set(
      rows
        .map((r) => (r.route_id != null ? Number(r.route_id) : null))
        .filter((id): id is number => id != null && Number.isFinite(id)),
    ),
  );
  const { preferredDow, slotsSql, dowsSql, dowGroupsSql } =
    collectMatchedSlotScope(rows, slot30m, dow, dowGroup);

  // Fetch station summaries (synced to first train dep/arr time), UID profiles, rollups, and segment stops
  const [originStation, destStation, uidProfilesRes, rollupRes, segmentStopsRes] =
    await Promise.all([
      getStationCrowdingSummary(fromCode, firstDepInstant, { isNowMode }),
      getStationCrowdingSummary(toCode, firstArrInstant, { isNowMode }),
      rids.length > 0
        ? db.execute(sql`
            SELECT uid, tiploc, avg_pct, coach_labels, coach_avg_pct
            FROM crowding_uid_profiles
            WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
              AND tiploc IN (${fromTiplocSql})
              AND dow_group IN (${dowGroupsSql})
          `)
        : Promise.resolve({ rows: [] }),
      rids.length > 0
        ? db.execute(sql`
            SELECT
              toc_code,
              dow,
              route_id,
              slot_30m,
              coach_count,
              SUM(sample_count)::int AS samples,
              SUM(sum_pct)::int AS sum_pct,
              coach_labels,
              coach_sum_pct,
              coach_sample_cnt
            FROM crowding_stop_rollups
            WHERE tiploc IN (${fromTiplocSql})
              AND dow IN (${dowsSql})
              AND slot_30m IN (${slotsSql})
            GROUP BY toc_code, dow, route_id, slot_30m, coach_count, coach_labels, coach_sum_pct, coach_sample_cnt
          `)
        : Promise.resolve({ rows: [] }),
      rids.length > 0
        ? db.execute(sql`
            SELECT rid, stop_seq, tiploc, COALESCE(scheduled_dep, scheduled_arr) AS sched_ts, loading_pct, typical_loading_pct
            FROM service_stops
            WHERE rid IN (${sql.join(rids.map((id) => sql`${id}`), sql`, `)})
            ORDER BY rid, stop_seq ASC
          `)
        : Promise.resolve({ rows: [] }),
    ]);

  const uidProfileMap = new Map<
    string,
    { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null }
  >();
  for (const r of uidProfilesRes.rows as Array<Record<string, unknown>>) {
    uidProfileMap.set(String(r.uid), {
      avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
      labels: parsePgTextArray(r.coach_labels),
      coachAvg: parsePgIntArray(r.coach_avg_pct),
    });
  }

  const rollupRows = rollupRes.rows as unknown as RollupSlotRow[];
  const matchedRouteSet = new Set(matchedRouteIds);
  const routeScopedRows =
    matchedRouteSet.size > 0
      ? rollupRows.filter(
          (r) => r.route_id != null && matchedRouteSet.has(Number(r.route_id)),
        )
      : [];
  const routeSlotMap = aggregateRollupSlotMap(routeScopedRows, preferredDow);
  const stationSlotMap = aggregateRollupSlotMap(rollupRows, preferredDow);
  const slotFallbackMap = new Map<string, RollupSlotProfile>(stationSlotMap);
  for (const [k, v] of routeSlotMap.entries()) {
    const stationVal = stationSlotMap.get(k);
    if (!v.coachAvg && stationVal?.coachAvg) {
      slotFallbackMap.set(k, {
        avgPct: v.avgPct,
        labels: stationVal.labels,
        coachAvg: stationVal.coachAvg,
      });
    } else {
      slotFallbackMap.set(k, v);
    }
  }

  const segStopsByRid = new Map<string, Array<Record<string, unknown>>>();
  for (const sr of segmentStopsRes.rows as Array<Record<string, unknown>>) {
    const id = String(sr.rid);
    const list = segStopsByRid.get(id) ?? [];
    list.push(sr);
    segStopsByRid.set(id, list);
  }

  let hasPerCarriageTelemetry = false;
  let hasTrainTelemetry = false;

  const services: CorridorServiceCrowding[] = rows.map((row) => {
    const rid = String(row.rid);
    const depSched = row.dep_scheduled
      ? new Date(String(row.dep_scheduled))
      : null;
    const tocCode = String(row.toc_code ?? "UNK");
    const depSlot = depSched ? getUkSlotInfo(depSched).slot30m : slot30m;
    const slotFallback = slotFallbackMap.get(`${tocCode}|${depSlot}`) ?? null;

    const fromSeq = Number(row.from_seq ?? 0);
    const toSeq = Number(row.to_seq ?? 999);
    const allStops = segStopsByRid.get(rid) ?? [];
    const segmentStops: SegmentStopCrowding[] = allStops
      .filter((s) => {
        const seq = Number(s.stop_seq);
        return seq >= fromSeq && seq <= toSeq;
      })
      .map((s) => {
        const seq = Number(s.stop_seq);
        const tpl = String(s.tiploc);
        return {
          tiploc: tpl,
          stationName: resolveStation(tpl).name,
          scheduledTime: s.sched_ts ? new Date(String(s.sched_ts)).toISOString() : null,
          loadingPct: s.loading_pct != null ? Number(s.loading_pct) : null,
          typicalPct:
            s.typical_loading_pct != null ? Number(s.typical_loading_pct) : null,
          isOrigin: seq === fromSeq,
          isDest: seq === toSeq,
        };
      });

    const entry = buildServiceCrowdingEntry({
      row,
      now,
      originName: fromResolved.name,
      uidProfile: uidProfileMap.get(String(row.uid)) ?? null,
      slotFallback,
      stationHasCrowding:
        originStation.livePct != null || originStation.typicalNowPct != null,
      segmentStops,
    });
    if (entry.coaches.length > 0) hasPerCarriageTelemetry = true;
    else if (entry.overallPct != null) hasTrainTelemetry = true;
    return entry;
  });

  const routeSlug = (routeRes.rows[0] as { slug?: string } | undefined)?.slug ?? null;

  return {
    from: {
      code: fromCode,
      tiploc: fromResolved.tiploc,
      name: fromResolved.name,
      crs: fromResolved.crs,
    },
    to: {
      code: toCode,
      tiploc: toResolved.tiploc,
      name: toResolved.name,
      crs: toResolved.crs,
    },
    date: effectiveDate,
    todayUk,
    atTime: effectiveAtTime,
    nowIso: now.toISOString(),
    corridorSlug: buildCorridorSlug(fromResolved.name, toResolved.name),
    routeSlug,
    originStation,
    destStation,
    services,
    hasPerCarriageTelemetry,
    hasTrainTelemetry,
  };
}

function buildServiceCrowdingEntry({
  row,
  now,
  originName,
  uidProfile,
  slotFallback,
  stationHasCrowding,
  segmentStops,
}: {
  row: Record<string, unknown>;
  now: Date;
  originName: string;
  uidProfile: { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null } | null;
  slotFallback: RollupSlotProfile | null;
  stationHasCrowding: boolean;
  segmentStops: SegmentStopCrowding[];
}): CorridorServiceCrowding {
  const rid = String(row.rid);
  const uid = String(row.uid);
  const tocCode = String(row.toc_code ?? "UNK");
  const op = resolveOperator(tocCode);
  const depSched = row.dep_scheduled
    ? new Date(String(row.dep_scheduled))
    : null;
  const depActual = row.dep_actual ? new Date(String(row.dep_actual)) : null;
  const arrSched = row.arr_scheduled
    ? new Date(String(row.arr_scheduled))
    : null;
  const arrActual = row.arr_actual ? new Date(String(row.arr_actual)) : null;
  const isCancelled = Boolean(
    row.run_cancelled || row.dep_cancelled || row.arr_cancelled,
  );

  const coachMeta = Array.isArray(row.coach_meta)
    ? (row.coach_meta as CoachMetaEntry[])
    : [];
  const metaByCoach = new Map<string, CoachMetaEntry>();
  for (const m of coachMeta) {
    if (m.coachNumber) metaByCoach.set(m.coachNumber.toUpperCase(), m);
  }

  const fromLabels = parsePgTextArray(row.from_coach_labels);
  const fromLoads = parsePgIntArray(row.from_coach_loadings);
  const runLiveCoaches = Array.isArray(row.live_loading_coaches)
    ? (row.live_loading_coaches as Array<{ coachNumber: string; loadingPct: number }>)
    : null;
  const liveUpdatedAt = row.live_loading_updated_at
    ? new Date(String(row.live_loading_updated_at))
    : null;
  const liveAgeMin =
    liveUpdatedAt != null
      ? Math.max(0, Math.round((now.getTime() - liveUpdatedAt.getTime()) / 60_000))
      : null;
  const isLiveFresh = liveAgeMin != null && liveAgeMin <= 30;

  const typicalLabels = uidProfile?.labels ?? slotFallback?.labels ?? null;
  const typicalCoaches = uidProfile?.coachAvg ?? slotFallback?.coachAvg ?? null;
  const typicalOverallPct =
    uidProfile?.avgPct ??
    slotFallback?.avgPct ??
    (row.from_typical_pct != null ? Number(row.from_typical_pct) : null) ??
    (row.run_typical_pct != null ? Number(row.run_typical_pct) : null);

  let crowdingTier: CrowdingTier = "formation_only";
  let overallPct: number | null = null;
  let weighedAtName: string | null = null;
  let weighedAtAgoMin: number | null = null;
  let coaches: CoachCrowdingPoint[] = [];

  if (fromLoads && fromLoads.length > 0 && !isCancelled) {
    crowdingTier = "live_coaches";
    coaches = fromLoads.map((pct, i) => {
      const label = fromLabels?.[i] ?? String(i + 1);
      const meta = metaByCoach.get(label.toUpperCase());
      return {
        coachNumber: label,
        loadingPct: pct,
        typicalPct: typicalCoaches?.[i] ?? null,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      row.from_loading_pct != null
        ? Number(row.from_loading_pct)
        : Math.round(fromLoads.reduce((a, b) => a + b, 0) / fromLoads.length);
    weighedAtName = originName;
  } else if (
    runLiveCoaches &&
    runLiveCoaches.length > 0 &&
    isLiveFresh &&
    !isCancelled
  ) {
    crowdingTier = "live_coaches";
    coaches = runLiveCoaches.map((c, i) => {
      const meta = metaByCoach.get(c.coachNumber.toUpperCase());
      return {
        coachNumber: c.coachNumber,
        loadingPct: c.loadingPct,
        typicalPct: typicalCoaches?.[i] ?? null,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      row.live_loading_pct != null
        ? Number(row.live_loading_pct)
        : Math.round(
            runLiveCoaches.reduce((a, c) => a + c.loadingPct, 0) /
              runLiveCoaches.length,
          );
    weighedAtName = row.live_loading_tiploc
      ? resolveStation(String(row.live_loading_tiploc)).name
      : null;
    weighedAtAgoMin = liveAgeMin;
  } else if (row.from_loading_pct != null && !isCancelled) {
    crowdingTier = "live_train";
    overallPct = Number(row.from_loading_pct);
    weighedAtName = originName;
  } else if (row.live_loading_pct != null && isLiveFresh && !isCancelled) {
    crowdingTier = "live_train";
    overallPct = Number(row.live_loading_pct);
    weighedAtName = row.live_loading_tiploc
      ? resolveStation(String(row.live_loading_tiploc)).name
      : null;
    weighedAtAgoMin = liveAgeMin;
  } else if (typicalCoaches && typicalCoaches.length > 0) {
    crowdingTier = "typical_coaches";
    coaches = typicalCoaches.map((pct, i) => {
      const label = typicalLabels?.[i] ?? String(i + 1);
      const meta = metaByCoach.get(label.toUpperCase());
      return {
        coachNumber: label,
        loadingPct: pct,
        typicalPct: pct,
        coachClass: meta?.coachClass ?? null,
        toiletType: meta?.toiletType ?? null,
        toiletStatus: meta?.toiletStatus ?? null,
      };
    });
    overallPct =
      typicalOverallPct ??
      Math.round(typicalCoaches.reduce((a, b) => a + b, 0) / typicalCoaches.length);
  } else if (typicalOverallPct != null) {
    crowdingTier = "typical_train";
    overallPct = typicalOverallPct;
  } else if (stationHasCrowding) {
    crowdingTier = "station_fallback";
  }

  const originTiploc = String(row.origin_tiploc ?? "");
  const destTiploc = String(row.dest_tiploc ?? "");
  const carriageCount =
    row.carriage_count != null
      ? Number(row.carriage_count)
      : coaches.length > 0
        ? coaches.length
        : null;

  return {
    rid,
    uid,
    headcode: row.headcode ? String(row.headcode) : null,
    serviceDate: String(row.service_date),
    tocCode,
    operatorName: op.name,
    operatorShortName: op.shortName,
    trainClass: row.train_class ? String(row.train_class) : null,
    carriageCount,
    totalSeats: row.total_seats != null ? Number(row.total_seats) : null,
    isShortFormed: false,
    usualCarriages: null,
    scheduledDeparture: depSched ? depSched.toISOString() : null,
    actualDeparture: depActual ? depActual.toISOString() : null,
    scheduledArrival: arrSched ? arrSched.toISOString() : null,
    actualArrival: arrActual ? arrActual.toISOString() : null,
    depPlatform: row.dep_platform ? String(row.dep_platform) : null,
    depDelayMin: row.delay_dep_min != null ? Number(row.delay_dep_min) : null,
    isCancelled,
    status: String(row.status ?? "scheduled"),
    trainOriginName: displayStationName(originTiploc, row.route_origin_name),
    trainDestName: displayStationName(destTiploc, row.route_dest_name),
    crowdingTier,
    overallPct,
    typicalOverallPct,
    weighedAtName,
    weighedAtAgoMin,
    coaches,
    segmentStops,
  };
}

export async function getStationLiveCrowding({
  stationQuery,
  date,
  atTime,
  limit = 16,
}: {
  stationQuery: string;
  date?: string | null;
  atTime?: string | null;
  limit?: number;
}): Promise<StationLiveCrowdingResult | null> {
  const stResolved = resolveStationFromQuery(stationQuery);
  if (!stResolved) return null;

  const code = stResolved.crs ?? stResolved.tiploc;
  const now = new Date();
  const todayUk = getTodayUkDateStr(now);
  const effectiveDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) ? date.trim() : todayUk;
  const effectiveAtTime =
    atTime && /^\d{2}:\d{2}$/.test(atTime.trim())
      ? atTime.trim()
      : effectiveDate === todayUk
        ? getUkNowHm(now)
        : "07:30";

  const cacheKey = `station:live:${code}:${effectiveDate}:${effectiveAtTime}:${limit}`;
  return cachedQuery(
    cacheKey,
    () =>
      loadStationLiveCrowding(
        stResolved,
        code,
        effectiveDate,
        todayUk,
        effectiveAtTime,
        limit,
        now,
      ),
    { ttlSec: 20, swrSec: 40 },
  );
}

async function loadStationLiveCrowding(
  stResolved: NonNullable<ReturnType<typeof resolveStationFromQuery>>,
  code: string,
  effectiveDate: string,
  todayUk: string,
  effectiveAtTime: string,
  limit: number,
  now: Date,
): Promise<StationLiveCrowdingResult> {
  const tiplocs = getTiplocsForStationCode(code);
  const tiplocSql = sql.join(
    tiplocs.map((t) => sql`${t}`),
    sql`, `,
  );
  const excludedTocs = sqlExcludedTocs();
  const targetInstant =
    parseDarwinTime(effectiveDate, effectiveAtTime) ?? now;
  const windowStart = new Date(targetInstant.getTime() - 5 * 60_000);
  const windowEnd = new Date(targetInstant.getTime() + 24 * 60 * 60_000);
  const prevDate = addCalendarDays(effectiveDate, -1);
  const nextDate = addCalendarDays(effectiveDate, 1);
  const { dow, dowGroup, slot30m } = getUkSlotInfo(targetInstant);

  const callsRes = await db.execute(sql`
      WITH matched AS (
        SELECT DISTINCT ON (sr.rid)
          sr.rid,
          sr.uid,
          sr.headcode,
          sr.service_date,
          sr.toc_code,
          sr.route_id,
          sr.origin_tiploc,
          sr.dest_tiploc,
          sr.train_class,
          sr.carriage_count,
          sr.total_seats,
          sr.coach_meta,
          sr.status,
          sr.is_cancelled AS run_cancelled,
          sr.live_loading_pct,
          sr.live_loading_coaches,
          sr.live_loading_tiploc,
          sr.live_loading_updated_at,
          sr.typical_loading_pct AS run_typical_pct,
          r.origin_name AS route_origin_name,
          r.dest_name AS route_dest_name,
          COALESCE(s1.scheduled_dep, s1.scheduled_arr) AS dep_scheduled,
          COALESCE(s1.actual_dep, s1.actual_arr) AS dep_actual,
          s1.platform AS dep_platform,
          s1.delay_dep_min,
          s1.is_cancelled AS dep_cancelled,
          s1.loading_pct AS from_loading_pct,
          s1.coach_labels AS from_coach_labels,
          s1.coach_loadings AS from_coach_loadings,
          s1.typical_loading_pct AS from_typical_pct,
          NULL::timestamptz AS arr_scheduled,
          NULL::timestamptz AS arr_actual,
          false AS arr_cancelled
        FROM service_stops s1
        INNER JOIN service_runs sr ON sr.rid = s1.rid
        LEFT JOIN routes r ON r.id = sr.route_id
        WHERE s1.tiploc IN (${tiplocSql})
          AND s1.service_date IN (${prevDate}, ${effectiveDate}, ${nextDate})
          AND s1.stop_type <> 'DT'
          AND sr.toc_code NOT IN (${excludedTocs})
        ORDER BY sr.rid, s1.stop_seq ASC
      )
      SELECT *
      FROM matched
      WHERE COALESCE(dep_actual, dep_scheduled) >= ${windowStart}
        AND COALESCE(dep_actual, dep_scheduled) < ${windowEnd}
      ORDER BY COALESCE(dep_scheduled, dep_actual) ASC NULLS LAST
      LIMIT ${limit}
    `);

  const rows = callsRes.rows as Array<Record<string, unknown>>;
  const isNowMode =
    effectiveDate === todayUk &&
    Math.abs(targetInstant.getTime() - now.getTime()) < 20 * 60_000;
  const firstDepInstant = rows[0]?.dep_scheduled
    ? new Date(String(rows[0].dep_scheduled))
    : targetInstant;
  const uids = Array.from(new Set(rows.map((r) => String(r.uid))));
  const { preferredDow, slotsSql, dowsSql, dowGroupsSql } =
    collectMatchedSlotScope(rows, slot30m, dow, dowGroup);

  const [stationCrowding, uidProfilesRes, rollupRes] = await Promise.all([
    getStationCrowdingSummary(code, firstDepInstant, { isNowMode }),
    rows.length > 0
      ? db.execute(sql`
          SELECT uid, tiploc, avg_pct, coach_labels, coach_avg_pct
          FROM crowding_uid_profiles
          WHERE uid IN (${sql.join(uids.map((u) => sql`${u}`), sql`, `)})
            AND tiploc IN (${tiplocSql})
            AND dow_group IN (${dowGroupsSql})
        `)
      : Promise.resolve({ rows: [] }),
    rows.length > 0
      ? db.execute(sql`
          SELECT
            toc_code,
            dow,
            route_id,
            slot_30m,
            coach_count,
            SUM(sample_count)::int AS samples,
            SUM(sum_pct)::int AS sum_pct,
            coach_labels,
            coach_sum_pct,
            coach_sample_cnt
          FROM crowding_stop_rollups
          WHERE tiploc IN (${tiplocSql})
            AND dow IN (${dowsSql})
            AND slot_30m IN (${slotsSql})
          GROUP BY toc_code, dow, route_id, slot_30m, coach_count, coach_labels, coach_sum_pct, coach_sample_cnt
        `)
      : Promise.resolve({ rows: [] }),
  ]);

  const uidProfileMap = new Map<
    string,
    { avgPct: number | null; labels: string[] | null; coachAvg: number[] | null }
  >();
  for (const r of uidProfilesRes.rows as Array<Record<string, unknown>>) {
    uidProfileMap.set(String(r.uid), {
      avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
      labels: parsePgTextArray(r.coach_labels),
      coachAvg: parsePgIntArray(r.coach_avg_pct),
    });
  }

  const rollupRows = rollupRes.rows as unknown as RollupSlotRow[];
  const stationSlotMap = aggregateRollupSlotMap(rollupRows, preferredDow);
  const rowsByRoute = new Map<number, RollupSlotRow[]>();
  for (const r of rollupRows) {
    if (r.route_id == null) continue;
    const ridNum = Number(r.route_id);
    const list = rowsByRoute.get(ridNum) ?? [];
    list.push(r);
    rowsByRoute.set(ridNum, list);
  }
  const routeSlotMaps = new Map<number, Map<string, RollupSlotProfile>>();
  for (const [ridNum, list] of rowsByRoute.entries()) {
    routeSlotMaps.set(ridNum, aggregateRollupSlotMap(list, preferredDow));
  }

  let hasPerCarriageTelemetry = false;
  let hasTrainTelemetry = false;

  const services: CorridorServiceCrowding[] = rows.map((row) => {
    const depSched = row.dep_scheduled
      ? new Date(String(row.dep_scheduled))
      : null;
    const tocCode = String(row.toc_code ?? "UNK");
    const depSlot = depSched ? getUkSlotInfo(depSched).slot30m : slot30m;
    const key = `${tocCode}|${depSlot}`;
    const routeIdNum = row.route_id != null ? Number(row.route_id) : null;
    const routeVal =
      routeIdNum != null ? routeSlotMaps.get(routeIdNum)?.get(key) ?? null : null;
    const stationVal = stationSlotMap.get(key) ?? null;
    const slotFallback =
      routeVal && !routeVal.coachAvg && stationVal?.coachAvg
        ? {
            avgPct: routeVal.avgPct,
            labels: stationVal.labels,
            coachAvg: stationVal.coachAvg,
          }
        : routeVal ?? stationVal;

    const entry = buildServiceCrowdingEntry({
      row,
      now,
      originName: stResolved.name,
      uidProfile: uidProfileMap.get(String(row.uid)) ?? null,
      slotFallback,
      stationHasCrowding:
        stationCrowding.livePct != null || stationCrowding.typicalNowPct != null,
      segmentStops: [],
    });
    if (entry.coaches.length > 0) hasPerCarriageTelemetry = true;
    else if (entry.overallPct != null) hasTrainTelemetry = true;
    return entry;
  });

  return {
    station: {
      code,
      tiploc: stResolved.tiploc,
      name: stResolved.name,
      crs: stResolved.crs,
    },
    date: effectiveDate,
    todayUk,
    atTime: effectiveAtTime,
    nowIso: now.toISOString(),
    stationCrowding,
    services,
    hasPerCarriageTelemetry,
    hasTrainTelemetry,
  };
}

function slot30mLabel(slot: number): string {
  const hh = Math.floor(slot / 2);
  const mm = slot % 2 === 0 ? "00" : "30";
  return `${String(hh).padStart(2, "0")}:${mm}`;
}

async function getCorridorRouteIds(
  fromCode: string,
  toCode: string,
): Promise<number[]> {
  return cachedQuery(
    `corridor:routes:${fromCode}:${toCode}`,
    async () => {
      const fromTiplocs = getTiplocsForStationCode(fromCode);
      const toTiplocs = getTiplocsForStationCode(toCode);
      const fromTiplocSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const toTiplocSql = sql.join(
        toTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );
      const cutoff14d = addCalendarDays(getTodayUkDateStr(), -14);

      const routeIdsRes = await db.execute(sql`
        SELECT route_id FROM (
          SELECT DISTINCT sr.route_id
          FROM service_stops s1
          INNER JOIN service_stops s2
            ON s2.rid = s1.rid
            AND s2.stop_seq > s1.stop_seq
            AND s2.service_date = s1.service_date
          INNER JOIN service_runs sr ON sr.rid = s1.rid
          WHERE s1.tiploc IN (${fromTiplocSql})
            AND s2.tiploc IN (${toTiplocSql})
            AND s1.service_date >= ${cutoff14d}
            AND s2.service_date >= ${cutoff14d}
            AND sr.route_id IS NOT NULL
          UNION
          SELECT id AS route_id
          FROM routes
          WHERE origin_tiploc IN (${fromTiplocSql})
            AND dest_tiploc IN (${toTiplocSql})
        ) q
        LIMIT 120
      `);
      return (routeIdsRes.rows as Array<{ route_id: number }>).map((r) =>
        Number(r.route_id),
      );
    },
    { ttlSec: 3600, swrSec: 7200 },
  );
}

export async function getCorridorCrowdingHistory({
  fromQuery,
  toQuery,
  dow = "all",
  timeBand = "all",
  month = "all",
}: {
  fromQuery: string;
  toQuery: string;
  dow?: string;
  timeBand?: string;
  month?: string;
}): Promise<CorridorHistoryResult | null> {
  const fromResolved = resolveStationFromQuery(fromQuery);
  const toResolved = resolveStationFromQuery(toQuery);
  if (!fromResolved || !toResolved) return null;

  const fromCode = fromResolved.crs ?? fromResolved.tiploc;
  const toCode = toResolved.crs ?? toResolved.tiploc;

  return cachedQuery(
    `corridor:history:${fromCode}:${toCode}:${dow}:${timeBand}:${month}`,
    async () => {
      const fromTiplocs = getTiplocsForStationCode(fromCode);
      const fromTiplocSql = sql.join(
        fromTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );

      const [routeIds, originStation, destStation] = await Promise.all([
        getCorridorRouteIds(fromCode, toCode),
        getStationCrowdingSummary(fromCode),
        getStationCrowdingSummary(toCode),
      ]);

  if (routeIds.length === 0) {
    return {
      from: { code: fromCode, name: fromResolved.name, crs: fromResolved.crs },
      to: { code: toCode, name: toResolved.name, crs: toResolved.crs },
      filters: { dow, timeBand, month },
      availableMonths: [],
      totalSamples: 0,
      overallAvgPct: null,
      shortFormRatePct: null,
      carriages: [],
      byTimeOfDay: [],
      byDayOfWeek: [],
      byMonth: [],
      originStation,
      destStation,
    };
  }

  const routeIdSql = sql.join(
    routeIds.map((id) => sql`${id}`),
    sql`, `,
  );

  const rollupRes = await db.execute(sql`
    SELECT
      year_month,
      dow,
      slot_30m,
      coach_count,
      sample_count,
      sum_pct,
      high_count,
      short_form_count,
      coach_labels,
      coach_sum_pct,
      coach_sample_cnt,
      coach_high_cnt
    FROM crowding_stop_rollups
    WHERE route_id IN (${routeIdSql})
      AND tiploc IN (${fromTiplocSql})
  `);

  const allRows = rollupRes.rows as Array<Record<string, unknown>>;
  const availableMonths = Array.from(
    new Set(allRows.map((r) => String(r.year_month))),
  ).sort((a, b) => b.localeCompare(a));

  const matchesDow = (d: number) => {
    if (dow === "all") return true;
    if (dow === "weekday") return d >= 0 && d <= 4;
    if (dow === "weekend") return d === 5 || d === 6;
    const parsed = Number.parseInt(dow, 10);
    return Number.isFinite(parsed) ? d === parsed : true;
  };

  const matchesTime = (slot: number) => {
    if (timeBand === "all") return true;
    if (timeBand === "am_peak") return slot >= 14 && slot <= 19; // 07:00 - 09:59
    if (timeBand === "midday") return slot >= 20 && slot <= 31; // 10:00 - 15:59
    if (timeBand === "pm_peak") return slot >= 32 && slot <= 37; // 16:00 - 18:59
    if (timeBand === "evening") return slot >= 38; // 19:00+
    const parsedSlot = Number.parseInt(timeBand, 10);
    return Number.isFinite(parsedSlot) ? slot === parsedSlot : true;
  };

  const matchesMonth = (ym: string) =>
    month === "all" || (month.length === 4 ? ym.startsWith(`${month}-`) : ym === month);
  const matchesMonthOverview = (ym: string) =>
    month.length === 4 ? ym.startsWith(`${month}-`) : true;

  let totalSamples = 0;
  let totalSumPct = 0;
  let totalShortForm = 0;

  // Pick dominant coach_count for clean per-carriage aggregation
  const countFreq = new Map<number, number>();
  for (const r of allRows) {
    const ym = String(r.year_month);
    const d = Number(r.dow);
    const s = Number(r.slot_30m);
    if (!matchesDow(d) || !matchesTime(s) || !matchesMonth(ym)) continue;
    const cc = Number(r.coach_count ?? 0);
    if (cc > 0) {
      countFreq.set(cc, (countFreq.get(cc) ?? 0) + Number(r.sample_count ?? 0));
    }
  }
  const dominantCoachCount =
    Array.from(countFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;

  let coachLabels: string[] | null = null;
  const coachSums = new Array<number>(dominantCoachCount).fill(0);
  const coachCnts = new Array<number>(dominantCoachCount).fill(0);
  const coachHighs = new Array<number>(dominantCoachCount).fill(0);

  type CoachBucket = {
    samples: number;
    sumPct: number;
    labels: string[] | null;
    cSums: number[];
    cCnts: number[];
  };
  const makeCoachBucket = (): CoachBucket => ({
    samples: 0,
    sumPct: 0,
    labels: null,
    cSums: new Array(dominantCoachCount).fill(0),
    cCnts: new Array(dominantCoachCount).fill(0),
  });
  const addRowToCoachBucket = (
    bucket: CoachBucket,
    r: Record<string, unknown>,
    samples: number,
    sumPct: number,
  ) => {
    bucket.samples += samples;
    bucket.sumPct += sumPct;
    const labels = parsePgTextArray(r.coach_labels);
    const cSumArr = parsePgIntArray(r.coach_sum_pct);
    const cCntArr = parsePgIntArray(r.coach_sample_cnt);
    if (
      Number(r.coach_count) === dominantCoachCount &&
      cSumArr &&
      cCntArr &&
      cSumArr.length === dominantCoachCount
    ) {
      if (!bucket.labels && labels && labels.length === dominantCoachCount) {
        bucket.labels = labels;
      }
      for (let i = 0; i < dominantCoachCount; i++) {
        bucket.cSums[i] += cSumArr[i];
        bucket.cCnts[i] += cCntArr[i];
      }
    }
  };

  const timeBuckets = new Map<number, CoachBucket>();
  const dowBuckets = new Map<number, CoachBucket>();
  const monthBuckets = new Map<string, CoachBucket>();

  for (const r of allRows) {
    const ym = String(r.year_month);
    const d = Number(r.dow);
    const s = Number(r.slot_30m);
    const samples = Number(r.sample_count ?? 0);
    const sumPct = Number(r.sum_pct ?? 0);
    if (samples <= 0) continue;

    // Month series (respects dow, timeBand & optional year filter)
    if (matchesDow(d) && matchesTime(s) && matchesMonthOverview(ym)) {
      const mb = monthBuckets.get(ym) ?? makeCoachBucket();
      addRowToCoachBucket(mb, r, samples, sumPct);
      monthBuckets.set(ym, mb);
    }

    // DoW series (respects month & timeBand)
    if (matchesMonth(ym) && matchesTime(s)) {
      const dbkt = dowBuckets.get(d) ?? makeCoachBucket();
      addRowToCoachBucket(dbkt, r, samples, sumPct);
      dowBuckets.set(d, dbkt);
    }

    // Time-of-day series (respects month & dow)
    if (matchesMonth(ym) && matchesDow(d)) {
      const tb = timeBuckets.get(s) ?? makeCoachBucket();
      addRowToCoachBucket(tb, r, samples, sumPct);
      timeBuckets.set(s, tb);
    }

    // Full filtered carriage summary
    if (!matchesDow(d) || !matchesTime(s) || !matchesMonth(ym)) continue;
    totalSamples += samples;
    totalSumPct += sumPct;
    totalShortForm += Number(r.short_form_count ?? 0);

    if (Number(r.coach_count) === dominantCoachCount && dominantCoachCount > 0) {
      const labels = parsePgTextArray(r.coach_labels);
      const cSumArr = parsePgIntArray(r.coach_sum_pct);
      const cCntArr = parsePgIntArray(r.coach_sample_cnt);
      const cHighArr = parsePgIntArray(r.coach_high_cnt);
      if (!coachLabels && labels && labels.length === dominantCoachCount) {
        coachLabels = labels;
      }
      if (cSumArr && cCntArr && cSumArr.length === dominantCoachCount) {
        for (let i = 0; i < dominantCoachCount; i++) {
          coachSums[i] += cSumArr[i];
          coachCnts[i] += cCntArr[i];
          coachHighs[i] += cHighArr?.[i] ?? 0;
        }
      }
    }
  }

  const carriages =
    dominantCoachCount > 0 && coachCnts.some((c) => c > 0)
      ? Array.from({ length: dominantCoachCount }, (_, i) => ({
          coachNumber: coachLabels?.[i] ?? String(i + 1),
          avgPct: coachCnts[i] > 0 ? Math.round(coachSums[i] / coachCnts[i]) : 0,
          busyRatePct:
            coachCnts[i] > 0
              ? Math.round((coachHighs[i] / coachCnts[i]) * 100)
              : 0,
          sampleCount: coachCnts[i],
        }))
      : [];

  const byTimeOfDay = Array.from(timeBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([slot]) => slot >= 10) // 05:00+
    .map(([slot, b]) => {
      const hasCoaches = b.cCnts.some((c) => c > 0);
      const coaches = hasCoaches
        ? b.cSums.map((sum, idx) => ({
            coachNumber: b.labels?.[idx] ?? coachLabels?.[idx] ?? String(idx + 1),
            avgPct: b.cCnts[idx] > 0 ? Math.round(sum / b.cCnts[idx]) : 0,
          }))
        : [];
      const coachAvgs = b.cCnts
        .map((c, idx) => (c > 0 ? Math.round(b.cSums[idx] / c) : null))
        .filter((v): v is number => v != null);
      return {
        slot30m: slot,
        label: slot30mLabel(slot),
        avgPct: Math.round(b.sumPct / b.samples),
        busiestCoachPct: coachAvgs.length > 0 ? Math.max(...coachAvgs) : null,
        quietestCoachPct: coachAvgs.length > 0 ? Math.min(...coachAvgs) : null,
        sampleCount: b.samples,
        coaches,
      };
    });

  const buildBucketCoaches = (b: CoachBucket | undefined) => {
    if (!b || !b.cCnts.some((c) => c > 0)) return [];
    return b.cSums.map((sum, idx) => ({
      coachNumber: b.labels?.[idx] ?? coachLabels?.[idx] ?? String(idx + 1),
      avgPct: b.cCnts[idx] > 0 ? Math.round(sum / b.cCnts[idx]) : 0,
    }));
  };

  const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const byDayOfWeek = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const b = dowBuckets.get(d);
    return {
      dow: d,
      label: dowLabels[d],
      avgPct: b && b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      sampleCount: b?.samples ?? 0,
      coaches: buildBucketCoaches(b),
    };
  });

  const byMonth = Array.from(monthBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, b]) => ({
      yearMonth: ym,
      label: ym,
      avgPct: b.samples > 0 ? Math.round(b.sumPct / b.samples) : 0,
      sampleCount: b.samples,
      coaches: buildBucketCoaches(b),
    }));

  return {
    from: { code: fromCode, name: fromResolved.name, crs: fromResolved.crs },
    to: { code: toCode, name: toResolved.name, crs: toResolved.crs },
    filters: { dow, timeBand, month },
    availableMonths,
    totalSamples,
    overallAvgPct:
      totalSamples > 0 ? Math.round(totalSumPct / totalSamples) : null,
    shortFormRatePct:
      totalSamples > 0 ? Math.round((totalShortForm / totalSamples) * 100) : null,
    carriages,
    byTimeOfDay,
    byDayOfWeek,
    byMonth,
    originStation,
    destStation,
  };
    },
    { ttlSec: 300, swrSec: 600 },
  );
}

const DAY_KEY_TO_DOWS: Record<string, number[]> = {
  mon: [0],
  tue: [1],
  wed: [2],
  thu: [3],
  fri: [4],
  sat: [5],
  sun: [6],
  twt: [1, 2, 3],
  weekday: [0, 1, 2, 3, 4],
};

function matchesStationDowFilter(d: number, dowFilter: string): boolean {
  if (dowFilter === "all") return true;
  if (dowFilter === "weekday") return d >= 0 && d <= 4;
  if (dowFilter === "weekend") return d === 5 || d === 6;
  const parsed = Number.parseInt(dowFilter, 10);
  return Number.isFinite(parsed) ? d === parsed : true;
}

function matchesSlot15mTimeBand(s15: number, timeBand: string): boolean {
  if (timeBand === "all") return true;
  if (timeBand === "am_peak") return s15 >= 28 && s15 <= 39; // 07:00 - 09:59
  if (timeBand === "midday") return s15 >= 40 && s15 <= 63; // 10:00 - 15:59
  if (timeBand === "pm_peak") return s15 >= 64 && s15 <= 75; // 16:00 - 18:59
  if (timeBand === "evening") return s15 >= 76; // 19:00+
  return true;
}

export async function getStationCrowdingDetail({
  stationQuery,
  dow = "all",
  timeBand = "all",
  month = "all",
}: {
  stationQuery: string;
  dow?: string;
  timeBand?: string;
  month?: string;
}): Promise<StationCrowdingDetailResult | null> {
  const st = resolveStationFromQuery(stationQuery);
  if (!st) return null;

  const code = st.crs ?? st.tiploc;
  return cachedQuery(
    `station:detail:${code}:${dow}:${timeBand}:${month}`,
    async () => {
      const tiplocs = getTiplocsForStationCode(code);
      const tflMap = resolveTflMapping(code) ?? resolveTflMapping(st.tiploc);
      const allTiplocs = Array.from(
        new Set([...tiplocs, ...(tflMap?.tiplocs ?? [])]),
      );
      const tplSql = sql.join(
        allTiplocs.map((t) => sql`${t}`),
        sql`, `,
      );

      const [liveRes, profRes] = await Promise.all([
        db.execute(sql`
          SELECT percentage_of_baseline, time_local, updated_at
          FROM station_live_crowding
          WHERE tiploc IN (${tplSql})
          ORDER BY updated_at DESC
          LIMIT 1
        `),
        db.execute(sql`
          SELECT source, period_key, dow_group, slot_15m, sample_count, avg_crowding_pct
          FROM station_crowding_profiles
          WHERE tiploc IN (${tplSql})
            AND avg_crowding_pct IS NOT NULL
        `),
      ]);

      const realNow = new Date();
      const liveRow = liveRes.rows[0] as Record<string, unknown> | undefined;
      const liveUpdatedAt = liveRow?.updated_at
        ? new Date(String(liveRow.updated_at))
        : null;
      const isFreshLive =
        liveUpdatedAt != null &&
        realNow.getTime() - liveUpdatedAt.getTime() < 25 * 60_000;

      const allRows = profRes.rows as Array<Record<string, unknown>>;
      const sourcesPresent = new Set<string>(allRows.map((r) => String(r.source)));

      // Monthly curve & available months come from monthly-granular sources
      const monthSource = sourcesPresent.has("rdm_rollups")
        ? "rdm_rollups"
        : sourcesPresent.has("darwin_stops")
          ? "darwin_stops"
          : null;

      const availableMonths = monthSource
        ? Array.from(
            new Set(
              allRows
                .filter(
                  (r) =>
                    String(r.source) === monthSource &&
                    /^\d{4}-\d{2}$/.test(String(r.period_key)),
                )
                .map((r) => String(r.period_key)),
            ),
          ).sort((a, b) => b.localeCompare(a))
        : [];

      const activeCurveSource =
        month !== "all" && monthSource
          ? monthSource
          : sourcesPresent.has("tfl_numbat")
            ? "tfl_numbat"
            : sourcesPresent.has("tfl_baseline")
              ? "tfl_baseline"
              : sourcesPresent.has("rdm_rollups")
                ? "rdm_rollups"
                : sourcesPresent.has("darwin_stops")
                  ? "darwin_stops"
                  : null;

      const stepMinutes: 15 | 30 | 60 =
        activeCurveSource === "rdm_rollups" ? 30 : 15;

      const timeBuckets = new Map<number, { weightedSum: number; weight: number }>();
      const dowBuckets = new Map<number, { weightedSum: number; weight: number }>();
      const monthBuckets = new Map<string, { weightedSum: number; weight: number }>();
      let overallWeighted = 0;
      let overallWeight = 0;

      for (const r of allRows) {
        const src = String(r.source);
        const pk = String(r.period_key);
        const dg = String(r.dow_group).toLowerCase();
        const s15 = Number(r.slot_15m);
        const pct = Number(r.avg_crowding_pct);
        const weight = Math.max(1, Number(r.sample_count ?? 1));
        const dows = DAY_KEY_TO_DOWS[dg];
        if (!dows || !Number.isFinite(pct) || s15 < 20 || s15 > 95) continue;

        // Month breakdown (from monthSource, respects dow, timeBand & optional year filter)
        if (
          src === monthSource &&
          /^\d{4}-\d{2}$/.test(pk) &&
          (month.length === 4 ? pk.startsWith(`${month}-`) : true)
        ) {
          if (
            matchesSlot15mTimeBand(s15, timeBand) &&
            dows.some((d) => matchesStationDowFilter(d, dow))
          ) {
            const mb = monthBuckets.get(pk) ?? { weightedSum: 0, weight: 0 };
            mb.weightedSum += pct * weight;
            mb.weight += weight;
            monthBuckets.set(pk, mb);
          }
        }

        if (src !== activeCurveSource) continue;
        if (
          month !== "all" &&
          (month.length === 4 ? !pk.startsWith(`${month}-`) : pk !== month)
        ) {
          continue;
        }

        // Day-of-week breakdown (respects month & timeBand)
        if (matchesSlot15mTimeBand(s15, timeBand)) {
          for (const d of dows) {
            const dbkt = dowBuckets.get(d) ?? { weightedSum: 0, weight: 0 };
            dbkt.weightedSum += pct * weight;
            dbkt.weight += weight;
            dowBuckets.set(d, dbkt);
          }
        }

        // Time-of-day breakdown (respects month & dow filter; expand matching days cleanly)
        const matchingDowsCount = dows.filter((d) =>
          matchesStationDowFilter(d, dow),
        ).length;
        if (matchingDowsCount > 0) {
          const effWeight = weight * matchingDowsCount;
          const tb = timeBuckets.get(s15) ?? { weightedSum: 0, weight: 0 };
          tb.weightedSum += pct * effWeight;
          tb.weight += effWeight;
          timeBuckets.set(s15, tb);

          if (matchesSlot15mTimeBand(s15, timeBand)) {
            overallWeighted += pct * effWeight;
            overallWeight += effWeight;
          }
        }
      }

      const byTimeOfDay = Array.from(timeBuckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([s15, b]) => {
          const minuteOfDay = s15 * 15;
          return {
            slot: s15,
            minuteOfDay,
            label: `${String(Math.floor(minuteOfDay / 60)).padStart(2, "0")}:${String(minuteOfDay % 60).padStart(2, "0")}`,
            avgPct: b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
            sampleCount: b.weight,
          };
        });

      const dowLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const byDayOfWeek = [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const b = dowBuckets.get(d);
        return {
          dow: d,
          label: dowLabels[d],
          avgPct: b && b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
          sampleCount: b?.weight ?? 0,
        };
      });

      const byMonth = Array.from(monthBuckets.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([ym, b]) => ({
          yearMonth: ym,
          label: ym,
          avgPct: b.weight > 0 ? Math.round(b.weightedSum / b.weight) : 0,
          sampleCount: b.weight,
        }));

      return {
        station: { code, name: st.name, crs: st.crs },
        filters: { dow, timeBand, month },
        livePct:
          isFreshLive && liveRow?.percentage_of_baseline != null
            ? Number(liveRow.percentage_of_baseline)
            : null,
        liveUpdatedLabel:
          isFreshLive && liveRow?.time_local
            ? String(liveRow.time_local).slice(11, 16)
            : null,
        source: activeCurveSource as StationCrowdingDetailResult["source"],
        stepMinutes,
        availableMonths,
        overallAvgPct:
          overallWeight > 0 ? Math.round(overallWeighted / overallWeight) : null,
        byTimeOfDay,
        byDayOfWeek,
        byMonth,
      };
    },
    { ttlSec: 300, swrSec: 600 },
  );
}

export async function getCrowdingHubData(): Promise<{
  activePerCarriageTrains: Array<{
    rid: string;
    tocCode: string;
    operatorShortName: string;
    originName: string;
    destName: string;
    liveLoadingPct: number;
    coachCount: number;
    coaches: CoachCrowdingPoint[];
    weighedAtName: string | null;
  }>;
  operatorStats: Array<{
    tocCode: string;
    name: string;
    tier: "Per-carriage" | "Whole-train" | "Formation only";
    runs7d: number;
    stopsWithLoading7d: number;
    avgPct: number | null;
  }>;
}> {
  return cachedQuery(
    "crowding:hub:v1",
    async () => {
      const [activeRes, opRes] = await Promise.all([
        db.execute(sql`
          SELECT
            sr.rid,
            sr.toc_code,
            sr.origin_tiploc,
            sr.dest_tiploc,
            sr.live_loading_pct,
            sr.live_loading_coaches,
            sr.live_loading_tiploc,
            sr.carriage_count
          FROM service_runs sr
          WHERE sr.live_loading_coaches IS NOT NULL
            AND sr.status = 'running'
            AND sr.live_loading_updated_at >= NOW() - INTERVAL '20 minutes'
          ORDER BY sr.live_loading_updated_at DESC
          LIMIT 8
        `),
        db.execute(sql`
          SELECT
            c.toc_code,
            SUM(c.sample_count)::bigint AS stops_with_load,
            COALESCE(SUM(c.sample_count) FILTER (WHERE c.coach_sum_pct IS NOT NULL), 0)::bigint AS coach_samples,
            ROUND(SUM(c.sum_pct)::numeric / NULLIF(SUM(c.sample_count), 0))::int AS avg_pct
          FROM crowding_stop_rollups c
          WHERE c.sample_count > 0
          GROUP BY c.toc_code
          ORDER BY coach_samples DESC, stops_with_load DESC
        `),
      ]);

      const activePerCarriageTrains = (
        activeRes.rows as Array<Record<string, unknown>>
      ).map((r) => {
        const toc = String(r.toc_code);
        const coachesRaw = Array.isArray(r.live_loading_coaches)
          ? (r.live_loading_coaches as Array<{ coachNumber: string; loadingPct: number }>)
          : [];
        return {
          rid: String(r.rid),
          tocCode: toc,
          operatorShortName: resolveOperator(toc).shortName,
          originName: resolveStation(String(r.origin_tiploc)).name,
          destName: resolveStation(String(r.dest_tiploc)).name,
          liveLoadingPct: Number(r.live_loading_pct ?? 0),
          coachCount: coachesRaw.length || Number(r.carriage_count ?? 0),
          coaches: coachesRaw.map((c) => ({
            coachNumber: c.coachNumber,
            loadingPct: c.loadingPct,
          })),
          weighedAtName: r.live_loading_tiploc
            ? resolveStation(String(r.live_loading_tiploc)).name
            : null,
        };
      });

      const operatorStats = (
        opRes.rows as Array<Record<string, unknown>>
      )
        .filter((r) => !isExcludedToc(String(r.toc_code)))
        .map((r) => {
          const toc = String(r.toc_code);
          const coachSamples = Number(r.coach_samples ?? 0);
          return {
            tocCode: toc,
            name: resolveOperator(toc).name,
            tier: (coachSamples > 0 || toc === "XR" || toc === "SE"
              ? "Per-carriage"
              : "Whole-train") as "Per-carriage" | "Whole-train" | "Formation only",
            runs7d: 0,
            stopsWithLoading7d: Number(r.stops_with_load ?? 0),
            avgPct: r.avg_pct != null ? Number(r.avg_pct) : null,
          };
        });

      return { activePerCarriageTrains, operatorStats };
    },
    { ttlSec: 30, swrSec: 60 },
  );
}
