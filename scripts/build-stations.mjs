import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Fallback TIPLOC -> station/CRS mappings if offline or absent from CORPUS.
 */
const CURATED_TIPLOCS = {
  ACHHSHL: { name: "Achnashellach", crs: "ACH", nr: true },
  ACHILCK: { name: "Auchinleck", crs: "AUK", nr: true },
  BEULYPK: { name: "Beaulieu Park", crs: "BPA", nr: true },
  BLGRY: { name: "Balgray", crs: "BGY", nr: true },
  BRSTBRB: { name: "Bristol Brabazon", crs: "BBZ", nr: true },
  DIDCOTP: { name: "Didcot Parkway", crs: "DID", nr: true },
  EDINBUR: { name: "Edinburgh Waverley", crs: "EDB", nr: true },
  EUSTON: { name: "London Euston", crs: "EUS", nr: true },
  GLGC: { name: "Glasgow Central", crs: "GLC", nr: true },
  KNGX: { name: "London King's Cross", crs: "KGX", nr: true },
  LIVST: { name: "London Liverpool Street", crs: "LST", nr: true },
  MNCRPIC: { name: "Manchester Piccadilly", crs: "MAN", nr: true },
  OKHMPIC: { name: "Okehampton Interchange", crs: "OKI", nr: true },
  PADTON: { name: "London Paddington", crs: "PAD", nr: true },
  STPX: { name: "London St Pancras International", crs: "STP", nr: true },
  VICTRIA: { name: "London Victoria", crs: "VIC", nr: true },
  WATRLMN: { name: "London Waterloo", crs: "WAT", nr: true },
};

/**
 * Unconditional overrides for split-platform / multi-section terminal TIPLOCs
 * that CORPUS leaves without a CRS or under sub-location pseudo-CRS codes.
 */
const TIPLOC_OVERRIDES = {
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

const LOWERCASE_WORDS = new Set([
  "of",
  "on",
  "upon",
  "in",
  "the",
  "at",
  "and",
  "by",
  "for",
  "de",
  "la",
  "under",
  "next",
  "cum",
  "super",
]);

const ABBREVIATION_MAP = {
  JN: "Junction",
  JCN: "Junction",
  RD: "Road",
  PK: "Park",
  PKWY: "Parkway",
  INTL: "International",
  CEN: "Central",
  CTRL: "Central",
  STN: "Station",
  "L.L.": "Low Level",
  "H.L.": "High Level",
  HL: "High Level",
  LL: "Low Level",
  SDO: "Sidings",
  SDGS: "Sidings",
  SDG: "Siding",
  LOOP: "Loop",
  TMD: "TMD",
  DEPOT: "Depot",
  YARD: "Yard",
  SIG: "Signal",
};

function formatWordToken(token, isFirst) {
  const match = token.match(/^([("']*)([^)"']+)([)"']*)$/);
  if (!match) return token;
  const [, prefix, core, suffix] = match;
  const upper = core.toUpperCase();
  if (ABBREVIATION_MAP[upper]) {
    return `${prefix}${ABBREVIATION_MAP[upper]}${suffix}`;
  }

  // Preserve hyphenated words like BERWICK-UPON-TWEED
  if (core.includes("-")) {
    const formatted = core
      .split("-")
      .map((part, pIdx) => {
        const pLower = part.toLowerCase();
        if (pIdx > 0 && LOWERCASE_WORDS.has(pLower)) return pLower;
        return pLower.charAt(0).toUpperCase() + pLower.slice(1);
      })
      .join("-");
    return `${prefix}${formatted}${suffix}`;
  }

  const lower = core.toLowerCase();
  if (!isFirst && !prefix && LOWERCASE_WORDS.has(lower)) {
    return `${prefix}${lower}${suffix}`;
  }

  // Handle O'Connor / King's style apostrophes cleanly
  if (lower.includes("'")) {
    const [before, after] = lower.split("'");
    const capBefore = before.charAt(0).toUpperCase() + before.slice(1);
    const formatted =
      after === "s"
        ? `${capBefore}'s`
        : `${capBefore}'${after.charAt(0).toUpperCase()}${after.slice(1)}`;
    return `${prefix}${formatted}${suffix}`;
  }

  return `${prefix}${lower.charAt(0).toUpperCase() + lower.slice(1)}${suffix}`;
}

function toTitleCaseNlc(raw) {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned === ".") return "";

  const tokens = cleaned.split(" ");
  return tokens.map((token, idx) => formatWordToken(token, idx === 0)).join(" ");
}

async function tryFetchJson(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function main() {
  const stations = {};

  // 1. Fetch official National Rail station names keyed by CRS (davwheat/uk-railway-stations)
  const nameByCrs = new Map();
  const davwheat = await tryFetchJson(
    "https://raw.githubusercontent.com/davwheat/uk-railway-stations/main/stations.json",
  );
  if (Array.isArray(davwheat)) {
    for (const row of davwheat) {
      const crs =
        typeof row?.crsCode === "string"
          ? row.crsCode.trim().toUpperCase()
          : "";
      const name =
        typeof row?.stationName === "string" ? row.stationName.trim() : "";
      if (crs && name) {
        nameByCrs.set(crs, name);
      }
    }
    console.log(
      `[build-stations] Loaded ${nameByCrs.size} CRS station names from uk-railway-stations.`,
    );
  }

  const NEW_NR_STATIONS_BY_CRS = new Map([
    ["BPA", "Beaulieu Park"],
    ["BGY", "Balgray"],
    ["BBZ", "Bristol Brabazon"],
    ["OKI", "Okehampton Interchange"],
  ]);
  for (const [crs, name] of NEW_NR_STATIONS_BY_CRS) {
    if (!nameByCrs.has(crs)) {
      nameByCrs.set(crs, name);
    }
  }

  // 2. Fetch full Network Rail CORPUS extract (TIPLOC -> 3ALPHA CRS + NLCDESC)
  const corpus = await tryFetchJson(
    "https://raw.githubusercontent.com/anisotropi4/woodpecker/main/CORPUSExtract.json",
  );
  const corpusRows = Array.isArray(corpus?.TIPLOCDATA) ? corpus.TIPLOCDATA : [];
  if (corpusRows.length > 0) {
    for (const entry of corpusRows) {
      const tiploc =
        typeof entry?.TIPLOC === "string"
          ? entry.TIPLOC.trim().toUpperCase()
          : "";
      if (!tiploc) continue;

      const rawCrs =
        typeof entry?.["3ALPHA"] === "string"
          ? entry["3ALPHA"].trim().toUpperCase()
          : "";
      const crs = rawCrs.length === 3 ? rawCrs : null;
      const nr = Boolean(crs && nameByCrs.has(crs));
      const nlcDesc =
        typeof entry?.NLCDESC === "string" ? entry.NLCDESC.trim() : "";

      const name =
        (crs ? nameByCrs.get(crs) : null) || toTitleCaseNlc(nlcDesc) || "";
      if (!name) continue;

      const existing = stations[tiploc];
      // Prefer National Rail passenger stations and entries with a 3-letter CRS code
      const shouldReplace =
        !existing ||
        (!existing.nr && nr) ||
        (!existing.crs && Boolean(crs));
      if (shouldReplace) {
        stations[tiploc] = nr ? { name, crs, nr: true } : { name, crs };
      }
    }
    console.log(
      `[build-stations] Processed ${corpusRows.length} CORPUS entries into ${Object.keys(stations).length} unique TIPLOCs.`,
    );
  }

  // 3. Apply curated fallback only for TIPLOCs absent from CORPUS
  for (const [tiploc, entry] of Object.entries(CURATED_TIPLOCS)) {
    if (!stations[tiploc]) {
      stations[tiploc] = entry;
    }
  }

  // 4. Apply unconditional London hub / split-station TIPLOC overrides
  for (const [tiploc, entry] of Object.entries(TIPLOC_OVERRIDES)) {
    stations[tiploc] = entry;
  }

  // Sort deterministically and write compact JSON
  const sorted = {};
  for (const key of Object.keys(stations).sort()) {
    sorted[key] = stations[key];
  }

  const outPath = resolve(process.cwd(), "src/data/stations.json");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(sorted) + "\n", "utf8");
  console.log(
    `[build-stations] Wrote ${Object.keys(sorted).length} TIPLOC mappings to ${outPath}`,
  );
}

main().catch((err) => {
  console.error("[build-stations] Failed:", err);
  process.exit(1);
});
