"use client";

import { useState } from "react";
import { addCalendarDays } from "@/lib/rail/operators";
import type {
  CorridorHistoryResult,
  CorridorLiveCrowdingResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { TrainCrowdingRow } from "./CarriageStrip";
import { CorridorCrowdingHistory } from "./CorridorCrowdingHistory";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";

type LiveCrowdingData = CorridorLiveCrowdingResult | StationLiveCrowdingResult;

export function CorridorCrowdingExplorer({
  initialLive,
  initialHistory,
  showDestination = false,
}: {
  initialLive: LiveCrowdingData;
  initialHistory: CorridorHistoryResult | null;
  showDestination?: boolean;
}) {
  const [live, setLive] = useState<LiveCrowdingData>(initialLive);
  const [loading, setLoading] = useState(false);
  const [isNowMode, setIsNowMode] = useState(true);
  const [selectedDate, setSelectedDate] = useState(initialLive.date);
  const [selectedTime, setSelectedTime] = useState(initialLive.atTime);
  const [visibleCount, setVisibleCount] = useState(6);

  const isCorridor = "from" in live;

  async function handleTimeChange(next: TimeSelection) {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: isCorridor ? live.from.code : live.station.code,
        date: next.date,
        at: next.atTime,
        limit: "18",
      });
      if (isCorridor) sp.set("to", live.to.code);
      const res = await fetch(`/api/commute/crowding?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as LiveCrowdingData;
        setLive(json);
        setSelectedDate(json.date);
        setSelectedTime(json.atTime);
        setIsNowMode(next.mode === "now");
        setVisibleCount(6);
      }
    } finally {
      setLoading(false);
    }
  }

  const visibleServices = live.services.slice(0, visibleCount);
  const hasMore = live.services.length > visibleCount;
  const tomorrowUk = addCalendarDays(live.todayUk, 1);

  return (
    <div className="space-y-10">
      <section aria-label="Upcoming trains and crowding" className="space-y-4">
        <TimeScrubber
          todayUk={live.todayUk}
          selectedDate={selectedDate}
          selectedTime={selectedTime}
          isNowMode={isNowMode}
          onSelect={(next) => void handleTimeChange(next)}
          loading={loading}
        />

        {visibleServices.length > 0 ? (
          <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
            {visibleServices.map((svc) => (
              <TrainCrowdingRow
                key={svc.rid}
                service={svc}
                showDestination={showDestination}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-6 text-xs text-[var(--text-muted)]">
            <span>
              No departures after {selectedTime} on {selectedDate}.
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
              className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] sm:min-h-8"
            >
              Tomorrow 08:00
            </button>
          </div>
        )}

        {hasMore ? (
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + 6)}
            className="inline-flex min-h-10 items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] sm:min-h-8"
          >
            Show more ({live.services.length - visibleCount})
          </button>
        ) : null}
      </section>

      {initialHistory ? (
        <CorridorCrowdingHistory initialData={initialHistory} />
      ) : null}
    </div>
  );
}
