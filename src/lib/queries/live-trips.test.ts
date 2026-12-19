import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSnapshotFromRunAndStops,
  computeBatchHash,
  computeLiveSnapshotHash,
  deriveLiveTripStatusAndLocation,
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
