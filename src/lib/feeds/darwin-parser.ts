import type { CoachLoadingEntry } from "@/db/schema";

export interface DarwinScheduleStop {
  stopSeq: number;
  tiploc: string;
  stopType: "OR" | "IP" | "DT";
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  isCancelled: boolean;
}

export interface DarwinScheduleEvent {
  rid: string;
  uid: string;
  headcode: string | null;
  ssd: string;
  tocCode: string;
  isPassenger: boolean;
  cancelReasonCode: number | null;
  stops: DarwinScheduleStop[];
}

export interface DarwinLocationUpdate {
  tiploc: string;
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

/**
 * Parses a Darwin HH:MM or HH:MM:SS time against an SSD date (YYYY-MM-DD).
 * Handles UK rail midnight crossover: if a time is >6 hours before the reference anchor,
 * it belongs to the next calendar day.
 */
export function parseDarwinTime(
  ssd: string,
  timeStr: string | null | undefined,
  referenceAnchor?: Date | null,
): Date | null {
  if (!timeStr || !/^\d{4}-\d{2}-\d{2}$/.test(ssd)) return null;
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!match) return null;

  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = Number(match[3] ?? "0");
  if (hh > 23 || mm > 59 || ss > 59) return null;

  const base = new Date(`${ssd}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return null;

  const candidate = new Date(
    Date.UTC(
      base.getUTCFullYear(),
      base.getUTCMonth(),
      base.getUTCDate(),
      hh,
      mm,
      ss,
    ),
  );

  // Overnight rail rollover check (trains starting late evening and arriving after 00:00)
  if (referenceAnchor) {
    const diffMs = candidate.getTime() - referenceAnchor.getTime();
    if (diffMs < -6 * 3600 * 1000) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }
  }

  return candidate;
}

function extractTimeObject(
  node: unknown,
  ssd: string,
  anchor?: Date | null,
): { time: Date | null; isActual: boolean } {
  if (!isObject(node)) return { time: null, isActual: false };
  const at = asString(node.at);
  if (at) {
    return { time: parseDarwinTime(ssd, at, anchor), isActual: true };
  }
  const et = asString(node.et);
  if (et) {
    return { time: parseDarwinTime(ssd, et, anchor), isActual: false };
  }
  return { time: null, isActual: false };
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
  const tocCode = asString(rawSched.toc) ?? "UNK";
  if (!rid || !uid || !ssd) return null;

  const isPassengerRaw = rawSched.isPassengerSvc;
  const isPassenger =
    isPassengerRaw === undefined ||
    isPassengerRaw === true ||
    isPassengerRaw === "true";

  const headcode = asString(rawSched.trainId);
  const cancelReasonCode = extractReasonCode(rawSched.cancelReason);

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

  // Fallback for schedules using OPOR/OPIP/OPDT if public calling points absent
  if (rawPoints.length === 0) {
    for (const node of asArray<unknown>(rawSched.OPOR)) {
      if (isObject(node)) rawPoints.push({ type: "OR", node });
    }
    for (const node of asArray<unknown>(rawSched.OPIP)) {
      if (isObject(node)) rawPoints.push({ type: "IP", node });
    }
    for (const node of asArray<unknown>(rawSched.OPDT)) {
      if (isObject(node)) rawPoints.push({ type: "DT", node });
    }
  }

  const stops: DarwinScheduleStop[] = [];
  let anchor: Date | null = null;

  for (const pt of rawPoints) {
    const tpl = asString(pt.node.tpl)?.toUpperCase();
    if (!tpl) continue;
    const arrStr = asString(pt.node.pta) ?? asString(pt.node.wta);
    const depStr = asString(pt.node.ptd) ?? asString(pt.node.wtd);
    const scheduledArr = parseDarwinTime(ssd, arrStr, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, depStr, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;
    const isCancelled =
      pt.node.can === true || pt.node.can === "true" || pt.node.canc === true;

    stops.push({
      stopSeq: stops.length,
      tiploc: tpl,
      stopType: pt.type,
      scheduledArr,
      scheduledDep,
      isCancelled,
    });
  }

  // Sort stops chronologically when origin/intermediate/dest arrive separately
  stops.sort((a, b) => {
    const orderRank = (t: "OR" | "IP" | "DT") =>
      t === "OR" ? 0 : t === "IP" ? 1 : 2;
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
    tocCode: tocCode.toUpperCase(),
    isPassenger,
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

  for (const loc of asArray<unknown>(rawTs.Location)) {
    if (!isObject(loc)) continue;
    const tpl = asString(loc.tpl)?.toUpperCase();
    if (!tpl) continue;

    const schedArrStr = asString(loc.pta) ?? asString(loc.wta);
    const schedDepStr = asString(loc.ptd) ?? asString(loc.wtd);
    const scheduledArr = parseDarwinTime(ssd, schedArrStr, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, schedDepStr, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;

    const arrInfo = extractTimeObject(loc.arr, ssd, anchor);
    const depInfo = extractTimeObject(loc.dep, ssd, anchor);

    const platRaw = isObject(loc.plat)
      ? asString(loc.plat.value) ?? asString(loc.plat["#text"])
      : asString(loc.plat);
    const length = asInt(loc.length);
    const isCancelled =
      loc.canc === true ||
      loc.canc === "true" ||
      loc.can === true ||
      loc.can === "true";

    locations.push({
      tiploc: tpl,
      scheduledArr,
      scheduledDep,
      actualArr: arrInfo.time,
      actualDep: depInfo.time,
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
    ...asArray<unknown>(container.loading),
  ];

  for (const block of loadingBlocks) {
    if (!isObject(block)) continue;
    const rid = asString(block.rid);
    if (!rid) continue;
    const tiploc = asString(block.tpl)?.toUpperCase() ?? null;
    const ssd = rid.length >= 8 ? `${rid.slice(0, 4)}-${rid.slice(4, 6)}-${rid.slice(6, 8)}` : null;
    const timeStr = asString(block.pta) ?? asString(block.ptd) ?? asString(block.wta);
    const scheduledTime = ssd ? parseDarwinTime(ssd, timeStr) : null;

    const coaches: CoachLoadingEntry[] = [];
    for (const cl of asArray<unknown>(block.coachLoading)) {
      if (!isObject(cl)) continue;
      const coachNumber = asString(cl.coachNumber) ?? asString(cl.coach) ?? "?";
      const pct = asInt(cl.value) ?? asInt(cl["#text"]) ?? asInt(cl.loading);
      if (pct != null && pct >= 0 && pct <= 200) {
        coaches.push({ coachNumber, loadingPct: pct });
      }
    }

    let totalLoadingPct = asInt(block.loadingPercentage) ?? asInt(block.percentage);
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

export function parseDarwinMessage(raw: string | Buffer): ParsedDarwinEvents | null {
  const payload = unwrapPayload(raw);
  if (!payload) return null;

  const tsStr = asString(payload.ts);
  const messageTs = tsStr && !Number.isNaN(Date.parse(tsStr))
    ? new Date(tsStr)
    : new Date();

  const schedules: DarwinScheduleEvent[] = [];
  const trainStatuses: DarwinTrainStatusEvent[] = [];
  const formations: DarwinFormationEvent[] = [];
  const loadings: DarwinLoadingEvent[] = [];
  const deactivatedRids: string[] = [];

  const containers: JsonObject[] = [];
  if (isObject(payload.uR)) containers.push(payload.uR);
  if (isObject(payload.sR)) containers.push(payload.sR);
  if (containers.length === 0 && (payload.TS || payload.schedule)) {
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
