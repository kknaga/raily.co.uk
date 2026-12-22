export type UkCalendarRegion = "england_wales" | "scotland";

export type UkBankHolidayKind =
  | "new_years_day"
  | "new_years_day_sub"
  | "jan_2_scotland"
  | "jan_2_scotland_sub"
  | "good_friday"
  | "easter_monday"
  | "early_may"
  | "spring"
  | "summer"
  | "summer_scotland"
  | "christmas_day"
  | "boxing_day"
  | "christmas_sub";

export type HistoricalDemandRegime =
  | "shutdown"
  | "bank_holiday"
  | "festive_eve"
  | "twixmas"
  | "pre_christmas"
  | "post_new_year"
  | "getaway"
  | "special_event"
  | "school_holiday"
  | "normal";

export type UkSpecialDayKind =
  | "christmas_day"
  | "boxing_day"
  | "bank_holiday"
  | "christmas_eve"
  | "new_years_eve"
  | "twixmas"
  | "pre_christmas_getaway"
  | "pre_christmas_weekend"
  | "post_new_year"
  | "bank_holiday_getaway"
  | "bank_holiday_weekend"
  | "feb_half_term"
  | "easter_holiday"
  | "may_half_term"
  | "summer_holiday"
  | "oct_half_term"
  | "mothers_day"
  | "black_friday"
  | "normal";

export type DowGroup = "weekday" | "sat" | "sun";

export interface HistoricalDemandContext {
  serviceDate: string;
  actualDow: number; // 0 = Mon .. 6 = Sun
  effectiveDow: number; // 0 = Mon .. 6 = Sun
  effectiveDowGroup: DowGroup;
  month: string; // "01".."12"
  day: number; // 1..31
  regime: HistoricalDemandRegime;
  bankHolidayKind: UkBankHolidayKind | null;
  scaleFactor: number;
  allowUidProfile: boolean;
  suppress: boolean;
}

export interface UkTravelDayInfo {
  serviceDate: string;
  region: UkCalendarRegion;
  actualDow: number; // 0 = Mon .. 6 = Sun
  dayName: string;
  dayShort: string;
  effectiveDow: number; // 0 = Mon .. 6 = Sun
  effectiveDowGroup: DowGroup;
  regime: HistoricalDemandRegime;
  specialKind: UkSpecialDayKind;
  bankHolidayKind: UkBankHolidayKind | null;
  specialLabel: string | null;
  impactNote: string | null;
  isHolidayPattern: boolean;
  isShutdown: boolean;
  isSchoolHoliday: boolean;
  isGetawayOrBusyEvent: boolean;
}

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const DAY_SHORTS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function dowToGroup(dow: number): DowGroup {
  if (dow === 5) return "sat";
  if (dow === 6) return "sun";
  return "weekday";
}

function formatUtcDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDaysUtc(
  year: number,
  month: number,
  day: number,
  delta: number,
): Date {
  return new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0));
}

function getIsoDowMon0(dt: Date): number {
  const d = dt.getUTCDay(); // 0=Sun..6=Sat
  return d === 0 ? 6 : d - 1;
}

function diffDaysUtc(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

function shiftDateUtc(dt: Date, delta: number): Date {
  return addDaysUtc(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate(),
    delta,
  );
}

/**
 * Anonymous Gregorian Computus algorithm returning Easter Sunday (1-indexed month/day).
 */
export function getEasterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/**
 * Returns Great Britain National Rail public holidays for a given year and region.
 * Default region is `"england_wales"`.
 */
export function getUkBankHolidays(
  year: number,
  region: UkCalendarRegion = "england_wales",
): Map<string, UkBankHolidayKind> {
  const holidays = new Map<string, UkBankHolidayKind>();

  // New Year's Day (+ 2nd January for Scotland) with statutory weekend substitutes
  const nyd = addDaysUtc(year, 1, 1, 0);
  holidays.set(formatUtcDate(nyd), "new_years_day");
  const nydDow = getIsoDowMon0(nyd);

  if (region === "scotland") {
    holidays.set(formatUtcDate(addDaysUtc(year, 1, 2, 0)), "jan_2_scotland");
    if (nydDow === 4) {
      // Fri Jan 1 & Sat Jan 2 -> Mon Jan 4 substitute
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 4, 0)),
        "jan_2_scotland_sub",
      );
    } else if (nydDow === 5) {
      // Sat Jan 1 & Sun Jan 2 -> Mon Jan 3 (NYD sub) & Tue Jan 4 (Jan 2 sub)
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 3, 0)),
        "new_years_day_sub",
      );
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 4, 0)),
        "jan_2_scotland_sub",
      );
    } else if (nydDow === 6) {
      // Sun Jan 1 & Mon Jan 2 -> Tue Jan 3 substitute
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 3, 0)),
        "new_years_day_sub",
      );
    }
  } else {
    if (nydDow === 5) {
      // Sat -> Mon Jan 3
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 3, 0)),
        "new_years_day_sub",
      );
    } else if (nydDow === 6) {
      // Sun -> Mon Jan 2
      holidays.set(
        formatUtcDate(addDaysUtc(year, 1, 2, 0)),
        "new_years_day_sub",
      );
    }
  }

  // Good Friday (Easter - 2d); Easter Monday only in England & Wales
  const easter = getEasterSunday(year);
  const easterDt = addDaysUtc(year, easter.month, easter.day, 0);
  holidays.set(formatUtcDate(shiftDateUtc(easterDt, -2)), "good_friday");
  if (region !== "scotland") {
    holidays.set(formatUtcDate(shiftDateUtc(easterDt, 1)), "easter_monday");
  }

  // Early May Bank Holiday (first Monday of May)
  const may1 = addDaysUtc(year, 5, 1, 0);
  const may1Dow = getIsoDowMon0(may1);
  const earlyMayOffset = may1Dow === 0 ? 0 : 7 - may1Dow;
  holidays.set(
    formatUtcDate(addDaysUtc(year, 5, 1 + earlyMayOffset, 0)),
    "early_may",
  );

  // Spring Bank Holiday (last Monday of May)
  const may31 = addDaysUtc(year, 5, 31, 0);
  const may31Dow = getIsoDowMon0(may31);
  holidays.set(
    formatUtcDate(addDaysUtc(year, 5, 31 - may31Dow, 0)),
    "spring",
  );

  // Summer Bank Holiday: first Monday of August (Scotland) vs last Monday of August (England & Wales)
  if (region === "scotland") {
    const aug1 = addDaysUtc(year, 8, 1, 0);
    const aug1Dow = getIsoDowMon0(aug1);
    const augOffset = aug1Dow === 0 ? 0 : 7 - aug1Dow;
    holidays.set(
      formatUtcDate(addDaysUtc(year, 8, 1 + augOffset, 0)),
      "summer_scotland",
    );
  } else {
    const aug31 = addDaysUtc(year, 8, 31, 0);
    const aug31Dow = getIsoDowMon0(aug31);
    holidays.set(
      formatUtcDate(addDaysUtc(year, 8, 31 - aug31Dow, 0)),
      "summer",
    );
  }

  // Christmas Day, Boxing Day, and substitute days
  const xmas = addDaysUtc(year, 12, 25, 0);
  const xmasDow = getIsoDowMon0(xmas);
  holidays.set(formatUtcDate(xmas), "christmas_day");
  holidays.set(formatUtcDate(addDaysUtc(year, 12, 26, 0)), "boxing_day");

  if (xmasDow === 4) {
    // Dec 25 Fri & Dec 26 Sat -> Mon Dec 28 substitute
    holidays.set(formatUtcDate(addDaysUtc(year, 12, 28, 0)), "christmas_sub");
  } else if (xmasDow === 5) {
    // Dec 25 Sat & Dec 26 Sun -> Mon Dec 27 & Tue Dec 28 substitutes
    holidays.set(formatUtcDate(addDaysUtc(year, 12, 27, 0)), "christmas_sub");
    holidays.set(formatUtcDate(addDaysUtc(year, 12, 28, 0)), "christmas_sub");
  } else if (xmasDow === 6) {
    // Dec 25 Sun & Dec 26 Mon -> Tue Dec 27 substitute
    holidays.set(formatUtcDate(addDaysUtc(year, 12, 27, 0)), "christmas_sub");
  }

  return holidays;
}

function getMondayInRange(
  year: number,
  month: number,
  startDay: number,
  endDay: number,
): Date {
  for (let d = startDay; d <= endDay; d++) {
    const candidate = addDaysUtc(year, month, d, 0);
    if (getIsoDowMon0(candidate) === 0) return candidate;
  }
  return addDaysUtc(year, month, startDay, 0);
}

function getSpringBankHolidayDate(year: number): Date {
  const may31 = addDaysUtc(year, 5, 31, 0);
  return addDaysUtc(year, 5, 31 - getIsoDowMon0(may31), 0);
}

function isFebHalfTermWeekday(
  dt: Date,
  year: number,
  region: UkCalendarRegion,
): boolean {
  const monday =
    region === "scotland"
      ? getMondayInRange(year, 2, 8, 14)
      : getMondayInRange(year, 2, 14, 20);
  const delta = diffDaysUtc(dt, monday);
  return delta >= 0 && delta <= 4;
}

function isEasterHolidayWeekday(dt: Date, easterDt: Date): boolean {
  const goodFriday = shiftDateUtc(easterDt, -2);
  const easterMonday = shiftDateUtc(easterDt, 1);
  const daysBeforeGf = diffDaysUtc(goodFriday, dt);
  const daysAfterEm = diffDaysUtc(dt, easterMonday);
  return (
    (daysBeforeGf >= 1 && daysBeforeGf <= 7) ||
    (daysAfterEm >= 0 && daysAfterEm <= 7)
  );
}

function isMayHalfTermWeekday(
  dt: Date,
  year: number,
  region: UkCalendarRegion,
): boolean {
  if (region === "scotland") return false;
  const springBh = getSpringBankHolidayDate(year);
  const delta = diffDaysUtc(dt, springBh);
  return delta >= 1 && delta <= 4;
}

function isSummerHolidayWeekday(
  monthNum: number,
  day: number,
  region: UkCalendarRegion,
): boolean {
  if (region === "scotland") {
    return (monthNum === 7 && day >= 1) || (monthNum === 8 && day <= 14);
  }
  return (monthNum === 7 && day >= 23) || monthNum === 8;
}

function isOctHalfTermWeekday(
  dt: Date,
  year: number,
  region: UkCalendarRegion,
): boolean {
  const monday =
    region === "scotland"
      ? getMondayInRange(year, 10, 8, 14)
      : getMondayInRange(year, 10, 24, 30);
  const delta = diffDaysUtc(dt, monday);
  return delta >= 0 && delta <= 4;
}

function isBlackFriday(monthNum: number, day: number, actualDow: number): boolean {
  return monthNum === 11 && actualDow === 4 && day >= 23 && day <= 29;
}

const MONDAY_LONG_WEEKEND_BHS = new Set<UkBankHolidayKind>([
  "early_may",
  "spring",
  "summer",
  "summer_scotland",
]);

function getBankHolidayLabel(kind: UkBankHolidayKind): string {
  switch (kind) {
    case "new_years_day":
      return "New Year's Day";
    case "new_years_day_sub":
      return "New Year's Day (Bank Holiday)";
    case "jan_2_scotland":
      return "2nd January (Scotland)";
    case "jan_2_scotland_sub":
      return "2nd January (Bank Holiday)";
    case "good_friday":
      return "Good Friday";
    case "easter_monday":
      return "Easter Monday";
    case "early_may":
      return "Early May Bank Holiday";
    case "spring":
      return "Spring Bank Holiday";
    case "summer":
      return "Summer Bank Holiday";
    case "summer_scotland":
      return "August Bank Holiday (Scotland)";
    case "christmas_day":
      return "Christmas Day";
    case "boxing_day":
      return "Boxing Day";
    case "christmas_sub":
      return "Christmas Bank Holiday";
  }
}

function isCommuterPeakSlot(slot30m: number): boolean {
  return (slot30m >= 13 && slot30m <= 18) || (slot30m >= 33 && slot30m <= 37);
}

interface InternalDayClassification {
  serviceDate: string;
  region: UkCalendarRegion;
  actualDow: number;
  effectiveDow: number;
  month: string;
  monthNum: number;
  day: number;
  regime: HistoricalDemandRegime;
  specialKind: UkSpecialDayKind;
  bankHolidayKind: UkBankHolidayKind | null;
  specialLabel: string | null;
  impactNote: string | null;
  allowUidProfile: boolean;
  suppress: boolean;
  isHolidayPattern: boolean;
  isSchoolHoliday: boolean;
  isGetawayOrBusyEvent: boolean;
  scaleForSlot: (slot30m: number) => number;
}

function classifyUkTravelDay(
  serviceDate: string,
  region: UkCalendarRegion,
): InternalDayClassification {
  const cleanDate = serviceDate.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cleanDate);

  if (!match) {
    return {
      serviceDate: cleanDate,
      region,
      actualDow: 0,
      effectiveDow: 0,
      month: "01",
      monthNum: 1,
      day: 1,
      regime: "normal",
      specialKind: "normal",
      bankHolidayKind: null,
      specialLabel: null,
      impactNote: null,
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: () => 1,
    };
  }

  const year = Number(match[1]);
  const month = match[2];
  const monthNum = Number(month);
  const day = Number(match[3]);
  const dt = addDaysUtc(year, monthNum, day, 0);
  const actualDow = getIsoDowMon0(dt);
  const isWeekend = actualDow >= 5;
  const holidays = getUkBankHolidays(year, region);
  const bankHolidayKind = holidays.get(cleanDate) ?? null;

  const easter = getEasterSunday(year);
  const easterDt = addDaysUtc(year, easter.month, easter.day, 0);
  const maundyThursdayDate = formatUtcDate(shiftDateUtc(easterDt, -3));
  const easterSaturdayDate = formatUtcDate(shiftDateUtc(easterDt, -1));
  const easterSundayDate = formatUtcDate(easterDt);
  const mothersDayDate = formatUtcDate(shiftDateUtc(easterDt, -21));

  const make = (
    overrides: Omit<
      InternalDayClassification,
      "serviceDate" | "region" | "actualDow" | "month" | "monthNum" | "day" | "bankHolidayKind"
    >,
  ): InternalDayClassification => ({
    serviceDate: cleanDate,
    region,
    actualDow,
    month,
    monthNum,
    day,
    bankHolidayKind,
    ...overrides,
  });

  // 1. Shutdown: Christmas Day & Boxing Day
  if (month === "12" && day === 25) {
    return make({
      effectiveDow: 6,
      regime: "shutdown",
      specialKind: "christmas_day",
      specialLabel: "Christmas Day",
      impactNote: "No National Rail service",
      allowUidProfile: false,
      suppress: true,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: () => 0,
    });
  }
  if (month === "12" && day === 26) {
    return make({
      effectiveDow: 6,
      regime: "shutdown",
      specialKind: "boxing_day",
      specialLabel: "Boxing Day",
      impactNote: "Very limited or no service",
      allowUidProfile: false,
      suppress: true,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: () => 0,
    });
  }

  // 2. Bank Holidays
  if (bankHolidayKind != null) {
    let scaleFactor = 0.95;
    if (bankHolidayKind === "new_years_day") {
      scaleFactor = 0.8;
    } else if (
      bankHolidayKind === "christmas_sub" ||
      bankHolidayKind === "jan_2_scotland" ||
      bankHolidayKind === "jan_2_scotland_sub"
    ) {
      scaleFactor = 0.85;
    } else if (bankHolidayKind === "new_years_day_sub") {
      scaleFactor = 0.9;
    }
    return make({
      effectiveDow: 6,
      regime: "bank_holiday",
      specialKind: "bank_holiday",
      specialLabel: getBankHolidayLabel(bankHolidayKind),
      impactNote: "Sunday-style pattern, no commuter rush",
      allowUidProfile: false,
      suppress: false,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: () => scaleFactor,
    });
  }

  // 3. Christmas Eve
  if (month === "12" && day === 24) {
    return make({
      effectiveDow: 5,
      regime: "festive_eve",
      specialKind: "christmas_eve",
      specialLabel: "Christmas Eve",
      impactNote: "Busiest late morning–midday, quiet after 18:00",
      allowUidProfile: false,
      suppress: false,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: (slot) => (slot < 20 ? 0.85 : slot < 36 ? 0.95 : 0.55),
    });
  }

  // 4. New Year's Eve
  if (month === "12" && day === 31) {
    return make({
      effectiveDow: 5,
      regime: "festive_eve",
      specialKind: "new_years_eve",
      specialLabel: "New Year's Eve",
      impactNote: "Lighter daytime, busier evening",
      allowUidProfile: false,
      suppress: false,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: (slot) => (slot < 36 ? 0.85 : 1.05),
    });
  }

  // 5. Twixmas (Dec 27..30 when not a bank holiday)
  if (month === "12" && day >= 27 && day <= 30) {
    return make({
      effectiveDow: actualDow <= 4 ? 5 : actualDow,
      regime: "twixmas",
      specialKind: "twixmas",
      specialLabel: "Festive break",
      impactNote: "Holiday pattern, no commuter rush",
      allowUidProfile: false,
      suppress: false,
      isHolidayPattern: true,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: () => 0.85,
    });
  }

  // 6. Pre-Christmas period (Dec 12..23)
  if (month === "12" && day >= 12 && day <= 23) {
    if (isWeekend && day >= 18) {
      return make({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        specialKind: "pre_christmas_weekend",
        specialLabel: "Pre-Christmas weekend",
        impactNote: "Busier midday–early evening",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) => (slot >= 20 && slot <= 37 ? 1.08 : 1.0),
      });
    }
    if (isWeekend) {
      return make({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        specialKind: "pre_christmas_weekend",
        specialLabel: "Pre-Christmas weekend",
        impactNote: "Busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) => (slot >= 20 && slot <= 37 ? 1.04 : 1.0),
      });
    }
    if (day >= 21) {
      return make({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        specialKind: "pre_christmas_getaway",
        specialLabel: "Christmas week",
        impactNote: "Lighter commuter rush, busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) =>
          isCommuterPeakSlot(slot)
            ? 0.82
            : slot >= 19 && slot <= 32
              ? 1.05
              : 0.95,
      });
    }
    if (day >= 18 && actualDow === 4) {
      return make({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        specialKind: "pre_christmas_getaway",
        specialLabel: "Pre-Christmas Friday",
        impactNote: "Busier late afternoon & evening",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) => (slot >= 32 && slot <= 44 ? 1.06 : 1.0),
      });
    }
    if (day >= 18) {
      return make({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        specialKind: "pre_christmas_getaway",
        specialLabel: "Pre-Christmas",
        impactNote: "Busier afternoon travel",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: () => 1.0,
      });
    }
  }

  // 7. Post-New-Year return (weekdays, non-BH)
  const isPostNewYearDay =
    region === "scotland" ? day === 3 || day === 4 : day === 2 || day === 3;
  if (month === "01" && isPostNewYearDay && !isWeekend) {
    return make({
      effectiveDow: actualDow,
      regime: "post_new_year",
      specialKind: "post_new_year",
      specialLabel: "Post-New Year",
      impactNote: "Quieter commuter peaks",
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: false,
      scaleForSlot: (slot) => (isCommuterPeakSlot(slot) ? 0.8 : 0.9),
    });
  }

  // 8. Bank holiday getaway days (checked BEFORE school holidays)
  if (cleanDate === maundyThursdayDate) {
    return make({
      effectiveDow: actualDow,
      regime: "getaway",
      specialKind: "bank_holiday_getaway",
      specialLabel: "Easter getaway",
      impactNote: "Heavier afternoon & evening",
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: true,
      scaleForSlot: (slot) =>
        slot >= 28 && slot <= 39
          ? 1.1
          : slot >= 13 && slot <= 18
            ? 0.92
            : 1.0,
    });
  }

  if (actualDow === 4) {
    const monAfter = formatUtcDate(shiftDateUtc(dt, 3));
    const monBh = holidays.get(monAfter);
    if (monBh && MONDAY_LONG_WEEKEND_BHS.has(monBh)) {
      return make({
        effectiveDow: actualDow,
        regime: "getaway",
        specialKind: "bank_holiday_getaway",
        specialLabel: "Bank holiday getaway",
        impactNote: "Earlier & busier afternoon",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) =>
          slot >= 26 && slot <= 37
            ? 1.08
            : slot >= 13 && slot <= 18
              ? 0.92
              : 1.0,
      });
    }
  }

  // 9. Bank holiday long weekends (Sat/Sun)
  if (cleanDate === easterSaturdayDate || cleanDate === easterSundayDate) {
    return make({
      effectiveDow: actualDow,
      regime: "special_event",
      specialKind: "bank_holiday_weekend",
      specialLabel: "Easter weekend",
      impactNote: "Busier leisure travel",
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: true,
      scaleForSlot: (slot) => (slot >= 20 && slot <= 39 ? 1.06 : 1.0),
    });
  }

  if (isWeekend) {
    const daysToMonday = actualDow === 5 ? 2 : 1;
    const monAfter = formatUtcDate(shiftDateUtc(dt, daysToMonday));
    const monBh = holidays.get(monAfter);
    if (monBh && MONDAY_LONG_WEEKEND_BHS.has(monBh)) {
      return make({
        effectiveDow: actualDow,
        regime: "special_event",
        specialKind: "bank_holiday_weekend",
        specialLabel: "Bank holiday weekend",
        impactNote: "Busier leisure travel",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: false,
        isGetawayOrBusyEvent: true,
        scaleForSlot: (slot) => (slot >= 20 && slot <= 39 ? 1.06 : 1.0),
      });
    }
  }

  // 10. Mother's Day & Black Friday
  if (cleanDate === mothersDayDate) {
    return make({
      effectiveDow: actualDow,
      regime: "special_event",
      specialKind: "mothers_day",
      specialLabel: "Mother's Day",
      impactNote: "Busier midday & afternoon",
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: true,
      scaleForSlot: (slot) => (slot >= 20 && slot <= 37 ? 1.06 : 1.0),
    });
  }

  if (isBlackFriday(monthNum, day, actualDow)) {
    return make({
      effectiveDow: actualDow,
      regime: "special_event",
      specialKind: "black_friday",
      specialLabel: "Black Friday",
      impactNote: "Busier afternoon & evening",
      allowUidProfile: true,
      suppress: false,
      isHolidayPattern: false,
      isSchoolHoliday: false,
      isGetawayOrBusyEvent: true,
      scaleForSlot: (slot) => (slot >= 30 && slot <= 42 ? 1.06 : 1.0),
    });
  }

  // 11. School holidays & half-terms (weekdays)
  if (!isWeekend) {
    if (isEasterHolidayWeekday(dt, easterDt)) {
      return make({
        effectiveDow: actualDow,
        regime: "school_holiday",
        specialKind: "easter_holiday",
        specialLabel: "Easter holidays",
        impactNote: "Softer commuter peaks, busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: true,
        isGetawayOrBusyEvent: false,
        scaleForSlot: (slot) =>
          isCommuterPeakSlot(slot)
            ? 0.9
            : slot >= 20 && slot <= 31
              ? 1.05
              : 1.0,
      });
    }

    if (isSummerHolidayWeekday(monthNum, day, region)) {
      return make({
        effectiveDow: actualDow,
        regime: "school_holiday",
        specialKind: "summer_holiday",
        specialLabel: "Summer holidays",
        impactNote: "Softer commuter peaks",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: true,
        isGetawayOrBusyEvent: false,
        scaleForSlot: (slot) => (isCommuterPeakSlot(slot) ? 0.95 : 1.0),
      });
    }

    if (isFebHalfTermWeekday(dt, year, region)) {
      return make({
        effectiveDow: actualDow,
        regime: "school_holiday",
        specialKind: "feb_half_term",
        specialLabel: "Feb half-term",
        impactNote: "Softer commuter peaks, busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: true,
        isGetawayOrBusyEvent: false,
        scaleForSlot: (slot) =>
          isCommuterPeakSlot(slot)
            ? 0.92
            : slot >= 20 && slot <= 31
              ? 1.04
              : 1.0,
      });
    }

    if (isMayHalfTermWeekday(dt, year, region)) {
      return make({
        effectiveDow: actualDow,
        regime: "school_holiday",
        specialKind: "may_half_term",
        specialLabel: "May half-term",
        impactNote: "Softer commuter peaks, busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: true,
        isGetawayOrBusyEvent: false,
        scaleForSlot: (slot) =>
          isCommuterPeakSlot(slot)
            ? 0.92
            : slot >= 20 && slot <= 31
              ? 1.04
              : 1.0,
      });
    }

    if (isOctHalfTermWeekday(dt, year, region)) {
      return make({
        effectiveDow: actualDow,
        regime: "school_holiday",
        specialKind: "oct_half_term",
        specialLabel: "Oct half-term",
        impactNote: "Softer commuter peaks, busier midday",
        allowUidProfile: true,
        suppress: false,
        isHolidayPattern: false,
        isSchoolHoliday: true,
        isGetawayOrBusyEvent: false,
        scaleForSlot: (slot) =>
          isCommuterPeakSlot(slot)
            ? 0.92
            : slot >= 20 && slot <= 31
              ? 1.04
              : 1.0,
      });
    }
  }

  // 12. Normal days + within-month payday cycle on leisure periods
  return make({
    effectiveDow: actualDow,
    regime: "normal",
    specialKind: "normal",
    specialLabel: null,
    impactNote: null,
    allowUidProfile: true,
    suppress: false,
    isHolidayPattern: false,
    isSchoolHoliday: false,
    isGetawayOrBusyEvent: false,
    scaleForSlot: (slot) => {
      const isLeisurePeriod = isWeekend || (actualDow === 4 && slot >= 34);
      if (!isLeisurePeriod) return 1.0;
      if (day >= 25 || day <= 3) return 1.05;
      if (day >= 12 && day <= 21) return 0.97;
      return 1.0;
    },
  });
}

/**
 * Returns day-level calendar intelligence (day of week, special day/holiday/vacation
 * classification, effective demand day, and short human-readable impact label).
 */
export function describeUkTravelDay(
  serviceDate: string,
  options?: { region?: UkCalendarRegion },
): UkTravelDayInfo {
  const region = options?.region ?? "england_wales";
  const c = classifyUkTravelDay(serviceDate, region);
  return {
    serviceDate: c.serviceDate,
    region: c.region,
    actualDow: c.actualDow,
    dayName: DAY_NAMES[c.actualDow] ?? "Monday",
    dayShort: DAY_SHORTS[c.actualDow] ?? "Mon",
    effectiveDow: c.effectiveDow,
    effectiveDowGroup: dowToGroup(c.effectiveDow),
    regime: c.regime,
    specialKind: c.specialKind,
    bankHolidayKind: c.bankHolidayKind,
    specialLabel: c.specialLabel,
    impactNote: c.impactNote,
    isHolidayPattern: c.isHolidayPattern,
    isShutdown: c.suppress,
    isSchoolHoliday: c.isSchoolHoliday,
    isGetawayOrBusyEvent: c.isGetawayOrBusyEvent,
  };
}

/**
 * Computes calendar-aware demand context (effective day-of-week, holiday regime,
 * UID profile eligibility, and seasonal/payday multiplier) for a UK service date
 * and 30-minute slot.
 */
export function getHistoricalDemandContext(
  serviceDate: string,
  slot30m: number,
  options?: { region?: UkCalendarRegion },
): HistoricalDemandContext {
  const region = options?.region ?? "england_wales";
  const clampedSlot = Math.max(0, Math.min(47, Math.floor(slot30m)));
  const c = classifyUkTravelDay(serviceDate, region);

  return {
    serviceDate: c.serviceDate,
    actualDow: c.actualDow,
    effectiveDow: c.effectiveDow,
    effectiveDowGroup: dowToGroup(c.effectiveDow),
    month: c.month,
    day: c.day,
    regime: c.regime,
    bankHolidayKind: c.bankHolidayKind,
    scaleFactor: c.scaleForSlot(clampedSlot),
    allowUidProfile: c.allowUidProfile,
    suppress: c.suppress,
  };
}

const STANDALONE_SPECIAL_KINDS = new Set<UkSpecialDayKind>([
  "christmas_day",
  "boxing_day",
  "bank_holiday",
  "christmas_eve",
  "new_years_eve",
  "mothers_day",
  "black_friday",
]);

/**
 * Formats the subtle day heading shown at the start of the peak summary line.
 */
export function formatPeakSummaryDayHeading(
  summary: Pick<
    UkTravelDayInfo,
    "dayName" | "dayShort" | "specialKind" | "specialLabel"
  >,
): string {
  if (summary.specialLabel) {
    if (STANDALONE_SPECIAL_KINDS.has(summary.specialKind)) {
      return summary.specialLabel;
    }
    return `${summary.dayShort} (${summary.specialLabel})`;
  }
  return `${summary.dayName}s`;
}

/**
 * Returns up to 5 `YYYY-MM` keys for the same calendar month across
 * `[Math.max(2023, year - 4) .. year]`.
 */
export function getSameMonthYearMonths(serviceDate: string): string[] {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(serviceDate.trim());
  if (!match) return [];
  const year = Number(match[1]);
  const month = match[2];
  const startYear = Math.max(2023, year - 4);
  const out: string[] = [];
  for (let y = startYear; y <= year; y++) {
    out.push(`${y}-${month}`);
  }
  return out;
}
