import assert from "node:assert/strict";
import test from "node:test";
import type { LiveTripSnapshot } from "./queries/live-trips";
import {
  computeScrollAnchorDelta,
  formatDepartureCountdown,
  getTripAnchorId,
  resolveDepartureDisplay,
} from "./live-trip-display";

function makeTrip(overrides: Partial<LiveTripSnapshot> = {}): LiveTripSnapshot {
  return {
    tripKey: "t:PAD:RDG:08:42:U1",
    uid: "U1",
    rid: "202612230001",
    serviceDate: "2026-12-23",
    depTimeHm: "08:42",
    from: { code: "PAD", name: "London Paddington", crs: "PAD" },
    to: { code: "RDG", name: "Reading", crs: "RDG" },
    tocCode: "XR",
    operatorShortName: "Elizabeth line",
    trainClass: "Class 345",
    trainOriginName: "Abbey Wood",
    trainDestName: "Reading",
    scheduledDeparture: "2026-12-23T08:42:00.000Z",
    actualDeparture: null,
    scheduledArrival: "2026-12-23T09:15:00.000Z",
    actualArrival: null,
    depPlatform: "3",
    depDelayMin: 0,
    status: "live",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 9,
    currentLocation: null,
    liveUpdatedAt: "2026-12-23T08:37:00.000Z",
    liveCoaches: [],
    liveWholeTrainPct: 45,
    versionHash: "h1",
    ...overrides,
  };
}

test("resolveDepartureDisplay keeps scheduled time struck through when delayed", () => {
  const onTime = resolveDepartureDisplay(makeTrip());
  assert.equal(onTime.scheduledHm, "08:42");
  assert.equal(onTime.primaryHm, "08:42");
  assert.equal(onTime.isDelayed, false);
  assert.equal(onTime.showStruckScheduled, false);
  assert.equal(onTime.delayLabel, null);
  assert.equal(onTime.arrivalHm, "09:15");

  const delayed = resolveDepartureDisplay(
    makeTrip({
      actualDeparture: "2026-12-23T08:46:00.000Z",
      actualArrival: "2026-12-23T09:19:00.000Z",
      depDelayMin: 4,
    }),
  );
  assert.equal(delayed.scheduledHm, "08:42");
  assert.equal(delayed.actualHm, "08:46");
  assert.equal(delayed.primaryHm, "08:46");
  assert.equal(delayed.isDelayed, true);
  assert.equal(delayed.showStruckScheduled, true);
  assert.equal(delayed.delayLabel, "+4m");
  assert.equal(delayed.arrivalHm, "09:19");

  const delayedWithoutActual = resolveDepartureDisplay(
    makeTrip({
      actualDeparture: null,
      depDelayMin: 3,
    }),
  );
  assert.equal(delayedWithoutActual.showStruckScheduled, false);
  assert.equal(delayedWithoutActual.primaryHm, "08:42");
  assert.equal(delayedWithoutActual.delayLabel, "+3m");

  const cancelled = resolveDepartureDisplay(
    makeTrip({
      status: "cancelled",
      isCancelled: true,
      depDelayMin: 10,
      actualDeparture: "2026-12-23T08:52:00.000Z",
    }),
  );
  assert.equal(cancelled.isCancelled, true);
  assert.equal(cancelled.isDelayed, false);
  assert.equal(cancelled.showStruckScheduled, false);
  assert.equal(cancelled.primaryHm, "08:42");
});

test("formatDepartureCountdown shows Due, in Xm, and Departed on live and scheduled trains", () => {
  const base = Date.parse("2026-12-23T08:38:00.000Z");

  assert.deepEqual(
    formatDepartureCountdown(makeTrip({ status: "live" }), base),
    { label: "in 4m", tone: "soon" },
  );

  // Uses expected actualDeparture when delayed
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({
        status: "live",
        actualDeparture: "2026-12-23T08:46:00.000Z",
        depDelayMin: 4,
      }),
      base,
    ),
    { label: "in 8m", tone: "soon" },
  );

  // Over 10m -> muted later tone; over 60m -> hours + mins
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({ scheduledDeparture: "2026-12-23T09:00:00.000Z" }),
      base,
    ),
    { label: "in 22m", tone: "later" },
  );
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({ scheduledDeparture: "2026-12-23T09:53:00.000Z" }),
      base,
    ),
    { label: "in 1h 15m", tone: "later" },
  );

  // Beyond 2 hours -> omitted
  assert.equal(
    formatDepartureCountdown(
      makeTrip({ scheduledDeparture: "2026-12-23T11:30:00.000Z" }),
      base,
    ),
    null,
  );

  // At departure time -> Due
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({ status: "live" }),
      Date.parse("2026-12-23T08:42:00.000Z"),
    ),
    { label: "Due", tone: "due" },
  );

  // Live train 3m past departure -> Departed
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({ status: "live" }),
      Date.parse("2026-12-23T08:45:00.000Z"),
    ),
    { label: "Departed", tone: "departed" },
  );

  // Explicit departed location at origin station overrides clock
  assert.deepEqual(
    formatDepartureCountdown(
      makeTrip({
        status: "live",
        currentLocation: {
          stationName: "London Paddington",
          tiploc: "PADTON",
          state: "departed",
          timeIso: "2026-12-23T08:41:45.000Z",
        },
      }),
      Date.parse("2026-12-23T08:42:00.000Z"),
    ),
    { label: "Departed", tone: "departed" },
  );

  // Scheduled train past time without live feed does not falsely show Departed
  assert.equal(
    formatDepartureCountdown(
      makeTrip({ status: "scheduled" }),
      Date.parse("2026-12-23T08:45:00.000Z"),
    ),
    null,
  );

  // Cancelled & completed -> null
  assert.equal(
    formatDepartureCountdown(makeTrip({ status: "cancelled", isCancelled: true }), base),
    null,
  );
  assert.equal(
    formatDepartureCountdown(makeTrip({ status: "completed" }), base),
    null,
  );
});

test("getTripAnchorId stays stable across RID and delay updates", () => {
  const a = getTripAnchorId(makeTrip({ rid: null, depDelayMin: 0 }));
  const b = getTripAnchorId(
    makeTrip({
      rid: "202612230001",
      depDelayMin: 6,
      actualDeparture: "2026-12-23T08:48:00.000Z",
    }),
  );
  assert.equal(a, b);
});

test("computeScrollAnchorDelta ignores sub-pixel jitter and huge jumps", () => {
  assert.equal(computeScrollAnchorDelta(120, 120.4), 0);
  assert.equal(computeScrollAnchorDelta(240, 80), -160);
  assert.equal(computeScrollAnchorDelta(120, 310), 190);
  assert.equal(computeScrollAnchorDelta(100, 4000), 0);
  assert.equal(computeScrollAnchorDelta(Number.NaN, 100), 0);
});
