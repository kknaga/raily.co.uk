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

/**
 * Canonical station overrides for major UK terminal/interchange TIPLOCs that
 * CORPUS either omits a 3-letter CRS for or splits into sub-station pseudo-CRS
 * codes (e.g. Waterloo Main/Windsor, Victoria Eastern/Central, London Bridge
 * Central/Eastern, Clapham Junction Main/Windsor/Central).
 */
export const TIPLOC_OVERRIDES: Record<string, StationEntry> = {
  WATRLMN: { name: "London Waterloo", crs: "WAT" },
  WATRLOW: { name: "London Waterloo", crs: "WAT" },
  WATR: { name: "London Waterloo", crs: "WAT" },
  VICTRIC: { name: "London Victoria", crs: "VIC" },
  VICTRIE: { name: "London Victoria", crs: "VIC" },
  LNDNBDC: { name: "London Bridge", crs: "LBG" },
  LNDNBDE: { name: "London Bridge", crs: "LBG" },
  CLPHMJC: { name: "Clapham Junction", crs: "CLJ" },
  CLPHMJM: { name: "Clapham Junction", crs: "CLJ" },
  CLPHMJW: { name: "Clapham Junction", crs: "CLJ" },
  CLPHMJ1: { name: "Clapham Junction", crs: "CLJ" },
  CLPHMJ2: { name: "Clapham Junction", crs: "CLJ" },
  VAUXHLM: { name: "Vauxhall", crs: "VXH" },
  VAUXHLW: { name: "Vauxhall", crs: "VXH" },
  STPADOM: { name: "London St Pancras International", crs: "STP" },
  STPXBOX: { name: "London St Pancras International", crs: "STP" },
  FNTLSR: { name: "Farringdon", crs: "ZFD" },
  PADTLL: { name: "London Paddington", crs: "PAD" },
  LIVSTLL: { name: "London Liverpool Street", crs: "LST" },
};

const STATION_MAP: Record<string, StationEntry> = {
  ...(stationsJson as Record<string, StationEntry>),
  ...TIPLOC_OVERRIDES,
};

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

const SUB_LOCATION_RE =
  /\b(el|lul|bus|bus stop|airport bus|tram|metro|sidings?|yard|tmd|depot)\b/i;

export function normalizeStationSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getStationQualityRank(name: string, crs: string | null): number {
  if (!crs) return 3;
  if (crs.startsWith("X")) return 2;
  return SUB_LOCATION_RE.test(name) ? 1 : 0;
}

interface IndexedStation extends ResolvedStation {
  normName: string;
  words: string[];
  crsLower: string;
  tiplocLower: string;
  qualityRank: number;
  isXCrs: boolean;
  isOperational: boolean;
}

const DEDUPED_STATIONS: IndexedStation[] = (() => {
  const byCrs = new Map<string, IndexedStation>();
  const noCrsByName = new Map<string, IndexedStation>();

  for (const [tiploc, entry] of Object.entries(STATION_MAP)) {
    const crs = entry.crs ? entry.crs.trim().toUpperCase() : null;
    const normName = normalizeStationSearch(entry.name);
    if (!normName) continue;

    const qualityRank = getStationQualityRank(entry.name, crs);
    const candidate: IndexedStation = {
      tiploc,
      name: entry.name,
      crs,
      known: true,
      normName,
      words: normName.split(/[\s-]+/).filter(Boolean),
      crsLower: crs ? crs.toLowerCase() : "",
      tiplocLower: tiploc.toLowerCase(),
      qualityRank,
      isXCrs: Boolean(crs && crs.startsWith("X")),
      isOperational: !crs,
    };

    if (crs) {
      const existing = byCrs.get(crs);
      if (
        !existing ||
        candidate.qualityRank < existing.qualityRank ||
        (candidate.qualityRank === existing.qualityRank &&
          candidate.tiploc.length < existing.tiploc.length)
      ) {
        byCrs.set(crs, candidate);
      }
    } else if (!noCrsByName.has(normName)) {
      noCrsByName.set(normName, candidate);
    }
  }

  return [...byCrs.values(), ...noCrsByName.values()];
})();

export function getStationMatchRank(
  station: Pick<ResolvedStation, "name" | "crs" | "tiploc">,
  query: string,
  passengerOnly = false,
): number | null {
  const qNorm = normalizeStationSearch(query);
  if (!qNorm) return null;

  const normName = normalizeStationSearch(station.name);
  const crsLower = station.crs?.toLowerCase() ?? "";
  const tiplocLower = station.tiploc.toLowerCase();

  if (crsLower === qNorm || (!passengerOnly && tiplocLower === qNorm)) {
    return 0;
  }
  if (normName === qNorm || normName === `london ${qNorm}`) {
    return 1;
  }
  if (
    normName.startsWith(qNorm) ||
    normName.startsWith(`london ${qNorm}`) ||
    (qNorm.length >= 2 && crsLower.startsWith(qNorm))
  ) {
    return 2;
  }
  const words = normName.split(/[\s-]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(qNorm))) {
    return 3;
  }
  if (normName.includes(qNorm) || (!passengerOnly && tiplocLower.includes(qNorm))) {
    return 4;
  }
  return null;
}

export function searchStations(
  query: string,
  limit = 10,
  options?: { passengerOnly?: boolean },
): ResolvedStation[] {
  const qNorm = normalizeStationSearch(query);
  if (!qNorm) return [];

  const passengerOnly = Boolean(options?.passengerOnly);
  const scored: Array<{
    station: IndexedStation;
    matchRank: number;
  }> = [];

  for (const st of DEDUPED_STATIONS) {
    if (passengerOnly) {
      if (st.isOperational) continue;
      if (st.isXCrs && st.crsLower !== qNorm) continue;
    }

    let matchRank: number | null = null;
    if (st.crsLower === qNorm || (!passengerOnly && st.tiplocLower === qNorm)) {
      matchRank = 0;
    } else if (st.normName === qNorm || st.normName === `london ${qNorm}`) {
      matchRank = 1;
    } else if (
      st.normName.startsWith(qNorm) ||
      st.normName.startsWith(`london ${qNorm}`) ||
      (qNorm.length >= 2 && st.crsLower.startsWith(qNorm))
    ) {
      matchRank = 2;
    } else if (st.words.some((w) => w.startsWith(qNorm))) {
      matchRank = 3;
    } else if (
      st.normName.includes(qNorm) ||
      (!passengerOnly && st.tiplocLower.includes(qNorm))
    ) {
      matchRank = 4;
    }

    if (matchRank !== null) {
      scored.push({ station: st, matchRank });
    }
  }

  scored.sort((a, b) => {
    if (a.matchRank !== b.matchRank) return a.matchRank - b.matchRank;
    if (a.station.qualityRank !== b.station.qualityRank) {
      return a.station.qualityRank - b.station.qualityRank;
    }
    if (a.station.name.length !== b.station.name.length) {
      return a.station.name.length - b.station.name.length;
    }
    return a.station.name.localeCompare(b.station.name);
  });

  return scored.slice(0, limit).map(({ station }) => ({
    tiploc: station.tiploc,
    name: station.name,
    crs: station.crs,
    known: true,
  }));
}

export function resolveStationFromQuery(raw: string): ResolvedStation | null {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const clean = decoded.trim();
  if (!clean) return null;

  const direct = resolveStationByCode(clean);
  if (direct?.known) return direct;

  const matched = searchStations(clean, 1, { passengerOnly: true })[0];
  if (matched) return matched;

  if (/^[A-Za-z0-9]{3,7}$/.test(clean)) {
    return resolveStationByCode(clean);
  }

  return null;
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
