import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getStationMatchRank, searchStations } from "@/lib/rail/stations";

describe("raily forgiving station search", () => {
  it("preserves exact CRS rank 0 invariant", () => {
    const pad = searchStations("PAD", 5, { passengerOnly: true });
    assert.equal(pad[0]?.crs, "PAD");
    assert.equal(getStationMatchRank(pad[0]!, "PAD", true), 0);

    const kgx = searchStations("KGX", 5, { passengerOnly: true });
    assert.equal(kgx[0]?.crs, "KGX");
    assert.equal(getStationMatchRank(kgx[0]!, "KGX", true), 0);
  });

  it("matches apostrophes, periods, saint/st, hyphens, ampersands, and compact names", () => {
    for (const q of ["kings cross", "king's cross", "kingscross"]) {
      const hits = searchStations(q, 5, { passengerOnly: true });
      assert.equal(hits[0]?.crs, "KGX", `Failed for "${q}", got ${hits[0]?.name}`);
    }
    for (const q of ["st. pancras", "st pancras", "saint pancras", "stpancras"]) {
      const hits = searchStations(q, 5, { passengerOnly: true });
      assert.equal(hits[0]?.crs, "STP", `Failed for "${q}", got ${hits[0]?.name}`);
    }
    assert.equal(
      searchStations("stratford upon avon", 5, { passengerOnly: true })[0]?.crs,
      "SAV",
    );
    assert.equal(
      searchStations("harrow and wealdstone", 5, { passengerOnly: true })[0]?.crs,
      "HRW",
    );
  });

  it("falls back to Damerau-Levenshtein fuzzy matching for common station typos", () => {
    // Both Paignton (PGN) and London Paddington (PAD) are distance 1 from "padngton";
    // /api/stations breaks fuzzy ties by live station volume so PAD ranks #1 in prod.
    assert.ok(
      searchStations("padngton", 5, { passengerOnly: true }).some(
        (s) => s.crs === "PAD",
      ),
    );
    assert.equal(searchStations("eustn", 5, { passengerOnly: true })[0]?.crs, "EUS");
    assert.equal(searchStations("wterloo", 5, { passengerOnly: true })[0]?.crs, "WAT");
    assert.ok(
      searchStations("manchster", 5, { passengerOnly: true }).some(
        (s) => s.crs === "MAN",
      ),
    );
    assert.ok(
      searchStations("birmigham", 5, { passengerOnly: true }).some(
        (s) => s.crs === "BHM",
      ),
    );
    assert.ok(
      searchStations("edinbrugh", 5, { passengerOnly: true }).some(
        (s) => s.crs === "EDB",
      ),
    );
    assert.ok(
      searchStations("kings cros", 5, { passengerOnly: true }).some(
        (s) => s.crs === "KGX",
      ),
    );
    const padRank = getStationMatchRank(
      { name: "London Paddington", crs: "PAD", tiploc: "PADTON" },
      "padngton",
      true,
    );
    assert.equal(padRank, 5);
  });
});
