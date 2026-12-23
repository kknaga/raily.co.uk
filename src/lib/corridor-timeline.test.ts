import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCorridorTimeBars,
  buildCorridorTimeSlots,
  computeAnchoredScrollLeft,
  computeBarTickMask,
  computeTimeSlotTicks,
  computeVerticalTimelineLayout,
  findNowDividerIndex,
  findNowSlotRatio,
  formatCorridorDayPrefix,
  getTripLiveMaxCapacityPct,
  getTripMaxCapacityPct,
  getTripTypicalMaxCapacityPct,
  isTimeWithinWindow,
  mergeCorridorTrips,
  mergeSelectedBarIfMissing,
  patchCorridorTripsInPlace,
  resolveBarCarriageDisplay,
  resolveCorridorStep,
  resolveTripCarriageDisplay,
  selectVisibleBlockTrips,
  VERTICAL_COMFORT_BAR_PITCH_PX,
  VERTICAL_MIN_BAR_PITCH_PX,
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

test("resolveCorridorStep moves slot-by-slot within a block and fetches adjacent blocks at edges", () => {
  const bars = buildCorridorTimeBars([
    makeTrip({ uid: "U1", depTimeHm: "08:15", scheduledDeparture: "2026-12-21T08:15:00.000Z" }),
    makeTrip({ uid: "U2", depTimeHm: "08:30", scheduledDeparture: "2026-12-21T08:30:00.000Z" }),
    makeTrip({ uid: "U3", depTimeHm: "08:45", scheduledDeparture: "2026-12-21T08:45:00.000Z" }),
    makeTrip({ uid: "U4", depTimeHm: "08:50", scheduledDeparture: "2026-12-21T08:50:00.000Z" }),
  ]);
  const windowBounds = {
    windowStartMs: Date.parse("2026-12-21T08:00:00.000Z"),
    windowStartDate: "2026-12-21",
    windowStartHm: "08:00",
    windowEndDate: "2026-12-21",
    windowEndHm: "09:00",
  };

  // No selection, reference between bars (08:42:35)
  const betweenEarlier = resolveCorridorStep({
    direction: "earlier",
    bars,
    selectedBarKey: null,
    referenceMs: Date.parse("2026-12-21T08:42:35.000Z"),
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:42",
  });
  assert.equal(betweenEarlier.kind, "selectBar");
  assert.equal(betweenEarlier.bar.depTimeHm, "08:30");

  const betweenLater = resolveCorridorStep({
    direction: "later",
    bars,
    selectedBarKey: null,
    referenceMs: Date.parse("2026-12-21T08:42:35.000Z"),
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:42",
  });
  assert.equal(betweenLater.kind, "selectBar");
  assert.equal(betweenLater.bar.depTimeHm, "08:45");

  // No selection, reference on exact minute of a bar (08:30:20)
  const onMinEarlier = resolveCorridorStep({
    direction: "earlier",
    bars,
    selectedBarKey: null,
    referenceMs: Date.parse("2026-12-21T08:30:20.000Z"),
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:30",
  });
  assert.equal(onMinEarlier.kind, "selectBar");
  assert.equal(onMinEarlier.bar.depTimeHm, "08:15");

  const onMinLater = resolveCorridorStep({
    direction: "later",
    bars,
    selectedBarKey: null,
    referenceMs: Date.parse("2026-12-21T08:30:20.000Z"),
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:30",
  });
  assert.equal(onMinLater.kind, "selectBar");
  assert.equal(onMinLater.bar.depTimeHm, "08:45");

  // Selected bar steps inside block
  const selEarlier = resolveCorridorStep({
    direction: "earlier",
    bars,
    selectedBarKey: bars[2].key,
    referenceMs: null,
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:45",
  });
  assert.equal(selEarlier.kind, "selectBar");
  assert.equal(selEarlier.bar.depTimeHm, "08:30");

  const selLater = resolveCorridorStep({
    direction: "later",
    bars,
    selectedBarKey: bars[2].key,
    referenceMs: null,
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:45",
  });
  assert.equal(selLater.kind, "selectBar");
  assert.equal(selLater.bar.depTimeHm, "08:50");

  // Left edge fetches previous block anchored before windowStart
  const leftEdge = resolveCorridorStep({
    direction: "earlier",
    bars,
    selectedBarKey: bars[0].key,
    referenceMs: null,
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:15",
  });
  assert.deepEqual(leftEdge, {
    kind: "fetchBlock",
    date: "2026-12-21",
    atTime: "08:00",
    anchor: "before",
    autoSelectBar: "last",
  });

  // Aged-out fallback bar before windowStartMs anchors before the fallback bar
  const agedOutFallback = buildCorridorTimeBars([
    makeTrip({ uid: "U0", depTimeHm: "07:45", scheduledDeparture: "2026-12-21T07:45:00.000Z" }),
  ])[0];
  const merged = mergeSelectedBarIfMissing(bars, agedOutFallback);
  const agedLeftEdge = resolveCorridorStep({
    direction: "earlier",
    bars: merged,
    selectedBarKey: agedOutFallback.key,
    referenceMs: null,
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "07:45",
  });
  assert.deepEqual(agedLeftEdge, {
    kind: "fetchBlock",
    date: "2026-12-21",
    atTime: "07:45",
    anchor: "before",
    autoSelectBar: "last",
  });

  // Right edge fetches next block anchored after windowEnd
  const rightEdge = resolveCorridorStep({
    direction: "later",
    bars,
    selectedBarKey: bars[bars.length - 1].key,
    referenceMs: null,
    ...windowBounds,
    selectedDate: "2026-12-21",
    selectedTime: "08:50",
  });
  assert.deepEqual(rightEdge, {
    kind: "fetchBlock",
    date: "2026-12-21",
    atTime: "09:00",
    anchor: "after",
    autoSelectBar: "first",
  });

  // Right edge without windowEnd rolls minute (+1m) across midnight
  const lateBars = buildCorridorTimeBars([
    makeTrip({ uid: "UM", serviceDate: "2026-12-21", depTimeHm: "23:59", scheduledDeparture: "2026-12-21T23:59:00.000Z" }),
  ]);
  const midnightEdge = resolveCorridorStep({
    direction: "later",
    bars: lateBars,
    selectedBarKey: lateBars[0].key,
    referenceMs: null,
    selectedDate: "2026-12-21",
    selectedTime: "23:59",
  });
  assert.deepEqual(midnightEdge, {
    kind: "fetchBlock",
    date: "2026-12-22",
    atTime: "00:00",
    anchor: "after",
    autoSelectBar: "first",
  });

  // Empty bars fall back to fetchBlock in both directions
  assert.deepEqual(
    resolveCorridorStep({
      direction: "earlier",
      bars: [],
      selectedBarKey: null,
      referenceMs: null,
      ...windowBounds,
      selectedDate: "2026-12-21",
      selectedTime: "08:30",
    }),
    {
      kind: "fetchBlock",
      date: "2026-12-21",
      atTime: "08:00",
      anchor: "before",
      autoSelectBar: "last",
    },
  );
  assert.deepEqual(
    resolveCorridorStep({
      direction: "later",
      bars: [],
      selectedBarKey: null,
      referenceMs: null,
      ...windowBounds,
      selectedDate: "2026-12-21",
      selectedTime: "08:30",
    }),
    {
      kind: "fetchBlock",
      date: "2026-12-21",
      atTime: "09:00",
      anchor: "after",
      autoSelectBar: "first",
    },
  );
});

test("buildCorridorTimeSlots expands onto a linear 1-minute grid with empty slots for gaps", () => {
  const barBusy = buildCorridorTimeBars([
    makeTrip({
      uid: "U1",
      depTimeHm: "09:10",
      scheduledDeparture: "2026-12-21T09:10:00.000Z",
      status: "live",
      liveWholeTrainPct: 88,
    }),
  ])[0];
  const barLater = buildCorridorTimeBars([
    makeTrip({
      uid: "U2",
      depTimeHm: "09:25",
      scheduledDeparture: "2026-12-21T09:25:00.000Z",
      status: "scheduled",
      historicalWholeTrainPct: 45,
    }),
  ])[0];

  const wStart = Date.parse("2026-12-21T09:00:00.000Z");
  const wEnd = Date.parse("2026-12-21T09:30:00.000Z");
  const slots = buildCorridorTimeSlots([barBusy, barLater], wStart, wEnd);

  // 30-minute window [09:00, 09:30) => 30 slots (09:00..09:29)
  assert.equal(slots.length, 30);
  assert.equal(slots[0].depTimeHm, "09:00");
  assert.equal(slots[29].depTimeHm, "09:29");

  // 10 empty slots before the 09:10 train (09:00..09:09)
  for (let i = 0; i < 10; i++) {
    assert.equal(slots[i].bar, null);
    assert.equal(slots[i].key, `empty:${slots[i].slotMs}`);
  }
  assert.equal(slots[10].bar?.key, barBusy.key);
  assert.equal(slots[10].depTimeHm, "09:10");

  // 14 empty slots between 09:10 and 09:25 (15-minute slot spacing)
  const emptyBetween = slots.slice(11, 25);
  assert.equal(emptyBetween.length, 14);
  assert.ok(emptyBetween.every((s) => s.bar === null));
  assert.equal(slots[25].bar?.key, barLater.key);

  // Non-zero seconds in window bounds floor cleanly to inclusive minute slots
  const secsSlots = buildCorridorTimeSlots(
    [barBusy],
    Date.parse("2026-12-21T09:00:30.000Z"),
    Date.parse("2026-12-21T09:30:15.000Z"),
  );
  assert.equal(secsSlots.length, 31); // 09:00..09:30 inclusive because (09:30:15 - 1ms) is in minute 09:30
  assert.equal(secsSlots[0].depTimeHm, "09:00");
  assert.equal(secsSlots[30].depTimeHm, "09:30");

  // Aged-out fallback bar outside window expands range to include it
  const agedBar = buildCorridorTimeBars([
    makeTrip({
      uid: "U0",
      depTimeHm: "08:55",
      scheduledDeparture: "2026-12-21T08:55:00.000Z",
    }),
  ])[0];
  const expanded = buildCorridorTimeSlots([agedBar, barBusy], wStart, wEnd);
  assert.equal(expanded.length, 35); // 08:55..09:29
  assert.equal(expanded[0].depTimeHm, "08:55");
  assert.equal(expanded[0].bar?.key, agedBar.key);
  assert.equal(expanded[15].bar?.key, barBusy.key);

  // Fallback without window bounds spans min..max bar minutes
  const noWindow = buildCorridorTimeSlots([barBusy, barLater]);
  assert.equal(noWindow.length, 16); // 09:10..09:25 inclusive
  assert.equal(noWindow[0].bar?.key, barBusy.key);
  assert.equal(noWindow[15].bar?.key, barLater.key);

  // Caps at 1440 slots (24h) for oversized ranges
  const capped = buildCorridorTimeSlots(
    [],
    Date.parse("2026-12-21T00:00:00.000Z"),
    Date.parse("2026-12-22T12:00:00.000Z"),
  );
  assert.equal(capped.length, 1440);
  assert.equal(capped[0].depTimeHm, "00:00");
  assert.equal(capped[1439].depTimeHm, "23:59");
});

test("findNowSlotRatio maps nowMs linearly inside the slot axis", () => {
  const wStart = Date.parse("2026-12-21T09:00:00.000Z");
  const wEnd = Date.parse("2026-12-21T10:00:00.000Z");
  const slots = buildCorridorTimeSlots([], wStart, wEnd);

  assert.equal(findNowSlotRatio([], wStart, wStart, wEnd), null);
  assert.equal(findNowSlotRatio(slots, wStart - 1000, wStart, wEnd), null);
  assert.equal(findNowSlotRatio(slots, wEnd + 1000, wStart, wEnd), null);
  assert.equal(findNowSlotRatio(slots, wStart, wStart, wEnd), 0);
  assert.equal(findNowSlotRatio(slots, wStart + 30 * 60_000, wStart, wEnd), 0.5);
  assert.equal(findNowSlotRatio(slots, wEnd, wStart, wEnd), 1);
});

test("computeTimeSlotTicks picks clock-aligned intervals and keeps selected slot clear", () => {
  const makeWindowSlots = (durationMin: number) =>
    buildCorridorTimeSlots(
      [],
      Date.parse("2026-12-21T09:00:00.000Z"),
      Date.parse("2026-12-21T09:00:00.000Z") + durationMin * 60_000,
    );

  // 30m window -> 5-min ticks
  const ticks30 = computeTimeSlotTicks(makeWindowSlots(30), null);
  assert.deepEqual(
    ticks30.map((t) => t.label),
    ["09:00", "09:05", "09:10", "09:15", "09:20", "09:25"],
  );

  // 60m window -> 10-min ticks
  const ticks60 = computeTimeSlotTicks(makeWindowSlots(60), null);
  assert.deepEqual(
    ticks60.map((t) => t.label),
    ["09:00", "09:10", "09:20", "09:30", "09:40", "09:50"],
  );

  // 120m window -> 15-min ticks
  const ticks120 = computeTimeSlotTicks(makeWindowSlots(120), null);
  assert.deepEqual(
    ticks120.map((t) => t.label),
    ["09:00", "09:15", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45"],
  );

  // 240m window -> 30-min ticks
  const ticks240 = computeTimeSlotTicks(makeWindowSlots(240), null);
  assert.deepEqual(
    ticks240.map((t) => t.label),
    ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30"],
  );

  // Selected slot suppresses nearby ticks (minGapSlots = max(4, ceil(5*0.65)) = 4 for 30m window)
  const ticksSelected30 = computeTimeSlotTicks(makeWindowSlots(30), 12); // 09:12
  assert.deepEqual(
    ticksSelected30.map((t) => ({ label: t.label, isSelected: t.isSelected })),
    [
      { label: "09:00", isSelected: false },
      { label: "09:05", isSelected: false },
      { label: "09:12", isSelected: true },
      { label: "09:20", isSelected: false },
      { label: "09:25", isSelected: false },
    ],
  );

  // 120m window (minGapSlots = max(8, ceil(15*0.65)) = 10) suppresses 09:30 and 09:45 around 09:37
  const ticksSelected120 = computeTimeSlotTicks(makeWindowSlots(120), 37); // 09:37
  assert.deepEqual(
    ticksSelected120.map((t) => ({ label: t.label, isSelected: t.isSelected })),
    [
      { label: "09:00", isSelected: false },
      { label: "09:15", isSelected: false },
      { label: "09:37", isSelected: true },
      { label: "10:00", isSelected: false },
      { label: "10:15", isSelected: false },
      { label: "10:30", isSelected: false },
      { label: "10:45", isSelected: false },
    ],
  );
});

test("formatCorridorDayPrefix formats today, tomorrow, and other dates cleanly", () => {
  assert.equal(formatCorridorDayPrefix("", "2026-12-23"), "");
  assert.equal(formatCorridorDayPrefix("2026-12-23", "2026-12-23"), "");
  assert.equal(formatCorridorDayPrefix("2026-12-24", "2026-12-23"), "Tmrw ");
  assert.equal(formatCorridorDayPrefix("2026-12-25", "2026-12-23"), "12-25 ");
});

test("mergeCorridorTrips prefers baseTrips, preserves cross-midnight same-UID trips, filters by minDepMs, and sorts chronologically", () => {
  const baseEarlier = makeTrip({
    uid: "U1",
    rid: "R-23-U1",
    serviceDate: "2026-12-23",
    depTimeHm: "23:40",
    scheduledDeparture: "2026-12-23T23:40:00.000Z",
    status: "live",
    liveWholeTrainPct: 62,
  });
  const baseOverlapFresh = makeTrip({
    uid: "U2",
    rid: "R-23-U2",
    serviceDate: "2026-12-23",
    depTimeHm: "23:55",
    scheduledDeparture: "2026-12-23T23:55:00.000Z",
    status: "live",
    liveWholeTrainPct: 71,
  });
  const extraAgedOut = makeTrip({
    uid: "U0",
    rid: "R-23-U0",
    serviceDate: "2026-12-23",
    depTimeHm: "22:30",
    scheduledDeparture: "2026-12-23T22:30:00.000Z",
  });
  const extraOverlapStale = makeTrip({
    uid: "U2",
    rid: "R-23-U2",
    serviceDate: "2026-12-23",
    depTimeHm: "23:55",
    scheduledDeparture: "2026-12-23T23:55:00.000Z",
    status: "scheduled",
    historicalWholeTrainPct: 30,
  });
  const extraCrossMidnightSameUid = makeTrip({
    uid: "U1",
    rid: "R-24-U1",
    serviceDate: "2026-12-24",
    depTimeHm: "23:40",
    scheduledDeparture: "2026-12-24T23:40:00.000Z",
    status: "scheduled",
  });
  const extraNextDayNoRidSameKey = makeTrip({
    uid: "U3",
    rid: null,
    tripKey: "t:PAD:RDG:00:15:U3",
    serviceDate: "2026-12-24",
    depTimeHm: "00:15",
    scheduledDeparture: "2026-12-24T00:15:00.000Z",
  });
  const baseNoRid = makeTrip({
    uid: "U3",
    rid: null,
    tripKey: "t:PAD:RDG:00:15:U3",
    serviceDate: "2026-12-23",
    depTimeHm: "00:15",
    scheduledDeparture: "2026-12-23T00:15:00.000Z",
  });

  // Empty extraTrips returns shallow copy as-is
  assert.deepEqual(
    mergeCorridorTrips([baseOverlapFresh, baseEarlier], []).map((t) => t.uid),
    ["U2", "U1"],
  );

  const merged = mergeCorridorTrips(
    [baseOverlapFresh, baseEarlier, baseNoRid],
    [
      extraCrossMidnightSameUid,
      extraOverlapStale,
      extraAgedOut,
      extraNextDayNoRidSameKey,
    ],
    Date.parse("2026-12-23T23:00:00.000Z"),
  );

  assert.deepEqual(
    merged.map((t) => `${t.serviceDate}|${t.depTimeHm}|${t.uid}`),
    [
      "2026-12-23|00:15|U3",
      "2026-12-23|23:40|U1",
      "2026-12-23|23:55|U2",
      "2026-12-24|00:15|U3",
      "2026-12-24|23:40|U1",
    ],
  );
  // Base live reading wins over stale extra snapshot
  const overlap = merged.find((t) => t.rid === "R-23-U2");
  assert.equal(overlap?.liveWholeTrainPct, 71);
  assert.equal(overlap?.historicalWholeTrainPct, undefined);

  // Aged-out extra trip before minDepMs is excluded
  assert.equal(merged.some((t) => t.rid === "R-23-U0"), false);
});

test("getTripLiveMaxCapacityPct and getTripTypicalMaxCapacityPct compute live and baseline capacities independently", () => {
  // Live with both live and historical coaches (and out-of-range clamping)
  const liveWithHist = makeTrip({
    status: "live",
    liveCoaches: [
      { coachNumber: "1", loadingPct: 24 },
      { coachNumber: "2", loadingPct: 108 },
    ],
    liveWholeTrainPct: 50,
    historicalCoaches: [
      { coachNumber: "1", loadingPct: 31 },
      { coachNumber: "2", loadingPct: 74 },
    ],
    historicalWholeTrainPct: 40,
  });
  assert.equal(getTripLiveMaxCapacityPct(liveWithHist), 100);
  assert.equal(getTripTypicalMaxCapacityPct(liveWithHist), 74);

  // Live with empty coaches falls back to whole-train pct for both live and typical
  const liveWhole = makeTrip({
    status: "live",
    liveCoaches: [],
    liveWholeTrainPct: 37,
    historicalCoaches: [],
    historicalWholeTrainPct: 62,
  });
  assert.equal(getTripLiveMaxCapacityPct(liveWhole), 37);
  assert.equal(getTripTypicalMaxCapacityPct(liveWhole), 62);

  // Live without historical data
  const liveNoHist = makeTrip({
    status: "live",
    liveCoaches: [{ coachNumber: "1", loadingPct: 53 }],
  });
  assert.equal(getTripLiveMaxCapacityPct(liveNoHist), 53);
  assert.equal(getTripTypicalMaxCapacityPct(liveNoHist), null);

  // Scheduled and running have no live max capacity, only typical
  const scheduled = makeTrip({
    status: "scheduled",
    liveCoaches: [{ coachNumber: "1", loadingPct: 90 }],
    historicalCoaches: [
      { coachNumber: "1", loadingPct: 12 },
      { coachNumber: "2", loadingPct: 66 },
    ],
  });
  assert.equal(getTripLiveMaxCapacityPct(scheduled), null);
  assert.equal(getTripTypicalMaxCapacityPct(scheduled), 66);

  const running = makeTrip({
    status: "running",
    historicalWholeTrainPct: 48,
  });
  assert.equal(getTripLiveMaxCapacityPct(running), null);
  assert.equal(getTripTypicalMaxCapacityPct(running), 48);

  // Completed returns null for live; returns typical only if historical present
  const completed = makeTrip({
    status: "completed",
    completedCoaches: [{ coachNumber: "1", loadingPct: 70 }],
    historicalWholeTrainPct: 55,
  });
  assert.equal(getTripLiveMaxCapacityPct(completed), null);
  assert.equal(getTripTypicalMaxCapacityPct(completed), 55);
  assert.equal(getTripMaxCapacityPct(completed), 70);

  // Cancelled and not_running return null for both
  const cancelled = makeTrip({
    status: "cancelled",
    liveCoaches: [{ coachNumber: "1", loadingPct: 99 }],
    historicalCoaches: [{ coachNumber: "1", loadingPct: 80 }],
  });
  assert.equal(getTripLiveMaxCapacityPct(cancelled), null);
  assert.equal(getTripTypicalMaxCapacityPct(cancelled), null);

  const notRunning = makeTrip({
    status: "not_running",
    liveWholeTrainPct: 40,
    historicalWholeTrainPct: 60,
  });
  assert.equal(getTripLiveMaxCapacityPct(notRunning), null);
  assert.equal(getTripTypicalMaxCapacityPct(notRunning), null);
});

test("buildCorridorTimeBars aggregates liveMaxCapacityPct and typicalMaxCapacityPct separately", () => {
  const liveBelowTypical = makeTrip({
    uid: "L1",
    depTimeHm: "09:00",
    scheduledDeparture: "2026-12-21T09:00:00.000Z",
    status: "live",
    liveCoaches: [{ coachNumber: "1", loadingPct: 42 }],
    historicalCoaches: [{ coachNumber: "1", loadingPct: 78 }],
  });

  const liveAboveTypical = makeTrip({
    uid: "L2",
    depTimeHm: "09:05",
    scheduledDeparture: "2026-12-21T09:05:00.000Z",
    status: "live",
    liveCoaches: [{ coachNumber: "1", loadingPct: 88 }],
    historicalCoaches: [{ coachNumber: "1", loadingPct: 64 }],
  });

  const liveNoTypical = makeTrip({
    uid: "L3",
    depTimeHm: "09:10",
    scheduledDeparture: "2026-12-21T09:10:00.000Z",
    status: "live",
    liveWholeTrainPct: 51,
  });

  const mixedLive = makeTrip({
    uid: "M1",
    depTimeHm: "09:15",
    scheduledDeparture: "2026-12-21T09:15:00.000Z",
    status: "live",
    liveCoaches: [{ coachNumber: "1", loadingPct: 58 }],
    historicalCoaches: [{ coachNumber: "1", loadingPct: 60 }],
  });
  const mixedScheduled = makeTrip({
    uid: "M2",
    depTimeHm: "09:15",
    scheduledDeparture: "2026-12-21T09:15:00.000Z",
    status: "scheduled",
    historicalCoaches: [{ coachNumber: "1", loadingPct: 84 }],
  });

  const scheduledOnly = makeTrip({
    uid: "S1",
    depTimeHm: "09:20",
    scheduledDeparture: "2026-12-21T09:20:00.000Z",
    status: "scheduled",
    historicalWholeTrainPct: 49,
  });

  const completedOnly = makeTrip({
    uid: "C1",
    depTimeHm: "09:25",
    scheduledDeparture: "2026-12-21T09:25:00.000Z",
    status: "completed",
    completedWholeTrainPct: 67,
  });

  const cancelledOnly = makeTrip({
    uid: "X1",
    depTimeHm: "09:30",
    scheduledDeparture: "2026-12-21T09:30:00.000Z",
    status: "cancelled",
    historicalWholeTrainPct: 90,
  });

  const bars = buildCorridorTimeBars([
    liveBelowTypical,
    liveAboveTypical,
    liveNoTypical,
    mixedLive,
    mixedScheduled,
    scheduledOnly,
    completedOnly,
    cancelledOnly,
  ]);

  assert.equal(bars.length, 7);

  // Live < typical
  assert.equal(bars[0].liveMaxCapacityPct, 42);
  assert.equal(bars[0].typicalMaxCapacityPct, 78);
  assert.equal(bars[0].maxCapacityPct, 42);
  assert.equal(bars[0].hasLive, true);

  // Live > typical
  assert.equal(bars[1].liveMaxCapacityPct, 88);
  assert.equal(bars[1].typicalMaxCapacityPct, 64);
  assert.equal(bars[1].maxCapacityPct, 88);

  // Live without historical baseline
  assert.equal(bars[2].liveMaxCapacityPct, 51);
  assert.equal(bars[2].typicalMaxCapacityPct, null);
  assert.equal(bars[2].maxCapacityPct, 51);

  // Mixed same-minute live + scheduled takes max live and max typical separately
  assert.equal(bars[3].liveMaxCapacityPct, 58);
  assert.equal(bars[3].typicalMaxCapacityPct, 84);
  assert.equal(bars[3].maxCapacityPct, 84);
  assert.equal(bars[3].hasLive, true);

  // Non-live bars leave liveMaxCapacityPct null
  assert.equal(bars[4].liveMaxCapacityPct, null);
  assert.equal(bars[4].typicalMaxCapacityPct, 49);
  assert.equal(bars[4].maxCapacityPct, 49);

  assert.equal(bars[5].liveMaxCapacityPct, null);
  assert.equal(bars[5].typicalMaxCapacityPct, null);
  assert.equal(bars[5].maxCapacityPct, 67);

  assert.equal(bars[6].liveMaxCapacityPct, null);
  assert.equal(bars[6].typicalMaxCapacityPct, null);
  assert.equal(bars[6].maxCapacityPct, null);
});

test("resolveTripCarriageDisplay resolves all crowding sources and clamps coach loadings", () => {
  // Live per-carriage preserves order, filters non-finite, and clamps 0..100
  const liveCoaches = resolveTripCarriageDisplay(
    makeTrip({
      status: "live",
      carriageCount: 8,
      liveCoaches: [
        { coachNumber: "A", loadingPct: -5 },
        { coachNumber: "B", loadingPct: 48 },
        { coachNumber: "C", loadingPct: Number.NaN },
        { coachNumber: "D", loadingPct: 108 },
      ],
      historicalCoaches: [{ coachNumber: "1", loadingPct: 60 }],
    }),
  );
  assert.deepEqual(liveCoaches, {
    source: "live",
    kind: "coaches",
    coaches: [
      { coachNumber: "A", loadingPct: 0 },
      { coachNumber: "B", loadingPct: 48 },
      { coachNumber: "D", loadingPct: 100 },
    ],
    wholeTrainPct: null,
    minPct: 0,
    maxPct: 100,
    carriageCount: 3,
  });

  // Live whole-train fallback when liveCoaches is empty
  assert.deepEqual(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "live",
        carriageCount: 6,
        liveCoaches: [],
        liveWholeTrainPct: 72.6,
        historicalCoaches: [{ coachNumber: "1", loadingPct: 40 }],
      }),
    ),
    {
      source: "live",
      kind: "whole_train",
      coaches: [],
      wholeTrainPct: 73,
      minPct: 73,
      maxPct: 73,
      carriageCount: 6,
    },
  );

  // Live without live readings falls back to historical coaches/whole-train as typical
  assert.deepEqual(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "live",
        liveCoaches: [],
        liveWholeTrainPct: null,
        historicalCoaches: [
          { coachNumber: "1", loadingPct: 33 },
          { coachNumber: "2", loadingPct: 81 },
        ],
      }),
    ),
    {
      source: "typical",
      kind: "coaches",
      coaches: [
        { coachNumber: "1", loadingPct: 33 },
        { coachNumber: "2", loadingPct: 81 },
      ],
      wholeTrainPct: null,
      minPct: 33,
      maxPct: 81,
      carriageCount: 2,
    },
  );

  // Completed per-carriage and whole-train
  assert.equal(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "completed",
        completedCoaches: [
          { coachNumber: "1", loadingPct: 22 },
          { coachNumber: "2", loadingPct: 65 },
        ],
      }),
    ).source,
    "completed",
  );
  assert.deepEqual(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "completed",
        carriageCount: 4,
        completedWholeTrainPct: 58,
      }),
    ),
    {
      source: "completed",
      kind: "whole_train",
      coaches: [],
      wholeTrainPct: 58,
      minPct: 58,
      maxPct: 58,
      carriageCount: 4,
    },
  );

  // Scheduled/running historical per-carriage and whole-train
  assert.equal(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "scheduled",
        historicalCoaches: [{ coachNumber: "1", loadingPct: 44 }],
      }),
    ).source,
    "typical",
  );
  assert.equal(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "running",
        historicalWholeTrainPct: 52,
      }),
    ).kind,
    "whole_train",
  );

  // Cancelled, not_running, and empty keep carriageCount
  assert.deepEqual(
    resolveTripCarriageDisplay(
      makeTrip({
        status: "cancelled",
        carriageCount: 5,
        liveCoaches: [{ coachNumber: "1", loadingPct: 90 }],
      }),
    ),
    {
      source: "cancelled",
      kind: "cancelled",
      coaches: [],
      wholeTrainPct: null,
      minPct: null,
      maxPct: null,
      carriageCount: 5,
    },
  );
  assert.equal(
    resolveTripCarriageDisplay(
      makeTrip({ status: "not_running", carriageCount: 8 }),
    ).kind,
    "cancelled",
  );
  assert.deepEqual(
    resolveTripCarriageDisplay(
      makeTrip({ status: "scheduled", carriageCount: 8 }),
    ),
    {
      source: "none",
      kind: "none",
      coaches: [],
      wholeTrainPct: null,
      minPct: null,
      maxPct: null,
      carriageCount: 8,
    },
  );
});

test("resolveBarCarriageDisplay prioritizes live coaches, live whole-train, coaches, whole-train, none, cancelled", () => {
  const cancelled = makeTrip({ uid: "C", status: "cancelled" });
  const none = makeTrip({ uid: "N", status: "scheduled", carriageCount: 5 });
  const histWhole = makeTrip({
    uid: "HW",
    status: "scheduled",
    historicalWholeTrainPct: 95,
  });
  const histCoachesLow = makeTrip({
    uid: "HCL",
    status: "scheduled",
    historicalCoaches: [{ coachNumber: "1", loadingPct: 40 }],
  });
  const histCoachesHigh = makeTrip({
    uid: "HCH",
    status: "scheduled",
    historicalCoaches: [
      { coachNumber: "1", loadingPct: 30 },
      { coachNumber: "2", loadingPct: 75 },
    ],
  });
  const liveWhole = makeTrip({
    uid: "LW",
    status: "live",
    liveWholeTrainPct: 50,
  });
  const liveCoaches = makeTrip({
    uid: "LC",
    status: "live",
    liveCoaches: [
      { coachNumber: "1", loadingPct: 20 },
      { coachNumber: "2", loadingPct: 55 },
    ],
  });

  // Live coaches beats everything else
  assert.equal(
    resolveBarCarriageDisplay([
      cancelled,
      none,
      histWhole,
      histCoachesHigh,
      liveWhole,
      liveCoaches,
    ]).source,
    "live",
  );
  assert.equal(
    resolveBarCarriageDisplay([histCoachesHigh, liveWhole, liveCoaches]).kind,
    "coaches",
  );

  // Live whole-train beats typical coaches
  assert.deepEqual(
    resolveBarCarriageDisplay([histCoachesHigh, liveWhole]).kind,
    "whole_train",
  );

  // Typical coaches beats typical whole-train; higher maxPct breaks ties
  const pickedHist = resolveBarCarriageDisplay([
    histWhole,
    histCoachesLow,
    histCoachesHigh,
  ]);
  assert.equal(pickedHist.kind, "coaches");
  assert.equal(pickedHist.maxPct, 75);

  // Non-cancelled none beats cancelled
  assert.equal(resolveBarCarriageDisplay([cancelled, none]).kind, "none");
  assert.equal(resolveBarCarriageDisplay([cancelled]).kind, "cancelled");
  assert.equal(resolveBarCarriageDisplay([]).kind, "none");

  // buildCorridorTimeBars recomputes carriageDisplay across all trips in same minute
  const bars = buildCorridorTimeBars([
    { ...histCoachesHigh, depTimeHm: "09:10", scheduledDeparture: "2026-12-21T09:10:00.000Z" },
    { ...liveCoaches, depTimeHm: "09:10", scheduledDeparture: "2026-12-21T09:10:00.000Z" },
  ]);
  assert.equal(bars.length, 1);
  assert.equal(bars[0].carriageDisplay.source, "live");
  assert.equal(bars[0].carriageDisplay.maxPct, 55);
});

test("computeVerticalTimelineLayout preserves linear time proportions, avoids collisions, and handles ticks and nowYPx", () => {
  // 1. Exact linear proportionality when bars do not collide
  const wStart = Date.parse("2026-12-21T09:00:00.000Z");
  const wEnd = Date.parse("2026-12-21T10:00:00.000Z");
  const spacedBars = buildCorridorTimeBars([
    makeTrip({ uid: "A", depTimeHm: "09:00", scheduledDeparture: "2026-12-21T09:00:00.000Z" }),
    makeTrip({ uid: "B", depTimeHm: "09:15", scheduledDeparture: "2026-12-21T09:15:00.000Z" }),
    makeTrip({ uid: "C", depTimeHm: "09:45", scheduledDeparture: "2026-12-21T09:45:00.000Z" }),
  ]);
  const spacedSlots = buildCorridorTimeSlots(spacedBars, wStart, wEnd);
  const spacedLayout = computeVerticalTimelineLayout({
    slots: spacedSlots,
    selectedBarKey: spacedBars[1].key,
    nowSlotRatio: 0.5,
    referenceSlotRatio: 0.25,
  });

  assert.equal(spacedLayout.rows.length, 3);
  for (const row of spacedLayout.rows) {
    assert.equal(row.yPx, row.idealYPx);
  }
  const gap15 = spacedLayout.rows[1].yPx - spacedLayout.rows[0].yPx;
  const gap30 = spacedLayout.rows[2].yPx - spacedLayout.rows[1].yPx;
  assert.ok(Math.abs(gap30 / gap15 - 2) < 1e-9);
  assert.equal(
    spacedLayout.nowYPx,
    spacedLayout.padTopPx + 0.5 * spacedLayout.plotHeightPx,
  );
  assert.equal(
    spacedLayout.referenceYPx,
    spacedLayout.padTopPx + 0.25 * spacedLayout.plotHeightPx,
  );

  // Selected tick is always present and suppresses ticks within 16px
  // Regular ticks within 14px of nowYPx are also suppressed so "Now" fits cleanly
  const selTick = spacedLayout.ticks.find((t) => t.isSelected);
  assert.ok(selTick);
  assert.equal(selTick.label, "09:15");
  for (const t of spacedLayout.ticks) {
    if (!t.isSelected) {
      assert.ok(Math.abs(t.yPx - selTick.yPx) >= 16);
      assert.ok(Math.abs(t.yPx - spacedLayout.nowYPx!) >= 14);
    }
  }

  // 2. Dense 1-minute-apart trains in a 30m window never overlap (visual or hit targets)
  const denseStart = Date.parse("2026-12-21T08:00:00.000Z");
  const denseEnd = Date.parse("2026-12-21T08:30:00.000Z");
  const denseTrips = Array.from({ length: 12 }, (_, idx) => {
    const mm = String(idx).padStart(2, "0");
    return makeTrip({
      uid: `D${idx}`,
      depTimeHm: `08:${mm}`,
      scheduledDeparture: `2026-12-21T08:${mm}:00.000Z`,
    });
  });
  const denseBars = buildCorridorTimeBars(denseTrips);
  const denseSlots = buildCorridorTimeSlots(denseBars, denseStart, denseEnd);
  const denseLayout = computeVerticalTimelineLayout({
    slots: denseSlots,
    selectedBarKey: null,
    nowSlotRatio: null,
    referenceSlotRatio: null,
  });
  const denseMaxY = denseLayout.padTopPx + denseLayout.plotHeightPx;
  for (let i = 0; i < denseLayout.rows.length; i++) {
    const row = denseLayout.rows[i];
    assert.ok(row.yPx >= denseLayout.padTopPx - 1e-9);
    assert.ok(row.yPx <= denseMaxY + 1e-9);
    if (i > 0) {
      const prev = denseLayout.rows[i - 1];
      assert.ok(row.yPx - prev.yPx >= VERTICAL_MIN_BAR_PITCH_PX - 1e-9);
      assert.ok(prev.hitTopPx + prev.hitHeightPx <= row.hitTopPx + 1e-9);
    }
  }

  // 3. Sparse 240m/360m window with clustered 1-minute-apart trains separates cleanly
  const sparseStart = Date.parse("2026-12-21T06:00:00.000Z");
  const sparseEnd = Date.parse("2026-12-21T12:00:00.000Z");
  const clusterTrips = [
    makeTrip({ uid: "K1", depTimeHm: "06:00", scheduledDeparture: "2026-12-21T06:00:00.000Z" }),
    makeTrip({ uid: "K2", depTimeHm: "06:01", scheduledDeparture: "2026-12-21T06:01:00.000Z" }),
    makeTrip({ uid: "K3", depTimeHm: "06:02", scheduledDeparture: "2026-12-21T06:02:00.000Z" }),
    makeTrip({ uid: "K4", depTimeHm: "11:58", scheduledDeparture: "2026-12-21T11:58:00.000Z" }),
    makeTrip({ uid: "K5", depTimeHm: "11:59", scheduledDeparture: "2026-12-21T11:59:00.000Z" }),
  ];
  const sparseBars = buildCorridorTimeBars(clusterTrips);
  const sparseSlots = buildCorridorTimeSlots(sparseBars, sparseStart, sparseEnd);
  const sparseLayout = computeVerticalTimelineLayout({
    slots: sparseSlots,
    selectedBarKey: null,
    nowSlotRatio: null,
    referenceSlotRatio: null,
  });
  const sparseMaxY = sparseLayout.padTopPx + sparseLayout.plotHeightPx;
  for (let i = 0; i < sparseLayout.rows.length; i++) {
    const row = sparseLayout.rows[i];
    assert.ok(row.yPx >= sparseLayout.padTopPx - 1e-9);
    assert.ok(row.yPx <= sparseMaxY + 1e-9);
    if (i > 0) {
      const prev = sparseLayout.rows[i - 1];
      assert.ok(row.yPx - prev.yPx >= VERTICAL_MIN_BAR_PITCH_PX - 1e-9);
      assert.ok(prev.hitTopPx + prev.hitHeightPx <= row.hitTopPx + 1e-9);
    }
  }
  // Empty slots list yields safe empty layout
  const emptyLayout = computeVerticalTimelineLayout({
    slots: [],
    selectedBarKey: null,
    nowSlotRatio: null,
    referenceSlotRatio: null,
  });
  assert.deepEqual(emptyLayout.rows, []);
  assert.deepEqual(emptyLayout.ticks, []);
});

test("patchCorridorTripsInPlace updates matches, preserves older viewed trips, and only inserts strictly in-window trips", () => {
  const viewedEarly = makeTrip({
    uid: "E1",
    rid: "R-E1",
    depTimeHm: "17:00",
    scheduledDeparture: "2026-12-23T17:00:00.000Z",
    status: "live",
    liveWholeTrainPct: 60,
  });
  const viewedMid = makeTrip({
    uid: "M1",
    rid: "R-M1",
    depTimeHm: "17:15",
    scheduledDeparture: "2026-12-23T17:15:00.000Z",
    status: "scheduled",
  });
  const viewedNoRid = makeTrip({
    uid: "N1",
    rid: null,
    depTimeHm: "17:20",
    scheduledDeparture: "2026-12-23T17:20:00.000Z",
    status: "scheduled",
  });

  const liveMidUpdated = makeTrip({
    uid: "M1",
    rid: "R-M1",
    depTimeHm: "17:15",
    scheduledDeparture: "2026-12-23T17:15:00.000Z",
    status: "live",
    liveWholeTrainPct: 78,
  });
  const liveNoRidUpdated = makeTrip({
    uid: "N1",
    rid: "R-N1-NEW",
    depTimeHm: "17:20",
    scheduledDeparture: "2026-12-23T17:20:00.000Z",
    status: "running",
  });
  const liveNewInside = makeTrip({
    uid: "I1",
    rid: "R-I1",
    depTimeHm: "17:10",
    scheduledDeparture: "2026-12-23T17:10:00.000Z",
    status: "scheduled",
  });
  const liveFutureOutside = makeTrip({
    uid: "F1",
    rid: "R-F1",
    depTimeHm: "18:00",
    scheduledDeparture: "2026-12-23T18:00:00.000Z",
    status: "scheduled",
  });
  const livePastOutside = makeTrip({
    uid: "P1",
    rid: "R-P1",
    depTimeHm: "16:30",
    scheduledDeparture: "2026-12-23T16:30:00.000Z",
    status: "completed",
  });

  const wStart = Date.parse("2026-12-23T17:00:00.000Z");
  const wEnd = Date.parse("2026-12-23T17:30:00.000Z");

  // With window bounds: keeps viewedEarly (dropped by sliding live window), updates mid & no-rid, inserts 17:10, rejects 16:30 & 18:00
  const patched = patchCorridorTripsInPlace(
    [viewedEarly, viewedMid, viewedNoRid],
    [livePastOutside, liveNewInside, liveMidUpdated, liveNoRidUpdated, liveFutureOutside],
    wStart,
    wEnd,
  );
  assert.deepEqual(
    patched.map((t) => `${t.depTimeHm}|${t.uid}`),
    ["17:00|E1", "17:10|I1", "17:15|M1", "17:20|N1"],
  );
  assert.equal(patched[0].liveWholeTrainPct, 60);
  assert.equal(patched[2].liveWholeTrainPct, 78);
  assert.equal(patched[3].status, "running");

  // Without window bounds: only patches matches in place, never appends unmatched trips
  const patchedNoBounds = patchCorridorTripsInPlace(
    [viewedEarly, viewedMid],
    [liveNewInside, liveMidUpdated, liveFutureOutside],
  );
  assert.deepEqual(
    patchedNoBounds.map((t) => t.uid),
    ["E1", "M1"],
  );
  assert.equal(patchedNoBounds[1].liveWholeTrainPct, 78);

  // Empty liveTrips returns shallow copy of currentTrips
  assert.deepEqual(
    patchCorridorTripsInPlace([viewedEarly], []).map((t) => t.uid),
    ["E1"],
  );
});

test("isTimeWithinWindow checks inclusive bounds and rejects invalid values", () => {
  const start = Date.parse("2026-12-23T17:00:00.000Z");
  const end = Date.parse("2026-12-23T18:00:00.000Z");
  assert.equal(isTimeWithinWindow(start, start, end), true);
  assert.equal(isTimeWithinWindow(end, start, end), true);
  assert.equal(isTimeWithinWindow(start + 15_000, start, end), true);
  assert.equal(isTimeWithinWindow(start - 1, start, end), false);
  assert.equal(isTimeWithinWindow(end + 1, start, end), false);
  assert.equal(isTimeWithinWindow(start, null, end), false);
  assert.equal(isTimeWithinWindow(start, start, undefined), false);
  assert.equal(isTimeWithinWindow(Number.NaN, start, end), false);
});

test("computeVerticalTimelineLayout scales multi-block height linearly without squishing", () => {
  const makeMultiBlock = (count: number, spanMin: number) => {
    const startMs = Date.parse("2026-12-23T08:00:00.000Z");
    const endMs = startMs + spanMin * 60_000;
    const trips = Array.from({ length: count }, (_, idx) => {
      const depMs = startMs + Math.round((idx * spanMin) / count) * 60_000;
      const iso = new Date(depMs).toISOString();
      return makeTrip({
        uid: `B${idx}`,
        depTimeHm: iso.slice(11, 16),
        scheduledDeparture: iso,
      });
    });
    const bars = buildCorridorTimeBars(trips);
    const slots = buildCorridorTimeSlots(bars, startMs, endMs);
    return computeVerticalTimelineLayout({
      slots,
      selectedBarKey: null,
      nowSlotRatio: null,
      referenceSlotRatio: null,
    });
  };

  const layout24 = makeMultiBlock(24, 60);
  const layout36 = makeMultiBlock(36, 90);

  assert.equal(layout24.plotHeightPx, 24 * VERTICAL_COMFORT_BAR_PITCH_PX);
  assert.equal(layout36.plotHeightPx, 36 * VERTICAL_COMFORT_BAR_PITCH_PX);
  assert.ok(layout36.plotHeightPx > layout24.plotHeightPx);

  for (const layout of [layout24, layout36]) {
    for (let i = 1; i < layout.rows.length; i++) {
      const prev = layout.rows[i - 1];
      const cur = layout.rows[i];
      assert.ok(cur.yPx - prev.yPx >= VERTICAL_MIN_BAR_PITCH_PX - 1e-9);
      assert.ok(prev.hitTopPx + prev.hitHeightPx <= cur.hitTopPx + 1e-9);
    }
  }
});
