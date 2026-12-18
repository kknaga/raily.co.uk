"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { formatTimeHm } from "@/lib/format";
import { addCalendarDays } from "@/lib/rail/operators";
import type {
  CorridorHistoryResult,
  CorridorLiveCrowdingResult,
  StationCrowdingDetailResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { TrainCrowdingRow } from "./CarriageStrip";
import { StationGlyph, TrainGlyph } from "./CrowdingGlyphs";
import { StationLineExplorer } from "./StationLineExplorer";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";

type LiveCrowdingData = CorridorLiveCrowdingResult | StationLiveCrowdingResult;

export function CorridorCrowdingExplorer({
  initialLive,
  initialStationDetail = null,
  showDestination = false,
  initialAtTime,
  initialDate,
}: {
  initialLive: LiveCrowdingData;
  initialHistory?: CorridorHistoryResult | null;
  initialOriginDetail?: StationCrowdingDetailResult | null;
  initialDestDetail?: StationCrowdingDetailResult | null;
  initialStationDetail?: StationCrowdingDetailResult | null;
  showDestination?: boolean;
  initialAtTime?: string | null;
  initialDate?: string | null;
}) {
  const [live, setLive] = useState<LiveCrowdingData>(initialLive);
  const [loading, setLoading] = useState(false);
  const [isNowMode, setIsNowMode] = useState(!initialDate && !initialAtTime);
  const [selectedDate, setSelectedDate] = useState(initialLive.date);
  const [selectedTime, setSelectedTime] = useState(initialLive.atTime);
  const [visibleCount, setVisibleCount] = useState(6);
  const [stationTab, setStationTab] = useState<"live" | "history">("live");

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
    const isLiveStation = snap.livePct != null;
    return {
      labelName,
      isLive: isLiveStation,
      text: isLiveStation
        ? `${snap.livePct}% live`
        : `${snap.atTrainTimePct}% usual`,
    };
  };

  const stationContextParts = isCorridor
    ? [
        formatStationAtTime(live.originStation, live.from.name),
        formatStationAtTime(live.destStation, live.to.name),
      ].filter((x): x is NonNullable<typeof x> => Boolean(x))
    : [formatStationAtTime(live.stationCrowding, live.station.name)].filter(
        (x): x is NonNullable<typeof x> => Boolean(x),
      );

  const refTimeLabel = isCorridor
    ? live.originStation.atTrainTimeLabel
    : live.stationCrowding.atTrainTimeLabel;
  const latestLive = isNowMode ? live.latestLiveService : null;
  const latestLiveDep = latestLive
    ? formatTimeHm(latestLive.actualDeparture ?? latestLive.scheduledDeparture)
    : null;

  // Answer-First Top Facts
  const nextSvc = live.services[0] ?? null;
  const nextDepTime = nextSvc
    ? formatTimeHm(nextSvc.actualDeparture ?? nextSvc.scheduledDeparture)
    : null;
  const nextRefCoaches = nextSvc?.expectedAtBoard?.coaches.length
    ? nextSvc.expectedAtBoard.coaches
    : nextSvc?.coaches ?? [];
  const quietestNextCoach =
    nextRefCoaches.length > 1
      ? [...nextRefCoaches].sort((a, b) => a.loadingPct - b.loadingPct)[0]
      : null;
  const activeLiveSummary = nextSvc?.liveNow ?? latestLive?.liveNow ?? null;

  // Peak hour today for station headline
  const stationTodayPeak =
    !isCorridor && initialStationDetail
      ? (() => {
          const curve =
            initialStationDetail.byDayTimeCurves?.[initialStationDetail.todayDow]
              ?.points ?? initialStationDetail.byTimeOfDay;
          if (!curve || curve.length === 0) return null;
          return curve.reduce(
            (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
            curve[0],
          );
        })()
      : null;

  const hasStationHistory =
    !isCorridor &&
    (live.stationCrowding.quarterHourCurve.length > 0 ||
      live.stationCrowding.hourlyCurve.length > 0 ||
      initialStationDetail != null);

  return (
    <div className="space-y-6">
      {/* Station scoped tabs: Live & departures vs Station history */}
      {!isCorridor && hasStationHistory ? (
        <div
          role="tablist"
          aria-label="Station view"
          className="flex items-center gap-6 border-b border-[var(--border-subtle)] text-sm"
        >
          <button
            type="button"
            role="tab"
            aria-selected={stationTab === "live"}
            onClick={() => setStationTab("live")}
            className={`cursor-pointer border-b-2 pb-2.5 font-medium transition-colors ${
              stationTab === "live"
                ? "border-[var(--train-ink)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Live &amp; departures
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={stationTab === "history"}
            onClick={() => setStationTab("history")}
            className={`cursor-pointer border-b-2 pb-2.5 font-medium transition-colors ${
              stationTab === "history"
                ? "border-[var(--train-ink)] text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Station history
          </button>
        </div>
      ) : null}

      {stationTab === "history" && !isCorridor ? (
        <section aria-label="Station crowding history" className="pt-2">
          <StationLineExplorer
            initialSnapshot={live.stationCrowding}
            initialDetail={initialStationDetail}
            code={live.station.code}
            name={live.station.name}
            focusMinuteOfDay={live.stationCrowding.atTrainMinuteOfDay}
          />
        </section>
      ) : (
        <section aria-label="Upcoming trains and crowding" className="space-y-5">
          {/* Answer-First Top Strip */}
          {isCorridor && nextSvc ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {nextDepTime && nextDepTime !== "-" ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Next train
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {nextDepTime}
                    {nextSvc.depPlatform ? ` · Pl ${nextSvc.depPlatform}` : ""}
                  </p>
                </div>
              ) : null}

              {activeLiveSummary ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-[var(--live-ink)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                      aria-hidden="true"
                    />
                    Live sensor
                  </p>
                  <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {activeLiveSummary.pct}%{" "}
                    <span className="font-sans text-[11px] font-normal text-[var(--text-muted)]">
                      at {activeLiveSummary.stationName}
                    </span>
                  </p>
                </div>
              ) : null}

              {nextSvc.expectedAtBoard || nextSvc.overallPct != null ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="truncate text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    At {live.from.name}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {nextSvc.expectedAtBoard?.pct ?? nextSvc.overallPct}%{" "}
                    <span className="font-sans text-[11px] font-normal text-[var(--text-muted)]">
                      {nextSvc.expectedAtBoard?.isLiveAdjusted
                        ? "expected"
                        : nextSvc.liveNow?.isAtOrigin
                          ? "live"
                          : "usual"}
                    </span>
                  </p>
                </div>
              ) : null}

              {quietestNextCoach ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Quietest coach
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    Coach {quietestNextCoach.coachNumber}{" "}
                    <span className="text-[11px] font-normal text-[var(--text-muted)]">
                      ({quietestNextCoach.loadingPct}%)
                    </span>
                  </p>
                </div>
              ) : nextSvc.peakOnTrip ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Peak on trip
                  </p>
                  <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {nextSvc.peakOnTrip.pct}%{" "}
                    <span className="font-sans text-[11px] font-normal text-[var(--text-muted)]">
                      at {nextSvc.peakOnTrip.stationName}
                    </span>
                  </p>
                </div>
              ) : null}
            </div>
          ) : !isCorridor ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(live.stationCrowding.livePct != null ||
                live.stationCrowding.typicalNowPct != null) ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p
                    className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-wider ${
                      live.stationCrowding.livePct != null
                        ? "text-[var(--live-ink)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {live.stationCrowding.livePct != null ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    {live.stationCrowding.livePct != null
                      ? "Station live"
                      : "Station usual"}
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {live.stationCrowding.livePct ??
                      live.stationCrowding.typicalNowPct}
                    %
                  </p>
                </div>
              ) : null}

              {stationTodayPeak ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Peak today
                  </p>
                  <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {stationTodayPeak.label}{" "}
                    <span className="text-[11px] font-normal text-[var(--text-muted)]">
                      ({stationTodayPeak.avgPct}%)
                    </span>
                  </p>
                </div>
              ) : null}

              {nextSvc && nextDepTime && nextDepTime !== "-" ? (
                <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Next departure
                  </p>
                  <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {nextDepTime}{" "}
                    <span className="font-sans text-[11px] font-normal text-[var(--text-muted)]">
                      → {nextSvc.trainDestName}
                    </span>
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          <TimeScrubber
            todayUk={live.todayUk}
            selectedDate={selectedDate}
            selectedTime={selectedTime}
            isNowMode={isNowMode}
            onSelect={(next) => void handleTimeChange(next)}
            loading={loading}
          />

          {stationContextParts.length > 0 ? (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              <StationGlyph className="h-3 w-3.5 shrink-0" />
              <span>Station{refTimeLabel ? ` at ${refTimeLabel}` : ""}:</span>
              {stationContextParts.map((part, idx) => (
                <span
                  key={part.labelName}
                  className="inline-flex items-center gap-1"
                >
                  {idx > 0 ? <span>·</span> : null}
                  <span>{part.labelName}</span>
                  <span
                    className={
                      part.isLive
                        ? "inline-flex items-center gap-1 font-semibold text-[var(--live-ink)]"
                        : "text-[var(--text-muted)]"
                    }
                  >
                    {part.isLive ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                        aria-hidden="true"
                      />
                    ) : null}
                    {part.text}
                  </span>
                </span>
              ))}
            </p>
          ) : null}

          {latestLive ? (
            <details className="group border-t border-[var(--border-subtle)] pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs text-[var(--text-muted)] transition-opacity hover:opacity-80 [&::-webkit-details-marker]:hidden">
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--live-ink)]"
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-[var(--live-ink)]">
                    Latest live train
                  </span>
                  {latestLiveDep && latestLiveDep !== "-" ? (
                    <span>· {latestLiveDep}</span>
                  ) : null}
                  {latestLive.overallPct != null ? (
                    <span className="font-semibold text-[var(--text-primary)]">
                      · {latestLive.overallPct}%
                    </span>
                  ) : null}
                  {latestLive.weighedAtName ? (
                    <span>at {latestLive.weighedAtName}</span>
                  ) : null}
                </span>
                <ChevronDown
                  className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-2 border-t border-[var(--border-subtle)]">
                <TrainCrowdingRow
                  service={latestLive}
                  showDestination={showDestination}
                  fromName={isCorridor ? live.from.name : live.station.name}
                  toName={isCorridor ? live.to.name : undefined}
                  compact
                />
              </div>
            </details>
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
                  fromName={isCorridor ? live.from.name : live.station.name}
                  toName={isCorridor ? live.to.name : undefined}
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
                className="inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] sm:min-h-8"
              >
                Tomorrow 08:00
              </button>
            </div>
          )}

          {hasMore ? (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 6)}
              className="inline-flex min-h-10 cursor-pointer items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] sm:min-h-8"
            >
              Show more ({live.services.length - visibleCount})
            </button>
          ) : null}

          {isCorridor ? (
            <div className="border-t border-[var(--border-subtle)] pt-4 text-xs">
              <Link
                href={`/crowding/${live.corridorSlug}/history`}
                className="font-medium text-[var(--text-primary)] hover:underline"
              >
                Historical carriage &amp; station trends →
              </Link>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
