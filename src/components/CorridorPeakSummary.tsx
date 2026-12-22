"use client";

import { Fragment } from "react";
import type { CorridorDayPeakSummary } from "@/lib/queries/corridor-peak-summary";
import { formatPeakSummaryDayHeading } from "@/lib/rail/uk-calendar";

function renderFrequencyClause(summary: CorridorDayPeakSummary) {
  const high = summary.peakHighRatePct ?? 0;
  const nearFull = summary.peakNearFullRatePct ?? 0;

  if (nearFull >= 10) {
    return (
      <>
        {"Close to full (85%+) on "}
        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
          {nearFull}%
        </span>
        {" of peak trains"}
      </>
    );
  }

  if (nearFull >= 3 && high >= 20) {
    return (
      <>
        {"Busy (70%+) on "}
        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
          {high}%
        </span>
        {" of peak trains, close to full on "}
        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
          {nearFull}%
        </span>
      </>
    );
  }

  if (nearFull >= 3) {
    return (
      <>
        {"Close to full (85%+) on "}
        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
          {nearFull}%
        </span>
        {" of peak trains"}
      </>
    );
  }

  if (high >= 15) {
    return (
      <>
        {"Busy (70%+) on "}
        <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
          {high}%
        </span>
        {" of peak trains, rarely close to full"}
      </>
    );
  }

  return "Rarely close to full";
}

export function CorridorPeakSummary({
  summary,
  onJumpToTime,
}: {
  summary: CorridorDayPeakSummary;
  onJumpToTime?: (focusHm: string) => void;
}) {
  const dayHeading = formatPeakSummaryDayHeading(summary);

  if (summary.severity === "shutdown") {
    return (
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        <span className="font-medium text-[var(--text-primary)]">
          {dayHeading}
        </span>
        {summary.impactNote ? (
          <>
            {" · "}
            {summary.impactNote}
          </>
        ) : null}
      </p>
    );
  }

  if (summary.severity === "quiet" || summary.peakWindows.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">
        <span className="font-medium text-[var(--text-primary)]">
          {dayHeading}
        </span>
        {" · Usually quiet all day · Rarely close to full"}
        {summary.impactNote ? (
          <>
            {" · "}
            {summary.impactNote}
          </>
        ) : null}
      </p>
    );
  }

  const peakVerb = summary.severity === "busy" ? "Avoid" : "Busiest";

  return (
    <p className="text-xs leading-relaxed text-[var(--text-muted)]">
      <span className="font-medium text-[var(--text-primary)]">
        {dayHeading}
      </span>
      {" · "}
      {peakVerb}{" "}
      {summary.peakWindows.map((w, idx) => (
        <Fragment key={`${w.startSlot30m}-${w.endSlot30m}`}>
          {idx > 0 ? " & " : null}
          {onJumpToTime ? (
            <button
              type="button"
              onClick={() => onJumpToTime(w.focusHm)}
              aria-label={`View ${w.label} departures`}
              className="cursor-pointer font-mono font-medium tabular-nums text-[var(--text-primary)] underline decoration-[var(--border-control)] underline-offset-2 transition-colors hover:decoration-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
            >
              {w.label}
            </button>
          ) : (
            <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
              {w.label}
            </span>
          )}
        </Fragment>
      ))}
      {" · "}
      {renderFrequencyClause(summary)}
      {summary.impactNote ? (
        <>
          {" · "}
          {summary.impactNote}
        </>
      ) : null}
    </p>
  );
}
