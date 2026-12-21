"use client";

import Link from "next/link";
import { formatTimeHm } from "@/lib/format";
import type {
  CompletedCoachSummary,
  LiveCoachReading,
  LiveTripLocation,
  LiveTripSnapshot,
  LiveTripStop,
} from "@/lib/queries/live-trips";
import { SaveTripButton } from "./SaveTripButton";

export function formatRelativeUpdated(
  iso: string | null | undefined,
  nowMs?: number,
): string | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  const ref = nowMs ?? Date.now();
  const diffSec = Math.max(0, Math.round((ref - ts) / 1000));
  if (diffSec < 45) return "Updated just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Updated ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `Updated ${diffHr}h ago`;
}

function getCapacityTone(pct: number): {
  barVar: string;
  textVar: string;
  label: string;
} {
  if (pct < 50) {
    return {
      barVar: "var(--crowd-quiet)",
      textVar: "var(--crowd-quiet)",
      label: "Seats free",
    };
  }
  if (pct < 75) {
    return {
      barVar: "var(--crowd-moderate)",
      textVar: "var(--crowd-moderate)",
      label: "Moderate",
    };
  }
  if (pct < 90) {
    return {
      barVar: "var(--crowd-busy)",
      textVar: "var(--crowd-busy)",
      label: "Busy",
    };
  }
  return {
    barVar: "var(--crowd-very-busy)",
    textVar: "var(--crowd-very-busy)",
    label: "Very crowded",
  };
}

function formatLocationText(loc: LiveTripLocation | null): string | null {
  if (!loc) return null;
  return loc.state === "at"
    ? `At ${loc.stationName}`
    : `Left ${loc.stationName}`;
}

function formatMinutesUntilDep(
  depIso: string | null,
  nowMs?: number,
): string | null {
  if (!depIso) return null;
  const ts = Date.parse(depIso);
  if (Number.isNaN(ts)) return null;
  const ref = nowMs ?? Date.now();
  const diffMin = Math.round((ts - ref) / 60_000);
  if (diffMin <= 0 || diffMin > 120) return null;
  return `in ${diffMin}m`;
}

function LiveLocationFooter({
  location,
  updatedAt,
  nowMs,
}: {
  location: LiveTripLocation | null;
  updatedAt: string | null;
  nowMs?: number;
}) {
  const locText = formatLocationText(location);
  const updatedText = formatRelativeUpdated(updatedAt, nowMs);

  return (
    <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
      {locText ? (
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--live-ink)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--live-ink)]"
            aria-hidden="true"
          />
          <span>{locText}</span>
        </span>
      ) : (
        <span />
      )}
      {updatedText ? (
        <span className="font-mono tabular-nums text-[var(--text-muted)]">
          {updatedText}
        </span>
      ) : null}
    </div>
  );
}

type EmptyCoachSlot = {
  coachNumber: string;
  coachClass: string | null;
};

function resolveEmptyCoaches(trip: LiveTripSnapshot): EmptyCoachSlot[] {
  if (trip.liveCoaches.length > 0) {
    return trip.liveCoaches.map((c) => ({
      coachNumber: c.coachNumber,
      coachClass: c.coachClass ?? null,
    }));
  }
  if (trip.carriageCount && trip.carriageCount > 0) {
    return Array.from({ length: trip.carriageCount }, (_, i) => ({
      coachNumber: String(i + 1),
      coachClass: null,
    }));
  }
  return ["1", "2", "3", "4"].map((n) => ({
    coachNumber: n,
    coachClass: null,
  }));
}

function EmptyCarriagesDiagram({
  coaches,
  statusText,
  rightText,
  footerLabel,
  isCompact,
  ariaLabel,
}: {
  coaches: EmptyCoachSlot[];
  statusText: string;
  rightText?: string | null;
  footerLabel?: string | null;
  isCompact: boolean;
  ariaLabel: string;
}) {
  const isWide = coaches.length > 10;
  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(34px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };
  const carHeight = isCompact ? "h-11 sm:h-12" : "h-14 sm:h-16";

  const trainBody = (
    <div className={isWide ? "min-w-max space-y-1.5" : "w-full space-y-1.5"}>
      <div className="flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
        <span>← Front</span>
        <span>Rear →</span>
      </div>

      {/* Coach labels */}
      <div className="grid gap-1" style={gridStyle}>
        {coaches.map((c, idx) => {
          const isFirstClass =
            c.coachClass && c.coachClass.toLowerCase().includes("first");
          return (
            <span
              key={`elbl-${c.coachNumber}-${idx}`}
              className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
            >
              {c.coachNumber}
              {isFirstClass ? " · 1st" : ""}
            </span>
          );
        })}
      </div>

      {/* Empty carriage boxes on track */}
      <div className="relative pb-[3px]">
        <div className="grid items-end gap-1" style={gridStyle}>
          {coaches.map((c, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === coaches.length - 1 && coaches.length > 1;
            const shapeClass = isFirst
              ? "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[3px] rounded-br-[3px]"
              : isLast
                ? "rounded-tr-[10px] rounded-br-[3px] rounded-tl-[3px] rounded-bl-[3px]"
                : "rounded-[3px]";

            return (
              <div key={`ecar-${c.coachNumber}-${idx}`} className="relative min-w-0">
                <div
                  className={`relative flex w-full items-end overflow-hidden border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${shapeClass} ${carHeight}`}
                />
                {idx < coaches.length - 1 ? (
                  <span
                    className="pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 bg-[var(--border-control)]"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
          aria-hidden="true"
        />
      </div>

      {/* Bottom row (exact same height as live % row) */}
      {footerLabel ? (
        <div className="h-[14px] pt-0.5 text-center font-mono text-xs leading-none text-[var(--text-muted)]">
          {footerLabel}
        </div>
      ) : (
        <div className="grid gap-1 pt-0.5" style={gridStyle}>
          {coaches.map((c, idx) => (
            <span
              key={`epct-${c.coachNumber}-${idx}`}
              className="text-center font-mono text-xs leading-none text-[var(--text-muted)]"
            >
              —
            </span>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-2.5">
      <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
        {rightText ? (
          <span className="font-mono tabular-nums text-[var(--text-muted)]">
            {rightText}
          </span>
        ) : null}
      </div>

      <div aria-label={ariaLabel}>
        {isWide ? (
          <div className="no-scrollbar overflow-x-auto pb-1">{trainBody}</div>
        ) : (
          trainBody
        )}
      </div>
    </div>
  );
}

function MutedCarriagesDiagram({
  coaches,
  statusText,
  rightText,
  isCompact,
  ariaLabel,
  titleSuffix,
}: {
  coaches: LiveCoachReading[];
  statusText: string;
  rightText?: string | null;
  isCompact: boolean;
  ariaLabel: string;
  titleSuffix?: string;
}) {
  const isWide = coaches.length > 10;
  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(34px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };
  const carHeight = isCompact ? "h-11 sm:h-12" : "h-14 sm:h-16";

  const trainBody = (
    <div className={isWide ? "min-w-max space-y-1.5" : "w-full space-y-1.5"}>
      <div className="flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
        <span>← Front</span>
        <span>Rear →</span>
      </div>

      <div className="grid gap-1" style={gridStyle}>
        {coaches.map((c: LiveCoachReading, idx: number) => {
          const isFirstClass =
            c.coachClass && c.coachClass.toLowerCase().includes("first");
          return (
            <span
              key={`mlbl-${c.coachNumber}-${idx}`}
              className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
            >
              {c.coachNumber}
              {isFirstClass ? " · 1st" : ""}
            </span>
          );
        })}
      </div>

      <div className="relative pb-[3px]">
        <div className="grid items-end gap-1" style={gridStyle}>
          {coaches.map((c: LiveCoachReading, idx: number) => {
            const clamped = Math.max(0, Math.min(100, c.loadingPct));
            const isFirst = idx === 0;
            const isLast = idx === coaches.length - 1 && coaches.length > 1;
            const shapeClass = isFirst
              ? "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[3px] rounded-br-[3px]"
              : isLast
                ? "rounded-tr-[10px] rounded-br-[3px] rounded-tl-[3px] rounded-bl-[3px]"
                : "rounded-[3px]";

            return (
              <div
                key={`mcar-${c.coachNumber}-${idx}`}
                className="relative min-w-0"
                title={`Coach ${c.coachNumber}: ${clamped}%${titleSuffix ? ` ${titleSuffix}` : ""}`}
              >
                <div
                  className={`relative flex w-full items-end overflow-hidden border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${shapeClass} ${carHeight}`}
                >
                  <div
                    className="w-full bg-[var(--text-muted)]/45 transition-[height] duration-200"
                    style={{
                      height:
                        clamped === 0 ? "0%" : `${Math.max(4, clamped)}%`,
                    }}
                  />
                </div>
                {idx < coaches.length - 1 ? (
                  <span
                    className="pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 bg-[var(--border-control)]"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
          aria-hidden="true"
        />
      </div>

      <div className="grid gap-1 pt-0.5" style={gridStyle}>
        {coaches.map((c: LiveCoachReading, idx: number) => {
          const clamped = Math.max(0, Math.min(100, c.loadingPct));
          return (
            <span
              key={`mpct-${c.coachNumber}-${idx}`}
              className="text-center font-mono text-xs font-semibold leading-none tabular-nums text-[var(--text-muted)]"
            >
              {clamped}%
            </span>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
        {rightText ? (
          <span className="font-mono tabular-nums text-[var(--text-muted)]">
            {rightText}
          </span>
        ) : null}
      </div>

      <div aria-label={ariaLabel}>
        {isWide ? (
          <div className="no-scrollbar overflow-x-auto pb-1">{trainBody}</div>
        ) : (
          trainBody
        )}
      </div>
    </div>
  );
}

function MutedWholeTrainBar({
  pct,
  statusText,
  rightText,
  carriageCount,
  isCompact,
  ariaLabel,
  fixedHeight = false,
}: {
  pct: number;
  statusText: string;
  rightText?: string | null;
  carriageCount?: number | null;
  isCompact: boolean;
  ariaLabel: string;
  fixedHeight?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, pct));

  if (fixedHeight) {
    const carHeight = isCompact ? "h-11 sm:h-12" : "h-14 sm:h-16";
    return (
      <div className="space-y-2.5">
        <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
              aria-hidden="true"
            />
            <span>{statusText}</span>
          </span>
          {rightText ? (
            <span className="font-mono tabular-nums text-[var(--text-muted)]">
              {rightText}
            </span>
          ) : null}
        </div>
        <div className="space-y-1.5 opacity-80">
          <div className="flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
            <span>← Front</span>
            <span>Rear →</span>
          </div>
          <div className="h-[10px] text-center font-mono text-[10px] leading-none text-[var(--text-muted)]">
            {`${clamped}% overall`}
          </div>
          <div
            className="relative pb-[3px]"
            role="img"
            aria-label={ariaLabel}
          >
            <div
              className={`relative flex w-full items-stretch overflow-hidden rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[10px] rounded-br-[3px] border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${carHeight}`}
            >
              <div
                className="h-full bg-[var(--text-muted)]/45 transition-[width] duration-200"
                style={{
                  width: clamped === 0 ? "0%" : `${Math.max(4, clamped)}%`,
                }}
              />
            </div>
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
              aria-hidden="true"
            />
          </div>
          <div className="h-[14px] pt-0.5 text-center font-mono text-xs leading-none text-[var(--text-muted)]">
            {`${clamped}%`}
          </div>
        </div>
      </div>
    );
  }

  const barHeight = isCompact ? "h-9" : "h-11";
  return (
    <div className="space-y-2.5">
      <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
        <span className="font-mono tabular-nums text-[var(--text-muted)]">
          <span className="font-semibold">{clamped}%</span>
          {carriageCount ? ` · ${carriageCount} coaches` : ""}
        </span>
      </div>

      <div className="relative pb-[3px]" role="img" aria-label={ariaLabel}>
        <div
          className={`relative flex w-full items-stretch overflow-hidden rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[10px] rounded-br-[3px] border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${barHeight}`}
        >
          <div
            className="h-full bg-[var(--text-muted)]/45 transition-[width] duration-200"
            style={{
              width: clamped === 0 ? "0%" : `${Math.max(4, clamped)}%`,
            }}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

function CompletedCapacityLegend({
  orientation,
}: {
  orientation: "vertical" | "horizontal";
}) {
  return (
    <figcaption className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-[10px] leading-none text-[var(--text-muted)]">
      <span className="inline-flex items-center gap-1.5">
        <span
          className={`inline-block h-2.5 w-3.5 shrink-0 rounded-[1px] bg-[var(--text-muted)]/55 ${
            orientation === "vertical"
              ? "border-t-2 border-dotted border-[var(--text-primary)]/70"
              : "border-r-2 border-dotted border-[var(--text-primary)]/70"
          }`}
          aria-hidden="true"
        />
        <span>Average</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="inline-block h-2.5 w-3.5 shrink-0 rounded-[1px] bg-[var(--text-muted)]/24"
          aria-hidden="true"
        />
        <span>Max</span>
      </span>
    </figcaption>
  );
}

function CompletedCarriagesDiagram({
  coaches,
  statusText,
  rightText,
  isCompact,
  ariaLabel,
}: {
  coaches: CompletedCoachSummary[];
  statusText: string;
  rightText?: string | null;
  isCompact: boolean;
  ariaLabel: string;
}) {
  const isWide = coaches.length > 10;
  const gridStyle = {
    gridTemplateColumns: isWide
      ? `repeat(${coaches.length}, minmax(34px, 1fr))`
      : `repeat(${coaches.length}, minmax(0, 1fr))`,
  };
  const carHeight = isCompact ? "h-11 sm:h-12" : "h-14 sm:h-16";

  const trainBody = (
    <div className={isWide ? "min-w-max space-y-1.5" : "w-full space-y-1.5"}>
      <div className="flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
        <span>← Front</span>
        <span>Rear →</span>
      </div>

      <div className="grid gap-1" style={gridStyle}>
        {coaches.map((c, idx) => {
          const isFirstClass =
            c.coachClass && c.coachClass.toLowerCase().includes("first");
          return (
            <span
              key={`clbl-${c.coachNumber}-${idx}`}
              className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
            >
              {c.coachNumber}
              {isFirstClass ? " · 1st" : ""}
            </span>
          );
        })}
      </div>

      <div className="relative pb-[3px]" role="img" aria-label={ariaLabel}>
        <div className="grid items-end gap-1" style={gridStyle}>
          {coaches.map((c, idx) => {
            const avgClamped = Math.max(0, Math.min(100, c.avgPct));
            const maxClamped = Math.max(avgClamped, Math.min(100, c.maxPct));
            const avgHeight = avgClamped === 0 ? 0 : Math.max(4, avgClamped);
            const maxHeight =
              maxClamped === 0 ? 0 : Math.max(avgHeight, Math.max(4, maxClamped));
            const maxDeltaHeight = Math.max(0, maxHeight - avgHeight);
            const isFirst = idx === 0;
            const isLast = idx === coaches.length - 1 && coaches.length > 1;
            const shapeClass = isFirst
              ? "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[3px] rounded-br-[3px]"
              : isLast
                ? "rounded-tr-[10px] rounded-br-[3px] rounded-tl-[3px] rounded-bl-[3px]"
                : "rounded-[3px]";

            return (
              <div
                key={`ccar-${c.coachNumber}-${idx}`}
                className="relative min-w-0"
                title={`Coach ${c.coachNumber}: max ${maxClamped}%, average ${avgClamped}%`}
              >
                <div
                  className={`relative flex w-full flex-col justify-end overflow-hidden border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${shapeClass} ${carHeight}`}
                >
                  {maxDeltaHeight > 0 ? (
                    <div
                      className="w-full shrink-0 bg-[var(--text-muted)]/24 transition-[height] duration-200 motion-reduce:transition-none"
                      style={{ height: `${maxDeltaHeight}%` }}
                    />
                  ) : null}
                  {avgHeight > 0 ? (
                    <div
                      className="w-full shrink-0 bg-[var(--text-muted)]/55 transition-[height] duration-200 motion-reduce:transition-none"
                      style={{ height: `${avgHeight}%` }}
                    />
                  ) : null}
                  {avgHeight > 0 ? (
                    <span
                      className="pointer-events-none absolute inset-x-0 border-t-2 border-dotted border-[var(--text-primary)]/70"
                      style={{
                        bottom:
                          avgHeight >= 98
                            ? "calc(100% - 2px)"
                            : `calc(${avgHeight}% - 1px)`,
                      }}
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
                {idx < coaches.length - 1 ? (
                  <span
                    className="pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 bg-[var(--border-control)]"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
          aria-hidden="true"
        />
      </div>

      <div className="grid gap-1 pt-0.5" style={gridStyle}>
        {coaches.map((c, idx) => {
          const avgClamped = Math.max(0, Math.min(100, c.avgPct));
          const maxClamped = Math.max(avgClamped, Math.min(100, c.maxPct));
          return (
            <div
              key={`cpct-${c.coachNumber}-${idx}`}
              className="flex flex-col items-center gap-0.5 text-center font-mono tabular-nums"
            >
              <span className="text-[11px] font-normal leading-none text-[var(--text-muted)]/85">
                <span className="sr-only">Max </span>
                {maxClamped}%
              </span>
              <span className="text-[11px] font-semibold leading-none text-[var(--text-muted)]">
                <span className="sr-only">Average </span>
                {avgClamped}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-2.5">
      <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
        {rightText ? (
          <span className="font-mono tabular-nums text-[var(--text-muted)]">
            {rightText}
          </span>
        ) : null}
      </div>

      <figure className="space-y-1.5">
        {isWide ? (
          <div className="no-scrollbar overflow-x-auto pb-1">{trainBody}</div>
        ) : (
          trainBody
        )}
        <CompletedCapacityLegend orientation="vertical" />
      </figure>
    </div>
  );
}

function CompletedWholeTrainBar({
  avgPct,
  maxPct,
  statusText,
  carriageCount,
  isCompact,
  ariaLabel,
}: {
  avgPct: number;
  maxPct: number;
  statusText: string;
  carriageCount?: number | null;
  isCompact: boolean;
  ariaLabel: string;
}) {
  const avgClamped = Math.max(0, Math.min(100, avgPct));
  const maxClamped = Math.max(avgClamped, Math.min(100, maxPct));
  const avgWidth = avgClamped === 0 ? 0 : Math.max(4, avgClamped);
  const maxWidth =
    maxClamped === 0 ? 0 : Math.max(avgWidth, Math.max(4, maxClamped));
  const maxDeltaWidth = Math.max(0, maxWidth - avgWidth);
  const barHeight = isCompact ? "h-9" : "h-11";

  return (
    <div className="space-y-2.5">
      <div className="flex min-h-[16px] flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-muted)]">
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-muted)]"
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
        <span className="font-mono tabular-nums text-[var(--text-muted)]">
          <span className="font-semibold">Avg {avgClamped}%</span> · Max{" "}
          {maxClamped}%{carriageCount ? ` · ${carriageCount} coaches` : ""}
        </span>
      </div>

      <figure className="space-y-1.5">
        <div className="relative pb-[3px]" role="img" aria-label={ariaLabel}>
          <div
            className={`relative flex w-full items-stretch overflow-hidden rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[10px] rounded-br-[3px] border-[1.5px] border-[var(--border-control)] bg-[var(--bg-page)] ${barHeight}`}
          >
            {avgWidth > 0 ? (
              <div
                className="h-full shrink-0 bg-[var(--text-muted)]/55 transition-[width] duration-200 motion-reduce:transition-none"
                style={{ width: `${avgWidth}%` }}
              />
            ) : null}
            {maxDeltaWidth > 0 ? (
              <div
                className="h-full shrink-0 bg-[var(--text-muted)]/24 transition-[width] duration-200 motion-reduce:transition-none"
                style={{ width: `${maxDeltaWidth}%` }}
              />
            ) : null}
            {avgWidth > 0 ? (
              <span
                className="pointer-events-none absolute inset-y-0 border-r-2 border-dotted border-[var(--text-primary)]/70"
                style={{
                  left:
                    avgWidth >= 98
                      ? "calc(100% - 2px)"
                      : `calc(${avgWidth}% - 1px)`,
                }}
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--border-control)]/35"
            aria-hidden="true"
          />
        </div>
        <CompletedCapacityLegend orientation="horizontal" />
      </figure>
    </div>
  );
}

/**
 * Distinct, easy-to-scan train view:
 * - Colored per-carriage diagram or whole-train bar with green live dot when live
 * - Muted-gray per-carriage or whole-train historical estimate when not live
 * - Muted-gray max and average capacity summary when completed with readings
 * - Clean status strip (Cancelled, Completed, Not running, or no-data fallback)
 */
export function LiveTrainView({
  trip,
  nowMs,
  size = "md",
  previewStop,
}: {
  trip: LiveTripSnapshot;
  nowMs?: number;
  size?: "sm" | "md";
  previewStop?: LiveTripStop | null;
}) {
  const isCompact = size === "sm";

  // 0. Past/Preview stop state (muted gray, non-live, same height to prevent flicker)
  if (previewStop && (!previewStop.isCurrent || trip.status === "completed")) {
    const timeLabel =
      formatTimeHm(previewStop.actualTime ?? previewStop.scheduledTime) !== "-"
        ? formatTimeHm(previewStop.actualTime ?? previewStop.scheduledTime)
        : null;
    const statusText = `At ${previewStop.stationName}${
      previewStop.isPassed && trip.status !== "completed" ? " (past stop)" : ""
    }`;

    if (previewStop.liveCoaches && previewStop.liveCoaches.length > 0) {
      return (
        <MutedCarriagesDiagram
          coaches={previewStop.liveCoaches}
          statusText={statusText}
          rightText={timeLabel}
          isCompact={isCompact}
          ariaLabel={`Carriage crowding at ${previewStop.stationName} across ${previewStop.liveCoaches.length} carriages`}
          titleSuffix={`at ${previewStop.stationName}`}
        />
      );
    }

    if (previewStop.liveLoadingPct != null) {
      const pct = Math.max(0, Math.min(100, previewStop.liveLoadingPct));
      return (
        <MutedWholeTrainBar
          pct={pct}
          statusText={statusText}
          rightText={timeLabel}
          isCompact={isCompact}
          ariaLabel={`At ${previewStop.stationName}, ${pct}% full`}
          fixedHeight
        />
      );
    }

    if (
      !previewStop.isCancelled &&
      !previewStop.isPassed &&
      previewStop.historicalCoaches &&
      previewStop.historicalCoaches.length > 0
    ) {
      return (
        <MutedCarriagesDiagram
          coaches={previewStop.historicalCoaches}
          statusText={`At ${previewStop.stationName}`}
          rightText={timeLabel}
          isCompact={isCompact}
          ariaLabel={`Typical carriage crowding at ${previewStop.stationName} across ${previewStop.historicalCoaches.length} carriages`}
          titleSuffix={`at ${previewStop.stationName}`}
        />
      );
    }

    if (
      !previewStop.isCancelled &&
      !previewStop.isPassed &&
      previewStop.historicalLoadingPct != null
    ) {
      const pct = Math.max(0, Math.min(100, previewStop.historicalLoadingPct));
      return (
        <MutedWholeTrainBar
          pct={pct}
          statusText={`At ${previewStop.stationName}`}
          rightText={timeLabel}
          isCompact={isCompact}
          ariaLabel={`At ${previewStop.stationName}, ${pct}% full`}
          fixedHeight
        />
      );
    }

    const footerLabel = previewStop.isCancelled
      ? "Cancelled"
      : !previewStop.isPassed && trip.status !== "completed"
        ? "Not reached yet"
        : "No carriage reading at this stop";
    return (
      <EmptyCarriagesDiagram
        coaches={resolveEmptyCoaches(trip)}
        statusText={statusText}
        rightText={timeLabel}
        footerLabel={footerLabel}
        isCompact={isCompact}
        ariaLabel={`At ${previewStop.stationName}, ${footerLabel.toLowerCase()}`}
      />
    );
  }

  // 1. Live Per-Carriage View (NO overall percentage number)
  if (trip.status === "live" && trip.liveCoaches.length > 0) {
    const coaches = trip.liveCoaches;

    const isWide = coaches.length > 10;
    const gridStyle = {
      gridTemplateColumns: isWide
        ? `repeat(${coaches.length}, minmax(34px, 1fr))`
        : `repeat(${coaches.length}, minmax(0, 1fr))`,
    };
    const carHeight = isCompact ? "h-11 sm:h-12" : "h-14 sm:h-16";

    const trainBody = (
      <div className={isWide ? "min-w-max space-y-1.5" : "w-full space-y-1.5"}>
        <div className="flex items-center justify-between font-mono text-[10px] leading-none text-[var(--text-muted)]">
          <span>← Front</span>
          <span>Rear →</span>
        </div>

        {/* Coach labels */}
        <div className="grid gap-1" style={gridStyle}>
          {coaches.map((c: LiveCoachReading, idx: number) => {
            const isFirstClass =
              c.coachClass && c.coachClass.toLowerCase().includes("first");
            return (
              <span
                key={`lbl-${c.coachNumber}-${idx}`}
                className="truncate text-center font-mono text-[10px] leading-none text-[var(--text-muted)]"
              >
                {c.coachNumber}
                {isFirstClass ? " · 1st" : ""}
              </span>
            );
          })}
        </div>

        {/* Segmented carriage capacity bars on track */}
        <div className="relative pb-[3px]">
          <div className="grid items-end gap-1" style={gridStyle}>
            {coaches.map((c: LiveCoachReading, idx: number) => {
              const clamped = Math.max(0, Math.min(100, c.loadingPct));
              const tone = getCapacityTone(clamped);
              const isFirst = idx === 0;
              const isLast = idx === coaches.length - 1 && coaches.length > 1;
              const shapeClass = isFirst
                ? "rounded-tl-[16px] rounded-bl-[3px] rounded-tr-[3px] rounded-br-[3px]"
                : isLast
                  ? "rounded-tr-[10px] rounded-br-[3px] rounded-tl-[3px] rounded-bl-[3px]"
                  : "rounded-[3px]";

              return (
                <div
                  key={`car-${c.coachNumber}-${idx}`}
                  className="relative min-w-0"
                  title={`Coach ${c.coachNumber}: ${clamped}% (${tone.label})`}
                >
                  <div
                    className={`relative flex w-full items-end overflow-hidden border-[1.5px] border-[var(--train-border)] bg-[var(--bg-page)] ${shapeClass} ${carHeight}`}
                  >
                    <div
                      className="w-full transition-[height] duration-300"
                      style={{
                        height:
                          clamped === 0 ? "0%" : `${Math.max(4, clamped)}%`,
                        backgroundColor: tone.barVar,
                      }}
                    />
                  </div>
                  {idx < coaches.length - 1 ? (
                    <span
                      className="pointer-events-none absolute -right-[4px] top-1/2 h-[3px] w-[4px] -translate-y-1/2 bg-[var(--train-border)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
            aria-hidden="true"
          />
        </div>

        {/* Exact % under each coach */}
        <div className="grid gap-1 pt-0.5" style={gridStyle}>
          {coaches.map((c: LiveCoachReading, idx: number) => {
            const clamped = Math.max(0, Math.min(100, c.loadingPct));
            return (
              <span
                key={`pct-${c.coachNumber}-${idx}`}
                className="text-center font-mono text-xs font-semibold leading-none tabular-nums text-[var(--text-primary)]"
              >
                {clamped}%
              </span>
            );
          })}
        </div>
      </div>
    );

    return (
      <div className="space-y-2.5">
        <LiveLocationFooter
          location={trip.currentLocation}
          updatedAt={trip.liveUpdatedAt}
          nowMs={nowMs}
        />
        <div aria-label={`Live crowding across ${coaches.length} carriages`}>
          {isWide ? (
            <div
              tabIndex={0}
              role="region"
              aria-label={`Live crowding across ${coaches.length} carriages`}
              className="no-scrollbar overflow-x-auto pb-1"
            >
              {trainBody}
            </div>
          ) : (
            trainBody
          )}
        </div>
      </div>
    );
  }

  // 2. Live Whole-Train View (visually distinct unified train body when per-carriage isn't supported)
  if (trip.status === "live" && trip.liveWholeTrainPct != null) {
    const pct = Math.max(0, Math.min(100, trip.liveWholeTrainPct));
    const tone = getCapacityTone(pct);
    const barHeight = isCompact ? "h-9" : "h-11";

    return (
      <div className="space-y-2.5">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Whole train{trip.carriageCount ? ` · ${trip.carriageCount} coaches` : ""}
            </span>
            <span className="flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {pct}%
              </span>
              <span
                className="font-sans text-xs font-medium"
                style={{ color: tone.textVar }}
              >
                {tone.label}
              </span>
            </span>
          </div>

          <div
            className="relative pb-[3px]"
            role="img"
            aria-label={`Whole train ${pct}% full, ${tone.label}`}
          >
            <div
              className={`relative flex w-full items-stretch overflow-hidden rounded-tl-[18px] rounded-bl-[4px] rounded-tr-[10px] rounded-br-[4px] border-[1.5px] border-[var(--train-border)] bg-[var(--bg-page)] ${barHeight}`}
            >
              <div
                className="h-full transition-[width] duration-300"
                style={{
                  width: pct === 0 ? "0%" : `${Math.max(4, pct)}%`,
                  backgroundColor: tone.barVar,
                }}
              />
            </div>
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] bg-[var(--train-border)]/35"
              aria-hidden="true"
            />
          </div>
        </div>

        <LiveLocationFooter
          location={trip.currentLocation}
          updatedAt={trip.liveUpdatedAt}
          nowMs={nowMs}
        />
      </div>
    );
  }

  // 3. Non-Live Status Views
  const depIso = trip.actualDeparture ?? trip.scheduledDeparture;
  const arrIso = trip.actualArrival ?? trip.scheduledArrival;
  const depTimeText = formatTimeHm(depIso);
  const arrTimeText = formatTimeHm(arrIso);
  const inMin = formatMinutesUntilDep(depIso, nowMs);

  // 3a. Scheduled or running (without sensor): show muted-gray historical estimate when available
  if (trip.status === "scheduled" || trip.status === "running") {
    const loc = formatLocationText(trip.currentLocation);
    const coachCount =
      trip.historicalCoaches && trip.historicalCoaches.length > 0
        ? trip.historicalCoaches.length
        : trip.carriageCount;
    const statusText =
      trip.status === "running"
        ? loc
          ? `Running · ${loc}`
          : "Running"
        : depTimeText !== "-"
          ? `Scheduled · Departs ${depTimeText}${inMin ? ` (${inMin})` : ""}${
              trip.depPlatform ? ` · Plat ${trip.depPlatform}` : ""
            }`
          : "Scheduled today";
    const rightText =
      trip.status === "running"
        ? (formatRelativeUpdated(trip.currentLocation?.timeIso, nowMs) ??
          (coachCount ? `${coachCount} coaches` : null))
        : coachCount
          ? `${coachCount} coaches`
          : null;

    if (trip.historicalCoaches && trip.historicalCoaches.length > 0) {
      return (
        <MutedCarriagesDiagram
          coaches={trip.historicalCoaches}
          statusText={statusText}
          rightText={rightText}
          isCompact={isCompact}
          ariaLabel={`Typical crowding across ${trip.historicalCoaches.length} carriages`}
        />
      );
    }

    if (trip.historicalWholeTrainPct != null) {
      return (
        <MutedWholeTrainBar
          pct={trip.historicalWholeTrainPct}
          statusText={statusText}
          rightText={rightText}
          carriageCount={trip.carriageCount}
          isCompact={isCompact}
          ariaLabel={`Whole train typically ${trip.historicalWholeTrainPct}% full`}
        />
      );
    }

    if (trip.status === "scheduled") {
      const emptyCoaches = resolveEmptyCoaches(trip);
      return (
        <EmptyCarriagesDiagram
          coaches={emptyCoaches}
          statusText={statusText}
          rightText={
            trip.carriageCount ? `${trip.carriageCount} coaches` : null
          }
          isCompact={isCompact}
          ariaLabel={`Scheduled service, ${emptyCoaches.length} carriages`}
        />
      );
    }
  }

  // 3b. Completed service: show recorded max & average capacity in muted gray
  if (trip.status === "completed") {
    const completedStatusText =
      arrTimeText !== "-"
        ? `Completed · Arrived ${trip.to.name} at ${arrTimeText}`
        : `Completed at ${trip.to.name}`;

    if (trip.completedCoaches && trip.completedCoaches.length > 0) {
      return (
        <CompletedCarriagesDiagram
          coaches={trip.completedCoaches}
          statusText={completedStatusText}
          rightText={`${trip.completedCoaches.length} coaches`}
          isCompact={isCompact}
          ariaLabel={`Completed run max and average capacity across ${trip.completedCoaches.length} carriages`}
        />
      );
    }

    if (trip.completedWholeTrain != null) {
      const { avgPct, maxPct } = trip.completedWholeTrain;
      return (
        <CompletedWholeTrainBar
          avgPct={avgPct}
          maxPct={maxPct}
          statusText={completedStatusText}
          carriageCount={trip.carriageCount}
          isCompact={isCompact}
          ariaLabel={`Completed run whole train average ${avgPct}%, max ${maxPct}%`}
        />
      );
    }
  }

  let badgeLabel = "Scheduled";
  let badgeClass =
    "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-primary)]";
  let detailText =
    depTimeText !== "-"
      ? `Departs ${depTimeText}${inMin ? ` (${inMin})` : ""}${
          trip.depPlatform ? ` · Plat ${trip.depPlatform}` : ""
        }`
      : "Scheduled today";

  if (trip.status === "cancelled") {
    badgeLabel = trip.isPartCancelled ? "Part-cancelled" : "Cancelled";
    badgeClass =
      "border-[var(--signal-crimson)]/40 bg-[var(--signal-crimson-tint)] text-[var(--signal-crimson)]";
    detailText = trip.cancelReason ?? "Service cancelled";
  } else if (trip.status === "completed") {
    badgeLabel = "Completed";
    badgeClass =
      "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]";
    detailText =
      arrTimeText !== "-"
        ? `Arrived ${trip.to.name} at ${arrTimeText}`
        : `Completed at ${trip.to.name}`;
  } else if (trip.status === "running") {
    badgeLabel = "Running";
    badgeClass =
      "border-[var(--live-ink)]/40 bg-[var(--signal-green-tint)] text-[var(--live-ink)]";
    const loc = formatLocationText(trip.currentLocation);
    detailText = loc
      ? `${loc} · No crowding sensor`
      : "Live tracking · No crowding sensor";
  } else if (trip.status === "not_running") {
    badgeLabel = "Not running";
    badgeClass =
      "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]";
    detailText = `No ${trip.depTimeHm} run scheduled today`;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-dashed border-[var(--border-control)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-semibold ${badgeClass}`}
          >
            {trip.status === "running" ? (
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                aria-hidden="true"
              />
            ) : null}
            {badgeLabel}
          </span>
          <span className="truncate text-[var(--text-muted)]">{detailText}</span>
        </div>
        {trip.carriageCount ? (
          <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
            {trip.carriageCount} coaches
          </span>
        ) : null}
      </div>

      {trip.status === "running" ? (
        <LiveLocationFooter
          location={trip.currentLocation}
          updatedAt={trip.currentLocation?.timeIso ?? null}
          nowMs={nowMs}
        />
      ) : null}
    </div>
  );
}

/**
 * Reusable trip row/card used on Home ("Your trips") and Corridor live trip picker.
 */
export function LiveTripCard({
  trip,
  nowMs,
  showRouteTitle = true,
  showSaveButton = true,
  compact = false,
}: {
  trip: LiveTripSnapshot;
  nowMs?: number;
  showRouteTitle?: boolean;
  showSaveButton?: boolean;
  compact?: boolean;
}) {
  const depLabel =
    formatTimeHm(trip.actualDeparture ?? trip.scheduledDeparture) !== "-"
      ? formatTimeHm(trip.actualDeparture ?? trip.scheduledDeparture)
      : trip.depTimeHm;
  const arrLabel = formatTimeHm(trip.actualArrival ?? trip.scheduledArrival);
  const isDelayed =
    !trip.isCancelled && trip.depDelayMin != null && trip.depDelayMin > 1;

  const tripId = trip.rid ?? trip.uid;
  const tripHref = `/train/${encodeURIComponent(tripId)}?from=${encodeURIComponent(trip.from.code)}&to=${encodeURIComponent(trip.to.code)}`;

  return (
    <article className="group relative -mx-3 space-y-3 rounded-md px-3 py-4 transition-colors hover:bg-[var(--bg-subtle,rgba(0,0,0,0.02))]">
      <Link
        href={tripHref}
        className="absolute inset-0 z-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text-primary)]"
        aria-label={`View live train ${trip.from.name} to ${trip.to.name} at ${depLabel}`}
      />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          {showRouteTitle ? (
            <p className="truncate font-serif text-base font-semibold text-[var(--text-primary)] group-hover:underline">
              {trip.from.name} → {trip.to.name}
            </p>
          ) : null}

          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
              {depLabel}
            </span>
            {isDelayed ? (
              <span className="font-mono text-xs font-medium tabular-nums text-[var(--signal-amber)]">
                +{trip.depDelayMin}m
              </span>
            ) : null}
            {arrLabel !== "-" ? (
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                → {arrLabel}
              </span>
            ) : null}
            {trip.depPlatform ? (
              <span className="font-mono text-[var(--text-muted)]">
                Plat {trip.depPlatform}
              </span>
            ) : null}
            {trip.operatorShortName ? (
              <span className="text-[var(--text-muted)]">
                {trip.operatorShortName}
              </span>
            ) : null}
            {trip.trainDestName &&
            trip.trainDestName.toLowerCase() !== trip.to.name.toLowerCase() ? (
              <span className="truncate text-[11px] text-[var(--text-muted)]">
                (to {trip.trainDestName})
              </span>
            ) : null}
          </div>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-2">
          {showSaveButton ? (
            <SaveTripButton
              compact
              tripKey={trip.tripKey}
              trip={{
                uid: trip.uid,
                depTimeHm: trip.depTimeHm,
                fromCode: trip.from.code,
                fromName: trip.from.name,
                toCode: trip.to.code,
                toName: trip.to.name,
                tocCode: trip.tocCode,
                operatorShortName: trip.operatorShortName,
                trainOriginName: trip.trainOriginName,
                trainDestName: trip.trainDestName,
              }}
            />
          ) : null}
        </div>
      </div>

      <div className="pointer-events-none">
        <LiveTrainView
          trip={trip}
          nowMs={nowMs}
          size={compact ? "sm" : "md"}
        />
      </div>
    </article>
  );
}
