import assert from "node:assert/strict";
import test from "node:test";
import {
  getIsoDayOfWeek,
  hhmmToUtcIso,
  resolveStpPrecedence,
} from "./planned-timetables";

test("getIsoDayOfWeek maps Monday=1 through Sunday=7 safely", () => {
  assert.equal(getIsoDayOfWeek("2026-11-30"), 1); // Monday
  assert.equal(getIsoDayOfWeek("2026-12-03"), 4); // Thursday
  assert.equal(getIsoDayOfWeek("2026-12-06"), 7); // Sunday
  assert.equal(getIsoDayOfWeek("bad-date"), null);
});

test("resolveStpPrecedence enforces C cancellation and O > N > P priority", () => {
  const candidates = [
    { uid: "U1", stpIndicator: "P", startDate: "2026-05-18", label: "perm" },
    { uid: "U1", stpIndicator: "O", startDate: "2026-12-01", label: "overlay" },
    { uid: "U2", stpIndicator: "P", startDate: "2026-05-18", label: "perm2" },
    { uid: "U3", stpIndicator: "N", startDate: "2026-12-01", label: "new" },
    { uid: "U4", stpIndicator: "P", startDate: "2026-05-18", label: "old-p" },
    { uid: "U4", stpIndicator: "P", startDate: "2026-11-01", label: "new-p" },
  ];

  const cancelled = new Set(["U2"]);
  const resolved = resolveStpPrecedence(candidates, cancelled);

  assert.deepEqual(
    resolved.map((r) => [r.uid, r.label]),
    [
      ["U1", "overlay"],
      ["U3", "new"],
      ["U4", "new-p"],
    ],
  );
});

test("hhmmToUtcIso converts UK GMT/BST HHMM and handles overnight rollover", () => {
  assert.equal(hhmmToUtcIso("2026-12-03", "0815"), "2026-12-03T08:15:00.000Z");
  // BST (July is UTC+1)
  assert.equal(hhmmToUtcIso("2026-07-15", "0815"), "2026-07-15T07:15:00.000Z");
  // Overnight rollover: 23:40 departure -> 00:25 arrival next day
  const dep = new Date("2026-12-03T23:40:00.000Z");
  assert.equal(hhmmToUtcIso("2026-12-03", "0025", dep), "2026-12-04T00:25:00.000Z");
});
