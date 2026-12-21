import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCorridorTimeBars,
  computeAnchoredScrollLeft,
  computeBarTickMask,
  findNowDividerIndex,
  getTripMaxCapacityPct,
  mergeSelectedBarIfMissing,
  selectVisibleBlockTrips,
} from "./corridor-timeline";
import type { LiveTripSnapshot } from "./queries/live-trips";

function makeTrip(overrides: Partial<LiveTripSnapshot> = {}): LiveTripSnapshot {
  const uid = overrides.uid ?? "U1";
  const depTimeHm = overrides.depTimeHm ?? "09:00";
  return {
    tripKey: overrides.tripKey ?? `t:PAD:RDG:${depTimeHm}:${uid}`,
    uid,
    rid: overrides.rid ?? `R-${uid}`,
    serviceDate: overrides.serviceDate ?? "2026-12-21",
    depTimeHm,
    from: { code: "PAD", name: "London Paddington", crs: "PAD" },
    to: { code: "RDG", name: "Reading", crs: "RDG" },
    tocCode: "GW",
    operatorShortName: "GWR",
    trainClass: "Class 800",
    trainOriginName: "London Paddington",
    trainDestName: "Reading",
    scheduledDeparture: "2026-12-21T09:00:00.000Z",
    actualDeparture: null,
    scheduledArrival: "2026-12-21T09:25:00.000Z",
    actualArrival: null,
    depPlatform: "2",
    depDelayMin: 0,
    status: "scheduled",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 5,
    currentLocation: null,
    liveUpdatedAt: null,
    liveCoaches: [],
    liveWholeTrainPct: null,
    versionHash: "h1",
    ...overrides,
  };
}

test("getTripMaxCapacityPct uses maximum across carriages (not average) for all states", () => {
  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "live",
        liveCoaches: [
          { coachNumber: "A", loadingPct: 20 },
          { coachNumber: "B", loadingPct: 91 },
          { coachNumber: "C", loadingPct: 40 },
        ],
        liveWholeTrainPct: 50,
      }),
    ),
    91,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "live",
        liveCoaches: [],
        liveWholeTrainPct: 64,
      }),
    ),
    64,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "completed",
        completedCoaches: [
          { coachNumber: "1", loadingPct: 18 },
          { coachNumber: "2", loadingPct: 105 },
          { coachNumber: "3", loadingPct: 55 },
        ],
      }),
    ),
    100,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "completed",
        completedWholeTrainPct: 73,
      }),
    ),
    73,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "scheduled",
        historicalCoaches: [
          { coachNumber: "1", loadingPct: 10 },
          { coachNumber: "2", loadingPct: 68 },
          { coachNumber: "3", loadingPct: 32 },
        ],
      }),
    ),
    68,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "running",
        historicalWholeTrainPct: 57,
      }),
    ),
    57,
  );

  assert.equal(
    getTripMaxCapacityPct(
      makeTrip({
        status: "cancelled",
        liveCoaches: [{ coachNumber: "1", loadingPct: 99 }],
        historicalWholeTrainPct: 80,
      }),
    ),
    null,
  );

  assert.equal(
    getTripMaxCapacityPct(makeTrip({ status: "not_running" })),
    null,
  );

  assert.equal(getTripMaxCapacityPct(makeTrip({ status: "scheduled" })), null);
});

test("buildCorridorTimeBars groups same-minute departures, takes max capacity, and handles midnight", () => {
  const tEarly = makeTrip({
    uid: "U1",
    depTimeHm: "08:45",
    scheduledDeparture: "2026-12-21T08:45:00.000Z",
    status: "completed",
    completedCoaches: [
      { coachNumber: "1", loadingPct: 20 },
      { coachNumber: "2", loadingPct: 48 },
    ],
  });
  const tSameA = makeTrip({
    uid: "U2",
    depTimeHm: "09:10",
    scheduledDeparture: "2026-12-21T09:10:00.000Z",
    status: "live",
    liveCoaches: [
      { coachNumber: "1", loadingPct: 35 },
      { coachNumber: "2", loadingPct: 62 },
    ],
    depDelayMin: 4,
  });
  const tSameB = makeTrip({
    uid: "U3",
    depTimeHm: "09:10",
    scheduledDeparture: "2026-12-21T09:10:00.000Z",
    status: "scheduled",
    historicalCoaches: [
      { coachNumber: "1", loadingPct: 20 },
      { coachNumber: "2", loadingPct: 84 },
    ],
  });
  const tMidnight = makeTrip({
    uid: "U4",
    serviceDate: "2026-12-21",
    depTimeHm: "00:05",
    scheduledDeparture: "2026-12-22T00:05:00.000Z",
    status: "cancelled",
  });

  const bars = buildCorridorTimeBars([tMidnight, tSameB, tEarly, tSameA]);
  assert.equal(bars.length, 3);
  assert.equal(bars[0].depTimeHm, "08:45");
  assert.equal(bars[0].maxCapacityPct, 48);
  assert.equal(bars[0].allCompleted, true);
  assert.equal(bars[0].hasLive, false);

  assert.equal(bars[1].depTimeHm, "09:10");
  assert.equal(bars[1].trips.length, 2);
  assert.equal(bars[1].maxCapacityPct, 84);
  assert.equal(bars[1].hasLive, true);
  assert.equal(bars[1].allCompleted, false);
  assert.equal(bars[1].allCancelled, false);
  assert.equal(bars[1].hasDelayed, true);

  assert.equal(bars[2].depDate, "2026-12-22");
  assert.equal(bars[2].depTimeHm, "00:05");
  assert.equal(bars[2].maxCapacityPct, null);
  assert.equal(bars[2].allCancelled, true);
});

test("findNowDividerIndex places divider accurately inside and outside window", () => {
  const bars = buildCorridorTimeBars([
    makeTrip({ uid: "U1", scheduledDeparture: "2026-12-21T09:00:00.000Z", depTimeHm: "09:00" }),
    makeTrip({ uid: "U2", scheduledDeparture: "2026-12-21T09:30:00.000Z", depTimeHm: "09:30" }),
    makeTrip({ uid: "U3", scheduledDeparture: "2026-12-21T10:00:00.000Z", depTimeHm: "10:00" }),
  ]);
  const wStart = Date.parse("2026-12-21T08:30:00.000Z");
  const wEnd = Date.parse("2026-12-21T10:30:00.000Z");

  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T08:00:00.000Z"), wStart, wEnd), null);
  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T11:00:00.000Z"), wStart, wEnd), null);
  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T08:45:00.000Z"), wStart, wEnd), 0);
  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T09:15:00.000Z"), wStart, wEnd), 1);
  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T09:30:00.000Z"), wStart, wEnd), 1);
  assert.equal(findNowDividerIndex(bars, Date.parse("2026-12-21T10:15:00.000Z"), wStart, wEnd), 3);
  assert.equal(findNowDividerIndex([], wStart, wStart, wEnd), null);
});

test("computeBarTickMask keeps selected label visible without colliding neighbors", () => {
  assert.deepEqual(computeBarTickMask(6, 2), [true, true, true, true, true, true]);
  const mask12 = computeBarTickMask(12, 5);
  assert.equal(mask12[0], true);
  assert.equal(mask12[11], true);
  assert.equal(mask12[5], true);
  assert.equal(mask12[4], false);
  assert.equal(mask12[6], false);
});

test("selectVisibleBlockTrips filters to clicked bar (including pinned) and splits centered blocks", () => {
  const pinnedTrip = makeTrip({
    uid: "PIN",
    depTimeHm: "09:15",
    scheduledDeparture: "2026-12-21T09:15:00.000Z",
  });
  const earlierTrip = makeTrip({
    uid: "EARLY",
    depTimeHm: "08:40",
    scheduledDeparture: "2026-12-21T08:40:00.000Z",
  });
  const upcomingTrip = makeTrip({
    uid: "NEXT",
    depTimeHm: "09:30",
    scheduledDeparture: "2026-12-21T09:30:00.000Z",
  });
  const allTrips = [earlierTrip, pinnedTrip, upcomingTrip];
  const regularTrips = [earlierTrip, upcomingTrip];
  const bars = buildCorridorTimeBars(allTrips);
  const pinnedBar = bars.find((b) => b.depTimeHm === "09:15")!;
  const targetMs = Date.parse("2026-12-21T09:10:00.000Z");

  // Bar selected -> includes pinned trip directly and hides pinned section
  const filtered = selectVisibleBlockTrips({
    allTrips,
    regularTrips,
    selectedBar: pinnedBar,
    blockAnchor: "center",
    targetMs,
  });
  assert.equal(filtered.isBarFiltered, true);
  assert.equal(filtered.showPinnedSection, false);
  assert.deepEqual(
    filtered.primaryTrips.map((t) => t.uid),
    ["PIN"],
  );
  assert.deepEqual(filtered.earlierTrips, []);

  // Centered block, no bar selected -> splits into upcoming & earlier
  const centered = selectVisibleBlockTrips({
    allTrips,
    regularTrips,
    selectedBar: null,
    blockAnchor: "center",
    targetMs,
  });
  assert.equal(centered.isBarFiltered, false);
  assert.equal(centered.showPinnedSection, true);
  assert.deepEqual(
    centered.primaryTrips.map((t) => t.uid),
    ["NEXT"],
  );
  assert.deepEqual(
    centered.earlierTrips.map((t) => t.uid),
    ["EARLY"],
  );

  // Before / after block -> strictly chronological primaryTrips
  const after = selectVisibleBlockTrips({
    allTrips,
    regularTrips,
    selectedBar: null,
    blockAnchor: "after",
    targetMs,
  });
  assert.deepEqual(
    after.primaryTrips.map((t) => t.uid),
    ["EARLY", "NEXT"],
  );
  assert.deepEqual(after.earlierTrips, []);
});

test("mergeSelectedBarIfMissing preserves an aged-out selected bar while preferring fresh live data", () => {
  const barEarly = buildCorridorTimeBars([
    makeTrip({
      uid: "U0",
      depTimeHm: "08:30",
      scheduledDeparture: "2026-12-21T08:30:00.000Z",
      status: "completed",
      completedWholeTrainPct: 72,
    }),
  ])[0];

  const barMidOld = buildCorridorTimeBars([
    makeTrip({
      uid: "U1",
      depTimeHm: "09:00",
      scheduledDeparture: "2026-12-21T09:00:00.000Z",
      status: "live",
      liveWholeTrainPct: 45,
    }),
  ])[0];

  const updatedBars = buildCorridorTimeBars([
    makeTrip({
      uid: "U1",
      depTimeHm: "09:00",
      scheduledDeparture: "2026-12-21T09:00:00.000Z",
      status: "live",
      liveWholeTrainPct: 68,
    }),
    makeTrip({
      uid: "U2",
      depTimeHm: "09:30",
      scheduledDeparture: "2026-12-21T09:30:00.000Z",
      status: "scheduled",
      historicalWholeTrainPct: 55,
    }),
  ]);

  // Selected bar still exists -> keeps fresh live data (68%, not stale 45%)
  const keptFresh = mergeSelectedBarIfMissing(updatedBars, barMidOld);
  assert.equal(keptFresh.length, 2);
  assert.equal(keptFresh[0].depTimeHm, "09:00");
  assert.equal(keptFresh[0].maxCapacityPct, 68);

  // Selected bar dropped off left edge of sliding window -> stays preserved in chronological order
  const preservedAgedOut = mergeSelectedBarIfMissing(updatedBars, barEarly);
  assert.deepEqual(
    preservedAgedOut.map((b) => b.depTimeHm),
    ["08:30", "09:00", "09:30"],
  );
  assert.equal(preservedAgedOut[0].maxCapacityPct, 72);

  // No selected bar -> returns bars as-is
  assert.deepEqual(
    mergeSelectedBarIfMissing(updatedBars, null).map((b) => b.depTimeHm),
    ["09:00", "09:30"],
  );
});

test("computeAnchoredScrollLeft compensates left-edge bar shifts without moving visible bars", () => {
  // Bars at 31px intervals: 08:30(0), 08:45(31), 09:00(62), 09:15(93), 09:30(124)
  const prevOffsets = new Map<string, number>([
    ["2026-12-21|08:30", 0],
    ["2026-12-21|08:45", 31],
    ["2026-12-21|09:00", 62],
    ["2026-12-21|09:15", 93],
    ["2026-12-21|09:30", 124],
  ]);

  // Same positions -> no scroll write needed
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 50,
      prevOffsets,
      nextOffsets: new Map(prevOffsets),
    }),
    null,
  );

  // 08:30 dropped off left edge, 09:45 appended on right -> remaining bars shift -31px
  const shiftedLeft = new Map<string, number>([
    ["2026-12-21|08:45", 0],
    ["2026-12-21|09:00", 31],
    ["2026-12-21|09:15", 62],
    ["2026-12-21|09:30", 93],
    ["2026-12-21|09:45", 124],
  ]);

  // Viewport scrolled to 50 -> anchor is 09:00 (62 -> 31, delta -31) -> scrollLeft becomes 19
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 50,
      prevOffsets,
      nextOffsets: shiftedLeft,
    }),
    19,
  );

  // Viewport scrolled at 0 -> clamps cleanly at 0
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 0,
      prevOffsets,
      nextOffsets: shiftedLeft,
    }),
    0,
  );

  // Viewport scrolled past last bar's offsetLeft -> falls back to rightmost shared bar
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 140,
      prevOffsets,
      nextOffsets: shiftedLeft,
    }),
    109,
  );

  // Bar inserted on left edge -> remaining bars shift +31px -> scrollLeft advances +31px
  const insertedLeft = new Map<string, number>([
    ["2026-12-21|08:15", 0],
    ["2026-12-21|08:30", 31],
    ["2026-12-21|08:45", 62],
    ["2026-12-21|09:00", 93],
    ["2026-12-21|09:15", 124],
    ["2026-12-21|09:30", 155],
  ]);
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 50,
      prevOffsets,
      nextOffsets: insertedLeft,
    }),
    81,
  );

  // Completely disjoint bars -> returns null
  assert.equal(
    computeAnchoredScrollLeft({
      prevScrollLeft: 50,
      prevOffsets,
      nextOffsets: new Map([["2026-12-21|12:00", 0]]),
    }),
    null,
  );
});
