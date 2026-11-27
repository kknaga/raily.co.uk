import assert from "node:assert/strict";
import test from "node:test";
import { computeDelayRepay, resolveOperator } from "./operators";
import { resolveReason } from "./reasons";
import { buildRouteSlug, resolveStation, searchStations } from "./stations";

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
