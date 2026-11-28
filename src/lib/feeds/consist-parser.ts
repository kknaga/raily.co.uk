import { XMLParser } from "fast-xml-parser";
import type { ConsistDefectEntry } from "@/db/schema";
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
      unitSet: Set<string>;
      fleetIds: string[];
      specificTypes: string[];
      vehiclesById: Map<
        string,
        {
          seats: number;
          lengthMm: number;
          weightTonnes: number;
          maxSpeedMph: number | null;
        }
      >;
      anonVehicles: Array<{
        seats: number;
        lengthMm: number;
        weightTonnes: number;
        maxSpeedMph: number | null;
      }>;
      defects: ConsistDefectEntry[];
      seenDefects: Set<string>;
    }
  >();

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

    const originDateTime =
      parseDate(alloc.TrainOriginDateTime) ??
      parseDate(alloc.AllocationOriginDateTime);
    const destDateTime =
      parseDate(alloc.TrainDestDateTime) ??
      parseDate(alloc.AllocationDestinationDateTime);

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
        unitSet: new Set<string>(),
        fleetIds: [],
        specificTypes: [],
        vehiclesById: new Map(),
        anonVehicles: [],
        defects: [],
        seenDefects: new Set<string>(),
      };
      grouped.set(allocationKey, group);
    }

    for (const rawRg of asArray<unknown>(alloc.ResourceGroup)) {
      const rg = asObject(rawRg);
      if (!rg) continue;
      const unitId = asString(rg.ResourceGroupId);
      if (unitId) group.unitSet.add(unitId);
      const fleetId = asString(rg.FleetId);
      if (fleetId && !group.fleetIds.includes(fleetId)) {
        group.fleetIds.push(fleetId);
      }

      // Vehicles may live inside ResourceGroup or directly on Allocation
      const rgVehicles = asArray<unknown>(rg.Vehicle);
      for (const v of rgVehicles) {
        ingestVehicle(v, group);
      }
    }

    for (const v of asArray<unknown>(alloc.Vehicle)) {
      ingestVehicle(v, group);
    }
  }

  const results: ParsedConsistAllocation[] = [];
  for (const [allocationKey, group] of grouped.entries()) {
    const allVehicles = [
      ...group.vehiclesById.values(),
      ...group.anonVehicles,
    ];
    if (allVehicles.length === 0 && group.unitSet.size === 0) continue;

    const carriageCount = allVehicles.length;
    const totalSeats = allVehicles.reduce((acc, v) => acc + v.seats, 0);
    const totalLengthMm = allVehicles.reduce((acc, v) => acc + v.lengthMm, 0);
    const totalWeightTonnes = Math.round(
      allVehicles.reduce((acc, v) => acc + v.weightTonnes, 0),
    );
    const speeds = allVehicles
      .map((v) => v.maxSpeedMph)
      .filter((s): s is number => s != null);
    const maxSpeedMph = speeds.length > 0 ? Math.max(...speeds) : null;

    const unitNumbers = Array.from(group.unitSet);
    const fleetId = group.fleetIds[0] ?? null;
    const trainClass = normalizeTrainClass(
      fleetId,
      unitNumbers,
      group.specificTypes,
    );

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
      carriageCount,
      totalSeats,
      totalLengthMm,
      totalWeightTonnes,
      maxSpeedMph,
      defectCount: group.defects.length,
      defects: group.defects,
    });
  }

  return results;
}

function ingestVehicle(
  rawVehicle: unknown,
  group: {
    specificTypes: string[];
    vehiclesById: Map<
      string,
      {
        seats: number;
        lengthMm: number;
        weightTonnes: number;
        maxSpeedMph: number | null;
      }
    >;
    anonVehicles: Array<{
      seats: number;
      lengthMm: number;
      weightTonnes: number;
      maxSpeedMph: number | null;
    }>;
    defects: ConsistDefectEntry[];
    seenDefects: Set<string>;
  },
): void {
  const v = asObject(rawVehicle);
  if (!v) return;

  const vehicleId = asString(v.VehicleId);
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
