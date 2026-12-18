"use client";

import { useState } from "react";
import type {
  CorridorHistoryResult,
  CorridorLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { TrainCrowdingRow } from "./CarriageStrip";
import { CorridorCrowdingHistory } from "./CorridorCrowdingHistory";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";

export function CorridorCrowdingExplorer({
  initialLive,
  initialHistory,
}: {
  initialLive: CorridorLiveCrowdingResult;
  initialHistory: CorridorHistoryResult | null;
}) {
  const [live, setLive] = useState<CorridorLiveCrowdingResult>(initialLive);
  const [loading, setLoading] = useState(false);
  const [isNowMode, setIsNowMode] = useState(true);
  const [selectedDate, setSelectedDate] = useState(initialLive.date);
  const [selectedTime, setSelectedTime] = useState(initialLive.atTime);

  async function handleTimeChange(next: TimeSelection) {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: live.from.code,
        to: live.to.code,
        date: next.date,
        at: next.atTime,
        limit: "18",
      });
      const res = await fetch(`/api/commute/crowding?${sp.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as CorridorLiveCrowdingResult;
        setLive(json);
        setSelectedDate(json.date);
        setSelectedTime(json.atTime);
        setIsNowMode(next.mode === "now");
      }
    } finally {
      setLoading(false);
    }
  }

  const originBusyPct =
    live.originStation.livePct ?? live.originStation.typicalNowPct ?? null;
  const destBusyPct =
    live.destStation.livePct ?? live.destStation.typicalNowPct ?? null;

  return (
    <div className="space-y-8">
      <section className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              Live Trains &amp; Carriage Crowding
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Showing departures from {selectedTime} on {selectedDate}
              {originBusyPct != null
                ? ` · ${live.from.name} station ${originBusyPct}%`
                : ""}
              {destBusyPct != null
                ? ` · ${live.to.name} station ${destBusyPct}%`
                : ""}
            </p>
          </div>
        </div>

        <TimeScrubber
          todayUk={live.todayUk}
          selectedDate={selectedDate}
          selectedTime={selectedTime}
          isNowMode={isNowMode}
          onSelect={(next) => void handleTimeChange(next)}
          loading={loading}
        />

        {live.services.length > 0 ? (
          <div className="space-y-2.5">
            {live.services.map((svc) => (
              <TrainCrowdingRow
                key={svc.rid}
                service={svc}
                originStationBusyPct={originBusyPct}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-5 text-sm text-[var(--text-muted)]">
            No direct trains found departing after {selectedTime} on{" "}
            {selectedDate}. Step backward or select another day above.
          </div>
        )}
      </section>

      {initialHistory ? (
        <CorridorCrowdingHistory initialData={initialHistory} />
      ) : null}
    </div>
  );
}
