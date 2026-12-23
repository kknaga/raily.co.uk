"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { BoardType, StationBoardData } from "@/lib/queries/board";
import type { StationProfileData } from "@/lib/queries/profiles";

const StationTimetablePanel = dynamic(
  () => import("./StationTimetablePanel"),
  {
    ssr: false,
    loading: () => (
      <p className="mt-6 py-4 text-xs text-[var(--text-muted)]">
        Loading full timetable &amp; reliability…
      </p>
    ),
  },
);

export function LazyStationTimetable({
  stationCode,
  boardType,
  selectedDate,
  todayUk,
  windowParam,
  initialBoard = null,
  initialProfile = null,
  summaryText,
  defaultOpen = false,
}: {
  stationCode: string;
  boardType: BoardType;
  selectedDate: string;
  todayUk: string;
  windowParam?: string;
  initialBoard?: StationBoardData | null;
  initialProfile?: StationProfileData | null;
  summaryText: string;
  defaultOpen?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [board, setBoard] = useState<StationBoardData | null>(initialBoard);
  const [profile, setProfile] = useState<StationProfileData | null>(initialProfile);
  const [loading, setLoading] = useState(false);

  async function ensureLoaded() {
    if ((board && profile) || loading) return;
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        code: stationCode,
        type: boardType,
        date: selectedDate,
        includeProfile: "1",
      });
      if (windowParam) sp.set("window", windowParam);
      const res = await fetch(`/api/station-board?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as {
          board: StationBoardData;
          profile: StationProfileData | null;
        };
        setBoard(json.board);
        if (json.profile) setProfile(json.profile);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <details
      open={defaultOpen || undefined}
      onToggle={(e) => {
        const nextOpen = e.currentTarget.open;
        setIsOpen(nextOpen);
        if (nextOpen && (!board || !profile)) {
          void ensureLoaded();
        }
      }}
      className="border-t border-[var(--border-subtle)] pt-5"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-2 text-xs font-medium text-[var(--text-muted)] select-none hover:text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
        <span>{summaryText}</span>
        <span>{isOpen ? "Hide ▴" : "Show ▾"}</span>
      </summary>

      {isOpen ? (
        <StationTimetablePanel
          stationCode={stationCode}
          boardType={boardType}
          selectedDate={selectedDate}
          todayUk={todayUk}
          windowParam={windowParam}
          board={board}
          profile={profile}
          loading={loading}
        />
      ) : null}
    </details>
  );
}
