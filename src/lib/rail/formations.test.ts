import assert from "node:assert/strict";
import test from "node:test";
import {
  formatFormationBreakdown,
  formatFormationHeadline,
  formatFormationSeats,
  summarizeObservedFormations,
} from "./formations";

test("summarizeObservedFormations preserves discrete 9-car and 11-car Class 390 formations without averaging", () => {
  const summary = summarizeObservedFormations([
    {
      "9": { runs: 14, seatRuns: 14, sumSeats: 14 * 461, modeSeats: 461 },
      "11": { runs: 38, seatRuns: 38, sumSeats: 38 * 607, modeSeats: 607 },
    },
    {
      "9": { runs: 13, seatRuns: 13, sumSeats: 13 * 461, modeSeats: 461 },
      "11": { runs: 35, seatRuns: 35, sumSeats: 35 * 607, modeSeats: 607 },
    },
  ]);

  assert.equal(summary.primaryCarriages, 11);
  assert.equal(summary.primarySeats, 607);
  assert.equal(summary.totalFormationRuns, 100);
  assert.deepEqual(summary.formations, [
    { carriages: 9, seats: 461, runs: 27, sharePct: 27 },
    { carriages: 11, seats: 607, runs: 73, sharePct: 73 },
  ]);
  assert.equal(formatFormationHeadline(summary.formations), "9 or 11 carriages");
  assert.equal(formatFormationSeats(summary.formations), "461 / 607 seats");
  assert.equal(
    formatFormationBreakdown(summary.formations),
    "9-car: 461 seats (27%) · 11-car: 607 seats (73%)",
  );
});

test("summarizeObservedFormations filters rare glitch outliers on fixed 12-car Class 745", () => {
  const summary = summarizeObservedFormations([
    {
      "11": { runs: 4, seatRuns: 0, sumSeats: 0, modeSeats: null },
      "12": { runs: 96, seatRuns: 96, sumSeats: 96 * 704, modeSeats: 704 },
    },
  ]);

  assert.equal(summary.primaryCarriages, 12);
  assert.equal(summary.primarySeats, 704);
  assert.deepEqual(summary.formations, [
    { carriages: 12, seats: 704, runs: 96, sharePct: 96 },
  ]);
  assert.equal(formatFormationHeadline(summary.formations), "12 carriages");
  assert.equal(formatFormationSeats(summary.formations), "704 seats");
  assert.equal(formatFormationBreakdown(summary.formations), "704 seats");
});

test("summarizeObservedFormations formats 3-length fleets (Class 800) and singular 1-carriage Class 139", () => {
  const class800 = summarizeObservedFormations([
    {
      "5": { runs: 50, seatRuns: 50, sumSeats: 50 * 302, modeSeats: 302 },
      "9": { runs: 30, seatRuns: 30, sumSeats: 30 * 611, modeSeats: 611 },
      "10": { runs: 20, seatRuns: 20, sumSeats: 20 * 604, modeSeats: 604 },
    },
  ]);
  assert.equal(formatFormationHeadline(class800.formations), "5, 9 or 10 carriages");
  assert.equal(formatFormationSeats(class800.formations), "302–611 seats");

  const class139 = summarizeObservedFormations([
    {
      "1": { runs: 42, seatRuns: 42, sumSeats: 42 * 23, modeSeats: 23 },
    },
  ]);
  assert.equal(formatFormationHeadline(class139.formations), "1 carriage");
  assert.equal(formatFormationSeats(class139.formations), "23 seats");
  assert.equal(formatFormationBreakdown(class139.formations), "23 seats");
});

test("summarizeObservedFormations falls back gracefully when formation_counts is absent", () => {
  const legacy = summarizeObservedFormations([null, undefined], {
    avgCarriages: 8,
    avgSeats: 450,
  });
  assert.deepEqual(legacy.formations, [
    { carriages: 8, seats: 450, runs: 0, sharePct: 100 },
  ]);
  assert.equal(formatFormationHeadline(legacy.formations), "8 carriages");
  assert.equal(formatFormationSeats(legacy.formations), "450 seats");

  const empty = summarizeObservedFormations([]);
  assert.deepEqual(empty.formations, []);
  assert.equal(formatFormationHeadline(empty.formations), "-");
  assert.equal(formatFormationSeats(empty.formations), null);
});

test("summarizeObservedFormations suppresses inverted seats on longer formations", () => {
  const inverted = summarizeObservedFormations([
    {
      "5": { runs: 20, seatRuns: 20, sumSeats: 20 * 280, modeSeats: 280 },
      "10": { runs: 50, seatRuns: 50, sumSeats: 50 * 200, modeSeats: 200 },
    },
  ]);

  assert.deepEqual(inverted.formations, [
    { carriages: 5, seats: 280, runs: 20, sharePct: 29 },
    { carriages: 10, seats: null, runs: 50, sharePct: 71 },
  ]);
  assert.equal(inverted.primaryCarriages, 10);
  assert.equal(inverted.primarySeats, null);

  // Coupled 2x5-car Class 800/0 (536 seats) alongside 9-car 800/3 (647 seats) is valid
  const gwrIet = summarizeObservedFormations([
    {
      "5": { runs: 48, seatRuns: 48, sumSeats: 48 * 268, modeSeats: 268 },
      "9": { runs: 41, seatRuns: 41, sumSeats: 41 * 647, modeSeats: 647 },
      "10": { runs: 11, seatRuns: 11, sumSeats: 11 * 536, modeSeats: 536 },
    },
  ]);
  assert.deepEqual(gwrIet.formations, [
    { carriages: 5, seats: 268, runs: 48, sharePct: 48 },
    { carriages: 9, seats: 647, runs: 41, sharePct: 41 },
    { carriages: 10, seats: 536, runs: 11, sharePct: 11 },
  ]);
  assert.equal(formatFormationHeadline(gwrIet.formations), "5, 9 or 10 carriages");
  assert.equal(formatFormationSeats(gwrIet.formations), "268–647 seats");
});
