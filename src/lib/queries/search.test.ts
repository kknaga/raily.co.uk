import assert from "node:assert/strict";
import test from "node:test";
import { parseStationPairQuery } from "./search";

test("parseStationPairQuery parses station pairs with 'to', arrows, and spaced hyphens", () => {
  const padRdg = parseStationPairQuery("Paddington to Reading");
  assert.ok(padRdg);
  assert.equal(padRdg.from.crs, "PAD");
  assert.equal(padRdg.to.crs, "RDG");

  const arrowPair = parseStationPairQuery("EUS -> MAN");
  assert.ok(arrowPair);
  assert.equal(arrowPair.from.crs, "EUS");
  assert.equal(arrowPair.to.crs, "MAN");

  const unicodeArrow = parseStationPairQuery("KGX → YRK");
  assert.ok(unicodeArrow);
  assert.equal(unicodeArrow.from.crs, "KGX");
  assert.equal(unicodeArrow.to.crs, "YRK");

  const spacedHyphen = parseStationPairQuery("Edinburgh Waverley - Glasgow Queen Street");
  assert.ok(spacedHyphen);
  assert.equal(spacedHyphen.from.crs, "EDB");
  assert.equal(spacedHyphen.to.crs, "GLQ");
});

test("parseStationPairQuery ignores single hyphenated stations, unknown codes, and same-station pairs", () => {
  assert.equal(parseStationPairQuery("Stratford-upon-Avon"), null);
  assert.equal(parseStationPairQuery("Stoke-on-Trent"), null);
  assert.equal(parseStationPairQuery("Paddington to Paddington"), null);
  assert.equal(parseStationPairQuery("PAD to XYZ"), null);
  assert.equal(parseStationPairQuery("PAD"), null);
});
