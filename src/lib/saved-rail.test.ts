import assert from "node:assert/strict";
import test from "node:test";
import { parseCommuteCookie, savedItemKey } from "./saved-rail";

test("parseCommuteCookie parses valid FROM:TO pairs and rejects invalid values", () => {
  assert.deepEqual(parseCommuteCookie("stl:lst"), {
    fromCode: "STL",
    toCode: "LST",
  });
  assert.deepEqual(parseCommuteCookie(encodeURIComponent("PAD:LST")), {
    fromCode: "PAD",
    toCode: "LST",
  });
  assert.equal(parseCommuteCookie("STL:STL"), null);
  assert.equal(parseCommuteCookie("invalid"), null);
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
