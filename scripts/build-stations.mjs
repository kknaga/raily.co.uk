import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Fallback TIPLOC -> station/CRS mappings if offline or absent from CORPUS.
 */
const CURATED_TIPLOCS = {
  ACHILCK: { name: "Achnashellach", crs: "ACH" },
  BHMNEW: { name: "Birmingham New Street", crs: "BHM" },
  DIDCOTP: { name: "Didcot Parkway", crs: "DID" },
  EDINBUR: { name: "Edinburgh Waverley", crs: "EDB" },
  EUSTON: { name: "London Euston", crs: "EUS" },
  GLGC: { name: "Glasgow Central", crs: "GLC" },
  GLGQ: { name: "Glasgow Queen Street", crs: "GLQ" },
  KNGX: { name: "London King's Cross", crs: "KGX" },
  LIVST: { name: "London Liverpool Street", crs: "LST" },
  MNCRPIC: { name: "Manchester Piccadilly", crs: "MAN" },
  PADTON: { name: "London Paddington", crs: "PAD" },
  STPX: { name: "London St Pancras International", crs: "STP" },
  VICTRIA: { name: "London Victoria", crs: "VIC" },
  WATRLMN: { name: "London Waterloo", crs: "WAT" },
};

/**
 * Unconditional overrides for split-platform / multi-section terminal TIPLOCs
 * that CORPUS leaves without a CRS or under sub-location pseudo-CRS codes.
 */
const TIPLOC_OVERRIDES = {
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

function toTitleCaseNlc(raw) {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  const tokens = cleaned.split(" ");
  return tokens
    .map((token, idx) => {
      const upper = token.toUpperCase();
      if (ABBREVIATION_MAP[upper]) return ABBREVIATION_MAP[upper];

      // Preserve hyphenated words like BERWICK-UPON-TWEED
      if (token.includes("-")) {
        return token
          .split("-")
          .map((part, pIdx) => {
            const pLower = part.toLowerCase();
            if (pIdx > 0 && LOWERCASE_WORDS.has(pLower)) return pLower;
            return pLower.charAt(0).toUpperCase() + pLower.slice(1);
          })
          .join("-");
      }

      const lower = token.toLowerCase();
      if (idx > 0 && LOWERCASE_WORDS.has(lower)) {
        return lower;
      }

      // Handle O'Connor / King's style apostrophes cleanly
      if (lower.includes("'")) {
        const [before, after] = lower.split("'");
        const capBefore = before.charAt(0).toUpperCase() + before.slice(1);
        return after === "s" ? `${capBefore}'s` : `${capBefore}'${after.charAt(0).toUpperCase()}${after.slice(1)}`;
      }

      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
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
      const nlcDesc =
        typeof entry?.NLCDESC === "string" ? entry.NLCDESC.trim() : "";

      const name =
        (crs ? nameByCrs.get(crs) : null) || toTitleCaseNlc(nlcDesc) || "";
      if (!name) continue;

      const existing = stations[tiploc];
      // Prefer entries with a 3-letter CRS code over non-CRS duplicates
      if (!existing || (!existing.crs && crs)) {
        stations[tiploc] = { name, crs };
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
