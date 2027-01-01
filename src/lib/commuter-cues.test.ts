import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLiveEtaShareText,
  buildLiveTrainTabTitle,
  computeCorridorComparisonCues,
  computeDelayRepayDeadline,
  deriveStationBoardQuickDestinations,
  findQuietestStandardCoach,
  formatAdjacentServiceCue,
  formatShortFormationCue,
  getDefaultHistoryDowForDate,
  getPairedDestinationStations,
  inferEveningReturnPref,
  isLiveTripDelayRepayLikely,
  parseCorridorQueryPair,
  resolveOnBoardArrivalSummary,
  shouldSuggestEveningReturnOnCorridor,
} from "./commuter-cues";
import type { LiveTripSnapshot } from "./queries/live-trips";

function makeTrip(overrides: Partial<LiveTripSnapshot> = {}): LiveTripSnapshot {
  return {
    tripKey: "k",
    uid: "P12345",
    rid: "202612010815",
    serviceDate: "2026-12-01",
    depTimeHm: "08:15",
    from: { code: "RDG", name: "Reading", crs: "RDG" },
    to: { code: "PAD", name: "London Paddington", crs: "PAD" },
    tocCode: "GW",
    operatorShortName: "GWR",
    trainClass: "Class 800",
    trainOriginName: "Bristol Temple Meads",
    trainDestName: "London Paddington",
    scheduledDeparture: "2026-12-01T08:15:00.000Z",
    actualDeparture: null,
    scheduledArrival: "2026-12-01T08:45:00.000Z",
    actualArrival: null,
    depPlatform: "9",
    depDelayMin: 0,
    status: "scheduled",
    isCancelled: false,
    isPartCancelled: false,
    cancelReason: null,
    carriageCount: 9,
    currentLocation: null,
    liveUpdatedAt: null,
    liveCoaches: [],
    liveWholeTrainPct: null,
    versionHash: "abc123",
    ...overrides,
  };
}

test("parseCorridorQueryPair splits natural pairs and preserves hyphenated UK stations", () => {
  assert.deepEqual(parseCorridorQueryPair("PAD to RDG"), {
    fromRaw: "PAD",
    toRaw: "RDG",
  });
  assert.deepEqual(parseCorridorQueryPair("London Paddington → Reading"), {
    fromRaw: "London Paddington",
    toRaw: "Reading",
  });
  assert.deepEqual(parseCorridorQueryPair("Paddington - Reading"), {
    fromRaw: "Paddington",
    toRaw: "Reading",
  });
  assert.deepEqual(parseCorridorQueryPair("PAD-RDG"), {
    fromRaw: "PAD",
    toRaw: "RDG",
  });
  assert.equal(parseCorridorQueryPair("Walton-on-Thames"), null);
  assert.equal(parseCorridorQueryPair("Stratford-upon-Avon"), null);
  assert.equal(parseCorridorQueryPair("Southend-on-Sea"), null);
  assert.equal(parseCorridorQueryPair("PAD to PAD"), null);
});

test("inferEveningReturnPref flips only in evening slot without explicit slot 2 pref", () => {
  const eveningMs = Date.parse("2026-12-01T17:30:00.000Z"); // slot 2 in UK
  const morningMs = Date.parse("2026-12-01T08:30:00.000Z"); // slot 0 in UK
  const base = { key: "RDG:PAD", fromCode: "RDG", toCode: "PAD" };

  assert.equal(
    inferEveningReturnPref({
      slots: { 0: { key: "RDG:PAD", reversed: false } },
      baseCorridor: base,
      visited: [],
      nowMs: eveningMs,
    }).autoReversed,
    true,
  );

  // Explicit evening slot prevents auto-flip
  assert.equal(
    inferEveningReturnPref({
      slots: {
        0: { key: "RDG:PAD", reversed: false },
        2: { key: "RDG:PAD", reversed: false },
      },
      baseCorridor: base,
      visited: [],
      nowMs: eveningMs,
    }).autoReversed,
    false,
  );

  // Morning time does not auto-flip
  assert.equal(
    inferEveningReturnPref({
      slots: { 0: { key: "RDG:PAD", reversed: false } },
      baseCorridor: base,
      visited: [],
      nowMs: morningMs,
    }).autoReversed,
    false,
  );

  // Visited morning-only counts as evidence
  assert.equal(
    inferEveningReturnPref({
      slots: {},
      baseCorridor: base,
      visited: [
        {
          item: {
            kind: "journey",
            fromCode: "RDG",
            fromName: "Reading",
            toCode: "PAD",
            toName: "London Paddington",
          },
          slotCounts: [3, 0, 0, 0],
        },
      ],
      nowMs: eveningMs,
    }).autoReversed,
    true,
  );
});

test("shouldSuggestEveningReturnOnCorridor respects reverse evening visits", () => {
  const eveningMs = Date.parse("2026-12-01T18:00:00.000Z");
  assert.equal(
    shouldSuggestEveningReturnOnCorridor(
      "RDG",
      "PAD",
      [
        {
          item: {
            kind: "journey",
            fromCode: "RDG",
            fromName: "Reading",
            toCode: "PAD",
            toName: "London Paddington",
          },
          slotCounts: [2, 0, 0, 0],
        },
      ],
      eveningMs,
    ),
    true,
  );
  assert.equal(
    shouldSuggestEveningReturnOnCorridor(
      "RDG",
      "PAD",
      [
        {
          item: {
            kind: "journey",
            fromCode: "RDG",
            fromName: "Reading",
            toCode: "PAD",
            toName: "London Paddington",
          },
          slotCounts: [2, 0, 0, 0],
        },
        {
          item: {
            kind: "journey",
            fromCode: "PAD",
            fromName: "London Paddington",
            toCode: "RDG",
            toName: "Reading",
          },
          slotCounts: [0, 0, 1, 0],
        },
      ],
      eveningMs,
    ),
    false,
  );
});

test("getPairedDestinationStations excludes origin and prioritizes paired routes", () => {
  const res = getPairedDestinationStations({
    fromCode: "PAD",
    fromName: "London Paddington",
    savedTrips: [],
    savedItems: [
      {
        kind: "journey",
        fromCode: "PAD",
        fromName: "London Paddington",
        toCode: "RDG",
        toName: "Reading",
      },
    ],
    visited: [
      {
        item: {
          kind: "journey",
          fromCode: "OXF",
          fromName: "Oxford",
          toCode: "PAD",
          toName: "London Paddington",
        },
        visits: 2,
        lastVisitedAt: 1000,
      },
    ],
    fallbackStations: [
      { code: "PAD", name: "London Paddington", crs: "PAD" },
      { code: "EUS", name: "London Euston", crs: "EUS" },
    ],
    defaultLabel: "Popular stations",
  });

  assert.equal(res.label, "Destinations from London Paddington");
  assert.deepEqual(
    res.options.map((o) => o.code),
    ["RDG", "OXF", "EUS"],
  );
});

test("findQuietestStandardCoach skips First Class and requires 15% spread", () => {
  const cue = findQuietestStandardCoach([
    { coachNumber: "A", loadingPct: 12, coachClass: "First Class" },
    { coachNumber: "B", loadingPct: 68, coachClass: "Standard" },
    { coachNumber: "C", loadingPct: 31, coachClass: "Standard" },
    { coachNumber: "D", loadingPct: 55, coachClass: "Standard" },
    { coachNumber: "E", loadingPct: 48, coachClass: "Standard" },
  ]);
  assert.ok(cue);
  assert.equal(cue.coachNumber, "C");
  assert.equal(cue.positionLabel, "middle");
  assert.equal(cue.label, "Quietest: Coach C (31%, middle)");

  assert.equal(
    findQuietestStandardCoach([
      { coachNumber: "1", loadingPct: 40 },
      { coachNumber: "2", loadingPct: 45 },
      { coachNumber: "3", loadingPct: 50 },
    ]),
    null,
  );
});

test("formatShortFormationCue reports short formations only", () => {
  assert.equal(
    formatShortFormationCue(5, 10),
    "Short train · 5 of 10 coaches",
  );
  assert.equal(formatShortFormationCue(10, 10), null);
  assert.equal(formatShortFormationCue(12, 10), null);
  assert.equal(formatShortFormationCue(null, 10), null);
});

test("computeCorridorComparisonCues flags next running, overtake, and quieter wait", () => {
  const cancelled = makeTrip({
    uid: "C1",
    depTimeHm: "08:00",
    scheduledDeparture: "2026-12-01T08:00:00.000Z",
    scheduledArrival: "2026-12-01T08:35:00.000Z",
    status: "cancelled",
    isCancelled: true,
  });
  const stopper = makeTrip({
    uid: "S1",
    depTimeHm: "08:10",
    scheduledDeparture: "2026-12-01T08:10:00.000Z",
    scheduledArrival: "2026-12-01T08:55:00.000Z",
    status: "live",
    liveWholeTrainPct: 82,
    depPlatform: "4",
  });
  const fast = makeTrip({
    uid: "F1",
    depTimeHm: "08:18",
    scheduledDeparture: "2026-12-01T08:18:00.000Z",
    scheduledArrival: "2026-12-01T08:45:00.000Z",
    status: "live",
    liveWholeTrainPct: 40,
    depPlatform: "2",
  });

  const cues = computeCorridorComparisonCues(
    [cancelled, stopper, fast],
    Date.parse("2026-12-01T08:05:00.000Z"),
  );
  const cKey = "2026-12-01|RDG|PAD|C1|08:00";
  const sKey = "2026-12-01|RDG|PAD|S1|08:10";

  assert.equal(cues.get(cKey)?.nextRunning?.depHm, "08:10");
  assert.equal(cues.get(cKey)?.nextRunning?.platform, "4");
  assert.equal(cues.get(sKey)?.overtakeLabel, "08:18 arrives 10m earlier");
  assert.equal(cues.get(sKey)?.quieterWaitLabel, undefined);

  // Without overtake, quieter wait triggers
  const busy = makeTrip({
    uid: "B1",
    depTimeHm: "09:00",
    scheduledDeparture: "2026-12-01T09:00:00.000Z",
    scheduledArrival: "2026-12-01T09:30:00.000Z",
    status: "live",
    liveWholeTrainPct: 84,
  });
  const quiet = makeTrip({
    uid: "Q1",
    depTimeHm: "09:06",
    scheduledDeparture: "2026-12-01T09:06:00.000Z",
    scheduledArrival: "2026-12-01T09:36:00.000Z",
    status: "live",
    liveWholeTrainPct: 41,
  });
  const qCues = computeCorridorComparisonCues([busy, quiet]);
  assert.equal(
    qCues.get("2026-12-01|RDG|PAD|B1|09:00")?.quieterWaitLabel,
    "09:06 (+6m) is much quieter (41%)",
  );
});

test("tab title, on-board arrival summary, and share text format cleanly", () => {
  const trip = makeTrip({
    depDelayMin: 12,
    depPlatform: "9",
    actualDeparture: "2026-12-01T08:27:00.000Z",
    actualArrival: "2026-12-01T09:04:00.000Z",
    status: "live",
    currentLocation: {
      stationName: "Slough",
      tiploc: "SLOUGH",
      state: "at",
      timeIso: "2026-12-01T08:48:00.000Z",
    },
    stops: [
      {
        stopSeq: 1,
        tiploc: "RDG",
        crs: "RDG",
        stationName: "Reading",
        scheduledTime: "2026-12-01T08:15:00.000Z",
        actualTime: "2026-12-01T08:27:00.000Z",
        platform: "9",
        delayMin: 12,
        isCancelled: false,
        isPassed: true,
        isCurrent: false,
        isOrigin: true,
        isDest: false,
        inUserSegment: true,
        liveLoadingPct: 60,
      },
      {
        stopSeq: 2,
        tiploc: "SLO",
        crs: "SLO",
        stationName: "Slough",
        scheduledTime: "2026-12-01T08:36:00.000Z",
        actualTime: "2026-12-01T08:48:00.000Z",
        platform: "2",
        delayMin: 12,
        isCancelled: false,
        isPassed: false,
        isCurrent: true,
        isOrigin: false,
        isDest: false,
        inUserSegment: true,
        liveLoadingPct: 72,
      },
      {
        stopSeq: 3,
        tiploc: "PAD",
        crs: "PAD",
        stationName: "London Paddington",
        scheduledTime: "2026-12-01T08:52:00.000Z",
        actualTime: "2026-12-01T09:04:00.000Z",
        platform: "1",
        delayMin: 12,
        isCancelled: false,
        isPassed: false,
        isCurrent: false,
        isOrigin: false,
        isDest: true,
        inUserSegment: true,
        liveLoadingPct: null,
      },
    ],
  });

  assert.equal(
    buildLiveTrainTabTitle(trip),
    "08:27 (+12m) Plat 9 · RDG → PAD · raily",
  );
  assert.deepEqual(
    resolveOnBoardArrivalSummary(trip, Date.parse("2026-12-01T08:50:00.000Z")),
    {
      stationName: "London Paddington",
      expectedHm: "09:04",
      countdownLabel: "in 14m",
      delayMin: 12,
    },
  );
  assert.equal(
    buildLiveEtaShareText(trip),
    "08:15 Reading → London Paddington · +12m late, expected 09:04 (at Slough)",
  );
});

test("Delay Repay deadline, eligibility, history default, adjacent cue, and station pills", () => {
  const deadline = computeDelayRepayDeadline("2027-01-01", "2027-01-05");
  assert.ok(deadline);
  assert.equal(deadline.deadlineDate, "2027-01-29");
  assert.equal(deadline.daysLeft, 24);
  assert.equal(deadline.summary, "Claim by 29 Jan");

  assert.equal(isLiveTripDelayRepayLikely(makeTrip({ depDelayMin: 20 })), true);
  assert.equal(isLiveTripDelayRepayLikely(makeTrip({ depDelayMin: 5 })), false);
  assert.equal(
    isLiveTripDelayRepayLikely(makeTrip({ isCancelled: true, status: "cancelled" })),
    true,
  );

  assert.equal(getDefaultHistoryDowForDate("2027-01-01"), "weekday"); // Friday
  assert.equal(getDefaultHistoryDowForDate("2027-01-02"), "5"); // Saturday
  assert.equal(getDefaultHistoryDowForDate("2027-01-03"), "6"); // Sunday

  assert.equal(
    formatAdjacentServiceCue(
      {
        lastDepartedIso: "2027-01-01T23:42:00.000Z",
        nextDepartureIso: "2027-01-02T05:24:00.000Z",
        nextDepartureDate: "2027-01-02",
        nextDepartureHm: "05:24",
      },
      "2027-01-01",
      Date.parse("2027-01-02T00:00:00.000Z"),
    ),
    "Last train left 18m ago · First tomorrow 05:24",
  );

  const pills = deriveStationBoardQuickDestinations({
    stationCode: "PAD",
    boardType: "departures",
    savedTrips: [],
    savedItems: [
      {
        kind: "journey",
        fromCode: "PAD",
        fromName: "London Paddington",
        toCode: "RDG",
        toName: "Reading",
      },
    ],
    visited: [],
    rows: [{ counterpartCode: "RDG", counterpartName: "Reading" }],
  });
  assert.deepEqual(pills, [
    { code: "RDG", name: "Reading", label: "To Reading" },
  ]);
});
