import assert from "node:assert/strict";
import test from "node:test";
import {
  CROWDING_CITIES,
  DEFAULT_CROWDING_CITY_ID,
  getCityTiplocs,
  resolveCrowdingCity,
} from "./cities";

test("resolveCrowdingCity defaults to London when omitted or blank", () => {
  assert.equal(resolveCrowdingCity().id, DEFAULT_CROWDING_CITY_ID);
  assert.equal(resolveCrowdingCity(null).id, "london");
  assert.equal(resolveCrowdingCity("   ").id, "london");
});

test("resolveCrowdingCity falls back to London for unknown city IDs", () => {
  assert.equal(resolveCrowdingCity("atlantis").id, "london");
});

test("resolveCrowdingCity matches city IDs case-insensitively", () => {
  assert.equal(resolveCrowdingCity("BRIGHTON").id, "brighton");
  assert.equal(resolveCrowdingCity("  Reading ").id, "reading");
});

test("every configured city expands to a non-empty deduplicated TIPLOC list", () => {
  assert.equal(CROWDING_CITIES[0].id, "london");
  for (const city of CROWDING_CITIES) {
    const tiplocs = getCityTiplocs(city);
    assert.ok(tiplocs.length > 0, `expected TIPLOCs for ${city.id}`);
    assert.equal(
      new Set(tiplocs).size,
      tiplocs.length,
      `expected unique TIPLOCs for ${city.id}`,
    );
  }
  const londonTiplocs = new Set(getCityTiplocs(resolveCrowdingCity("london")));
  assert.ok(londonTiplocs.has("PADTLL"));
  assert.ok(londonTiplocs.has("VICTRIC"));
  assert.ok(londonTiplocs.has("BONDST"));
});
