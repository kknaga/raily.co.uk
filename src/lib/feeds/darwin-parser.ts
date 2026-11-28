import type { CoachLoadingEntry } from "@/db/schema";

export interface DarwinScheduleStop {
  stopSeq: number;
  tiploc: string;
  stopType: "OR" | "IP" | "DT";
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  isCancelled: boolean;
  loadingPct: number | null;
}

export interface DarwinScheduleEvent {
  rid: string;
  uid: string;
  headcode: string | null;
  ssd: string;
  tocCode: string;
  isPassenger: boolean;
  deleted: boolean;
  isActive: boolean;
  trainCat: string | null;
  status: string | null;
  cancelReasonCode: number | null;
  stops: DarwinScheduleStop[];
}

export interface DarwinLocationUpdate {
  tiploc: string;
  scheduledArrRaw: string | null;
  scheduledDepRaw: string | null;
  actualArrRaw: string | null;
  actualDepRaw: string | null;
  estimatedArrRaw: string | null;
  estimatedDepRaw: string | null;
  arrAtRemoved: boolean;
  depAtRemoved: boolean;
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  actualArr: Date | null;
  actualDep: Date | null;
  isArrActual: boolean;
  isDepActual: boolean;
  platform: string | null;
  length: number | null;
  isCancelled: boolean;
}

export interface DarwinTrainStatusEvent {
  rid: string;
  uid: string | null;
  ssd: string;
  lateReasonCode: number | null;
  cancelReasonCode: number | null;
  maxLength: number | null;
  locations: DarwinLocationUpdate[];
}

export interface DarwinLoadingEvent {
  rid: string;
  ssd: string | null;
  tiploc: string | null;
  scheduledTime: Date | null;
  totalLoadingPct: number | null;
  coaches: CoachLoadingEntry[];
}

export interface DarwinFormationEvent {
  rid: string;
  carriageCount: number | null;
}

export interface ParsedDarwinEvents {
  messageTs: Date;
  schedules: DarwinScheduleEvent[];
  trainStatuses: DarwinTrainStatusEvent[];
  formations: DarwinFormationEvent[];
  loadings: DarwinLoadingEvent[];
  deactivatedRids: string[];
}

type JsonObject = Record<string, unknown>;

const LONDON_DTF = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function getLondonPartsAsUtcMs(date: Date): number {
  const parts = LONDON_DTF.formatToParts(date);
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") {
      map[p.type] = Number(p.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    hour,
    map.minute,
    map.second,
  );
}

/**
 * Converts a Europe/London wall-clock date/time into the exact UTC Date instant,
 * handling both GMT (UTC+0) and BST (UTC+1) as well as DST transition boundaries.
 */
function ukLocalToUtc(
  year: number,
  month: number,
  day: number,
  hh: number,
  mm: number,
  ss: number,
): Date {
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hh, mm, ss);
  const guess = new Date(targetAsUtcMs);
  const offset1 = getLondonPartsAsUtcMs(guess) - targetAsUtcMs;
  const candidate1 = new Date(targetAsUtcMs - offset1);
  const offset2 = getLondonPartsAsUtcMs(candidate1) - targetAsUtcMs;
  if (offset2 !== 0) {
    return new Date(candidate1.getTime() - offset2);
  }
  return candidate1;
}

function isObject(val: unknown): val is JsonObject {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

export function asArray<T>(val: unknown): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? (val as T[]) : [val as T];
}

function asString(val: unknown): string | null {
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val);
  }
  return null;
}

function asInt(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.round(val);
  }
  if (typeof val === "string") {
    const parsed = Number.parseInt(val.trim(), 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asBool(val: unknown): boolean {
  return val === true || val === "true";
}

function extractReasonCode(val: unknown): number | null {
  if (val == null) return null;
  if (typeof val === "number" || typeof val === "string") {
    return asInt(val);
  }
  if (isObject(val)) {
    return (
      asInt(val.value) ??
      asInt(val["#text"]) ??
      asInt(val.code) ??
      asInt(val.reason)
    );
  }
  return null;
}

function extractLoadingPct(val: unknown): number | null {
  if (val == null) return null;
  let pct: number | null = null;
  if (typeof val === "number" || typeof val === "string") {
    pct = asInt(val);
  } else if (isObject(val)) {
    pct =
      asInt(val.value) ??
      asInt(val["#text"]) ??
      asInt(val.loadingPercentage) ??
      asInt(val.percentage) ??
      asInt(val.loading);
  }
  return pct != null && pct >= 0 && pct <= 200 ? pct : null;
}

/**
 * Parses a Darwin HH:MM or HH:MM:SS UK local time against an SSD date (YYYY-MM-DD).
 * Handles Europe/London GMT/BST transitions and bidirectional midnight rollover:
 * - >6h before referenceAnchor → next calendar day (+1 day)
 * - >18h after referenceAnchor → previous calendar day (-1 day, e.g. 23:58 early arrival for 00:05)
 */
export function parseDarwinTime(
  ssd: string,
  timeStr: string | null | undefined,
  referenceAnchor?: Date | null,
): Date | null {
  if (!timeStr) return null;
  const ssdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ssd.trim());
  if (!ssdMatch) return null;

  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!match) return null;

  const year = Number(ssdMatch[1]);
  const month = Number(ssdMatch[2]);
  const day = Number(ssdMatch[3]);
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = Number(match[3] ?? "0");
  if (hh > 23 || mm > 59 || ss > 59) return null;

  const candidate = ukLocalToUtc(year, month, day, hh, mm, ss);
  if (Number.isNaN(candidate.getTime())) return null;

  if (referenceAnchor) {
    const diffMs = candidate.getTime() - referenceAnchor.getTime();
    if (diffMs < -6 * 3600 * 1000) {
      const next = new Date(Date.UTC(year, month - 1, day + 1));
      return ukLocalToUtc(
        next.getUTCFullYear(),
        next.getUTCMonth() + 1,
        next.getUTCDate(),
        hh,
        mm,
        ss,
      );
    }
    if (diffMs > 18 * 3600 * 1000) {
      const prev = new Date(Date.UTC(year, month - 1, day - 1));
      return ukLocalToUtc(
        prev.getUTCFullYear(),
        prev.getUTCMonth() + 1,
        prev.getUTCDate(),
        hh,
        mm,
        ss,
      );
    }
  }

  return candidate;
}

function extractTimeObject(
  node: unknown,
  ssd: string,
  anchor?: Date | null,
): {
  actualRaw: string | null;
  estimatedRaw: string | null;
  actualTime: Date | null;
  isActual: boolean;
  atRemoved: boolean;
} {
  if (!isObject(node)) {
    return {
      actualRaw: null,
      estimatedRaw: null,
      actualTime: null,
      isActual: false,
      atRemoved: false,
    };
  }
  const atRemoved = asBool(node.atRemoved);
  const actualRaw = asString(node.at);
  const estimatedRaw = asString(node.et);

  if (actualRaw) {
    return {
      actualRaw,
      estimatedRaw,
      actualTime: parseDarwinTime(ssd, actualRaw, anchor),
      isActual: true,
      atRemoved,
    };
  }

  return {
    actualRaw: null,
    estimatedRaw,
    actualTime: null,
    isActual: false,
    atRemoved,
  };
}

function unwrapPayload(raw: string | Buffer): JsonObject | null {
  const text = typeof raw === "string" ? raw : raw.toString("utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (!isObject(parsed)) return null;

  if (typeof parsed.bytes === "string") {
    try {
      const inner = JSON.parse(parsed.bytes);
      return isObject(inner) ? inner : null;
    } catch {
      return null;
    }
  }

  return parsed;
}

function parseScheduleNode(rawSched: unknown): DarwinScheduleEvent | null {
  if (!isObject(rawSched)) return null;
  const rid = asString(rawSched.rid);
  const uid = asString(rawSched.uid);
  const ssd = asString(rawSched.ssd);
  const tocCode = asString(rawSched.toc)?.toUpperCase() ?? "UNK";
  if (!rid || !uid || !ssd) return null;

  const deleted = asBool(rawSched.deleted);
  const isActive =
    rawSched.isActive === undefined ||
    rawSched.isActive === true ||
    rawSched.isActive === "true";

  const trainCat = asString(rawSched.trainCat)?.toUpperCase() ?? null;
  const status = asString(rawSched.status)?.toUpperCase() ?? null;

  const isPassengerRaw = rawSched.isPassengerSvc;
  const isPassengerFlag =
    isPassengerRaw === undefined ||
    isPassengerRaw === true ||
    isPassengerRaw === "true";

  // Exclude non-passenger schedules, rail-replacement buses, ships, and freight
  const isPassenger =
    isPassengerFlag &&
    status !== "B" &&
    status !== "S" &&
    status !== "F" &&
    trainCat !== "BR" &&
    trainCat !== "BS";

  const headcode = asString(rawSched.trainId);
  const cancelReasonCode = extractReasonCode(rawSched.cancelReason);

  // Collect public passenger calling points ONLY (no OPOR/OPIP/OPDT fallback)
  const rawPoints: Array<{ type: "OR" | "IP" | "DT"; node: JsonObject }> = [];
  for (const node of asArray<unknown>(rawSched.OR)) {
    if (isObject(node)) rawPoints.push({ type: "OR", node });
  }
  for (const node of asArray<unknown>(rawSched.IP)) {
    if (isObject(node)) rawPoints.push({ type: "IP", node });
  }
  for (const node of asArray<unknown>(rawSched.DT)) {
    if (isObject(node)) rawPoints.push({ type: "DT", node });
  }

  const stops: DarwinScheduleStop[] = [];
  let anchor: Date | null = null;

  // Sort raw points so OR is parsed first to establish the anchor for overnight trains
  const orderRank = (t: "OR" | "IP" | "DT") =>
    t === "OR" ? 0 : t === "IP" ? 1 : 2;
  rawPoints.sort((a, b) => orderRank(a.type) - orderRank(b.type));

  for (const pt of rawPoints) {
    const tpl = asString(pt.node.tpl)?.toUpperCase();
    if (!tpl) continue;
    const arrStr =
      pt.type === "OR"
        ? null
        : (asString(pt.node.pta) ?? asString(pt.node.wta));
    const depStr =
      pt.type === "DT"
        ? null
        : (asString(pt.node.ptd) ?? asString(pt.node.wtd));
    const scheduledArr = parseDarwinTime(ssd, arrStr, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, depStr, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;
    const stopCancelled = asBool(pt.node.can) || asBool(pt.node.canc);
    const loadingPct = extractLoadingPct(pt.node.avgLoading);

    stops.push({
      stopSeq: stops.length,
      tiploc: tpl,
      stopType: pt.type,
      scheduledArr,
      scheduledDep,
      isCancelled: stopCancelled || deleted || status === "C",
      loadingPct,
    });
  }

  // Sort stops chronologically: OR first, IP sorted by scheduled time, DT last
  stops.sort((a, b) => {
    const rankDiff = orderRank(a.stopType) - orderRank(b.stopType);
    if (rankDiff !== 0) return rankDiff;
    const timeA = (a.scheduledDep ?? a.scheduledArr)?.getTime() ?? 0;
    const timeB = (b.scheduledDep ?? b.scheduledArr)?.getTime() ?? 0;
    return timeA - timeB;
  });
  stops.forEach((s, idx) => {
    s.stopSeq = idx;
  });

  return {
    rid,
    uid,
    headcode,
    ssd,
    tocCode,
    isPassenger,
    deleted,
    isActive,
    trainCat,
    status,
    cancelReasonCode,
    stops,
  };
}

function parseTsNode(rawTs: unknown): DarwinTrainStatusEvent | null {
  if (!isObject(rawTs)) return null;
  const rid = asString(rawTs.rid);
  const ssd = asString(rawTs.ssd);
  if (!rid || !ssd) return null;

  const uid = asString(rawTs.uid);
  const lateReasonCode =
    extractReasonCode(rawTs.LateReason) ?? extractReasonCode(rawTs.lateReason);
  const cancelReasonCode = extractReasonCode(rawTs.cancelReason);

  const locations: DarwinLocationUpdate[] = [];
  let anchor: Date | null = null;
  let maxLength: number | null = null;

  for (const loc of asArray<unknown>(rawTs.Location)) {
    if (!isObject(loc)) continue;
    const tpl = asString(loc.tpl)?.toUpperCase();
    if (!tpl) continue;

    const length = asInt(loc.length);
    if (length != null && length > 0) {
      maxLength = Math.max(maxLength ?? 0, length);
    }

    const schedArrRaw = asString(loc.pta) ?? asString(loc.wta);
    const schedDepRaw = asString(loc.ptd) ?? asString(loc.wtd);
    const hasCallingSchedule = Boolean(schedArrRaw || schedDepRaw);
    const hasCallingTimes = loc.arr != null || loc.dep != null;

    // Skip passing-point-only updates (wtp / pass) that have no station calling info
    if (!hasCallingSchedule && !hasCallingTimes) {
      continue;
    }

    const scheduledArr = parseDarwinTime(ssd, schedArrRaw, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, schedDepRaw, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;

    const arrInfo = extractTimeObject(loc.arr, ssd, anchor);
    const depInfo = extractTimeObject(loc.dep, ssd, anchor);

    const platRaw = isObject(loc.plat)
      ? asString(loc.plat.value) ?? asString(loc.plat["#text"])
      : asString(loc.plat);
    const isCancelled = asBool(loc.canc) || asBool(loc.can);

    locations.push({
      tiploc: tpl,
      scheduledArrRaw: schedArrRaw,
      scheduledDepRaw: schedDepRaw,
      actualArrRaw: arrInfo.actualRaw,
      actualDepRaw: depInfo.actualRaw,
      estimatedArrRaw: arrInfo.estimatedRaw,
      estimatedDepRaw: depInfo.estimatedRaw,
      arrAtRemoved: arrInfo.atRemoved,
      depAtRemoved: depInfo.atRemoved,
      scheduledArr,
      scheduledDep,
      actualArr: arrInfo.actualTime,
      actualDep: depInfo.actualTime,
      isArrActual: arrInfo.isActual,
      isDepActual: depInfo.isActual,
      platform: platRaw,
      length,
      isCancelled,
    });
  }

  return {
    rid,
    uid,
    ssd,
    lateReasonCode,
    cancelReasonCode,
    maxLength,
    locations,
  };
}

function parseFormationNodes(container: JsonObject): DarwinFormationEvent[] {
  const results: DarwinFormationEvent[] = [];
  for (const sf of asArray<unknown>(container.scheduleFormations)) {
    if (!isObject(sf)) continue;
    const rid = asString(sf.rid);
    if (!rid) continue;
    let bestCount: number | null = null;
    for (const form of asArray<unknown>(sf.formation)) {
      if (!isObject(form)) continue;
      const coaches = isObject(form.coaches)
        ? asArray<unknown>(form.coaches.coach)
        : asArray<unknown>(form.coach);
      if (coaches.length > 0) {
        bestCount = Math.max(bestCount ?? 0, coaches.length);
      }
    }
    if (bestCount != null) {
      results.push({ rid, carriageCount: bestCount });
    }
  }
  return results;
}

function parseLoadingNodes(container: JsonObject): DarwinLoadingEvent[] {
  const results: DarwinLoadingEvent[] = [];
  const loadingBlocks = [
    ...asArray<unknown>(container.formationLoading),
    ...asArray<unknown>(container.serviceLoading),
    ...asArray<unknown>(container.loading),
  ];

  for (const block of loadingBlocks) {
    if (!isObject(block)) continue;
    const rid = asString(block.rid);
    if (!rid) continue;
    const tiploc = asString(block.tpl)?.toUpperCase() ?? null;
    const ssd =
      rid.length >= 8
        ? `${rid.slice(0, 4)}-${rid.slice(4, 6)}-${rid.slice(6, 8)}`
        : null;
    const timeStr =
      asString(block.pta) ??
      asString(block.ptd) ??
      asString(block.wta) ??
      asString(block.wtd);
    const scheduledTime = ssd ? parseDarwinTime(ssd, timeStr) : null;

    const coaches: CoachLoadingEntry[] = [];
    const coachEntries = [
      ...asArray<unknown>(block.loading),
      ...asArray<unknown>(block.coachLoading),
    ];
    for (const cl of coachEntries) {
      if (!isObject(cl)) continue;
      const coachNumber =
        asString(cl.coachNumber) ??
        asString(cl.coach) ??
        asString(cl.number) ??
        "?";
      const pct = extractLoadingPct(cl);
      if (pct != null) {
        coaches.push({ coachNumber, loadingPct: pct });
      }
    }

    let totalLoadingPct =
      extractLoadingPct(block.loadingPercentage) ??
      extractLoadingPct(block.percentage) ??
      extractLoadingPct(block.avgLoading);
    if (totalLoadingPct == null && coaches.length > 0) {
      const sum = coaches.reduce((acc, c) => acc + c.loadingPct, 0);
      totalLoadingPct = Math.round(sum / coaches.length);
    }

    if (totalLoadingPct != null || coaches.length > 0) {
      results.push({
        rid,
        ssd,
        tiploc,
        scheduledTime,
        totalLoadingPct,
        coaches,
      });
    }
  }

  return results;
}

export function parseDarwinMessage(
  raw: string | Buffer,
): ParsedDarwinEvents | null {
  const payload = unwrapPayload(raw);
  if (!payload) return null;

  const tsStr = asString(payload.ts);
  const messageTs =
    tsStr && !Number.isNaN(Date.parse(tsStr)) ? new Date(tsStr) : new Date();

  const schedules: DarwinScheduleEvent[] = [];
  const trainStatuses: DarwinTrainStatusEvent[] = [];
  const formations: DarwinFormationEvent[] = [];
  const loadings: DarwinLoadingEvent[] = [];
  const deactivatedRids: string[] = [];

  const containers: JsonObject[] = [];
  if (isObject(payload.uR)) containers.push(payload.uR);
  if (isObject(payload.sR)) containers.push(payload.sR);
  if (
    containers.length === 0 &&
    (payload.TS ||
      payload.schedule ||
      payload.serviceLoading ||
      payload.formationLoading)
  ) {
    containers.push(payload);
  }

  for (const container of containers) {
    for (const s of asArray<unknown>(container.schedule)) {
      const parsed = parseScheduleNode(s);
      if (parsed) schedules.push(parsed);
    }

    for (const ts of asArray<unknown>(container.TS)) {
      const parsed = parseTsNode(ts);
      if (parsed) trainStatuses.push(parsed);
    }

    formations.push(...parseFormationNodes(container));
    loadings.push(...parseLoadingNodes(container));

    for (const deact of asArray<unknown>(container.deactivated)) {
      if (isObject(deact)) {
        const rid = asString(deact.rid);
        if (rid) deactivatedRids.push(rid);
      }
    }
  }

  return {
    messageTs,
    schedules,
    trainStatuses,
    formations,
    loadings,
    deactivatedRids,
  };
}
