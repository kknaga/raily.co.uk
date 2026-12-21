import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCorridorTimeBars,
  computeBarTickMask,
  findNowDividerIndex,
  getTripMaxCapacityPct,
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
