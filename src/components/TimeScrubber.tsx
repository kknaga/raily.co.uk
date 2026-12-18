"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { addCalendarDays } from "@/lib/rail/operators";

export interface TimeSelection {
  date: string;
  atTime: string;
  mode: "now" | "offset" | "custom";
}

function getUkNowParts(): { date: string; minutes: number } {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const timeFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  const [hh, mm] = timeFmt.split(":").map(Number);
  return {
    date: dateFmt,
    minutes: (hh === 24 ? 0 : hh) * 60 + mm,
  };
}

function formatMinutesAsHm(totalMinutes: number): { hm: string; dayOffset: number } {
  const dayOffset = Math.floor(totalMinutes / 1440);
  const mod = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = Math.floor(mod / 60);
  const mm = mod % 60;
  return {
    hm: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
    dayOffset,
  };
}

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function TimeScrubber({
  todayUk,
  selectedDate,
  selectedTime,
  isNowMode,
  onSelect,
  loading = false,
}: {
  todayUk: string;
  selectedDate: string;
  selectedTime: string;
  isNowMode: boolean;
  onSelect: (next: TimeSelection) => void;
  loading?: boolean;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const nowParts = getUkNowParts();
  const smartEvening = nowParts.minutes >= 19 * 60;
  const smartMorning = nowParts.minutes < 11 * 60;
  const smartChip = smartEvening
    ? {
        label: "Tomorrow 08:00",
        date: addCalendarDays(todayUk, 1),
        atTime: "08:00",
      }
    : smartMorning
      ? {
          label: "17:30 peak",
          date: todayUk,
          atTime: "17:30",
        }
      : {
          label: "17:30 peak",
          date: todayUk,
          atTime: "17:30",
        };

  function applyOffsetFromNow(deltaMin: number) {
    const base = getUkNowParts();
    const { hm, dayOffset } = formatMinutesAsHm(base.minutes + deltaMin);
    onSelect({
      date: addCalendarDays(base.date, dayOffset),
      atTime: hm,
      mode: "offset",
    });
  }

  function stepCurrentTime(deltaMin: number) {
    const curMin = hmToMinutes(selectedTime);
    const { hm, dayOffset } = formatMinutesAsHm(curMin + deltaMin);
    onSelect({
      date: addCalendarDays(selectedDate, dayOffset),
      atTime: hm,
      mode: "custom",
    });
  }

  const tomorrowUk = addCalendarDays(todayUk, 1);

  return (
    <div className="space-y-2">
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => {
            const base = getUkNowParts();
            const { hm } = formatMinutesAsHm(base.minutes);
            onSelect({ date: base.date, atTime: hm, mode: "now" });
          }}
          aria-pressed={isNowMode}
          className={`inline-flex min-h-10 shrink-0 items-center rounded-[3px] border px-3 text-xs font-semibold transition-colors sm:min-h-8 ${
            isNowMode
              ? "border-[var(--rail-blue)] bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
              : "border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--rail-blue)]"
          }`}
        >
          Now
        </button>

        {[30, 60, 120].map((mins) => {
          const label = mins === 30 ? "+30m" : mins === 60 ? "+1h" : "+2h";
          return (
            <button
              key={mins}
              type="button"
              onClick={() => applyOffsetFromNow(mins)}
              className="inline-flex min-h-10 shrink-0 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)] sm:min-h-8"
            >
              {label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() =>
            onSelect({
              date: smartChip.date,
              atTime: smartChip.atTime,
              mode: "custom",
            })
          }
          className={`inline-flex min-h-10 shrink-0 items-center rounded-[3px] border px-3 text-xs font-medium transition-colors sm:min-h-8 ${
            !isNowMode &&
            selectedDate === smartChip.date &&
            selectedTime === smartChip.atTime
              ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] font-semibold text-[var(--rail-blue)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
          }`}
        >
          {smartChip.label}
        </button>

        <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />

        <button
          type="button"
          onClick={() => stepCurrentTime(-30)}
          aria-label="30 minutes earlier"
          className="inline-flex min-h-10 w-9 shrink-0 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8 sm:w-8"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <span className="shrink-0 px-1 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
          {selectedDate !== todayUk
            ? `${selectedDate === tomorrowUk ? "Tmrw" : selectedDate.slice(5)} `
            : ""}
          {selectedTime}
        </span>
        <button
          type="button"
          onClick={() => stepCurrentTime(30)}
          aria-label="30 minutes later"
          className="inline-flex min-h-10 w-9 shrink-0 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-8 sm:w-8"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setPickerOpen((o) => !o)}
          aria-expanded={pickerOpen}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[3px] border px-3 text-xs font-medium transition-colors sm:min-h-8 ${
            pickerOpen
              ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
              : "border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--rail-blue)]"
          }`}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Pick time</span>
        </button>

        {loading ? (
          <span className="ml-1 shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
            Updating…
          </span>
        ) : null}
      </div>

      {pickerOpen ? (
        <div className="flex flex-wrap items-end gap-2.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-3 text-xs">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="scrubber-date"
              className="font-medium text-[var(--text-muted)]"
            >
              Day
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  onSelect({
                    date: todayUk,
                    atTime: selectedTime,
                    mode: "custom",
                  })
                }
                className={`min-h-9 rounded-[2px] border px-2.5 font-medium ${
                  selectedDate === todayUk
                    ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  onSelect({
                    date: tomorrowUk,
                    atTime: selectedTime,
                    mode: "custom",
                  })
                }
                className={`min-h-9 rounded-[2px] border px-2.5 font-medium ${
                  selectedDate === tomorrowUk
                    ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                }`}
              >
                Tomorrow
              </button>
              <input
                id="scrubber-date"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    onSelect({
                      date: e.target.value,
                      atTime: selectedTime,
                      mode: "custom",
                    });
                  }
                }}
                className="min-h-9 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="scrubber-time"
              className="font-medium text-[var(--text-muted)]"
            >
              Leaving after
            </label>
            <input
              id="scrubber-time"
              type="time"
              value={selectedTime}
              onChange={(e) => {
                if (e.target.value) {
                  onSelect({
                    date: selectedDate,
                    atTime: e.target.value,
                    mode: "custom",
                  });
                }
              }}
              className="min-h-9 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--text-primary)]"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
