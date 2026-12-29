import assert from "node:assert/strict";
import test from "node:test";
import { computeEffectiveActiveDays } from "@/lib/queries/leaderboards";
import {
  actualDurationMinutes,
  buildMissingRouteRows,
  clearRouteIdCache,
  collectStopRowsForFlush,
  collectUniqueRoutePairs,
  isValidServiceForDb,
  sanitizeCorruptedStopActuals,
} from "./flusher";
import { isJourneyInActiveHydrationWindow } from "./timetable-ingestor";
import type { ActiveServiceState, ActiveStopState } from "./state-store";

function makeStop(stopSeq: number, tiploc: string, stopType: "OR" | "IP" | "DT"): ActiveStopState {
  return {
    stopSeq,
    tiploc,
    stopType,
    scheduledArr: null,
    scheduledDep: null,
    actualArr: null,
    actualDep: null,
    delayArrMin: null,
    delayDepMin: null,
    platform: null,
    isCancelled: false,
    loadingPct: null,
  };
}

test("buildMissingRouteRows still emits missing routes when existing routes table is larger than batch", () => {
  // Regression test for the bug where `pairMap.size > routeIdByPair.size`
  // prevented creating any new route once the DB already had > batch.size routes.
  const pairMap = collectUniqueRoutePairs([
    { originTiploc: "PADTON", destTiploc: "RDNGSTN" },
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
    { originTiploc: "HTRWTM5", destTiploc: "SHENFLD" },
    // Duplicate in same batch should be deduplicated
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
  ]);

  const existingRouteIdByPair = new Map<string, number>([
    ["PADTON|RDNGSTN", 1],
    ["EUSTON|MANPIC", 2],
    ["KNGX|EDINBUR", 3],
    ["WATRLMN|WOKING", 4],
    ["STFD|STFD", 5],
  ]);

  const existingSlugs = new Set<string>([
    "london-paddington-to-reading",
    "london-euston-to-manchester-piccadilly",
    "london-kings-cross-to-edinburgh",
    "waterloo-main-to-woking",
    "stratford-london-to-stratford-london",
  ]);

  const missing = buildMissingRouteRows(pairMap, existingRouteIdByPair, existingSlugs);
  assert.equal(missing.length, 2);
  assert.equal(missing[0].originTiploc, "RDNGSTN");
  assert.equal(missing[0].destTiploc, "ABWDXR");
  assert.equal(missing[0].isCircular, false);
  assert.equal(missing[0].originName, "Reading");
  assert.equal(missing[0].destName, "Abbey Wood");

  assert.equal(missing[1].originTiploc, "HTRWTM5");
  assert.equal(missing[1].destTiploc, "SHENFLD");
  assert.equal(missing[1].isCircular, false);
});

test("buildMissingRouteRows handles slug collisions and circular route detection", () => {
  const pairMap = collectUniqueRoutePairs([
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
    { originTiploc: "GLGC", destTiploc: "GLGC" },
  ]);
  const existingRouteIdByPair = new Map<string, number>();
  const existingSlugs = new Set<string>(["reading-to-abbey-wood"]);

  const missing = buildMissingRouteRows(pairMap, existingRouteIdByPair, existingSlugs);
  assert.equal(missing.length, 2);
  assert.equal(missing[0].slug, "reading-to-abbey-wood-rdngstn-abwdxr");
  assert.equal(missing[0].isCircular, false);
  assert.equal(missing[1].isCircular, true);
});

test("isValidServiceForDb rejects UNK, <2 stop services, and <3 stop circular services", () => {
  assert.equal(
    isValidServiceForDb({
      tocCode: "XR",
      originTiploc: "RDNGSTN",
      destTiploc: "ABWDXR",
      stops: [makeStop(0, "RDNGSTN", "OR"), makeStop(1, "ABWDXR", "DT")],
    }),
    true,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "UNK",
      originTiploc: "RDNGSTN",
      destTiploc: "ABWDXR",
      stops: [makeStop(0, "RDNGSTN", "OR"), makeStop(1, "ABWDXR", "DT")],
    }),
    false,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "SJ",
      originTiploc: "SHFFDCT",
      destTiploc: "PARKGTE",
      stops: [makeStop(0, "SHFFDCT", "OR"), makeStop(1, "PARKGTE", "DT")],
    }),
    false,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "XR",
      originTiploc: "STFD",
      destTiploc: "STFD",
      stops: [makeStop(0, "STFD", "OR"), makeStop(1, "STFD", "DT")],
    }),
    false,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "SR",
      originTiploc: "GLGC",
      destTiploc: "GLGC",
      stops: [
        makeStop(0, "GLGC", "OR"),
        makeStop(1, "CATHCRT", "IP"),
        makeStop(2, "GLGC", "DT"),
      ],
    }),
    true,
  );
});

test("actualDurationMinutes rejects implausibly short long-distance runs while keeping padded sleepers", () => {
  // 15:30 Euston -> Glasgow (272m sched), corrupt 17:37->20:26 = 169m (62.1%) -> null
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-27T17:37:00Z"),
        actualArrival: new Date("2026-11-27T20:26:00Z"),
      },
      272,
    ),
    null,
  );

  // 14:52 Edinburgh -> Euston (362m sched), corrupt 17:36->21:07 = 211m (58.3%) -> null
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-27T17:36:00Z"),
        actualArrival: new Date("2026-11-27T21:07:00Z"),
      },
      362,
    ),
    null,
  );

  // Caledonian Sleeper 23:45 -> 07:30 (465m sched), late dep 01:15 -> arr 07:16 = 361m (77.6%) -> kept
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-28T01:15:00Z"),
        actualArrival: new Date("2026-11-28T07:16:00Z"),
      },
      465,
    ),
    361,
  );

  // Short journey < 30m retains 50% threshold (e.g. 12m vs 20m scheduled = 60%) -> kept
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-28T10:00:00Z"),
        actualArrival: new Date("2026-11-28T10:12:00Z"),
      },
      20,
    ),
    12,
  );
});

test("sanitizeCorruptedStopActuals clears grafted 15:30 Euston actuals and non-monotonic outliers without touching valid runs", () => {
  // Reproduces 202611278734082: EUSTON Dep 15:30 -> actual 17:37 (+11m), WBQ Arr 17:14 -> actual 17:23 (+9m)
  const graftedStops: ActiveStopState[] = [
    {
      ...makeStop(0, "EUSTON", "OR"),
      scheduledDep: new Date("2026-11-27T15:30:00Z"),
      actualDep: new Date("2026-11-27T17:37:00Z"),
      delayDepMin: 11,
      platform: "9",
    },
    {
      ...makeStop(1, "WARRWBQ", "IP"),
      scheduledArr: new Date("2026-11-27T17:14:00Z"),
      scheduledDep: new Date("2026-11-27T17:15:00Z"),
      actualArr: new Date("2026-11-27T17:23:00Z"),
      actualDep: new Date("2026-11-27T17:24:00Z"),
      delayArrMin: 9,
      delayDepMin: 9,
      platform: "3",
    },
    {
      ...makeStop(2, "GLGC", "DT"),
      scheduledArr: new Date("2026-11-27T20:02:00Z"),
      actualArr: new Date("2026-11-27T20:26:00Z"),
      delayArrMin: 24,
      platform: "5",
    },
  ];

  const res1 = sanitizeCorruptedStopActuals(graftedStops);
  assert.deepEqual(res1.modifiedIndices, [0]);
  assert.equal(res1.stops[0].actualDep, null);
  assert.equal(res1.stops[0].delayDepMin, null);
  assert.equal(res1.stops[0].platform, null);
  // Original input is not mutated
  assert.ok(graftedStops[0].actualDep);
  // Downstream stops remain intact
  assert.equal(res1.stops[1].delayArrMin, 9);
  assert.equal(res1.stops[2].delayArrMin, 24);

  // Non-monotonic origin outlier even when delayDepMin matches or is null
  const nonMonotonicStops: ActiveStopState[] = [
    {
      ...makeStop(0, "EUSTON", "OR"),
      scheduledDep: new Date("2026-11-27T15:30:00Z"),
      actualDep: new Date("2026-11-27T17:37:00Z"),
      delayDepMin: 127,
      platform: "4",
    },
    {
      ...makeStop(1, "WARRWBQ", "IP"),
      scheduledArr: new Date("2026-11-27T17:14:00Z"),
      actualArr: new Date("2026-11-27T17:23:00Z"),
      delayArrMin: 9,
      platform: "3",
    },
    {
      ...makeStop(2, "GLGC", "DT"),
      scheduledArr: new Date("2026-11-27T20:02:00Z"),
      actualArr: new Date("2026-11-27T20:26:00Z"),
      delayArrMin: 24,
      platform: "5",
    },
  ];

  const res2 = sanitizeCorruptedStopActuals(nonMonotonicStops);
  assert.deepEqual(res2.modifiedIndices, [0]);
  assert.equal(res2.stops[0].actualDep, null);
  assert.equal(res2.stops[0].delayDepMin, null);
  assert.equal(res2.stops[0].platform, null);
  assert.equal(res2.stops[1].delayArrMin, 9);

  // Valid Caledonian Sleeper recovery remains untouched
  const sleeperStops: ActiveStopState[] = [
    {
      ...makeStop(0, "EUSTON", "OR"),
      scheduledDep: new Date("2026-11-27T23:45:00Z"),
      actualDep: new Date("2026-11-28T01:15:00Z"),
      delayDepMin: 90,
      platform: "1",
    },
    {
      ...makeStop(1, "CARLISL", "IP"),
      scheduledArr: new Date("2026-11-28T05:07:00Z"),
      scheduledDep: new Date("2026-11-28T05:10:00Z"),
      actualArr: new Date("2026-11-28T05:29:00Z"),
      actualDep: new Date("2026-11-28T05:31:00Z"),
      delayArrMin: 22,
      delayDepMin: 21,
      platform: "3",
    },
    {
      ...makeStop(2, "GLGC", "DT"),
      scheduledArr: new Date("2026-11-28T07:30:00Z"),
      actualArr: new Date("2026-11-28T07:16:00Z"),
      delayArrMin: -14,
      platform: "2",
    },
  ];

  const res3 = sanitizeCorruptedStopActuals(sleeperStops);
  assert.deepEqual(res3.modifiedIndices, []);
  assert.equal(res3.stops[0].delayDepMin, 90);
  assert.equal(res3.stops[2].delayArrMin, -14);

  // Reproduces 1V68 (2026-11-27): EDB Dep 15:04 -> act 17:16 (+132m), DHM Arr 16:50 -> act 17:41 (+51m), LDS Arr 18:06 -> act 18:09 (+3m), PLY Arr 23:43 -> act 23:55 (+12m)
  const crossCountryStops: ActiveStopState[] = [
    {
      ...makeStop(0, "EDINBUR", "OR"),
      scheduledDep: new Date("2026-11-27T15:04:00Z"),
      actualDep: new Date("2026-11-27T17:16:00Z"),
      delayDepMin: 132,
      platform: "5",
    },
    {
      ...makeStop(1, "DURHAM", "IP"),
      scheduledArr: new Date("2026-11-27T16:50:00Z"),
      scheduledDep: new Date("2026-11-27T16:52:00Z"),
      actualArr: new Date("2026-11-27T17:41:00Z"),
      actualDep: new Date("2026-11-27T17:42:00Z"),
      delayArrMin: 51,
      delayDepMin: 50,
      platform: "2",
    },
    {
      ...makeStop(2, "LEEDS", "IP"),
      scheduledArr: new Date("2026-11-27T18:06:00Z"),
      scheduledDep: new Date("2026-11-27T18:15:00Z"),
      actualArr: new Date("2026-11-27T18:09:00Z"),
      actualDep: new Date("2026-11-27T18:19:00Z"),
      delayArrMin: 3,
      delayDepMin: 4,
      platform: "8",
    },
    {
      ...makeStop(3, "PLYMTH", "DT"),
      scheduledArr: new Date("2026-11-27T23:43:00Z"),
      actualArr: new Date("2026-11-27T23:55:00Z"),
      delayArrMin: 12,
      platform: "6",
    },
  ];
  const res4 = sanitizeCorruptedStopActuals(crossCountryStops);
  assert.deepEqual(res4.modifiedIndices, [0, 1]);
  assert.equal(res4.stops[0].actualDep, null);
  assert.equal(res4.stops[1].actualArr, null);
  assert.equal(res4.stops[1].actualDep, null);
  assert.equal(res4.stops[2].delayArrMin, 3);
  assert.equal(res4.stops[3].delayArrMin, 12);
});

test("actualDurationMinutes rejects short berth-artefact runs (WNC -> SLO 3m vs 6m) and computeEffectiveActiveDays weights partial days", () => {
  // Windsor & Eton Central -> Slough: 3m actual vs 6m scheduled rejected
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-28T10:03:00Z"),
        actualArrival: new Date("2026-11-28T10:06:00Z"),
      },
      6,
    ),
    null,
  );
  // Stourbridge Town -> Stourbridge Junction: 3m actual vs 3m scheduled retained
  assert.equal(
    actualDurationMinutes(
      {
        isCancelled: false,
        isPartCancelled: false,
        actualDeparture: new Date("2026-11-28T10:00:00Z"),
        actualArrival: new Date("2026-11-28T10:03:00Z"),
      },
      3,
    ),
    3,
  );

  // Partial day (30k calls) alongside 1 full day (100k calls) => 1.3 effective days instead of 2
  const eff = computeEffectiveActiveDays(
    {
      active_days: 2,
      full_days: 1,
      full_day_calls: 100_000,
      all_day_calls: 130_000,
    },
    7,
  );
  assert.ok(Math.abs(eff - 1.3) < 1e-6);
});

test("isValidServiceForDb and buildMissingRouteRows reject operational TIPLOCs without CRS", () => {
  assert.equal(
    isValidServiceForDb({
      tocCode: "SW",
      originTiploc: "FARNSLJ",
      destTiploc: "ALTON",
      stops: [makeStop(0, "FARNSLJ", "OR"), makeStop(1, "ALTON", "DT")],
    }),
    false,
  );
  assert.equal(
    isValidServiceForDb({
      tocCode: "GW",
      originTiploc: "SOMEGF",
      destTiploc: "ACTONML",
      stops: [makeStop(0, "SOMEGF", "OR"), makeStop(1, "ACTONML", "DT")],
    }),
    false,
  );

  const pairMap = collectUniqueRoutePairs([
    { originTiploc: "FARNSLJ", destTiploc: "ALTON" },
    { originTiploc: "SOMEGF", destTiploc: "ACTONML" },
    { originTiploc: "PADTON", destTiploc: "RDNGSTN" },
  ]);
  const missing = buildMissingRouteRows(pairMap, new Map(), new Set());
  assert.equal(missing.length, 1);
  assert.equal(missing[0].originTiploc, "PADTON");
  assert.equal(missing[0].destTiploc, "RDNGSTN");
});

test("isJourneyInActiveHydrationWindow hydrates only services inside the [-6h, +6h] active window", () => {
  const now = new Date("2026-12-29T08:00:00Z");

  // Active right now
  assert.equal(
    isJourneyInActiveHydrationWindow(
      {
        ssd: "2026-12-29",
        scheduledDeparture: new Date("2026-12-29T07:30:00Z"),
        scheduledArrival: new Date("2026-12-29T08:45:00Z"),
      },
      now,
    ),
    true,
  );

  // Starting in 5h (within +6h)
  assert.equal(
    isJourneyInActiveHydrationWindow(
      {
        ssd: "2026-12-29",
        scheduledDeparture: new Date("2026-12-29T13:00:00Z"),
        scheduledArrival: new Date("2026-12-29T14:30:00Z"),
      },
      now,
    ),
    true,
  );

  // Far-future evening service (+10h) stays DB-only until nearer departure
  assert.equal(
    isJourneyInActiveHydrationWindow(
      {
        ssd: "2026-12-29",
        scheduledDeparture: new Date("2026-12-29T18:00:00Z"),
        scheduledArrival: new Date("2026-12-29T19:00:00Z"),
      },
      now,
    ),
    false,
  );

  // Ended >6h ago
  assert.equal(
    isJourneyInActiveHydrationWindow(
      {
        ssd: "2026-12-29",
        scheduledDeparture: new Date("2026-12-29T00:10:00Z"),
        scheduledArrival: new Date("2026-12-29T01:30:00Z"),
      },
      now,
    ),
    false,
  );

  // clearRouteIdCache is callable without DB access
  clearRouteIdCache();
});

test("collectStopRowsForFlush emits only dirty/sanitized stops while honoring replaced schedules and legacy callers", () => {
  const now = new Date("2026-12-29T18:15:00Z");
  const svc: ActiveServiceState = {
    rid: "202612298000099",
    uid: "G99999",
    headcode: "1A99",
    serviceDate: "2026-12-29",
    tocCode: "GW",
    originTiploc: "PADTON",
    destTiploc: "DIDCOTP",
    scheduledDeparture: now,
    scheduledArrival: now,
    actualDeparture: null,
    actualArrival: null,
    delayMin: null,
    maxDelayMin: null,
    isCancelled: false,
    isPartCancelled: false,
    cancelReasonCode: null,
    lateReasonCode: null,
    delayRepayTier: "none",
    delayRepayEligible: false,
    carriageCount: 5,
    totalSeats: 300,
    totalLengthMm: 130000,
    fleetId: "800/0",
    trainClass: "Class 800",
    unitNumbers: ["800001"],
    defectCount: 0,
    liveLoadingPct: null,
    liveLoadingCoaches: null,
    liveLoadingTiploc: null,
    liveLoadingUpdatedAt: null,
    status: "running",
    stops: [
      makeStop(0, "PADTON", "OR"),
      makeStop(1, "SLOUGH", "IP"),
      makeStop(2, "RDNGSTN", "IP"),
      makeStop(3, "DIDCOTP", "DT"),
    ],
    stopsReplaced: false,
    deactivated: false,
    lastUpdatedAt: now,
  };

  // Single dirty stop + 1 sanitized stop -> only those 2 rows emitted
  const partial = collectStopRowsForFlush(
    [svc],
    new Map([["202612298000099", new Set([2])]]),
    new Set(),
    new Map([["202612298000099", new Set([0])]]),
    now,
  );
  assert.deepEqual(
    partial.map((r) => r.stopSeq),
    [0, 2],
  );

  // Run-only update (e.g. consist/formation) -> 0 stop rows emitted
  const runOnly = collectStopRowsForFlush(
    [svc],
    new Map(),
    new Set(),
    new Map(),
    now,
  );
  assert.equal(runOnly.length, 0);

  // Replaced schedule -> all 4 stops emitted regardless of dirty map
  const replaced = collectStopRowsForFlush(
    [svc],
    new Map(),
    new Set(["202612298000099"]),
    new Map(),
    now,
  );
  assert.equal(replaced.length, 4);

  // Legacy caller omitting dirtyStopSeqsByRid -> all 4 stops emitted
  const legacy = collectStopRowsForFlush(
    [svc],
    undefined,
    new Set(),
    new Map(),
    now,
  );
  assert.equal(legacy.length, 4);
});
