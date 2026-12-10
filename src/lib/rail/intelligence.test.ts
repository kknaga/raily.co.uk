import assert from "node:assert/strict";
import test from "node:test";
import {
  buildClaimSummaryText,
  classifyFormationDelta,
  computeDelayRepayEstimate,
} from "./intelligence";

test("classifyFormationDelta detects short, strengthened, normal, and insufficient samples", () => {
  assert.equal(classifyFormationDelta(4, 8, 2), null);
  assert.equal(classifyFormationDelta(null, 8, 10), null);
  assert.equal(classifyFormationDelta(4, null, 10), null);
  assert.equal(classifyFormationDelta(0, 8, 10), null);

  assert.deepEqual(classifyFormationDelta(4, 8, 12), {
    status: "short",
    actualCarriages: 4,
    usualCarriages: 8,
    delta: -4,
    samples: 12,
  });

  assert.deepEqual(classifyFormationDelta(10, 5, 6), {
    status: "strengthened",
    actualCarriages: 10,
    usualCarriages: 5,
    delta: 5,
    samples: 6,
  });

  assert.deepEqual(classifyFormationDelta(8, 8, 5), {
    status: "normal",
    actualCarriages: 8,
    usualCarriages: 8,
    delta: 0,
    samples: 5,
  });
});

test("computeDelayRepayEstimate calculates DR15, DR30, DR60, single vs return, and cancellations", () => {
  // GW is DR15
  const gw18Single = computeDelayRepayEstimate({
    delayMin: 18,
    isCancelled: false,
    tocCode: "GW",
    ticketPriceGbp: 40,
    ticketType: "single",
  });
  assert.equal(gw18Single.eligible, true);
  assert.equal(gw18Single.tier, "15");
  assert.equal(gw18Single.refundPct, 25);
  assert.equal(gw18Single.estimatedGbp, 10);

  const gw18Return = computeDelayRepayEstimate({
    delayMin: 18,
    isCancelled: false,
    tocCode: "GW",
    ticketPriceGbp: 40,
    ticketType: "return",
  });
  assert.equal(gw18Return.refundPct, 12.5);
  assert.equal(gw18Return.estimatedGbp, 5);

  const gw120Return = computeDelayRepayEstimate({
    delayMin: 125,
    isCancelled: false,
    tocCode: "GW",
    ticketPriceGbp: 45,
    ticketType: "return",
  });
  assert.equal(gw120Return.tier, "120");
  assert.equal(gw120Return.refundPct, 100);
  assert.equal(gw120Return.estimatedGbp, 45);

  // GR (LNER) is DR30
  const gr22 = computeDelayRepayEstimate({
    delayMin: 22,
    isCancelled: false,
    tocCode: "GR",
    ticketPriceGbp: 80,
    ticketType: "single",
  });
  assert.equal(gr22.eligible, false);
  assert.equal(gr22.refundPct, null);
  assert.equal(gr22.estimatedGbp, null);

  const gr45 = computeDelayRepayEstimate({
    delayMin: 45,
    isCancelled: false,
    tocCode: "GR",
    ticketPriceGbp: 80,
    ticketType: "single",
  });
  assert.equal(gr45.eligible, true);
  assert.equal(gr45.tier, "30");
  assert.equal(gr45.refundPct, 50);
  assert.equal(gr45.estimatedGbp, 40);

  // GC (Grand Central) is DR60 / Charter Compensation (participatesInDelayRepay = false)
  const gc45 = computeDelayRepayEstimate({
    delayMin: 45,
    isCancelled: false,
    tocCode: "GC",
    ticketPriceGbp: 60,
    ticketType: "single",
  });
  assert.equal(gc45.eligible, false);

  const gc70 = computeDelayRepayEstimate({
    delayMin: 70,
    isCancelled: false,
    tocCode: "GC",
    ticketPriceGbp: 60,
    ticketType: "single",
  });
  assert.equal(gc70.eligible, true);
  assert.equal(gc70.refundPct, null);
  assert.equal(gc70.scheme, "Charter Compensation");

  // Cancellation
  const cancelled = computeDelayRepayEstimate({
    delayMin: null,
    isCancelled: true,
    tocCode: "VT",
    ticketPriceGbp: 50,
    ticketType: "single",
  });
  assert.equal(cancelled.eligible, true);
  assert.equal(cancelled.tier, "cancelled");
  assert.equal(cancelled.refundPct, null);
  assert.ok(cancelled.note?.includes("replacement"));

  // Non-participating TfL (XR)
  const xr35 = computeDelayRepayEstimate({
    delayMin: 35,
    isCancelled: false,
    tocCode: "XR",
    ticketPriceGbp: 12,
    ticketType: "single",
  });
  assert.equal(xr35.eligible, true);
  assert.equal(xr35.refundPct, null);
  assert.equal(xr35.scheme, "TfL Service Delay Refunds");
});

test("buildClaimSummaryText formats plain-text claim evidence", () => {
  const txt = buildClaimSummaryText({
    serviceDate: "2026-12-08",
    fromName: "London Paddington",
    toName: "Reading",
    operatorName: "Great Western Railway",
    headcode: "1A09",
    uid: "P12345",
    scheduledDeparture: "08:00",
    scheduledArrival: "08:25",
    actualArrival: "08:48",
    delayMin: 23,
    isCancelled: false,
    reasonText: "Signalling fault",
    tierLabel: "DR 15+",
  });
  assert.ok(txt.includes("Date: 2026-12-08"));
  assert.ok(txt.includes("Journey: London Paddington -> Reading"));
  assert.ok(txt.includes("1A09 (UID P12345)"));
  assert.ok(txt.includes("Arrival delay: +23 min"));
  assert.ok(txt.includes("Reported cause: Signalling fault"));
});
