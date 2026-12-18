export type CrowdingChartView = "day" | "week" | "year";

export const CHART_VIEW_OPTIONS: Array<{ id: CrowdingChartView; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "year", label: "Year" },
];

export const DOW_FILTER_OPTIONS = [
  { value: "all", label: "All days" },
  { value: "weekday", label: "Weekdays" },
  { value: "weekend", label: "Weekends" },
  { value: "0", label: "Mon" },
  { value: "1", label: "Tue" },
  { value: "2", label: "Wed" },
  { value: "3", label: "Thu" },
  { value: "4", label: "Fri" },
  { value: "5", label: "Sat" },
  { value: "6", label: "Sun" },
];

export const TIME_BAND_FILTER_OPTIONS = [
  { value: "all", label: "All day" },
  { value: "am_peak", label: "AM peak" },
  { value: "midday", label: "Midday" },
  { value: "pm_peak", label: "PM peak" },
  { value: "evening", label: "Evening" },
];

export const INLINE_SELECT_CLASS =
  "h-7 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] outline-none transition-colors hover:border-[var(--train-border)] focus-visible:border-[var(--train-ink)]";

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Formats YYYY-MM cleanly for tooltips ("Oct 2025") and compact axis ticks. */
export function formatYearMonthLabel(ym: string, compact = false): string {
  const [yr, moStr] = ym.split("-");
  const mIdx = Number.parseInt(moStr ?? "", 10) - 1;
  const mon = MONTH_SHORT[mIdx] ?? ym;
  if (!yr) return mon;
  return compact ? `${mon} '${yr.slice(2)}` : `${mon} ${yr}`;
}

/** Extracts unique YYYY years descending from a list of YYYY-MM strings. */
export function extractAvailableYears(availableMonths: string[]): string[] {
  return Array.from(
    new Set(
      availableMonths
        .map((m) => m.slice(0, 4))
        .filter((y) => /^\d{4}$/.test(y)),
    ),
  ).sort((a, b) => b.localeCompare(a));
}

/** Computes evenly spaced, collision-free axis ticks for monthly sequences. */
export function formatMonthTickLabel(
  ym: string,
  idx: number,
  total: number,
  singleYear: boolean,
): string {
  if (total <= 1) return formatYearMonthLabel(ym, true);
  if (total <= 7) {
    return singleYear
      ? (MONTH_SHORT[Number.parseInt(ym.slice(5, 7), 10) - 1] ?? ym)
      : formatYearMonthLabel(ym, true);
  }
  const maxTicks = total <= 12 ? 6 : 5;
  const step = Math.max(2, Math.ceil((total - 1) / (maxTicks - 1)));
  const isAnchor = idx === 0 || idx === total - 1;
  const nearEnd = total - 1 - idx < Math.max(2, Math.floor(step * 0.6));
  if (!isAnchor && (idx % step !== 0 || nearEnd)) return "";
  return singleYear
    ? (MONTH_SHORT[Number.parseInt(ym.slice(5, 7), 10) - 1] ?? ym)
    : formatYearMonthLabel(ym, true);
}
