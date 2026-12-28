import assert from "node:assert/strict";
import test from "node:test";
import { getHistoricalDemandContext } from "@/lib/rail/uk-calendar";
import {
  computeBlendedHistoricalEstimate,
  type HistoricalLookupTarget,
  type HistoricalRollupRow,
  type HistoricalUidRow,
} from "./historical-crowding";

function makeTarget(
  overrides: Partial<HistoricalLookupTarget> = {},
): HistoricalLookupTarget {
  return {
    key: "k1",
    serviceDate: "2026-10-20", // Normal Tuesday, scale = 1.0
    slot30m: 16,
    routeId: 10,
    uid: "W12345",
    tocCode: "XR",
    tiploc: "STHALL",
    preferredCoachCount: 9,
    coachMeta: [],
    ...overrides,
  };
}

function makeRollup(
  overrides: Partial<HistoricalRollupRow> = {},
): HistoricalRollupRow {
  return {
    route_id: 10,
    tiploc: "STHALL",
    toc_code: "XR",
    dow: 1,
    slot_30m: 16,
    coach_count: 9,
    sample_count: 10,
    sum_pct: 500,
    coach_labels: null,
    coach_sum_pct: null,
    coach_sample_cnt: null,
    ...overrides,
  };
}

test("computeBlendedHistoricalEstimate blends same-month and all-year via Empirical Bayes (K=6)", () => {
  const target = makeTarget();
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  // High same-month sample (n=18, avg=60%) vs all-year (avg=40%) -> w = 18/24 = 0.75 -> 55%
  const highSameMonth = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [makeRollup({ sample_count: 18, sum_pct: 18 * 60 })],
    [makeRollup({ sample_count: 100, sum_pct: 100 * 40 })],
    null,
  );
  assert.equal(highSameMonth?.wholeTrainPct, 55);
  assert.equal(highSameMonth?.summaryPct, 55);
  assert.deepEqual(highSameMonth?.coaches, []);

  // Zero same-month sample -> 100% all-year fallback (40%)
  const zeroSameMonth = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [makeRollup({ sample_count: 100, sum_pct: 100 * 40 })],
    null,
  );
  assert.equal(zeroSameMonth?.wholeTrainPct, 40);
});

test("computeBlendedHistoricalEstimate prioritizes exact route_id and corridorRouteIds over opposite direction", () => {
  const target = makeTarget({ routeId: 10, corridorRouteIds: [11, 12] });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  // Route 10 (exact) = 72%, opposite route 99 = 15%
  const exactHit = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      makeRollup({ route_id: 99, sample_count: 500, sum_pct: 500 * 15 }),
      makeRollup({ route_id: 10, sample_count: 5, sum_pct: 5 * 72 }),
    ],
    null,
  );
  assert.equal(exactHit?.wholeTrainPct, 72);

  // No route 10 -> corridor route 11 (64%) beats opposite route 99 (15%)
  const corridorHit = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      makeRollup({ route_id: 99, sample_count: 500, sum_pct: 500 * 15 }),
      makeRollup({ route_id: 11, sample_count: 4, sum_pct: 4 * 64 }),
    ],
    null,
  );
  assert.equal(corridorHit?.wholeTrainPct, 64);
});

test("computeBlendedHistoricalEstimate isolates coach counts and applies preferredCoachCount + coachMeta", () => {
  const target = makeTarget({
    preferredCoachCount: 3,
    coachMeta: [{ coachNumber: "A", coachClass: "First", toiletType: "Accessible" }],
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      // Larger 2-coach bucket must NOT be mixed or chosen over preferred 3-coach bucket
      makeRollup({
        coach_count: 2,
        sample_count: 200,
        sum_pct: 200 * 80,
        coach_labels: ["1", "2"],
        coach_sum_pct: [16000, 16000],
        coach_sample_cnt: [200, 200],
      }),
      makeRollup({
        coach_count: 3,
        sample_count: 10,
        sum_pct: 10 * 40,
        coach_labels: ["A", "B", "C"],
        coach_sum_pct: [300, 500, 400],
        coach_sample_cnt: [10, 10, 10],
      }),
    ],
    null,
  );

  assert.equal(est?.wholeTrainPct, null);
  assert.equal(est?.coaches.length, 3);
  assert.deepEqual(est?.coaches[0], {
    coachNumber: "A",
    loadingPct: 30,
    coachClass: "First",
    toiletType: "Accessible",
  });
  assert.equal(est?.coaches[1]?.loadingPct, 50);
  assert.equal(est?.coaches[2]?.loadingPct, 40);
  assert.equal(est?.summaryPct, 40);
});

test("computeBlendedHistoricalEstimate returns null on Christmas Day shutdown", () => {
  const target = makeTarget({ serviceDate: "2026-12-25", slot30m: 20 });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [makeRollup({ dow: 6, slot_30m: 20, sample_count: 50, sum_pct: 50 * 45 })],
    [makeRollup({ dow: 6, slot_30m: 20, sample_count: 200, sum_pct: 200 * 45 })],
    null,
  );
  assert.equal(est, null);
});

test("computeBlendedHistoricalEstimate blocks UID leak on bank holidays and supports Sunday->Saturday fallback", () => {
  // Easter Monday 2026-04-06 -> bank holiday, effectiveDow = 6, scaleFactor = 0.95, allowUidProfile = false
  const target = makeTarget({ serviceDate: "2026-04-06", slot30m: 16 });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  const weekdayUid: HistoricalUidRow = {
    uid: "W12345",
    tiploc: "STHALL",
    dow_group: "weekday",
    toc_code: "XR",
    coach_count: 0,
    sample_count: 40,
    avg_pct: 92,
    coach_labels: null,
    coach_avg_pct: null,
  };

  // Only weekday UID exists -> must NOT leak onto bank holiday
  const noWeekendData = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [],
    weekdayUid,
  );
  assert.equal(noWeekendData, null);

  // Sunday missing, Saturday route 10 present (avg 60%) -> 60 * 0.95 (BH) * 0.85 (Sat fallback) = 48.45 -> 48%
  const satFallback = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [makeRollup({ route_id: 10, dow: 5, slot_30m: 16, sample_count: 20, sum_pct: 20 * 60 })],
    weekdayUid,
  );
  assert.equal(satFallback?.wholeTrainPct, 48);
});

test("computeBlendedHistoricalEstimate borrows corridor 9-coach shape for single whole-train-only sample (W20726 scenario)", () => {
  // 2026-12-23 is Wednesday (dow=2) in Christmas week (AM peak scale = 0.82)
  const target = makeTarget({
    serviceDate: "2026-12-23",
    slot30m: 16,
    routeId: 2360,
    uid: "W20726",
    corridorRouteIds: [2307, 2376],
    preferredCoachCount: 9,
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);
  const labels = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const coachAvg = [40, 52, 54, 50, 46, 50, 52, 50, 38];

  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [makeRollup({ route_id: 2360, dow: 2, slot_30m: 16, sample_count: 1, sum_pct: 76 })],
    [
      makeRollup({ route_id: 2360, dow: 2, slot_30m: 16, sample_count: 1, sum_pct: 76 }),
      makeRollup({
        route_id: 2307,
        dow: 2,
        slot_30m: 16,
        coach_count: 9,
        sample_count: 100,
        sum_pct: 100 * 48,
        coach_labels: labels,
        coach_sum_pct: coachAvg.map((v) => v * 100),
        coach_sample_cnt: new Array(9).fill(100),
      }),
    ],
    null,
  );

  assert.ok(est);
  assert.equal(est.wholeTrainPct, null);
  assert.equal(est.coaches.length, 9);
  assert.deepEqual(
    est.coaches.map((c) => c.coachNumber),
    labels,
  );
  // Primary: 76 * 0.82 = 62 (n=2 in mRows+aRows); donor scaled by 0.82 has mean ~39 (n=100, capped at K=6)
  // w = 2 / 8 = 0.25 -> targetMean ≈ 0.25 * 62 + 0.75 * 39 ≈ 45
  assert.ok(est.summaryPct != null && est.summaryPct >= 42 && est.summaryPct <= 49);
  assert.ok(est.coaches[2].loadingPct > est.coaches[8].loadingPct);
});

test("computeBlendedHistoricalEstimate preserves high overall level when projecting donor coach shape", () => {
  const target = makeTarget({
    routeId: 10,
    corridorRouteIds: [11],
    preferredCoachCount: 9,
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);
  const labels = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const donorCoachAvg = [24, 38, 44, 42, 40, 44, 48, 44, 36]; // mean = 40

  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      makeRollup({ route_id: 10, sample_count: 30, sum_pct: 30 * 80 }),
      makeRollup({
        route_id: 11,
        coach_count: 9,
        sample_count: 100,
        sum_pct: 100 * 40,
        coach_labels: labels,
        coach_sum_pct: donorCoachAvg.map((v) => v * 100),
        coach_sample_cnt: new Array(9).fill(100),
      }),
    ],
    null,
  );

  assert.ok(est);
  assert.equal(est.wholeTrainPct, null);
  assert.equal(est.coaches.length, 9);
  // w = 30 / (30 + 6) = 0.833 -> targetMean = 73.3%
  assert.ok(est.summaryPct != null && est.summaryPct >= 72 && est.summaryPct <= 75);
  assert.ok(est.coaches[6].loadingPct > est.coaches[0].loadingPct);
});

test("computeBlendedHistoricalEstimate falls through to neighbor slot and UID coaches (respecting bank holidays)", () => {
  const labels = ["1", "2", "3", "4"];
  const neighborCoaches = [20, 40, 50, 30];

  // Normal Tuesday without corridorRouteIds -> exact route neighbor slot30m ± 1 donates coaches
  const normalTarget = makeTarget({
    routeId: 10,
    corridorRouteIds: undefined,
    preferredCoachCount: 4,
    slot30m: 16,
  });
  const normalCtx = getHistoricalDemandContext(
    normalTarget.serviceDate,
    normalTarget.slot30m,
  );
  const fromNeighbor = computeBlendedHistoricalEstimate(
    normalTarget,
    normalCtx,
    [],
    [
      makeRollup({ route_id: 10, slot_30m: 16, coach_count: 4, sample_count: 10, sum_pct: 10 * 50 }),
      makeRollup({
        route_id: 10,
        slot_30m: 17,
        coach_count: 4,
        sample_count: 20,
        sum_pct: 20 * 35,
        coach_labels: labels,
        coach_sum_pct: neighborCoaches.map((v) => v * 20),
        coach_sample_cnt: new Array(4).fill(20),
      }),
    ],
    null,
  );
  assert.ok(fromNeighbor);
  assert.equal(fromNeighbor.wholeTrainPct, null);
  assert.equal(fromNeighbor.coaches.length, 4);
  assert.ok(fromNeighbor.coaches[2].loadingPct > fromNeighbor.coaches[0].loadingPct);

  // Normal Tuesday without corridor or neighbor coaches -> UID coaches donate shape
  const uidRow: HistoricalUidRow = {
    uid: "W12345",
    tiploc: "STHALL",
    dow_group: "weekday",
    toc_code: "XR",
    coach_count: 4,
    sample_count: 10,
    avg_pct: 40,
    coach_labels: labels,
    coach_avg_pct: [20, 40, 60, 40],
  };
  const fromUid = computeBlendedHistoricalEstimate(
    normalTarget,
    normalCtx,
    [],
    [makeRollup({ route_id: 10, slot_30m: 16, coach_count: 4, sample_count: 10, sum_pct: 10 * 50 })],
    uidRow,
  );
  assert.ok(fromUid);
  assert.equal(fromUid.wholeTrainPct, null);
  assert.equal(fromUid.coaches.length, 4);
  assert.ok(fromUid.coaches[2].loadingPct > fromUid.coaches[0].loadingPct);

  // Bank holiday -> UID coaches stay blocked even with whole-train route match
  const bhTarget = makeTarget({
    serviceDate: "2026-04-06", // Easter Monday, effectiveDow = 6, allowUidProfile = false
    routeId: 10,
    corridorRouteIds: undefined,
    preferredCoachCount: 4,
    slot30m: 16,
  });
  const bhCtx = getHistoricalDemandContext(bhTarget.serviceDate, bhTarget.slot30m);
  const bhResult = computeBlendedHistoricalEstimate(
    bhTarget,
    bhCtx,
    [],
    [
      makeRollup({
        route_id: 10,
        dow: 6,
        slot_30m: 16,
        coach_count: 4,
        sample_count: 10,
        sum_pct: 10 * 40,
      }),
    ],
    uidRow,
  );
  assert.equal(bhResult?.wholeTrainPct, 38); // 40 * 0.95
  assert.deepEqual(bhResult?.coaches, []);
});

test("computeBlendedHistoricalEstimate rejects incompatible donor coach counts", () => {
  const target = makeTarget({
    routeId: 10,
    corridorRouteIds: [11],
    preferredCoachCount: 5,
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);
  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      makeRollup({
        route_id: 10,
        coach_count: 5,
        sample_count: 8,
        sum_pct: 8 * 54,
      }),
      makeRollup({
        route_id: 11,
        coach_count: 9,
        sample_count: 100,
        sum_pct: 100 * 45,
        coach_labels: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
        coach_sum_pct: new Array(9).fill(4500),
        coach_sample_cnt: new Array(9).fill(100),
      }),
    ],
    null,
  );

  assert.equal(est?.wholeTrainPct, 54);
  assert.deepEqual(est?.coaches, []);
});

test("computeBlendedHistoricalEstimate does not borrow opposite-direction Scope 7 coaches for Scope 1 whole-train hit", () => {
  const target = makeTarget({
    routeId: 10,
    corridorRouteIds: undefined,
    preferredCoachCount: 9,
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);
  const est = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [
      makeRollup({
        route_id: 10,
        coach_count: 9,
        sample_count: 6,
        sum_pct: 6 * 68,
      }),
      makeRollup({
        route_id: 99, // Opposite direction / unrelated route at same station
        coach_count: 9,
        sample_count: 200,
        sum_pct: 200 * 20,
        coach_labels: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
        coach_sum_pct: [10, 15, 25, 25, 20, 20, 25, 25, 15].map((v) => v * 200),
        coach_sample_cnt: new Array(9).fill(200),
      }),
    ],
    null,
  );

  assert.equal(est?.wholeTrainPct, 68);
  assert.deepEqual(est?.coaches, []);
  assert.equal(est?.sampleCount, 6);
  assert.equal(est?.isDirectionFallback, false);
});

test("computeBlendedHistoricalEstimate reports sampleCount and isDirectionFallback across Scopes 1-6 vs Scope 7", () => {
  const target = makeTarget({
    routeId: 10,
    corridorRouteIds: [11],
  });
  const ctx = getHistoricalDemandContext(target.serviceDate, target.slot30m);

  // Scope 1 (exact route_id) -> isDirectionFallback: false
  const scope1 = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [makeRollup({ route_id: 10, sample_count: 12, sum_pct: 12 * 50 })],
    [makeRollup({ route_id: 10, sample_count: 20, sum_pct: 20 * 40 })],
    null,
  );
  assert.equal(scope1?.isDirectionFallback, false);
  assert.equal(scope1?.sampleCount, 32);

  // Scope 2 (corridor route) -> isDirectionFallback: false
  const scope2 = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [makeRollup({ route_id: 11, sample_count: 7, sum_pct: 7 * 58 })],
    null,
  );
  assert.equal(scope2?.isDirectionFallback, false);
  assert.equal(scope2?.sampleCount, 7);

  // Scope 6 (UID profile) -> isDirectionFallback: false
  const uidRow: HistoricalUidRow = {
    uid: "W12345",
    tiploc: "STHALL",
    dow_group: "weekday",
    toc_code: "XR",
    coach_count: 0,
    sample_count: 9,
    avg_pct: 61,
    coach_labels: null,
    coach_avg_pct: null,
  };
  const scope6 = computeBlendedHistoricalEstimate(target, ctx, [], [], uidRow);
  assert.equal(scope6?.isDirectionFallback, false);
  assert.equal(scope6?.sampleCount, 9);

  // Scope 7 (unmatched route_id, station+operator+dow+slot fallback) -> isDirectionFallback: true
  const scope7 = computeBlendedHistoricalEstimate(
    target,
    ctx,
    [],
    [makeRollup({ route_id: 99, sample_count: 14, sum_pct: 14 * 25 })],
    null,
  );
  assert.equal(scope7?.wholeTrainPct, 25);
  assert.equal(scope7?.isDirectionFallback, true);
  assert.equal(scope7?.sampleCount, 14);
});
