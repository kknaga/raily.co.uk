"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ArrowRight, Calendar } from "lucide-react";
import { offsetUkDateStr } from "@/lib/rail/operators";
import { resolveFirstStationMatch, type HomePopularJourney } from "./HomeFinderHero";
import { startNavigationProgress } from "./NavigationProgress";
import { StationCombobox, type StationOption } from "./StationCombobox";

type LookupTab = "station" | "journey";

export function UnifiedLookupCard({
  popularStations,
  popularJourneys,
}: {
  popularStations: StationOption[];
  popularJourneys: HomePopularJourney[];
}) {
  const router = useRouter();
  const baseId = useId();
  const stationTabId = `${baseId}-tab-station`;
  const journeyTabId = `${baseId}-tab-journey`;
  const stationInputRef = useRef<HTMLInputElement>(null);
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const stationTabBtnRef = useRef<HTMLButtonElement>(null);
  const journeyTabBtnRef = useRef<HTMLButtonElement>(null);

  const [activeTab, setActiveTab] = useState<LookupTab>("station");

  // Station board form state
  const [station, setStation] = useState<StationOption | null>(null);
  const [stationQuery, setStationQuery] = useState("");
  const [boardType, setBoardType] = useState<"departures" | "arrivals">("departures");
  const [stationError, setStationError] = useState<string | null>(null);
  const [stationSubmitting, setStationSubmitting] = useState(false);

  // Journey form state
  const [fromStation, setFromStation] = useState<StationOption | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toStation, setToStation] = useState<StationOption | null>(null);
  const [toQuery, setToQuery] = useState("");
  const [date, setDate] = useState("");
  const [drOnly, setDrOnly] = useState(false);
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [journeySubmitting, setJourneySubmitting] = useState(false);

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, current: LookupTab) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next: LookupTab = current === "station" ? "journey" : "station";
      setActiveTab(next);
      if (next === "station") {
        stationTabBtnRef.current?.focus();
      } else {
        journeyTabBtnRef.current?.focus();
      }
    }
  }

  async function handleStationSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = stationQuery.trim();
    if (!raw) {
      setStationError("Enter a station name or 3-letter code.");
      stationInputRef.current?.focus();
      return;
    }

    setStationError(null);
    setStationSubmitting(true);
    try {
      const target =
        station && station.name === raw
          ? station
          : await resolveFirstStationMatch(raw);
      if (target) {
        const suffix = boardType === "arrivals" ? "?type=arrivals" : "";
        const href = `/station/${encodeURIComponent(target.code)}${suffix}`;
        startNavigationProgress(href);
        router.push(href);
      } else {
        const href = `/reliability?tab=stations&q=${encodeURIComponent(raw)}`;
        startNavigationProgress(href);
        router.push(href);
      }
    } finally {
      setStationSubmitting(false);
    }
  }

  function handleSwap() {
    const prevFrom = fromStation;
    const prevFromQuery = fromQuery;
    setFromStation(toStation);
    setFromQuery(toQuery);
    setToStation(prevFrom);
    setToQuery(prevFromQuery);
    setFromError(null);
    setToError(null);
  }

  async function handleJourneySubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const rawFrom = fromQuery.trim();
    const rawTo = toQuery.trim();
    if (!rawFrom) {
      setFromError("Choose a departure station.");
      fromInputRef.current?.focus();
      return;
    }
    if (!rawTo) {
      setToError("Choose a destination station.");
      toInputRef.current?.focus();
      return;
    }

    setFromError(null);
    setToError(null);
    setJourneySubmitting(true);
    try {
      const [resolvedFrom, resolvedTo] = await Promise.all([
        fromStation && fromStation.name === rawFrom
          ? Promise.resolve(fromStation)
          : resolveFirstStationMatch(rawFrom),
        toStation && toStation.name === rawTo
          ? Promise.resolve(toStation)
          : resolveFirstStationMatch(rawTo),
      ]);

      const fromParam = resolvedFrom?.code ?? rawFrom;
      const toParam = resolvedTo?.code ?? rawTo;
      if (fromParam.toUpperCase() === toParam.toUpperCase()) {
        setToError("Choose a different destination station.");
        setJourneySubmitting(false);
        toInputRef.current?.focus();
        return;
      }

      const params = new URLSearchParams();
      params.set("from", fromParam);
      params.set("to", toParam);
      if (date.trim()) params.set("date", date.trim());
      if (drOnly) params.set("dr", "1");
      const href = `/journey?${params.toString()}`;
      startNavigationProgress(href);
      router.push(href);
    } finally {
      setJourneySubmitting(false);
    }
  }

  return (
    <search
      aria-label="Live station and journey lookup"
      className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--rail-blue)] bg-[var(--bg-surface)]"
    >
      <div
        role="tablist"
        aria-label="Lookup mode"
        className="flex border-b border-[var(--border-subtle)] px-4 sm:px-6"
      >
        <button
          ref={stationTabBtnRef}
          id={stationTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === "station"}
          tabIndex={activeTab === "station" ? 0 : -1}
          onClick={() => setActiveTab("station")}
          onKeyDown={(e) => handleTabKeyDown(e, "station")}
          className={`relative -mb-px whitespace-nowrap border-b-2 px-1 py-3.5 mr-6 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
            activeTab === "station"
              ? "border-[var(--rail-blue)] font-semibold text-[var(--text-primary)]"
              : "border-transparent font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          Station board
        </button>
        <button
          ref={journeyTabBtnRef}
          id={journeyTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === "journey"}
          tabIndex={activeTab === "journey" ? 0 : -1}
          onClick={() => setActiveTab("journey")}
          onKeyDown={(e) => handleTabKeyDown(e, "journey")}
          className={`relative -mb-px whitespace-nowrap border-b-2 px-1 py-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
            activeTab === "journey"
              ? "border-[var(--rail-blue)] font-semibold text-[var(--text-primary)]"
              : "border-transparent font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          Journey A → B
        </button>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={stationTabId}
        hidden={activeTab !== "station"}
      >
        <div className="space-y-4 p-4 sm:p-6">
          <form
            action="/reliability"
            method="GET"
            noValidate
            onSubmit={handleStationSubmit}
            className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
          >
            <StationCombobox
              name="q"
              label="Station"
              placeholder="Station name or CRS code (e.g. Euston, EUS)"
              value={station}
              query={stationQuery}
              onQueryChange={(next) => {
                setStationQuery(next);
                if (stationError) setStationError(null);
              }}
              onSelect={(st) => {
                setStation(st);
                setStationError(null);
              }}
              popularStations={popularStations}
              error={stationError}
              enterKeyHint="go"
              inputRef={stationInputRef}
              required
              compact
            />

            <div
              role="group"
              aria-label="Board direction"
              className="grid grid-cols-2 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={boardType === "departures"}
                onClick={() => setBoardType("departures")}
                className={`min-h-10 rounded-[2px] px-3 text-xs font-medium transition-colors sm:min-h-9 ${
                  boardType === "departures"
                    ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Departures
              </button>
              <button
                type="button"
                aria-pressed={boardType === "arrivals"}
                onClick={() => setBoardType("arrivals")}
                className={`min-h-10 rounded-[2px] px-3 text-xs font-medium transition-colors sm:min-h-9 ${
                  boardType === "arrivals"
                    ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Arrivals
              </button>
            </div>

            <button
              type="submit"
              disabled={stationSubmitting}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[3px] bg-[var(--rail-blue)] px-5 text-sm font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] disabled:opacity-60"
            >
              <span>{stationSubmitting ? "Loading..." : "View board"}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {popularStations.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs">
              <span className="text-[var(--text-muted)]">Major hubs:</span>
              {popularStations.slice(0, 6).map((st) => {
                const suffix = boardType === "arrivals" ? "?type=arrivals" : "";
                return (
                  <Link
                    key={st.code}
                    href={`/station/${encodeURIComponent(st.code)}${suffix}`}
                    className="inline-flex min-h-8 items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
                  >
                    {st.name}
                    {st.crs ? ` (${st.crs})` : ""}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={journeyTabId}
        hidden={activeTab !== "journey"}
      >
        <div className="space-y-4 p-4 sm:p-6">
          <form
            action="/journey"
            method="GET"
            noValidate
            onSubmit={handleJourneySubmit}
            className="space-y-3"
          >
            <div className="grid gap-2.5 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
              <StationCombobox
                name="from"
                label="From"
                placeholder="Origin station or CRS"
                value={fromStation}
                query={fromQuery}
                onQueryChange={(next) => {
                  setFromQuery(next);
                  if (fromError) setFromError(null);
                }}
                onSelect={(st) => {
                  setFromStation(st);
                  setFromError(null);
                }}
                popularStations={popularStations}
                error={fromError}
                enterKeyHint="next"
                inputRef={fromInputRef}
                required
                compact
              />

              <div className="flex sm:pt-[22px]">
                <button
                  type="button"
                  onClick={handleSwap}
                  aria-label="Swap origin and destination"
                  title="Swap stations"
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:w-11"
                >
                  <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  <span className="sm:sr-only">Swap</span>
                </button>
              </div>

              <StationCombobox
                name="to"
                label="To"
                placeholder="Destination station or CRS"
                value={toStation}
                query={toQuery}
                onQueryChange={(next) => {
                  setToQuery(next);
                  if (toError) setToError(null);
                }}
                onSelect={(st) => {
                  setToStation(st);
                  setToError(null);
                }}
                popularStations={popularStations}
                error={toError}
                enterKeyHint="go"
                inputRef={toInputRef}
                required
                compact
              />
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`${baseId}-date`}
                    className="text-xs font-medium text-[var(--text-muted)]"
                  >
                    Date (optional)
                  </label>
                  <div className="relative flex items-center">
                    <Calendar
                      className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      id={`${baseId}-date`}
                      type="date"
                      name="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="min-h-10 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] pl-9 pr-3 text-base text-[var(--text-primary)] focus:border-[var(--rail-blue)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[var(--rail-blue)] sm:min-h-9 sm:text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pb-0.5">
                  <button
                    type="button"
                    onClick={() => setDate(offsetUkDateStr(0))}
                    className="min-h-9 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(offsetUkDateStr(-1))}
                    className="min-h-9 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
                  >
                    Yesterday
                  </button>
                </div>

                <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 pl-1 text-xs font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    name="dr"
                    value="1"
                    checked={drOnly}
                    onChange={(e) => setDrOnly(e.target.checked)}
                    className="h-4 w-4 rounded-[2px] border-[var(--border-control)] accent-[var(--rail-blue)]"
                  />
                  <span>Delay Repay eligible only</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={journeySubmitting}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[3px] bg-[var(--rail-blue)] px-5 text-sm font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] disabled:opacity-60"
              >
                <span>{journeySubmitting ? "Loading..." : "View trains"}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>

          {popularJourneys.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3 text-xs">
              <span className="text-[var(--text-muted)]">Corridors:</span>
              {popularJourneys.slice(0, 3).map((j) => (
                <Link
                  key={`${j.fromCode}-${j.toCode}`}
                  href={`/journey?from=${encodeURIComponent(j.fromCode)}&to=${encodeURIComponent(j.toCode)}`}
                  className="inline-flex min-h-8 items-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-7"
                >
                  {j.fromName} → {j.toName}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </search>
  );
}
