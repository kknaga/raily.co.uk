import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_UK_CITY_ID,
  CROWDING_CITIES,
  DEFAULT_CROWDING_CITY_ID,
  SITE_CITIES,
  getCityTiplocs,
  getSiteCityById,
  matchesCityRouteOrService,
  parseSiteCityId,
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
  for (const city of SITE_CITIES) {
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

test("parseSiteCityId and getSiteCityById default to all UK", () => {
  assert.equal(parseSiteCityId(), ALL_UK_CITY_ID);
  assert.equal(parseSiteCityId(null), "all");
  assert.equal(parseSiteCityId("  "), "all");
  assert.equal(parseSiteCityId("unknown"), "all");
  assert.equal(parseSiteCityId("MANCHESTER"), "manchester");
  assert.equal(getSiteCityById("all"), null);
  assert.equal(getSiteCityById("unknown"), null);
  assert.equal(getSiteCityById("brighton")?.code, "BTN");
});

test("matchesCityRouteOrService matches city termini and labels cleanly", () => {
  const london = getSiteCityById("london")!;
  const manchester = getSiteCityById("manchester")!;
  const brighton = getSiteCityById("brighton")!;

  assert.equal(
    matchesCityRouteOrService(london, {
      originName: "Southall",
      destName: "London Liverpool Street",
    }),
    true,
  );
  assert.equal(
    matchesCityRouteOrService(london, {
      originName: "Manchester Piccadilly",
      destName: "Leeds",
    }),
    false,
  );
  assert.equal(
    matchesCityRouteOrService(manchester, {
      originName: "Manchester Piccadilly",
      destName: "Leeds",
    }),
    true,
  );
  assert.equal(
    matchesCityRouteOrService(brighton, {
      originName: "Hove",
      destName: "Littlehampton",
    }),
    true,
  );
  assert.equal(
    matchesCityRouteOrService(brighton, {
      originName: "York",
      destName: "Leeds",
    }),
    false,
  );
});
