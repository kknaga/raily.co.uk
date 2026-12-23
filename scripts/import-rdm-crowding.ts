import "dotenv/config";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Storage, type File } from "@google-cloud/storage";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import { crowdingStopRollups } from "@/db/schema";
import { addCalendarDays, canonicalizeTocCode } from "@/lib/rail/operators";
import { resolveStation, resolveStationFromQuery } from "@/lib/rail/stations";

type SourceKind = "nt" | "se-ga" | "xc" | "gtr" | "sw";

const BLOCKED_FILE_RE =
  /(TFCP|Train Formation and Capacity|formation_and_loading_data|PPTimetable|CIF_ALL)/i;

const DOW_MAP: Record<string, number> = {
  mon: 0,
  monday: 0,
  tue: 1,
  tuesday: 1,
  wed: 2,
  wednesday: 2,
  thu: 3,
  thursday: 3,
  fri: 4,
  friday: 4,
  sat: 5,
  saturday: 5,
  sun: 6,
  sunday: 6,
};

// Total (seated + standing) capacities & car counts per unit for older SE / LE datasets
// that provide formation unit codes without explicit capacity columns.
const UNIT_CAPACITY: Record<string, { cap: number; cars: number }> = {
  "720/5": { cap: 880, cars: 5 },
  "720/1": { cap: 880, cars: 5 },
  "745/0": { cap: 1050, cars: 12 },
  "745/1": { cap: 1020, cars: 12 },
  "755/3": { cap: 290, cars: 3 },
  "755/4": { cap: 385, cars: 4 },
  "379/0": { cap: 380, cars: 4 },
  "707/0": { cap: 715, cars: 5 },
  "465/0": { cap: 530, cars: 4 },
  "465/1": { cap: 530, cars: 4 },
  "465/2": { cap: 530, cars: 4 },
  "465/9": { cap: 510, cars: 4 },
  "466/0": { cap: 265, cars: 2 },
  "375/3": { cap: 280, cars: 3 },
  "375/6": { cap: 376, cars: 4 },
  "375/7": { cap: 376, cars: 4 },
  "375/8": { cap: 376, cars: 4 },
  "375/9": { cap: 376, cars: 4 },
  "376/0": { cap: 690, cars: 5 },
  "377/1": { cap: 376, cars: 4 },
  "377/2": { cap: 376, cars: 4 },
  "377/3": { cap: 280, cars: 3 },
  "377/4": { cap: 376, cars: 4 },
  "377/5": { cap: 376, cars: 4 },
  "395/0": { cap: 508, cars: 6 },
};

const SE_CLASS_CARS: Array<[RegExp, number]> = [
  [/375\/3/, 3],
  [/375/, 4],
  [/376/, 5],
  [/377\/3/, 3],
  [/377/, 4],
  [/395/, 6],
  [/465/, 4],
  [/466/, 2],
  [/707/, 5],
];

interface RollupAccum {
  yearMonth: string;
  dow: number;
  slot30m: number;
  routeId: number;
  tiploc: string;
  tocCode: string;
  coachCount: number;
  sampleCount: number;
  sumPct: number;
  highCount: number;
  veryHighCount: number;
}

interface RouteAndStopLookups {
  routeByTiplocPair: Map<string, number>;
  routeByTocCrsPair: Map<string, number>;
  routeByCrsPair: Map<string, number>;
  routeByTocHeadcode: Map<string, number>;
  stopOffsetByTocHcCrs: Map<string, number>;
  stopOffsetByRouteCrs: Map<string, number>;
  tiplocByRouteCrs: Map<string, string>;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function normalizeDateStr(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

function midpointYearMonth(startRaw: string, endRaw: string): string | null {
  const start = normalizeDateStr(startRaw);
  const end = normalizeDateStr(endRaw);
  if (!start) return null;
  if (!end) return addCalendarDays(start, 14).slice(0, 7);
  const sMs = Date.parse(`${start}T12:00:00Z`);
  const eMs = Date.parse(`${end}T12:00:00Z`);
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) return start.slice(0, 7);
  const mid = new Date(Math.round((sMs + eMs) / 2));
  return mid.toISOString().slice(0, 7);
}

function parseHhmmToMinutes(raw: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 29 || mm < 0 || mm > 59) return null;
  return (hh % 24) * 60 + mm;
}

function parseDow(raw: string): number | null {
  const key = raw.trim().toLowerCase();
  if (key in DOW_MAP) return DOW_MAP[key];
  const short = key.slice(0, 3);
  return short in DOW_MAP ? DOW_MAP[short] : null;
}

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function parseSePlannedFormationCars(raw: string): number {
  if (!raw.trim()) return 0;
  const tokens = raw
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return 0;
  let total = 0;
  for (const tok of tokens) {
    let matched = 0;
    for (const [re, cars] of SE_CLASS_CARS) {
      if (re.test(tok)) {
        matched = cars;
        break;
      }
    }
    if (matched === 0) return 0;
    total += matched;
  }
  return total > 0 && total <= 16 ? total : 0;
}

function parseOldFormationCapAndCars(raw: string): { cap: number; cars: number } | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "[]") return null;
  const unitMatches = trimmed.match(/\d{3}\/\d/g);
  if (!unitMatches || unitMatches.length === 0) return null;
  let totalCap = 0;
  let totalCars = 0;
  for (const unit of unitMatches) {
    const exact = UNIT_CAPACITY[unit];
    if (exact) {
      totalCap += exact.cap;
      totalCars += exact.cars;
      continue;
    }
    const prefix = unit.slice(0, 3);
    const fallbackKey = Object.keys(UNIT_CAPACITY).find((k) =>
      k.startsWith(`${prefix}/`),
    );
    if (!fallbackKey) return null;
    totalCap += UNIT_CAPACITY[fallbackKey].cap;
    totalCars += UNIT_CAPACITY[fallbackKey].cars;
  }
  return totalCap > 0 ? { cap: totalCap, cars: totalCars } : null;
}

function addToRollup(
  rollups: Map<string, RollupAccum>,
  yearMonth: string,
  dow: number,
  slot30m: number,
  routeId: number,
  tiploc: string,
  tocCode: string,
  coachCount: number,
  pct: number,
  sampleCount: number,
) {
  const key = `${yearMonth}|${dow}|${slot30m}|${routeId}|${tiploc}|${tocCode}|${coachCount}`;
  let b = rollups.get(key);
  if (!b) {
    b = {
      yearMonth,
      dow,
      slot30m,
      routeId,
      tiploc,
      tocCode,
      coachCount,
      sampleCount: 0,
      sumPct: 0,
      highCount: 0,
      veryHighCount: 0,
    };
    rollups.set(key, b);
  }
  b.sampleCount += sampleCount;
  b.sumPct += pct * sampleCount;
  if (pct >= 70) b.highCount += sampleCount;
  if (pct >= 85) b.veryHighCount += sampleCount;
}

async function flushRollupBuckets(buckets: RollupAccum[]): Promise<void> {
  if (buckets.length === 0) return;
  const rowsToUpsert = buckets.map((b) => ({
    yearMonth: b.yearMonth,
    dow: b.dow,
    slot30m: b.slot30m,
    routeId: b.routeId,
    tiploc: b.tiploc,
    tocCode: b.tocCode,
    coachCount: b.coachCount,
    sampleCount: b.sampleCount,
    sumPct: b.sumPct,
    highCount: b.highCount,
    veryHighCount: b.veryHighCount,
    shortFormCount: 0,
    coachLabels: null,
    coachSumPct: null,
    coachSampleCnt: null,
    coachHighCnt: null,
    updatedAt: new Date(),
  }));

  for (let i = 0; i < rowsToUpsert.length; i += 250) {
    const chunk = rowsToUpsert.slice(i, i + 250);
    await db
      .insert(crowdingStopRollups)
      .values(chunk)
      .onConflictDoUpdate({
        target: [
          crowdingStopRollups.yearMonth,
          crowdingStopRollups.dow,
          crowdingStopRollups.slot30m,
          crowdingStopRollups.routeId,
          crowdingStopRollups.tiploc,
          crowdingStopRollups.tocCode,
          crowdingStopRollups.coachCount,
        ],
        set: {
          sampleCount: sql`excluded.sample_count`,
          sumPct: sql`excluded.sum_pct`,
          highCount: sql`excluded.high_count`,
          veryHighCount: sql`excluded.very_high_count`,
          updatedAt: new Date(),
        },
      });
  }
}

async function flushCompletedMonths(
  rollups: Map<string, RollupAccum>,
  cutoffYm: string | null,
): Promise<number> {
  const toFlush: RollupAccum[] = [];
  for (const [key, b] of rollups.entries()) {
    if (!cutoffYm || b.yearMonth < cutoffYm) {
      toFlush.push(b);
      rollups.delete(key);
    }
  }
  if (toFlush.length > 0) {
    await flushRollupBuckets(toFlush);
  }
  return toFlush.length;
}

async function loadRouteAndStopLookups(): Promise<RouteAndStopLookups> {
  const [routesRes, runsRes, hcRes, offsetRes] = await Promise.all([
    db.execute(sql`
      SELECT id, origin_tiploc, dest_tiploc, origin_crs, dest_crs
      FROM routes
      ORDER BY id ASC
    `),
    db.execute(sql`
      SELECT sr.toc_code, sr.origin_tiploc, sr.dest_tiploc, sr.route_id, COUNT(*)::int AS cnt
      FROM service_runs sr
      WHERE sr.route_id IS NOT NULL
        AND sr.toc_code IN ('NT', 'SE', 'LE', 'XC', 'TL', 'SN', 'GN', 'GX', 'SW')
      GROUP BY sr.toc_code, sr.origin_tiploc, sr.dest_tiploc, sr.route_id
      ORDER BY cnt DESC
    `),
    db.execute(sql`
      SELECT sr.toc_code, UPPER(sr.headcode) AS headcode, sr.route_id, COUNT(*)::int AS cnt
      FROM service_runs sr
      WHERE sr.route_id IS NOT NULL
        AND sr.headcode IS NOT NULL
        AND sr.toc_code IN ('NT', 'SE', 'LE', 'XC', 'TL', 'SN', 'GN', 'GX', 'SW')
      GROUP BY sr.toc_code, UPPER(sr.headcode), sr.route_id
      ORDER BY cnt DESC
    `),
    db.execute(sql`
      SELECT
        sr.toc_code,
        UPPER(sr.headcode) AS headcode,
        sr.route_id,
        st.tiploc,
        ROUND(AVG(
          EXTRACT(EPOCH FROM (COALESCE(st.scheduled_dep, st.scheduled_arr) - sr.scheduled_departure)) / 60.0
        ))::int AS offset_min
      FROM service_runs sr
      INNER JOIN service_stops st ON st.rid = sr.rid AND st.service_date = sr.service_date
      WHERE sr.toc_code IN ('NT', 'XC', 'SE', 'LE')
        AND sr.service_date >= (CURRENT_DATE - INTERVAL '14 days')::text
        AND sr.scheduled_departure IS NOT NULL
        AND COALESCE(st.scheduled_dep, st.scheduled_arr) IS NOT NULL
      GROUP BY sr.toc_code, UPPER(sr.headcode), sr.route_id, st.tiploc
    `),
  ]);

  const routeByTiplocPair = new Map<string, number>();
  const routeByTocCrsPair = new Map<string, number>();
  const routeByCrsPair = new Map<string, number>();
  const routeByTocHeadcode = new Map<string, number>();
  const stopOffsetByTocHcCrs = new Map<string, number>();
  const stopOffsetByRouteCrs = new Map<string, number>();
  const tiplocByRouteCrs = new Map<string, string>();

  // Rank CRS pairs from actual observed service_runs first
  for (const r of runsRes.rows as Array<Record<string, unknown>>) {
    const routeId = Number(r.route_id);
    const toc = canonicalizeTocCode(String(r.toc_code));
    const oTpl = String(r.origin_tiploc).toUpperCase();
    const dTpl = String(r.dest_tiploc).toUpperCase();
    const oCrs = resolveStation(oTpl).crs;
    const dCrs = resolveStation(dTpl).crs;
    if (oCrs && dCrs) {
      const tocKey = `${toc}|${oCrs}|${dCrs}`;
      if (!routeByTocCrsPair.has(tocKey)) routeByTocCrsPair.set(tocKey, routeId);
      const crsKey = `${oCrs}|${dCrs}`;
      if (!routeByCrsPair.has(crsKey)) routeByCrsPair.set(crsKey, routeId);
    }
  }

  // Supplement with all routes rows
  for (const r of routesRes.rows as Array<Record<string, unknown>>) {
    const id = Number(r.id);
    const oTpl = String(r.origin_tiploc).toUpperCase();
    const dTpl = String(r.dest_tiploc).toUpperCase();
    const pair = `${oTpl}|${dTpl}`;
    if (!routeByTiplocPair.has(pair)) routeByTiplocPair.set(pair, id);

    const oCrs =
      (r.origin_crs ? String(r.origin_crs).toUpperCase() : null) ??
      resolveStation(oTpl).crs;
    const dCrs =
      (r.dest_crs ? String(r.dest_crs).toUpperCase() : null) ??
      resolveStation(dTpl).crs;
    if (oCrs && dCrs) {
      const crsKey = `${oCrs}|${dCrs}`;
      if (!routeByCrsPair.has(crsKey)) routeByCrsPair.set(crsKey, id);
    }
  }

  for (const r of hcRes.rows as Array<Record<string, unknown>>) {
    const toc = canonicalizeTocCode(String(r.toc_code));
    const hc = String(r.headcode).toUpperCase();
    const routeId = Number(r.route_id);
    const key = `${toc}|${hc}`;
    if (!routeByTocHeadcode.has(key)) routeByTocHeadcode.set(key, routeId);
  }

  for (const r of offsetRes.rows as Array<Record<string, unknown>>) {
    const toc = canonicalizeTocCode(String(r.toc_code));
    const hc = r.headcode ? String(r.headcode).toUpperCase() : "";
    const routeId = r.route_id != null ? Number(r.route_id) : null;
    const tpl = String(r.tiploc).toUpperCase();
    const crs = resolveStation(tpl).crs;
    const offsetRaw = Number(r.offset_min);
    const offset =
      Number.isFinite(offsetRaw) && offsetRaw >= 0 && offsetRaw <= 720
        ? offsetRaw
        : null;
    if (!crs) continue;
    if (offset != null && hc) {
      const thKey = `${toc}|${hc}|${crs}`;
      if (!stopOffsetByTocHcCrs.has(thKey)) stopOffsetByTocHcCrs.set(thKey, offset);
    }
    if (routeId != null) {
      const rcKey = `${routeId}|${crs}`;
      if (!tiplocByRouteCrs.has(rcKey)) tiplocByRouteCrs.set(rcKey, tpl);
      if (offset != null && !stopOffsetByRouteCrs.has(rcKey)) {
        stopOffsetByRouteCrs.set(rcKey, offset);
      }
    }
  }

  console.log(
    `[rdm] Lookups loaded: routes=${routeByTiplocPair.size}, tocCrs=${routeByTocCrsPair.size}, crs=${routeByCrsPair.size}, headcodes=${routeByTocHeadcode.size}, stopOffsets=${stopOffsetByRouteCrs.size}`,
  );

  return {
    routeByTiplocPair,
    routeByTocCrsPair,
    routeByCrsPair,
    routeByTocHeadcode,
    stopOffsetByTocHcCrs,
    stopOffsetByRouteCrs,
    tiplocByRouteCrs,
  };
}

function resolveRouteId(
  lookups: RouteAndStopLookups,
  toc: string,
  origTiploc: string | null,
  destTiploc: string | null,
  origCrs: string | null,
  destCrs: string | null,
  headcode: string | null,
): number | null {
  if (origTiploc && destTiploc) {
    const byTpl = lookups.routeByTiplocPair.get(`${origTiploc}|${destTiploc}`);
    if (byTpl != null) return byTpl;
  }
  if (origCrs && destCrs) {
    const byTocCrs = lookups.routeByTocCrsPair.get(`${toc}|${origCrs}|${destCrs}`);
    if (byTocCrs != null) return byTocCrs;
    const byCrs = lookups.routeByCrsPair.get(`${origCrs}|${destCrs}`);
    if (byCrs != null) return byCrs;
  }
  if (headcode) {
    const byHc = lookups.routeByTocHeadcode.get(`${toc}|${headcode}`);
    if (byHc != null) return byHc;
  }
  return null;
}

function resolveStopTiploc(
  lookups: RouteAndStopLookups,
  rawTiploc: string | null,
  rawCrs: string | null,
  routeId: number,
): string | null {
  const tpl = rawTiploc?.trim().toUpperCase();
  if (tpl && tpl.length >= 3) return tpl;
  const crs = rawCrs?.trim().toUpperCase();
  if (crs && crs.length === 3) {
    const observed = lookups.tiplocByRouteCrs.get(`${routeId}|${crs}`);
    if (observed) return observed;
    return resolveStationFromQuery(crs)?.tiploc ?? null;
  }
  return null;
}

async function ingestNorthern(files: File[], lookups: RouteAndStopLookups) {
  const rollups = new Map<string, RollupAccum>();
  let totalRows = 0;
  let validRows = 0;
  let routeMatched = 0;
  let totalUpserted = 0;

  for (const file of files) {
    if (BLOCKED_FILE_RE.test(file.name)) continue;
    const rl = readline.createInterface({
      input: file.createReadStream(),
      crlfDelay: Infinity,
    });
    let idx: Record<string, number> | null = null;
    let fileRows = 0;
    let fileMinYm: string | null = null;

    for await (const line of rl) {
      if (!line.trim()) continue;
      const cols = parseCsvLine(line);
      if (!idx) {
        idx = {};
        cols.forEach((h, i) => {
          idx![h.trim().toLowerCase()] = i;
        });
        continue;
      }

      fileRows++;
      totalRows++;

      const ss = Number(cols[idx["sample size"]] ?? "");
      const cap = Number(cols[idx["mean capacity"]] ?? "");
      const load = Number(cols[idx["mean load on departure"]] ?? "");
      if (!Number.isFinite(ss) || ss <= 0 || !Number.isFinite(cap) || cap <= 0 || !Number.isFinite(load) || load < 0) {
        continue;
      }

      const oTpl = (cols[idx["origin tiploc"]] ?? "").trim().toUpperCase();
      const dTpl = (cols[idx["destination tiploc"]] ?? "").trim().toUpperCase();
      const sTpl = (cols[idx["departure from tiploc"]] ?? "").trim().toUpperCase();
      const oCrs = (cols[idx["origin crs"]] ?? "").trim().toUpperCase();
      const dCrs = (cols[idx["destination crs"]] ?? "").trim().toUpperCase();
      const sCrs = (cols[idx["departure from crs"]] ?? "").trim().toUpperCase();
      if ((sTpl && dTpl && sTpl === dTpl) || (sCrs && dCrs && sCrs === dCrs)) {
        continue;
      }

      const dow = parseDow(cols[idx["service week day"]] ?? "");
      const ym = midpointYearMonth(
        cols[idx["period start date"]] ?? "",
        cols[idx["period end date"]] ?? "",
      );
      const origDepMin = parseHhmmToMinutes(cols[idx["origin departure time"]] ?? "");
      if (dow == null || !ym || origDepMin == null) continue;

      validRows++;
      const hc = (cols[idx["headcode"]] ?? "").trim().toUpperCase();
      const routeId = resolveRouteId(lookups, "NT", oTpl, dTpl, oCrs, dCrs, hc);
      if (!routeId) continue;

      const tiploc = resolveStopTiploc(lookups, sTpl, sCrs, routeId);
      if (!tiploc) continue;
      routeMatched++;

      if (!fileMinYm || ym < fileMinYm) fileMinYm = ym;

      const offset =
        lookups.stopOffsetByTocHcCrs.get(`NT|${hc}|${sCrs}`) ??
        lookups.stopOffsetByRouteCrs.get(`${routeId}|${sCrs}`) ??
        0;
      const stopMin = (origDepMin + offset) % 1440;
      const slot30m = Math.floor(stopMin / 30);
      const pct = clampPct((load / cap) * 100);
      const samples = Math.max(1, Math.round(ss));

      addToRollup(rollups, ym, dow, slot30m, routeId, tiploc, "NT", 0, pct, samples);
    }

    const flushed = await flushCompletedMonths(rollups, fileMinYm);
    totalUpserted += flushed;
    console.log(
      `[nt] ${file.name}: rows=${fileRows.toLocaleString()}, flushed=${flushed.toLocaleString()}, pending=${rollups.size.toLocaleString()}`,
    );
  }

  const remaining = await flushCompletedMonths(rollups, null);
  totalUpserted += remaining;
  const matchRate = validRows > 0 ? ((routeMatched / validRows) * 100).toFixed(1) : "0.0";
  console.log(
    `[nt] Complete: rawRows=${totalRows.toLocaleString()}, validRows=${validRows.toLocaleString()}, routeMatched=${routeMatched.toLocaleString()} (${matchRate}%), upserted=${totalUpserted.toLocaleString()}`,
  );
}

async function ingestSeGa(files: File[], lookups: RouteAndStopLookups) {
  const rollups = new Map<string, RollupAccum>();
  let totalRows = 0;
  let validRows = 0;
  let routeMatched = 0;
  let totalUpserted = 0;
  let skippedUncapped = 0;

  for (const file of files) {
    if (BLOCKED_FILE_RE.test(file.name)) continue;
    const rs = file.createReadStream();
    const rl = readline.createInterface({
      input: rs,
      crlfDelay: Infinity,
    });
    let idx: Record<string, number> | null = null;
    let schema = null as "A" | "B" | "skip" | null;
    let fileRows = 0;
    let fileMinYm: string | null = null;

    for await (const line of rl) {
      if (!line.trim()) continue;
      const cols = parseCsvLine(line);
      if (!idx) {
        idx = {};
        cols.forEach((h, i) => {
          const clean = h.trim().toLowerCase();
          if (clean && !(clean in idx!)) idx![clean] = i;
        });
        if ("train operator" in idx && "total load (mean)" in idx) {
          schema = "A";
        } else if ("formations" in idx && "average loading" in idx) {
          schema = "B";
        } else {
          schema = "skip";
          skippedUncapped++;
          rl.close();
          rs.destroy();
          break;
        }
        continue;
      }

      if (schema !== "A" && schema !== "B") break;
      fileRows++;
      totalRows++;

      if (schema === "A") {
        const cnt = Number(cols[idx["number of counts"]] ?? "");
        const load = Number(cols[idx["total load (mean)"]] ?? "");
        const ev = (cols[idx["count event"]] ?? "").trim().toLowerCase();
        if (!Number.isFinite(cnt) || cnt <= 0 || !Number.isFinite(load) || load < 0) continue;
        if (ev && ev !== "departure") continue;

        const stdCap = Number(cols[idx["standard seating capacity"]] ?? 0) || 0;
        const standCap = Number(cols[idx["maximum standing capacity"]] ?? 0) || 0;
        const fcCap = Number(cols[idx["first class seating capacity"]] ?? 0) || 0;
        const totalCap = stdCap + standCap + fcCap;
        if (totalCap <= 0) continue;

        const oTpl = (cols[idx["origin tiploc"]] ?? "").trim().toUpperCase();
        const dTpl = (cols[idx["destination tiploc"]] ?? "").trim().toUpperCase();
        const sTpl = (cols[idx["station tiploc"]] ?? "").trim().toUpperCase();
        const oCrs = (cols[idx["origin crs"]] ?? "").trim().toUpperCase();
        const dCrs = (cols[idx["destination crs"]] ?? "").trim().toUpperCase();
        const sCrs = (cols[idx["station crs"]] ?? "").trim().toUpperCase();
        if ((sTpl && dTpl && sTpl === dTpl) || (sCrs && dCrs && sCrs === dCrs)) continue;

        const ym = midpointYearMonth(cols[idx["start date"]] ?? "", cols[idx["end date"]] ?? "");
        const dow = parseDow(cols[idx["day of count"]] ?? "");
        const timeMin =
          parseHhmmToMinutes(cols[idx["station departure"]] ?? "") ??
          parseHhmmToMinutes(cols[idx["station arrival"]] ?? "") ??
          parseHhmmToMinutes(cols[idx["origin time"]] ?? "");
        if (!ym || dow == null || timeMin == null) continue;

        validRows++;
        const hc = (cols[idx["headcode"]] ?? "").trim().toUpperCase();
        const routeId = resolveRouteId(lookups, "SE", oTpl, dTpl, oCrs, dCrs, hc);
        if (!routeId) continue;

        const tiploc = resolveStopTiploc(lookups, sTpl, sCrs, routeId);
        if (!tiploc) continue;
        routeMatched++;
        if (!fileMinYm || ym < fileMinYm) fileMinYm = ym;

        const cars = parseSePlannedFormationCars(cols[idx["planned formation"]] ?? "");
        const slot30m = Math.floor(timeMin / 30);
        const pct = clampPct((load / totalCap) * 100);
        const samples = Math.max(1, Math.round(cnt));
        addToRollup(rollups, ym, dow, slot30m, routeId, tiploc, "SE", cars, pct, samples);
      } else {
        // Schema B: older SE / LE period CSVs with Formations column
        const toc = canonicalizeTocCode(cols[idx["toc"]] ?? "");
        if (toc !== "SE" && toc !== "LE") continue;

        const obs = Number(cols[idx["observations"]] ?? "");
        const avgLoad = Number(cols[idx["average loading"]] ?? "");
        if (!Number.isFinite(obs) || obs <= 0 || !Number.isFinite(avgLoad) || avgLoad < 0) continue;

        const oCrs = (cols[idx["origin crs"]] ?? "").trim().toUpperCase();
        const dCrs = (cols[idx["destination crs"]] ?? "").trim().toUpperCase();
        const sCrs = (cols[idx["crs"]] ?? "").trim().toUpperCase();
        if (!oCrs || !dCrs || !sCrs || sCrs === dCrs) continue;

        const form = parseOldFormationCapAndCars(cols[idx["formations"]] ?? "");
        if (!form) continue;

        const ym = midpointYearMonth(cols[idx["start date"]] ?? "", cols[idx["end date"]] ?? "");
        const dow = parseDow(cols[idx["day of week"]] ?? "");
        const startMin = parseHhmmToMinutes(cols[idx["start time"]] ?? "");
        if (!ym || dow == null || startMin == null) continue;

        validRows++;
        const routeId = resolveRouteId(lookups, toc, null, null, oCrs, dCrs, null);
        if (!routeId) continue;

        const tiploc = resolveStopTiploc(lookups, null, sCrs, routeId);
        if (!tiploc) continue;
        routeMatched++;
        if (!fileMinYm || ym < fileMinYm) fileMinYm = ym;

        let offset = lookups.stopOffsetByRouteCrs.get(`${routeId}|${sCrs}`);
        if (offset == null) {
          const endMin = parseHhmmToMinutes(cols[idx["end time"]] ?? "");
          const order = Number(cols[idx["order"]] ?? "1");
          if (endMin != null && Number.isFinite(order) && order > 1) {
            const dur = endMin >= startMin ? endMin - startMin : endMin + 1440 - startMin;
            // Conservative linear approximation capped at 10 steps when route total stop count unknown
            offset = Math.min(dur, Math.round((dur * Math.min(order - 1, 8)) / 10));
          } else {
            offset = 0;
          }
        }
        const stopMin = (startMin + offset) % 1440;
        const slot30m = Math.floor(stopMin / 30);
        const pct = clampPct((avgLoad / form.cap) * 100);
        const samples = Math.max(1, Math.round(obs));
        addToRollup(rollups, ym, dow, slot30m, routeId, tiploc, toc, form.cars, pct, samples);
      }
    }

    if (schema === "skip") {
      console.log(`[se-ga] Skipped legacy uncapped overlap file ${file.name}`);
      continue;
    }

    const flushed = await flushCompletedMonths(rollups, fileMinYm);
    totalUpserted += flushed;
    console.log(
      `[se-ga] (${schema}) ${file.name}: rows=${fileRows.toLocaleString()}, flushed=${flushed.toLocaleString()}, pending=${rollups.size.toLocaleString()}`,
    );
  }

  const remaining = await flushCompletedMonths(rollups, null);
  totalUpserted += remaining;
  const matchRate = validRows > 0 ? ((routeMatched / validRows) * 100).toFixed(1) : "0.0";
  console.log(
    `[se-ga] Complete: rawRows=${totalRows.toLocaleString()}, validRows=${validRows.toLocaleString()}, routeMatched=${routeMatched.toLocaleString()} (${matchRate}%), skippedUncappedFiles=${skippedUncapped}, upserted=${totalUpserted.toLocaleString()}`,
  );
}

async function ingestXc(files: File[], lookups: RouteAndStopLookups) {
  // Latest file wins when multiple daily XC snapshots publish the same service/date/stop
  const deduped = new Map<
    string,
    {
      startDate: string;
      daysRun: string;
      depMin: number;
      headcode: string;
      origCrs: string;
      destCrs: string;
      stopCrs: string;
      pct: number;
    }
  >();

  let totalRows = 0;
  for (const file of files) {
    if (BLOCKED_FILE_RE.test(file.name)) continue;
    const rl = readline.createInterface({
      input: file.createReadStream(),
      crlfDelay: Infinity,
    });
    let idx: Record<string, number> | null = null;
    for await (const line of rl) {
      if (!line.trim()) continue;
      const cols = parseCsvLine(line);
      if (!idx) {
        idx = {};
        cols.forEach((h, i) => {
          idx![h.trim().toLowerCase()] = i;
        });
        continue;
      }

      totalRows++;
      const detail = (cols[idx["headcode_and_service_detail"]] ?? "").trim();
      const m = /^(\d{2}:\d{2})\s+[A-Z]{3}\s+[A-Z]{3}\s+\d{2}:\d{2}\s+([0-9A-Z]{4})/i.exec(
        detail,
      );
      if (!m) continue;
      const depMin = parseHhmmToMinutes(m[1]);
      const hc = m[2].toUpperCase();
      const startDate = normalizeDateStr(cols[idx["start_date"]] ?? "");
      const daysRun = (cols[idx["days_run"]] ?? "").trim();
      const oCrs = (cols[idx["origin_crs"]] ?? "").trim().toUpperCase();
      const dCrs = (cols[idx["destination_crs"]] ?? "").trim().toUpperCase();
      const sCrs = (cols[idx["crs"]] ?? "").trim().toUpperCase();
      const dmd = Number(cols[idx["published_dmd"]] ?? "");
      if (
        depMin == null ||
        !startDate ||
        !/^[01]{7}$/.test(daysRun) ||
        !oCrs ||
        !dCrs ||
        !sCrs ||
        sCrs === dCrs ||
        !Number.isFinite(dmd) ||
        dmd < 0 ||
        dmd > 100
      ) {
        continue;
      }

      const key = `${detail}|${startDate}|${daysRun}|${sCrs}`;
      deduped.set(key, {
        startDate,
        daysRun,
        depMin,
        headcode: hc,
        origCrs: oCrs,
        destCrs: dCrs,
        stopCrs: sCrs,
        pct: clampPct(dmd),
      });
    }
  }

  const rollups = new Map<string, RollupAccum>();
  let expandedReadings = 0;
  let routeMatched = 0;

  for (const row of deduped.values()) {
    const routeId = resolveRouteId(
      lookups,
      "XC",
      null,
      null,
      row.origCrs,
      row.destCrs,
      row.headcode,
    );
    if (!routeId) continue;

    const tiploc = resolveStopTiploc(lookups, null, row.stopCrs, routeId);
    if (!tiploc) continue;

    const offset =
      lookups.stopOffsetByTocHcCrs.get(`XC|${row.headcode}|${row.stopCrs}`) ??
      lookups.stopOffsetByRouteCrs.get(`${routeId}|${row.stopCrs}`) ??
      0;
    const stopMin = (row.depMin + offset) % 1440;
    const slot30m = Math.floor(stopMin / 30);

    for (let bit = 0; bit < 7; bit++) {
      if (row.daysRun[bit] !== "1") continue;
      expandedReadings++;
      routeMatched++;
      const runDate = addCalendarDays(row.startDate, bit);
      const ym = runDate.slice(0, 7);
      const dt = new Date(`${runDate}T12:00:00Z`);
      const utcDay = dt.getUTCDay();
      const dow = utcDay === 0 ? 6 : utcDay - 1;
      addToRollup(rollups, ym, dow, slot30m, routeId, tiploc, "XC", 0, row.pct, 1);
    }
  }

  const buckets = Array.from(rollups.values());
  await flushRollupBuckets(buckets);
  const totalExpandedCandidates = deduped.size;
  console.log(
    `[xc] Complete: files=${files.length}, rawRows=${totalRows.toLocaleString()}, dedupedServices=${totalExpandedCandidates.toLocaleString()}, expandedReadings=${expandedReadings.toLocaleString()}, routeMatchedReadings=${routeMatched.toLocaleString()}, upserted=${buckets.length.toLocaleString()}`,
  );
}

async function runPythonGtrParser(
  xlsxPath: string,
  lookups: RouteAndStopLookups,
  rollups: Map<string, RollupAccum>,
): Promise<{ fileMinYm: string | null; parsedRows: number; matchedRows: number }> {
  const scriptPath = path.join(process.cwd(), "scripts", "parse-gtr-xlsx.py");
  const child = spawn("python3", [scriptPath, xlsxPath], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stderr.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
  });

  let fileMinYm: string | null = null;
  let parsedRows = 0;
  let matchedRows = 0;

  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 12) continue;
    parsedRows++;

    const ym = parts[0];
    const dow = Number(parts[1]);
    const slot30m = Number(parts[2]);
    const toc = parts[3];
    const origCrs = parts[4];
    const destCrs = parts[5];
    const stnCrs = parts[6];
    const cars = Number(parts[7]);
    const samples = Number(parts[8]);
    const sumPct = Number(parts[9]);
    const highCnt = Number(parts[10]);
    const veryHighCnt = Number(parts[11]);
    const hc = parts[12] ? parts[12].trim().toUpperCase() : null;

    if (!fileMinYm || ym < fileMinYm) fileMinYm = ym;

    const routeId = resolveRouteId(lookups, toc, null, null, origCrs, destCrs, hc);
    if (!routeId) continue;

    const tiploc = resolveStopTiploc(lookups, null, stnCrs, routeId);
    if (!tiploc) continue;
    matchedRows++;

    const key = `${ym}|${dow}|${slot30m}|${routeId}|${tiploc}|${toc}|${cars}`;
    let b = rollups.get(key);
    if (!b) {
      b = {
        yearMonth: ym,
        dow,
        slot30m,
        routeId,
        tiploc,
        tocCode: toc,
        coachCount: cars,
        sampleCount: 0,
        sumPct: 0,
        highCount: 0,
        veryHighCount: 0,
      };
      rollups.set(key, b);
    }
    b.sampleCount += samples;
    b.sumPct += sumPct;
    b.highCount += highCnt;
    b.veryHighCount += veryHighCnt;
  }

  const exitCode = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  if (exitCode !== 0) {
    throw new Error(`parse-gtr-xlsx.py exited with code ${exitCode} on ${xlsxPath}`);
  }

  return { fileMinYm, parsedRows, matchedRows };
}

async function ingestGtr(files: File[], lookups: RouteAndStopLookups) {
  const rollups = new Map<string, RollupAccum>();
  const tmpPath = "/tmp/rdm-gtr-current.xlsx";
  let totalBucketsIn = 0;
  let totalMatched = 0;
  let totalUpserted = 0;

  for (const file of files) {
    if (BLOCKED_FILE_RE.test(file.name)) continue;
    try {
      await file.download({ destination: tmpPath });
      const { fileMinYm, parsedRows, matchedRows } = await runPythonGtrParser(
        tmpPath,
        lookups,
        rollups,
      );
      totalBucketsIn += parsedRows;
      totalMatched += matchedRows;
      const flushed = await flushCompletedMonths(rollups, fileMinYm);
      totalUpserted += flushed;
      const pct = parsedRows > 0 ? ((matchedRows / parsedRows) * 100).toFixed(1) : "0.0";
      console.log(
        `[gtr] ${file.name}: preAgg=${parsedRows.toLocaleString()}, matched=${matchedRows.toLocaleString()} (${pct}%), flushed=${flushed.toLocaleString()}, pending=${rollups.size.toLocaleString()}`,
      );
    } finally {
      fs.rmSync(tmpPath, { force: true });
    }
  }

  const remaining = await flushCompletedMonths(rollups, null);
  totalUpserted += remaining;
  const overallPct =
    totalBucketsIn > 0 ? ((totalMatched / totalBucketsIn) * 100).toFixed(1) : "0.0";
  console.log(
    `[gtr] Complete: files=${files.length}, preAggBuckets=${totalBucketsIn.toLocaleString()}, matched=${totalMatched.toLocaleString()} (${overallPct}%), upserted=${totalUpserted.toLocaleString()}`,
  );
}

async function runPythonSwrParser(
  xlsxPath: string,
  sourceName: string,
  lookups: RouteAndStopLookups,
  rollups: Map<string, RollupAccum>,
): Promise<{ fileMinYm: string | null; parsedRows: number; matchedRows: number }> {
  const scriptPath = path.join(process.cwd(), "scripts", "parse-swr-xlsx.py");
  const child = spawn("python3", [scriptPath, xlsxPath, sourceName], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stderr.on("data", (chunk: Buffer) => {
    process.stderr.write(chunk);
  });

  let fileMinYm: string | null = null;
  let parsedRows = 0;
  let matchedRows = 0;

  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const parts = line.split("\t");
    if (parts.length < 12) continue;
    parsedRows++;

    const ym = parts[0];
    const dow = Number(parts[1]);
    const slot30m = Number(parts[2]);
    const toc = parts[3];
    const origTpl = parts[4];
    const destTpl = parts[5];
    const locTpl = parts[6];
    const cars = Number(parts[7]);
    const samples = Number(parts[8]);
    const sumPct = Number(parts[9]);
    const highCnt = Number(parts[10]);
    const veryHighCnt = Number(parts[11]);
    const hc = parts[12] ? parts[12].trim().toUpperCase() : null;

    if (!fileMinYm || ym < fileMinYm) fileMinYm = ym;

    const origCrs = resolveStation(origTpl).crs;
    const destCrs = resolveStation(destTpl).crs;
    const routeId = resolveRouteId(
      lookups,
      toc,
      origTpl,
      destTpl,
      origCrs,
      destCrs,
      hc,
    );
    if (!routeId) continue;

    const tiploc = resolveStopTiploc(lookups, locTpl, null, routeId);
    if (!tiploc) continue;
    matchedRows++;

    const key = `${ym}|${dow}|${slot30m}|${routeId}|${tiploc}|${toc}|${cars}`;
    let b = rollups.get(key);
    if (!b) {
      b = {
        yearMonth: ym,
        dow,
        slot30m,
        routeId,
        tiploc,
        tocCode: toc,
        coachCount: cars,
        sampleCount: 0,
        sumPct: 0,
        highCount: 0,
        veryHighCount: 0,
      };
      rollups.set(key, b);
    }
    b.sampleCount += samples;
    b.sumPct += sumPct;
    b.highCount += highCnt;
    b.veryHighCount += veryHighCnt;
  }

  const exitCode = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
  if (exitCode !== 0) {
    throw new Error(`parse-swr-xlsx.py exited with code ${exitCode} on ${xlsxPath}`);
  }

  return { fileMinYm, parsedRows, matchedRows };
}

async function ingestSwr(files: File[], lookups: RouteAndStopLookups) {
  const rollups = new Map<string, RollupAccum>();
  const tmpPath = "/tmp/rdm-swr-current.xlsx";
  let totalBucketsIn = 0;
  let totalMatched = 0;
  let totalUpserted = 0;

  for (const file of files) {
    if (BLOCKED_FILE_RE.test(file.name)) continue;
    try {
      await file.download({ destination: tmpPath });
      const { fileMinYm, parsedRows, matchedRows } = await runPythonSwrParser(
        tmpPath,
        file.name,
        lookups,
        rollups,
      );
      totalBucketsIn += parsedRows;
      totalMatched += matchedRows;
      const flushed = await flushCompletedMonths(rollups, fileMinYm);
      totalUpserted += flushed;
      const pct = parsedRows > 0 ? ((matchedRows / parsedRows) * 100).toFixed(1) : "0.0";
      console.log(
        `[swr] ${file.name}: preAgg=${parsedRows.toLocaleString()}, matched=${matchedRows.toLocaleString()} (${pct}%), flushed=${flushed.toLocaleString()}, pending=${rollups.size.toLocaleString()}`,
      );
    } finally {
      fs.rmSync(tmpPath, { force: true });
    }
  }

  const remaining = await flushCompletedMonths(rollups, null);
  totalUpserted += remaining;
  const overallPct =
    totalBucketsIn > 0 ? ((totalMatched / totalBucketsIn) * 100).toFixed(1) : "0.0";
  console.log(
    `[swr] Complete: files=${files.length}, preAggBuckets=${totalBucketsIn.toLocaleString()}, matched=${totalMatched.toLocaleString()} (${overallPct}%), upserted=${totalUpserted.toLocaleString()}`,
  );
}

async function main() {
  const bucketName = process.env.GCS_TIMETABLE_BUCKET?.trim();
  if (!bucketName) {
    throw new Error("GCS_TIMETABLE_BUCKET is required");
  }

  const srcArg =
    process.argv.find((a) => a.startsWith("--source="))?.slice(9) ?? "all";
  const limitArg = process.argv.find((a) => a.startsWith("--limit="));
  const fileLimit = limitArg ? Number.parseInt(limitArg.slice(8), 10) : 0;
  const matchArg = process.argv.find((a) => a.startsWith("--match="));
  const matchRe = matchArg ? new RegExp(matchArg.slice(8), "i") : null;

  const validSources: SourceKind[] =
    srcArg === "all"
      ? ["nt", "se-ga", "xc", "gtr", "sw"]
      : ([srcArg] as SourceKind[]);
  for (const s of validSources) {
    if (!["nt", "se-ga", "xc", "gtr", "sw"].includes(s)) {
      throw new Error(`Invalid --source=${srcArg}. Expected nt|se-ga|xc|gtr|sw|all`);
    }
  }

  const keyFile = process.env.GCS_KEY_FILE?.trim();
  const storage = new Storage(keyFile ? { keyFilename: keyFile } : {});
  const [allFiles] = await storage.bucket(bucketName).getFiles();

  const safeSorted = (re: RegExp) => {
    let list = allFiles
      .filter(
        (f) =>
          re.test(f.name) &&
          !BLOCKED_FILE_RE.test(f.name) &&
          (!matchRe || matchRe.test(f.name)),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    if (fileLimit > 0) list = list.slice(0, fileLimit);
    return list;
  };

  const lookups = await loadRouteAndStopLookups();

  for (const source of validSources) {
    if (source === "nt") {
      const files = safeSorted(/Loading_Data_.*\.csv$/i);
      console.log(`[rdm] Starting Northern (nt): ${files.length} files`);
      await ingestNorthern(files, lookups);
    } else if (source === "se-ga") {
      const files = safeSorted(/Average Passenger Counts.*\.csv$/i);
      console.log(`[rdm] Starting SE & GA (se-ga): ${files.length} files`);
      await ingestSeGa(files, lookups);
    } else if (source === "xc") {
      const files = safeSorted(/\/202[56]\d{4}\.csv$/i);
      console.log(`[rdm] Starting CrossCountry (xc): ${files.length} files`);
      await ingestXc(files, lookups);
    } else if (source === "gtr") {
      const files = safeSorted(/GTR Passenger Loading.*\.xlsx$/i);
      console.log(`[rdm] Starting GTR (gtr): ${files.length} files`);
      await ingestGtr(files, lookups);
    } else if (source === "sw") {
      const files = safeSorted(/SWR Passenger Loadings.*\.xlsx$/i);
      console.log(`[rdm] Starting South Western Railway (sw): ${files.length} files`);
      await ingestSwr(files, lookups);
    }
  }

  await closeDb();
}

main().catch((err) => {
  console.error("[rdm] Fatal error:", err);
  process.exit(1);
});
