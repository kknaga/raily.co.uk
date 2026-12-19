import assert from "node:assert/strict";
import test from "node:test";
import {
  getEasterSunday,
  getHistoricalDemandContext,
  getSameMonthYearMonths,
  getUkBankHolidays,
} from "./uk-calendar";

test("getEasterSunday computes accurate Gregorian Easter dates for 2024-2028", () => {
  assert.deepEqual(getEasterSunday(2024), { month: 3, day: 31 });
  assert.deepEqual(getEasterSunday(2025), { month: 4, day: 20 });
  assert.deepEqual(getEasterSunday(2026), { month: 4, day: 5 });
  assert.deepEqual(getEasterSunday(2027), { month: 3, day: 28 });
  assert.deepEqual(getEasterSunday(2028), { month: 4, day: 16 });
});

test("getUkBankHolidays handles all substitute patterns accurately", () => {
  // 2026: Dec 25 is Fri, Dec 26 is Sat -> Dec 28 Mon substitute
  const h2026 = getUkBankHolidays(2026);
  assert.equal(h2026.get("2026-01-01"), "new_years_day");
  assert.equal(h2026.get("2026-04-03"), "good_friday");
  assert.equal(h2026.get("2026-04-06"), "easter_monday");
  assert.equal(h2026.get("2026-05-04"), "early_may");
  assert.equal(h2026.get("2026-05-25"), "spring");
  assert.equal(h2026.get("2026-08-31"), "summer");
  assert.equal(h2026.get("2026-12-25"), "christmas_day");
  assert.equal(h2026.get("2026-12-26"), "boxing_day");
  assert.equal(h2026.get("2026-12-28"), "christmas_sub");
  assert.equal(h2026.has("2026-12-27"), false);

  // 2027: Dec 25 is Sat, Dec 26 is Sun -> Dec 27 Mon & Dec 28 Tue substitutes
  const h2027 = getUkBankHolidays(2027);
  assert.equal(h2027.get("2027-12-27"), "christmas_sub");
  assert.equal(h2027.get("2027-12-28"), "christmas_sub");

  // 2028: Jan 1 is Sat -> Jan 3 Mon substitute; Dec 25 Mon -> no substitute
  const h2028 = getUkBankHolidays(2028);
  assert.equal(h2028.get("2028-01-03"), "new_years_day_sub");
  assert.equal(h2028.has("2028-12-27"), false);

  // 2022: Dec 25 is Sun, Dec 26 is Mon -> Dec 27 Tue substitute
  const h2022 = getUkBankHolidays(2022);
  assert.equal(h2022.get("2022-12-27"), "christmas_sub");
  assert.equal(h2022.has("2022-12-28"), false);
});

test("getHistoricalDemandContext suppresses Christmas Day and Boxing Day", () => {
  for (const date of ["2026-12-25", "2026-12-26"]) {
    const ctx = getHistoricalDemandContext(date, 20);
    assert.equal(ctx.suppress, true);
    assert.equal(ctx.scaleFactor, 0);
    assert.equal(ctx.allowUidProfile, false);
    assert.equal(ctx.regime, "shutdown");
  }
});

test("getHistoricalDemandContext maps bank holidays to Sunday without UID profile", () => {
  const nyd = getHistoricalDemandContext("2026-01-01", 20);
  assert.equal(nyd.regime, "bank_holiday");
  assert.equal(nyd.effectiveDow, 6);
  assert.equal(nyd.effectiveDowGroup, "sun");
  assert.equal(nyd.allowUidProfile, false);
  assert.equal(nyd.scaleFactor, 0.8);

  const xmasSub = getHistoricalDemandContext("2026-12-28", 18);
  assert.equal(xmasSub.regime, "bank_holiday");
  assert.equal(xmasSub.effectiveDow, 6);
  assert.equal(xmasSub.allowUidProfile, false);
  assert.equal(xmasSub.scaleFactor, 0.85);

  const nydSub = getHistoricalDemandContext("2028-01-03", 18);
  assert.equal(nydSub.regime, "bank_holiday");
  assert.equal(nydSub.effectiveDow, 6);
  assert.equal(nydSub.allowUidProfile, false);
  assert.equal(nydSub.scaleFactor, 0.9);

  const easterMon = getHistoricalDemandContext("2026-04-06", 24);
  assert.equal(easterMon.regime, "bank_holiday");
  assert.equal(easterMon.effectiveDow, 6);
  assert.equal(easterMon.allowUidProfile, false);
  assert.equal(easterMon.scaleFactor, 0.95);
});

test("getHistoricalDemandContext handles festive eves and twixmas", () => {
  const xmasEveMorning = getHistoricalDemandContext("2026-12-24", 16);
  assert.equal(xmasEveMorning.effectiveDow, 5);
  assert.equal(xmasEveMorning.allowUidProfile, false);
  assert.equal(xmasEveMorning.scaleFactor, 0.85);

  const xmasEveMidday = getHistoricalDemandContext("2026-12-24", 26);
  assert.equal(xmasEveMidday.scaleFactor, 0.95);

  const xmasEveEvening = getHistoricalDemandContext("2026-12-24", 38);
  assert.equal(xmasEveEvening.scaleFactor, 0.55);

  const nyeDay = getHistoricalDemandContext("2026-12-31", 24);
  assert.equal(nyeDay.effectiveDow, 5);
  assert.equal(nyeDay.allowUidProfile, false);
  assert.equal(nyeDay.scaleFactor, 0.85);

  const nyeNight = getHistoricalDemandContext("2026-12-31", 40);
  assert.equal(nyeNight.scaleFactor, 1.05);

  // Tue Dec 29 2026 is a Twixmas weekday -> Saturday profile
  const twixmasTue = getHistoricalDemandContext("2026-12-29", 18);
  assert.equal(twixmasTue.regime, "twixmas");
  assert.equal(twixmasTue.actualDow, 1);
  assert.equal(twixmasTue.effectiveDow, 5);
  assert.equal(twixmasTue.allowUidProfile, false);
  assert.equal(twixmasTue.scaleFactor, 0.85);
});

test("getHistoricalDemandContext handles pre-Christmas, school holidays, and payday cycles", () => {
  // Sat 2026-12-19 midday -> pre-Christmas weekend boost
  const preXmasSatMid = getHistoricalDemandContext("2026-12-19", 24);
  assert.equal(preXmasSatMid.regime, "pre_christmas");
  assert.equal(preXmasSatMid.effectiveDow, 5);
  assert.equal(preXmasSatMid.allowUidProfile, true);
  assert.equal(preXmasSatMid.scaleFactor, 1.08);

  const preXmasSatEarly = getHistoricalDemandContext("2026-12-19", 15);
  assert.equal(preXmasSatEarly.scaleFactor, 1.0);

  // Mon 2026-12-21 AM peak vs midday
  assert.equal(getHistoricalDemandContext("2026-12-21", 16).scaleFactor, 0.82);
  assert.equal(getHistoricalDemandContext("2026-12-21", 24).scaleFactor, 1.05);

  // Post-New-Year weekday (Fri 2026-01-02)
  assert.equal(getHistoricalDemandContext("2026-01-02", 16).regime, "post_new_year");
  assert.equal(getHistoricalDemandContext("2026-01-02", 16).scaleFactor, 0.8);
  assert.equal(getHistoricalDemandContext("2026-01-02", 24).scaleFactor, 0.9);

  // Easter school holiday weekday (Tue 2026-03-31)
  assert.equal(getHistoricalDemandContext("2026-03-31", 16).regime, "school_holiday");
  assert.equal(getHistoricalDemandContext("2026-03-31", 16).scaleFactor, 0.9);
  assert.equal(getHistoricalDemandContext("2026-03-31", 24).scaleFactor, 1.05);

  // August school holiday weekday (Wed 2026-08-12)
  assert.equal(getHistoricalDemandContext("2026-08-12", 16).regime, "school_holiday");
  assert.equal(getHistoricalDemandContext("2026-08-12", 16).scaleFactor, 0.95);

  // Payday weekend vs mid-month weekend
  const paydaySat = getHistoricalDemandContext("2026-10-31", 26); // Sat Oct 31
  assert.equal(paydaySat.regime, "normal");
  assert.equal(paydaySat.scaleFactor, 1.05);

  const midMonthSat = getHistoricalDemandContext("2026-10-17", 26); // Sat Oct 17
  assert.equal(midMonthSat.regime, "normal");
  assert.equal(midMonthSat.scaleFactor, 0.97);

  const normalTue = getHistoricalDemandContext("2026-10-20", 16); // Tue Oct 20
  assert.equal(normalTue.regime, "normal");
  assert.equal(normalTue.scaleFactor, 1.0);
});

test("getSameMonthYearMonths returns up to 5 years ending in serviceDate year", () => {
  assert.deepEqual(getSameMonthYearMonths("2026-12-19"), [
    "2023-12",
    "2024-12",
    "2025-12",
    "2026-12",
  ]);
  assert.deepEqual(getSameMonthYearMonths("2029-05-01"), [
    "2025-05",
    "2026-05",
    "2027-05",
    "2028-05",
    "2029-05",
  ]);
});
