import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  computeDelayRepay,
  getAllOperators,
  getCanonicalOperators,
  isExcludedToc,
  isFutureService,
  resolveOperator,
} from "./operators";
import { isPlausibleFormation } from "./consist-validation";
import { computeAdaptiveOperatorMinRuns } from "../queries/leaderboards";
import { resolveReason } from "./reasons";
import {
  buildRouteSlug,
  getTiplocsForStationCode,
  resolveStation,
  resolveStationFromQuery,
  searchStations,
} from "./stations";

test("resolveStation resolves key UK TIPLOCs and falls back gracefully", () => {
  const pad = resolveStation("padton");
  assert.equal(pad.name, "London Paddington");
  assert.equal(pad.crs, "PAD");
  assert.equal(pad.known, true);

  const did = resolveStation("DIDCOTP");
  assert.equal(did.name, "Didcot Parkway");
  assert.equal(did.crs, "DID");

  const ach = resolveStation("ACHILCK");
  assert.equal(ach.name, "Auchinleck");
  assert.equal(ach.crs, "AUK");

  const mnc = resolveStation("MNCRPIC");
  assert.equal(mnc.name, "Manchester Piccadilly");
  assert.equal(mnc.crs, "MAN");

  const nwm = resolveStation("NWMILSC");
  assert.equal(nwm.name, "New Mills Central");
  assert.equal(nwm.crs, "NMC");

  const chn = resolveStation("CHNLY");
  assert.equal(chn.name, "Chinley");
  assert.equal(chn.crs, "CLY");

  assert.equal(resolveReason(999999), null);

  const unknown = resolveStation("XYZJN99");
  assert.equal(unknown.known, false);
  assert.equal(unknown.name, "XYZJN99");
});

test("buildRouteSlug generates clean SEO route slugs", () => {
  assert.equal(
    buildRouteSlug("PADTON", "DIDCOTP"),
    "london-paddington-to-didcot-parkway",
  );
});

test("searchStations matches CRS and station name prefixes", () => {
  const res = searchStations("PAD");
  assert.ok(res.some((r) => r.crs === "PAD"));

  const padPassenger = searchStations("Paddington", 5, { passengerOnly: true });
  assert.equal(padPassenger[0]?.crs, "PAD");
  assert.ok(padPassenger.every((r) => r.crs !== null));

  const kgxPassenger = searchStations("King's Cross", 5, { passengerOnly: true });
  assert.equal(kgxPassenger[0]?.crs, "KGX");

  const yorkPassenger = searchStations("York", 5, { passengerOnly: true });
  assert.equal(yorkPassenger[0]?.crs, "YRK");
  assert.ok(!yorkPassenger.some((r) => r.name.includes("Signal")));

  assert.equal(resolveStationFromQuery("London Paddington")?.crs, "PAD");
  assert.equal(resolveStationFromQuery("EUS")?.crs, "EUS");
});

test("computeDelayRepay enforces TOC-specific thresholds", () => {
  const gwr18 = computeDelayRepay(18, false, "GW");
  assert.equal(gwr18.tier, "15");
  assert.equal(gwr18.eligible, true);

  const lner20 = computeDelayRepay(20, false, "EC");
  assert.equal(lner20.tier, "15");
  assert.equal(lner20.eligible, false);
  assert.equal(resolveOperator("EC").delayRepayMin, 30);

  const lner35 = computeDelayRepay(35, false, "EC");
  assert.equal(lner35.tier, "30");
  assert.equal(lner35.eligible, true);
});

test("resolveOperator assigns ORR PPM sector thresholds", () => {
  assert.equal(resolveOperator("VT").ppmThresholdMin, 10);
  assert.equal(resolveOperator("EC").ppmThresholdMin, 10);
  assert.equal(resolveOperator("XC").ppmThresholdMin, 10);
  assert.equal(resolveOperator("GW").ppmThresholdMin, 10);

  assert.equal(resolveOperator("SW").ppmThresholdMin, 5);
  assert.equal(resolveOperator("TL").ppmThresholdMin, 5);
  assert.equal(resolveOperator("SR").ppmThresholdMin, 5);
  assert.equal(resolveOperator("NT").ppmThresholdMin, 5);
});

test("all operators have valid local SVG logos and canonical codes", () => {
  const all = getAllOperators();
  assert.ok(all.length >= 37);

  for (const op of all) {
    assert.ok(op.logoPath, `Missing logoPath for ${op.code} (${op.name})`);
    const diskPath = path.join(process.cwd(), "public", op.logoPath.replace(/^\//, ""));
    assert.ok(fs.existsSync(diskPath), `Logo file missing on disk: ${diskPath}`);
    const svg = fs.readFileSync(diskPath, "utf8");
    assert.match(svg, /<svg\b/i, `${op.logoPath} must contain <svg`);
    assert.match(svg, /viewBox=/i, `${op.logoPath} must define viewBox`);
  }

  const lf = resolveOperator("LF");
  assert.equal(lf.name, "Lumo");
  assert.equal(lf.ppmThresholdMin, 10);

  const lt = resolveOperator("LT");
  assert.equal(lt.name, "London Underground");
  assert.equal(lt.ppmThresholdMin, 5);

  const tw = resolveOperator("TW");
  assert.equal(tw.name, "Tyne and Wear Metro");
  assert.equal(tw.ppmThresholdMin, 5);

  const canonical = getCanonicalOperators();
  const names = canonical.map((op) => op.name);
  assert.equal(new Set(names).size, names.length);

  assert.equal(resolveOperator("ZZ").logoPath, null);
});

test("London hub TIPLOC overrides unify Waterloo, Victoria, London Bridge, Clapham Junction, and St Pancras", () => {
  assert.deepEqual(resolveStation("WATRLMN"), {
    tiploc: "WATRLMN",
    name: "London Waterloo",
    crs: "WAT",
    known: true,
  });
  assert.equal(resolveStation("WATRLOW").crs, "WAT");
  assert.equal(resolveStation("VICTRIC").crs, "VIC");
  assert.equal(resolveStation("VICTRIE").crs, "VIC");
  assert.equal(resolveStation("LNDNBDC").crs, "LBG");
  assert.equal(resolveStation("LNDNBDE").crs, "LBG");
  assert.equal(resolveStation("CLPHMJC").crs, "CLJ");
  assert.equal(resolveStation("CLPHMJM").crs, "CLJ");
  assert.equal(resolveStation("CLPHMJW").crs, "CLJ");
  assert.equal(resolveStation("STPXBOX").crs, "STP");
  assert.equal(resolveStation("STPADOM").crs, "STP");

  const watTiplocs = getTiplocsForStationCode("WAT");
  assert.ok(watTiplocs.includes("WATRLOO"));
  assert.ok(watTiplocs.includes("WATRLMN"));
  assert.ok(watTiplocs.includes("WATRLOW"));

  const vicTiplocs = getTiplocsForStationCode("VIC");
  assert.ok(vicTiplocs.includes("VICTRIA"));
  assert.ok(vicTiplocs.includes("VICTRIC"));
  assert.ok(vicTiplocs.includes("VICTRIE"));

  const lbgTiplocs = getTiplocsForStationCode("LBG");
  assert.ok(lbgTiplocs.includes("LNDNBDG"));
  assert.ok(lbgTiplocs.includes("LNDNBDC"));
  assert.ok(lbgTiplocs.includes("LNDNBDE"));

  const cljTiplocs = getTiplocsForStationCode("CLJ");
  assert.ok(cljTiplocs.includes("CLPHMJN"));
  assert.ok(cljTiplocs.includes("CLPHMJC"));
  assert.ok(cljTiplocs.includes("CLPHMJW"));
});

test("excluded TOCs, Delay Repay non-participants, future-service checks, adaptive min runs, and formation limits", () => {
  assert.equal(isExcludedToc("SJ"), true);
  assert.equal(isExcludedToc("UNK"), true);
  assert.equal(isExcludedToc("XC"), false);

  const sjCancel = computeDelayRepay(null, true, "SJ");
  assert.equal(sjCancel.eligible, false);
  assert.equal(sjCancel.tier, "none");

  const unknownCancel = computeDelayRepay(90, false, "ZZ");
  assert.equal(unknownCancel.eligible, false);
  assert.equal(unknownCancel.tier, "none");

  const now = new Date("2026-11-28T16:30:00Z");
  assert.equal(isFutureService("2026-11-29", "2026-11-29T09:00:00Z", now), true);
  assert.equal(isFutureService("2026-11-28", "2026-11-28T18:00:00Z", now), true);
  assert.equal(isFutureService("2026-11-28", "2026-11-28T15:00:00Z", now), false);
  assert.equal(isFutureService("2026-11-27", null, now), false);

  assert.equal(computeAdaptiveOperatorMinRuns(300, "7d"), 1);
  assert.equal(computeAdaptiveOperatorMinRuns(1500, "7d"), 5);
  assert.equal(computeAdaptiveOperatorMinRuns(5000, "24h"), 15);
  assert.equal(computeAdaptiveOperatorMinRuns(5000, "7d"), 25);

  assert.equal(
    isPlausibleFormation({ carriageCount: 20, totalSeats: 1448, trainClass: "Class 730" }),
    false,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 10, totalSeats: 720, trainClass: "Class 730" }),
    true,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 12, totalSeats: 950, trainClass: "Class 700" }),
    true,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 16, totalSeats: 500, tocCode: "CS", trainClass: "Class 92" }),
    true,
  );
});
