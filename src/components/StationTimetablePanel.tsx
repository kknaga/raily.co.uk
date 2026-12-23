"use client";

import { RotateCw } from "lucide-react";
import type { BoardType, StationBoardData } from "@/lib/queries/board";
import type { StationProfileData } from "@/lib/queries/profiles";
import { RouteLeaderboardTable } from "./LeaderboardTables";
import { MetricCard } from "./MetricCard";
import { StationTimetableBodySkeleton } from "./PageSkeletons";
import { StationBoardExplorer } from "./StationBoardExplorer";
import { TechnicalDetails } from "./TechnicalDetails";
import { TimetableDateBar } from "./TimetableDateBar";

export default function StationTimetablePanel({
  stationCode,
  boardType,
  selectedDate,
  todayUk,
  windowParam,
  board,
  profile,
  loading,
  error = null,
  onSelectBoardType,
  onSelectDate,
  onRetry,
  initialBoardFilter,
  initialBoardQuery,
}: {
  stationCode: string;
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  windowParam?: string;
  board: StationBoardData | null;
  profile: StationProfileData | null;
  loading: boolean;
  error?: string | null;
  onSelectBoardType?: (nextType: BoardType) => void;
  onSelectDate?: (nextDate: string) => void;
  onRetry?: () => void;
  initialBoardFilter?: string;
  initialBoardQuery?: string;
}) {
  const basePath = `/station/${encodeURIComponent(stationCode)}`;

  return (
    <div className="mt-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Board direction"
          className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
        >
          <button
            type="button"
            onClick={() => onSelectBoardType?.("departures")}
            aria-pressed={boardType === "departures"}
            className={
              boardType === "departures"
                ? "inline-flex min-h-9 cursor-pointer items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                : "inline-flex min-h-9 cursor-pointer items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
            }
          >
            Departures
          </button>
          <button
            type="button"
            onClick={() => onSelectBoardType?.("arrivals")}
            aria-pressed={boardType === "arrivals"}
            className={
              boardType === "arrivals"
                ? "inline-flex min-h-9 cursor-pointer items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                : "inline-flex min-h-9 cursor-pointer items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
            }
          >
            Arrivals
          </button>
        </div>

        {loading && board ? (
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Updating…
          </span>
        ) : null}
      </div>

      <TimetableDateBar
        basePath={basePath}
        selectedDate={selectedDate}
        todayUk={todayUk}
        preservedParams={{
          type: boardType,
          window: windowParam,
        }}
        onSelectDate={onSelectDate}
      />

      {error ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-muted)]"
        >
          <span>{error}</span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {board ? (
        <div className={loading ? "opacity-65 transition-opacity" : ""}>
          <StationBoardExplorer
            board={board}
            initialFilter={initialBoardFilter}
            initialQuery={initialBoardQuery}
          />
        </div>
      ) : loading ? (
        <StationTimetableBodySkeleton />
      ) : !error ? (
        <p className="py-4 text-xs text-[var(--text-muted)]">
          Timetable rows unavailable.
        </p>
      ) : null}

      {profile ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <MetricCard
              label="Trains / day"
              value={profile.summary.avgCallsPerDay.toLocaleString("en-GB")}
              subtext={`${profile.summary.totalCalls.toLocaleString("en-GB")} calls in window`}
            />
            <MetricCard
              label="Starting / terminating"
              value={`${profile.summary.originCount.toLocaleString("en-GB")} / ${profile.summary.destCount.toLocaleString("en-GB")}`}
              subtext="Origin starts / destination arrivals"
            />
            <MetricCard
              label="Mean delay"
              value={`${profile.summary.avgDelayMin.toFixed(1)} min`}
              tone={profile.summary.avgDelayMin >= 5 ? "warn" : "default"}
              subtext="Measured across calling services"
            />
            <MetricCard
              label="Cancelled"
              value={`${profile.summary.cancelRatePct.toFixed(1)}%`}
              tone={profile.summary.cancelRatePct >= 5 ? "bad" : "default"}
              barPct={profile.summary.cancelRatePct}
              subtext={`${profile.summary.cancelledCalls.toLocaleString("en-GB")} cancelled calls`}
            />
          </div>

          <section className="space-y-4">
            <h2 className="font-serif text-lg font-semibold tracking-tight">
              Direct Routes
            </h2>
            <RouteLeaderboardTable
              caption={`Direct routes serving ${profile.station.name}`}
              rows={profile.routes}
              mode="delays"
            />
          </section>

          <TechnicalDetails
            title="Station reference codes"
            items={[
              {
                label: "National Rail CRS",
                value: profile.station.crs ?? "-",
                mono: true,
              },
              {
                label: "Operational TIPLOC(s)",
                value: profile.station.tiplocs.join(", "),
                mono: true,
              },
            ]}
          />
        </>
      ) : null}
    </div>
  );
}
