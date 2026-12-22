import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCorridorDayPeakSummary,
  detectCorridorCalendarRegion,
  formatPeakSummaryDayHeading,
  shiftExceedanceRate,
  type PeakSlotRollupRow,
} from "./corridor-peak-summary";

function makeSlot(
  dow: number,
  slot30m: number,
  avgPct: number,
  sampleCount: number,
  highRate = 0,
  veryHighRate = 0,
): PeakSlotRollupRow {
  return {
    dow,
    slot_30m: slot30m,
    sample_count: sampleCount,
    sum_pct: Math.round(avgPct * sampleCount),
    high_count: Math.round(highRate * sampleCount),
    very_high_count: Math.round(veryHighRate * sampleCount),
  };
}

test("computeCorridorDayPeakSummary detects normal weekday dual AM & PM peaks", () => {
  const rows: PeakSlotRollupRow[] = [
    makeSlot(1, 12, 24, 20), // 06:00
    makeSlot(1, 13, 38, 20), // 06:30
    makeSlot(1, 14, 52, 20, 0.1, 0), // 07:00
    makeSlot(1, 15, 72, 20, 0.55, 0.2), // 07:30
    makeSlot(1, 16, 86, 20, 0.85, 0.5), // 08:00
    makeSlot(1, 17, 74, 20, 0.6, 0.25), // 08:30
    makeSlot(1, 18, 48, 20, 0.05, 0), // 09:00
    makeSlot(1, 20, 32, 20), // 10:00
    makeSlot(1, 24, 30, 20), // 12:00
    makeSlot(1, 28, 34, 20), // 14:00
    makeSlot(1, 32, 46, 20), // 16:00
    makeSlot(1, 34, 70, 20, 0.5, 0.15), // 17:00
    makeSlot(1, 35, 80, 20, 0.75, 0.35), // 17:30
    makeSlot(1, 36, 71, 20, 0.55, 0.2), // 18:00
    makeSlot(1, 38, 42, 20), // 19:00
    makeSlot(1, 42, 20, 20), // 21:00
  ];

  const res = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-20", // Normal Tuesday
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: rows,
  });

  assert.ok(res);
  assert.equal(res.severity, "busy");
  assert.equal(res.specialKind, "normal");
  assert.equal(res.peakWindows.length, 2);
  assert.equal(res.peakWindows[0]?.label, "07:30–09:00");
  assert.equal(res.peakWindows[0]?.focusHm, "08:00");
  assert.equal(res.peakWindows[1]?.label, "17:00–18:30");
  assert.equal(res.peakWindows[1]?.focusHm, "17:30");
  assert.ok((res.peakNearFullRatePct ?? 0) >= 20);
  assert.equal(formatPeakSummaryDayHeading(res), "Tuesdays");
});

test("computeCorridorDayPeakSummary detects single AM peak on asymmetric commuter route", () => {
  const rows: PeakSlotRollupRow[] = [
    makeSlot(1, 12, 20, 15),
    makeSlot(1, 14, 62, 15, 0.35, 0.05),
    makeSlot(1, 15, 78, 15, 0.7, 0.3),
    makeSlot(1, 16, 75, 15, 0.65, 0.2),
    makeSlot(1, 18, 35, 15),
    makeSlot(1, 24, 28, 15),
    makeSlot(1, 34, 34, 15),
    makeSlot(1, 36, 31, 15),
  ];

  const res = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-20",
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: rows,
  });

  assert.ok(res);
  assert.equal(res.peakWindows.length, 1);
  assert.equal(res.peakWindows[0]?.label, "07:00–08:30");
  assert.equal(res.severity, "busy");
});

test("computeCorridorDayPeakSummary handles bank holiday Sunday->Saturday fallback", () => {
  const satRows: PeakSlotRollupRow[] = [
    makeSlot(5, 16, 28, 20),
    makeSlot(5, 22, 62, 20, 0.25, 0.05),
    makeSlot(5, 24, 72, 20, 0.55, 0.15),
    makeSlot(5, 26, 68, 20, 0.45, 0.1),
    makeSlot(5, 32, 42, 20),
    makeSlot(5, 38, 28, 20),
  ];

  const res = computeCorridorDayPeakSummary({
    serviceDate: "2026-04-06", // Easter Monday -> effectiveDow 6, scale 0.95
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: satRows,
  });

  assert.ok(res);
  assert.equal(res.isHolidayPattern, true);
  assert.equal(res.usedFallbackDow, true);
  assert.equal(res.specialLabel, "Easter Monday");
  assert.equal(formatPeakSummaryDayHeading(res), "Easter Monday");
  assert.equal(res.peakWindows.length, 1);
  assert.equal(res.peakWindows[0]?.label, "11:00–13:30");
  // 72 * 0.95 * 0.85 = 58.14 -> softened from 72%
  assert.ok((res.peakWindows[0]?.peakSlotAvgPct ?? 100) <= 60);
});

test("computeCorridorDayPeakSummary returns quiet and shutdown states cleanly", () => {
  const quietRows: PeakSlotRollupRow[] = [
    makeSlot(6, 18, 18, 20),
    makeSlot(6, 22, 31, 20),
    makeSlot(6, 26, 36, 20),
    makeSlot(6, 30, 29, 20),
    makeSlot(6, 36, 16, 20),
  ];

  const quiet = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-18",
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: quietRows,
  });
  assert.ok(quiet);
  assert.equal(quiet.severity, "quiet");
  assert.deepEqual(quiet.peakWindows, []);

  const shutdown = computeCorridorDayPeakSummary({
    serviceDate: "2026-12-25",
    region: "england_wales",
    sameMonthRows: quietRows,
    allYearRows: quietRows,
  });
  assert.ok(shutdown);
  assert.equal(shutdown.severity, "shutdown");
  assert.equal(formatPeakSummaryDayHeading(shutdown), "Christmas Day");
  assert.deepEqual(shutdown.peakWindows, []);
});

test("shiftExceedanceRate smoothly shifts boundary 100% and 0% rates", () => {
  // No-op when delta < 0.5
  assert.equal(
    shiftExceedanceRate({
      baseRate: 0.42,
      baseAvgPct: 68,
      adjustedAvgPct: 68.3,
      thresholdPct: 70,
    }),
    0.42,
  );

  // Boundary 100% drops smoothly when holiday lowers mean sharply
  const dropped = shiftExceedanceRate({
    baseRate: 1.0,
    baseAvgPct: 88,
    adjustedAvgPct: 70,
    thresholdPct: 85,
  });
  assert.ok(dropped < 0.9 && dropped > 0.1, `expected smooth drop, got ${dropped}`);

  // Boundary 0% stays 0 well below threshold, rises modestly near threshold
  assert.equal(
    shiftExceedanceRate({
      baseRate: 0,
      baseAvgPct: 30,
      adjustedAvgPct: 35,
      thresholdPct: 85,
    }),
    0,
  );
  const lifted = shiftExceedanceRate({
    baseRate: 0,
    baseAvgPct: 78,
    adjustedAvgPct: 86,
    thresholdPct: 85,
  });
  assert.ok(lifted > 0 && lifted < 0.5, `expected modest lift, got ${lifted}`);
});

test("computeCorridorDayPeakSummary blends same-month via Empirical Bayes (K=6) and applies calendar scaling", () => {
  // Same-month n=18 avg=88% vs all-year n=100 avg=72% -> w = 18/24 = 0.75 -> base = 84%
  // On Christmas week Tue 2026-12-22, commuter peak slot 16 scales by 0.82 -> 68.88%
  const res = computeCorridorDayPeakSummary({
    serviceDate: "2026-12-22",
    region: "england_wales",
    sameMonthRows: [
      makeSlot(1, 16, 88, 18, 1.0, 0.9),
      makeSlot(1, 24, 52, 18, 0.2, 0.0),
    ],
    allYearRows: [
      makeSlot(1, 16, 72, 100, 0.6, 0.2),
      makeSlot(1, 24, 48, 100, 0.1, 0.0),
      makeSlot(1, 20, 35, 100, 0.0, 0.0),
    ],
  });

  assert.ok(res);
  assert.equal(res.specialKind, "pre_christmas_getaway");
  assert.equal(formatPeakSummaryDayHeading(res), "Tue (Christmas week)");
  assert.ok(res.peakWindows.length >= 1);
  const amPeak = res.peakWindows.find((w) => w.startSlot30m === 16);
  assert.ok(amPeak);
  assert.equal(amPeak.peakSlotAvgPct, 69);
});

test("computeCorridorDayPeakSummary pools weekday fallback when single weekday is sparse", () => {
  const weekdayRows: PeakSlotRollupRow[] = [
    makeSlot(0, 16, 76, 20, 0.65, 0.25),
    makeSlot(2, 17, 72, 20, 0.55, 0.15),
    makeSlot(3, 24, 32, 20, 0, 0),
    makeSlot(4, 30, 34, 20, 0, 0),
  ];

  const res = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-20", // Tuesday has zero direct rows
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: [],
    fallbackWeekdayRows: weekdayRows,
  });

  assert.ok(res);
  assert.equal(res.usedFallbackDow, true);
  assert.equal(res.peakWindows[0]?.label, "08:00–09:00");
});

test("computeCorridorDayPeakSummary bridges 1-slot gaps and trims mega-spans (>5h)", () => {
  // Hourly timetable (even slots only): 07:00 (14) and 08:00 (16) should bridge into 07:00–08:30
  const hourlyRows: PeakSlotRollupRow[] = [
    makeSlot(1, 12, 26, 20),
    makeSlot(1, 14, 72, 20, 0.5, 0.1),
    makeSlot(1, 16, 76, 20, 0.6, 0.2),
    makeSlot(1, 20, 30, 20),
    makeSlot(1, 24, 28, 20),
  ];
  const bridged = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-20",
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: hourlyRows,
  });
  assert.ok(bridged);
  assert.equal(bridged.peakWindows.length, 1);
  assert.equal(bridged.peakWindows[0]?.label, "07:00–08:30");

  // Mega-span: 12 contiguous busy slots (6h) should be trimmed to <=8 slots (4h)
  const flatBusy: PeakSlotRollupRow[] = [makeSlot(1, 12, 25, 20)];
  for (let s = 14; s <= 25; s++) {
    // Peak higher around 18..21
    const dist = Math.abs(s - 19.5);
    flatBusy.push(makeSlot(1, s, Math.round(82 - dist * 1.5), 20, 0.75, 0.25));
  }
  flatBusy.push(makeSlot(1, 30, 25, 20));

  const trimmed = computeCorridorDayPeakSummary({
    serviceDate: "2026-10-20",
    region: "england_wales",
    sameMonthRows: [],
    allYearRows: flatBusy,
  });
  assert.ok(trimmed);
  assert.equal(trimmed.peakWindows.length, 1);
  const w = trimmed.peakWindows[0]!;
  assert.ok(w.endSlot30m - w.startSlot30m <= 8, `expected <=8 slots, got ${w.endSlot30m - w.startSlot30m}`);
});

test("detectCorridorCalendarRegion distinguishes Scotland from cross-border and E&W corridors", () => {
  assert.equal(detectCorridorCalendarRegion("EDB", "GLQ", ["SR"]), "scotland");
  assert.equal(detectCorridorCalendarRegion("EDB", "GLQ"), "scotland");
  assert.equal(detectCorridorCalendarRegion("EDB", "KGX", ["GR"]), "england_wales");
  assert.equal(detectCorridorCalendarRegion("EDB", "GLQ", ["SR", "XC"]), "england_wales");
  assert.equal(detectCorridorCalendarRegion("PAD", "RDG", ["XR", "GW"]), "england_wales");
});

test("formatPeakSummaryDayHeading formats standalone holidays, multi-day periods, and normal days", () => {
  assert.equal(
    formatPeakSummaryDayHeading({
      dayName: "Sunday",
      dayShort: "Sun",
      specialKind: "mothers_day",
      specialLabel: "Mother's Day",
    }),
    "Mother's Day",
  );
  assert.equal(
    formatPeakSummaryDayHeading({
      dayName: "Wednesday",
      dayShort: "Wed",
      specialKind: "summer_holiday",
      specialLabel: "Summer holidays",
    }),
    "Wed (Summer holidays)",
  );
  assert.equal(
    formatPeakSummaryDayHeading({
      dayName: "Thursday",
      dayShort: "Thu",
      specialKind: "bank_holiday_getaway",
      specialLabel: "Easter getaway",
    }),
    "Thu (Easter getaway)",
  );
  assert.equal(
    formatPeakSummaryDayHeading({
      dayName: "Saturday",
      dayShort: "Sat",
      specialKind: "normal",
      specialLabel: null,
    }),
    "Saturdays",
  );
});
