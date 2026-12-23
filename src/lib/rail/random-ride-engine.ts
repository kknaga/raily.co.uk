import type { PpmSector } from "./operators";

export type RandomRideMode = "any" | "from";
export type DurationBucket = "all" | "short" | "medium" | "long";
export type SectorFilter = "all" | PpmSector;
export type ConnectionFilter = "all" | "direct" | "multi";
export type RideKind =
  | "live-direct"
  | "live-multi"
  | "network-direct"
  | "network-multi";

export interface RandomRideLeg {
  originCode: string;
  originName: string;
  destCode: string;
  destName: string;
  tocCode: string;
  operatorShortName: string;
  operatorAccentHex: string;
  avgDurationMin: number | null;
  routeSlug: string | null;
}

export interface RandomRideCandidate {
  id: string;
  originCode: string;
  originName: string;
  originCrs: string | null;
  destCode: string;
  destName: string;
  destCrs: string | null;
  tocCode: string;
  operatorName: string;
  operatorShortName: string;
  operatorAccentHex: string;
  delayRepayMin: 15 | 30 | 60;
  ppmSector: PpmSector;
  routeSlug: string | null;
  avgDurationMin: number | null;
  ppmPct: number | null;
  avgDelayMin: number | null;
  totalRuns: number;
  tagline?: string;
  isLive: boolean;
  rideKind: RideKind;
  changes: number;
  viaNames: string[];
  legs: RandomRideLeg[];
}

export interface RideCollapseStage {
  stepIndex: number;
  activeIds: string[];
  justEliminatedId?: string;
  eliminatedSoFar: string[];
  chances: Record<string, number>;
  description: string;
  isFinalShowdown: boolean;
  isWinnerLocked: boolean;
}

export interface RideRollPlan {
  winner: RandomRideCandidate;
  runnerUp: RandomRideCandidate | null;
  initialContenders: RandomRideCandidate[];
  stages: RideCollapseStage[];
}

export interface SpeedOption {
  id: string;
  label: string;
  badge: string;
  totalMs: number;
}

export const SPEED_OPTIONS: SpeedOption[] = [
  { id: "instant", label: "Instant", badge: "0s", totalMs: 0 },
  { id: "express", label: "Express", badge: "3s", totalMs: 3000 },
  { id: "fast", label: "Fast", badge: "6s", totalMs: 6000 },
  { id: "scenic", label: "Scenic", badge: "10s", totalMs: 10000 },
  { id: "slow", label: "Slow", badge: "15s", totalMs: 15000 },
  { id: "manual", label: "Manual", badge: "Manual", totalMs: -1 },
];

export const DEFAULT_SPEED_ID = "scenic";

export function getSpeedOption(speedId: string | null | undefined): SpeedOption {
  return (
    SPEED_OPTIONS.find((opt) => opt.id === speedId) ??
    SPEED_OPTIONS.find((opt) => opt.id === DEFAULT_SPEED_ID)!
  );
}

/**
 * Hash any string into a 32-bit unsigned integer using FNV-1a.
 */
export function hashString(str: unknown): number {
  const s = typeof str === "string" ? str : String(str ?? "");
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic Mulberry32 PRNG returning floats in [0, 1).
 */
export function createPRNG(seedInput: unknown): () => number {
  let s =
    typeof seedInput === "number"
      ? seedInput >>> 0 || 1
      : hashString(seedInput);
  if (s === 0) s = 1;

  return function prng(): number {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAIL_SEED_PREFIXES = [
  "azuma",
  "pendolino",
  "riviera",
  "highland",
  "cotswold",
  "caledonian",
  "pennine",
  "cambrian",
  "express",
  "sleeper",
  "intercity",
  "javelin",
  "voyager",
  "meridian",
  "electrostars",
  "crosscountry",
  "yorkshire",
  "cornish",
  "wessex",
  "severn",
  "thames",
  "tamar",
  "chiltern",
  "derwent",
  "solent",
  "forths",
];

const RAIL_SEED_NOUNS = [
  "waverley",
  "viaduct",
  "platform",
  "junction",
  "signal",
  "concourse",
  "headcode",
  "terminus",
  "semaphore",
  "gantry",
  "timetable",
  "sleeper",
  "dispatch",
  "flyover",
  "consist",
  "pantograph",
  "branchline",
  "mainline",
  "whistle",
  "express",
  "tunnel",
  "crossing",
];

export function generateRailSeed(): string {
  const prefix =
    RAIL_SEED_PREFIXES[Math.floor(Math.random() * RAIL_SEED_PREFIXES.length)];
  const noun =
    RAIL_SEED_NOUNS[Math.floor(Math.random() * RAIL_SEED_NOUNS.length)];
  const num = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${noun}-${num}`;
}

function buildEqualChances(ids: string[]): Record<string, number> {
  const chances: Record<string, number> = {};
  if (ids.length === 0) return chances;
  const pct = 100 / ids.length;
  for (const id of ids) {
    chances[id] = pct;
  }
  return chances;
}

function formatCandidateLabel(candidate: RandomRideCandidate): string {
  return `${candidate.originName} → ${candidate.destName}`;
}

/**
 * Generates a deterministic winner, contender slate (up to `maxContenders`),
 * and stage-by-stage elimination plan for a pool of candidate rail rides.
 */
export function generateRideRollPlan(
  pool: RandomRideCandidate[],
  seed: string,
  maxContenders = 12,
  pinnedWinnerId?: string | null,
): RideRollPlan | null {
  if (pool.length === 0) return null;

  const uniqueMap = new Map<string, RandomRideCandidate>();
  for (const item of pool) {
    if (!uniqueMap.has(item.id)) {
      uniqueMap.set(item.id, item);
    }
  }
  const unique = Array.from(uniqueMap.values());
  if (unique.length === 0) return null;

  const prng = createPRNG(seed);
  const winnerIdx = Math.floor(prng() * unique.length);
  let winner = unique[winnerIdx];
  const trimmedPin = pinnedWinnerId?.trim();
  if (trimmedPin) {
    const normalizedPin = trimmedPin.toUpperCase();
    const pinnedMatch =
      unique.find((c) => c.id === trimmedPin) ??
      unique.find(
        (c) => `${c.originCode}:${c.destCode}`.toUpperCase() === normalizedPin,
      );
    if (pinnedMatch) {
      winner = pinnedMatch;
    }
  }

  if (unique.length === 1) {
    return {
      winner,
      runnerUp: null,
      initialContenders: [winner],
      stages: [
        {
          stepIndex: 0,
          activeIds: [winner.id],
          eliminatedSoFar: [],
          chances: { [winner.id]: 100 },
          description: `${formatCandidateLabel(winner)} locked in`,
          isFinalShowdown: false,
          isWinnerLocked: true,
        },
      ],
    };
  }

  // Shuffle remaining candidates deterministically to form the contender board
  const others = unique.filter((c) => c.id !== winner.id);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }

  const targetCount = Math.min(Math.max(2, maxContenders), unique.length);
  const fillers = others.slice(0, targetCount - 1);
  const contenders = [...fillers];
  const winnerSlot = Math.floor(prng() * (contenders.length + 1));
  contenders.splice(winnerSlot, 0, winner);

  // Pick a deterministic runner-up from the contender slate
  const nonWinners = contenders.filter((c) => c.id !== winner.id);
  const runnerUp =
    nonWinners[Math.floor(prng() * nonWinners.length)] ?? nonWinners[0];

  const losersToEliminate = nonWinners.filter((c) => c.id !== runnerUp.id);
  for (let i = losersToEliminate.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    [losersToEliminate[i], losersToEliminate[j]] = [
      losersToEliminate[j],
      losersToEliminate[i],
    ];
  }

  const stages: RideCollapseStage[] = [];
  let activeIds = contenders.map((c) => c.id);
  const eliminatedSoFar: string[] = [];

  stages.push({
    stepIndex: 0,
    activeIds: [...activeIds],
    eliminatedSoFar: [],
    chances: buildEqualChances(activeIds),
    description: `${activeIds.length} routes on the departure board`,
    isFinalShowdown: false,
    isWinnerLocked: false,
  });

  for (const loser of losersToEliminate) {
    activeIds = activeIds.filter((id) => id !== loser.id);
    eliminatedSoFar.push(loser.id);
    stages.push({
      stepIndex: stages.length,
      activeIds: [...activeIds],
      justEliminatedId: loser.id,
      eliminatedSoFar: [...eliminatedSoFar],
      chances: buildEqualChances(activeIds),
      description: `${formatCandidateLabel(loser)} cancelled · ${activeIds.length} remain`,
      isFinalShowdown: false,
      isWinnerLocked: false,
    });
  }

  // Deterministic left/right order in the 1v1 showdown so winner isn't always first
  const showdownIds =
    prng() < 0.5 ? [winner.id, runnerUp.id] : [runnerUp.id, winner.id];

  stages.push({
    stepIndex: stages.length,
    activeIds: showdownIds,
    eliminatedSoFar: [...eliminatedSoFar],
    chances: buildEqualChances(showdownIds),
    description: `Final call: ${winner.destName} vs ${runnerUp.destName}`,
    isFinalShowdown: true,
    isWinnerLocked: false,
  });

  eliminatedSoFar.push(runnerUp.id);
  stages.push({
    stepIndex: stages.length,
    activeIds: [winner.id],
    justEliminatedId: runnerUp.id,
    eliminatedSoFar: [...eliminatedSoFar],
    chances: { [winner.id]: 100 },
    description: `Boarding now: ${formatCandidateLabel(winner)}`,
    isFinalShowdown: false,
    isWinnerLocked: true,
  });

  return {
    winner,
    runnerUp,
    initialContenders: contenders,
    stages,
  };
}

/**
 * Computes cumulative trigger delays (ms) for stages[1..N-1], keeping stage 0 at 0ms.
 * Uses a deterministic PRNG so replaying a seed reproduces the exact cadence.
 */
export function computeStageDelays(
  stages: RideCollapseStage[],
  totalDurationMs: number,
  seed: string,
): number[] {
  if (stages.length === 0) return [];
  if (stages.length === 1 || totalDurationMs <= 0) {
    return stages.map(() => 0);
  }

  const delays = new Array<number>(stages.length).fill(0);
  const finalIndex = stages.length - 1;
  const showdownIndex = stages.findIndex((s) => s.isFinalShowdown);
  const regularEndIndex = showdownIndex > 0 ? showdownIndex : finalIndex;
  const regularSteps = Math.max(0, regularEndIndex - 1);

  const regularPhaseDuration = totalDurationMs * 0.74;
  const showdownStartTime = regularPhaseDuration;
  const finalLockStartTime = Math.max(
    showdownStartTime + 650,
    totalDurationMs * 0.92,
  );

  if (regularSteps > 0) {
    const baseStep = regularPhaseDuration / regularSteps;
    const rangeRatio = Math.min(
      0.55,
      Math.max(0.2, (totalDurationMs / 15000) * 0.35 + 0.18),
    );
    const minInterval = baseStep * (1 - rangeRatio);
    const maxInterval = baseStep * (1 + rangeRatio);
    const timingPrng = createPRNG(`${seed}-timing`);

    const rawIntervals: number[] = [];
    for (let i = 0; i < regularSteps; i++) {
      rawIntervals.push(
        minInterval + timingPrng() * (maxInterval - minInterval),
      );
    }

    const rawSum = rawIntervals.reduce((acc, v) => acc + v, 0) || 1;
    const scale = regularPhaseDuration / rawSum;

    let accum = 0;
    for (let i = 0; i < regularSteps; i++) {
      const stepMs = Math.max(90, Math.round(rawIntervals[i] * scale));
      accum += stepMs;
      delays[i + 1] = accum;
    }

    // Ensure showdown strictly follows the final regular elimination step
    const lastRegularTime = delays[regularSteps] ?? 0;
    if (showdownIndex > 0) {
      delays[showdownIndex] = Math.max(
        Math.round(showdownStartTime),
        lastRegularTime + 120,
      );
    }
  } else if (showdownIndex > 0) {
    delays[showdownIndex] = Math.round(showdownStartTime * 0.5);
  }

  const preFinalTime =
    showdownIndex > 0 ? delays[showdownIndex] : delays[finalIndex - 1] ?? 0;
  delays[finalIndex] = Math.max(
    Math.round(finalLockStartTime),
    preFinalTime + 650,
  );

  return delays;
}

export function matchesDurationBucket(
  durationMin: number | null,
  bucket: DurationBucket,
): boolean {
  if (bucket === "all") return true;
  if (durationMin == null || !Number.isFinite(durationMin)) return false;
  if (bucket === "short") return durationMin <= 45;
  if (bucket === "medium") return durationMin > 45 && durationMin <= 150;
  return durationMin > 150;
}

export function filterRideCandidates(
  candidates: RandomRideCandidate[],
  filters: {
    duration?: DurationBucket;
    sector?: SectorFilter;
    toc?: string | null;
    liveOnly?: boolean;
    connections?: ConnectionFilter;
  },
): RandomRideCandidate[] {
  const duration = filters.duration ?? "all";
  const sector = filters.sector ?? "all";
  const toc = filters.toc?.trim().toUpperCase() || null;
  const liveOnly = Boolean(filters.liveOnly);
  const connections = filters.connections ?? "all";

  return candidates.filter((c) => {
    if (liveOnly && !c.isLive) return false;
    if (connections === "direct" && c.changes > 0) return false;
    if (connections === "multi" && c.changes === 0) return false;
    if (!matchesDurationBucket(c.avgDurationMin, duration)) return false;
    if (sector !== "all" && c.ppmSector !== sector) return false;
    if (toc && c.tocCode.toUpperCase() !== toc) return false;
    return true;
  });
}

export interface RandomRideShareState {
  mode: RandomRideMode;
  from?: string | null;
  duration: DurationBucket;
  sector: SectorFilter;
  connections: ConnectionFilter;
  liveOnly: boolean;
  seed?: string | null;
  pick?: string | null;
  speed?: string | null;
}

export function encodeRandomRideShareUrl(
  baseUrl: string,
  state: RandomRideShareState,
): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    url = new URL("https://raily.co.uk/random-ride");
  }

  url.search = "";
  if (state.mode === "from" && state.from) {
    url.searchParams.set("mode", "from");
    url.searchParams.set("from", state.from);
  }
  if (state.duration !== "all") {
    url.searchParams.set("duration", state.duration);
  }
  if (state.sector !== "all") {
    url.searchParams.set("sector", state.sector);
  }
  if (state.connections !== "all") {
    url.searchParams.set("conn", state.connections);
  }
  if (state.liveOnly) {
    url.searchParams.set("live", "1");
  }
  if (state.seed?.trim()) {
    url.searchParams.set("seed", state.seed.trim());
  }
  if (state.pick?.trim()) {
    url.searchParams.set("pick", state.pick.trim());
  }
  if (state.speed && state.speed !== DEFAULT_SPEED_ID) {
    url.searchParams.set("speed", state.speed);
  }

  return url.toString();
}

export function parseRandomRideParams(params: {
  mode?: string | string[];
  from?: string | string[];
  duration?: string | string[];
  sector?: string | string[];
  conn?: string | string[];
  live?: string | string[];
  seed?: string | string[];
  pick?: string | string[];
  speed?: string | string[];
}): RandomRideShareState {
  const first = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v;

  const rawMode = first(params.mode);
  const rawFrom = first(params.from)?.trim() || null;
  const mode: RandomRideMode =
    rawMode === "from" || (!rawMode && Boolean(rawFrom)) ? "from" : "any";

  const rawDuration = first(params.duration);
  const duration: DurationBucket =
    rawDuration === "short" ||
    rawDuration === "medium" ||
    rawDuration === "long"
      ? rawDuration
      : "all";

  const rawSector = first(params.sector);
  const sector: SectorFilter =
    rawSector === "long_distance" ||
    rawSector === "regional" ||
    rawSector === "lse" ||
    rawSector === "scotland"
      ? rawSector
      : "all";

  const rawConn = first(params.conn);
  const connections: ConnectionFilter =
    rawConn === "direct" || rawConn === "multi" ? rawConn : "all";

  const rawLive = first(params.live);
  const liveOnly = rawLive === "1" || rawLive === "true";

  const seed = first(params.seed)?.trim() || null;
  const pick = first(params.pick)?.trim() || null;
  const rawSpeed = first(params.speed);
  const speed = SPEED_OPTIONS.some((s) => s.id === rawSpeed)
    ? rawSpeed
    : DEFAULT_SPEED_ID;

  return {
    mode,
    from: rawFrom,
    duration,
    sector,
    connections,
    liveOnly,
    seed,
    pick,
    speed,
  };
}
