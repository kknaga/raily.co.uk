import assert from "node:assert/strict";
import test from "node:test";
import {
  accumulateCrowdingRollupSample,
  accumulateUidCrowdingSample,
  getUkDowAndSlot,
  type CrowdingRollupBucket,
  type UidCrowdingBucket,
} from "./aggregator";

function makeRollupBucket(): CrowdingRollupBucket {
  return {
    yearMonth: "2026-12",
    dow: 2,
    slot30m: 16,
    routeId: 2360,
    tiploc: "STHALL",
    tocCode: "XR",
    coachCount: 9,
    sampleCount: 0,
    sumPct: 0,
    highCount: 0,
    veryHighCount: 0,
    shortFormCount: 0,
    coachLabels: null,
    coachSumPct: null,
    coachSampleCnt: null,
    coachHighCnt: null,
  };
}

function makeUidBucket(coachCount = 0): UidCrowdingBucket {
  return {
    uid: "W20726",
    tiploc: "STHALL",
    dowGroup: "weekday",
    tocCode: "XR",
    coachCount,
    pcts: [],
    coachLabels: null,
    coachLists: [],
  };
}

test("accumulateCrowdingRollupSample lazily initializes coach arrays after whole-train-only samples", () => {
  const bucket = makeRollupBucket();

  // Earlier Dec 1–17 sample without per-carriage readings
  accumulateCrowdingRollupSample(bucket, 76, null, null);
  assert.equal(bucket.sampleCount, 1);
  assert.equal(bucket.sumPct, 76);
  assert.equal(bucket.highCount, 1);
  assert.equal(bucket.veryHighCount, 0);
  assert.equal(bucket.coachSumPct, null);
  assert.equal(bucket.coachSampleCnt, null);
  assert.equal(bucket.coachHighCnt, null);
  assert.equal(bucket.coachLabels, null);

  // Later Dec 18–23 sample with full 9-coach array
  const labels = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const loads = [21, 28, 25, 72, 27, 40, 42, 26, 21];
  accumulateCrowdingRollupSample(bucket, 86, labels, loads);

  assert.equal(bucket.sampleCount, 2);
  assert.equal(bucket.sumPct, 162);
  assert.equal(bucket.highCount, 2);
  assert.equal(bucket.veryHighCount, 1);
  assert.deepEqual(bucket.coachLabels, labels);
  assert.deepEqual(bucket.coachSumPct, loads);
  assert.deepEqual(bucket.coachSampleCnt, [1, 1, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(bucket.coachHighCnt, [0, 0, 0, 1, 0, 0, 0, 0, 0]);
});

test("accumulateCrowdingRollupSample preserves coach sums when a whole-train-only sample arrives later", () => {
  const bucket = makeRollupBucket();
  const labels = ["A", "B", "C"];

  accumulateCrowdingRollupSample(bucket, 50, labels, [40, 75, 35]);
  accumulateCrowdingRollupSample(bucket, 60, null, null);

  assert.equal(bucket.sampleCount, 2);
  assert.equal(bucket.sumPct, 110);
  assert.deepEqual(bucket.coachLabels, labels);
  assert.deepEqual(bucket.coachSumPct, [40, 75, 35]);
  assert.deepEqual(bucket.coachSampleCnt, [1, 1, 1]);
  assert.deepEqual(bucket.coachHighCnt, [0, 1, 0]);
});

test("accumulateCrowdingRollupSample ignores empty or invalid loads without creating coach arrays or orphan labels", () => {
  const bucket = makeRollupBucket();

  accumulateCrowdingRollupSample(bucket, 45, ["1", "2"], []);
  accumulateCrowdingRollupSample(bucket, 55, ["1", "2"], [Number.NaN, 150]);

  assert.equal(bucket.sampleCount, 2);
  assert.equal(bucket.sumPct, 100);
  assert.equal(bucket.coachLabels, null);
  assert.equal(bucket.coachSumPct, null);
  assert.equal(bucket.coachSampleCnt, null);
  assert.equal(bucket.coachHighCnt, null);
});

test("accumulateUidCrowdingSample lazily initializes coachLists and reconciles coachCount", () => {
  const bucketFromZero = makeUidBucket(0);
  accumulateUidCrowdingSample(bucketFromZero, 62, 0, null, null);
  assert.equal(bucketFromZero.coachCount, 0);
  assert.deepEqual(bucketFromZero.coachLists, []);

  const labels = ["1", "2", "3"];
  accumulateUidCrowdingSample(bucketFromZero, 30, 3, labels, [20, 30, 40]);
  assert.equal(bucketFromZero.coachCount, 3);
  assert.deepEqual(bucketFromZero.coachLabels, labels);
  assert.deepEqual(bucketFromZero.coachLists, [[20], [30], [40]]);
  assert.deepEqual(bucketFromZero.pcts, [62, 30]);

  // Also reconciles when earlier whole-train rows had a mismatched coachCount
  const bucketMismatched = makeUidBucket(4);
  accumulateUidCrowdingSample(bucketMismatched, 50, 4, ["1", "2", "3", "4"], null);
  assert.equal(bucketMismatched.coachCount, 4);
  assert.equal(bucketMismatched.coachLabels, null);

  accumulateUidCrowdingSample(bucketMismatched, 48, 9, ["1", "2", "3", "4", "5", "6", "7", "8", "9"], [40, 45, 50, 52, 48, 50, 55, 50, 42]);
  assert.equal(bucketMismatched.coachCount, 9);
  assert.equal(bucketMismatched.coachLists.length, 9);
  assert.deepEqual(bucketMismatched.coachLists[0], [40]);

  // Later whole-train-only sample keeps existing coachLists intact
  accumulateUidCrowdingSample(bucketMismatched, 60, 9, null, null);
  assert.equal(bucketMismatched.pcts.length, 3);
  assert.deepEqual(bucketMismatched.coachLists[0], [40]);
});

test("getUkDowAndSlot maps UTC timestamps accurately across GMT and BST", () => {
  // 2026-12-29 is Tuesday (dow=1), GMT (UTC+0)
  const gmt = getUkDowAndSlot(new Date("2026-12-29T08:35:00Z"));
  assert.equal(gmt.dow, 1);
  assert.equal(gmt.slot30m, 17);
  assert.equal(gmt.slot15m, 34);
  assert.equal(gmt.yearMonth, "2026-12");

  // 2026-07-05 is Sunday (dow=6), BST (UTC+1 -> 23:45 UTC is 00:45 Mon next day)
  const bst = getUkDowAndSlot(new Date("2026-07-05T23:45:00Z"));
  assert.equal(bst.dow, 0);
  assert.equal(bst.slot30m, 1);
  assert.equal(bst.slot15m, 3);
  assert.equal(bst.yearMonth, "2026-07");
});
