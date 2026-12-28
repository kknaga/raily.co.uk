import assert from "node:assert/strict";
import test from "node:test";
import {
  applyLiveCrowdingProjectionToStops,
  computeLiveCarryWeight,
  computeNoAnchorWeight,
  projectStopLoadPct,
  type StopHistoricalInput,
} from "./live-crowding-projection";
import type { LiveTripStop } from "./queries/live-trips";

function makeStop(
  overrides: Partial<LiveTripStop> & {
    stopSeq: number;
    tiploc: string;
    stationName: string;
  },
): LiveTripStop {
  return {
    crs: null,
    scheduledTime: null,
    actualTime: null,
    platform: null,
    delayMin: null,
    isCancelled: false,
    isPassed: false,
    isCurrent: false,
    isOrigin: false,
    isDest: false,
    inUserSegment: true,
    liveLoadingPct: null,
    ...overrides,
  };
}

function makeHist(
  overrides: Partial<StopHistoricalInput> = {},
): StopHistoricalInput {
  return {
    summaryPct: null,
    wholeTrainPct: null,
    coaches: [],
    sampleCount: 15,
    isDirectionFallback: false,
    ...overrides,
  };
}

test("projectStopLoadPct is exactly calibrated when live matches historical", () => {
  for (const [hA, hJ] of [
    [15, 15],
    [20, 65],
    [80, 20],
    [60, 45],
    [0, 30],
    [100, 10],
  ] as const) {
    const projected = projectStopLoadPct({
      liveAnchorPct: hA,
      anchorHistPct: hA,
      targetHistPct: hJ,
      weight: computeLiveCarryWeight(1, 5),
      noAnchorWeight: computeNoAnchorWeight(1, 5),
    });
    assert.equal(projected, hJ, `Expected ${hJ} for H_a=${hA}, H_j=${hJ}`);
  }
});

test("projectStopLoadPct is monotonic in liveAnchorPct and non-negative", () => {
  const cases = [
    { hA: 15, hJ: 15 },
    { hA: 20, hJ: 15 },
    { hA: 80, hJ: 20 },
    { hA: 60, hJ: 75 },
    { hA: null, hJ: 40 },
  ];

  for (const { hA, hJ } of cases) {
    let prev = -1;
    for (let lA = 0; lA <= 100; lA += 5) {
      const val = projectStopLoadPct({
        liveAnchorPct: lA,
        anchorHistPct: hA,
        targetHistPct: hJ,
        weight: computeLiveCarryWeight(2, 10),
        noAnchorWeight: computeNoAnchorWeight(2, 10),
      });
      assert.ok(val >= 0 && val <= 100);
      assert.ok(
        val >= prev,
        `Expected monotonic output for hA=${hA}, hJ=${hJ}, lA=${lA}: ${val} < ${prev}`,
      );
      prev = val;
    }
  }
});

test("projectStopLoadPct keeps quiet-baseline busy train high and handles minor dips and major hubs realistically", () => {
  const w1 = computeLiveCarryWeight(1, 5);
  const n1 = computeNoAnchorWeight(1, 5);

  // Quiet baseline, busy live train stays high
  assert.equal(
    projectStopLoadPct({
      liveAnchorPct: 100,
      anchorHistPct: 15,
      targetHistPct: 15,
      weight: computeLiveCarryWeight(1, null),
      noAnchorWeight: n1,
    }),
    93,
  );
  assert.equal(
    projectStopLoadPct({
      liveAnchorPct: 100,
      anchorHistPct: 15,
      targetHistPct: 15,
      weight: w1,
      noAnchorWeight: n1,
    }),
    92,
  );

  // Minor dip (20 -> 15) stays high rather than collapsing
  const minorDip = projectStopLoadPct({
    liveAnchorPct: 100,
    anchorHistPct: 20,
    targetHistPct: 15,
    weight: w1,
    noAnchorWeight: n1,
  });
  assert.ok(minorDip >= 80 && minorDip <= 85, `Expected ~83%, got ${minorDip}%`);

  // Major alighting hub (80 -> 20): busier than usual drops realistically to ~29%
  const busyHub = projectStopLoadPct({
    liveAnchorPct: 100,
    anchorHistPct: 80,
    targetHistPct: 20,
    weight: w1,
    noAnchorWeight: n1,
  });
  assert.ok(busyHub >= 27 && busyHub <= 31, `Expected ~29%, got ${busyHub}%`);

  // Major alighting hub (80 -> 20): quieter than usual drops to ~9% (never 0%)
  const quietHub = projectStopLoadPct({
    liveAnchorPct: 30,
    anchorHistPct: 80,
    targetHistPct: 20,
    weight: w1,
    noAnchorWeight: n1,
  });
  assert.ok(quietHub >= 7 && quietHub <= 11, `Expected ~9%, got ${quietHub}%`);

  // Quiet day on boarding corridor (60 -> 75, live 20) -> ~38%
  const quietBoarding = projectStopLoadPct({
    liveAnchorPct: 20,
    anchorHistPct: 60,
    targetHistPct: 75,
    weight: w1,
    noAnchorWeight: n1,
  });
  assert.ok(
    quietBoarding >= 36 && quietBoarding <= 40,
    `Expected ~38%, got ${quietBoarding}%`,
  );
});

test("computeLiveCarryWeight decays monotonically with stops and long intercity time deltas", () => {
  const w1 = computeLiveCarryWeight(1, 5);
  const w3 = computeLiveCarryWeight(3, 15);
  const w8 = computeLiveCarryWeight(8, 40);
  const w15 = computeLiveCarryWeight(15, 75);

  assert.ok(w1 > 0.9 && w1 < 0.94);
  assert.ok(w1 > w3 && w3 > w8 && w8 > w15);
  assert.ok(w15 > 0.2 && w15 < 0.3);

  // Express non-stop 1 stop ahead taking 180 min decays like a distant stop
  const expressLong = computeLiveCarryWeight(1, 180);
  assert.ok(expressLong < w3);
});

test("projectStopLoadPct handles missing anchor and direction-fallback baselines", () => {
  const w1 = computeLiveCarryWeight(1, 5);
  const n1 = computeNoAnchorWeight(1, 5);

  // Missing anchor baseline uses noAnchorWeight shrinkage
  const noAnchor = projectStopLoadPct({
    liveAnchorPct: 100,
    anchorHistPct: null,
    targetHistPct: 15,
    weight: w1,
    noAnchorWeight: n1,
  });
  assert.equal(noAnchor, Math.round(n1 * 100 + (1 - n1) * 15));

  // Direction-fallback target (Scope 7) blends directly instead of trusting a noisy drop
  const lowConfTarget = projectStopLoadPct({
    liveAnchorPct: 100,
    anchorHistPct: 90,
    targetHistPct: 15,
    weight: w1,
    noAnchorWeight: n1,
    isTargetLowConfidence: true,
  });
  assert.equal(lowConfTarget, Math.round(w1 * 100 + (1 - w1) * 15));
  assert.ok(lowConfTarget > 85);

  // Direction-fallback anchor falls back to noAnchorWeight
  const lowConfAnchor = projectStopLoadPct({
    liveAnchorPct: 100,
    anchorHistPct: 90,
    targetHistPct: 15,
    weight: w1,
    noAnchorWeight: n1,
    isAnchorLowConfidence: true,
  });
  assert.equal(lowConfAnchor, noAnchor);
});

test("applyLiveCrowdingProjectionToStops projects per-carriage profiles and preserves coach distributions", () => {
  const stops: LiveTripStop[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "Origin",
      scheduledTime: "2026-12-28T08:00:00.000Z",
      actualTime: "2026-12-28T08:00:00.000Z",
      isCurrent: true,
      liveLoadingPct: 70,
      liveCoaches: [
        { coachNumber: "A", loadingPct: 90, coachClass: "Standard" },
        { coachNumber: "B", loadingPct: 50, coachClass: "Standard" },
      ],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "Next Stop",
      scheduledTime: "2026-12-28T08:06:00.000Z",
    }),
  ];

  const histByStopSeq = new Map<number, StopHistoricalInput>([
    [
      0,
      makeHist({
        summaryPct: 30,
        coaches: [
          { coachNumber: "a", loadingPct: 40 },
          { coachNumber: "b", loadingPct: 20 },
        ],
      }),
    ],
    [
      1,
      makeHist({
        summaryPct: 35,
        coaches: [
          { coachNumber: "A", loadingPct: 45, coachClass: "Standard" },
          { coachNumber: "B", loadingPct: 25, coachClass: "Standard" },
        ],
      }),
    ],
  ]);

  const out = applyLiveCrowdingProjectionToStops(stops, {
    histByStopSeq,
    tripStatus: "live",
    tripLiveCoaches: stops[0].liveCoaches!,
    tripLiveWholeTrainPct: null,
  });

  // Anchor stop untouched
  assert.equal(out[0].historicalEstimateSource, undefined);
  assert.equal(out[0].liveLoadingPct, 70);

  // Upcoming stop projected per carriage preserving front-busy / rear-quiet skew
  assert.equal(out[1].historicalEstimateSource, "live_projected");
  assert.equal(out[1].historicalBaselinePct, 35);
  assert.equal(out[1].historicalCoaches?.length, 2);
  assert.ok(out[1].historicalCoaches![0].loadingPct > out[1].historicalCoaches![1].loadingPct);
  assert.ok(out[1].historicalCoaches![0].loadingPct > 85);
  assert.ok(out[1].historicalCoaches![1].loadingPct > 45);
});

test("applyLiveCrowdingProjectionToStops handles positional matching, whole-train live, and short-formed trains", () => {
  // Positional matching when labels differ but coach counts match
  const posStops: LiveTripStop[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "A",
      scheduledTime: "2026-12-28T08:00:00.000Z",
      isCurrent: true,
      liveLoadingPct: 80,
      liveCoaches: [
        { coachNumber: "1", loadingPct: 90 },
        { coachNumber: "2", loadingPct: 70 },
      ],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "B",
      scheduledTime: "2026-12-28T08:05:00.000Z",
    }),
  ];
  const posHist = new Map<number, StopHistoricalInput>([
    [
      0,
      makeHist({
        summaryPct: 40,
        coaches: [
          { coachNumber: "A", loadingPct: 50 },
          { coachNumber: "B", loadingPct: 30 },
        ],
      }),
    ],
    [
      1,
      makeHist({
        summaryPct: 40,
        coaches: [
          { coachNumber: "A", loadingPct: 50 },
          { coachNumber: "B", loadingPct: 30 },
        ],
      }),
    ],
  ]);
  const posOut = applyLiveCrowdingProjectionToStops(posStops, {
    histByStopSeq: posHist,
    tripStatus: "live",
    tripLiveCoaches: posStops[0].liveCoaches!,
    tripLiveWholeTrainPct: null,
  });
  assert.equal(posOut[1].historicalCoaches?.length, 2);
  assert.ok(posOut[1].historicalCoaches![0].loadingPct > posOut[1].historicalCoaches![1].loadingPct);

  // Short-formed train (2 live coaches vs 4 historical coaches) omits mismatched coach array
  const shortHist = new Map<number, StopHistoricalInput>([
    [0, makeHist({ summaryPct: 30 })],
    [
      1,
      makeHist({
        summaryPct: 35,
        coaches: [
          { coachNumber: "1", loadingPct: 30 },
          { coachNumber: "2", loadingPct: 40 },
          { coachNumber: "3", loadingPct: 40 },
          { coachNumber: "4", loadingPct: 30 },
        ],
      }),
    ],
  ]);
  const shortOut = applyLiveCrowdingProjectionToStops(posStops, {
    histByStopSeq: shortHist,
    tripStatus: "live",
    tripLiveCoaches: posStops[0].liveCoaches!,
    tripLiveWholeTrainPct: null,
  });
  assert.equal(shortOut[1].historicalEstimateSource, "live_projected");
  assert.equal(shortOut[1].historicalCoaches, undefined);
  assert.ok(shortOut[1].historicalLoadingPct != null && shortOut[1].historicalLoadingPct > 70);

  // Whole-train live scales/shifts historical coaches
  const wholeLiveStops: LiveTripStop[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "A",
      scheduledTime: "2026-12-28T08:00:00.000Z",
      isCurrent: true,
      liveLoadingPct: 90,
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "B",
      scheduledTime: "2026-12-28T08:05:00.000Z",
    }),
  ];
  const wholeOut = applyLiveCrowdingProjectionToStops(wholeLiveStops, {
    histByStopSeq: new Map([
      [0, makeHist({ summaryPct: 30, wholeTrainPct: 30 })],
      [
        1,
        makeHist({
          summaryPct: 30,
          coaches: [
            { coachNumber: "1", loadingPct: 40 },
            { coachNumber: "2", loadingPct: 20 },
          ],
        }),
      ],
    ]),
    tripStatus: "live",
    tripLiveCoaches: [],
    tripLiveWholeTrainPct: 90,
  });
  assert.equal(wholeOut[1].historicalEstimateSource, "live_projected");
  assert.equal(wholeOut[1].historicalCoaches?.length, 2);
  assert.ok(wholeOut[1].historicalCoaches![0].loadingPct > wholeOut[1].historicalCoaches![1].loadingPct);
  assert.ok(wholeOut[1].historicalLoadingPct! >= 80);
});

test("applyLiveCrowdingProjectionToStops never live-projects non-live trips and supports isCurrent anchor fallback", () => {
  const stops: LiveTripStop[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "A",
      scheduledTime: "2026-12-28T08:00:00.000Z",
      isCurrent: true,
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "B",
      scheduledTime: "2026-12-28T08:06:00.000Z",
    }),
  ];
  const histByStopSeq = new Map<number, StopHistoricalInput>([
    [0, makeHist({ summaryPct: 20, wholeTrainPct: 20 })],
    [1, makeHist({ summaryPct: 25, wholeTrainPct: 25 })],
  ]);

  // Scheduled trip uses pure historical baseline
  const scheduled = applyLiveCrowdingProjectionToStops(stops, {
    histByStopSeq,
    tripStatus: "scheduled",
    tripLiveCoaches: [],
    tripLiveWholeTrainPct: 95,
  });
  assert.equal(scheduled[1].historicalEstimateSource, "historical");
  assert.equal(scheduled[1].historicalLoadingPct, 25);
  assert.equal(scheduled[1].historicalBaselinePct, 25);

  // Live trip without per-stop liveLoadingPct falls back to isCurrent + tripLiveWholeTrainPct
  const liveFallback = applyLiveCrowdingProjectionToStops(stops, {
    histByStopSeq,
    tripStatus: "live",
    tripLiveCoaches: [],
    tripLiveWholeTrainPct: 95,
  });
  assert.equal(liveFallback[0].historicalEstimateSource, "historical");
  assert.equal(liveFallback[1].historicalEstimateSource, "live_projected");
  assert.ok(liveFallback[1].historicalLoadingPct! >= 85);
});
