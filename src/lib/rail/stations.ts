import stationsJson from "@/data/stations.json";

export interface StationEntry {
  name: string;
  crs: string | null;
}

export interface ResolvedStation {
  tiploc: string;
  name: string;
  crs: string | null;
  known: boolean;
}

const STATION_MAP = stationsJson as Record<string, StationEntry>;

function formatFallbackTiploc(tiploc: string): string {
  const clean = tiploc.trim().toUpperCase();
  return clean || "Unknown";
}

export function resolveStation(tiploc: string): ResolvedStation {
  const normalized = tiploc.trim().toUpperCase();
  const entry = STATION_MAP[normalized];
  if (entry) {
    return {
      tiploc: normalized,
      name: entry.name,
      crs: entry.crs,
      known: true,
    };
  }
  return {
    tiploc: normalized,
    name: formatFallbackTiploc(normalized),
    crs: null,
    known: false,
  };
}

/**
 * Prefers the authoritative static station name whenever known so already-stored
 * database rows containing raw TIPLOC strings render with human-readable names.
 */
export function displayStationName(
  tiploc: string,
  storedName?: unknown,
): string {
  const resolved = resolveStation(tiploc);
  if (resolved.known) return resolved.name;
  if (typeof storedName === "string" && storedName.trim()) {
    return storedName.trim();
  }
  return resolved.name;
}

export function slugifyStation(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function buildRouteSlug(
  originTiploc: string,
  destTiploc: string,
): string {
  const origin = resolveStation(originTiploc);
  const dest = resolveStation(destTiploc);
  const originSlug = slugifyStation(origin.name) || origin.tiploc.toLowerCase();
  const destSlug = slugifyStation(dest.name) || dest.tiploc.toLowerCase();
  return `${originSlug}-to-${destSlug}`;
}

export function searchStations(
  query: string,
  limit = 10,
): ResolvedStation[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const exactCrs: ResolvedStation[] = [];
  const startsWith: ResolvedStation[] = [];
  const contains: ResolvedStation[] = [];
  const seenNames = new Set<string>();

  for (const [tiploc, entry] of Object.entries(STATION_MAP)) {
    const nameLower = entry.name.toLowerCase();
    const crsLower = entry.crs?.toLowerCase() ?? "";
    const tiplocLower = tiploc.toLowerCase();

    if (crsLower === q || tiplocLower === q) {
      if (!seenNames.has(entry.name)) {
        seenNames.add(entry.name);
        exactCrs.push({ tiploc, name: entry.name, crs: entry.crs, known: true });
      }
      continue;
    }

    if (nameLower.startsWith(q) || crsLower.startsWith(q)) {
      if (!seenNames.has(entry.name)) {
        seenNames.add(entry.name);
        startsWith.push({ tiploc, name: entry.name, crs: entry.crs, known: true });
      }
      continue;
    }

    if (nameLower.includes(q) || tiplocLower.includes(q)) {
      if (!seenNames.has(entry.name)) {
        seenNames.add(entry.name);
        contains.push({ tiploc, name: entry.name, crs: entry.crs, known: true });
      }
    }
  }

  return [...exactCrs, ...startsWith, ...contains].slice(0, limit);
}

export function getKnownStationCount(): number {
  return Object.keys(STATION_MAP).length;
}

export function resolveStationByCode(code: string): ResolvedStation | null {
  const clean = decodeURIComponent(code).trim().toUpperCase();
  if (!clean) return null;

  if (STATION_MAP[clean]) {
    return {
      tiploc: clean,
      name: STATION_MAP[clean].name,
      crs: STATION_MAP[clean].crs,
      known: true,
    };
  }

  for (const [tiploc, entry] of Object.entries(STATION_MAP)) {
    if (entry.crs && entry.crs.toUpperCase() === clean) {
      return {
        tiploc,
        name: entry.name,
        crs: entry.crs,
        known: true,
      };
    }
  }

  // Allow direct TIPLOC lookup for operational/unlisted stations
  return {
    tiploc: clean,
    name: clean,
    crs: clean.length === 3 ? clean : null,
    known: false,
  };
}

export function getTiplocsForStationCode(code: string): string[] {
  const clean = decodeURIComponent(code).trim().toUpperCase();
  if (!clean) return [];

  const matched = new Set<string>();
  if (STATION_MAP[clean]) {
    matched.add(clean);
    const crs = STATION_MAP[clean].crs;
    if (crs) {
      for (const [tpl, entry] of Object.entries(STATION_MAP)) {
        if (entry.crs === crs) matched.add(tpl);
      }
    }
    return Array.from(matched);
  }

  for (const [tpl, entry] of Object.entries(STATION_MAP)) {
    if (entry.crs && entry.crs.toUpperCase() === clean) {
      matched.add(tpl);
    }
  }

  return matched.size > 0 ? Array.from(matched) : [clean];
}
