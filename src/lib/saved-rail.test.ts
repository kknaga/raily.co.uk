import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCommuteCookie,
  parseHomeCommuteCookie,
  parseTripsCookie,
  rankHomeLines,
  savedItemKey,
  savedTripKey,
  serializeTripsCookie,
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

  const ranked = rankHomeLines([pinnedNonDefault, pinnedDefault], visited, 5);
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
