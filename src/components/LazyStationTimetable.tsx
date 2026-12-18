"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import type { BoardType, StationBoardData } from "@/lib/queries/board";
import { StationBoardExplorer } from "./StationBoardExplorer";
import { TimetableDateBar } from "./TimetableDateBar";

export function LazyStationTimetable({
  stationCode,
  boardType,
  selectedDate,
  todayUk,
  windowParam,
  initialBoard = null,
  summaryText,
  defaultOpen = false,
  children,
}: {
  stationCode: string;
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  windowParam?: string;
  initialBoard?: StationBoardData | null;
  summaryText: string;
  defaultOpen?: boolean;
  children?: ReactNode;
}) {
  const [board, setBoard] = useState<StationBoardData | null>(initialBoard);
  const [loading, setLoading] = useState(false);

  const basePath = `/station/${encodeURIComponent(stationCode)}`;
  const buildTypeHref = (nextType: BoardType) => {
    const sp = new URLSearchParams();
    sp.set("type", nextType);
    if (selectedDate !== todayUk) sp.set("date", selectedDate);
    if (windowParam) sp.set("window", windowParam);
    return `${basePath}?${sp.toString()}`;
  };

  async function ensureBoardLoaded() {
    if (board || loading) return;
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        code: stationCode,
        type: boardType,
        date: selectedDate,
      });
      const res = await fetch(`/api/station-board?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as StationBoardData;
        setBoard(json);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <details
      open={defaultOpen || undefined}
      onToggle={(e) => {
        if (e.currentTarget.open && !board) {
          void ensureBoardLoaded();
        }
      }}
      className="border-t border-[var(--border-subtle)] pt-5"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 text-xs font-medium text-[var(--text-muted)] select-none hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
        <span>{summaryText}</span>
        <span>Show ▾</span>
      </summary>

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
        ) : (
          <p className="py-4 text-xs text-[var(--text-muted)]">
            {loading ? "Loading full timetable…" : "Open to load timetable rows."}
          </p>
        )}

        {children}
      </div>
    </details>
  );
}
