import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSnapshotFromRunAndStops,
  computeBatchHash,
  computeCompletedCrowdingSummary,
  computeLiveSnapshotHash,
  deriveLiveTripStatusAndLocation,
  selectCorridorBlockWindow,
  type LiveTripSnapshot,
  type RawStopForLiveDerivation,
} from "./live-trips";

function makeStop(
  overrides: Partial<RawStopForLiveDerivation> & {
    stopSeq: number;
    tiploc: string;
    stationName: string;
  },
): RawStopForLiveDerivation {
  return {
    crs: null,
    scheduledArr: null,
    scheduledDep: null,
    actualArr: null,
    actualDep: null,
    platform: null,
    delayArrMin: null,
    delayDepMin: null,
    isCancelled: false,
    loadingPct: null,
    coachLabels: null,
    coachLoadings: null,
    updatedAt: null,
    ...overrides,
  };
}

test("deriveLiveTripStatusAndLocation returns live per-carriage and current location when fresh", () => {
  const now = new Date("2026-12-18T08:20:00.000Z");
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "HAYESAH",
      stationName: "Hayes & Harlington",
      actualArr: "2026-12-18T08:17:00.000Z",
      actualDep: "2026-12-18T08:18:00.000Z",
      loadingPct: 48,
      coachLabels: ["1", "2", "3"],
      coachLoadings: [40, 52, 50],
      updatedAt: "2026-12-18T08:18:10.000Z",
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "STHALL",
      stationName: "Southall",
      scheduledDep: "2026-12-18T08:23:00.000Z",
    }),
    makeStop({
      stopSeq: 2,
      tiploc: "LIVSTLL",
      stationName: "London Liverpool Street",
      scheduledArr: "2026-12-18T08:52:00.000Z",
    }),
  ];

  const res = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "running",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: 48,
    runLiveLoadingCoaches: [
      { coachNumber: "1", loadingPct: 40 },
      { coachNumber: "2", loadingPct: 52 },
      { coachNumber: "3", loadingPct: 50 },
    ],
    runLiveLoadingTiploc: "HAYESAH",
    runLiveLoadingUpdatedAt: "2026-12-18T08:18:10.000Z",
    coachMeta: [],
    stops,
    fromSeq: 1,
    toSeq: 2,
  });

  assert.equal(res.status, "live");
  assert.equal(res.liveWholeTrainPct, null);
  assert.equal(res.liveCoaches.length, 3);
  assert.equal(res.liveCoaches[0]?.loadingPct, 40);
  assert.deepEqual(res.currentLocation, {
    stationName: "Hayes & Harlington",
    tiploc: "HAYESAH",
    state: "departed",
    timeIso: "2026-12-18T08:18:00.000Z",
  });
  assert.equal(res.derivedStops[0]?.isCurrent, true);
  assert.equal(res.derivedStops[1]?.isOrigin, true);
  assert.equal(res.derivedStops[2]?.isDest, true);
});

test("deriveLiveTripStatusAndLocation falls back to whole-train live when no coach array exists", () => {
  const now = new Date("2026-12-18T08:20:00.000Z");
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "ECR",
      stationName: "East Croydon",
      actualArr: "2026-12-18T08:19:00.000Z",
      loadingPct: 68,
      updatedAt: "2026-12-18T08:19:10.000Z",
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "LBG",
      stationName: "London Bridge",
      scheduledArr: "2026-12-18T08:35:00.000Z",
    }),
  ];

  const res = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "running",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: 68,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: "ECR",
    runLiveLoadingUpdatedAt: "2026-12-18T08:19:10.000Z",
    coachMeta: [],
    stops,
    fromSeq: 0,
    toSeq: 1,
  });

  assert.equal(res.status, "live");
  assert.equal(res.liveCoaches.length, 0);
  assert.equal(res.liveWholeTrainPct, 68);
  assert.equal(res.currentLocation?.state, "at");
});

test("deriveLiveTripStatusAndLocation drops stale live crowding (>30m) and never fakes percentages", () => {
  const now = new Date("2026-12-18T09:30:00.000Z");
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "STHALL",
      stationName: "Southall",
      scheduledDep: "2026-12-18T09:35:00.000Z",
    }),
  ];

  const res = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "scheduled",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: 80,
    runLiveLoadingCoaches: [{ coachNumber: "1", loadingPct: 80 }],
    runLiveLoadingTiploc: "STHALL",
    runLiveLoadingUpdatedAt: "2026-12-18T08:10:00.000Z", // 80 minutes old -> stale!
    coachMeta: [],
    stops,
    fromSeq: 0,
    toSeq: 0,
  });

  assert.equal(res.status, "scheduled");
  assert.equal(res.liveCoaches.length, 0);
  assert.equal(res.liveWholeTrainPct, null);
});

test("deriveLiveTripStatusAndLocation marks cancelled and completed trips cleanly", () => {
  const now = new Date("2026-12-18T09:00:00.000Z");
  const cancelledRes = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "running",
    runIsCancelled: false,
    runIsPartCancelled: true,
    runActualArrival: null,
    runLiveLoadingPct: 50,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: "2026-12-18T08:59:00.000Z",
    coachMeta: [],
    stops: [
      makeStop({
        stopSeq: 0,
        tiploc: "STHALL",
        stationName: "Southall",
        isCancelled: true,
      }),
      makeStop({
        stopSeq: 1,
        tiploc: "LIVSTLL",
        stationName: "London Liverpool Street",
      }),
    ],
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(cancelledRes.status, "cancelled");
  assert.equal(cancelledRes.liveWholeTrainPct, null);

  const completedRes = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "completed",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: "2026-12-18T08:52:00.000Z",
    runLiveLoadingPct: 50,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: "2026-12-18T08:51:00.000Z",
    coachMeta: [],
    stops: [
      makeStop({
        stopSeq: 0,
        tiploc: "STHALL",
        stationName: "Southall",
        actualDep: "2026-12-18T08:23:00.000Z",
      }),
      makeStop({
        stopSeq: 1,
        tiploc: "LIVSTLL",
        stationName: "London Liverpool Street",
        actualArr: "2026-12-18T08:52:00.000Z",
      }),
    ],
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(completedRes.status, "completed");
  assert.equal(completedRes.liveWholeTrainPct, null);
  assert.equal(completedRes.currentLocation, null);
});

test("computeLiveSnapshotHash and computeBatchHash are deterministic and change-sensitive", () => {
  const base: Omit<LiveTripSnapshot, "versionHash"> = {
    tripKey: "t:STL:LST:08:23:U1",
    uid: "U1",
    rid: "R1",
    serviceDate: "2026-12-18",
    depTimeHm: "08:23",
    from: { code: "STL", name: "Southall", crs: "STL" },
    to: { code: "LST", name: "London Liverpool Street", crs: "LST" },
    tocCode: "XR",
    operatorShortName: "Elizabeth line",
    trainClass: "Class 345",
    trainOriginName: "Heathrow Terminal 4",
    trainDestName: "Abbey Wood",
    scheduledDeparture: "2026-12-18T08:23:00.000Z",
    actualDeparture: null,
    scheduledArrival: "2026-12-18T08:52:00.000Z",
    actualArrival: null,
    depPlatform: "2",
    depDelayMin: 0,
    status: "live",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 9,
    currentLocation: {
      stationName: "Hayes & Harlington",
      tiploc: "HAYESAH",
      state: "departed",
      timeIso: "2026-12-18T08:18:00.000Z",
    },
    liveUpdatedAt: "2026-12-18T08:18:10.000Z",
    liveCoaches: [{ coachNumber: "1", loadingPct: 40 }],
    liveWholeTrainPct: null,
  };

  const h1 = computeLiveSnapshotHash(base);
  const h2 = computeLiveSnapshotHash({ ...base });
  const h3 = computeLiveSnapshotHash({
    ...base,
    liveCoaches: [{ coachNumber: "1", loadingPct: 45 }],
  });

  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  const h4 = computeLiveSnapshotHash({
    ...base,
    historicalWholeTrainPct: 42,
  });
  const h5 = computeLiveSnapshotHash({
    ...base,
    historicalCoaches: [{ coachNumber: "1", loadingPct: 38 }],
  });
  assert.notEqual(h1, h4);
  assert.notEqual(h1, h5);

  const b1 = computeBatchHash([{ ...base, versionHash: h1 }]);
  const b2 = computeBatchHash([{ ...base, versionHash: h3 }]);
  assert.notEqual(b1, b2);
  assert.equal(computeBatchHash([]), "empty");
});

test("buildSnapshotFromRunAndStops does not leak origin actualDeparture or run delayMin onto unreached intermediate stops", () => {
  const now = new Date("2026-12-18T21:36:00.000Z");
  const snap = buildSnapshotFromRunAndStops({
    tripKey: "t:PAD:RDG:21:47:W20493",
    uid: "W20493",
    depTimeHm: "21:47",
    fromInfo: { code: "PAD", name: "London Paddington", crs: "PAD" },
    toInfo: { code: "RDG", name: "Reading", crs: "RDG" },
    runRow: {
      rid: "202612188720493",
      service_date: "2026-12-18",
      toc_code: "XR",
      origin_tiploc: "ABWDXR",
      dest_tiploc: "RDNGSTN",
      scheduled_departure: "2026-12-18T21:16:00.000Z",
      actual_departure: "2026-12-18T21:16:00.000Z",
      scheduled_arrival: "2026-12-18T22:41:00.000Z",
      actual_arrival: "2026-12-18T22:44:00.000Z",
      delay_min: 3,
      status: "running",
      is_cancelled: false,
      is_part_cancelled: false,
      carriage_count: 9,
      train_class: "Class 345",
    },
    rawStops: [
      makeStop({
        stopSeq: 0,
        tiploc: "ABWDXR",
        stationName: "Abbey Wood",
        scheduledDep: "2026-12-18T21:16:00.000Z",
        actualDep: "2026-12-18T21:16:00.000Z",
        delayDepMin: 0,
      }),
      makeStop({
        stopSeq: 1,
        tiploc: "PADTLL",
        stationName: "London Paddington",
        scheduledDep: "2026-12-18T21:47:00.000Z",
        actualDep: null,
        actualArr: null,
        delayDepMin: null,
        platform: "B",
      }),
      makeStop({
        stopSeq: 2,
        tiploc: "RDNGSTN",
        stationName: "Reading",
        scheduledArr: "2026-12-18T22:41:00.000Z",
        actualArr: null,
        actualDep: null,
      }),
    ],
    fromSeq: 1,
    toSeq: 2,
    includeStops: false,
    now,
  });

  assert.equal(snap.scheduledDeparture, "2026-12-18T21:47:00.000Z");
  assert.equal(snap.actualDeparture, null);
  assert.equal(snap.actualArrival, null);
  assert.equal(snap.depDelayMin, null);
});

test("computeCompletedCrowdingSummary aggregates per-carriage max and skips cancelled stops", () => {
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "Origin",
      coachLabels: ["A1", "A2", "A3"],
      coachLoadings: [20, 40, 100],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "Mid Cancelled",
      isCancelled: true,
      coachLabels: ["A1", "A2", "A3"],
      coachLoadings: [99, 99, 99],
    }),
    makeStop({
      stopSeq: 2,
      tiploc: "C",
      stationName: "Mid",
      coachLabels: ["A1", "A2", "A3"],
      coachLoadings: [50, 70, 60],
    }),
    makeStop({
      stopSeq: 3,
      tiploc: "D",
      stationName: "Dest",
      coachLabels: ["A1", "A2", "A3"],
      coachLoadings: [25, 45, 20],
    }),
  ];

  const metaByCoach = new Map([
    [
      "A1",
      {
        coachNumber: "A1",
        coachClass: "First",
        toiletType: "Accessible",
      },
    ],
  ]);

  const res = computeCompletedCrowdingSummary({
    stops,
    fromSeq: 0,
    toSeq: 3,
    metaByCoach,
  });

  assert.equal(res.completedWholeTrainPct, null);
  assert.deepEqual(res.completedCoaches, [
    {
      coachNumber: "A1",
      loadingPct: 50,
      coachClass: "First",
      toiletType: "Accessible",
    },
    {
      coachNumber: "A2",
      loadingPct: 70,
      coachClass: null,
      toiletType: null,
    },
    {
      coachNumber: "A3",
      loadingPct: 100,
      coachClass: null,
      toiletType: null,
    },
  ]);
});

test("computeCompletedCrowdingSummary prefers user segment and falls back to full run when segment lacks readings", () => {
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "Stop A",
      coachLabels: ["1", "2"],
      coachLoadings: [80, 90],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "Stop B",
      coachLabels: ["1", "2"],
      coachLoadings: [20, 40],
    }),
    makeStop({
      stopSeq: 2,
      tiploc: "C",
      stationName: "Stop C",
      coachLabels: ["1", "2"],
      coachLoadings: [30, 50],
    }),
  ];

  const segRes = computeCompletedCrowdingSummary({
    stops,
    fromSeq: 1,
    toSeq: 2,
  });
  assert.deepEqual(segRes.completedCoaches, [
    { coachNumber: "1", loadingPct: 30, coachClass: null, toiletType: null },
    { coachNumber: "2", loadingPct: 50, coachClass: null, toiletType: null },
  ]);

  const fallbackStops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "Stop A",
      coachLabels: ["1", "2"],
      coachLoadings: [60, 40],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "Stop B",
    }),
    makeStop({
      stopSeq: 2,
      tiploc: "C",
      stationName: "Stop C",
    }),
  ];

  const fallbackRes = computeCompletedCrowdingSummary({
    stops: fallbackStops,
    fromSeq: 1,
    toSeq: 2,
  });
  assert.deepEqual(fallbackRes.completedCoaches, [
    { coachNumber: "1", loadingPct: 60, coachClass: null, toiletType: null },
    { coachNumber: "2", loadingPct: 40, coachClass: null, toiletType: null },
  ]);
});

test("computeCompletedCrowdingSummary preserves all coaches on split/join formations", () => {
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "Start",
      coachLabels: ["A1", "A2", "A3", "A4", "A5"],
      coachLoadings: [10, 10, 10, 10, 10],
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "Coupled 1",
      coachLabels: ["A1", "A2", "A3", "A4", "A5", "B1", "B2", "B3", "B4", "B5"],
      coachLoadings: [20, 30, 40, 50, 60, 15, 25, 35, 45, 55],
    }),
    makeStop({
      stopSeq: 2,
      tiploc: "C",
      stationName: "Coupled 2",
      coachLabels: ["A1", "A2", "A3", "A4", "A5", "B1", "B2", "B3", "B4", "B5"],
      coachLoadings: [30, 50, 70, 90, 80, 25, 35, 45, 55, 65],
    }),
  ];

  const res = computeCompletedCrowdingSummary({
    stops,
    fromSeq: 0,
    toSeq: 2,
  });

  assert.equal(res.completedWholeTrainPct, null);
  assert.deepEqual(
    res.completedCoaches.map((c) => c.coachNumber),
    ["A1", "A2", "A3", "A4", "A5", "B1", "B2", "B3", "B4", "B5"],
  );
  assert.deepEqual(res.completedCoaches[0], {
    coachNumber: "A1",
    loadingPct: 30,
    coachClass: null,
    toiletType: null,
  });
  assert.deepEqual(res.completedCoaches[5], {
    coachNumber: "B1",
    loadingPct: 25,
    coachClass: null,
    toiletType: null,
  });
});

test("computeCompletedCrowdingSummary handles whole-train only and empty readings", () => {
  const wholeRes = computeCompletedCrowdingSummary({
    stops: [
      makeStop({ stopSeq: 0, tiploc: "A", stationName: "A", loadingPct: 14 }),
      makeStop({ stopSeq: 1, tiploc: "B", stationName: "B", loadingPct: 70 }),
      makeStop({ stopSeq: 2, tiploc: "C", stationName: "C", loadingPct: 42 }),
    ],
    fromSeq: 0,
    toSeq: 2,
  });
  assert.deepEqual(wholeRes.completedCoaches, []);
  assert.equal(wholeRes.completedWholeTrainPct, 70);

  const emptyRes = computeCompletedCrowdingSummary({
    stops: [
      makeStop({ stopSeq: 0, tiploc: "A", stationName: "A" }),
      makeStop({ stopSeq: 1, tiploc: "B", stationName: "B" }),
    ],
    fromSeq: 0,
    toSeq: 1,
  });
  assert.deepEqual(emptyRes.completedCoaches, []);
  assert.equal(emptyRes.completedWholeTrainPct, null);
});

test("deriveLiveTripStatusAndLocation only populates completed summary when status is completed", () => {
  const now = new Date("2026-12-21T09:00:00.000Z");
  const stops: RawStopForLiveDerivation[] = [
    makeStop({
      stopSeq: 0,
      tiploc: "A",
      stationName: "A",
      actualDep: "2026-12-21T08:00:00.000Z",
      loadingPct: 30,
      coachLabels: ["1", "2"],
      coachLoadings: [20, 40],
      updatedAt: "2026-12-21T08:00:10.000Z",
    }),
    makeStop({
      stopSeq: 1,
      tiploc: "B",
      stationName: "B",
      actualArr: "2026-12-21T08:30:00.000Z",
      loadingPct: 60,
      coachLabels: ["1", "2"],
      coachLoadings: [50, 70],
      updatedAt: "2026-12-21T08:30:10.000Z",
    }),
  ];

  const completed = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "completed",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: "2026-12-21T08:30:00.000Z",
    runLiveLoadingPct: null,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: null,
    coachMeta: [],
    stops,
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(completed.status, "completed");
  assert.deepEqual(completed.completedCoaches, [
    { coachNumber: "1", loadingPct: 50, coachClass: null, toiletType: null },
    { coachNumber: "2", loadingPct: 70, coachClass: null, toiletType: null },
  ]);
  assert.equal(completed.completedWholeTrainPct, null);

  const live = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "running",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: null,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: null,
    coachMeta: [],
    stops: [
      stops[0],
      makeStop({
        stopSeq: 1,
        tiploc: "B",
        stationName: "B",
        scheduledArr: "2026-12-21T09:30:00.000Z",
      }),
    ],
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(live.status, "live");
  assert.deepEqual(live.completedCoaches, []);
  assert.equal(live.completedWholeTrainPct, null);

  const running = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "running",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: null,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: null,
    coachMeta: [],
    stops: [
      makeStop({
        stopSeq: 0,
        tiploc: "A",
        stationName: "A",
        actualDep: "2026-12-21T08:00:00.000Z",
      }),
      makeStop({
        stopSeq: 1,
        tiploc: "B",
        stationName: "B",
        scheduledArr: "2026-12-21T09:30:00.000Z",
      }),
    ],
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(running.status, "running");
  assert.deepEqual(running.completedCoaches, []);
  assert.equal(running.completedWholeTrainPct, null);

  const scheduled = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "scheduled",
    runIsCancelled: false,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: null,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: null,
    coachMeta: [],
    stops: [
      makeStop({
        stopSeq: 0,
        tiploc: "A",
        stationName: "A",
        scheduledDep: "2026-12-21T10:00:00.000Z",
      }),
    ],
    fromSeq: 0,
    toSeq: 0,
  });
  assert.equal(scheduled.status, "scheduled");
  assert.deepEqual(scheduled.completedCoaches, []);
  assert.equal(scheduled.completedWholeTrainPct, null);

  const cancelled = deriveLiveTripStatusAndLocation({
    now,
    runStatus: "cancelled",
    runIsCancelled: true,
    runIsPartCancelled: false,
    runActualArrival: null,
    runLiveLoadingPct: null,
    runLiveLoadingCoaches: null,
    runLiveLoadingTiploc: null,
    runLiveLoadingUpdatedAt: null,
    coachMeta: [],
    stops,
    fromSeq: 0,
    toSeq: 1,
  });
  assert.equal(cancelled.status, "cancelled");
  assert.deepEqual(cancelled.completedCoaches, []);
  assert.equal(cancelled.completedWholeTrainPct, null);
});

test("computeLiveSnapshotHash changes when completedCoaches or completedWholeTrainPct changes", () => {
  const base: Omit<LiveTripSnapshot, "versionHash"> = {
    tripKey: "t:STL:LST:08:23:U1",
    uid: "U1",
    rid: "R1",
    serviceDate: "2026-12-21",
    depTimeHm: "08:23",
    from: { code: "STL", name: "Southall", crs: "STL" },
    to: { code: "LST", name: "London Liverpool Street", crs: "LST" },
    tocCode: "XR",
    operatorShortName: "Elizabeth line",
    trainClass: "Class 345",
    trainOriginName: "Heathrow Terminal 4",
    trainDestName: "Abbey Wood",
    scheduledDeparture: "2026-12-21T08:23:00.000Z",
    actualDeparture: "2026-12-21T08:23:00.000Z",
    scheduledArrival: "2026-12-21T08:52:00.000Z",
    actualArrival: "2026-12-21T08:52:00.000Z",
    depPlatform: "2",
    depDelayMin: 0,
    status: "completed",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 9,
    currentLocation: null,
    liveUpdatedAt: null,
    liveCoaches: [],
    liveWholeTrainPct: null,
  };

  const hBase = computeLiveSnapshotHash(base);
  const hCoaches = computeLiveSnapshotHash({
    ...base,
    completedCoaches: [{ coachNumber: "1", loadingPct: 55 }],
  });
  const hWhole = computeLiveSnapshotHash({
    ...base,
    completedWholeTrainPct: 72,
  });

  assert.notEqual(hBase, hCoaches);
  assert.notEqual(hBase, hWhole);
  assert.notEqual(hCoaches, hWhole);
});

test("selectCorridorBlockWindow selects adaptive span lengths and preserves gap-free stepping", () => {
  const baseMs = Date.parse("2026-12-21T12:00:00.000Z");
  const makeSeries = (startOffsetMin: number, endOffsetMin: number, stepMin: number) => {
    const items: Array<{ depMs: number; barKey: string; id: number }> = [];
    let id = 0;
    for (let m = startOffsetMin; m < endOffsetMin; m += stepMin) {
      const depMs = baseMs + m * 60_000;
      const iso = new Date(depMs).toISOString();
      items.push({ depMs, barKey: `${iso.slice(0, 10)}|${iso.slice(11, 16)}`, id: id++ });
    }
    return items;
  };

  // Empty list -> clean 360m bounds
  const emptyRes = selectCorridorBlockWindow({
    items: [],
    targetMs: baseMs,
    anchor: "center",
  });
  assert.equal(emptyRes.durationMin, 360);
  assert.equal(emptyRes.selected.length, 0);
  assert.equal(emptyRes.windowEndMs - emptyRes.windowStartMs, 360 * 60_000);

  // Quiet route (1 train / hour) -> picks 360m (6h)
  const quietItems = makeSeries(-300, 300, 60);
  const quietRes = selectCorridorBlockWindow({
    items: quietItems,
    targetMs: baseMs,
    anchor: "center",
  });
  assert.equal(quietRes.durationMin, 360);
  assert.equal(quietRes.selected.length, 6);

  // Medium route (1 train / 10 min) -> 180m has 18 bars <= 20
  const medItems = makeSeries(-300, 300, 10);
  const medRes = selectCorridorBlockWindow({
    items: medItems,
    targetMs: baseMs,
    anchor: "center",
  });
  assert.equal(medRes.durationMin, 180);
  assert.equal(medRes.selected.length, 18);

  // Busy route (1 train / 3 min) -> 60m has 20 bars <= 20
  const busyItems = makeSeries(-300, 300, 3);
  const busyRes = selectCorridorBlockWindow({
    items: busyItems,
    targetMs: baseMs,
    anchor: "center",
  });
  assert.equal(busyRes.durationMin, 60);
  assert.equal(busyRes.selected.length, 20);

  // Same-minute departures count as 1 distinct bar
  const sameMinuteItems = Array.from({ length: 10 }, (_, idx) => {
    const depMs = baseMs + Math.floor(idx / 2) * 30 * 60_000;
    const iso = new Date(depMs).toISOString();
    return { depMs, barKey: `${iso.slice(0, 10)}|${iso.slice(11, 16)}`, id: idx };
  });
  const sameMinRes = selectCorridorBlockWindow({
    items: sameMinuteItems,
    targetMs: baseMs,
    anchor: "after",
    maxBars: 5,
    maxTrips: 10,
  });
  assert.equal(sameMinRes.durationMin, 360);
  assert.equal(sameMinRes.selected.length, 10);

  // Ultra-dense route (>36 trains in 30m) caps at maxTrips with contiguous edges
  const denseItems = makeSeries(-60, 60, 0.5);
  const denseAfter = selectCorridorBlockWindow({
    items: denseItems,
    targetMs: baseMs,
    anchor: "after",
    maxBars: 20,
    maxTrips: 36,
  });
  assert.equal(denseAfter.selected.length, 36);
  assert.equal(denseAfter.windowStartMs, baseMs);
  assert.equal(
    denseAfter.windowEndMs,
    denseAfter.selected[denseAfter.selected.length - 1].depMs + 60_000,
  );

  // Contiguous stepping across peak -> off-peak -> peak has zero gaps and zero overlaps
  const mixedItems = [
    ...makeSeries(-180, 0, 3), // peak before
    ...makeSeries(0, 180, 30), // off-peak after
  ];
  const step0 = selectCorridorBlockWindow({
    items: mixedItems,
    targetMs: baseMs,
    anchor: "center",
  });
  const stepNext = selectCorridorBlockWindow({
    items: mixedItems,
    targetMs: step0.windowEndMs,
    anchor: "after",
  });
  const stepPrev = selectCorridorBlockWindow({
    items: mixedItems,
    targetMs: step0.windowStartMs,
    anchor: "before",
  });
  assert.equal(stepNext.windowStartMs, step0.windowEndMs);
  assert.equal(stepPrev.windowEndMs, step0.windowStartMs);
  const ids = new Set([
    ...stepPrev.selected.map((x) => x.depMs),
    ...step0.selected.map((x) => x.depMs),
    ...stepNext.selected.map((x) => x.depMs),
  ]);
  assert.equal(
    ids.size,
    stepPrev.selected.length + step0.selected.length + stepNext.selected.length,
  );

  // Center anchor biases 25% past / 75% future across span lengths
  assert.equal(quietRes.windowStartMs, baseMs - 90 * 60_000);
  assert.equal(quietRes.windowEndMs, baseMs + 270 * 60_000);
  assert.equal(medRes.windowStartMs, baseMs - 45 * 60_000);
  assert.equal(medRes.windowEndMs, baseMs + 135 * 60_000);
  assert.equal(busyRes.windowStartMs, baseMs - 15 * 60_000);
  assert.equal(busyRes.windowEndMs, baseMs + 45 * 60_000);

  // 120m center block (1 train / 6 min -> 20 bars) covers -30m to +90m, keeping +84m upcoming departure
  const commuterItems = makeSeries(-180, 180, 6);
  const commuterRes = selectCorridorBlockWindow({
    items: commuterItems,
    targetMs: baseMs,
    anchor: "center",
  });
  assert.equal(commuterRes.durationMin, 120);
  assert.equal(commuterRes.windowStartMs, baseMs - 30 * 60_000);
  assert.equal(commuterRes.windowEndMs, baseMs + 90 * 60_000);
  assert.ok(
    commuterRes.selected.some((item) => item.depMs === baseMs + 84 * 60_000),
  );
  assert.equal(
    commuterRes.selected.some((item) => item.depMs === baseMs - 60 * 60_000),
    false,
  );
});

test("computeLiveSnapshotHash changes when stop historicalEstimateSource or historicalCoaches change", () => {
  const baseStop = {
    stopSeq: 1,
    tiploc: "STHALL",
    crs: "STL",
    stationName: "Southall",
    scheduledTime: "2026-12-18T08:23:00.000Z",
    actualTime: null,
    platform: "2",
    delayMin: null,
    isCancelled: false,
    isPassed: false,
    isCurrent: false,
    isOrigin: true,
    isDest: true,
    inUserSegment: true,
    liveLoadingPct: null,
    historicalLoadingPct: 45,
    historicalEstimateSource: "historical" as const,
    historicalCoaches: [
      { coachNumber: "1", loadingPct: 40 },
      { coachNumber: "2", loadingPct: 50 },
    ],
  };

  const base: Omit<LiveTripSnapshot, "versionHash"> = {
    tripKey: "t:STL:LST:08:23:U1",
    uid: "U1",
    rid: "R1",
    serviceDate: "2026-12-18",
    depTimeHm: "08:23",
    from: { code: "STL", name: "Southall", crs: "STL" },
    to: { code: "LST", name: "London Liverpool Street", crs: "LST" },
    tocCode: "XR",
    operatorShortName: "Elizabeth line",
    trainClass: "Class 345",
    trainOriginName: "Heathrow Terminal 4",
    trainDestName: "Abbey Wood",
    scheduledDeparture: "2026-12-18T08:23:00.000Z",
    actualDeparture: null,
    scheduledArrival: "2026-12-18T08:52:00.000Z",
    actualArrival: null,
    depPlatform: "2",
    depDelayMin: 0,
    status: "live",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 2,
    currentLocation: null,
    liveUpdatedAt: "2026-12-18T08:18:10.000Z",
    liveCoaches: [{ coachNumber: "1", loadingPct: 90 }],
    liveWholeTrainPct: null,
    stops: [baseStop],
  };

  const hBase = computeLiveSnapshotHash(base);
  const hSourceChanged = computeLiveSnapshotHash({
    ...base,
    stops: [{ ...baseStop, historicalEstimateSource: "live_projected" }],
  });
  const hCoachChanged = computeLiveSnapshotHash({
    ...base,
    stops: [
      {
        ...baseStop,
        historicalCoaches: [
          { coachNumber: "1", loadingPct: 45 },
          { coachNumber: "2", loadingPct: 50 },
        ],
      },
    ],
  });

  assert.notEqual(hBase, hSourceChanged);
  assert.notEqual(hBase, hCoachChanged);
});
