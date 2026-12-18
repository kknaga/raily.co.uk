"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  Star,
  Trash2,
} from "lucide-react";
import type {
  CorridorLiveCrowdingResult,
  ShowcaseCorridor,
} from "@/lib/queries/crowding";
import {
  readSavedRailItems,
  removeSavedRailItem,
  saveAndSetDefaultJourney,
  SAVED_CHANGE_EVENT,
  setDefaultJourneyByKey,
  toggleSavedRailItem,
  type SavedJourneyItem,
  type SavedRailItem,
} from "@/lib/saved-rail";
import { resolveFirstStationMatch } from "./HomeFinderHero";
import { StationCombobox, type StationOption } from "./StationCombobox";
import { crowdingColorVars, TrainCrowdingRow } from "./CarriageStrip";
import { TimeScrubber, type TimeSelection } from "./TimeScrubber";

export function CommuterHomeDashboard({
  initialDefaultData,
  initialHasCookieLine,
  showcaseCorridors,
  popularStations,
}: {
  initialDefaultData: CorridorLiveCrowdingResult | null;
  initialHasCookieLine: boolean;
  showcaseCorridors: ShowcaseCorridor[];
  popularStations: StationOption[];
}) {
  const router = useRouter();
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);

  // Compact search form
  const [fromStation, setFromStation] = useState<StationOption | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toStation, setToStation] = useState<StationOption | null>(null);
  const [toQuery, setToQuery] = useState("");
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  // Saved journeys & active default view
  const [savedItems, setSavedItems] = useState<SavedRailItem[]>([]);
  const [corridorData, setCorridorData] =
    useState<CorridorLiveCrowdingResult | null>(initialDefaultData);
  const [loadingCorridor, setLoadingCorridor] = useState(false);
  const [isNowMode, setIsNowMode] = useState(true);
  const [selectedDate, setSelectedDate] = useState(
    initialDefaultData?.date ?? "",
  );
  const [selectedTime, setSelectedTime] = useState(
    initialDefaultData?.atTime ?? "",
  );

  const savedJourneys = savedItems.filter(
    (i): i is SavedJourneyItem => i.kind === "journey",
  );
  const defaultJourney =
    savedJourneys.find((j) => j.isDefault) ?? savedJourneys[0] ?? null;

  async function fetchCorridor(params: {
    fromCode: string;
    toCode: string;
    date?: string;
    atTime?: string;
    isNow?: boolean;
  }) {
    setLoadingCorridor(true);
    try {
      const sp = new URLSearchParams({
        from: params.fromCode,
        to: params.toCode,
        limit: "6",
      });
      if (params.date && !params.isNow) sp.set("date", params.date);
      if (params.atTime && !params.isNow) sp.set("at", params.atTime);
      const res = await fetch(`/api/commute/crowding?${sp.toString()}`);
      if (!res.ok) return;
      const json = (await res.json()) as CorridorLiveCrowdingResult;
      setCorridorData(json);
      setSelectedDate(json.date);
      setSelectedTime(json.atTime);
      setIsNowMode(Boolean(params.isNow));
    } finally {
      setLoadingCorridor(false);
    }
  }

  // Sync saved lines from localStorage on mount & event
  useEffect(() => {
    const sync = () => {
      const items = readSavedRailItems();
      setSavedItems(items);
    };
    sync();
    window.addEventListener(SAVED_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // If user had localStorage default that differed from SSR cookie (e.g. first load after v1 migration), sync it
  useEffect(() => {
    if (!defaultJourney || initialHasCookieLine) return;
    if (
      corridorData &&
      corridorData.from.code.toUpperCase() ===
        defaultJourney.fromCode.toUpperCase() &&
      corridorData.to.code.toUpperCase() ===
        defaultJourney.toCode.toUpperCase()
    ) {
      return;
    }
    const ac = new AbortController();
    const sp = new URLSearchParams({
      from: defaultJourney.fromCode,
      to: defaultJourney.toCode,
      limit: "6",
    });
    fetch(`/api/commute/crowding?${sp.toString()}`, { signal: ac.signal })
      .then((res) => (res.ok ? (res.json() as Promise<CorridorLiveCrowdingResult>) : null))
      .then((json) => {
        if (!json || ac.signal.aborted) return;
        setCorridorData(json);
        setSelectedDate(json.date);
        setSelectedTime(json.atTime);
        setIsNowMode(true);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [defaultJourney, initialHasCookieLine]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSwapInputs() {
    const prevFrom = fromStation;
    const prevQuery = fromQuery;
    setFromStation(toStation);
    setFromQuery(toQuery);
    setToStation(prevFrom);
    setToQuery(prevQuery);
    setFromError(null);
    setToError(null);
  }

  async function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const rawFrom = fromQuery.trim();
    const rawTo = toQuery.trim();
    if (!rawFrom) {
      setFromError("Enter origin station");
      fromInputRef.current?.focus();
      return;
    }
    if (!rawTo) {
      setToError("Enter destination station");
      toInputRef.current?.focus();
      return;
    }
    setFromError(null);
    setToError(null);
    setSearching(true);
    try {
      const [rFrom, rTo] = await Promise.all([
        fromStation && fromStation.name === rawFrom
          ? Promise.resolve(fromStation)
          : resolveFirstStationMatch(rawFrom),
        toStation && toStation.name === rawTo
          ? Promise.resolve(toStation)
          : resolveFirstStationMatch(rawTo),
      ]);
      const fCode = rFrom?.code ?? rawFrom;
      const tCode = rTo?.code ?? rawTo;
      if (fCode.toUpperCase() === tCode.toUpperCase()) {
        setToError("Choose a different destination");
        toInputRef.current?.focus();
        return;
      }
      router.push(
        `/journey?from=${encodeURIComponent(fCode)}&to=${encodeURIComponent(tCode)}`,
      );
    } finally {
      setSearching(false);
    }
  }

  function handleReverseActive() {
    if (!corridorData) return;
    void fetchCorridor({
      fromCode: corridorData.to.code,
      toCode: corridorData.from.code,
      date: selectedDate,
      atTime: selectedTime,
      isNow: isNowMode,
    });
  }

  function handleTimeChange(next: TimeSelection) {
    if (!corridorData) return;
    void fetchCorridor({
      fromCode: corridorData.from.code,
      toCode: corridorData.to.code,
      date: next.date,
      atTime: next.atTime,
      isNow: next.mode === "now",
    });
  }

  const activeIsSaved =
    corridorData != null &&
    savedJourneys.some(
      (j) =>
        j.fromCode.toUpperCase() === corridorData.from.code.toUpperCase() &&
        j.toCode.toUpperCase() === corridorData.to.code.toUpperCase(),
    );

  const activeIsDefault =
    corridorData != null &&
    defaultJourney != null &&
    defaultJourney.fromCode.toUpperCase() ===
      corridorData.from.code.toUpperCase() &&
    defaultJourney.toCode.toUpperCase() === corridorData.to.code.toUpperCase();

  const secondaryJourneys = savedJourneys.filter(
    (j) =>
      !corridorData ||
      j.fromCode.toUpperCase() !== corridorData.from.code.toUpperCase() ||
      j.toCode.toUpperCase() !== corridorData.to.code.toUpperCase(),
  );

  const originBusyPct =
    corridorData?.originStation.livePct ??
    corridorData?.originStation.typicalNowPct ??
    null;

  return (
    <div className="space-y-8">
      {/* Compact Commute Search Bar */}
      <search
        aria-label="Find train crowding"
        className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--rail-blue)] bg-[var(--bg-surface)] p-4 sm:p-5"
      >
        <form
          onSubmit={handleSearchSubmit}
          noValidate
          className="grid gap-2.5 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end"
        >
          <StationCombobox
            name="from"
            label="From"
            placeholder="e.g. Southall, STL"
            value={fromStation}
            query={fromQuery}
            onQueryChange={(v) => {
              setFromQuery(v);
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

          <div className="flex sm:pb-0.5">
            <button
              type="button"
              onClick={handleSwapInputs}
              aria-label="Swap origin and destination"
              title="Swap"
              className="inline-flex min-h-10 w-full items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)] sm:min-h-9 sm:w-10"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <StationCombobox
            name="to"
            label="To"
            placeholder="e.g. Liverpool Street, LST"
            value={toStation}
            query={toQuery}
            onQueryChange={(v) => {
              setToQuery(v);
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

          <button
            type="submit"
            disabled={searching}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[3px] bg-[var(--rail-blue)] px-5 text-sm font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90 disabled:opacity-60 sm:min-h-9"
          >
            <span>{searching ? "Checking…" : "Check crowding"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </search>

      {/* Primary Commute / Active Line Card */}
      {corridorData ? (
        <section
          aria-label="Active line live crowding"
          className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--rail-blue)]">
                  {activeIsDefault
                    ? "My default line"
                    : defaultJourney
                      ? "Viewing line"
                      : "Live example · Elizabeth line"}
                </span>
                {originBusyPct != null ? (
                  <span
                    className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                      crowdingColorVars(originBusyPct).tint
                    } ${crowdingColorVars(originBusyPct).text}`}
                  >
                    {corridorData.from.name} station: {originBusyPct}%{" "}
                    {corridorData.originStation.livePct != null
                      ? "live"
                      : "typical"}
                  </span>
                ) : null}
              </div>

              <h2 className="font-serif text-xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                {corridorData.from.name} → {corridorData.to.name}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleReverseActive}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--rail-blue)] sm:min-h-8"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reverse</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (activeIsSaved && activeIsDefault) {
                    toggleSavedRailItem({
                      kind: "journey",
                      fromCode: corridorData.from.code,
                      fromName: corridorData.from.name,
                      toCode: corridorData.to.code,
                      toName: corridorData.to.name,
                    });
                  } else {
                    saveAndSetDefaultJourney({
                      fromCode: corridorData.from.code,
                      fromName: corridorData.from.name,
                      toCode: corridorData.to.code,
                      toName: corridorData.to.name,
                    });
                  }
                }}
                aria-pressed={activeIsDefault}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border px-3 text-xs font-semibold transition-colors sm:min-h-8 ${
                  activeIsDefault
                    ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
                    : "border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--rail-blue)]"
                }`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${activeIsDefault ? "fill-current" : ""}`}
                  aria-hidden="true"
                />
                <span>
                  {activeIsDefault ? "Default line" : "Set as default"}
                </span>
              </button>

              <Link
                href={`/journey?from=${encodeURIComponent(corridorData.from.code)}&to=${encodeURIComponent(corridorData.to.code)}`}
                className="inline-flex min-h-9 items-center gap-1 rounded-[3px] bg-[var(--rail-blue)] px-3 text-xs font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90 sm:min-h-8"
              >
                <span>Full history</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <TimeScrubber
            todayUk={corridorData.todayUk}
            selectedDate={selectedDate || corridorData.date}
            selectedTime={selectedTime || corridorData.atTime}
            isNowMode={isNowMode}
            onSelect={handleTimeChange}
            loading={loadingCorridor}
          />

          {corridorData.services.length > 0 ? (
            <div className="space-y-2.5">
              {corridorData.services.slice(0, 5).map((svc) => (
                <TrainCrowdingRow
                  key={svc.rid}
                  service={svc}
                  originStationBusyPct={originBusyPct}
                  compact
                />
              ))}
            </div>
          ) : (
            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-5 text-sm text-[var(--text-muted)]">
              No more direct departures scheduled after {selectedTime} on{" "}
              {selectedDate}. Try stepping forward or selecting tomorrow.
            </div>
          )}
        </section>
      ) : null}

      {/* Secondary Saved Lines */}
      {secondaryJourneys.length > 0 ? (
        <section aria-label="Other saved lines" className="space-y-3">
          <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
            Other Saved Lines
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {secondaryJourneys.map((j) => (
              <div
                key={`${j.fromCode}:${j.toCode}`}
                className="flex flex-col justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div>
                  <p className="font-mono text-[11px] font-semibold text-[var(--rail-blue)]">
                    {j.fromCode} → {j.toCode}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void fetchCorridor({
                        fromCode: j.fromCode,
                        toCode: j.toCode,
                        isNow: true,
                      })
                    }
                    className="mt-1 text-left font-serif text-base font-semibold text-[var(--text-primary)] hover:text-[var(--rail-blue)]"
                  >
                    {j.fromName} → {j.toName}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDefaultJourneyByKey(j.fromCode, j.toCode);
                        void fetchCorridor({
                          fromCode: j.fromCode,
                          toCode: j.toCode,
                          isNow: true,
                        });
                      }}
                      className="font-medium text-[var(--text-muted)] hover:text-[var(--rail-blue)]"
                    >
                      Make default
                    </button>
                    <span>·</span>
                    <Link
                      href={`/journey?from=${encodeURIComponent(j.fromCode)}&to=${encodeURIComponent(j.toCode)}`}
                      className="font-semibold text-[var(--rail-blue)] hover:underline"
                    >
                      History →
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSavedRailItem(j)}
                    aria-label={`Remove ${j.fromName} to ${j.toName}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-[2px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Quick Showcase Corridors (when user has < 2 saved lines) */}
      {savedJourneys.length < 2 ? (
        <section aria-label="Live crowding corridors" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
              Live Per-Carriage Corridors
            </h2>
            <Link
              href="/crowding"
              className="text-xs font-semibold text-[var(--rail-blue)] hover:underline"
            >
              All UK coverage →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {showcaseCorridors.map((c) => (
              <div
                key={c.slug}
                className="flex items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              >
                <div className="min-w-0">
                  <Link
                    href={`/crowding/${c.slug}`}
                    className="block truncate font-serif text-base font-semibold text-[var(--text-primary)] hover:text-[var(--rail-blue)]"
                  >
                    {c.fromName} → {c.toName}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    {c.tagline}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      void fetchCorridor({
                        fromCode: c.fromCode,
                        toCode: c.toCode,
                        isNow: true,
                      })
                    }
                    className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--rail-blue)] sm:min-h-8"
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveAndSetDefaultJourney({
                        fromCode: c.fromCode,
                        fromName: c.fromName,
                        toCode: c.toCode,
                        toName: c.toName,
                      });
                      void fetchCorridor({
                        fromCode: c.fromCode,
                        toCode: c.toCode,
                        isNow: true,
                      });
                    }}
                    aria-label={`Save ${c.fromName} to ${c.toName} as default`}
                    className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 text-xs text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--rail-blue)] sm:min-h-8"
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
