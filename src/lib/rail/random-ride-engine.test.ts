import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDynamicNetworkRides,
  getCuratedRandomRides,
} from "./curated-rides";
import {
  computeStageDelays,
  createPRNG,
  encodeRandomRideShareUrl,
  filterRideCandidates,
  generateRailSeed,
  generateRideRollPlan,
  parseRandomRideParams,
  type RandomRideCandidate,
} from "./random-ride-engine";
import { getAllNationalRailStations } from "./stations";

function makeMockCandidate(
  index: number,
  overrides: Partial<RandomRideCandidate> = {},
): RandomRideCandidate {
  const code = `ST${index}`;
  return {
    id: `PAD-${code}-GW`,
    originCode: "PAD",
    originName: "London Paddington",
    originCrs: "PAD",
    destCode: code,
    destName: `Station ${index}`,
    destCrs: code,
    tocCode: "GW",
    operatorName: "Great Western Railway",
    operatorShortName: "GWR",
    operatorAccentHex: "#0A493E",
    delayRepayMin: 15,
    ppmSector: "long_distance",
    routeSlug: null,
    avgDurationMin: 30 + index * 10,
    ppmPct: 84.5,
    avgDelayMin: 3.1,
    totalRuns: 100 - index,
    isLive: true,
    rideKind: "live-direct",
    changes: 0,
    viaNames: [],
    legs: [
      {
        originCode: "PAD",
        originName: "London Paddington",
        destCode: code,
        destName: `Station ${index}`,
        tocCode: "GW",
        operatorShortName: "GWR",
        operatorAccentHex: "#0A493E",
        avgDurationMin: 30 + index * 10,
        routeSlug: null,
      },
    ],
    ...overrides,
  };
}

test("createPRNG and generateRideRollPlan are deterministic for a fixed seed", () => {
  const prngA = createPRNG("azuma-waverley-482910");
  const prngB = createPRNG("azuma-waverley-482910");
  const seqA = Array.from({ length: 10 }, () => prngA());
  const seqB = Array.from({ length: 10 }, () => prngB());
  assert.deepEqual(seqA, seqB);

  const pool = Array.from({ length: 24 }, (_, i) => makeMockCandidate(i + 1));
  const plan1 = generateRideRollPlan(pool, "azuma-waverley-482910", 12);
  const plan2 = generateRideRollPlan(pool, "azuma-waverley-482910", 12);

  assert.ok(plan1);
  assert.ok(plan2);
  assert.equal(plan1.winner.id, plan2.winner.id);
  assert.equal(plan1.runnerUp?.id, plan2.runnerUp?.id);
  assert.deepEqual(
    plan1.initialContenders.map((c) => c.id),
    plan2.initialContenders.map((c) => c.id),
  );
  assert.deepEqual(plan1.stages, plan2.stages);
});

test("generateRideRollPlan handles pool sizes 0, 1, 2, 5, and 30 correctly", () => {
  assert.equal(generateRideRollPlan([], "seed-empty"), null);

  const one = generateRideRollPlan([makeMockCandidate(1)], "seed-one");
  assert.ok(one);
  assert.equal(one.initialContenders.length, 1);
  assert.equal(one.stages.length, 1);
  assert.equal(one.stages[0].isWinnerLocked, true);
  assert.equal(one.stages[0].chances[one.winner.id], 100);
  assert.equal(one.runnerUp, null);

  const two = generateRideRollPlan(
    [makeMockCandidate(1), makeMockCandidate(2)],
    "seed-two",
  );
  assert.ok(two);
  assert.equal(two.initialContenders.length, 2);
  assert.equal(two.stages.length, 3);
  assert.equal(two.stages[1].isFinalShowdown, true);
  assert.equal(two.stages[1].chances[two.winner.id], 50);
  assert.equal(two.stages[2].isWinnerLocked, true);
  assert.equal(two.stages[2].activeIds.length, 1);

  const five = generateRideRollPlan(
    Array.from({ length: 5 }, (_, i) => makeMockCandidate(i + 1)),
    "seed-five",
    12,
  );
  assert.ok(five);
  assert.equal(five.initialContenders.length, 5);
  assert.equal(five.stages[0].activeIds.length, 5);
  assert.equal(five.stages[five.stages.length - 2].isFinalShowdown, true);
  assert.equal(five.stages[five.stages.length - 1].isWinnerLocked, true);
  assert.equal(five.stages[five.stages.length - 1].activeIds[0], five.winner.id);

  const thirty = generateRideRollPlan(
    Array.from({ length: 30 }, (_, i) => makeMockCandidate(i + 1)),
    "seed-thirty",
    12,
  );
  assert.ok(thirty);
  assert.equal(thirty.initialContenders.length, 12);
  assert.ok(thirty.initialContenders.some((c) => c.id === thirty.winner.id));
  assert.equal(thirty.stages[0].activeIds.length, 12);
  assert.equal(thirty.stages.length, 13);
});

test("computeStageDelays produces monotonically increasing timings within bounds", () => {
  const pool = Array.from({ length: 12 }, (_, i) => makeMockCandidate(i + 1));
  const plan = generateRideRollPlan(pool, "riviera-platform-209341", 12)!;
  const delays = computeStageDelays(
    plan.stages,
    10000,
    "riviera-platform-209341",
  );

  assert.equal(delays.length, plan.stages.length);
  assert.equal(delays[0], 0);
  for (let i = 1; i < delays.length; i++) {
    assert.ok(
      delays[i] > delays[i - 1],
      `Expected delay[${i}] (${delays[i]}) > delay[${i - 1}] (${delays[i - 1]})`,
    );
  }
  assert.ok(delays[delays.length - 1] >= 9000);
});

test("getAllNationalRailStations returns 2000+ valid GB passenger stations", () => {
  const all = getAllNationalRailStations();
  assert.ok(all.length > 2000);
  assert.ok(
    all.every((st) => Boolean(st.crs) && st.crs!.length === 3 && !st.crs!.startsWith("X")),
  );
});

test("buildDynamicNetworkRides provides abundant direct and multi-leg options from any starting station", () => {
  const obscureOrigins = [
    { code: "WTB", name: "Whitby", crs: "WTB" },
    { code: "WDM", name: "Windermere", crs: "WDM" },
    { code: "GLD", name: "Guildford", crs: "GLD" },
    { code: "KYH", name: "Kyle of Lochalsh", crs: "KYH" },
    { code: "AYW", name: "Aberystwyth", crs: "AYW" },
  ];

  for (const origin of obscureOrigins) {
    const rides = buildDynamicNetworkRides({
      mode: "from",
      originStation: origin,
    });
    assert.ok(
      rides.length >= 40,
      `Expected >= 40 routes from ${origin.code}, got ${rides.length}`,
    );
    assert.ok(
      rides.every((r) => r.originCode === origin.code && r.destCode !== origin.code),
      `Invalid origin/dest in ${origin.code}`,
    );
    assert.ok(
      rides.some((r) => r.changes >= 1 && r.legs.length >= 2),
      `Expected multi-leg options from ${origin.code}`,
    );
    assert.ok(
      rides.some((r) => r.changes === 0 && r.legs.length === 1),
      `Expected direct/open options from ${origin.code}`,
    );
  }
});

test("getCuratedRandomRides and filterRideCandidates support liveOnly, connections, duration, and sector filters", () => {
  const anyAll = getCuratedRandomRides({ mode: "any" });
  assert.ok(anyAll.length >= 80);

  const fromBri = getCuratedRandomRides({ mode: "from", fromCode: "BRI" });
  assert.ok(fromBri.length >= 40);
  assert.ok(fromBri.every((c) => c.originCode === "BRI"));
  assert.ok(fromBri.some((c) => c.destCode === "PAD"));

  const shortOnly = filterRideCandidates(anyAll, { duration: "short" });
  assert.ok(shortOnly.length > 0);
  assert.ok(
    shortOnly.every((c) => c.avgDurationMin != null && c.avgDurationMin <= 45),
  );

  const scotlandOnly = filterRideCandidates(anyAll, { sector: "scotland" });
  assert.ok(scotlandOnly.length > 0);
  assert.ok(scotlandOnly.every((c) => c.ppmSector === "scotland"));

  const mixed = [
    makeMockCandidate(1, { isLive: true, changes: 0, rideKind: "live-direct" }),
    makeMockCandidate(2, { isLive: false, changes: 0, rideKind: "network-direct" }),
    makeMockCandidate(3, { isLive: true, changes: 1, rideKind: "live-multi" }),
    makeMockCandidate(4, { isLive: false, changes: 1, rideKind: "network-multi" }),
  ];

  assert.equal(filterRideCandidates(mixed, { liveOnly: true }).length, 2);
  assert.equal(filterRideCandidates(mixed, { connections: "direct" }).length, 2);
  assert.equal(filterRideCandidates(mixed, { connections: "multi" }).length, 2);
  assert.equal(
    filterRideCandidates(mixed, { liveOnly: true, connections: "multi" }).length,
    1,
  );
});

test("generateRailSeed and share URL round-trip work cleanly including liveOnly, connections, and pick", () => {
  const seed = generateRailSeed();
  assert.match(seed, /^[a-z]+-[a-z]+-\d{6}$/);

  const encoded = encodeRandomRideShareUrl("https://raily.co.uk/random-ride", {
    mode: "from",
    from: "EDB",
    duration: "long",
    sector: "scotland",
    connections: "multi",
    liveOnly: true,
    seed,
    pick: "EDB-INV-SR",
    speed: "express",
  });

  const parsedUrl = new URL(encoded);
  const decoded = parseRandomRideParams({
    mode: parsedUrl.searchParams.get("mode") ?? undefined,
    from: parsedUrl.searchParams.get("from") ?? undefined,
    duration: parsedUrl.searchParams.get("duration") ?? undefined,
    sector: parsedUrl.searchParams.get("sector") ?? undefined,
    conn: parsedUrl.searchParams.get("conn") ?? undefined,
    live: parsedUrl.searchParams.get("live") ?? undefined,
    seed: parsedUrl.searchParams.get("seed") ?? undefined,
    pick: parsedUrl.searchParams.get("pick") ?? undefined,
    speed: parsedUrl.searchParams.get("speed") ?? undefined,
  });

  assert.deepEqual(decoded, {
    mode: "from",
    from: "EDB",
    duration: "long",
    sector: "scotland",
    connections: "multi",
    liveOnly: true,
    seed,
    pick: "EDB-INV-SR",
    speed: "express",
  });

  const defaults = parseRandomRideParams({});
  assert.equal(defaults.liveOnly, false);
  assert.equal(defaults.connections, "all");
  assert.equal(defaults.pick, null);
});

test("generateRideRollPlan honors pinnedWinnerId by id or ORIG:DEST even if pool size drifts", () => {
  const pool20 = Array.from({ length: 20 }, (_, i) => makeMockCandidate(i + 1));
  const pool21 = [...pool20, makeMockCandidate(21)];
  const target = pool20[7]; // PAD-ST8-GW

  const planById = generateRideRollPlan(pool21, "azuma-waverley-482910", 12, target.id);
  assert.ok(planById);
  assert.equal(planById.winner.id, target.id);
  assert.ok(planById.initialContenders.some((c) => c.id === target.id));
  assert.equal(planById.stages[planById.stages.length - 1].activeIds[0], target.id);

  const planByPair = generateRideRollPlan(
    pool21,
    "azuma-waverley-482910",
    12,
    `${target.originCode}:${target.destCode}`,
  );
  assert.ok(planByPair);
  assert.equal(planByPair.winner.id, target.id);

  // Unknown pin degrades gracefully to deterministic seed selection
  const planFallback = generateRideRollPlan(pool20, "azuma-waverley-482910", 12, "MISSING-ID");
  const planNormal = generateRideRollPlan(pool20, "azuma-waverley-482910", 12);
  assert.ok(planFallback && planNormal);
  assert.equal(planFallback.winner.id, planNormal.winner.id);
});
