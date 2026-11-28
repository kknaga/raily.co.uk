import { XMLParser } from "fast-xml-parser";
import type { ConsistDefectEntry } from "@/db/schema";
import { isPlausibleFormation } from "@/lib/rail/consist-validation";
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

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  parseTagValue: true,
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
    const n = Number(val.trim());
    return Number.isFinite(n) ? n : null;
  }
  const obj = asObject(val);
  if (obj) {
    return asNumber(obj["#text"] ?? obj.value);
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

export function normalizeTrainClass(
  fleetId: string | null,
  unitNumbers: string[],
  specificTypes: string[],
): string | null {
  if (fleetId) {
    const match = /^(\d{3})/.exec(fleetId.trim());
    if (match) {
      return `Class ${match[1]}`;
    }
    return fleetId.trim();
  }
  for (const unit of unitNumbers) {
    const m = /^(\d{3})\d{3}$/.exec(unit.trim());
    if (m) return `Class ${m[1]}`;
  }
  for (const st of specificTypes) {
    const m = /(?:Class\s*)?(\d{3})/i.exec(st);
    if (m) return `Class ${m[1]}`;
  }
  return null;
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
}

interface AllocationSlice {
  startMs: number | null;
  endMs: number | null;
  unitSet: Set<string>;
  fleetIds: string[];
  specificTypes: string[];
  vehiclesById: Map<string, VehicleStats>;
  anonVehicles: VehicleStats[];
  defects: ConsistDefectEntry[];
  seenDefects: Set<string>;
}

interface CombinedFormation {
  unitSet: Set<string>;
  fleetIds: string[];
  specificTypes: string[];
  vehiclesById: Map<string, VehicleStats>;
  anonVehicles: VehicleStats[];
  defects: ConsistDefectEntry[];
}

function combineSlices(slices: AllocationSlice[]): CombinedFormation {
  const unitSet = new Set<string>();
  const fleetIds: string[] = [];
  const specificTypes: string[] = [];
  const vehiclesById = new Map<string, VehicleStats>();
  const anonVehicles: VehicleStats[] = [];
  const defects: ConsistDefectEntry[] = [];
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
      const key = `${d.code ?? ""}|${d.description ?? ""}|${d.status ?? ""}`;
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

export function parseConsistXml(raw: string | Buffer): ParsedConsistAllocation[] {
  const text = typeof raw === "string" ? raw : raw.toString("utf8");
  if (!text.trim().startsWith("<")) return [];

  let doc: Record<string, unknown>;
  try {
    const parsed = xmlParser.parse(text);
    if (!asObject(parsed)) return [];
    doc = parsed;
  } catch {
    return [];
  }

  const root =
    asObject(doc.PassengerTrainConsistMessage) ??
    asObject(doc.ConsistMessage) ??
    doc;

  const msgHeader = asObject(root.MessageHeader);
  if (
    isCancelledStatus(root, ["MessageStatus"]) ||
    (msgHeader && isCancelledStatus(msgHeader, ["MessageStatus"]))
  ) {
    return [];
  }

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

  const responsibleRu = asString(root.ResponsibleRU);
  const allocations = asArray<unknown>(root.Allocation);
  if (!headcode || allocations.length === 0) return [];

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

  for (const rawAlloc of allocations) {
    const alloc = asObject(rawAlloc);
    if (!alloc) continue;
    if (isCancelledStatus(alloc, ["AllocationStatus", "Status", "Action"])) {
      continue;
    }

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
      (originDateTime ? originDateTime.toISOString().slice(0, 10) : null);
    if (!serviceDate) continue;

    const allocationKey = `${serviceDate}|${headcode.toUpperCase()}|${originTiploc}|${destTiploc}`;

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

      if (!isDuplicateRg) {
        // Vehicles may live inside ResourceGroup or directly on Allocation
        const rgVehicles = asArray<unknown>(rg.Vehicle);
        for (const v of rgVehicles) {
          ingestVehicle(v, slice);
        }
      }
    }

    for (const v of asArray<unknown>(alloc.Vehicle)) {
      ingestVehicle(v, slice);
    }

    group.slices.push(slice);
  }

  const results: ParsedConsistAllocation[] = [];
  for (const [allocationKey, group] of grouped.entries()) {
    const combined = selectSimultaneousFormation(group.slices);
    const allVehicles = [
      ...combined.vehiclesById.values(),
      ...combined.anonVehicles,
    ];
    if (allVehicles.length === 0 && combined.unitSet.size === 0) continue;

    const rawCarriageCount = allVehicles.length;
    const rawTotalSeats = allVehicles.reduce((acc, v) => acc + v.seats, 0);
    const rawTotalLengthMm = allVehicles.reduce((acc, v) => acc + v.lengthMm, 0);
    const rawTotalWeightTonnes = Math.round(
      allVehicles.reduce((acc, v) => acc + v.weightTonnes, 0),
    );
    const speeds = allVehicles
      .map((v) => v.maxSpeedMph)
      .filter((s): s is number => s != null);
    const maxSpeedMph = speeds.length > 0 ? Math.max(...speeds) : null;

    const unitNumbers = Array.from(combined.unitSet);
    const fleetId = combined.fleetIds[0] ?? null;
    const trainClass = normalizeTrainClass(
      fleetId,
      unitNumbers,
      combined.specificTypes,
    );

    const plausible = isPlausibleFormation({
      carriageCount: rawCarriageCount,
      totalSeats: rawTotalSeats,
      totalLengthMm: rawTotalLengthMm,
      trainClass,
    });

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
      totalSeats: plausible ? rawTotalSeats : 0,
      totalLengthMm: plausible ? rawTotalLengthMm : 0,
      totalWeightTonnes: plausible ? rawTotalWeightTonnes : 0,
      maxSpeedMph,
      defectCount: combined.defects.length,
      defects: combined.defects,
    });
  }

  return results;
}

function ingestVehicle(
  rawVehicle: unknown,
  group: {
    specificTypes: string[];
    vehiclesById: Map<string, VehicleStats>;
    anonVehicles: VehicleStats[];
    defects: ConsistDefectEntry[];
    seenDefects: Set<string>;
  },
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

  const seats = Math.max(0, Math.round(asNumber(v.NumberOfSeats) ?? 0));
  const lengthMm = Math.max(0, Math.round(asNumber(v.Length) ?? 0));
  const rawWeight = asNumber(v.Weight) ?? 0;
  // Consist XML reports weight either in tonnes (~40) or kg (~40000)
  const weightTonnes = rawWeight > 500 ? rawWeight / 1000 : rawWeight;
  const maxSpeedMph =
    v.MaximumSpeed != null ? Math.round(asNumber(v.MaximumSpeed) ?? 0) || null : null;

  const vehicleStats = {
    seats,
    lengthMm,
    weightTonnes,
    maxSpeedMph,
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
    const dedupeKey = `${vehicleId ?? ""}|${code ?? ""}|${description ?? ""}`;
    if (!group.seenDefects.has(dedupeKey)) {
      group.seenDefects.add(dedupeKey);
      group.defects.push({ code, description, status });
    }
  }
}
