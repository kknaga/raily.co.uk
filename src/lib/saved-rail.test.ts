import assert from "node:assert/strict";
import test from "node:test";
import {
  applyRailVisit,
  computeFrecencyScore,
  filterTripsForCorridor,
  formatPinServiceTooltip,
  FRECENCY_HALF_LIFE_MS,
  getClientSavedStateSnapshot,
  getUkTimeSlot,
  normalizeCorridorKey,
  parseCommuteCookie,
  parseFrecencyCookie,
  parseHomeCommuteCookie,
  parseSelectedCorridorCookie,
  parseSelectedCorridorSlots,
  parseTripsCookie,
  rankHomeCorridors,
  rankHomeJourneys,
  rankHomeLines,
  readSelectedHomeCorridor,
  readSelectedHomeCorridorSlots,
  removeSavedRailItem,
  removeVisitedRailItem,
  resolveSelectedCorridorPrefForSlot,
  resolveSelectedHomeCorridor,
  saveAndSetDefaultJourney,
  SAVED_CHANGE_EVENT,
  savedItemKey,
  savedTripKey,
  SELECTED_CORRIDOR_COOKIE_NAME,
  SELECTED_CORRIDOR_SLOTS_COOKIE_NAME,
  SELECTED_CORRIDOR_SLOTS_STORAGE_KEY,
  SELECTED_CORRIDOR_STORAGE_KEY,
  serializeFrecencyCookie,
  serializeSelectedCorridorSlots,
  serializeTripsCookie,
  toggleSavedRailItem,
  VISIT_COOLDOWN_MS,
  writeSelectedHomeCorridor,
  writeSelectedHomeCorridorForSlot,
  type SavedRailItem,
  type VisitedRailEntry,
} from "./saved-rail";

test("parseCommuteCookie and parseHomeCommuteCookie parse corridors, stations, and reject invalid values", () => {
  assert.deepEqual(parseCommuteCookie("stl:lst"), {
    fromCode: "STL",
    toCode: "LST",
  });
  assert.deepEqual(parseCommuteCookie("j:stl:lst"), {
    fromCode: "STL",
    toCode: "LST",
  });
  assert.deepEqual(parseCommuteCookie(encodeURIComponent("PAD:LST")), {
    fromCode: "PAD",
    toCode: "LST",
  });
  assert.deepEqual(parseHomeCommuteCookie("s:stl"), {
    kind: "station",
    code: "STL",
  });
  assert.deepEqual(parseHomeCommuteCookie("j:stl:lst"), {
    kind: "corridor",
    fromCode: "STL",
    toCode: "LST",
  });
  assert.equal(parseCommuteCookie("s:stl"), null);
  assert.equal(parseCommuteCookie("STL:STL"), null);
  assert.equal(parseCommuteCookie("invalid"), null);
  assert.equal(parseHomeCommuteCookie("s:"), null);
  assert.equal(parseCommuteCookie(null), null);
});

test("savedItemKey creates stable uppercase keys for stations and journeys", () => {
  assert.equal(
    savedItemKey({ kind: "station", code: "stl", name: "Southall" }),
    "s:STL",
  );
  assert.equal(
    savedItemKey({
      kind: "journey",
      fromCode: "stl",
      fromName: "Southall",
      toCode: "lst",
      toName: "London Liverpool Street",
      isDefault: true,
    }),
    "j:STL:LST",
  );
});

test("rankHomeLines prioritizes default favorite, other pinned, 3+ frequent visits, and single recent visits without duplicates", () => {
  const pinnedNonDefault: SavedRailItem = {
    kind: "journey",
    fromCode: "PAD",
    fromName: "London Paddington",
    toCode: "ABW",
    toName: "Abbey Wood",
    isDefault: false,
  };
  const pinnedDefault: SavedRailItem = {
    kind: "journey",
    fromCode: "STL",
    fromName: "Southall",
    toCode: "LST",
    toName: "London Liverpool Street",
    isDefault: true,
  };
  const singleVisitStation: SavedRailItem = {
    kind: "station",
    code: "EAL",
    name: "Ealing Broadway",
  };
  const frequentVisitStation: SavedRailItem = {
    kind: "station",
    code: "STP",
    name: "London St Pancras",
  };

  const visited: VisitedRailEntry[] = [
    { item: pinnedDefault, visits: 10, lastVisitedAt: 100 },
    { item: singleVisitStation, visits: 1, lastVisitedAt: 500 },
    { item: frequentVisitStation, visits: 4, lastVisitedAt: 200 },
  ];

  const ranked = rankHomeLines([pinnedNonDefault, pinnedDefault], visited, 5, 1_000);
  assert.deepEqual(
    ranked.map((r) => ({
      key: savedItemKey(r.item),
      isPinned: r.isPinned,
      isDefault: r.isDefault,
      visits: r.visits,
    })),
    [
      { key: "j:STL:LST", isPinned: true, isDefault: true, visits: 10 },
      { key: "j:PAD:ABW", isPinned: true, isDefault: false, visits: 1 },
      { key: "s:STP", isPinned: false, isDefault: false, visits: 4 },
      { key: "s:EAL", isPinned: false, isDefault: false, visits: 1 },
    ],
  );
});

test("rankHomeJourneys ignores stations, ranks default/pinned/frequent/recent journeys, deduplicates, and caps results", () => {
  const pinnedStation: SavedRailItem = {
    kind: "station",
    code: "PAD",
    name: "London Paddington",
  };
  const frequentStation: SavedRailItem = {
    kind: "station",
    code: "STP",
    name: "London St Pancras",
  };
  const pinnedNonDefault: SavedRailItem = {
    kind: "journey",
    fromCode: "PAD",
    fromName: "London Paddington",
    toCode: "ABW",
    toName: "Abbey Wood",
    isDefault: false,
  };
  const pinnedDefault: SavedRailItem = {
    kind: "journey",
    fromCode: "STL",
    fromName: "Southall",
    toCode: "LST",
    toName: "London Liverpool Street",
    isDefault: true,
  };
  const frequentOlderHigher: SavedRailItem = {
    kind: "journey",
    fromCode: "ECR",
    fromName: "East Croydon",
    toCode: "LBG",
    toName: "London Bridge",
  };
  const frequentNewerLower: SavedRailItem = {
    kind: "journey",
    fromCode: "BTN",
    fromName: "Brighton",
    toCode: "VIC",
    toName: "London Victoria",
  };
  const recentNewer: SavedRailItem = {
    kind: "journey",
    fromCode: "RDG",
    fromName: "Reading",
    toCode: "PAD",
    toName: "London Paddington",
  };
  const recentOlder: SavedRailItem = {
    kind: "journey",
    fromCode: "LDS",
    fromName: "Leeds",
    toCode: "MAN",
    toName: "Manchester Piccadilly",
  };

  const visited: VisitedRailEntry[] = [
    { item: frequentStation, visits: 20, lastVisitedAt: 900 },
    { item: pinnedDefault, visits: 15, lastVisitedAt: 100 },
    { item: pinnedNonDefault, visits: 8, lastVisitedAt: 200 },
    { item: frequentOlderHigher, visits: 5, lastVisitedAt: 300 },
    { item: frequentNewerLower, visits: 3, lastVisitedAt: 700 },
    { item: recentOlder, visits: 1, lastVisitedAt: 400 },
    { item: recentNewer, visits: 2, lastVisitedAt: 800 },
  ];

  const ranked = rankHomeJourneys(
    [pinnedStation, pinnedNonDefault, pinnedDefault],
    visited,
    4,
    1_000,
  );
  assert.deepEqual(
    ranked.map((j) => savedItemKey(j)),
    ["j:STL:LST", "j:PAD:ABW", "j:ECR:LBG", "j:BTN:VIC"],
  );

  const rankedUnclipped = rankHomeJourneys(
    [pinnedStation, pinnedNonDefault, pinnedDefault],
    visited,
    10,
    1_000,
  );
  assert.deepEqual(
    rankedUnclipped.map((j) => savedItemKey(j)),
    [
      "j:STL:LST",
      "j:PAD:ABW",
      "j:ECR:LBG",
      "j:BTN:VIC",
      "j:RDG:PAD",
      "j:LDS:MAN",
    ],
  );
});

test("savedTripKey, serializeTripsCookie and parseTripsCookie round-trip cleanly", () => {
  assert.equal(
    savedTripKey({
      fromCode: "stl",
      toCode: "lst",
      depTimeHm: "08:23",
      uid: "c12345",
    }),
    "t:STL:LST:08:23:C12345",
  );
  assert.equal(
    savedTripKey({
      fromCode: "stl",
      toCode: "lst",
      depTimeHm: "08:23",
    }),
    "t:STL:LST:08:23",
  );

  const raw = serializeTripsCookie([
    { uid: "C12345", fromCode: "stl", toCode: "lst", depTimeHm: "08:23" },
    { uid: "C12345", fromCode: "STL", toCode: "LST", depTimeHm: "08:23" }, // duplicate
    { uid: "C99999", fromCode: "stl", toCode: "stl", depTimeHm: "08:15" }, // same station invalid
    { uid: "C67890", fromCode: "stl", toCode: "lst", depTimeHm: "08:15" },
  ]);
  assert.equal(raw, "C12345|STL|LST|08:23,C67890|STL|LST|08:15");

  const parsed = parseTripsCookie(encodeURIComponent(raw) + ",bad-chunk,U1|PAD|PAD|09:00");
  assert.deepEqual(parsed, [
    { uid: "C12345", fromCode: "STL", toCode: "LST", depTimeHm: "08:23" },
    { uid: "C67890", fromCode: "STL", toCode: "LST", depTimeHm: "08:15" },
  ]);
  assert.deepEqual(parseTripsCookie(null), []);
});

test("computeFrecencyScore applies half-life decay, legacy defaults, and UK time-of-day affinity", () => {
  const morningUtc = Date.parse("2026-12-21T08:00:00Z"); // 08:00 GMT (slot 0)
  const eveningUtc = Date.parse("2026-12-21T17:30:00Z"); // 17:30 GMT (slot 2)
  assert.equal(getUkTimeSlot(morningUtc), 0);
  assert.equal(getUkTimeSlot(eveningUtc), 2);

  const activeFrequent: VisitedRailEntry = {
    item: { kind: "journey", fromCode: "STL", fromName: "Southall", toCode: "LST", toName: "Liverpool Street" },
    visits: 4,
    lastVisitedAt: morningUtc - 2 * 60 * 60_000,
    score: 4,
  };
  const staleFrequent: VisitedRailEntry = {
    item: { kind: "journey", fromCode: "PAD", fromName: "Paddington", toCode: "RDG", toName: "Reading" },
    visits: 4,
    lastVisitedAt: morningUtc - 2 * FRECENCY_HALF_LIFE_MS, // 0.25x decay -> 1.0
    score: 4,
  };
  const singleRecent: VisitedRailEntry = {
    item: { kind: "journey", fromCode: "EUS", fromName: "Euston", toCode: "MAN", toName: "Manchester" },
    visits: 1,
    lastVisitedAt: morningUtc - 60_000,
  };

  const activeScore = computeFrecencyScore(activeFrequent, morningUtc);
  const staleScore = computeFrecencyScore(staleFrequent, morningUtc);
  const singleScore = computeFrecencyScore(singleRecent, morningUtc);
  assert.ok(activeScore > staleScore, "active frequent should outrank stale frequent");
  assert.ok(Math.abs(staleScore - 1.0) < 0.05, "2 half-lives should decay score 4 to ~1");
  assert.ok(singleScore > 0.99 && singleScore <= 1.0, "legacy entry without score falls back to visits");

  const outboundMorning: VisitedRailEntry = {
    item: { kind: "journey", fromCode: "STL", fromName: "Southall", toCode: "LST", toName: "Liverpool Street" },
    visits: 5,
    lastVisitedAt: morningUtc - 3600_000,
    score: 5,
    slotCounts: [5, 0, 0, 0],
  };
  const returnEvening: VisitedRailEntry = {
    item: { kind: "journey", fromCode: "LST", fromName: "Liverpool Street", toCode: "STL", toName: "Southall" },
    visits: 5,
    lastVisitedAt: morningUtc - 3600_000,
    score: 5,
    slotCounts: [0, 0, 5, 0],
  };

  assert.ok(
    computeFrecencyScore(outboundMorning, morningUtc) >
      computeFrecencyScore(returnEvening, morningUtc),
    "outbound should lead in the morning",
  );
  assert.ok(
    computeFrecencyScore(returnEvening, eveningUtc) >
      computeFrecencyScore(outboundMorning, eveningUtc),
    "return should lead in the evening",
  );
});

test("applyRailVisit enforces 15-minute cooldown and balances journey/station pruning", () => {
  const t0 = Date.parse("2026-12-21T08:00:00Z");
  const journey: SavedRailItem = {
    kind: "journey",
    fromCode: "STL",
    fromName: "Southall",
    toCode: "LST",
    toName: "London Liverpool Street",
  };

  let entries = applyRailVisit([], journey, t0);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].visits, 1);
  assert.equal(entries[0].score, 1);
  assert.deepEqual(entries[0].slotCounts, [1, 0, 0, 0]);

  // Rapid Live <-> History <-> Train within 15 minutes should not inflate visits
  entries = applyRailVisit(entries, journey, t0 + 2 * 60_000);
  assert.equal(entries[0].visits, 1);
  assert.equal(entries[0].lastVisitedAt, t0 + 2 * 60_000);
  assert.equal(entries[0].lastCountedAt, t0);
  assert.deepEqual(entries[0].slotCounts, [1, 0, 0, 0]);

  // Visit after 15-minute cooldown counts again
  entries = applyRailVisit(entries, journey, t0 + VISIT_COOLDOWN_MS + 1000);
  assert.equal(entries[0].visits, 2);
  assert.ok((entries[0].score ?? 0) > 1.9);
  assert.deepEqual(entries[0].slotCounts, [2, 0, 0, 0]);

  // 16 distinct station visits should never evict the journey
  for (let i = 0; i < 16; i++) {
    entries = applyRailVisit(
      entries,
      { kind: "station", code: `S${String(i).padStart(2, "0")}`, name: `Station ${i}` },
      t0 + VISIT_COOLDOWN_MS + (i + 1) * 60_000,
    );
  }
  const journeysLeft = entries.filter((e) => e.item.kind === "journey");
  const stationsLeft = entries.filter((e) => e.item.kind === "station");
  assert.equal(journeysLeft.length, 1);
  assert.equal(stationsLeft.length, 12);
});

test("rankHomeCorridors orders saved, pinned_service, and frecency tiers without duplicates and respects time affinity", () => {
  const morningUtc = Date.parse("2026-12-21T08:00:00Z");
  const eveningUtc = Date.parse("2026-12-21T17:30:00Z");

  const saved: SavedRailItem[] = [
    {
      kind: "journey",
      fromCode: "PAD",
      fromName: "London Paddington",
      toCode: "RDG",
      toName: "Reading",
      isDefault: true,
    },
  ];
  const savedTrips = [
    { fromCode: "STL", fromName: "Southall", toCode: "LST", toName: "Liverpool Street", savedAt: morningUtc - 5000 },
    { fromCode: "STL", fromName: "Southall", toCode: "LST", toName: "Liverpool Street", savedAt: morningUtc - 4000 },
    { fromCode: "LST", fromName: "Liverpool Street", toCode: "STL", toName: "Southall", savedAt: morningUtc - 3000 },
    { fromCode: "PAD", fromName: "London Paddington", toCode: "RDG", toName: "Reading", savedAt: morningUtc - 1000 },
  ];
  const visited: VisitedRailEntry[] = [
    {
      item: { kind: "journey", fromCode: "STL", fromName: "Southall", toCode: "LST", toName: "Liverpool Street" },
      visits: 6,
      lastVisitedAt: morningUtc - 3600_000,
      score: 6,
      slotCounts: [6, 0, 0, 0],
    },
    {
      item: { kind: "journey", fromCode: "LST", fromName: "Liverpool Street", toCode: "STL", toName: "Southall" },
      visits: 6,
      lastVisitedAt: morningUtc - 3600_000,
      score: 6,
      slotCounts: [0, 0, 6, 0],
    },
    {
      item: { kind: "journey", fromCode: "ECR", fromName: "East Croydon", toCode: "LBG", toName: "London Bridge" },
      visits: 4,
      lastVisitedAt: morningUtc - 3600_000,
      score: 4,
    },
    {
      item: { kind: "journey", fromCode: "BTN", fromName: "Brighton", toCode: "VIC", toName: "London Victoria" },
      visits: 1,
      lastVisitedAt: morningUtc - 1000,
      score: 1,
    },
  ];

  const morningRanked = rankHomeCorridors({ saved, savedTrips, visited, nowMs: morningUtc });
  assert.deepEqual(
    morningRanked.map((c) => ({ key: c.key, source: c.source, pinned: c.pinnedServiceCount })),
    [
      { key: "PAD:RDG", source: "saved", pinned: 1 },
      { key: "STL:LST", source: "pinned_service", pinned: 2 },
      { key: "LST:STL", source: "pinned_service", pinned: 1 },
      { key: "ECR:LBG", source: "frecency", pinned: 0 },
      { key: "BTN:VIC", source: "frecency", pinned: 0 },
    ],
  );

  const eveningRanked = rankHomeCorridors({ saved, savedTrips, visited, nowMs: eveningUtc });
  assert.equal(eveningRanked[1].key, "LST:STL");
  assert.equal(eveningRanked[2].key, "STL:LST");

  // Pure frecency when nothing is saved or pinned
  const frecencyOnly = rankHomeCorridors({ saved: [], savedTrips: [], visited, nowMs: morningUtc });
  assert.equal(frecencyOnly[0].key, "STL:LST");
  assert.equal(frecencyOnly[0].source, "frecency");
});

test("serializeFrecencyCookie and parseFrecencyCookie round-trip, validate, deduplicate, and cap at 6", () => {
  const nowMs = Date.parse("2026-12-21T08:00:00Z");
  const saved: SavedRailItem[] = [
    { kind: "journey", fromCode: "pad", fromName: "Paddington", toCode: "rdg", toName: "Reading", isDefault: true },
    { kind: "station", code: "EUS", name: "Euston" },
  ];
  const visited: VisitedRailEntry[] = [
    {
      item: { kind: "journey", fromCode: "PAD", fromName: "Paddington", toCode: "RDG", toName: "Reading" },
      visits: 3,
      lastVisitedAt: nowMs - 10_000,
      score: 3,
      slotCounts: [2, 1, 0, 0],
    },
    ...Array.from({ length: 8 }, (_, idx): VisitedRailEntry => ({
      item: {
        kind: "journey",
        fromCode: `A${idx}A`,
        fromName: `From ${idx}`,
        toCode: `B${idx}B`,
        toName: `To ${idx}`,
      },
      visits: 10 - idx,
      lastVisitedAt: nowMs - idx * 60_000,
      score: 10 - idx,
      slotCounts: [1, 0, 1, 0],
    })),
  ];

  const serialized = serializeFrecencyCookie(saved, visited, nowMs);
  const parsed = parseFrecencyCookie(encodeURIComponent(serialized) + ",bad,XXX:XXX|0|1|1.00|100|0-0-0-0,PAD:RDG|0|1|1.00|100|0-0-0-0");
  assert.equal(parsed.length, 6);
  assert.equal(parsed[0].fromCode, "PAD");
  assert.equal(parsed[0].toCode, "RDG");
  assert.equal(parsed[0].flags, 2);
  assert.equal(parsed[0].visits, 3);
  assert.deepEqual(parsed[0].slotCounts, [2, 1, 0, 0]);
  assert.equal(parsed[1].fromCode, "A0A");
  assert.equal(parsed[1].flags, 0);
  assert.deepEqual(parseFrecencyCookie(null), []);
});

test("filterTripsForCorridor filters case-insensitively and preserves direction", () => {
  const trips = [
    { fromCode: "stl", toCode: "lst", id: 1 },
    { fromCode: "LST", toCode: "STL", id: 2 },
    { fromCode: "STL ", toCode: " lst", id: 3 },
  ];
  assert.deepEqual(
    filterTripsForCorridor(trips, "STL", "LST").map((t) => t.id),
    [1, 3],
  );
  assert.deepEqual(
    filterTripsForCorridor(trips, "lst", "stl").map((t) => t.id),
    [2],
  );
});

test("formatPinServiceTooltip describes exact service and destination for unpinned and pinned states", () => {
  const baseTrip = {
    depTimeHm: "08:15",
    fromName: "Reading",
    toName: "London Paddington",
    operatorShortName: "GWR",
    trainDestName: "London Paddington",
  };

  const unpinned = formatPinServiceTooltip(baseTrip, false);
  assert.equal(unpinned.headline, "Pin 08:15 GWR service");
  assert.equal(unpinned.subline, "To Reading → London Paddington route and Home");
  assert.equal(unpinned.continuingToName, null);

  const pinned = formatPinServiceTooltip(baseTrip, true);
  assert.equal(pinned.headline, "Unpin 08:15 GWR service");
  assert.equal(
    pinned.subline,
    "Pinned to Reading → London Paddington route and Home",
  );

  // Case-insensitive matching destination omits continuing-to suffix
  const sameDestCase = formatPinServiceTooltip(
    { ...baseTrip, trainDestName: " london paddington " },
    false,
  );
  assert.equal(sameDestCase.continuingToName, null);
  assert.equal(sameDestCase.headline, "Pin 08:15 GWR service");

  // Continuing service includes train destination
  const continuing = formatPinServiceTooltip(
    {
      depTimeHm: " 08:42 ",
      fromName: "Slough",
      toName: "Reading",
      operatorShortName: "GWR",
      trainDestName: "Oxford",
    },
    false,
  );
  assert.equal(continuing.continuingToName, "Oxford");
  assert.equal(continuing.headline, "Pin 08:42 GWR service (to Oxford)");
  assert.equal(continuing.subline, "To Slough → Reading route and Home");

  // Missing or UNK operator is omitted cleanly
  const missingOp = formatPinServiceTooltip(
    { depTimeHm: "08:15", fromName: "Reading", toName: "London Paddington" },
    false,
  );
  assert.equal(missingOp.operatorShortName, null);
  assert.equal(missingOp.headline, "Pin 08:15 service");

  const unkOp = formatPinServiceTooltip(
    {
      depTimeHm: "08:15",
      fromName: "Reading",
      toName: "London Paddington",
      operatorShortName: "unk",
    },
    true,
  );
  assert.equal(unkOp.operatorShortName, null);
  assert.equal(unkOp.headline, "Unpin 08:15 service");
});

test("normalizeCorridorKey and parseSelectedCorridorCookie validate and normalize station pairs", () => {
  assert.equal(normalizeCorridorKey("stl:lst"), "STL:LST");
  assert.equal(normalizeCorridorKey(" pad : rdg "), "PAD:RDG");
  assert.equal(parseSelectedCorridorCookie(encodeURIComponent("ebswr:livstll")), "EBSWR:LIVSTLL");
  assert.equal(normalizeCorridorKey("AB_1:CD-2"), "AB_1:CD-2");
  assert.equal(normalizeCorridorKey(null), null);
  assert.equal(normalizeCorridorKey(""), null);
  assert.equal(normalizeCorridorKey("STL:STL"), null);
  assert.equal(normalizeCorridorKey("stl:STL"), null);
  assert.equal(normalizeCorridorKey("STL"), null);
  assert.equal(normalizeCorridorKey("STL:LST:PAD"), null);
  assert.equal(normalizeCorridorKey("STL LST:PAD"), null);
  assert.equal(parseSelectedCorridorCookie("BAD<SCRIPT>:PAD"), null);
});

test("resolveSelectedHomeCorridor prefers matching corridor and falls back to first or null", () => {
  const corridors = [
    { key: "PAD:RDG", label: "First" },
    { key: "STL:LST", label: "Second" },
    { key: "ECR:LBG", label: "Third" },
  ];
  assert.deepEqual(resolveSelectedHomeCorridor(corridors, "STL:LST"), corridors[1]);
  assert.deepEqual(resolveSelectedHomeCorridor(corridors, "ecr:lbg"), corridors[2]);
  assert.deepEqual(resolveSelectedHomeCorridor(corridors, null), corridors[0]);
  assert.deepEqual(resolveSelectedHomeCorridor(corridors, "UNK:XYZ"), corridors[0]);
  assert.deepEqual(resolveSelectedHomeCorridor(corridors, "STL:STL"), corridors[0]);
  assert.equal(resolveSelectedHomeCorridor([], "STL:LST"), null);
});

test("selected home corridor persists to localStorage/cookie, keeps snapshot stable, and clears on removal", () => {
  const g = globalThis as unknown as {
    window?: unknown;
    document?: unknown;
  };
  const prevWindow = g.window;
  const prevDocument = g.document;

  const storage = new Map<string, string>();
  const cookies = new Map<string, string>();
  const target = new EventTarget();
  let changeEvents = 0;
  target.addEventListener(SAVED_CHANGE_EVENT, () => {
    changeEvents += 1;
  });

  const fakeWindow = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };

  const fakeDocument = {
    get cookie() {
      return Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    set cookie(raw: string) {
      const segments = raw.split(";").map((s) => s.trim());
      const eq = segments[0]?.indexOf("=") ?? -1;
      if (eq <= 0) return;
      const name = segments[0].slice(0, eq);
      const val = segments[0].slice(eq + 1);
      const isExpired = segments.some((s) => s.toLowerCase() === "max-age=0");
      if (isExpired || val === "") {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    },
  };

  g.window = fakeWindow;
  g.document = fakeDocument;

  try {
    writeSelectedHomeCorridor("stl:lst");
    assert.equal(changeEvents, 1);
    assert.equal(storage.get(SELECTED_CORRIDOR_STORAGE_KEY), "STL:LST");
    assert.equal(
      decodeURIComponent(cookies.get(SELECTED_CORRIDOR_COOKIE_NAME) ?? ""),
      "STL:LST",
    );
    assert.equal(readSelectedHomeCorridor(), "STL:LST");

    const snap1 = getClientSavedStateSnapshot();
    const snap2 = getClientSavedStateSnapshot();
    assert.equal(snap1, snap2, "unchanged snapshot must be referentially stable");
    assert.equal(snap1.selectedCorridorKey, "STL:LST");

    // Saving a new default journey updates the selected corridor
    saveAndSetDefaultJourney({
      fromCode: "PAD",
      fromName: "London Paddington",
      toCode: "RDG",
      toName: "Reading",
    });
    assert.equal(readSelectedHomeCorridor(), "PAD:RDG");
    assert.equal(
      decodeURIComponent(cookies.get(SELECTED_CORRIDOR_COOKIE_NAME) ?? ""),
      "PAD:RDG",
    );
    const snap3 = getClientSavedStateSnapshot();
    assert.notEqual(snap3, snap1);
    assert.equal(snap3.selectedCorridorKey, "PAD:RDG");

    // Removing the selected saved journey clears the stale key and cookie
    removeSavedRailItem({
      kind: "journey",
      fromCode: "PAD",
      fromName: "London Paddington",
      toCode: "RDG",
      toName: "Reading",
    });
    assert.equal(readSelectedHomeCorridor(), null);
    assert.equal(storage.has(SELECTED_CORRIDOR_STORAGE_KEY), false);
    assert.equal(cookies.has(SELECTED_CORRIDOR_COOKIE_NAME), false);

    // Toggling off the selected journey also clears the stale key
    toggleSavedRailItem({
      kind: "journey",
      fromCode: "ECR",
      fromName: "East Croydon",
      toCode: "LBG",
      toName: "London Bridge",
    });
    writeSelectedHomeCorridor("ECR:LBG");
    assert.equal(readSelectedHomeCorridor(), "ECR:LBG");
    toggleSavedRailItem({
      kind: "journey",
      fromCode: "ECR",
      fromName: "East Croydon",
      toCode: "LBG",
      toName: "London Bridge",
    });
    assert.equal(readSelectedHomeCorridor(), null);

    // removeVisitedRailItem clears the selected corridor when it is removed
    writeSelectedHomeCorridor("BTN:VIC");
    assert.equal(readSelectedHomeCorridor(), "BTN:VIC");
    removeVisitedRailItem({
      kind: "journey",
      fromCode: "BTN",
      fromName: "Brighton",
      toCode: "VIC",
      toName: "London Victoria",
    });
    assert.equal(readSelectedHomeCorridor(), null);
    assert.equal(cookies.has(SELECTED_CORRIDOR_COOKIE_NAME), false);

    // Keep global state clean before restoring
    writeSelectedHomeCorridor(null);
  } finally {
    if (prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = prevWindow;
    }
    if (prevDocument === undefined) {
      delete g.document;
    } else {
      g.document = prevDocument;
    }
  }
});

test("time-slot corridor preferences persist per UK slot with reversed state, fallback cleanly, and purge on removal", () => {
  const morningUtc = Date.parse("2026-12-21T08:00:00Z"); // slot 0
  const middayUtc = Date.parse("2026-12-21T13:00:00Z"); // slot 1
  const eveningUtc = Date.parse("2026-12-21T17:30:00Z"); // slot 2

  const encoded = serializeSelectedCorridorSlots({
    0: { key: "stl:lst", reversed: false },
    2: { key: "STL:LST", reversed: true },
  });
  assert.equal(encoded, "0=STL:LST,2=STL:LST:r");
  const parsed = parseSelectedCorridorSlots(
    encodeURIComponent(encoded) + ",9=PAD:RDG,1=BAD:BAD,3=PAD:RDG:x",
  );
  assert.deepEqual(parsed, {
    0: { key: "STL:LST", reversed: false },
    2: { key: "STL:LST", reversed: true },
  });

  // Morning returns morning selection, evening returns reversed selection, midday falls back to null (frecency)
  assert.deepEqual(resolveSelectedCorridorPrefForSlot(parsed, "PAD:RDG", morningUtc), {
    key: "STL:LST",
    reversed: false,
  });
  assert.deepEqual(resolveSelectedCorridorPrefForSlot(parsed, "PAD:RDG", eveningUtc), {
    key: "STL:LST",
    reversed: true,
  });
  assert.equal(resolveSelectedCorridorPrefForSlot(parsed, "PAD:RDG", middayUtc), null);

  // Empty slot map gracefully falls back to legacy single key
  assert.deepEqual(resolveSelectedCorridorPrefForSlot({}, "pad:rdg", eveningUtc), {
    key: "PAD:RDG",
    reversed: false,
  });

  const g = globalThis as unknown as {
    window?: unknown;
    document?: unknown;
  };
  const prevWindow = g.window;
  const prevDocument = g.document;

  const storage = new Map<string, string>();
  const cookies = new Map<string, string>();
  const target = new EventTarget();
  const fakeWindow = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  const fakeDocument = {
    get cookie() {
      return Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    },
    set cookie(raw: string) {
      const segments = raw.split(";").map((s) => s.trim());
      const eq = segments[0]?.indexOf("=") ?? -1;
      if (eq <= 0) return;
      const name = segments[0].slice(0, eq);
      const val = segments[0].slice(eq + 1);
      const isExpired = segments.some((s) => s.toLowerCase() === "max-age=0");
      if (isExpired || val === "") {
        cookies.delete(name);
      } else {
        cookies.set(name, val);
      }
    },
  };

  g.window = fakeWindow;
  g.document = fakeDocument;
  try {
    writeSelectedHomeCorridorForSlot("STL:LST", {
      reversed: false,
      nowMs: morningUtc,
    });
    writeSelectedHomeCorridorForSlot("STL:LST", {
      reversed: true,
      nowMs: eveningUtc,
    });
    assert.equal(
      storage.get(SELECTED_CORRIDOR_SLOTS_STORAGE_KEY),
      "0=STL:LST,2=STL:LST:r",
    );
    assert.equal(
      decodeURIComponent(cookies.get(SELECTED_CORRIDOR_SLOTS_COOKIE_NAME) ?? ""),
      "0=STL:LST,2=STL:LST:r",
    );
    assert.deepEqual(readSelectedHomeCorridorSlots(), {
      0: { key: "STL:LST", reversed: false },
      2: { key: "STL:LST", reversed: true },
    });

    // Removing the journey purges it across all slots
    removeVisitedRailItem({
      kind: "journey",
      fromCode: "STL",
      fromName: "Southall",
      toCode: "LST",
      toName: "London Liverpool Street",
    });
    assert.deepEqual(readSelectedHomeCorridorSlots(), {});
    assert.equal(cookies.has(SELECTED_CORRIDOR_SLOTS_COOKIE_NAME), false);

    writeSelectedHomeCorridor(null);
  } finally {
    if (prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = prevWindow;
    }
    if (prevDocument === undefined) {
      delete g.document;
    } else {
      g.document = prevDocument;
    }
  }
});
