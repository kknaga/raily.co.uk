import assert from "node:assert/strict";
import test from "node:test";
import { formatOneInX } from "./stats";

test("formatOneInX formats intuitive UK press ratios and ignores extreme bounds", () => {
  assert.equal(formatOneInX(25), "1 in 4");
  assert.equal(formatOneInX(20), "1 in 5");
  assert.equal(formatOneInX(6.8), "1 in 15");
  assert.equal(formatOneInX(50), "1 in 2");
  assert.equal(formatOneInX(1), null);
  assert.equal(formatOneInX(65), null);
  assert.equal(formatOneInX(null), null);
});
