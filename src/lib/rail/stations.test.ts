import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  addCalendarDays,
  computeDelayRepay,
  getAllOperators,
  getCanonicalOperators,
  isExcludedToc,
  isFutureService,
  resolveOperator,
} from "./operators";
import {
  isPlausibleCarriageCount,
  isPlausibleFormation,
  isPlausibleSeatCount,
} from "./consist-validation";
import {
  computeAdaptiveFleetMinRuns,
  computeAdaptiveOperatorMinRuns,
} from "../queries/leaderboards";
import { resolveReason } from "./reasons";
import {
  buildRouteSlug,
  getTiplocsForStationCode,
  isClosedStationCrs,
  isNationalRailCrs,
  isNonRailLocation,
  isOperationalNonStation,
  resolveStation,
  resolveStationByCode,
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

  const achh = resolveStation("ACHHSHL");
  assert.equal(achh.name, "Achnashellach");
  assert.equal(achh.crs, "ACH");

  // 2025-2026 opened stations
  assert.equal(resolveStationByCode("BPA")?.name, "Beaulieu Park");
  assert.equal(resolveStationByCode("OKI")?.name, "Okehampton Interchange");
  assert.equal(resolveStationByCode("BGY")?.name, "Balgray");
  assert.equal(resolveStationByCode("BBZ")?.name, "Bristol Brabazon");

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
  assert.equal(
    searchStations("Southall station", 5, { passengerOnly: true })[0]?.crs,
    "STL",
  );
  assert.equal(
    searchStations("Liverpool Street Station", 5, { passengerOnly: true })[0]?.crs,
    "LST",
  );
  assert.equal(
    searchStations("London Liverpool Street", 5, { passengerOnly: true })[0]?.crs,
    "LST",
  );
  assert.equal(
    searchStations("lon liv", 5, { passengerOnly: true })[0]?.crs,
    "LST",
  );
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
  assert.ok(all.length >= 28);
  assert.ok(all.every((op) => !isExcludedToc(op.code)));

  for (const op of all) {
    assert.ok(op.logoPath, `Missing logoPath for ${op.code} (${op.name})`);
    const diskPath = path.join(process.cwd(), "public", op.logoPath.replace(/^\//, ""));
    assert.ok(fs.existsSync(diskPath), `Logo file missing on disk: ${diskPath}`);
    const svg = fs.readFileSync(diskPath, "utf8");
    assert.match(svg, /<svg\b/i, `${op.logoPath} must contain <svg`);
    assert.match(svg, /viewBox=/i, `${op.logoPath} must define viewBox`);
  }

  const lf = resolveOperator("LF");
  assert.equal(lf.name, "Lumo (West Coast)");
  assert.equal(lf.ppmThresholdMin, 10);

  const ld = resolveOperator("LD");
  assert.equal(ld.name, "Lumo (East Coast)");
  assert.equal(ld.ppmThresholdMin, 10);

  const wm = resolveOperator("WM");
  assert.equal(wm.code, "LM");
  assert.equal(wm.name, "West Midlands Trains");

  const ga = resolveOperator("GA");
  assert.equal(ga.code, "LE");

  const lt = resolveOperator("LT");
  assert.equal(lt.name, "London Underground");
  assert.equal(lt.ppmThresholdMin, 5);
  assert.equal(lt.participatesInDelayRepay, false);

  const tw = resolveOperator("TW");
  assert.equal(tw.name, "Tyne and Wear Metro");
  assert.equal(tw.ppmThresholdMin, 5);
  assert.equal(tw.participatesInDelayRepay, false);

  const es = resolveOperator("ES");
  assert.equal(es.name, "Eurostar");
  assert.equal(es.participatesInDelayRepay, false);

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

  assert.equal(computeAdaptiveFleetMinRuns(300, "7d"), 1);
  assert.equal(computeAdaptiveFleetMinRuns(1500, "7d"), 5);
  assert.equal(computeAdaptiveFleetMinRuns(5000, "24h"), 20);
  assert.equal(computeAdaptiveFleetMinRuns(5000, "7d"), 25);

  assert.equal(
    isPlausibleFormation({ carriageCount: 1, totalSeats: 23, trainClass: "Class 139" }),
    true,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 2, totalSeats: 46, trainClass: "Class 139" }),
    false,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 12, totalSeats: 704, trainClass: "Class 745" }),
    true,
  );
  assert.equal(
    isPlausibleFormation({ carriageCount: 13, totalSeats: 760, trainClass: "Class 745" }),
    false,
  );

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
  assert.equal(
    isPlausibleFormation({ carriageCount: 20, totalSeats: 900, tocCode: "ES", trainClass: "Class 373" }),
    true,
  );
});

test("station search filtering, official reasons, DST calendar arithmetic, and cancellation Delay Repay", () => {
  assert.equal(isNationalRailCrs("PAD"), true);
  assert.equal(isNationalRailCrs("AMS"), false);
  assert.equal(isNationalRailCrs("ARP"), false);

  const amsSearch = searchStations("Amsterdam", 10, { passengerOnly: true });
  assert.equal(amsSearch.some((s) => s.crs === "AMS"), false);

  const alvSearch = searchStations("Alvechurch", 10, { passengerOnly: true });
  assert.equal(alvSearch[0]?.crs, "ALV");
  assert.equal(alvSearch.some((s) => s.name.includes("Pub")), false);

  assert.equal(resolveStationByCode("WAT")?.tiploc, "WATRLOO");
  assert.equal(resolveStationByCode("BHM")?.tiploc, "BHAMNWS");
  assert.equal(resolveStationByCode("GLQ")?.tiploc, "GLGQHL");

  for (const code of [100, 112, 180, 511, 574, 803, 911]) {
    const lateText = resolveReason(code, "late");
    const cancelText = resolveReason(code, "cancel");
    assert.ok(lateText && lateText.length > 3, `Expected late reason ${code}`);
    assert.ok(cancelText && cancelText.length > 3, `Expected cancel reason ${code}`);
  }

  // UK clock transitions (spring forward 2026-03-29, autumn fall-back 2026-10-25)
  assert.equal(addCalendarDays("2026-03-28", 1), "2026-03-29");
  assert.equal(addCalendarDays("2026-03-29", 1), "2026-03-30");
  assert.equal(addCalendarDays("2026-10-25", 1), "2026-10-26");
  assert.equal(addCalendarDays("2026-10-26", -1), "2026-10-25");

  assert.equal(isExcludedToc("LT"), true);
  assert.equal(isExcludedToc("TW"), true);
  assert.equal(isExcludedToc("ES"), true);
  assert.equal(computeDelayRepay(90, false, "ES").eligible, false);
  assert.equal(computeDelayRepay(null, true, "GW").tier, "cancelled");
  assert.equal(computeDelayRepay(null, true, "GW").eligible, true);

  assert.equal(resolveStation("RDNG4AB").crs, "RDG");
  assert.equal(resolveStation("RICHNLL").crs, "RMD");
  assert.equal(resolveStation("WATFJDC").crs, "WFJ");
  assert.equal(resolveStation("STRBDG1").crs, "SBJ");
  assert.equal(resolveStation("NEWXGEL").crs, "NXG");
  assert.equal(resolveStation("NWCRELL").crs, "NWX");
  assert.equal(resolveStation("BUSHYDC").crs, "BSH");
  assert.equal(resolveStation("HROWDC").crs, "HRW");
  assert.equal(resolveStation("WMBYDC").crs, "WMB");
  assert.deepEqual(resolveStation("NRHFILT"), {
    tiploc: "NRHFILT",
    name: "Bristol Brabazon",
    crs: "BBZ",
    known: true,
  });
  assert.equal(resolveStationByCode("BBZ")?.tiploc, "NRHFILT");
  assert.ok(getTiplocsForStationCode("BBZ").includes("NRHFILT"));

  assert.equal(isOperationalNonStation("PUDGMLL"), true);
  assert.equal(isOperationalNonStation("BOWJ"), true);
  assert.equal(isOperationalNonStation("PETSWDJ"), true);
  assert.equal(isOperationalNonStation("FRSTGTJ"), true);
  assert.equal(isOperationalNonStation("SHCKLGJ"), true);
  assert.equal(isOperationalNonStation("CLPHMJN"), false);
  assert.equal(isOperationalNonStation("WATFDJ"), false);
  assert.equal(isOperationalNonStation("UNKNOWN99"), false);

  assert.equal(isNonRailLocation("EDINAIR"), true);
  assert.equal(isNonRailLocation("EMPKAIR"), true);
  assert.equal(isNonRailLocation("STALBUS"), true);
  assert.equal(isNonRailLocation("HATFBUS"), true);
  assert.equal(isNonRailLocation("DUNSTBL"), true);
  assert.equal(isNonRailLocation("GTWK"), false);
  assert.equal(isNonRailLocation("MNCRPIC"), false);
  assert.equal(isNonRailLocation("WATRLOO"), false);

  assert.deepEqual(computeDelayRepay(null, true, "LO"), {
    tier: "cancelled",
    eligible: true,
    thresholdMin: 30,
  });
  assert.deepEqual(computeDelayRepay(null, true, "XR"), {
    tier: "cancelled",
    eligible: true,
    thresholdMin: 30,
  });
  assert.equal(computeDelayRepay(null, true, "GW").eligible, true);
  assert.equal(computeDelayRepay(null, true, "LT").eligible, false);

  assert.equal(isOperationalNonStation("TAYBDGS"), true);
  assert.equal(isOperationalNonStation("NTNB"), true);
  assert.equal(isOperationalNonStation("MADELEY"), true);
  assert.equal(isOperationalNonStation("SHRWBAF"), true);
  assert.equal(isClosedStationCrs("RVN"), true);
  assert.equal(isClosedStationCrs("TEA"), true);
  assert.equal(isClosedStationCrs("SNT"), true);
  assert.equal(isClosedStationCrs("PAD"), false);

  assert.deepEqual(resolveStation("UPMNSP6"), {
    tiploc: "UPMNSP6",
    name: "Upminster",
    crs: "UPM",
    known: true,
  });
  assert.ok(getTiplocsForStationCode("UPM").includes("UPMNSP6"));
  assert.deepEqual(resolveStation("BCKNMJC"), {
    tiploc: "BCKNMJC",
    name: "Beckenham Junction",
    crs: "BKJ",
    known: true,
  });
  assert.ok(getTiplocsForStationCode("BKJ").includes("BCKNMJC"));

  assert.equal(resolveStation("WLSDJHL").crs, "WIJ");
  assert.equal(resolveStation("WLSDNJL").crs, "WIJ");
  assert.equal(resolveStation("HIGHBYA").crs, "HHY");
  assert.equal(resolveStation("HIGHBYE").crs, "HHY");
  assert.equal(resolveStation("WEYBDGB").crs, "WYB");
  assert.equal(resolveStation("HTRWAPT").name, "Heathrow Terminals 2 & 3");
  assert.equal(resolveStation("HTRWTM4").name, "Heathrow Terminal 4");
  assert.equal(resolveStation("HTRWTM5").name, "Heathrow Terminal 5");

  assert.equal(resolveStationByCode("WJH")?.crs, "WIJ");
  assert.equal(resolveStationByCode("WJL")?.crs, "WIJ");
  assert.equal(resolveStationByCode("HII")?.crs, "HHY");
  assert.equal(resolveStationByCode("XHZ")?.crs, "HHY");

  assert.equal(resolveOperator("XR").publishesLoading, true);
  assert.equal(resolveOperator("CH").publishesLoading, true);

  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 4,
      totalSeats: 160,
      trainClass: "Class 450",
    }),
    false,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 4,
      totalSeats: 260,
      trainClass: "Class 450",
    }),
    true,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 3,
      totalSeats: 150,
      trainClass: "Class 166",
    }),
    false,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 3,
      totalSeats: 200,
      trainClass: "Class 166",
    }),
    true,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 4,
      totalSeats: 120,
      trainClass: "Class 755",
    }),
    true,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 16,
      totalSeats: 300,
      tocCode: "CS",
    }),
    true,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 2,
      totalSeats: 83,
      trainClass: "Class 158",
    }),
    false,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 2,
      totalSeats: 124,
      trainClass: "Class 158",
    }),
    true,
  );
  assert.equal(
    isPlausibleSeatCount({
      carriageCount: 2,
      totalSeats: 138,
      trainClass: "Class 158",
    }),
    true,
  );
  assert.equal(isPlausibleCarriageCount(1, "AW", "Class 67"), false);
  assert.equal(isPlausibleCarriageCount(5, "AW", "Class 67"), true);
  assert.equal(isPlausibleCarriageCount(7, "AW", "Class 67"), false);
  assert.equal(isPlausibleCarriageCount(5, "CH", "Class 68"), true);
  assert.equal(isPlausibleCarriageCount(9, "TP", "Class 185"), false);
  assert.equal(isPlausibleCarriageCount(6, "TP", "Class 185"), true);
  assert.equal(isPlausibleCarriageCount(4, "SR", "Class 320"), false);
  assert.equal(isPlausibleCarriageCount(6, "SR", "Class 320"), true);
  assert.equal(isPlausibleCarriageCount(10, "LE", "Class 745"), false);
  assert.equal(isPlausibleCarriageCount(12, "LE", "Class 745"), true);
  assert.equal(isPlausibleCarriageCount(9, "EM", "Class 170"), false);
  assert.equal(isPlausibleCarriageCount(12, "XC", "Class 220"), false);
  assert.equal(isPlausibleCarriageCount(9, "XC", "Class 220"), true);
  assert.equal(isPlausibleCarriageCount(11, "LE", "Class 755"), true);
  assert.equal(isPlausibleCarriageCount(9, "SN", "Class 171"), true);
  assert.equal(isPlausibleCarriageCount(6, "LF", "Class 222"), true);
});

test("split-station TIPLOC overrides unify HS1/Merseyrail/regional stations and reject operational points", () => {
  const expected: Array<[string, string, string]> = [
    ["WDON", "Wimbledon", "WIM"],
    ["STFORDI", "Stratford International", "SFA"],
    ["EBSFLTI", "Ebbsfleet International", "EBD"],
    ["ASHFKI", "Ashford International", "AFK"],
    ["MORFNL", "Moorfields", "MRF"],
    ["ALERTN", "Liverpool South Parkway", "LPY"],
    ["LVRPLSL", "Liverpool Lime Street", "LIV"],
    ["LVRPLCL", "Liverpool Central", "LVC"],
    ["PKHMRYC", "Peckham Rye", "PMR"],
    ["CNNBELL", "Canonbury", "CNN"],
    ["GALTILL", "Smethwick Galton Bridge", "SGB"],
    ["TMWTHHL", "Tamworth", "TAM"],
    ["LCHTTVH", "Lichfield Trent Valley", "LTV"],
    ["SHOTTHL", "Shotton", "SHT"],
    ["WORCPHL", "Worcestershire Parkway", "WOP"],
    ["RTFDLL", "Retford", "RET"],
    ["ABDARAR", "Aberdare", "ABA"],
  ];
  for (const [tiploc, name, crs] of expected) {
    const res = resolveStation(tiploc);
    assert.equal(res.known, true, `${tiploc} should be known`);
    assert.equal(res.name, name);
    assert.equal(res.crs, crs);
  }
  assert.equal(isOperationalNonStation("WATRLWC"), true);
  assert.equal(isOperationalNonStation("PRNCSTG"), true);
  assert.equal(isOperationalNonStation("STCR"), false);
});
