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
