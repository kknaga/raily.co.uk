import assert from "node:assert/strict";
import test from "node:test";
import { getCuratedRandomRides } from "./curated-rides";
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

function makeMockCandidate(index: number): RandomRideCandidate {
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
  assert.equal(two.stages.length, 3); // stage 0 (2 alive), stage 1 (showdown), stage 2 (locked)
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
  assert.equal(thirty.stages.length, 13); // 1 initial + 10 single eliminations + 1 showdown + 1 lock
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

test("getCuratedRandomRides supports any mode, from mode (including reverse), and filters", () => {
  const anyAll = getCuratedRandomRides({ mode: "any" });
  assert.ok(anyAll.length >= 40);

  const fromBri = getCuratedRandomRides({ mode: "from", fromCode: "BRI" });
  assert.ok(fromBri.length >= 4);
  assert.ok(fromBri.every((c) => c.originCode === "BRI"));
  assert.ok(fromBri.some((c) => c.destCode === "PAD")); // reversed from PAD->BRI

  const shortOnly = filterRideCandidates(anyAll, { duration: "short" });
  assert.ok(shortOnly.length > 0);
  assert.ok(
    shortOnly.every((c) => c.avgDurationMin != null && c.avgDurationMin <= 45),
  );

  const scotlandOnly = filterRideCandidates(anyAll, { sector: "scotland" });
  assert.ok(scotlandOnly.length > 0);
  assert.ok(scotlandOnly.every((c) => c.ppmSector === "scotland"));
});

test("generateRailSeed and share URL round-trip work cleanly", () => {
  const seed = generateRailSeed();
  assert.match(seed, /^[a-z]+-[a-z]+-\d{6}$/);

  const encoded = encodeRandomRideShareUrl("https://raily.co.uk/random-ride", {
    mode: "from",
    from: "EDB",
    duration: "long",
    sector: "scotland",
    seed,
    speed: "express",
  });

  const parsedUrl = new URL(encoded);
  const decoded = parseRandomRideParams({
    mode: parsedUrl.searchParams.get("mode") ?? undefined,
    from: parsedUrl.searchParams.get("from") ?? undefined,
    duration: parsedUrl.searchParams.get("duration") ?? undefined,
    sector: parsedUrl.searchParams.get("sector") ?? undefined,
    seed: parsedUrl.searchParams.get("seed") ?? undefined,
    speed: parsedUrl.searchParams.get("speed") ?? undefined,
  });

  assert.deepEqual(decoded, {
    mode: "from",
    from: "EDB",
    duration: "long",
    sector: "scotland",
    seed,
    speed: "express",
  });
});
