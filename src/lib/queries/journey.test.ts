import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { computeDelayRepay } from "../rail/operators";
import {
  summarizeJourneyServices,
  type JourneyServiceRow,
} from "./journey";

function makeRow(overrides: Partial<JourneyServiceRow>): JourneyServiceRow {
  return {
    rid: "202611280001",
    uid: "A00001",
    headcode: "1A01",
    serviceDate: "2026-11-28",
    tocCode: "GW",
    operatorName: "Great Western Railway",
    operatorShortName: "GWR",
    delayRepayThresholdMin: 15,
    claimUrl: "https://www.gwr.com/help-and-support/refunds-and-compensation/delay-repay",
    routeSlug: "london-paddington-to-reading",
    isExactRoute: true,
    trainOriginName: "London Paddington",
    trainDestName: "Reading",
    scheduledDeparture: "2026-11-28T08:00:00Z",
    actualDeparture: "2026-11-28T08:00:00Z",
    scheduledArrival: "2026-11-28T08:25:00Z",
    actualArrival: "2026-11-28T08:25:00Z",
    depPlatform: "1",
    arrPlatform: "7",
    scheduledDurationMin: 25,
    actualDurationMin: 25,
    arrivalDelayMin: 0,
    isCancelled: false,
    isPartCancelled: false,
    reasonText: null,
    delayRepayTier: "none",
    delayRepayEligible: false,
    trainClass: "Class 800",
    carriageCount: 9,
    totalSeats: 600,
    status: "completed",
    ...overrides,
  };
}

test("summarizeJourneyServices computes PPM, delays, Delay Repay, and operator breakdown", () => {
  const rows: JourneyServiceRow[] = [
    // GW (long-distance: PPM <= 9m, DR15+) - on time
    makeRow({
      rid: "1",
      tocCode: "GW",
      arrivalDelayMin: 2,
      actualDurationMin: 26,
    }),
    // GW - 18m late -> fails PPM (>9m), qualifies for DR15+
    makeRow({
      rid: "2",
      tocCode: "GW",
      arrivalDelayMin: 18,
      actualDurationMin: 43,
      delayRepayTier: "15",
      delayRepayEligible: true,
    }),
    // XR (LSE: PPM <= 4m, DR30+) - 6m late -> fails PPM (>4m), not DR eligible
    makeRow({
      rid: "3",
      tocCode: "XR",
      operatorName: "Elizabeth line",
      operatorShortName: "Elizabeth line",
      delayRepayThresholdMin: 30,
      arrivalDelayMin: 6,
      scheduledDurationMin: 40,
      actualDurationMin: 46,
    }),
    // XR - cancelled -> counts as evaluated, cancelled, and DR eligible
    makeRow({
      rid: "4",
      tocCode: "XR",
      operatorName: "Elizabeth line",
      operatorShortName: "Elizabeth line",
      delayRepayThresholdMin: 30,
      actualArrival: null,
      arrivalDelayMin: null,
      isCancelled: true,
      actualDurationMin: null,
      delayRepayTier: "60",
      delayRepayEligible: true,
      status: "cancelled",
    }),
  ];

  const { summary, operators } = summarizeJourneyServices(rows);

  assert.equal(summary.totalRuns, 4);
  assert.equal(summary.evaluatedRuns, 4);
  assert.equal(summary.ppmPct, 25); // 1 of 4 (rid 1 <= 9m)
  assert.equal(summary.onTime3mPct, 25); // 1 of 4 (rid 1 <= 3m)
  assert.equal(summary.avgDelayMin, 8.7); // (2 + 18 + 6) / 3 = 8.666 -> 8.7
  assert.equal(summary.maxDelayMin, 18);
  assert.equal(summary.cancelledRuns, 1);
  assert.equal(summary.cancelRatePct, 25);
  assert.equal(summary.drEligibleRuns, 2); // rid 2 + rid 4
  assert.equal(summary.dr15Runs, 1);
  assert.equal(summary.drEligiblePct, 50);
  assert.equal(summary.avgDurationMin, 38); // (26 + 43 + 46) / 3 = 38.33 -> 38

  assert.equal(operators.length, 2);
  const gw = operators.find((o) => o.operator.code === "GW");
  const xr = operators.find((o) => o.operator.code === "XR");
  assert.equal(gw?.totalRuns, 2);
  assert.equal(gw?.ppmPct, 50);
  assert.equal(gw?.drEligibleRuns, 1);
  assert.equal(xr?.totalRuns, 2);
  assert.equal(xr?.ppmPct, 0);
  assert.equal(xr?.drEligibleRuns, 1);
});

test("summarizeJourneyServices treats <= 2m as within 3m and ignores future DR eligibility", () => {
  const rows: JourneyServiceRow[] = [
    makeRow({ rid: "a", arrivalDelayMin: 2 }),
    makeRow({ rid: "b", arrivalDelayMin: 3 }),
    makeRow({
      rid: "future-cancel",
      isCancelled: true,
      actualArrival: null,
      arrivalDelayMin: null,
      delayRepayTier: "cancelled",
      delayRepayEligible: true,
      isFuture: true,
      status: "cancelled",
    }),
  ];

  const { summary } = summarizeJourneyServices(rows);
  // Only rid "a" (<= 2m) counts as Within 3m; future-cancel is excluded from evaluatedRuns: 1 of 2 = 50%
  assert.equal(summary.evaluatedRuns, 2);
  assert.equal(summary.cancelledRuns, 0);
  assert.equal(summary.onTime3mPct, 50);
  // Future cancelled run must NOT be counted as claimable Delay Repay
  assert.equal(summary.drEligibleRuns, 0);

  // Grand Central (60m+ threshold): 45m delay is NOT DR eligible; 65m delay IS DR eligible
  const gcSummary = summarizeJourneyServices([
    makeRow({
      rid: "gc-45",
      tocCode: "GC",
      operatorName: "Grand Central",
      operatorShortName: "Grand Central",
      delayRepayThresholdMin: 60,
      arrivalDelayMin: 45,
      delayRepayTier: "30",
      delayRepayEligible: false,
    }),
    makeRow({
      rid: "gc-65",
      tocCode: "GC",
      operatorName: "Grand Central",
      operatorShortName: "Grand Central",
      delayRepayThresholdMin: 60,
      arrivalDelayMin: 65,
      delayRepayTier: "60",
      delayRepayEligible: true,
    }),
  ]);
  assert.equal(gcSummary.summary.drEligibleRuns, 1);
  assert.equal(gcSummary.operators[0]?.drEligibleRuns, 1);
});

test("getStationProfile SQL uses matching route alias and cancelled National Rail runs are claim-eligible", () => {
  const profilesPath = path.join(process.cwd(), "src/lib/queries/profiles.ts");
  const src = fs.readFileSync(profilesPath, "utf8");
  assert.equal(src.includes("r3.origin_tiploc"), false);
  assert.equal(src.includes("r3.dest_tiploc"), false);
  assert.equal(src.includes("r3.is_circular"), false);

  const journeyPath = path.join(process.cwd(), "src/lib/queries/journey.ts");
  const journeySrc = fs.readFileSync(journeyPath, "utf8");
  assert.equal(journeySrc.includes("op.participatesInDelayRepay"), false);

  assert.equal(computeDelayRepay(null, true, "LO").eligible, true);
  assert.equal(computeDelayRepay(null, true, "XR").eligible, true);
  assert.equal(computeDelayRepay(null, true, "ME").eligible, true);
  assert.equal(computeDelayRepay(null, true, "LT").eligible, false);
  assert.equal(computeDelayRepay(35, false, "XR").eligible, true);
});
