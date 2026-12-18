"use client";

import { useState } from "react";
import { addCalendarDays } from "@/lib/rail/operators";
import type {
  CorridorHistoryResult,
  CorridorLiveCrowdingResult,
  StationCrowdingDetailResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { TrainCrowdingRow } from "./CarriageStrip";
import { CorridorCrowdingHistory } from "./CorridorCrowdingHistory";
import { StationGlyph, TrainGlyph } from "./CrowdingGlyphs";
import { StationCrowdingPanel } from "./StationCrowdingPanel";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";

type LiveCrowdingData = CorridorLiveCrowdingResult | StationLiveCrowdingResult;

export function CorridorCrowdingExplorer({
  initialLive,
  initialHistory,
  initialOriginDetail = null,
  initialDestDetail = null,
  initialStationDetail = null,
  showDestination = false,
  initialAtTime,
  initialDate,
}: {
  initialLive: LiveCrowdingData;
  initialHistory: CorridorHistoryResult | null;
  initialOriginDetail?: StationCrowdingDetailResult | null;
  initialDestDetail?: StationCrowdingDetailResult | null;
  initialStationDetail?: StationCrowdingDetailResult | null;
  showDestination?: boolean;
  initialAtTime?: string | null;
  initialDate?: string | null;
}) {
  const [live, setLive] = useState<LiveCrowdingData>(initialLive);
  const [loading, setLoading] = useState(false);
  const [isNowMode, setIsNowMode] = useState(
    !initialDate && !initialAtTime,
  );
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

  const visibleServices = live.services.slice(0, visibleCount);
  const hasMore = live.services.length > visibleCount;
  const tomorrowUk = addCalendarDays(live.todayUk, 1);

  const formatStationAtTime = (
    snap: CorridorLiveCrowdingResult["originStation"],
    labelName: string,
  ) => {
    const val = snap.livePct ?? snap.atTrainTimePct;
    if (val == null) return null;
    const tag =
      snap.livePct != null
        ? `${snap.livePct}% live`
        : `${snap.atTrainTimePct}% typ`;
    return `${labelName} ${tag}`;
  };

  const stationContextParts = isCorridor
    ? [
        formatStationAtTime(live.originStation, live.from.name),
        formatStationAtTime(live.destStation, live.to.name),
      ].filter((x): x is string => Boolean(x))
    : [formatStationAtTime(live.stationCrowding, live.station.name)].filter(
        (x): x is string => Boolean(x),
      );

  const refTimeLabel = isCorridor
    ? live.originStation.atTrainTimeLabel
    : live.stationCrowding.atTrainTimeLabel;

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

        {stationContextParts.length > 0 ? (
          <p className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            <StationGlyph className="h-3 w-3.5 shrink-0" />
            <span>
              Station{refTimeLabel ? ` at ${refTimeLabel}` : ""}:{" "}
              {stationContextParts.join(" · ")}
            </span>
          </p>
        ) : null}

        {!isCorridor ? (
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--text-muted)]">
            <TrainGlyph className="h-3 w-4 shrink-0" />
            <span>Departing trains</span>
          </div>
        ) : null}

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

      {isCorridor && initialHistory ? (
        <CorridorCrowdingHistory
          initialData={initialHistory}
          liveOriginStation={live.originStation}
          liveDestStation={live.destStation}
          initialOriginDetail={initialOriginDetail}
          initialDestDetail={initialDestDetail}
        />
      ) : null}

      {!isCorridor &&
      (live.stationCrowding.quarterHourCurve.length > 0 ||
        live.stationCrowding.hourlyCurve.length > 0 ||
        initialStationDetail) ? (
        <section
          aria-label="Station crowding history"
          className="border-t border-[var(--border-subtle)] pt-8"
        >
          <StationCrowdingPanel
            initialSnapshot={live.stationCrowding}
            initialDetail={initialStationDetail}
            code={live.station.code}
            name={`${live.station.name} station crowding`}
            focusMinuteOfDay={live.stationCrowding.atTrainMinuteOfDay}
          />
        </section>
      ) : null}
    </div>
  );
}
