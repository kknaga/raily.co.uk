"use client";

import Link from "next/link";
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
}: {
  stationCode: string;
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  windowParam?: string;
  board: StationBoardData | null;
  profile: StationProfileData | null;
  loading: boolean;
}) {
  const basePath = `/station/${encodeURIComponent(stationCode)}`;
  const buildTypeHref = (nextType: BoardType) => {
    const sp = new URLSearchParams();
    sp.set("type", nextType);
    if (selectedDate !== todayUk) sp.set("date", selectedDate);
    if (windowParam) sp.set("window", windowParam);
    return `${basePath}?${sp.toString()}`;
  };

  return (
    <div className="mt-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Board direction"
          className="inline-flex rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
        >
          <Link
            rel="nofollow"
            href={buildTypeHref("departures")}
            aria-current={boardType === "departures" ? "page" : undefined}
            className={
              boardType === "departures"
                ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                : "inline-flex min-h-9 items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
            }
          >
            Departures
          </Link>
          <Link
            rel="nofollow"
            href={buildTypeHref("arrivals")}
            aria-current={boardType === "arrivals" ? "page" : undefined}
            className={
              boardType === "arrivals"
                ? "inline-flex min-h-9 items-center rounded-[2px] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-7"
                : "inline-flex min-h-9 items-center rounded-[2px] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-7"
            }
          >
            Arrivals
          </Link>
        </div>
      </div>

      <TimetableDateBar
        basePath={basePath}
        selectedDate={selectedDate}
        todayUk={todayUk}
        preservedParams={{
          type: boardType,
          window: windowParam,
        }}
      />

      {board ? (
        <StationBoardExplorer
          key={`${board.station.code}-${board.boardType}-${board.selectedDate}`}
          board={board}
        />
      ) : loading ? (
        <StationTimetableBodySkeleton />
      ) : (
        <p className="py-4 text-xs text-[var(--text-muted)]">
          Timetable rows unavailable.
        </p>
      )}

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
