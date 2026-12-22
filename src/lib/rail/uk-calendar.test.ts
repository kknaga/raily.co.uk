import assert from "node:assert/strict";
import test from "node:test";
import {
  describeUkTravelDay,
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

test("getUkBankHolidays handles Scotland vs England & Wales differences and substitutes", () => {
  // 2026: Jan 1 Thu, Jan 2 Fri (Scotland BH), Easter Mon Apr 6 (E&W only), Aug BH Aug 3 (Scotland) vs Aug 31 (E&W)
  const sc2026 = getUkBankHolidays(2026, "scotland");
  assert.equal(sc2026.get("2026-01-01"), "new_years_day");
  assert.equal(sc2026.get("2026-01-02"), "jan_2_scotland");
  assert.equal(sc2026.has("2026-04-06"), false);
  assert.equal(sc2026.get("2026-08-03"), "summer_scotland");
  assert.equal(sc2026.has("2026-08-31"), false);

  // Easter Monday in Scotland is a school holiday weekday, not a bank holiday
  const scEasterMon = describeUkTravelDay("2026-04-06", { region: "scotland" });
  assert.equal(scEasterMon.isHolidayPattern, false);
  assert.equal(scEasterMon.specialKind, "easter_holiday");

  // 2027: Jan 1 Fri, Jan 2 Sat -> Mon Jan 4 jan_2_scotland_sub
  const sc2027 = getUkBankHolidays(2027, "scotland");
  assert.equal(sc2027.get("2027-01-04"), "jan_2_scotland_sub");

  // 2028: Jan 1 Sat, Jan 2 Sun -> Mon Jan 3 new_years_day_sub, Tue Jan 4 jan_2_scotland_sub
  const sc2028 = getUkBankHolidays(2028, "scotland");
  assert.equal(sc2028.get("2028-01-03"), "new_years_day_sub");
  assert.equal(sc2028.get("2028-01-04"), "jan_2_scotland_sub");

  // 2023: Jan 1 Sun, Jan 2 Mon -> Tue Jan 3 new_years_day_sub
  const sc2023 = getUkBankHolidays(2023, "scotland");
  assert.equal(sc2023.get("2023-01-02"), "jan_2_scotland");
  assert.equal(sc2023.get("2023-01-03"), "new_years_day_sub");

  // Post-New Year weekdays differ by region
  assert.equal(describeUkTravelDay("2026-01-02", { region: "england_wales" }).specialKind, "post_new_year");
  assert.equal(describeUkTravelDay("2026-01-02", { region: "scotland" }).specialKind, "bank_holiday");
  assert.equal(describeUkTravelDay("2026-01-05", { region: "scotland" }).specialKind, "normal");
  assert.equal(describeUkTravelDay("2025-01-03", { region: "scotland" }).specialKind, "post_new_year");
});

test("describeUkTravelDay detects UK school holidays, half-terms, and June May-half-term rollover", () => {
  // Feb half-term 2026: Scotland Feb 9-13, E&W Feb 16-20
  assert.equal(describeUkTravelDay("2026-02-10", { region: "scotland" }).specialKind, "feb_half_term");
  assert.equal(describeUkTravelDay("2026-02-10", { region: "england_wales" }).specialKind, "normal");
  assert.equal(describeUkTravelDay("2026-02-17", { region: "england_wales" }).specialKind, "feb_half_term");
  assert.equal(getHistoricalDemandContext("2026-02-17", 16).scaleFactor, 0.92);
  assert.equal(getHistoricalDemandContext("2026-02-17", 24).scaleFactor, 1.04);

  // May half-term 2027 rolls into June (Spring BH = Mon May 31, 2027 -> Tue Jun 1..Fri Jun 4)
  assert.equal(describeUkTravelDay("2027-06-02", { region: "england_wales" }).specialKind, "may_half_term");
  assert.equal(describeUkTravelDay("2027-06-02", { region: "scotland" }).specialKind, "normal");

  // Summer holidays: Scotland Jul 1..Aug 14, E&W Jul 23..Aug 31
  assert.equal(describeUkTravelDay("2026-07-08", { region: "scotland" }).specialKind, "summer_holiday");
  assert.equal(describeUkTravelDay("2026-07-08", { region: "england_wales" }).specialKind, "normal");
  assert.equal(describeUkTravelDay("2026-08-20", { region: "england_wales" }).specialKind, "summer_holiday");
  assert.equal(describeUkTravelDay("2026-08-20", { region: "scotland" }).specialKind, "normal");

  // Oct half-term 2026: Scotland Oct 12-16, E&W Oct 26-30
  assert.equal(describeUkTravelDay("2026-10-14", { region: "scotland" }).specialKind, "oct_half_term");
  assert.equal(describeUkTravelDay("2026-10-14", { region: "england_wales" }).specialKind, "normal");
  assert.equal(describeUkTravelDay("2026-10-28", { region: "england_wales" }).specialKind, "oct_half_term");
  assert.equal(describeUkTravelDay("2026-10-28", { region: "england_wales" }).isSchoolHoliday, true);
});

test("describeUkTravelDay prioritizes bank holiday getaways and special events correctly", () => {
  // Maundy Thursday 2026-04-02 takes precedence over Easter school holiday
  const maundyThu = describeUkTravelDay("2026-04-02");
  assert.equal(maundyThu.specialKind, "bank_holiday_getaway");
  assert.equal(maundyThu.specialLabel, "Easter getaway");
  assert.equal(maundyThu.isGetawayOrBusyEvent, true);
  assert.equal(getHistoricalDemandContext("2026-04-02", 34).scaleFactor, 1.1);
  assert.equal(getHistoricalDemandContext("2026-04-02", 16).scaleFactor, 0.92);

  // Friday before Summer BH takes precedence over Summer school holidays (E&W Aug 28, Scotland Jul 31)
  assert.equal(describeUkTravelDay("2026-08-28", { region: "england_wales" }).specialKind, "bank_holiday_getaway");
  assert.equal(describeUkTravelDay("2026-07-31", { region: "scotland" }).specialKind, "bank_holiday_getaway");
  assert.equal(getHistoricalDemandContext("2026-05-01", 30).scaleFactor, 1.08);

  // Bank holiday weekends (Easter + Early May)
  assert.equal(describeUkTravelDay("2026-04-04").specialKind, "bank_holiday_weekend");
  assert.equal(describeUkTravelDay("2026-04-05").specialKind, "bank_holiday_weekend");
  assert.equal(describeUkTravelDay("2026-05-02").specialKind, "bank_holiday_weekend");
  assert.equal(getHistoricalDemandContext("2026-05-02", 26).scaleFactor, 1.06);

  // Mother's Day 2026-03-15 (Easter - 21d) & Black Friday 2026-11-27
  const mothersDay = describeUkTravelDay("2026-03-15");
  assert.equal(mothersDay.specialKind, "mothers_day");
  assert.equal(mothersDay.specialLabel, "Mother's Day");
  assert.equal(getHistoricalDemandContext("2026-03-15", 26).scaleFactor, 1.06);

  const blackFriday = describeUkTravelDay("2026-11-27");
  assert.equal(blackFriday.specialKind, "black_friday");
  assert.equal(blackFriday.specialLabel, "Black Friday");
  assert.equal(getHistoricalDemandContext("2026-11-27", 36).scaleFactor, 1.06);

  // Pre-Christmas Friday 2026-12-18 & earlier weekend 2026-12-12
  assert.equal(describeUkTravelDay("2026-12-18").specialLabel, "Pre-Christmas Friday");
  assert.equal(getHistoricalDemandContext("2026-12-18", 36).scaleFactor, 1.06);
  assert.equal(describeUkTravelDay("2026-12-12").specialKind, "pre_christmas_weekend");
  assert.equal(getHistoricalDemandContext("2026-12-12", 24).scaleFactor, 1.04);

  // Festive eves, Twixmas & Shutdown
  assert.equal(describeUkTravelDay("2026-12-24").specialKind, "christmas_eve");
  assert.equal(describeUkTravelDay("2026-12-25").isShutdown, true);
  assert.equal(describeUkTravelDay("2026-12-26").specialKind, "boxing_day");
  assert.equal(describeUkTravelDay("2026-12-29").specialKind, "twixmas");
  assert.equal(describeUkTravelDay("2026-12-31").specialKind, "new_years_eve");
});
