import zlib from "node:zlib";
import { XMLParser } from "fast-xml-parser";
import type { CoachLoadingEntry, CoachMetaEntry } from "@/db/schema";
import { canonicalizeTocCode } from "@/lib/rail/operators";
import {
  isNonRailLocation,
  isOperationalNonStation,
} from "@/lib/rail/stations";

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
  hasPublicArr: boolean;
  hasPublicDep: boolean;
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
  suppressed: boolean;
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
  loadingCategory?: string | null;
  isTypical?: boolean;
  clear?: boolean;
}

export interface DarwinFormationEvent {
  rid: string;
  carriageCount: number | null;
  coaches?: CoachMetaEntry[];
}

export interface ParsedDarwinEvents {
  messageTs: Date;
  schedules: DarwinScheduleEvent[];
  trainStatuses: DarwinTrainStatusEvent[];
  formations: DarwinFormationEvent[];
  loadings: DarwinLoadingEvent[];
  typicalLoadings?: DarwinLoadingEvent[];
  deactivatedRids: string[];
}

type JsonObject = Record<string, unknown>;

const PASSENGER_STATUSES = new Set(["P", "1"]);
const PASSENGER_TRAIN_CATS = new Set([
  "OL",
  "OO",
  "OW",
  "XC",
  "XD",
  "XI",
  "XR",
  "XX",
  "XZ",
]);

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
 * handling both GMT (UTC+0) and BST (UTC+1) as well as DST fallback ambiguity.
 */
function ukLocalToUtc(
  year: number,
  month: number,
  day: number,
  hh: number,
  mm: number,
  ss: number,
  referenceAnchor?: Date | null,
): Date {
  const targetAsUtcMs = Date.UTC(year, month - 1, day, hh, mm, ss);
  const guess = new Date(targetAsUtcMs);
  const offset1 = getLondonPartsAsUtcMs(guess) - targetAsUtcMs;
  const candidate1 = new Date(targetAsUtcMs - offset1);
  const offset2 = getLondonPartsAsUtcMs(candidate1) - targetAsUtcMs;
  const resolved =
    offset2 !== 0 ? new Date(candidate1.getTime() - offset2) : candidate1;

  // Disambiguate autumn DST fallback hour (01:00–01:59) using referenceAnchor
  if (referenceAnchor) {
    const earlier = new Date(resolved.getTime() - 3_600_000);
    if (
      getLondonPartsAsUtcMs(earlier) === targetAsUtcMs &&
      earlier.getTime() >= referenceAnchor.getTime() - 10 * 60_000 &&
      Math.abs(earlier.getTime() - referenceAnchor.getTime()) <
        Math.abs(resolved.getTime() - referenceAnchor.getTime())
    ) {
      return earlier;
    }
  }

  return resolved;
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
  if (isObject(val)) {
    return asInt(val["#text"] ?? val.value);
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

const NON_PASSENGER_HEADCODE_RE = /^[0345678]/;
const TYPICAL_LOADING_VALUES = new Set([
  "typical",
  "historic",
  "historical",
  "average",
]);

function isTypicalLoadingNode(val: unknown): boolean {
  if (!isObject(val)) return false;
  for (const key of ["type", "@_type", "category", "loadingCategory", "src"]) {
    const raw = asString(val[key]);
    if (raw && TYPICAL_LOADING_VALUES.has(raw.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function extractLoadingPct(val: unknown): number | null {
  if (val == null) return null;
  let pct: number | null = null;
  if (typeof val === "number" || typeof val === "string") {
    pct = asInt(val);
  } else if (isObject(val)) {
    if (isTypicalLoadingNode(val)) return null;
    pct =
      asInt(val.value) ??
      asInt(val["#text"]) ??
      asInt(val._) ??
      asInt(val["$t"]) ??
      asInt(val.content) ??
      asInt(val.loadingValue) ??
      asInt(val.loadingPercentage) ??
      asInt(val.percentage) ??
      asInt(val.loading);
  }
  return pct != null && pct >= 0 && pct <= 100 ? pct : null;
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

  const candidate = ukLocalToUtc(
    year,
    month,
    day,
    hh,
    mm,
    ss,
    referenceAnchor,
  );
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
        referenceAnchor,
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
        referenceAnchor,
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

const darwinXmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  removeNSPrefix: true,
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

function parseXmlPayload(xmlText: string): JsonObject | null {
  try {
    const parsed = darwinXmlParser.parse(xmlText);
    if (!isObject(parsed)) return null;
    const root = parsed.Pport ?? parsed.pport ?? parsed;
    return isObject(root) ? root : null;
  } catch {
    return null;
  }
}

function unwrapPayload(raw: string | Buffer): JsonObject | null {
  let buf: Buffer | null = null;
  if (Buffer.isBuffer(raw)) {
    buf =
      raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b
        ? zlib.gunzipSync(raw)
        : raw;
  }

  const text = (buf ? buf.toString("utf8") : (raw as string)).trim();
  if (!text) return null;

  if (text.startsWith("<")) {
    return parseXmlPayload(text);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (!isObject(parsed)) return null;

  if (typeof parsed.bytes === "string") {
    const trimmedBytes = parsed.bytes.trim();
    if (!trimmedBytes) return null;

    if (trimmedBytes.startsWith("{")) {
      try {
        const inner = JSON.parse(trimmedBytes);
        return isObject(inner) ? inner : null;
      } catch {
        return null;
      }
    }

    if (trimmedBytes.startsWith("<")) {
      return parseXmlPayload(trimmedBytes);
    }

    try {
      let decoded = Buffer.from(trimmedBytes, "base64");
      if (decoded.length >= 2 && decoded[0] === 0x1f && decoded[1] === 0x8b) {
        decoded = zlib.gunzipSync(decoded);
      }
      const decodedText = decoded.toString("utf8").trim();
      if (decodedText.startsWith("<")) {
        return parseXmlPayload(decodedText);
      }
      if (decodedText.startsWith("{")) {
        const inner = JSON.parse(decodedText);
        return isObject(inner) ? inner : null;
      }
    } catch {
      return null;
    }

    return null;
  }

  return parsed;
}

function parseScheduleNode(rawSched: unknown): DarwinScheduleEvent | null {
  if (!isObject(rawSched)) return null;
  const rid = asString(rawSched.rid);
  const uid = asString(rawSched.uid);
  const ssd = asString(rawSched.ssd);
  const tocCode = canonicalizeTocCode(asString(rawSched.toc));
  if (!rid || !uid || !ssd) return null;

  const deleted = asBool(rawSched.deleted);
  const isActive =
    rawSched.isActive === undefined ||
    rawSched.isActive === true ||
    rawSched.isActive === "true";

  const trainCat = asString(rawSched.trainCat)?.toUpperCase() ?? null;
  const status = asString(rawSched.status)?.toUpperCase() ?? null;
  const isCharter = asBool(rawSched.isCharter);

  const isPassengerRaw = rawSched.isPassengerSvc;
  const isPassengerFlag =
    isPassengerRaw === undefined ||
    isPassengerRaw === true ||
    isPassengerRaw === "true";

  const headcode = asString(rawSched.trainId);
  const isNonPassengerHeadcode =
    headcode != null && NON_PASSENGER_HEADCODE_RE.test(headcode.trim());

  // Strictly permit passenger schedules per RDG P75301004 / CIF Train Status & trainCat
  let isPassenger =
    isPassengerFlag &&
    !isCharter &&
    !isNonPassengerHeadcode &&
    (status == null || PASSENGER_STATUSES.has(status)) &&
    (trainCat == null || PASSENGER_TRAIN_CATS.has(trainCat));

  let cancelReasonCode = extractReasonCode(rawSched.cancelReason);

  // Establish overnight anchor from operational origin if present
  let anchor: Date | null = null;
  for (const opor of asArray<unknown>(rawSched.OPOR)) {
    if (!isObject(opor)) continue;
    const oporTime = asString(opor.wtd) ?? asString(opor.ptd);
    if (oporTime) {
      anchor = parseDarwinTime(ssd, oporTime);
      if (anchor) break;
    }
  }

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

  // Sort raw points so OR is parsed first to establish the anchor for overnight trains
  const orderRank = (t: "OR" | "IP" | "DT") =>
    t === "OR" ? 0 : t === "IP" ? 1 : 2;
  rawPoints.sort((a, b) => orderRank(a.type) - orderRank(b.type));

  for (const pt of rawPoints) {
    const tpl = asString(pt.node.tpl)?.toUpperCase();
    if (!tpl || isOperationalNonStation(tpl)) continue;
    const ptaStr = asString(pt.node.pta);
    const ptdStr = asString(pt.node.ptd);
    // Operational non-public calling points omit both public arrival and departure times
    if (!ptaStr && !ptdStr) continue;
    if (cancelReasonCode == null) {
      cancelReasonCode = extractReasonCode(pt.node.cancelReason);
    }
    const arrStr =
      pt.type === "OR"
        ? null
        : pt.type === "IP"
          ? ptaStr
          : (ptaStr ?? asString(pt.node.wta));
    const depStr =
      pt.type === "DT"
        ? null
        : pt.type === "IP"
          ? ptdStr
          : (ptdStr ?? asString(pt.node.wtd));
    const scheduledArr = parseDarwinTime(ssd, arrStr, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, depStr, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;
    const stopCancelled = asBool(pt.node.can) || asBool(pt.node.canc);

    stops.push({
      stopSeq: stops.length,
      tiploc: tpl,
      stopType: pt.type,
      scheduledArr,
      scheduledDep,
      isCancelled: stopCancelled || deleted,
      loadingPct: null,
    });
  }

  // Sort stops chronologically by scheduled time; use OR/IP/DT only as tie-breaker
  stops.sort((a, b) => {
    const timeA = (a.scheduledArr ?? a.scheduledDep)?.getTime() ?? null;
    const timeB = (b.scheduledArr ?? b.scheduledDep)?.getTime() ?? null;
    if (timeA != null && timeB != null && timeA !== timeB) {
      return timeA - timeB;
    }
    return orderRank(a.stopType) - orderRank(b.stopType);
  });
  stops.forEach((s, idx) => {
    s.stopSeq = idx;
  });

  if (
    stops.length >= 2 &&
    (isNonRailLocation(stops[0].tiploc) ||
      isNonRailLocation(stops[stops.length - 1].tiploc))
  ) {
    isPassenger = false;
  }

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
  let lateReasonCode =
    extractReasonCode(rawTs.LateReason) ?? extractReasonCode(rawTs.lateReason);
  const cancelReasonCode = extractReasonCode(rawTs.cancelReason);

  const locations: DarwinLocationUpdate[] = [];
  let anchor: Date | null = null;
  let maxLength: number | null = null;

  for (const loc of asArray<unknown>(rawTs.Location)) {
    if (!isObject(loc)) continue;
    const tpl = asString(loc.tpl)?.toUpperCase();
    if (!tpl) continue;

    if (lateReasonCode == null) {
      lateReasonCode =
        extractReasonCode(loc.LateReason) ?? extractReasonCode(loc.lateReason);
    }

    const length = asInt(loc.length);
    if (length != null && length > 0) {
      maxLength = Math.max(maxLength ?? 0, length);
    }

    const pubArrRaw = asString(loc.pta);
    const pubDepRaw = asString(loc.ptd);
    const schedArrRaw = pubArrRaw ?? asString(loc.wta);
    const schedDepRaw = pubDepRaw ?? asString(loc.wtd);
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

    const suppressed = asBool(loc.suppr);
    const hasActualCall = arrInfo.isActual || depInfo.isActual;
    const platSuppressed =
      suppressed ||
      (isObject(loc.plat) &&
        (asBool(loc.plat.platsup) ||
          (!hasActualCall && asBool(loc.plat.cisPlatsup))));
    const platRaw = platSuppressed
      ? null
      : isObject(loc.plat)
        ? (asString(loc.plat.value) ??
          asString(loc.plat["#text"]) ??
          asString(loc.plat._) ??
          asString(loc.plat.content))
        : asString(loc.plat);
    const isCancelled = asBool(loc.canc) || asBool(loc.can);

    locations.push({
      tiploc: tpl,
      scheduledArrRaw: schedArrRaw,
      scheduledDepRaw: schedDepRaw,
      hasPublicArr: Boolean(pubArrRaw),
      hasPublicDep: Boolean(pubDepRaw),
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
      suppressed,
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

function extractFormationCoaches(form: JsonObject): {
  count: number;
  coaches: CoachMetaEntry[];
} {
  const rawList = Array.isArray(form.coaches)
    ? form.coaches
    : isObject(form.coaches)
      ? asArray<unknown>(form.coaches.coach)
      : asArray<unknown>(form.coach);

  const coaches: CoachMetaEntry[] = [];
  for (const raw of rawList) {
    if (!isObject(raw)) continue;
    const coachNumber =
      asString(raw.coachNumber) ??
      asString(raw.number) ??
      asString(raw.coach);
    if (!coachNumber) continue;
    const coachClass = asString(raw.coachClass) ?? asString(raw.class);
    let toiletType: string | null = null;
    let toiletStatus: string | null = null;
    if (isObject(raw.toilet)) {
      toiletType =
        asString(raw.toilet["#text"]) ??
        asString(raw.toilet.value) ??
        asString(raw.toilet.type);
      toiletStatus = asString(raw.toilet.status);
    } else {
      toiletType = asString(raw.toilet);
    }
    coaches.push({
      coachNumber,
      ...(coachClass ? { coachClass } : {}),
      ...(toiletType ? { toiletType } : {}),
      ...(toiletStatus ? { toiletStatus } : {}),
    });
  }
  return { count: rawList.length, coaches };
}

function parseFormationNodes(container: JsonObject): DarwinFormationEvent[] {
  const results: DarwinFormationEvent[] = [];
  for (const sf of asArray<unknown>(container.scheduleFormations)) {
    if (!isObject(sf)) continue;
    const rid = asString(sf.rid);
    if (!rid) continue;
    let bestCount: number | null = null;
    let bestCoaches: CoachMetaEntry[] = [];
    for (const form of asArray<unknown>(sf.formation)) {
      if (!isObject(form)) continue;
      const extracted = extractFormationCoaches(form);
      if (extracted.count > 0 && extracted.count >= (bestCount ?? 0)) {
        bestCount = extracted.count;
        bestCoaches = extracted.coaches;
      }
    }
    if (bestCount != null) {
      results.push({
        rid,
        carriageCount: bestCount,
        ...(bestCoaches.length > 0 ? { coaches: bestCoaches } : {}),
      });
    }
  }
  for (const form of asArray<unknown>(container.formation)) {
    if (!isObject(form)) continue;
    const rid = asString(form.rid);
    if (!rid) continue;
    const extracted = extractFormationCoaches(form);
    if (extracted.count > 0) {
      results.push({
        rid,
        carriageCount: extracted.count,
        ...(extracted.coaches.length > 0 ? { coaches: extracted.coaches } : {}),
      });
    }
  }
  return results;
}

function extractLoadingPctIgnoringTypical(val: unknown): number | null {
  if (val == null) return null;
  let pct: number | null = null;
  if (typeof val === "number" || typeof val === "string") {
    pct = asInt(val);
  } else if (isObject(val)) {
    pct =
      asInt(val.value) ??
      asInt(val["#text"]) ??
      asInt(val._) ??
      asInt(val["$t"]) ??
      asInt(val.content) ??
      asInt(val.loadingValue) ??
      asInt(val.loadingPercentage) ??
      asInt(val.percentage) ??
      asInt(val.loading);
  }
  return pct != null && pct >= 0 && pct <= 100 ? pct : null;
}

function parseLoadingNodes(container: JsonObject): {
  live: DarwinLoadingEvent[];
  typical: DarwinLoadingEvent[];
} {
  const results: DarwinLoadingEvent[] = [];
  const typicalResults: DarwinLoadingEvent[] = [];
  const formBlocks = asArray<unknown>(container.formationLoading).map((b) => ({
    block: b,
    isFormationLoading: true,
  }));
  const otherBlocks = [
    ...asArray<unknown>(container.serviceLoading),
    ...asArray<unknown>(container.loading),
  ].map((b) => ({ block: b, isFormationLoading: false }));

  let anchor: Date | null = null;
  for (const { block, isFormationLoading } of [...formBlocks, ...otherBlocks]) {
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
    const scheduledTime: Date | null = ssd
      ? parseDarwinTime(ssd, timeStr, anchor)
      : null;
    if (!anchor && scheduledTime) anchor = scheduledTime;

    const loadingCategory =
      asString(block.loadingCategory) ??
      asString(block.category) ??
      (isObject(block.loadingCategory)
        ? asString(block.loadingCategory["#text"] ?? block.loadingCategory.value)
        : null);

    const blockIsTypical =
      isTypicalLoadingNode(block) ||
      isTypicalLoadingNode(block.loadingPercentage) ||
      isTypicalLoadingNode(block.percentage);

    const coaches: CoachLoadingEntry[] = [];
    const typicalCoaches: CoachLoadingEntry[] = [];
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
      const pct = extractLoadingPctIgnoringTypical(cl);
      if (pct != null) {
        if (blockIsTypical || isTypicalLoadingNode(cl)) {
          typicalCoaches.push({ coachNumber, loadingPct: pct });
        } else {
          coaches.push({ coachNumber, loadingPct: pct });
        }
      }
    }

    if (blockIsTypical) {
      let typTotal =
        extractLoadingPctIgnoringTypical(block.loadingPercentage) ??
        extractLoadingPctIgnoringTypical(block.percentage);
      if (typTotal == null && typicalCoaches.length > 0) {
        typTotal = Math.round(
          typicalCoaches.reduce((acc, c) => acc + c.loadingPct, 0) /
            typicalCoaches.length,
        );
      }
      if (typTotal != null || typicalCoaches.length > 0) {
        typicalResults.push({
          rid,
          ssd,
          tiploc,
          scheduledTime,
          totalLoadingPct: typTotal,
          coaches: typicalCoaches,
          loadingCategory,
          isTypical: true,
        });
      }
      continue;
    }

    let totalLoadingPct =
      extractLoadingPct(block.loadingPercentage) ??
      extractLoadingPct(block.percentage);
    if (totalLoadingPct == null && coaches.length > 0) {
      const sum = coaches.reduce((acc, c) => acc + c.loadingPct, 0);
      totalLoadingPct = Math.round(sum / coaches.length);
    }

    const hasCoachOrLoadingField =
      block.loading !== undefined ||
      block.coachLoading !== undefined ||
      block.loadingPercentage !== undefined ||
      block.percentage !== undefined;

    if (totalLoadingPct != null || coaches.length > 0 || loadingCategory != null) {
      if (totalLoadingPct != null || coaches.length > 0) {
        results.push({
          rid,
          ssd,
          tiploc,
          scheduledTime,
          totalLoadingPct,
          coaches,
          ...(loadingCategory ? { loadingCategory } : {}),
        });
      } else if (loadingCategory) {
        typicalResults.push({
          rid,
          ssd,
          tiploc,
          scheduledTime,
          totalLoadingPct: null,
          coaches: [],
          loadingCategory,
          isTypical: true,
        });
      }
    } else if (isFormationLoading && tiploc && !hasCoachOrLoadingField) {
      // Truly empty formationLoading element clears previously reported loading at this location
      results.push({
        rid,
        ssd,
        tiploc,
        scheduledTime,
        totalLoadingPct: null,
        coaches: [],
        clear: true,
      });
    }
  }

  return { live: results, typical: typicalResults };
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
  const typicalLoadings: DarwinLoadingEvent[] = [];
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
    const parsedLoadings = parseLoadingNodes(container);
    loadings.push(...parsedLoadings.live);
    typicalLoadings.push(...parsedLoadings.typical);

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
    ...(typicalLoadings.length > 0 ? { typicalLoadings } : {}),
    deactivatedRids,
  };
}
