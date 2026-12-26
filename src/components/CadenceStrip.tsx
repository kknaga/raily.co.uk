import Link from "next/link";
import { formatTimeHm } from "@/lib/format";
import {
  formatMinutesUntil,
  formatUkDateShort,
  type DayCadenceSummary,
} from "@/lib/rail/cadence";

export interface NextTrainPreview {
  rid: string;
  scheduledDeparture: string | null;
  isCancelled: boolean;
  status: string;
  depPlatform?: string | null;
}

export function CadenceStrip({
  cadence,
  selectedDate,
  todayUk,
  nowIso,
  upcomingCount,
  previousCount,
  nextTrain,
}: {
  cadence: DayCadenceSummary;
  selectedDate: string;
  todayUk: string;
  nowIso?: string;
  upcomingCount: number;
  previousCount: number;
  nextTrain?: NextTrainPreview | null;
}) {
  const isToday = selectedDate === todayUk;
  const isFutureDate = selectedDate > todayUk;
  const nowDate = nowIso ? new Date(nowIso) : null;
  const countdown =
    isToday && nextTrain && nowDate && !Number.isNaN(nowDate.getTime())
      ? formatMinutesUntil(nextTrain.scheduledDeparture, nowDate)
      : null;

  const frequencySubtext =
    cadence.trainsPerHour != null
      ? `~${cadence.trainsPerHour} trains/hr average`
      : cadence.totalTrips > 0
        ? "Full-day service pattern"
        : "No departures recorded";

  const departuresSubtext = isToday
    ? `${upcomingCount} upcoming · ${previousCount} earlier`
    : isFutureDate
      ? `${cadence.activeTrips} scheduled active`
      : `${cadence.activeTrips} ran · ${cadence.totalTrips - cadence.activeTrips} cancelled`;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <p className="text-xs font-medium text-[var(--text-muted)]">Cadence</p>
        <p className="mt-1 font-serif text-lg font-semibold text-[var(--text-primary)]">
          {cadence.cadenceLabel}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          {frequencySubtext}
        </p>
      </div>

      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <p className="text-xs font-medium text-[var(--text-muted)]">
          {formatUkDateShort(selectedDate, todayUk)} trips
        </p>
        <p className="metric-figure mt-1 text-lg font-semibold text-[var(--text-primary)]">
          {cadence.totalTrips} {cadence.totalTrips === 1 ? "train" : "trains"}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          {departuresSubtext}
        </p>
      </div>

      <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
        <p className="text-xs font-medium text-[var(--text-muted)]">Service span</p>
        <p className="metric-figure mt-1 text-lg font-semibold text-[var(--text-primary)]">
          {cadence.spanLabel ?? "-"}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          Scheduled UK departure span
        </p>
      </div>

      <div className="rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--rail-blue)] bg-[var(--bg-surface)] px-4 py-3">
        <p className="text-xs font-medium text-[var(--text-muted)]">
          {isToday ? "Next departure" : "View"}
        </p>
        {isToday && nextTrain ? (
          <>
            <p className="mt-1 flex items-baseline gap-2">
              <Link
                href={`/train/${encodeURIComponent(nextTrain.rid)}`}
                className="font-mono text-lg font-semibold text-[var(--rail-blue)] hover:underline"
              >
                {formatTimeHm(nextTrain.scheduledDeparture)}
              </Link>
              {countdown ? (
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {countdown}
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {nextTrain.isCancelled
                ? "Cancelled"
                : nextTrain.depPlatform
                  ? `Platform ${nextTrain.depPlatform}`
                  : nextTrain.status === "running"
                    ? "En route"
                    : "Scheduled"}
            </p>
          </>
        ) : (
          <>
            <p className="mt-1 font-serif text-lg font-semibold text-[var(--text-primary)]">
              {isFutureDate
                ? "Scheduled"
                : isToday
                  ? "Service ended"
                  : "Historical"}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {isFutureDate
                ? "Advance departure list"
                : isToday
                  ? "No more departures today"
                  : `Recorded for ${selectedDate}`}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
