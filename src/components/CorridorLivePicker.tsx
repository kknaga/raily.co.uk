"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addCalendarDays } from "@/lib/rail/operators";
import type { CorridorLiveTripsResult } from "@/lib/queries/live-trips";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { LiveRefreshButton } from "./LiveRefreshButton";
import { LiveTripCard } from "./LiveTrainView";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";
import { useLiveStream } from "./useLiveStream";

export function CorridorLivePicker({
  initialCorridor,
  initialDate,
  initialAtTime,
  showHistoryLink = true,
}: {
  initialCorridor: CorridorLiveTripsResult;
  initialDate?: string | null;
  initialAtTime?: string | null;
  showHistoryLink?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [corridor, setCorridor] =
    useState<CorridorLiveTripsResult>(initialCorridor);
  const [loading, setLoading] = useState(false);
  const [isNowMode, setIsNowMode] = useState(!initialDate && !initialAtTime);
  const [visibleCount, setVisibleCount] = useState(8);

  const shouldStream =
    isNowMode &&
    corridor.date === corridor.todayUk &&
    corridor.trips.some(
      (t) =>
        t.status === "live" ||
        t.status === "running" ||
        t.status === "scheduled",
    );

  const streamInitial = useMemo(
    () => ({ corridor, hash: corridor.hash }),
    [corridor],
  );

  const {
    data: livePayload,
    connected,
    paused,
    refreshing,
    nowMs,
    refresh,
  } = useLiveStream<{ corridor: CorridorLiveTripsResult; hash: string }>({
    url: `/api/live/stream?corridor=${encodeURIComponent(
      `${corridor.from.code}:${corridor.to.code}`,
    )}`,
    initialData: streamInitial,
    initialHash: corridor.hash,
    enabled: shouldStream,
    containerRef,
  });

  const activeCorridor = isNowMode
    ? livePayload.corridor ?? corridor
    : corridor;

  async function handleTimeChange(next: TimeSelection) {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: corridor.from.code,
        to: corridor.to.code,
        date: next.date,
        at: next.atTime,
        limit: "18",
      });
      const res = await fetch(`/api/live/corridor?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as CorridorLiveTripsResult;
        setCorridor(json);
        setIsNowMode(next.mode === "now");
        setVisibleCount(8);

        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          if (next.mode === "now") {
            url.searchParams.delete("date");
            url.searchParams.delete("at");
          } else {
            url.searchParams.set("date", json.date);
            url.searchParams.set("at", json.atTime);
          }
          window.history.replaceState(null, "", url.toString());
        }
      }
    } finally {
      setLoading(false);
    }
  }

  const visibleTrips = activeCorridor.trips.slice(0, visibleCount);
  const hasMore = activeCorridor.trips.length > visibleCount;
  const tomorrowUk = addCalendarDays(activeCorridor.todayUk, 1);
  const corridorSlug = buildCorridorSlug(
    activeCorridor.from.name,
    activeCorridor.to.name,
  );

  return (
    <div ref={containerRef} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TimeScrubber
          todayUk={activeCorridor.todayUk}
          selectedDate={activeCorridor.date}
          selectedTime={activeCorridor.atTime}
          isNowMode={isNowMode}
          onSelect={(next) => void handleTimeChange(next)}
          loading={loading}
        />

        {isNowMode ? (
          <div className="inline-flex items-center gap-1">
            {connected ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--live-ink)]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                  aria-hidden="true"
                />
                Live
              </span>
            ) : shouldStream && paused ? (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Paused
              </span>
            ) : shouldStream ? (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/55"
                  aria-hidden="true"
                />
                Live
              </span>
            ) : null}
            <LiveRefreshButton
              refreshing={refreshing}
              onRefresh={refresh}
              label="Refresh live departures"
            />
          </div>
        ) : null}
      </div>

      {visibleTrips.length > 0 ? (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {visibleTrips.map((trip) => (
            <LiveTripCard
              key={trip.rid ?? trip.tripKey}
              trip={trip}
              nowMs={nowMs}
              showRouteTitle={false}
              showSaveButton
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-6 text-xs text-[var(--text-muted)]">
          <span>
            No departures after {activeCorridor.atTime} on {activeCorridor.date}.
          </span>
          <button
            type="button"
            onClick={() =>
              void handleTimeChange({
                date: tomorrowUk,
                atTime: "08:00",
                mode: "custom",
              })
            }
            className="inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] sm:min-h-8"
          >
            Tomorrow 08:00
          </button>
        </div>
      )}

      {hasMore ? (
        <button
          type="button"
          onClick={() => setVisibleCount((c) => c + 8)}
          className="inline-flex min-h-9 cursor-pointer items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          Show more ({activeCorridor.trips.length - visibleCount})
        </button>
      ) : null}

      {showHistoryLink ? (
        <div className="border-t border-[var(--border-subtle)] pt-4 text-xs">
          <Link
            href={`/crowding/${corridorSlug}/history`}
            className="font-medium text-[var(--text-primary)] hover:underline"
          >
            Route crowding history &amp; busiest departures →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
