import assert from "node:assert/strict";
import test from "node:test";
import { getCapacityTone, isCrushLoad } from "./crowding-color";

test("isCrushLoad flags only 100% and above", () => {
  assert.equal(isCrushLoad(0), false);
  assert.equal(isCrushLoad(95), false);
  assert.equal(isCrushLoad(99), false);
  assert.equal(isCrushLoad(99.4), false);
  assert.equal(isCrushLoad(99.6), true);
  assert.equal(isCrushLoad(100), true);
  assert.equal(isCrushLoad(120), true);
});

test("getCapacityTone keeps 0-35% flat calm green", () => {
  const zero = getCapacityTone(0);
  const twenty = getCapacityTone(20);
  const thirtyFive = getCapacityTone(35);
  assert.equal(zero.barVar, "var(--crowd-quiet)");
  assert.equal(twenty.barVar, zero.barVar);
  assert.equal(thirtyFive.barVar, zero.barVar);
  assert.equal(zero.isCrush, false);
});

test("getCapacityTone smoothly separates 50% vs 74% vs 95% vs 100%", () => {
  const p50 = getCapacityTone(50);
  const p74 = getCapacityTone(74);
  const p95 = getCapacityTone(95);
  const p100 = getCapacityTone(100);

  assert.equal(p50.barVar, "color-mix(in oklab, var(--crowd-quiet) 50%, var(--crowd-moderate) 50%)");
  assert.equal(p74.barVar, "color-mix(in oklab, var(--crowd-moderate) 55%, var(--crowd-busy) 45%)");
  assert.equal(p95.barVar, "color-mix(in oklab, var(--crowd-busy) 29%, var(--crowd-very-busy) 71%)");
  assert.equal(p100.barVar, "var(--crowd-crush)");
  assert.equal(p100.pastVar, "var(--crowd-past-crush)");
  assert.equal(p100.tintVar, "var(--crowd-crush-tint)");
  assert.equal(p100.textVar, "var(--crowd-crush)");
  assert.equal(p100.label, "Crush load");
  assert.equal(p100.isCrush, true);

  assert.notEqual(p50.barVar, p74.barVar);
  assert.notEqual(p74.barVar, p95.barVar);
  assert.notEqual(p95.barVar, p100.barVar);
});

test("getCapacityTone clamps out-of-range and non-finite inputs", () => {
  assert.equal(getCapacityTone(-15).barVar, "var(--crowd-quiet)");
  assert.equal(getCapacityTone(Number.NaN).barVar, "var(--crowd-quiet)");
  assert.equal(getCapacityTone(140).barVar, "var(--crowd-crush)");
  assert.equal(getCapacityTone(140).isCrush, true);
});
