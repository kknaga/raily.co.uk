import { XMLParser } from "fast-xml-parser";
import type { ConsistDefectEntry } from "@/db/schema";
import {
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "@/lib/rail/consist-validation";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import { parseDarwinTime } from "./darwin-parser";

export interface ParsedConsistAllocation {
  allocationKey: string;
  serviceDate: string;
  headcode: string;
  coreId: string | null;
  responsibleRu: string | null;
  originTiploc: string;
  destTiploc: string;
  originDateTime: Date | null;
  destDateTime: Date | null;
  unitNumbers: string[];
  fleetId: string | null;
  trainClass: string | null;
  carriageCount: number;
  totalSeats: number;
  totalLengthMm: number;
  totalWeightTonnes: number;
  maxSpeedMph: number | null;
  defectCount: number;
  defects: ConsistDefectEntry[];
}

export interface ParsedConsistMessage {
  allocations: ParsedConsistAllocation[];
  deletedAllocationKeys: string[];
  deletedTrainKeys: Array<{ serviceDate: string; headcode: string }>;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
});

function asArray<T>(val: unknown): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? (val as T[]) : [val as T];
}

function asObject(val: unknown): Record<string, unknown> | null {
  return typeof val === "object" && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asString(val: unknown): string | null {
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val);
  }
  const obj = asObject(val);
  if (obj) {
    return asString(obj["#text"] ?? obj.value);
  }
  return null;
}

function asNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  const obj = asObject(val);
  if (obj) {
    return asNumber(
      obj["#text"] ?? obj.value ?? obj.Value ?? obj.MeasuredValue,
    );
  }
  return null;
}

function extractTiploc(locNode: unknown): string | null {
  const obj = asObject(locNode);
  if (!obj) return null;

  const subs = asArray<unknown>(obj.LocationSubsidiaryIdentification);
  let firstSubCode: string | null = null;
  for (const rawSub of subs) {
    const sub = asObject(rawSub);
    if (!sub) continue;
    const codeVal = sub.LocationSubsidiaryCode;
    const code = asString(codeVal);
    if (!code) continue;

    const codeObj = asObject(codeVal);
    if (
      codeObj &&
      String(codeObj["@_LocationSubsidiaryTypeCode"] ?? "") === "0"
    ) {
      return code.toUpperCase();
    }
    firstSubCode ??= code;
  }
  if (firstSubCode) {
    return firstSubCode.toUpperCase();
  }

  const direct = asString(obj.LocationPrimaryCode) ?? asString(obj.LocationCode);
  return direct ? direct.toUpperCase() : null;
}

const UK_HM_DTF = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatUkHm(dt: Date): string {
  return UK_HM_DTF.format(dt);
}

function parseDate(val: unknown): Date | null {
  const s = asString(val);
  if (!s) return null;
  const naiveIso = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)$/.exec(s);
  if (naiveIso) {
    return parseDarwinTime(naiveIso[1], naiveIso[2]);
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms);
}

const TWO_DIGIT_LOCO_RE = /^(43|57|66|67|68|73|88|90|91|92)\d{3}$/;
// Narrow non-overlapping locomotive/DVT TOPS ranges so EMU/DMU coaches
// (e.g. Class 158 57xxx, Class 390 688xx/689xx, Class 730 731xx) are never misclassified.
const UNLABELED_LOCO_OR_DVT_ID_RE =
  /^(?:43[0-4]\d{2}|670\d{2}|680\d{2}|82[1-3]\d{2}|900\d{2}|911\d{2}|920\d{2})$/;

export function normalizeTrainClass(
  fleetId: string | null,
  unitNumbers: string[],
  specificTypes: string[],
): string | null {
  let fallbackFleetId: string | null = null;
  const trimmedFleet = fleetId ? fleetId.trim() : "";

  if (trimmedFleet) {
    if (/^G?91(?:\/|$)/i.test(trimmedFleet)) {
      return "Class 91";
    }
    const fiveDigitLoco = TWO_DIGIT_LOCO_RE.exec(trimmedFleet);
    if (fiveDigitLoco) {
      return `Class ${fiveDigitLoco[1]}`;
    }
    const numericSlash = /^0*(\d{2,3})(?:\/\d+)?$/.exec(trimmedFleet);
    if (numericSlash) {
      return `Class ${Number(numericSlash[1])}`;
    }
    const threeDigit = /^0*(\d{2,3})/.exec(trimmedFleet);
    if (threeDigit) {
      return `Class ${Number(threeDigit[1])}`;
    }
    fallbackFleetId = trimmedFleet || null;
  }

  for (const unit of unitNumbers) {
    const trimmed = unit.trim();
    const locoMatch = TWO_DIGIT_LOCO_RE.exec(trimmed);
    if (locoMatch) return `Class ${locoMatch[1]}`;
    const m = /^(\d{3})\d{3}$/.exec(trimmed);
    if (m) return `Class ${Number(m[1])}`;
    // LNER InterCity 225 Mark 4 rake codes (e.g. NL12, NL26, BN01)
    if (/^(?:NL|BN)\d{2}$/i.test(trimmed)) {
      return "Class 91";
    }
  }

  if (
    /^LHC\/S$/i.test(trimmedFleet) &&
    unitNumbers.some((u) => /^HD\d{2}$/i.test(u.trim()))
  ) {
    return "Class 67";
  }

  // Chiltern Explorer Mark 5A coaching rakes (Class 68 + 5 Mk5A coaches + DVT)
  if (
    /^MK5\/?A$/i.test(trimmedFleet) ||
    unitNumbers.some((u) => /^CH\d{2}$/i.test(u.trim()))
  ) {
    return "Class 68";
  }

  for (const st of specificTypes) {
    const m = /\bClass\s*0*(\d{2,3})\b/i.exec(st);
    if (m) return `Class ${Number(m[1])}`;
  }
  return fallbackFleetId;
}

const CANCELLED_STATUS_VALUES = new Set([
  "3",
  "C",
  "CAN",
  "CANCELLED",
  "D",
  "DEL",
  "DELETED",
  "REMOVED",
  "U",
  "UNALLOCATED",
]);

const CLOSED_DEFECT_STATUSES = new Set([
  "C",
  "CLOSED",
  "CLEARED",
  "R",
  "RESOLVED",
  "FIXED",
]);

const LOCO_VEHICLE_TYPES = new Set([
  "L",
  "LOC",
  "LOCO",
  "LOCOMOTIVE",
  "PC",
  "POWER_CAR",
  "POWER CAR",
  "POWERCAR",
  "DVT",
  "D",
  "BG",
  "VAN",
  "BAGGAGE",
  "GEN",
  "GENERATOR",
  "MK4DVT",
]);

const FLIRT_POWER_PACK_CLASSES = new Set([
  "Class 755",
  "Class 756",
  "Class 231",
]);

function isCancelledStatus(obj: Record<string, unknown>, keys: string[]): boolean {
  for (const key of keys) {
    const raw = asString(obj[key]);
    if (raw && CANCELLED_STATUS_VALUES.has(raw.toUpperCase())) {
      return true;
    }
  }
  return false;
}

interface VehicleStats {
  seats: number;
  lengthMm: number;
  weightTonnes: number;
  maxSpeedMph: number | null;
  isLocomotive: boolean;
  rgClass: string | null;
}

interface TaggedConsistDefect extends ConsistDefectEntry {
  rgClass: string | null;
}

interface AllocationSlice {
  startMs: number | null;
  endMs: number | null;
  unitSet: Set<string>;
  fleetIds: string[];
  specificTypes: string[];
  vehiclesById: Map<string, VehicleStats>;
  anonVehicles: VehicleStats[];
  defects: TaggedConsistDefect[];
  seenDefects: Set<string>;
}

interface CombinedFormation {
  unitSet: Set<string>;
  fleetIds: string[];
  specificTypes: string[];
  vehiclesById: Map<string, VehicleStats>;
  anonVehicles: VehicleStats[];
  defects: TaggedConsistDefect[];
}

function combineSlices(slices: AllocationSlice[]): CombinedFormation {
  const unitSet = new Set<string>();
  const fleetIds: string[] = [];
  const specificTypes: string[] = [];
  const vehiclesById = new Map<string, VehicleStats>();
  const anonVehicles: VehicleStats[] = [];
  const defects: TaggedConsistDefect[] = [];
  const seenDefects = new Set<string>();
  const seenResourceGroups = new Set<string>();

  for (const slice of slices) {
    const sliceUnits = Array.from(slice.unitSet);
    const allUnitsAlreadySeen =
      sliceUnits.length > 0 &&
      sliceUnits.every((u) => seenResourceGroups.has(u));

    for (const u of sliceUnits) {
      unitSet.add(u);
      seenResourceGroups.add(u);
    }
    for (const f of slice.fleetIds) {
      if (!fleetIds.includes(f)) fleetIds.push(f);
    }
    for (const st of slice.specificTypes) {
      if (!specificTypes.includes(st)) specificTypes.push(st);
    }

    for (const [vid, stats] of slice.vehiclesById.entries()) {
      vehiclesById.set(vid, stats);
    }
    if (!allUnitsAlreadySeen) {
      anonVehicles.push(...slice.anonVehicles);
    }
    for (const d of slice.defects) {
      const key = `${d.rgClass ?? ""}|${d.code ?? ""}|${d.description ?? ""}|${d.status ?? ""}`;
      if (!seenDefects.has(key)) {
        seenDefects.add(key);
        defects.push(d);
      }
    }
  }

  return { unitSet, fleetIds, specificTypes, vehiclesById, anonVehicles, defects };
}

function selectSimultaneousFormation(slices: AllocationSlice[]): CombinedFormation {
  if (slices.length <= 1) return combineSlices(slices);

  const timedSlices = slices.filter(
    (s): s is AllocationSlice & { startMs: number; endMs: number } =>
      s.startMs != null && s.endMs != null && s.endMs > s.startMs,
  );
  if (timedSlices.length !== slices.length) {
    return combineSlices(slices);
  }

  // Check if all intervals mutually overlap; if not, compute peak simultaneous set
  let hasNonOverlappingPair = false;
  for (let i = 0; i < timedSlices.length && !hasNonOverlappingPair; i++) {
    for (let j = i + 1; j < timedSlices.length; j++) {
      if (
        timedSlices[i].endMs <= timedSlices[j].startMs ||
        timedSlices[j].endMs <= timedSlices[i].startMs
      ) {
        hasNonOverlappingPair = true;
        break;
      }
    }
  }
  if (!hasNonOverlappingPair) {
    return combineSlices(slices);
  }

  let bestCombined: CombinedFormation | null = null;
  let bestCars = -1;
  let bestSeats = -1;

  const samplePoints = Array.from(new Set(timedSlices.map((s) => s.startMs)));
  for (const t of samplePoints) {
    const active = timedSlices.filter((s) => s.startMs <= t && t < s.endMs);
    const combined = combineSlices(active);
    const cars = combined.vehiclesById.size + combined.anonVehicles.length;
    const seats =
      Array.from(combined.vehiclesById.values()).reduce((a, v) => a + v.seats, 0) +
      combined.anonVehicles.reduce((a, v) => a + v.seats, 0);
    if (cars > bestCars || (cars === bestCars && seats > bestSeats)) {
      bestCars = cars;
      bestSeats = seats;
      bestCombined = combined;
    }
  }

  return bestCombined ?? combineSlices(slices);
}

export function parseConsistMessage(raw: string | Buffer): ParsedConsistMessage {
  const empty: ParsedConsistMessage = {
    allocations: [],
    deletedAllocationKeys: [],
    deletedTrainKeys: [],
  };
  const text = typeof raw === "string" ? raw : raw.toString("utf8");
  if (!text.trim().startsWith("<")) return empty;

  let doc: Record<string, unknown>;
  try {
    const parsed = xmlParser.parse(text);
    if (!asObject(parsed)) return empty;
    doc = parsed;
  } catch {
    return empty;
  }

  const root =
    asObject(doc.PassengerTrainConsistMessage) ??
    asObject(doc.ConsistMessage) ??
    doc;

  const toi = asObject(root.TrainOperationalIdentification);
  const identList = toi ? asArray<unknown>(toi.TransportOperationalIdentifiers) : [];
  let coreId: string | null = null;
  let startDate: string | null = null;

  for (const item of identList) {
    const obj = asObject(item);
    if (!obj) continue;
    coreId = coreId ?? asString(obj.Core);
    const sd = asString(obj.StartDate);
    if (sd) {
      startDate = sd.slice(0, 10);
    }
  }

  const otni = asObject(root.OperationalTrainNumberIdentifier);
  const headcode =
    (otni ? asString(otni.OperationalTrainNumber) : null) ??
    asString(root.OperationalTrainNumber);

  const scheduledTransfer = otni
    ? asString(otni.ScheduledDateTimeAtTransfer) ??
      asString(otni.ScheduledTimeAtHandover)
    : null;
  if (!startDate && scheduledTransfer && /^\d{4}-\d{2}-\d{2}/.test(scheduledTransfer)) {
    startDate = scheduledTransfer.slice(0, 10);
  }

  const msgHeader = asObject(root.MessageHeader);
  if (
    isCancelledStatus(root, ["MessageStatus"]) ||
    (msgHeader && isCancelledStatus(msgHeader, ["MessageStatus"]))
  ) {
    if (headcode && startDate) {
      empty.deletedTrainKeys.push({
        serviceDate: startDate,
        headcode: headcode.toUpperCase(),
      });
    }
    return empty;
  }

  const responsibleRu = asString(root.ResponsibleRU);
  const allocations = asArray<unknown>(root.Allocation);
  if (!headcode || allocations.length === 0) return empty;

  // Group allocations for the same train run (e.g. coupled multi-unit sets)
  const grouped = new Map<
    string,
    {
      serviceDate: string;
      headcode: string;
      coreId: string | null;
      responsibleRu: string | null;
      originTiploc: string;
      destTiploc: string;
      originDateTime: Date | null;
      destDateTime: Date | null;
      slices: AllocationSlice[];
    }
  >();
  const deletedKeys = new Set<string>();

  for (const rawAlloc of allocations) {
    const alloc = asObject(rawAlloc);
    if (!alloc) continue;

    const originTiploc =
      extractTiploc(alloc.TrainOriginLocation) ??
      extractTiploc(alloc.AllocationOriginLocation);
    const destTiploc =
      extractTiploc(alloc.TrainDestLocation) ??
      extractTiploc(alloc.AllocationDestinationLocation);

    if (!originTiploc || !destTiploc) continue;

    const trainOriginDt = parseDate(alloc.TrainOriginDateTime);
    const trainDestDt = parseDate(alloc.TrainDestDateTime);
    const sliceOriginDt =
      parseDate(alloc.AllocationOriginDateTime) ?? trainOriginDt;
    const sliceDestDt =
      parseDate(alloc.AllocationDestinationDateTime) ?? trainDestDt;

    const originDateTime = trainOriginDt ?? sliceOriginDt;
    const destDateTime = trainDestDt ?? sliceDestDt;

    const serviceDate =
      startDate ??
      (originDateTime ? getTodayUkDateStr(originDateTime) : null);
    if (!serviceDate) continue;

    const baseKey = `${serviceDate}|${headcode.toUpperCase()}|${originTiploc}|${destTiploc}`;
    const allocationKey = trainOriginDt
      ? `${baseKey}|${formatUkHm(trainOriginDt)}`
      : baseKey;

    if (isCancelledStatus(alloc, ["AllocationStatus", "Status", "Action"])) {
      deletedKeys.add(allocationKey);
      continue;
    }

    let group = grouped.get(allocationKey);
    if (!group) {
      group = {
        serviceDate,
        headcode: headcode.toUpperCase(),
        coreId,
        responsibleRu,
        originTiploc,
        destTiploc,
        originDateTime,
        destDateTime,
        slices: [],
      };
      grouped.set(allocationKey, group);
    }

    const slice: AllocationSlice = {
      startMs: sliceOriginDt ? sliceOriginDt.getTime() : null,
      endMs: sliceDestDt ? sliceDestDt.getTime() : null,
      unitSet: new Set<string>(),
      fleetIds: [],
      specificTypes: [],
      vehiclesById: new Map(),
      anonVehicles: [],
      defects: [],
      seenDefects: new Set<string>(),
    };

    const seenRgsInSlice = new Set<string>();
    for (const rawRg of asArray<unknown>(alloc.ResourceGroup)) {
      const rg = asObject(rawRg);
      if (!rg) continue;
      if (isCancelledStatus(rg, ["ResourceGroupStatus", "Status", "Action"])) {
        continue;
      }
      const unitId = asString(rg.ResourceGroupId);
      const isDuplicateRg = Boolean(unitId && seenRgsInSlice.has(unitId));
      if (unitId) {
        slice.unitSet.add(unitId);
        seenRgsInSlice.add(unitId);
      }
      const fleetId = asString(rg.FleetId);
      if (fleetId && !slice.fleetIds.includes(fleetId)) {
        slice.fleetIds.push(fleetId);
      }
      const rgClass = normalizeTrainClass(
        fleetId ?? null,
        unitId ? [unitId] : [],
        [],
      );

      if (!isDuplicateRg) {
        // Vehicles may live inside ResourceGroup or directly on Allocation
        const rgVehicles = asArray<unknown>(rg.Vehicle);
        for (const v of rgVehicles) {
          ingestVehicle(v, slice, rgClass);
        }
      }
    }

    for (const v of asArray<unknown>(alloc.Vehicle)) {
      ingestVehicle(v, slice, null);
    }

    group.slices.push(slice);
  }

  const results: ParsedConsistAllocation[] = [];
  for (const [allocationKey, group] of grouped.entries()) {
    deletedKeys.delete(allocationKey);
    const combined = selectSimultaneousFormation(group.slices);
    const allVehicles = [
      ...combined.vehiclesById.values(),
      ...combined.anonVehicles,
    ];
    if (allVehicles.length === 0 && combined.unitSet.size === 0) continue;

    const unitNumbers = Array.from(combined.unitSet);
    const fleetId = combined.fleetIds[0] ?? null;
    const trainClass = normalizeTrainClass(
      fleetId,
      unitNumbers,
      combined.specificTypes,
    );

    const hasSeatedFlirtCoach = allVehicles.some(
      (v) =>
        !v.isLocomotive &&
        FLIRT_POWER_PACK_CLASSES.has(v.rgClass ?? trainClass ?? "") &&
        v.seats > 0,
    );
    const passengerVehicles = allVehicles.filter((v) => {
      if (v.isLocomotive) return false;
      const vehicleClass = v.rgClass ?? trainClass;
      if (vehicleClass && FLIRT_POWER_PACK_CLASSES.has(vehicleClass)) {
        if (hasSeatedFlirtCoach && v.seats === 0) return false;
        if (!hasSeatedFlirtCoach && v.lengthMm > 0 && v.lengthMm <= 12_000) {
          return false;
        }
      }
      return true;
    });
    const rawCarriageCount = passengerVehicles.length;
    const rawTotalSeats = allVehicles.reduce((acc, v) => acc + v.seats, 0);
    const rawTotalLengthMm = allVehicles.reduce((acc, v) => acc + v.lengthMm, 0);
    const rawTotalWeightTonnes = Math.round(
      allVehicles.reduce((acc, v) => acc + v.weightTonnes, 0),
    );
    const speeds = allVehicles
      .map((v) => v.maxSpeedMph)
      .filter((s): s is number => s != null);
    const maxSpeedMph = speeds.length > 0 ? Math.min(...speeds) : null;

    const plausible = isPlausibleFormation({
      carriageCount: rawCarriageCount,
      totalSeats: rawTotalSeats,
      totalLengthMm: rawTotalLengthMm,
      trainClass,
      allowExtendedUnjoined: true,
    });
    const seatsPlausible =
      plausible &&
      isPlausibleSeatCount({
        carriageCount: rawCarriageCount,
        totalSeats: rawTotalSeats,
        trainClass,
        allowExtendedUnjoined: true,
      });

    const filteredDefects: ConsistDefectEntry[] = combined.defects
      .filter(
        (d) =>
          d.rgClass == null || trainClass == null || d.rgClass === trainClass,
      )
      .map(({ code, description, status }) => ({
        code,
        description,
        status,
      }));

    results.push({
      allocationKey,
      serviceDate: group.serviceDate,
      headcode: group.headcode,
      coreId: group.coreId,
      responsibleRu: group.responsibleRu,
      originTiploc: group.originTiploc,
      destTiploc: group.destTiploc,
      originDateTime: group.originDateTime,
      destDateTime: group.destDateTime,
      unitNumbers,
      fleetId,
      trainClass,
      carriageCount: plausible ? rawCarriageCount : 0,
      totalSeats: seatsPlausible ? rawTotalSeats : 0,
      totalLengthMm: plausible ? rawTotalLengthMm : 0,
      totalWeightTonnes: plausible ? rawTotalWeightTonnes : 0,
      maxSpeedMph,
      defectCount: filteredDefects.length,
      defects: filteredDefects,
    });
  }

  return {
    allocations: results,
    deletedAllocationKeys: Array.from(deletedKeys),
    deletedTrainKeys: [],
  };
}

export function parseConsistXml(raw: string | Buffer): ParsedConsistAllocation[] {
  return parseConsistMessage(raw).allocations;
}

function ingestVehicle(
  rawVehicle: unknown,
  group: {
    specificTypes: string[];
    vehiclesById: Map<string, VehicleStats>;
    anonVehicles: VehicleStats[];
    defects: TaggedConsistDefect[];
    seenDefects: Set<string>;
  },
  rgClass: string | null = null,
): void {
  const v = asObject(rawVehicle);
  if (!v) return;

  const vehicleId =
    asString(v.VehicleId) ??
    asString(v.VehicleNumber) ??
    asString(v.VehicleIdentification);
  const specificType = asString(v.SpecificType);
  if (specificType && !group.specificTypes.includes(specificType)) {
    group.specificTypes.push(specificType);
  }

  const vehicleType = (
    asString(v.TypeOfVehicle) ??
    asString(v.VehicleType) ??
    ""
  ).toUpperCase();
  const isLocomotive =
    LOCO_VEHICLE_TYPES.has(vehicleType) ||
    (vehicleId != null && UNLABELED_LOCO_OR_DVT_ID_RE.test(vehicleId));

  const seats = Math.max(0, Math.round(asNumber(v.NumberOfSeats) ?? 0));
  const rawLength =
    asNumber(v.Length) ??
    asNumber(v.VehicleLength) ??
    asNumber(v.LengthOverBuffers) ??
    asNumber(v.MeasuredLength) ??
    0;
  // PTAC Length may arrive in mm (~20000) or metres (~20.4)
  const lengthMm =
    rawLength > 0 && rawLength < 100
      ? Math.round(rawLength * 1000)
      : Math.max(0, Math.round(rawLength));
  const rawWeight = asNumber(v.Weight) ?? 0;
  // Consist XML reports weight either in tonnes (~40) or kg (~40000)
  const weightTonnes = rawWeight > 500 ? rawWeight / 1000 : rawWeight;
  const maxSpeedMph =
    v.MaximumSpeed != null ? Math.round(asNumber(v.MaximumSpeed) ?? 0) || null : null;

  const vehicleStats: VehicleStats = {
    seats,
    lengthMm,
    weightTonnes,
    maxSpeedMph,
    isLocomotive,
    rgClass,
  };

  if (vehicleId) {
    group.vehiclesById.set(vehicleId, vehicleStats);
  } else {
    group.anonVehicles.push(vehicleStats);
  }

  for (const rawDefect of asArray<unknown>(v.Defect)) {
    const d = asObject(rawDefect);
    if (!d) continue;
    const code = asString(d.DefectCode);
    const description = asString(d.DefectDescription);
    const status = asString(d.DefectStatus);
    if (!code && !description) continue;
    if (status && CLOSED_DEFECT_STATUSES.has(status.toUpperCase())) {
      continue;
    }
    const dedupeKey = `${rgClass ?? ""}|${vehicleId ?? ""}|${code ?? ""}|${description ?? ""}`;
    if (!group.seenDefects.has(dedupeKey)) {
      group.seenDefects.add(dedupeKey);
      group.defects.push({ code, description, status, rgClass });
    }
  }
}
