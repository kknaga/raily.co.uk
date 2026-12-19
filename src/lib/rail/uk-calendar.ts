export type UkBankHolidayKind =
  | "new_years_day"
  | "new_years_day_sub"
  | "good_friday"
  | "easter_monday"
  | "early_may"
  | "spring"
  | "summer"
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
  | "school_holiday"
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

export function dowToGroup(dow: number): DowGroup {
  if (dow === 5) return "sat";
  if (dow === 6) return "sun";
  return "weekday";
}

function formatUtcDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDaysUtc(year: number, month: number, day: number, delta: number): Date {
  return new Date(Date.UTC(year, month - 1, day + delta, 12, 0, 0));
}

function getIsoDowMon0(dt: Date): number {
  const d = dt.getUTCDay(); // 0=Sun..6=Sat
  return d === 0 ? 6 : d - 1;
}

function diffDaysUtc(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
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
 * Returns England & Wales National Rail public holidays for a given year.
 */
export function getUkBankHolidays(year: number): Map<string, UkBankHolidayKind> {
  const holidays = new Map<string, UkBankHolidayKind>();

  // New Year's Day + substitute Monday if Jan 1 falls on Sat/Sun
  const nyd = addDaysUtc(year, 1, 1, 0);
  holidays.set(formatUtcDate(nyd), "new_years_day");
  const nydDow = getIsoDowMon0(nyd);
  if (nydDow === 5) {
    // Sat -> Mon Jan 3
    holidays.set(formatUtcDate(addDaysUtc(year, 1, 3, 0)), "new_years_day_sub");
  } else if (nydDow === 6) {
    // Sun -> Mon Jan 2
    holidays.set(formatUtcDate(addDaysUtc(year, 1, 2, 0)), "new_years_day_sub");
  }

  // Good Friday (Easter - 2d) and Easter Monday (Easter + 1d)
  const easter = getEasterSunday(year);
  const easterDt = addDaysUtc(year, easter.month, easter.day, 0);
  holidays.set(
    formatUtcDate(addDaysUtc(easterDt.getUTCFullYear(), easterDt.getUTCMonth() + 1, easterDt.getUTCDate(), -2)),
    "good_friday",
  );
  holidays.set(
    formatUtcDate(addDaysUtc(easterDt.getUTCFullYear(), easterDt.getUTCMonth() + 1, easterDt.getUTCDate(), 1)),
    "easter_monday",
  );

  // Early May Bank Holiday (first Monday of May)
  const may1 = addDaysUtc(year, 5, 1, 0);
  const may1Dow = getIsoDowMon0(may1);
  const earlyMayOffset = may1Dow === 0 ? 0 : 7 - may1Dow;
  holidays.set(formatUtcDate(addDaysUtc(year, 5, 1 + earlyMayOffset, 0)), "early_may");

  // Spring Bank Holiday (last Monday of May)
  const may31 = addDaysUtc(year, 5, 31, 0);
  const may31Dow = getIsoDowMon0(may31);
  holidays.set(formatUtcDate(addDaysUtc(year, 5, 31 - may31Dow, 0)), "spring");

  // Summer Bank Holiday (last Monday of August)
  const aug31 = addDaysUtc(year, 8, 31, 0);
  const aug31Dow = getIsoDowMon0(aug31);
  holidays.set(formatUtcDate(addDaysUtc(year, 8, 31 - aug31Dow, 0)), "summer");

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

function isCommuterPeakSlot(slot30m: number): boolean {
  return (slot30m >= 13 && slot30m <= 18) || (slot30m >= 33 && slot30m <= 37);
}

/**
 * Computes calendar-aware demand context (effective day-of-week, holiday regime,
 * UID profile eligibility, and seasonal/payday multiplier) for a UK service date
 * and 30-minute slot.
 */
export function getHistoricalDemandContext(
  serviceDate: string,
  slot30m: number,
): HistoricalDemandContext {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(serviceDate.trim());
  const clampedSlot = Math.max(0, Math.min(47, Math.floor(slot30m)));

  if (!match) {
    return {
      serviceDate,
      actualDow: 0,
      effectiveDow: 0,
      effectiveDowGroup: "weekday",
      month: "01",
      day: 1,
      regime: "normal",
      bankHolidayKind: null,
      scaleFactor: 1,
      allowUidProfile: true,
      suppress: false,
    };
  }

  const year = Number(match[1]);
  const month = match[2];
  const monthNum = Number(month);
  const day = Number(match[3]);
  const dt = addDaysUtc(year, monthNum, day, 0);
  const actualDow = getIsoDowMon0(dt);
  const isWeekend = actualDow >= 5;
  const holidays = getUkBankHolidays(year);
  const bankHolidayKind = holidays.get(serviceDate.trim()) ?? null;

  const makeCtx = (
    overrides: Partial<HistoricalDemandContext> & {
      effectiveDow: number;
      regime: HistoricalDemandRegime;
      scaleFactor: number;
      allowUidProfile: boolean;
      suppress?: boolean;
    },
  ): HistoricalDemandContext => ({
    serviceDate: serviceDate.trim(),
    actualDow,
    effectiveDowGroup: dowToGroup(overrides.effectiveDow),
    month,
    day,
    bankHolidayKind,
    suppress: false,
    ...overrides,
  });

  // 1. Shutdown: Christmas Day & Boxing Day
  if (month === "12" && (day === 25 || day === 26)) {
    return makeCtx({
      effectiveDow: 6,
      regime: "shutdown",
      scaleFactor: 0,
      allowUidProfile: false,
      suppress: true,
    });
  }

  // 2. Bank Holidays
  if (bankHolidayKind != null) {
    let scaleFactor = 0.95;
    if (bankHolidayKind === "new_years_day") {
      scaleFactor = 0.8;
    } else if (bankHolidayKind === "christmas_sub") {
      scaleFactor = 0.85;
    } else if (bankHolidayKind === "new_years_day_sub") {
      scaleFactor = 0.9;
    }
    return makeCtx({
      effectiveDow: 6,
      regime: "bank_holiday",
      scaleFactor,
      allowUidProfile: false,
    });
  }

  // 3. Christmas Eve
  if (month === "12" && day === 24) {
    const scaleFactor =
      clampedSlot < 20 ? 0.85 : clampedSlot < 36 ? 0.95 : 0.55;
    return makeCtx({
      effectiveDow: 5,
      regime: "festive_eve",
      scaleFactor,
      allowUidProfile: false,
    });
  }

  // 4. New Year's Eve
  if (month === "12" && day === 31) {
    const scaleFactor = clampedSlot < 36 ? 0.85 : 1.05;
    return makeCtx({
      effectiveDow: 5,
      regime: "festive_eve",
      scaleFactor,
      allowUidProfile: false,
    });
  }

  // 5. Twixmas (Dec 27..30 when not a bank holiday)
  if (month === "12" && day >= 27 && day <= 30) {
    return makeCtx({
      effectiveDow: actualDow <= 4 ? 5 : actualDow,
      regime: "twixmas",
      scaleFactor: 0.85,
      allowUidProfile: false,
    });
  }

  // 6. Pre-Christmas period (Dec 18..23)
  if (month === "12" && day >= 18 && day <= 23) {
    if (isWeekend) {
      const scaleFactor = clampedSlot >= 20 && clampedSlot <= 37 ? 1.08 : 1.0;
      return makeCtx({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        scaleFactor,
        allowUidProfile: true,
      });
    }
    if (day >= 21) {
      const scaleFactor = isCommuterPeakSlot(clampedSlot)
        ? 0.82
        : clampedSlot >= 19 && clampedSlot <= 32
          ? 1.05
          : 0.95;
      return makeCtx({
        effectiveDow: actualDow,
        regime: "pre_christmas",
        scaleFactor,
        allowUidProfile: true,
      });
    }
    return makeCtx({
      effectiveDow: actualDow,
      regime: "pre_christmas",
      scaleFactor: 1.0,
      allowUidProfile: true,
    });
  }

  // 7. Post-New-Year return (Jan 2..3 when weekday and not a bank holiday)
  if (month === "01" && (day === 2 || day === 3) && !isWeekend) {
    return makeCtx({
      effectiveDow: actualDow,
      regime: "post_new_year",
      scaleFactor: isCommuterPeakSlot(clampedSlot) ? 0.8 : 0.9,
      allowUidProfile: true,
    });
  }

  // 8. Easter & August school holidays (weekdays)
  if (!isWeekend) {
    const easter = getEasterSunday(year);
    const easterDt = addDaysUtc(year, easter.month, easter.day, 0);
    const goodFriday = addDaysUtc(
      easterDt.getUTCFullYear(),
      easterDt.getUTCMonth() + 1,
      easterDt.getUTCDate(),
      -2,
    );
    const easterMonday = addDaysUtc(
      easterDt.getUTCFullYear(),
      easterDt.getUTCMonth() + 1,
      easterDt.getUTCDate(),
      1,
    );
    const daysBeforeGf = diffDaysUtc(goodFriday, dt);
    const daysAfterEm = diffDaysUtc(dt, easterMonday);
    const inEasterBreak =
      (daysBeforeGf >= 1 && daysBeforeGf <= 7) ||
      (daysAfterEm >= 1 && daysAfterEm <= 7);

    if (inEasterBreak) {
      const scaleFactor = isCommuterPeakSlot(clampedSlot)
        ? 0.9
        : clampedSlot >= 20 && clampedSlot <= 31
          ? 1.05
          : 1.0;
      return makeCtx({
        effectiveDow: actualDow,
        regime: "school_holiday",
        scaleFactor,
        allowUidProfile: true,
      });
    }

    if (month === "08" && day <= 25) {
      return makeCtx({
        effectiveDow: actualDow,
        regime: "school_holiday",
        scaleFactor: isCommuterPeakSlot(clampedSlot) ? 0.95 : 1.0,
        allowUidProfile: true,
      });
    }
  }

  // 9. Normal days + within-month payday cycle on leisure periods
  const isLeisurePeriod =
    isWeekend || (actualDow === 4 && clampedSlot >= 34);
  let scaleFactor = 1.0;
  if (isLeisurePeriod) {
    if (day >= 25 || day <= 3) {
      scaleFactor = 1.05;
    } else if (day >= 12 && day <= 21) {
      scaleFactor = 0.97;
    }
  }

  return makeCtx({
    effectiveDow: actualDow,
    regime: "normal",
    scaleFactor,
    allowUidProfile: true,
  });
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
