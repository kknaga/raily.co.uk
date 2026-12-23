"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { BoardType, StationBoardData } from "@/lib/queries/board";
import type { StationProfileData } from "@/lib/queries/profiles";
import { replaceUrlParams } from "@/lib/url-state";
import { StationTimetableBodySkeleton } from "./PageSkeletons";

const StationTimetablePanel = dynamic(
  () => import("./StationTimetablePanel"),
  {
    ssr: false,
    loading: () => <StationTimetableBodySkeleton />,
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
  initialBoardFilter,
  initialBoardQuery,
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
  initialBoardFilter?: string;
  initialBoardQuery?: string;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [activeBoardType, setActiveBoardType] = useState<BoardType>(boardType);
  const [activeDate, setActiveDate] = useState<string>(selectedDate);
  const [board, setBoard] = useState<StationBoardData | null>(initialBoard);
  const [profile, setProfile] = useState<StationProfileData | null>(
    initialProfile,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const loadBoard = useCallback(
    async (
      nextType: BoardType,
      nextDate: string,
      needProfile: boolean,
    ) => {
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;
      const seq = ++reqSeqRef.current;

      setLoading(true);
      setError(null);
      try {
        const sp = new URLSearchParams({
          code: stationCode,
          type: nextType,
          date: nextDate,
        });
        if (needProfile) sp.set("includeProfile", "1");
        if (windowParam) sp.set("window", windowParam);

        const res = await fetch(`/api/station-board?${sp.toString()}`, {
          signal: ac.signal,
        });
        if (ac.signal.aborted || seq !== reqSeqRef.current) return;
        if (!res.ok) {
          setError("Could not load timetable rows.");
          return;
        }
        if (needProfile) {
          const json = (await res.json()) as {
            board: StationBoardData;
            profile: StationProfileData | null;
          };
          if (ac.signal.aborted || seq !== reqSeqRef.current) return;
          setBoard(json.board);
          if (json.profile) setProfile(json.profile);
        } else {
          const json = (await res.json()) as StationBoardData;
          if (ac.signal.aborted || seq !== reqSeqRef.current) return;
          setBoard(json);
        }
        setActiveBoardType(nextType);
        setActiveDate(nextDate);
      } catch (err) {
        if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
          setError("Could not load timetable rows.");
        }
      } finally {
        if (seq === reqSeqRef.current) {
          if (abortRef.current === ac) abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [stationCode, windowParam],
  );

  function handleSelectBoardType(nextType: BoardType) {
    if (nextType === activeBoardType && board && !error) return;
    setActiveBoardType(nextType);
    replaceUrlParams({
      type: nextType,
      date: activeDate !== todayUk ? activeDate : null,
    });
    void loadBoard(nextType, activeDate, !profile);
  }

  function handleSelectDate(nextDate: string) {
    if (nextDate === activeDate && board && !error) return;
    setActiveDate(nextDate);
    replaceUrlParams({
      type: activeBoardType,
      date: nextDate !== todayUk ? nextDate : null,
    });
    void loadBoard(activeBoardType, nextDate, !profile);
  }

  function handleRetry() {
    void loadBoard(activeBoardType, activeDate, !profile);
  }

  return (
    <details
      open={defaultOpen || undefined}
      onToggle={(e) => {
        const nextOpen = e.currentTarget.open;
        setIsOpen(nextOpen);
        if (nextOpen) {
          replaceUrlParams({
            type: activeBoardType,
            date: activeDate !== todayUk ? activeDate : null,
          });
          if (!board || !profile) {
            void loadBoard(activeBoardType, activeDate, !profile);
          }
        } else if (
          activeBoardType === "departures" &&
          activeDate === todayUk
        ) {
          replaceUrlParams({ type: null, date: null });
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
          boardType={activeBoardType}
          selectedDate={activeDate}
          todayUk={todayUk}
          windowParam={windowParam}
          board={board}
          profile={profile}
          loading={loading}
          error={error}
          onSelectBoardType={handleSelectBoardType}
          onSelectDate={handleSelectDate}
          onRetry={handleRetry}
          initialBoardFilter={initialBoardFilter}
          initialBoardQuery={initialBoardQuery}
        />
      ) : null}
    </details>
  );
}
