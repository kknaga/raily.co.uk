"use client";

import { useId } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { formatUkDateShort } from "@/lib/rail/cadence";
import { addCalendarDays } from "@/lib/rail/operators";
import { startNavigationProgress } from "./NavigationProgress";

function buildDateHref(
  basePath: string,
  targetDate: string,
  preservedParams?: Record<string, string | undefined>,
): string {
  const sp = new URLSearchParams();
  if (preservedParams) {
    for (const [k, v] of Object.entries(preservedParams)) {
      if (v !== undefined && v !== "") {
        sp.set(k, v);
      }
    }
  }
  sp.set("date", targetDate);
  return `${basePath}?${sp.toString()}`;
}

export function TimetableDateBar({
  basePath,
  selectedDate,
  todayUk,
  preservedParams,
  modeLabel,
}: {
  basePath: string;
  selectedDate: string;
  todayUk: string;
  preservedParams?: Record<string, string | undefined>;
  modeLabel?: string;
}) {
  const router = useRouter();
  const dateInputId = useId();

  const yesterday = addCalendarDays(todayUk, -1);
  const tomorrow = addCalendarDays(todayUk, 1);
  const prevDay = addCalendarDays(selectedDate, -1);
  const nextDay = addCalendarDays(selectedDate, 1);

  const presets = [
    { label: "Yesterday", date: yesterday },
    { label: "Today", date: todayUk },
    { label: "Tomorrow", date: tomorrow },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center">
          <Link
            rel="nofollow"
            href={buildDateHref(basePath, prevDay, preservedParams)}
            aria-label={`Previous day (${prevDay})`}
            title={`Previous day (${prevDay})`}
            className="inline-flex min-h-10 w-10 items-center justify-center rounded-l-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 sm:w-8"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
          <span className="inline-flex min-h-10 items-center border-y border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-semibold text-[var(--text-primary)] sm:min-h-8">
            {formatUkDateShort(selectedDate, todayUk)}
            <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--text-muted)]">
              ({selectedDate})
            </span>
          </span>
          <Link
            rel="nofollow"
            href={buildDateHref(basePath, nextDay, preservedParams)}
            aria-label={`Next day (${nextDay})`}
            title={`Next day (${nextDay})`}
            className="inline-flex min-h-10 w-10 items-center justify-center rounded-r-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 sm:w-8"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((p) => {
            const active = selectedDate === p.date;
            return (
              <Link
                key={p.label}
                rel="nofollow"
                href={buildDateHref(basePath, p.date, preservedParams)}
                aria-current={active ? "page" : undefined}
                className={
                  active
                    ? "inline-flex min-h-10 items-center rounded-[2px] border border-[var(--rail-blue)] bg-[var(--rail-blue)] px-2.5 text-xs font-semibold text-[var(--on-rail-blue)] sm:min-h-8"
                    : "inline-flex min-h-10 items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8"
                }
              >
                {p.label}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {modeLabel ? (
          <span className="hidden font-mono text-[11px] text-[var(--text-muted)] md:inline">
            {modeLabel}
          </span>
        ) : null}
        <label
          htmlFor={dateInputId}
          className="text-xs font-medium text-[var(--text-muted)]"
        >
          Jump to date
        </label>
        <div className="relative flex items-center">
          <Calendar
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            id={dateInputId}
            type="date"
            value={selectedDate}
            onChange={(e) => {
              const next = e.target.value;
              if (next && /^\d{4}-\d{2}-\d{2}$/.test(next)) {
                const href = buildDateHref(basePath, next, preservedParams);
                startNavigationProgress(href);
                router.push(href);
              }
            }}
            className="min-h-10 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] pl-8 pr-2.5 text-base text-[var(--text-primary)] focus:border-[var(--rail-blue)] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 sm:text-xs"
          />
        </div>
      </div>
    </div>
  );
}
