import type { StationOption } from "@/components/StationCombobox";
import { resolveOperator } from "./operators";
import {
  createPRNG,
  filterRideCandidates,
  type ConnectionFilter,
  type DurationBucket,
  type RandomRideCandidate,
  type RandomRideLeg,
  type RandomRideMode,
  type SectorFilter,
} from "./random-ride-engine";
import {
  buildRouteSlug,
  getAllNationalRailStations,
  resolveStationByCode,
  type ResolvedStation,
} from "./stations";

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

const INTERCHANGE_HUB_CODES = [
  "PAD",
  "EUS",
  "KGX",
  "WAT",
  "STP",
  "BHM",
  "MAN",
  "YRK",
  "BRI",
  "EDB",
  "GLC",
  "LDS",
  "CRE",
  "RDG",
];

function getStationInfo(code: string): {
  code: string;
  name: string;
  crs: string | null;
  tiploc: string;
  known: boolean;
} {
  const resolved = resolveStationByCode(code);
  if (resolved) {
    return {
      code: resolved.crs ?? resolved.tiploc,
      name: resolved.name,
      crs: resolved.crs,
      tiploc: resolved.tiploc,
      known: resolved.known,
    };
  }
  return {
    code,
    name: code,
    crs: code.length === 3 ? code : null,
    tiploc: code,
    known: false,
  };
}

function buildDirectCandidate(
  originCode: string,
  destCode: string,
  tocCode: string,
  avgDurationMin: number | null,
  tagline: string,
): RandomRideCandidate {
  const origin = getStationInfo(originCode);
  const dest = getStationInfo(destCode);
  const isNetworkGeneric = tocCode === "NR";
  const op = isNetworkGeneric ? null : resolveOperator(tocCode);

  const routeSlug =
    origin.known && dest.known && !isNetworkGeneric
      ? buildRouteSlug(origin.tiploc, dest.tiploc)
      : null;

  const leg: RandomRideLeg = {
    originCode: origin.code,
    originName: origin.name,
    destCode: dest.code,
    destName: dest.name,
    tocCode: op?.code ?? "NR",
    operatorShortName: op?.shortName ?? "National Rail",
    operatorAccentHex: op?.accentHex ?? "#003875",
    avgDurationMin,
    routeSlug,
  };

  return {
    id: `${origin.code}-${dest.code}-${leg.tocCode}-direct`,
    originCode: origin.code,
    originName: origin.name,
    originCrs: origin.crs,
    destCode: dest.code,
    destName: dest.name,
    destCrs: dest.crs,
    tocCode: leg.tocCode,
    operatorName: op?.name ?? "National Rail Network",
    operatorShortName: leg.operatorShortName,
    operatorAccentHex: leg.operatorAccentHex,
    delayRepayMin: op?.delayRepayMin ?? 15,
    ppmSector: op?.ppmSector ?? "regional",
    routeSlug,
    avgDurationMin,
    ppmPct: null,
    avgDelayMin: null,
    totalRuns: 0,
    tagline,
    isLive: false,
    rideKind: "network-direct",
    changes: 0,
    viaNames: [],
    legs: [leg],
  };
}

function buildMultiLegNetworkCandidate(
  origin: { code: string; name: string; crs: string | null },
  hub: { code: string; name: string; crs: string | null },
  dest: { code: string; name: string; crs: string | null },
  leg2Spec: CuratedRouteSpec | null,
  tagline: string,
): RandomRideCandidate {
  const leg2Op = leg2Spec ? resolveOperator(leg2Spec.tocCode) : null;
  const leg2OriginInfo = getStationInfo(hub.code);
  const leg2DestInfo = getStationInfo(dest.code);
  const leg2Slug =
    leg2Spec && leg2OriginInfo.known && leg2DestInfo.known
      ? buildRouteSlug(leg2OriginInfo.tiploc, leg2DestInfo.tiploc)
      : null;

  const leg1: RandomRideLeg = {
    originCode: origin.code,
    originName: origin.name,
    destCode: hub.code,
    destName: hub.name,
    tocCode: "NR",
    operatorShortName: "Connecting service",
    operatorAccentHex: "#003875",
    avgDurationMin: null,
    routeSlug: null,
  };

  const leg2: RandomRideLeg = {
    originCode: hub.code,
    originName: hub.name,
    destCode: dest.code,
    destName: dest.name,
    tocCode: leg2Op?.code ?? "NR",
    operatorShortName: leg2Op?.shortName ?? "National Rail",
    operatorAccentHex: leg2Op?.accentHex ?? "#003875",
    avgDurationMin: leg2Spec?.avgDurationMin ?? null,
    routeSlug: leg2Slug,
  };

  const approxDurationMin =
    leg2Spec != null
      ? leg2Spec.avgDurationMin <= 30
        ? leg2Spec.avgDurationMin + 15
        : leg2Spec.avgDurationMin + 25
      : null;

  return {
    id: `${origin.code}-${hub.code}-${dest.code}-${leg2.tocCode}-multi`,
    originCode: origin.code,
    originName: origin.name,
    originCrs: origin.crs,
    destCode: dest.code,
    destName: dest.name,
    destCrs: dest.crs,
    tocCode: leg2.tocCode,
    operatorName: leg2Op ? `${leg2Op.name} (via ${hub.name})` : `National Rail (via ${hub.name})`,
    operatorShortName: leg2Op?.shortName ?? "National Rail",
    operatorAccentHex: leg2.operatorAccentHex,
    delayRepayMin: leg2Op?.delayRepayMin ?? 15,
    ppmSector: leg2Op?.ppmSector ?? "regional",
    routeSlug: null,
    avgDurationMin: approxDurationMin,
    ppmPct: null,
    avgDelayMin: null,
    totalRuns: 0,
    tagline,
    isLive: false,
    rideKind: "network-multi",
    changes: 1,
    viaNames: [hub.name],
    legs: [leg1, leg2],
  };
}

function deterministicSampleStations(
  allStations: ResolvedStation[],
  count: number,
  seed: string,
  excludeCodes: Set<string>,
): ResolvedStation[] {
  const eligible = allStations.filter((st) => {
    const code = (st.crs ?? st.tiploc).toUpperCase();
    return !excludeCodes.has(code);
  });
  if (eligible.length <= count) return eligible;

  const prng = createPRNG(seed);
  const picked: ResolvedStation[] = [];
  const usedIndices = new Set<number>();

  // Spread deterministic picks across the full alphabetical/geographic list
  let attempts = 0;
  while (picked.length < count && attempts < count * 8) {
    attempts += 1;
    const idx = Math.floor(prng() * eligible.length);
    if (usedIndices.has(idx)) continue;
    usedIndices.add(idx);
    picked.push(eligible[idx]);
  }
  return picked;
}

export function buildDynamicNetworkRides({
  mode,
  originStation,
  excludeDestCodes,
  excludePairKeys,
  duration = "all",
  sector = "all",
  toc = null,
  connections = "all",
  maxResults = 140,
}: {
  mode: RandomRideMode;
  originStation: StationOption | null;
  excludeDestCodes?: Set<string>;
  excludePairKeys?: Set<string>;
  duration?: DurationBucket;
  sector?: SectorFilter;
  toc?: string | null;
  connections?: ConnectionFilter;
  maxResults?: number;
}): RandomRideCandidate[] {
  const prng = createPRNG(
    `${mode}:${originStation?.code ?? "ANY"}:${connections}:network`,
  );
  const allStations = getAllNationalRailStations();
  const hubs = INTERCHANGE_HUB_CODES.map((code) => getStationInfo(code));
  const pool: RandomRideCandidate[] = [];

  if (mode === "from" && originStation) {
    const cleanFrom = originStation.code.trim().toUpperCase();
    const seenDest = new Set<string>(excludeDestCodes ?? []);
    seenDest.add(cleanFrom);

    // 1. Direct or reversed corridors from CURATED_SPECS
    for (const spec of CURATED_SPECS) {
      if (spec.originCrs === cleanFrom && !seenDest.has(spec.destCrs)) {
        seenDest.add(spec.destCrs);
        pool.push(
          buildDirectCandidate(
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
          buildDirectCandidate(
            spec.destCrs,
            spec.originCrs,
            spec.tocCode,
            spec.avgDurationMin,
            spec.tagline,
          ),
        );
      }
    }

    // 2. Multi-leg backbone adventures: origin -> hub -> main-line corridor destination
    const originInfo = {
      code: cleanFrom,
      name: originStation.name,
      crs: originStation.crs,
    };

    const corridorCandidates: Array<{ hub: ReturnType<typeof getStationInfo>; spec: CuratedRouteSpec }> = [];
    for (const spec of CURATED_SPECS) {
      if (spec.originCrs !== cleanFrom && spec.destCrs !== cleanFrom) {
        const hubInfo = getStationInfo(spec.originCrs);
        corridorCandidates.push({ hub: hubInfo, spec });
        // Also allow reverse corridor from destCrs
        const revHub = getStationInfo(spec.destCrs);
        corridorCandidates.push({
          hub: revHub,
          spec: {
            ...spec,
            originCrs: spec.destCrs,
            destCrs: spec.originCrs,
          },
        });
      }
    }

    for (let i = corridorCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(prng() * (i + 1));
      [corridorCandidates[i], corridorCandidates[j]] = [
        corridorCandidates[j],
        corridorCandidates[i],
      ];
    }

    for (const { hub, spec } of corridorCandidates) {
      if (seenDest.has(spec.destCrs)) continue;
      if (hub.code === cleanFrom || hub.code === spec.destCrs) continue;
      seenDest.add(spec.destCrs);
      const destInfo = getStationInfo(spec.destCrs);
      pool.push(
        buildMultiLegNetworkCandidate(
          originInfo,
          hub,
          destInfo,
          spec,
          `${spec.tagline} via ${hub.name}`,
        ),
      );
      if (pool.length >= 65) break;
    }

    // 3. Full 2,600+ station National Rail Explorer destinations
    const sampledStations = deterministicSampleStations(
      allStations,
      90,
      `from:${cleanFrom}:all-uk`,
      seenDest,
    );

    const eligibleHubs = hubs.filter((h) => h.code !== cleanFrom);

    sampledStations.forEach((destSt, idx) => {
      const destCode = (destSt.crs ?? destSt.tiploc).toUpperCase();
      if (seenDest.has(destCode)) return;
      seenDest.add(destCode);

      const useMulti =
        connections === "multi" ||
        (connections === "all" && idx % 2 === 0 && eligibleHubs.length > 0);

      if (useMulti && eligibleHubs.length > 0) {
        const hubChoices = eligibleHubs.filter((h) => h.code !== destCode);
        const hub = hubChoices[Math.floor(prng() * hubChoices.length)];
        if (hub) {
          pool.push(
            buildMultiLegNetworkCandidate(
              originInfo,
              hub,
              { code: destCode, name: destSt.name, crs: destSt.crs },
              null,
              `Multi-line trip via ${hub.name}`,
            ),
          );
          return;
        }
      }

      pool.push(
        buildDirectCandidate(
          originInfo.code,
          destCode,
          "NR",
          null,
          "National Rail Network Adventure",
        ),
      );
    });
  } else {
    // "any" mode: Anywhere in Britain
    const seenPairs = new Set<string>(excludePairKeys ?? []);

    // 1. Direct curated main-line corridors
    for (const spec of CURATED_SPECS) {
      const key = `${spec.originCrs}:${spec.destCrs}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      pool.push(
        buildDirectCandidate(
          spec.originCrs,
          spec.destCrs,
          spec.tocCode,
          spec.avgDurationMin,
          spec.tagline,
        ),
      );
    }

    // 2. Dynamically stitched 2-leg corridor journeys sharing an interchange hub
    const incomingByHub = new Map<string, CuratedRouteSpec[]>();
    const outgoingByHub = new Map<string, CuratedRouteSpec[]>();
    for (const spec of CURATED_SPECS) {
      const out = outgoingByHub.get(spec.originCrs) ?? [];
      out.push(spec);
      outgoingByHub.set(spec.originCrs, out);

      const inc = incomingByHub.get(spec.destCrs) ?? [];
      inc.push(spec);
      incomingByHub.set(spec.destCrs, inc);
    }

    const stitched: RandomRideCandidate[] = [];
    for (const [hubCode, firstSpecs] of incomingByHub.entries()) {
      const secondSpecs = outgoingByHub.get(hubCode) ?? [];
      for (const s1 of firstSpecs) {
        for (const s2 of secondSpecs) {
          if (s1.originCrs === s2.destCrs) continue;
          const pairKey = `${s1.originCrs}:${s2.destCrs}`;
          if (seenPairs.has(pairKey)) continue;

          const orig = getStationInfo(s1.originCrs);
          const hub = getStationInfo(hubCode);
          const dest = getStationInfo(s2.destCrs);
          const op1 = resolveOperator(s1.tocCode);
          const op2 = resolveOperator(s2.tocCode);

          const leg1: RandomRideLeg = {
            originCode: orig.code,
            originName: orig.name,
            destCode: hub.code,
            destName: hub.name,
            tocCode: op1.code,
            operatorShortName: op1.shortName,
            operatorAccentHex: op1.accentHex,
            avgDurationMin: s1.avgDurationMin,
            routeSlug: buildRouteSlug(orig.tiploc, hub.tiploc),
          };
          const leg2: RandomRideLeg = {
            originCode: hub.code,
            originName: hub.name,
            destCode: dest.code,
            destName: dest.name,
            tocCode: op2.code,
            operatorShortName: op2.shortName,
            operatorAccentHex: op2.accentHex,
            avgDurationMin: s2.avgDurationMin,
            routeSlug: buildRouteSlug(hub.tiploc, dest.tiploc),
          };

          stitched.push({
            id: `${orig.code}-${hub.code}-${dest.code}-${op1.code}-${op2.code}`,
            originCode: orig.code,
            originName: orig.name,
            originCrs: orig.crs,
            destCode: dest.code,
            destName: dest.name,
            destCrs: dest.crs,
            tocCode: op2.code,
            operatorName: `${op1.shortName} + ${op2.shortName}`,
            operatorShortName: `${op1.shortName} / ${op2.shortName}`,
            operatorAccentHex: op2.accentHex,
            delayRepayMin: op2.delayRepayMin,
            ppmSector: op2.ppmSector,
            routeSlug: null,
            avgDurationMin: s1.avgDurationMin + s2.avgDurationMin + 12,
            ppmPct: null,
            avgDelayMin: null,
            totalRuns: 0,
            tagline: `Multi-line via ${hub.name}`,
            isLive: false,
            rideKind: "network-multi",
            changes: 1,
            viaNames: [hub.name],
            legs: [leg1, leg2],
          });
        }
      }
    }

    for (let i = stitched.length - 1; i > 0; i--) {
      const j = Math.floor(prng() * (i + 1));
      [stitched[i], stitched[j]] = [stitched[j], stitched[i]];
    }

    for (const item of stitched.slice(0, 45)) {
      seenPairs.add(`${item.originCode}:${item.destCode}`);
      pool.push(item);
    }

    // 3. Open-network random pairs across all 2,600+ UK stations
    const sampledOrigins = deterministicSampleStations(
      allStations,
      60,
      "any:origins",
      new Set(),
    );
    const sampledDests = deterministicSampleStations(
      allStations,
      60,
      "any:dests",
      new Set(),
    );

    for (let i = 0; i < Math.min(sampledOrigins.length, sampledDests.length); i++) {
      const origSt = sampledOrigins[i];
      const destSt = sampledDests[(i + 7) % sampledDests.length];
      const origCode = (origSt.crs ?? origSt.tiploc).toUpperCase();
      const destCode = (destSt.crs ?? destSt.tiploc).toUpperCase();
      if (origCode === destCode) continue;
      const pairKey = `${origCode}:${destCode}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      if (connections === "multi" || (connections === "all" && i % 2 === 0)) {
        const hubPool = hubs.filter(
          (h) => h.code !== origCode && h.code !== destCode,
        );
        const hub = hubPool[Math.floor(prng() * hubPool.length)];
        if (hub) {
          pool.push(
            buildMultiLegNetworkCandidate(
              { code: origCode, name: origSt.name, crs: origSt.crs },
              hub,
              { code: destCode, name: destSt.name, crs: destSt.crs },
              null,
              `Cross-country via ${hub.name}`,
            ),
          );
          continue;
        }
      }

      pool.push(
        buildDirectCandidate(
          origCode,
          destCode,
          "NR",
          null,
          "All-Britain Open Network Ride",
        ),
      );
    }
  }

  const filtered = filterRideCandidates(pool, {
    duration,
    sector,
    toc,
    liveOnly: false,
    connections,
  });

  return filtered.slice(0, maxResults);
}

/**
 * Backwards-compatible wrapper used by tests and non-live callers.
 */
export function getCuratedRandomRides({
  mode,
  fromCode,
  duration = "all",
  sector = "all",
  toc = null,
  connections = "all",
}: {
  mode: RandomRideMode;
  fromCode?: string | null;
  duration?: DurationBucket;
  sector?: SectorFilter;
  toc?: string | null;
  connections?: ConnectionFilter;
}): RandomRideCandidate[] {
  let originStation: StationOption | null = null;
  if (mode === "from" && fromCode?.trim()) {
    const info = getStationInfo(fromCode.trim().toUpperCase());
    originStation = {
      code: info.code,
      name: info.name,
      crs: info.crs,
    };
  }
  return buildDynamicNetworkRides({
    mode,
    originStation,
    duration,
    sector,
    toc,
    connections,
  });
}
