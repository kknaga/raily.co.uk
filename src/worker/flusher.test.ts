import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMissingRouteRows,
  collectUniqueRoutePairs,
  isValidServiceForDb,
} from "./flusher";
import type { ActiveStopState } from "./state-store";

function makeStop(stopSeq: number, tiploc: string, stopType: "OR" | "IP" | "DT"): ActiveStopState {
  return {
    stopSeq,
    tiploc,
    stopType,
    scheduledArr: null,
    scheduledDep: null,
    actualArr: null,
    actualDep: null,
    delayArrMin: null,
    delayDepMin: null,
    platform: null,
    isCancelled: false,
    loadingPct: null,
  };
}

test("buildMissingRouteRows still emits missing routes when existing routes table is larger than batch", () => {
  // Regression test for the bug where `pairMap.size > routeIdByPair.size`
  // prevented creating any new route once the DB already had > batch.size routes.
  const pairMap = collectUniqueRoutePairs([
    { originTiploc: "PADTON", destTiploc: "RDNGSTN" },
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
    { originTiploc: "HTRWTM5", destTiploc: "SHENFLD" },
    // Duplicate in same batch should be deduplicated
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
  ]);

  const existingRouteIdByPair = new Map<string, number>([
    ["PADTON|RDNGSTN", 1],
    ["EUSTON|MANPIC", 2],
    ["KNGX|EDINBUR", 3],
    ["WATRLMN|WOKING", 4],
    ["STFD|STFD", 5],
  ]);

  const existingSlugs = new Set<string>([
    "london-paddington-to-reading",
    "london-euston-to-manchester-piccadilly",
    "london-kings-cross-to-edinburgh",
    "waterloo-main-to-woking",
    "stratford-london-to-stratford-london",
  ]);

  const missing = buildMissingRouteRows(pairMap, existingRouteIdByPair, existingSlugs);
  assert.equal(missing.length, 2);
  assert.equal(missing[0].originTiploc, "RDNGSTN");
  assert.equal(missing[0].destTiploc, "ABWDXR");
  assert.equal(missing[0].isCircular, false);
  assert.equal(missing[0].originName, "Reading");
  assert.equal(missing[0].destName, "Abbey Wood El");

  assert.equal(missing[1].originTiploc, "HTRWTM5");
  assert.equal(missing[1].destTiploc, "SHENFLD");
  assert.equal(missing[1].isCircular, false);
});

test("buildMissingRouteRows handles slug collisions and circular route detection", () => {
  const pairMap = collectUniqueRoutePairs([
    { originTiploc: "RDNGSTN", destTiploc: "ABWDXR" },
    { originTiploc: "GLGC", destTiploc: "GLGC" },
  ]);
  const existingRouteIdByPair = new Map<string, number>();
  const existingSlugs = new Set<string>(["reading-to-abbey-wood-el"]);

  const missing = buildMissingRouteRows(pairMap, existingRouteIdByPair, existingSlugs);
  assert.equal(missing.length, 2);
  assert.equal(missing[0].slug, "reading-to-abbey-wood-el-rdngstn-abwdxr");
  assert.equal(missing[0].isCircular, false);
  assert.equal(missing[1].isCircular, true);
});

test("isValidServiceForDb rejects UNK, <2 stop services, and <3 stop circular services", () => {
  assert.equal(
    isValidServiceForDb({
      tocCode: "XR",
      originTiploc: "RDNGSTN",
      destTiploc: "ABWDXR",
      stops: [makeStop(0, "RDNGSTN", "OR"), makeStop(1, "ABWDXR", "DT")],
    }),
    true,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "UNK",
      originTiploc: "RDNGSTN",
      destTiploc: "ABWDXR",
      stops: [makeStop(0, "RDNGSTN", "OR"), makeStop(1, "ABWDXR", "DT")],
    }),
    false,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "XR",
      originTiploc: "STFD",
      destTiploc: "STFD",
      stops: [makeStop(0, "STFD", "OR"), makeStop(1, "STFD", "DT")],
    }),
    false,
  );

  assert.equal(
    isValidServiceForDb({
      tocCode: "SR",
      originTiploc: "GLGC",
      destTiploc: "GLGC",
      stops: [
        makeStop(0, "GLGC", "OR"),
        makeStop(1, "CATHCRT", "IP"),
        makeStop(2, "GLGC", "DT"),
      ],
    }),
    true,
  );
});
