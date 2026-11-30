import { resolveOperator } from "./operators";
import {
  filterRideCandidates,
  type DurationBucket,
  type RandomRideCandidate,
  type RandomRideMode,
  type SectorFilter,
} from "./random-ride-engine";
import { buildRouteSlug, resolveStationByCode } from "./stations";

interface CuratedRouteSpec {
  originCrs: string;
  destCrs: string;
  tocCode: string;
  avgDurationMin: number;
  tagline: string;
}

const CURATED_SPECS: CuratedRouteSpec[] = [
  // Long-distance & iconic UK journeys
  { originCrs: "KGX", destCrs: "EDB", tocCode: "GR", avgDurationMin: 268, tagline: "East Coast Main Line" },
  { originCrs: "KGX", destCrs: "YRK", tocCode: "GR", avgDurationMin: 112, tagline: "East Coast Express" },
  { originCrs: "KGX", destCrs: "NCL", tocCode: "GR", avgDurationMin: 174, tagline: "Tyne Valley Flyer" },
  { originCrs: "KGX", destCrs: "CBG", tocCode: "GN", avgDurationMin: 50, tagline: "Cambridge Cruiser" },
  { originCrs: "PAD", destCrs: "PNZ", tocCode: "GW", avgDurationMin: 305, tagline: "Cornish Riviera Main Line" },
  { originCrs: "PAD", destCrs: "EXD", tocCode: "GW", avgDurationMin: 132, tagline: "West of England Express" },
  { originCrs: "PAD", destCrs: "BRI", tocCode: "GW", avgDurationMin: 98, tagline: "Great Western Main Line" },
  { originCrs: "PAD", destCrs: "CDF", tocCode: "GW", avgDurationMin: 114, tagline: "South Wales Main Line" },
  { originCrs: "PAD", destCrs: "OXF", tocCode: "GW", avgDurationMin: 56, tagline: "Thames Valley & Oxford" },
  { originCrs: "PAD", destCrs: "RDG", tocCode: "GW", avgDurationMin: 24, tagline: "Berkshire Express Hop" },
  { originCrs: "EUS", destCrs: "MAN", tocCode: "VT", avgDurationMin: 127, tagline: "West Coast Pendolino" },
  { originCrs: "EUS", destCrs: "LIV", tocCode: "VT", avgDurationMin: 134, tagline: "Mersey Express" },
  { originCrs: "EUS", destCrs: "BHM", tocCode: "VT", avgDurationMin: 82, tagline: "West Midlands Main Line" },
  { originCrs: "EUS", destCrs: "GLC", tocCode: "VT", avgDurationMin: 274, tagline: "Anglo-Scottish West Coast" },
  { originCrs: "EUS", destCrs: "INV", tocCode: "CS", avgDurationMin: 685, tagline: "Highland Caledonian Sleeper" },
  { originCrs: "STP", destCrs: "SHF", tocCode: "EM", avgDurationMin: 122, tagline: "Midland Main Line" },
  { originCrs: "STP", destCrs: "NOT", tocCode: "EM", avgDurationMin: 105, tagline: "East Midlands Express" },
  { originCrs: "STP", destCrs: "BTN", tocCode: "TL", avgDurationMin: 76, tagline: "Thameslink Coast Run" },
  { originCrs: "VIC", destCrs: "BTN", tocCode: "SN", avgDurationMin: 58, tagline: "Brighton Main Line" },
  { originCrs: "WAT", destCrs: "SOU", tocCode: "SW", avgDurationMin: 79, tagline: "South West Main Line" },
  { originCrs: "WAT", destCrs: "BMH", tocCode: "SW", avgDurationMin: 112, tagline: "Dorset Coast Express" },
  { originCrs: "WAT", destCrs: "EXD", tocCode: "SW", avgDurationMin: 205, tagline: "West of England Line" },
  { originCrs: "LST", destCrs: "NRW", tocCode: "LE", avgDurationMin: 110, tagline: "Great Eastern Main Line" },
  { originCrs: "MYB", destCrs: "OXF", tocCode: "CH", avgDurationMin: 66, tagline: "Chiltern Main Line" },
  { originCrs: "MYB", destCrs: "BHM", tocCode: "CH", avgDurationMin: 104, tagline: "Chiltern Birmingham Line" },

  // Cross-country & Regional lines
  { originCrs: "BHM", destCrs: "EDB", tocCode: "XC", avgDurationMin: 252, tagline: "CrossCountry Northbound" },
  { originCrs: "BHM", destCrs: "BRI", tocCode: "XC", avgDurationMin: 86, tagline: "Lickey Incline Corridor" },
  { originCrs: "BHM", destCrs: "PLY", tocCode: "XC", avgDurationMin: 218, tagline: "South West Voyager" },
  { originCrs: "BHM", destCrs: "YRK", tocCode: "XC", avgDurationMin: 128, tagline: "Midlands to Yorkshire" },
  { originCrs: "BRI", destCrs: "EXD", tocCode: "GW", avgDurationMin: 65, tagline: "Somerset Levels Line" },
  { originCrs: "BRI", destCrs: "CDF", tocCode: "GW", avgDurationMin: 50, tagline: "Severn Tunnel Crossing" },
  { originCrs: "BRI", destCrs: "PLY", tocCode: "GW", avgDurationMin: 124, tagline: "Devon Coast Main Line" },
  { originCrs: "MAN", destCrs: "YRK", tocCode: "TP", avgDurationMin: 76, tagline: "TransPennine Express" },
  { originCrs: "MAN", destCrs: "NCL", tocCode: "TP", avgDurationMin: 148, tagline: "North TransPennine" },
  { originCrs: "MAN", destCrs: "LDS", tocCode: "TP", avgDurationMin: 56, tagline: "Pennine Summit Hop" },
  { originCrs: "MAN", destCrs: "LIV", tocCode: "NT", avgDurationMin: 36, tagline: "Chat Moss Rail Link" },
  { originCrs: "MAN", destCrs: "SHF", tocCode: "TP", avgDurationMin: 52, tagline: "Hope Valley Scenic Line" },
  { originCrs: "LDS", destCrs: "CAR", tocCode: "NT", avgDurationMin: 168, tagline: "Settle & Carlisle Line" },
  { originCrs: "LDS", destCrs: "YRK", tocCode: "TP", avgDurationMin: 25, tagline: "Yorkshire Triangle Dash" },
  { originCrs: "YRK", destCrs: "NCL", tocCode: "GR", avgDurationMin: 61, tagline: "Durham Coast & Vale" },
  { originCrs: "YRK", destCrs: "SHF", tocCode: "XC", avgDurationMin: 48, tagline: "Dearne Valley Link" },
  { originCrs: "CDF", destCrs: "MAN", tocCode: "AW", avgDurationMin: 196, tagline: "Welsh Marches Line" },
  { originCrs: "CRE", destCrs: "LIV", tocCode: "LM", avgDurationMin: 38, tagline: "Weaver Junction Hop" },

  // Scotland
  { originCrs: "EDB", destCrs: "GLQ", tocCode: "SR", avgDurationMin: 48, tagline: "Edinburgh–Glasgow Express" },
  { originCrs: "EDB", destCrs: "ABD", tocCode: "SR", avgDurationMin: 152, tagline: "Forth & Tay Bridges" },
  { originCrs: "EDB", destCrs: "INV", tocCode: "SR", avgDurationMin: 214, tagline: "Highland Main Line" },
  { originCrs: "EDB", destCrs: "NCL", tocCode: "GR", avgDurationMin: 91, tagline: "Berwick Coastal Cliffs" },
  { originCrs: "GLQ", destCrs: "FTW", tocCode: "SR", avgDurationMin: 228, tagline: "West Highland Line" },
  { originCrs: "GLC", destCrs: "CAR", tocCode: "VT", avgDurationMin: 74, tagline: "Beattock Summit Run" },
];

function buildCandidate(
  originCode: string,
  destCode: string,
  tocCode: string,
  avgDurationMin: number,
  tagline: string,
): RandomRideCandidate {
  const origin = resolveStationByCode(originCode);
  const dest = resolveStationByCode(destCode);
  const op = resolveOperator(tocCode);
  const oName = origin?.name ?? originCode;
  const dName = dest?.name ?? destCode;
  const oCrs = origin?.crs ?? originCode;
  const dCrs = dest?.crs ?? destCode;
  const routeSlug =
    origin?.known && dest?.known
      ? buildRouteSlug(origin.tiploc, dest.tiploc)
      : null;

  return {
    id: `${oCrs}-${dCrs}-${op.code}`,
    originCode: oCrs,
    originName: oName,
    originCrs: oCrs,
    destCode: dCrs,
    destName: dName,
    destCrs: dCrs,
    tocCode: op.code,
    operatorName: op.name,
    operatorShortName: op.shortName,
    operatorAccentHex: op.accentHex,
    delayRepayMin: op.delayRepayMin,
    ppmSector: op.ppmSector,
    routeSlug,
    avgDurationMin,
    ppmPct: null,
    avgDelayMin: null,
    totalRuns: 0,
    tagline,
  };
}

export function getCuratedRandomRides({
  mode,
  fromCode,
  duration = "all",
  sector = "all",
  toc = null,
}: {
  mode: RandomRideMode;
  fromCode?: string | null;
  duration?: DurationBucket;
  sector?: SectorFilter;
  toc?: string | null;
}): RandomRideCandidate[] {
  const cleanFrom = fromCode?.trim().toUpperCase() || null;

  let pool: RandomRideCandidate[] = [];

  if (mode === "from" && cleanFrom) {
    const seenDest = new Set<string>();
    for (const spec of CURATED_SPECS) {
      if (spec.originCrs === cleanFrom && !seenDest.has(spec.destCrs)) {
        seenDest.add(spec.destCrs);
        pool.push(
          buildCandidate(
            spec.originCrs,
            spec.destCrs,
            spec.tocCode,
            spec.avgDurationMin,
            spec.tagline,
          ),
        );
      } else if (spec.destCrs === cleanFrom && !seenDest.has(spec.originCrs)) {
        seenDest.add(spec.originCrs);
        pool.push(
          buildCandidate(
            spec.destCrs,
            spec.originCrs,
            spec.tocCode,
            spec.avgDurationMin,
            spec.tagline,
          ),
        );
      }
    }
  } else {
    pool = CURATED_SPECS.map((spec) =>
      buildCandidate(
        spec.originCrs,
        spec.destCrs,
        spec.tocCode,
        spec.avgDurationMin,
        spec.tagline,
      ),
    );
  }

  return filterRideCandidates(pool, { duration, sector, toc });
}
