import type { Readable } from "node:stream";
import zlib from "node:zlib";
import { XMLParser } from "fast-xml-parser";
import { asArray, parseDarwinTime } from "@/lib/feeds/darwin-parser";
import { canonicalizeTocCode, isExcludedToc } from "@/lib/rail/operators";
import {
  isNonRailLocation,
  isOperationalNonStation,
} from "@/lib/rail/stations";

export interface ParsedDarwinTimetableStop {
  stopSeq: number;
  tiploc: string;
  stopType: "OR" | "IP" | "DT";
  scheduledArr: Date | null;
  scheduledDep: Date | null;
  platform: string | null;
  isCancelled: boolean;
}

export interface ParsedDarwinTimetableJourney {
  rid: string;
  uid: string;
  headcode: string | null;
  ssd: string;
  tocCode: string;
  originTiploc: string;
  destTiploc: string;
  scheduledDeparture: Date | null;
  scheduledArrival: Date | null;
  scheduledDurationMin: number | null;
  stops: ParsedDarwinTimetableStop[];
}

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
const PASSENGER_STATUSES = new Set(["P", "1"]);
const NON_PASSENGER_HEADCODE_RE = /^[0345678]/;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) =>
    name === "OR" || name === "IP" || name === "DT" || name === "OPOR",
  parseAttributeValue: false,
  trimValues: true,
});

function attrStr(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const raw = obj[`@_${key}`];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function attrBool(obj: Record<string, unknown>, key: string): boolean {
  const raw = obj[`@_${key}`];
  return raw === "true" || raw === true;
}

function computeDurationMinutes(
  start: Date | null,
  end: Date | null,
): number | null {
  if (!start || !end) return null;
  const mins = Math.round((end.getTime() - start.getTime()) / 60_000);
  return mins >= 1 && mins <= 1440 ? mins : null;
}

/**
 * Parses a single `<Journey>...</Journey>` element from a Darwin PPTimetable XML file.
 * Returns null for freight, empty coaching stock, charter, inactive, or non-rail services.
 */
export function parseDarwinJourneyXml(
  journeyXml: string,
): ParsedDarwinTimetableJourney | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = xmlParser.parse(journeyXml) as Record<string, unknown>;
  } catch {
    return null;
  }

  const node = (parsed.Journey ?? parsed.journey) as
    | Record<string, unknown>
    | undefined;
  if (!node || typeof node !== "object") return null;

  if (attrBool(node, "deleted") || attrBool(node, "isCharter")) return null;
  const isActiveRaw = node["@_isActive"];
  if (isActiveRaw === "false" || isActiveRaw === false) return null;
  const isPassRaw = node["@_isPassengerSvc"];
  if (isPassRaw === "false" || isPassRaw === false) return null;

  const rid = attrStr(node, "rid");
  const uid = attrStr(node, "uid")?.toUpperCase();
  const ssd = attrStr(node, "ssd");
  const rawToc = attrStr(node, "toc");
  if (!rid || !uid || !ssd || !rawToc) return null;

  const tocCode = canonicalizeTocCode(rawToc);
  if (isExcludedToc(tocCode)) return null;

  const trainCat = attrStr(node, "trainCat")?.toUpperCase() ?? null;
  if (trainCat && !PASSENGER_TRAIN_CATS.has(trainCat)) return null;

  const status = attrStr(node, "status")?.toUpperCase() ?? null;
  if (status && !PASSENGER_STATUSES.has(status)) return null;

  const headcode = attrStr(node, "trainId");
  if (headcode && NON_PASSENGER_HEADCODE_RE.test(headcode)) return null;

  let anchor: Date | null = null;
  for (const opor of asArray<Record<string, unknown>>(node.OPOR)) {
    if (!opor || typeof opor !== "object") continue;
    const t = attrStr(opor, "wtd") ?? attrStr(opor, "ptd");
    if (t) {
      anchor = parseDarwinTime(ssd, t);
      if (anchor) break;
    }
  }

  const rawPoints: Array<{
    type: "OR" | "IP" | "DT";
    pt: Record<string, unknown>;
  }> = [];
  for (const pt of asArray<Record<string, unknown>>(node.OR)) {
    if (pt && typeof pt === "object") rawPoints.push({ type: "OR", pt });
  }
  for (const pt of asArray<Record<string, unknown>>(node.IP)) {
    if (pt && typeof pt === "object") rawPoints.push({ type: "IP", pt });
  }
  for (const pt of asArray<Record<string, unknown>>(node.DT)) {
    if (pt && typeof pt === "object") rawPoints.push({ type: "DT", pt });
  }

  if (rawPoints.length < 2) return null;

  const orderRank = (t: "OR" | "IP" | "DT") =>
    t === "OR" ? 0 : t === "IP" ? 1 : 2;
  rawPoints.sort((a, b) => orderRank(a.type) - orderRank(b.type));

  const stops: ParsedDarwinTimetableStop[] = [];
  for (const { type, pt } of rawPoints) {
    const tpl = attrStr(pt, "tpl")?.toUpperCase();
    if (!tpl || isOperationalNonStation(tpl)) continue;

    const pta = attrStr(pt, "pta");
    const ptd = attrStr(pt, "ptd");
    if (!pta && !ptd) continue;

    const arrStr =
      type === "OR" ? null : type === "IP" ? pta : (pta ?? attrStr(pt, "wta"));
    const depStr =
      type === "DT" ? null : type === "IP" ? ptd : (ptd ?? attrStr(pt, "wtd"));

    const scheduledArr = parseDarwinTime(ssd, arrStr, anchor);
    if (!anchor && scheduledArr) anchor = scheduledArr;
    const scheduledDep = parseDarwinTime(ssd, depStr, anchor);
    if (!anchor && scheduledDep) anchor = scheduledDep;

    const platform = attrBool(pt, "platsup") ? null : attrStr(pt, "plat");
    const isCancelled = attrBool(pt, "can") || attrBool(pt, "canc");

    stops.push({
      stopSeq: stops.length,
      tiploc: tpl,
      stopType: type,
      scheduledArr,
      scheduledDep,
      platform,
      isCancelled,
    });
  }

  if (stops.length < 2) return null;

  stops.sort((a, b) => {
    const tA = (a.scheduledArr ?? a.scheduledDep)?.getTime() ?? null;
    const tB = (b.scheduledArr ?? b.scheduledDep)?.getTime() ?? null;
    if (tA != null && tB != null && tA !== tB) return tA - tB;
    return orderRank(a.stopType) - orderRank(b.stopType);
  });
  stops.forEach((s, idx) => {
    s.stopSeq = idx;
  });

  const first = stops[0];
  const last = stops[stops.length - 1];
  if (isNonRailLocation(first.tiploc) || isNonRailLocation(last.tiploc)) {
    return null;
  }
  if (first.tiploc === last.tiploc && stops.length < 3) {
    return null;
  }

  const scheduledDeparture = first.scheduledDep ?? first.scheduledArr;
  const scheduledArrival = last.scheduledArr ?? last.scheduledDep;

  return {
    rid,
    uid,
    headcode,
    ssd,
    tocCode,
    originTiploc: first.tiploc,
    destTiploc: last.tiploc,
    scheduledDeparture,
    scheduledArrival,
    scheduledDurationMin: computeDurationMinutes(
      scheduledDeparture,
      scheduledArrival,
    ),
    stops,
  };
}

/**
 * Streams a gzipped Darwin PPTimetable XML file and yields passenger `<Journey>` entries
 * without buffering the entire XML file in memory.
 */
export async function* parseDarwinTimetableStream(
  gzipStream: Readable,
): AsyncGenerator<ParsedDarwinTimetableJourney> {
  const gunzip = zlib.createGunzip();
  gzipStream.on("error", (err) => gunzip.destroy(err));
  gzipStream.pipe(gunzip);

  let buffer = "";
  try {
    for await (const chunk of gunzip) {
      buffer += typeof chunk === "string" ? chunk : (chunk as Buffer).toString("utf8");

      while (true) {
        const startIdx = buffer.indexOf("<Journey ");
        if (startIdx === -1) {
          // Keep tail in case "<Journey " is split across chunks
          if (buffer.length > 16) {
            buffer = buffer.slice(-16);
          }
          break;
        }
        const endIdx = buffer.indexOf("</Journey>", startIdx);
        if (endIdx === -1) {
          if (startIdx > 0) {
            buffer = buffer.slice(startIdx);
          }
          break;
        }

        const journeyXml = buffer.slice(startIdx, endIdx + "</Journey>".length);
        buffer = buffer.slice(endIdx + "</Journey>".length);

        const parsed = parseDarwinJourneyXml(journeyXml);
        if (parsed) {
          yield parsed;
        }
      }
    }
  } finally {
    gunzip.destroy();
    gzipStream.destroy();
  }
}
