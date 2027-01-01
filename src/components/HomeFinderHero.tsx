"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  ChevronDown,
  MapPin,
  Route,
} from "lucide-react";
import { offsetUkDateStr } from "@/lib/rail/operators";
import { parseCorridorQueryPair } from "@/lib/commuter-cues";
import { startNavigationProgress } from "./NavigationProgress";
import { StationCombobox, type StationOption } from "./StationCombobox";

export interface HomePopularJourney {
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
}

function getLondonDateString(offsetDays = 0): string {
  return offsetUkDateStr(offsetDays);
}

export async function resolveFirstStationMatch(
  query: string,
): Promise<StationOption | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;
  try {
    const res = await fetch(
      `/api/stations?q=${encodeURIComponent(trimmed)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { stations?: StationOption[] };
    return data.stations?.[0] ?? null;
  } catch {
    return null;
  }
}

export function JourneyFinderForm({
  initialFrom = null,
  initialTo = null,
  initialDate = "",
  initialDelayRepayOnly = false,
  popularJourneys = [],
  popularStations = [],
  heading = "Journey Lookup",
  subtitle = "",
  submitLabel = "View trains",
  variant = "hero",
}: {
  initialFrom?: StationOption | null;
  initialTo?: StationOption | null;
  initialDate?: string;
  initialDelayRepayOnly?: boolean;
  popularJourneys?: HomePopularJourney[];
  popularStations?: StationOption[];
  heading?: string;
  subtitle?: string;
  submitLabel?: string;
  variant?: "hero" | "compact";
}) {
  const router = useRouter();
  const headingId = useId();
  const dateId = useId();
  const drId = useId();
  const optionsPanelId = useId();
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);

  const [fromStation, setFromStation] = useState<StationOption | null>(
    initialFrom,
  );
  const [fromQuery, setFromQuery] = useState(initialFrom?.name ?? "");
  const [toStation, setToStation] = useState<StationOption | null>(initialTo);
  const [toQuery, setToQuery] = useState(initialTo?.name ?? "");
  const [date, setDate] = useState(initialDate);
  const [drOnly, setDrOnly] = useState(initialDelayRepayOnly);
  const [showOptions, setShowOptions] = useState(
    Boolean(initialDate || initialDelayRepayOnly),
  );
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isCompact = variant === "compact";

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

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    let rawFrom = fromQuery.trim();
    let rawTo = toQuery.trim();

    if (!rawTo && rawFrom) {
      const pair = parseCorridorQueryPair(rawFrom);
      if (pair) {
        rawFrom = pair.fromRaw;
        rawTo = pair.toRaw;
      }
    }

    if (!rawFrom) {
      setFromError("Choose a departure station.");
      fromRef.current?.focus();
      return;
    }
    if (!rawTo) {
      setToError("Choose a destination station.");
      toRef.current?.focus();
      return;
    }

    setFromError(null);
    setToError(null);
    setSubmitting(true);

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
        setSubmitting(false);
        toRef.current?.focus();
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
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col justify-between rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
        isCompact ? "p-5" : "p-5 sm:p-6"
      }`}
    >
      <div className="space-y-4">
        {heading || subtitle ? (
          <div className="space-y-1">
            {heading ? (
              <h2
                id={headingId}
                className="font-serif text-lg font-semibold tracking-tight text-[var(--text-primary)]"
              >
                {heading}
              </h2>
            ) : null}
            {subtitle ? (
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {subtitle}
              </p>
            ) : null}
          </div>
        ) : null}

        <form
          action="/journey"
          method="GET"
          aria-labelledby={headingId}
          noValidate
          onSubmit={handleSubmit}
          className="space-y-4"
          {...({
            toolname: "find_uk_train_journey",
            tooldescription:
              "Find UK train journeys, live carriage crowding, delays, and Delay Repay eligibility between two stations.",
          } as Record<string, string>)}
        >
          <div className="grid gap-2.5 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
            <StationCombobox
              name="from"
              label="From station"
              placeholder="e.g. London Paddington or PAD"
              value={fromStation}
              query={fromQuery}
              onQueryChange={(next) => {
                setFromQuery(next);
                if (fromError) setFromError(null);
              }}
              onSelect={(st) => {
                setFromStation(st);
                setFromError(null);
                if (st && !toStation && !toQuery.trim()) {
                  requestAnimationFrame(() => toRef.current?.focus());
                }
              }}
              onPasteCorridorPair={async (pair) => {
                setFromQuery(pair.fromRaw);
                setToQuery(pair.toRaw);
                setFromStation(null);
                setToStation(null);
                setFromError(null);
                setToError(null);
                const [rFrom, rTo] = await Promise.all([
                  resolveFirstStationMatch(pair.fromRaw),
                  resolveFirstStationMatch(pair.toRaw),
                ]);
                if (rFrom) {
                  setFromStation(rFrom);
                  setFromQuery(rFrom.name);
                }
                if (rTo) {
                  setToStation(rTo);
                  setToQuery(rTo.name);
                }
              }}
              popularStations={popularStations}
              error={fromError}
              enterKeyHint="next"
              inputRef={fromRef}
              required
              compact={isCompact}
            />

            <div className="flex sm:pt-[22px]">
              <button
                type="button"
                onClick={handleSwap}
                aria-label="Swap departure and destination stations"
                title="Swap stations"
                className={`inline-flex ${
                  isCompact ? "min-h-11 sm:w-11" : "min-h-12 sm:w-12"
                } w-full items-center justify-center gap-1.5 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]`}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                <span className="sm:sr-only">Swap stations</span>
              </button>
            </div>

            <StationCombobox
              name="to"
              label="To station"
              placeholder="e.g. Reading or RDG"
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
              popularStations={
                fromStation
                  ? popularStations.filter(
                      (s) => s.code.toUpperCase() !== fromStation.code.toUpperCase(),
                    )
                  : popularStations
              }
              error={toError}
              enterKeyHint="go"
              inputRef={toRef}
              required
              compact={isCompact}
            />
          </div>

          <div className="space-y-2.5 sm:space-y-0">
            <button
              type="button"
              aria-expanded={showOptions}
              aria-controls={optionsPanelId}
              onClick={() => setShowOptions((prev) => !prev)}
              className="inline-flex min-h-10 w-full items-center justify-between gap-2 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:hidden"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span className="truncate">
                  {date || drOnly
                    ? [date || "Any date", drOnly ? "Delay Repay only" : null]
                        .filter(Boolean)
                        .join(" · ")
                    : "Date & Delay Repay options"}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                  showOptions ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            <div
              id={optionsPanelId}
              className={`${
                showOptions ? "flex" : "hidden"
              } flex-wrap items-end justify-between gap-3 sm:flex`}
            >
              <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-none">
                  <label
                    htmlFor={dateId}
                    className="text-xs font-medium text-[var(--text-muted)]"
                  >
                    Travel date (optional)
                  </label>
                  <div className="relative flex items-center">
                    <Calendar
                      className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      id={dateId}
                      type="date"
                      name="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="min-h-11 w-full min-w-0 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] pl-9 pr-3 text-base text-[var(--text-primary)] focus:border-[var(--train-border)] focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-1 focus:ring-[var(--train-ink)] sm:min-h-10 sm:w-auto sm:text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                  <button
                    type="button"
                    onClick={() => setDate(getLondonDateString(0))}
                    className="min-h-10 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-9"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(getLondonDateString(-1))}
                    className="min-h-10 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-9"
                  >
                    Yesterday
                  </button>
                  <button
                    type="button"
                    onClick={() => setDate(getLondonDateString(1))}
                    className="min-h-10 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-9"
                  >
                    Tomorrow
                  </button>
                  {date ? (
                    <button
                      type="button"
                      onClick={() => setDate("")}
                      className="min-h-10 rounded-[2px] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:min-h-9"
                    >
                      Today (live)
                    </button>
                  ) : null}
                </div>
              </div>

              <label
                htmlFor={drId}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-primary)] sm:min-h-8 sm:pb-1"
              >
                <input
                  id={drId}
                  type="checkbox"
                  name="dr"
                  value="1"
                  checked={drOnly}
                  onChange={(e) => setDrOnly(e.target.checked)}
                  className="h-4 w-4 rounded-[2px] border-[var(--border-control)] accent-[var(--train-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                />
                <span>Delay Repay eligible only</span>
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[3px] bg-[var(--train-ink)] px-5 text-sm font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] disabled:opacity-60"
          >
            <span>{submitting ? "Checking journey..." : submitLabel}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      {!isCompact && popularJourneys.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3.5 text-xs">
          <span className="text-[var(--text-muted)]">Popular:</span>
          {popularJourneys.map((j) => (
            <Link
              key={`${j.fromCode}-${j.toCode}`}
              href={`/journey?from=${encodeURIComponent(j.fromCode)}&to=${encodeURIComponent(j.toCode)}`}
              className="inline-flex min-h-9 max-w-full items-center truncate rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              {j.fromName} → {j.toName}
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function StationQuickJumpForm({
  initialStation = null,
  initialQuery = "",
  popularStations = [],
  heading = "Station Board",
  subtitle = "",
  submitLabel = "View board",
  variant = "hero",
}: {
  initialStation?: StationOption | null;
  initialQuery?: string;
  popularStations?: StationOption[];
  heading?: string;
  subtitle?: string;
  submitLabel?: string;
  variant?: "hero" | "compact";
}) {
  const router = useRouter();
  const headingId = useId();
  const stationRef = useRef<HTMLInputElement>(null);

  const [station, setStation] = useState<StationOption | null>(initialStation);
  const [query, setQuery] = useState(
    initialStation?.name ?? initialQuery ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isCompact = variant === "compact";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = query.trim();

    if (!raw) {
      setError("Enter a UK station name or 3-letter code.");
      stationRef.current?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      if (station && station.name === raw) {
        const href = `/station/${encodeURIComponent(station.code)}`;
        startNavigationProgress(href);
        router.push(href);
        return;
      }

      const resolved = await resolveFirstStationMatch(raw);
      if (resolved) {
        const href = `/station/${encodeURIComponent(resolved.code)}`;
        startNavigationProgress(href);
        router.push(href);
      } else {
        const href = `/reliability?tab=stations&q=${encodeURIComponent(raw)}`;
        startNavigationProgress(href);
        router.push(href);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col justify-between rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
        isCompact ? "p-5" : "p-5 sm:p-6"
      }`}
    >
      <div className="space-y-4">
        {heading || subtitle ? (
          <div className="space-y-1">
            {heading ? (
              <h2
                id={headingId}
                className="font-serif text-lg font-semibold tracking-tight text-[var(--text-primary)]"
              >
                {heading}
              </h2>
            ) : null}
            {subtitle ? (
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {subtitle}
              </p>
            ) : null}
          </div>
        ) : null}

        <form
          action="/reliability"
          method="GET"
          aria-labelledby={headingId}
          noValidate
          onSubmit={handleSubmit}
          className={
            isCompact
              ? "flex flex-col gap-3 sm:flex-row sm:items-end"
              : "space-y-4"
          }
          {...({
            toolname: "lookup_uk_station_board",
            tooldescription:
              "Look up a UK rail station's live departure board, busyness profile, and punctuality.",
          } as Record<string, string>)}
        >
          <input type="hidden" name="tab" value="stations" />
          <div className={isCompact ? "flex-1" : ""}>
            <StationCombobox
              name="q"
              label="Station name or 3-letter code"
              placeholder="e.g. London Euston, York, or EUS"
              value={station}
              query={query}
              onQueryChange={(next) => {
                setQuery(next);
                if (error) setError(null);
              }}
              onSelect={(st) => {
                setStation(st);
                setError(null);
              }}
              popularStations={popularStations}
              error={error}
              enterKeyHint="go"
              inputRef={stationRef}
              required
              compact={isCompact}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className={`inline-flex ${
              isCompact ? "min-h-11 sm:w-auto" : "min-h-12 w-full"
            } items-center justify-center gap-2 rounded-[3px] border border-[var(--train-ink)] bg-[var(--train-ink)] px-5 text-sm font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] disabled:opacity-60`}
          >
            <span>{submitting ? "Opening station..." : submitLabel}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>

      {!isCompact && popularStations.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3.5 text-xs">
          <span className="text-[var(--text-muted)]">Busiest:</span>
          {popularStations.slice(0, 6).map((st) => (
            <Link
              key={st.code}
              href={`/station/${encodeURIComponent(st.code)}`}
              className="inline-flex min-h-9 max-w-full items-center truncate rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:min-h-7"
            >
              {st.name}
              {st.crs ? ` (${st.crs})` : ""}
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function CollapsibleJourneyFinder({
  initialFrom = null,
  initialTo = null,
  initialDate = "",
  initialDelayRepayOnly = false,
  heading = "Journey Lookup",
  subtitle,
}: {
  initialFrom?: StationOption | null;
  initialTo?: StationOption | null;
  initialDate?: string;
  initialDelayRepayOnly?: boolean;
  heading?: string;
  subtitle?: string;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)]">
            <Route className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
              {initialFrom?.name ?? "Departure"} → {initialTo?.name ?? "Arrival"}
            </p>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              {initialDate ? initialDate : "Recent services"}
              {initialDelayRepayOnly ? " · Delay Repay only" : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
        >
          <span>{expanded ? "Hide" : "Change"}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className={expanded ? "block" : "hidden md:block"}>
        <JourneyFinderForm
          variant="compact"
          heading={heading}
          subtitle={subtitle}
          initialFrom={initialFrom}
          initialTo={initialTo}
          initialDate={initialDate}
          initialDelayRepayOnly={initialDelayRepayOnly}
        />
      </div>
    </div>
  );
}

export function HomeFinderHero({
  popularJourneys,
  popularStations,
}: {
  popularJourneys: HomePopularJourney[];
  popularStations: StationOption[];
}) {
  const [mobileTab, setMobileTab] = useState<"journey" | "station">("journey");

  return (
    <search
      aria-label="Find UK train journeys and stations"
      className="space-y-3 lg:space-y-0"
    >
      <div
        role="group"
        aria-label="Search mode"
        className="grid grid-cols-2 gap-1 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 lg:hidden"
      >
        <button
          type="button"
          aria-pressed={mobileTab === "journey"}
          onClick={() => setMobileTab("journey")}
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[2px] px-3 text-xs font-semibold transition-colors ${
            mobileTab === "journey"
              ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          <Route className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Check a Journey</span>
        </button>
        <button
          type="button"
          aria-pressed={mobileTab === "station"}
          onClick={() => setMobileTab("station")}
          className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[2px] px-3 text-xs font-semibold transition-colors ${
            mobileTab === "station"
              ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Check a Station</span>
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div
          className={
            mobileTab === "journey" ? "block lg:col-span-7" : "hidden lg:col-span-7 lg:block"
          }
        >
          <JourneyFinderForm
            popularJourneys={popularJourneys}
            popularStations={popularStations}
          />
        </div>
        <div
          className={
            mobileTab === "station" ? "block lg:col-span-5" : "hidden lg:col-span-5 lg:block"
          }
        >
          <StationQuickJumpForm popularStations={popularStations} />
        </div>
      </div>
    </search>
  );
}
