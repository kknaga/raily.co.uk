import readline from "node:readline";
import type { Readable } from "node:stream";
import zlib from "node:zlib";
import { canonicalizeTocCode, isExcludedToc } from "@/lib/rail/operators";
import {
  isNonRailLocation,
  isOperationalNonStation,
} from "@/lib/rail/stations";

export interface NwrTimetableHeader {
  kind: "header";
  type: "full" | "update" | "unknown";
  sequence: number | null;
  timestamp: number | null;
}

export interface NwrScheduleDeleteEvent {
  kind: "delete";
  uid: string;
  startDate: string;
  stpIndicator: string;
}

export interface NwrScheduleCancelEvent {
  kind: "cancel";
  uid: string;
  startDate: string;
  endDate: string;
  daysMask: string;
  stpIndicator: "C";
  bankHolidayRunning: string | null;
}

export interface NwrScheduleStop {
  stopSeq: number;
  tiploc: string;
  arrHhmm: string | null;
  depHhmm: string | null;
  platform: string | null;
}

export interface NwrScheduleUpsertEvent {
  kind: "upsert";
  uid: string;
  startDate: string;
  endDate: string;
  daysMask: string;
  stpIndicator: "P" | "O" | "N";
  bankHolidayRunning: string | null;
  headcode: string | null;
  tocCode: string;
  trainCategory: string | null;
  originTiploc: string;
  destTiploc: string;
  depTimeHhmm: string | null;
  arrTimeHhmm: string | null;
  durationMin: number | null;
  stops: NwrScheduleStop[];
}

export type ParsedNwrScheduleEvent =
  | NwrTimetableHeader
  | NwrScheduleDeleteEvent
  | NwrScheduleCancelEvent
  | NwrScheduleUpsertEvent;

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

function cleanStr(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normalizes a NWR CIF/JSON time string ("0815" or "0815H") into 4-digit "HHMM".
 */
export function parseNwrHhmm(raw: unknown): string | null {
  const s = cleanStr(raw);
  if (!s) return null;
  const match = /^(\d{2})(\d{2})H?$/i.exec(s);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh > 23 || mm > 59) return null;
  return `${match[1]}${match[2]}`;
}

export function computeHhmmDurationMin(
  depHhmm: string | null,
  arrHhmm: string | null,
): number | null {
  if (!depHhmm || !arrHhmm) return null;
  const depM = /^(\d{2})(\d{2})$/.exec(depHhmm);
  const arrM = /^(\d{2})(\d{2})$/.exec(arrHhmm);
  if (!depM || !arrM) return null;

  const depMins = Number(depM[1]) * 60 + Number(depM[2]);
  let arrMins = Number(arrM[1]) * 60 + Number(arrM[2]);
  if (arrMins < depMins) {
    arrMins += 1440;
  }
  const diff = arrMins - depMins;
  return diff >= 1 && diff <= 1440 ? diff : null;
}

function isValidDateStr(s: string | null): s is string {
  return Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
}

function isValidDaysMask(s: string | null): s is string {
  return Boolean(s && /^[01]{7}$/.test(s));
}

/**
 * Parses a single NDJSON line from NWR Schedule (`CIF_ALL_*_toc-*.json.gz`).
 * Returns null for TiplocV1, JsonAssociationV1, EOF, freight/ECS, or expired records.
 */
export function parseNwrScheduleLine(
  line: string,
  minEndDate?: string,
): ParsedNwrScheduleEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (obj.JsonTimetableV1 && typeof obj.JsonTimetableV1 === "object") {
    const hdr = obj.JsonTimetableV1 as Record<string, unknown>;
    const meta =
      hdr.Metadata && typeof hdr.Metadata === "object"
        ? (hdr.Metadata as Record<string, unknown>)
        : null;
    const rawType = cleanStr(meta?.type)?.toLowerCase();
    const seqRaw = meta?.sequence;
    const sequence =
      typeof seqRaw === "number" && Number.isFinite(seqRaw) ? seqRaw : null;
    const tsRaw = hdr.timestamp;
    const timestamp =
      typeof tsRaw === "number" && Number.isFinite(tsRaw) ? tsRaw : null;

    return {
      kind: "header",
      type:
        rawType === "full"
          ? "full"
          : rawType === "update"
            ? "update"
            : "unknown",
      sequence,
      timestamp,
    };
  }

  if (!obj.JsonScheduleV1 || typeof obj.JsonScheduleV1 !== "object") {
    return null;
  }

  const sc = obj.JsonScheduleV1 as Record<string, unknown>;
  const uid = cleanStr(sc.CIF_train_uid)?.toUpperCase();
  const startDate = cleanStr(sc.schedule_start_date);
  const stpIndicator = cleanStr(sc.CIF_stp_indicator)?.toUpperCase();
  const txType = cleanStr(sc.transaction_type);

  if (!uid || !isValidDateStr(startDate) || !stpIndicator) {
    return null;
  }

  if (txType === "Delete") {
    return {
      kind: "delete",
      uid,
      startDate,
      stpIndicator,
    };
  }

  if (txType !== "Create") return null;

  const endDate = cleanStr(sc.schedule_end_date);
  const daysMask = cleanStr(sc.schedule_days_runs);
  if (!isValidDateStr(endDate) || !isValidDaysMask(daysMask)) {
    return null;
  }
  if (minEndDate && endDate < minEndDate) {
    return null;
  }

  const bankHolidayRunning = cleanStr(sc.CIF_bank_holiday_running);

  if (stpIndicator === "C") {
    return {
      kind: "cancel",
      uid,
      startDate,
      endDate,
      daysMask,
      stpIndicator: "C",
      bankHolidayRunning,
    };
  }

  if (stpIndicator !== "P" && stpIndicator !== "O" && stpIndicator !== "N") {
    return null;
  }

  const trainStatus = cleanStr(sc.train_status)?.toUpperCase();
  if (!trainStatus || !PASSENGER_STATUSES.has(trainStatus)) {
    return null;
  }

  const rawToc = cleanStr(sc.atoc_code);
  if (!rawToc) return null;
  const tocCode = canonicalizeTocCode(rawToc);
  if (isExcludedToc(tocCode)) return null;

  const segment =
    sc.schedule_segment && typeof sc.schedule_segment === "object"
      ? (sc.schedule_segment as Record<string, unknown>)
      : null;
  if (!segment) return null;

  const trainCategory = cleanStr(segment.CIF_train_category)?.toUpperCase() ?? null;
  if (trainCategory && !PASSENGER_TRAIN_CATS.has(trainCategory)) {
    return null;
  }

  const headcode = cleanStr(segment.signalling_id);
  if (headcode && NON_PASSENGER_HEADCODE_RE.test(headcode)) {
    return null;
  }

  const rawLocs = Array.isArray(segment.schedule_location)
    ? (segment.schedule_location as Array<Record<string, unknown>>)
    : [];
  if (rawLocs.length < 2) return null;

  const stops: NwrScheduleStop[] = [];
  for (const loc of rawLocs) {
    if (!loc || typeof loc !== "object") continue;
    const locType = cleanStr(loc.location_type ?? loc.record_identity)?.toUpperCase();
    if (locType !== "LO" && locType !== "LI" && locType !== "LT") continue;

    const tiploc = cleanStr(loc.tiploc_code)?.toUpperCase();
    if (!tiploc || isOperationalNonStation(tiploc)) continue;

    const arrHhmm = locType === "LO" ? null : parseNwrHhmm(loc.public_arrival);
    const depHhmm = locType === "LT" ? null : parseNwrHhmm(loc.public_departure);
    if (!arrHhmm && !depHhmm) continue;

    stops.push({
      stopSeq: stops.length,
      tiploc,
      arrHhmm,
      depHhmm,
      platform: cleanStr(loc.platform),
    });
  }

  if (stops.length < 2) return null;
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (isNonRailLocation(first.tiploc) || isNonRailLocation(last.tiploc)) {
    return null;
  }
  if (first.tiploc === last.tiploc && stops.length < 3) {
    return null;
  }

  const depTimeHhmm = first.depHhmm ?? first.arrHhmm;
  const arrTimeHhmm = last.arrHhmm ?? last.depHhmm;

  return {
    kind: "upsert",
    uid,
    startDate,
    endDate,
    daysMask,
    stpIndicator,
    bankHolidayRunning,
    headcode,
    tocCode,
    trainCategory,
    originTiploc: first.tiploc,
    destTiploc: last.tiploc,
    depTimeHhmm,
    arrTimeHhmm,
    durationMin: computeHhmmDurationMin(depTimeHhmm, arrTimeHhmm),
    stops,
  };
}

/**
 * Streams a gzipped NWR Schedule NDJSON file line-by-line without buffering in memory.
 */
export async function* parseNwrScheduleStream(
  gzipStream: Readable,
  options?: { minEndDate?: string },
): AsyncGenerator<ParsedNwrScheduleEvent> {
  const gunzip = zlib.createGunzip();
  gzipStream.on("error", (err) => gunzip.destroy(err));
  gzipStream.pipe(gunzip);

  const rl = readline.createInterface({ input: gunzip, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      const parsed = parseNwrScheduleLine(line, options?.minEndDate);
      if (parsed) {
        yield parsed;
      }
    }
  } finally {
    rl.close();
    gunzip.destroy();
    gzipStream.destroy();
  }
}
