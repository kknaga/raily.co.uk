import stationsJson from "@/data/stations.json";
import {
  compactSearchText,
  foldSearchValue,
  normalizeSearchText as foldUnicodeText,
  scoreDamerauFuzzyValue,
  splitSeparatorSearchText,
  stripSearchPunctuation,
} from "@/lib/search-engine";

export interface StationEntry {
  name: string;
  crs: string | null;
  nr?: boolean;
}

export interface ResolvedStation {
  tiploc: string;
  name: string;
  crs: string | null;
  known: boolean;
}

/**
 * Canonical station overrides for split-platform / multi-section terminal TIPLOCs
 * that CORPUS either omits a 3-letter CRS for or splits into sub-station pseudo-CRS
 * codes (e.g. Waterloo Main/Windsor, Victoria Eastern/Central, London Bridge
 * Central/Eastern, Clapham Junction Main/Windsor/Central, Crossrail/LL shafts).
 */
export const TIPLOC_OVERRIDES: Record<string, StationEntry> = {
  WATRLMN: { name: "London Waterloo", crs: "WAT", nr: true },
  WATRLOW: { name: "London Waterloo", crs: "WAT", nr: true },
  WATR: { name: "London Waterloo", crs: "WAT", nr: true },
  VICTRIC: { name: "London Victoria", crs: "VIC", nr: true },
  VICTRIE: { name: "London Victoria", crs: "VIC", nr: true },
  LNDNBDC: { name: "London Bridge", crs: "LBG", nr: true },
  LNDNBDE: { name: "London Bridge", crs: "LBG", nr: true },
  CLPHMJC: { name: "Clapham Junction", crs: "CLJ", nr: true },
  CLPHMJM: { name: "Clapham Junction", crs: "CLJ", nr: true },
  CLPHMJW: { name: "Clapham Junction", crs: "CLJ", nr: true },
  CLPHMJ1: { name: "Clapham Junction", crs: "CLJ", nr: true },
  CLPHMJ2: { name: "Clapham Junction", crs: "CLJ", nr: true },
  VAUXHLM: { name: "Vauxhall", crs: "VXH", nr: true },
  VAUXHLW: { name: "Vauxhall", crs: "VXH", nr: true },
  STPADOM: { name: "London St Pancras International", crs: "STP", nr: true },
  STPANCI: { name: "London St Pancras International", crs: "STP", nr: true },
  STPXBOX: { name: "London St Pancras International", crs: "STP", nr: true },
  FNTLSR: { name: "Farringdon", crs: "ZFD", nr: true },
  FRNDXR: { name: "Farringdon", crs: "ZFD", nr: true },
  WCHAPXR: { name: "Whitechapel", crs: "ZLW", nr: true },
  ABWDXR: { name: "Abbey Wood", crs: "ABW", nr: true },
  PADTLL: { name: "London Paddington", crs: "PAD", nr: true },
  LIVSTLL: { name: "London Liverpool Street", crs: "LST", nr: true },
  GLGCLL: { name: "Glasgow Central", crs: "GLC", nr: true },
  GLGQLL: { name: "Glasgow Queen Street", crs: "GLQ", nr: true },
  RDNG4AB: { name: "Reading", crs: "RDG", nr: true },
  RICHNLL: { name: "Richmond", crs: "RMD", nr: true },
  WATFJDC: { name: "Watford Junction", crs: "WFJ", nr: true },
  STRBDG1: { name: "Stourbridge Junction", crs: "SBJ", nr: true },
  NEWXGEL: { name: "New Cross Gate", crs: "NXG", nr: true },
  NWCRELL: { name: "New Cross", crs: "NWX", nr: true },
  BUSHYDC: { name: "Bushey", crs: "BSH", nr: true },
  HROWDC: { name: "Harrow & Wealdstone", crs: "HRW", nr: true },
  WMBYDC: { name: "Wembley Central", crs: "WMB", nr: true },
  NRHFILT: { name: "Bristol Brabazon", crs: "BBZ", nr: true },
  UPMNSP6: { name: "Upminster", crs: "UPM", nr: true },
  BCKNMJC: { name: "Beckenham Junction", crs: "BKJ", nr: true },
  WLSDJHL: { name: "Willesden Junction", crs: "WIJ", nr: true },
  WLSDNJL: { name: "Willesden Junction", crs: "WIJ", nr: true },
  HIGHBYA: { name: "Highbury & Islington", crs: "HHY", nr: true },
  HIGHBYE: { name: "Highbury & Islington", crs: "HHY", nr: true },
  WEYBDGB: { name: "Weybridge", crs: "WYB", nr: true },
  HTRWAPT: { name: "Heathrow Terminals 2 & 3", crs: "HXX", nr: true },
  HTRWTM4: { name: "Heathrow Terminal 4", crs: "HAF", nr: true },
  HTRWTM5: { name: "Heathrow Terminal 5", crs: "HWV", nr: true },
  WDON: { name: "Wimbledon", crs: "WIM", nr: true },
  MORFNL: { name: "Moorfields", crs: "MRF", nr: true },
  ALERTN: { name: "Liverpool South Parkway", crs: "LPY", nr: true },
  LVRPLSL: { name: "Liverpool Lime Street", crs: "LIV", nr: true },
  LVRPLCL: { name: "Liverpool Central", crs: "LVC", nr: true },
  PKHMRYC: { name: "Peckham Rye", crs: "PMR", nr: true },
  CNNBELL: { name: "Canonbury", crs: "CNN", nr: true },
  STFORDI: { name: "Stratford International", crs: "SFA", nr: true },
  EBSFLTI: { name: "Ebbsfleet International", crs: "EBD", nr: true },
  ASHFKI: { name: "Ashford International", crs: "AFK", nr: true },
  GALTILL: { name: "Smethwick Galton Bridge", crs: "SGB", nr: true },
  TMWTHHL: { name: "Tamworth", crs: "TAM", nr: true },
  LCHTTVH: { name: "Lichfield Trent Valley", crs: "LTV", nr: true },
  SHOTTHL: { name: "Shotton", crs: "SHT", nr: true },
  WORCPHL: { name: "Worcestershire Parkway", crs: "WOP", nr: true },
  RTFDLL: { name: "Retford", crs: "RET", nr: true },
  ABDARAR: { name: "Aberdare", crs: "ABA", nr: true },
};

const PRIMARY_TIPLOC_BY_CRS: Record<string, string> = {
  WAT: "WATRLOO",
  PAD: "PADTON",
  CLJ: "CLPHMJN",
  LBG: "LNDNBDG",
  STP: "STPX",
  ZFD: "FRNDNLT",
  VIC: "VICTRIA",
  LST: "LIVST",
  VXH: "VAUXHLM",
  BHM: "BHAMNWS",
  GLC: "GLGC",
  GLQ: "GLGQHL",
  RDG: "RDNGSTN",
  RMD: "RICHMND",
  WFJ: "WATFDJ",
  SBJ: "STRBDGJ",
  NXG: "NEWXGTE",
  NWX: "NWCROSS",
  BSH: "BUSHEY",
  HRW: "HROW",
  WMB: "WMBY",
  UPM: "UPMNSTR",
  BKJ: "BCKNHMJ",
  WIJ: "WLSD",
  HHY: "HGHI",
  WYB: "WEYBDGE",
  BBZ: "NRHFILT",
  WIM: "WIMBLDN",
  MRF: "MORFLDS",
  LPY: "LVRPSPY",
  LIV: "LVRPLSH",
  LVC: "LVRPLCH",
  PMR: "PCKHMRY",
  CNN: "CNNB",
  SFA: "STFODOM",
  EBD: "EBSFDOM",
  AFK: "ASHFKY",
  SGB: "GALTINT",
  TAM: "TMWTHLL",
  LTV: "LCHTTVL",
  SHT: "SHOTTON",
  WOP: "WORCPWY",
  RET: "RTFD",
  ABA: "ABDARE",
};

const CRS_ALIASES: Record<string, string> = {
  PDX: "PAD",
  LSX: "LST",
  SPL: "STP",
  SPX: "STP",
  FDX: "ZFD",
  WHX: "ZLW",
  ABX: "ABW",
  GCL: "GLC",
  GQL: "GLQ",
  RDZ: "RDG",
  WJH: "WIJ",
  WJL: "WIJ",
  HII: "HHY",
  XHZ: "HHY",
  XMR: "MRF",
  ALE: "LPY",
  LVL: "LIV",
  XLV: "LVC",
  XIC: "CNN",
  SDI: "SFA",
  EBF: "EBD",
  ASI: "AFK",
  TAH: "TAM",
  LIF: "LTV",
  WPH: "WOP",
  XRO: "RET",
};

const STATION_MAP: Record<string, StationEntry> = {
  ...(stationsJson as Record<string, StationEntry>),
  ...TIPLOC_OVERRIDES,
};

const NATIONAL_RAIL_CRS_SET: Set<string> = (() => {
  const set = new Set<string>();
  for (const entry of Object.values(STATION_MAP)) {
    if (entry.nr && entry.crs) {
      set.add(entry.crs.trim().toUpperCase());
    }
  }
  return set;
})();

const OPERATIONAL_NON_STATION_RE =
  /\b(portal|sidings?|depot|yard|tmd|signal(?:box)?|headshunt|loop|turnback|wash road|c\.?s\.?d\.?|junction|jcn|jn|crossings?|tunnel|boundary|spur|juncton|s\.b\.|sb|l\.c\.|lc|c\.s\.|cs)\b/i;

const NON_RAIL_TIPLOCS = new Set([
  "EDINAIR",
  "EMPKAIR",
  "SANWBUS",
  "STALBUS",
  "HATFBUS",
  "DUNSTBL",
  "DUNT",
  "DUNOON",
  "GOURPIE",
  "RYDEHOV",
]);

const NON_RAIL_NAME_RE =
  /\b(bus|busway|ferry|hoverport|pier\s*\(engops\)|airport\s*\(bus\))\b/i;

const OPERATIONAL_NON_STATION_TIPLOCS = new Set([
  "NTNB",
  "MADELEY",
  "SHRWBAF",
  "WATRLWC",
  "LDBRKJ",
  "PRNCSTG",
  "ACTONW",
  "CVLESBY",
  "CVLWSBY",
  "WBRNPKS",
  "SPNY205",
  "SPNY201",
  "KNGXBEL",
  "ABCWM",
  "BRLANJN",
  "UPWE189",
  "BERTWLC",
  "FRATTNE",
  "HLWYSJ",
  "FLORSTN",
  "GRIGG",
  "SHAPSMT",
  "TEBAY",
  "NTNFTZN",
]);

const TEMPORARILY_CLOSED_CRS = new Set(["RVN", "TEA", "SNT"]);

export function isClosedStationCrs(crs: string | null | undefined): boolean {
  if (!crs) return false;
  return TEMPORARILY_CLOSED_CRS.has(crs.trim().toUpperCase());
}

export function isOperationalNonStation(tiploc: string): boolean {
  const clean = tiploc.trim().toUpperCase();
  if (!clean) return false;
  if (OPERATIONAL_NON_STATION_TIPLOCS.has(clean)) return true;
  const entry = STATION_MAP[clean];
  if (!entry || entry.nr) return false;
  return OPERATIONAL_NON_STATION_RE.test(entry.name);
}

/**
 * Returns true when a TIPLOC resolves to a bus stop, ferry terminal, airport bus
 * link, or engineering-ops pier rather than a National Rail station.
 */
export function isNonRailLocation(tiploc: string): boolean {
  const clean = tiploc.trim().toUpperCase();
  if (!clean) return false;
  if (NON_RAIL_TIPLOCS.has(clean)) return true;
  const entry = STATION_MAP[clean];
  if (!entry || entry.nr) return false;
  return NON_RAIL_NAME_RE.test(entry.name);
}

export function isNationalRailCrs(crs: string | null | undefined): boolean {
  if (!crs) return false;
  return NATIONAL_RAIL_CRS_SET.has(crs.trim().toUpperCase());
}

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
  const pf = stripSearchPunctuation(foldUnicodeText(text));
  if (!pf) return "";
  return pf
    .replace(/\bsaint\s+/g, "st ")
    .replace(/\band\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStationSplit(text: string): string {
  const sp = splitSeparatorSearchText(foldUnicodeText(text));
  if (!sp) return "";
  return sp
    .replace(/\bsaint\s+/g, "st ")
    .replace(/\band\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStationRaw(text: string): string {
  return stripSearchPunctuation(foldUnicodeText(text))
    .replace(/\bsaint\s+/g, "st ")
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
  splitName: string;
  rawNorm: string;
  compactName: string;
  words: string[];
  crsLower: string;
  tiplocLower: string;
  qualityRank: number;
  isXCrs: boolean;
  isOperational: boolean;
  isNationalRail: boolean;
}

const DEDUPED_STATIONS: IndexedStation[] = (() => {
  const byCrs = new Map<string, IndexedStation>();
  const noCrsByName = new Map<string, IndexedStation>();

  for (const [tiploc, entry] of Object.entries(STATION_MAP)) {
    const crs = entry.crs ? entry.crs.trim().toUpperCase() : null;
    const normName = normalizeStationSearch(entry.name);
    if (!normName) continue;
    const splitName = normalizeStationSplit(entry.name);
    const rawNorm = normalizeStationRaw(entry.name);
    const compactName = compactSearchText(normName);

    const qualityRank = getStationQualityRank(entry.name, crs);
    const candidate: IndexedStation = {
      tiploc,
      name: entry.name,
      crs,
      known: true,
      normName,
      splitName,
      rawNorm,
      compactName,
      words: splitName.split(/[\s-]+/).filter(Boolean),
      crsLower: crs ? crs.toLowerCase() : "",
      tiplocLower: tiploc.toLowerCase(),
      qualityRank,
      isXCrs: Boolean(crs && crs.startsWith("X")),
      isOperational: !crs,
      isNationalRail: Boolean(entry.nr),
    };

    if (crs) {
      const existing = byCrs.get(crs);
      const preferredTiploc = PRIMARY_TIPLOC_BY_CRS[crs];
      const existingIsPrimary =
        Boolean(preferredTiploc) && existing?.tiploc === preferredTiploc;
      const candidateIsPrimary =
        Boolean(preferredTiploc) && candidate.tiploc === preferredTiploc;

      const shouldReplace =
        !existing ||
        (candidateIsPrimary && !existingIsPrimary) ||
        (!existingIsPrimary &&
          ((candidate.isNationalRail && !existing.isNationalRail) ||
            (candidate.isNationalRail === existing.isNationalRail &&
              (candidate.qualityRank < existing.qualityRank ||
                (candidate.qualityRank === existing.qualityRank &&
                  candidate.tiploc.length < existing.tiploc.length)))));

      if (shouldReplace) {
        byCrs.set(crs, candidate);
      }
    } else if (!noCrsByName.has(normName)) {
      noCrsByName.set(normName, candidate);
    }
  }

  return [...byCrs.values(), ...noCrsByName.values()];
})();

const PRIMARY_BY_CRS_INDEX: Map<string, IndexedStation> = new Map(
  DEDUPED_STATIONS.filter((st) => Boolean(st.crs)).map((st) => [
    st.crs as string,
    st,
  ]),
);

export function cleanStationQuery(text: string): string {
  const norm = normalizeStationSearch(text);
  if (!norm) return "";
  const stripped = norm
    .replace(/\b(station|railway|train|rail|stn)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || norm;
}

function scoreStationMatch(
  normName: string,
  splitName: string,
  compactName: string,
  words: string[],
  crsLower: string,
  tiplocLower: string,
  qNorm: string,
  qSplit: string,
  qCompact: string,
  passengerOnly: boolean,
): number | null {
  if (!qNorm && !qCompact) return null;
  if (crsLower === qNorm || (!passengerOnly && tiplocLower === qNorm)) {
    return 0;
  }
  const londonCompact = `london${qCompact}`;
  if (
    normName === qNorm ||
    normName === `london ${qNorm}` ||
    splitName === qSplit ||
    splitName === `london ${qSplit}` ||
    (qCompact.length >= 3 &&
      (compactName === qCompact || compactName === londonCompact))
  ) {
    return 1;
  }
  if (
    normName.startsWith(qNorm) ||
    normName.startsWith(`london ${qNorm}`) ||
    splitName.startsWith(qSplit) ||
    splitName.startsWith(`london ${qSplit}`) ||
    (qCompact.length >= 3 &&
      (compactName.startsWith(qCompact) ||
        compactName.startsWith(londonCompact))) ||
    (qNorm.length >= 2 && crsLower.startsWith(qNorm))
  ) {
    return 2;
  }
  if (words.some((w) => w.startsWith(qNorm) || w.startsWith(qSplit))) {
    return 3;
  }
  const qTokens = (qSplit || qNorm).split(/[\s-]+/).filter(Boolean);
  if (
    qTokens.length >= 2 &&
    qTokens.every(
      (tok) => words.some((w) => w.startsWith(tok)) || crsLower === tok,
    )
  ) {
    return 3;
  }
  if (
    normName.includes(qNorm) ||
    splitName.includes(qSplit) ||
    (qCompact.length >= 3 && compactName.includes(qCompact)) ||
    (!passengerOnly && tiplocLower.includes(qNorm))
  ) {
    return 4;
  }
  return null;
}

function scoreStationFuzzy(name: string, qSplit: string): number | null {
  const qTokens = qSplit.split(/[\s-]+/).filter(Boolean);
  if (qTokens.length === 0) return null;
  const qCompact = qTokens.join("");
  if (qCompact.length < 3 || /^\d+$/.test(qCompact)) return null;

  const folded = foldSearchValue(name);
  const stationNorm = {
    norm: normalizeStationRaw(name),
    punctFree: normalizeStationSearch(name),
    splitNorm: normalizeStationSplit(name),
    compact: compactSearchText(normalizeStationSearch(name)),
  };

  if (qTokens.length === 1) {
    return (
      scoreDamerauFuzzyValue(stationNorm, qCompact) ??
      scoreDamerauFuzzyValue(folded, qCompact)
    );
  }

  let total = 0;
  let usedFuzzy = false;
  const words = stationNorm.splitNorm.split(/\s+/).filter(Boolean);
  for (const tok of qTokens) {
    const direct =
      words.some((w) => w.startsWith(tok)) ||
      (tok.length >= 3 && stationNorm.compact.includes(tok));
    if (direct) continue;
    const fs =
      scoreDamerauFuzzyValue(stationNorm, tok) ??
      scoreDamerauFuzzyValue(folded, tok);
    if (fs === null) return null;
    usedFuzzy = true;
    total += fs;
  }
  return usedFuzzy ? total / qTokens.length : 0.4;
}

export function getStationMatchRank(
  station: Pick<ResolvedStation, "name" | "crs" | "tiploc">,
  query: string,
  passengerOnly = false,
): number | null {
  const qNorm = normalizeStationSearch(query);
  if (!qNorm) return null;
  const qSplit = normalizeStationSplit(query);
  const qCompact = compactSearchText(qNorm);

  const normName = normalizeStationSearch(station.name);
  const splitName = normalizeStationSplit(station.name);
  const compactName = compactSearchText(normName);
  const words = splitName.split(/[\s-]+/).filter(Boolean);
  const crsLower = station.crs?.toLowerCase() ?? "";
  const tiplocLower = station.tiploc.toLowerCase();

  const direct = scoreStationMatch(
    normName,
    splitName,
    compactName,
    words,
    crsLower,
    tiplocLower,
    qNorm,
    qSplit,
    qCompact,
    passengerOnly,
  );
  if (direct !== null) return direct;

  const cleaned = cleanStationQuery(query);
  if (cleaned !== qNorm) {
    const cleanedSplit = normalizeStationSplit(cleaned);
    const cleanedCompact = compactSearchText(cleaned);
    const cleanRank = scoreStationMatch(
      normName,
      splitName,
      compactName,
      words,
      crsLower,
      tiplocLower,
      cleaned,
      cleanedSplit,
      cleanedCompact,
      passengerOnly,
    );
    if (cleanRank !== null) return cleanRank;
  }

  const fuzzyQ = cleaned || qNorm;
  if (compactSearchText(fuzzyQ).length >= 3) {
    const fuzzyScore = scoreStationFuzzy(station.name, normalizeStationSplit(fuzzyQ));
    if (fuzzyScore !== null) return 5;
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
  const qSplit = normalizeStationSplit(query);
  const qCompact = compactSearchText(qNorm);
  const qClean = cleanStationQuery(query);
  const qCleanSplit = normalizeStationSplit(qClean);
  const qCleanCompact = compactSearchText(qClean);

  const passengerOnly = Boolean(options?.passengerOnly);
  const scored: Array<{
    station: IndexedStation;
    matchRank: number;
    fuzzyScore: number;
  }> = [];

  for (const st of DEDUPED_STATIONS) {
    if (passengerOnly) {
      if (st.isOperational || !st.isNationalRail) continue;
      if (st.isXCrs && st.crsLower !== qNorm && st.crsLower !== qClean) continue;
    }

    let matchRank = scoreStationMatch(
      st.normName,
      st.splitName,
      st.compactName,
      st.words,
      st.crsLower,
      st.tiplocLower,
      qNorm,
      qSplit,
      qCompact,
      passengerOnly,
    );
    if (matchRank === null && qClean !== qNorm) {
      matchRank = scoreStationMatch(
        st.normName,
        st.splitName,
        st.compactName,
        st.words,
        st.crsLower,
        st.tiplocLower,
        qClean,
        qCleanSplit,
        qCleanCompact,
        passengerOnly,
      );
    }

    if (matchRank !== null) {
      scored.push({ station: st, matchRank, fuzzyScore: 0 });
    }
  }

  const hasStrongDirect = scored.some((s) => s.matchRank <= 2);
  if (
    qCleanCompact.length >= 3 &&
    (scored.length === 0 || (scored.length < limit && !hasStrongDirect))
  ) {
    const seen = new Set(scored.map((s) => s.station.tiploc));
    for (const st of DEDUPED_STATIONS) {
      if (seen.has(st.tiploc)) continue;
      if (passengerOnly) {
        if (st.isOperational || !st.isNationalRail) continue;
        if (st.isXCrs) continue;
      }
      const fs = scoreStationFuzzy(st.name, qCleanSplit || qSplit);
      if (fs !== null) {
        scored.push({ station: st, matchRank: 5, fuzzyScore: fs });
      }
    }
  }

  scored.sort((a, b) => {
    if (a.matchRank !== b.matchRank) return a.matchRank - b.matchRank;
    if (a.matchRank === 5 && Math.abs(a.fuzzyScore - b.fuzzyScore) > 1e-6) {
      return a.fuzzyScore - b.fuzzyScore;
    }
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

const ALL_NATIONAL_RAIL_STATIONS: ResolvedStation[] = DEDUPED_STATIONS.filter(
  (st) =>
    st.isNationalRail &&
    !st.isOperational &&
    !st.isXCrs &&
    Boolean(st.crs) &&
    !isOperationalNonStation(st.tiploc) &&
    !isNonRailLocation(st.tiploc),
)
  .map((st) => ({
    tiploc: st.tiploc,
    name: st.name,
    crs: st.crs,
    known: true,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function getAllNationalRailStations(): ResolvedStation[] {
  return ALL_NATIONAL_RAIL_STATIONS;
}

function safeDecodeParam(code: string): string {
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
}

export function resolveStationByCode(code: string): ResolvedStation | null {
  const clean = safeDecodeParam(code).trim().toUpperCase();
  if (!clean) return null;

  if (STATION_MAP[clean]) {
    return {
      tiploc: clean,
      name: STATION_MAP[clean].name,
      crs: STATION_MAP[clean].crs,
      known: true,
    };
  }

  const lookup = CRS_ALIASES[clean] ?? clean;
  const preferredTiploc = PRIMARY_TIPLOC_BY_CRS[lookup];
  if (preferredTiploc && STATION_MAP[preferredTiploc]) {
    return {
      tiploc: preferredTiploc,
      name: STATION_MAP[preferredTiploc].name,
      crs: STATION_MAP[preferredTiploc].crs,
      known: true,
    };
  }

  const primary = PRIMARY_BY_CRS_INDEX.get(lookup);
  if (primary) {
    return {
      tiploc: primary.tiploc,
      name: primary.name,
      crs: primary.crs,
      known: true,
    };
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
  const clean = safeDecodeParam(code).trim().toUpperCase();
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

  const lookup = CRS_ALIASES[clean] ?? clean;
  for (const [tpl, entry] of Object.entries(STATION_MAP)) {
    if (entry.crs && entry.crs.toUpperCase() === lookup) {
      matched.add(tpl);
    }
  }

  return matched.size > 0 ? Array.from(matched) : [clean];
}
