"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  MapPin,
  Route,
} from "lucide-react";
import { StationCombobox, type StationOption } from "./StationCombobox";

export interface HomePopularJourney {
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
}

function getLondonDateString(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(target);
}

async function resolveFirstStationMatch(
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
  heading = "Check a Journey & Delay Repay",
  subtitle = "Compare direct services, arrival delays, and Delay Repay eligibility between any two stations.",
  submitLabel = "Check journey & Delay Repay",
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
    const rawFrom = fromQuery.trim();
    const rawTo = toQuery.trim();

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

      router.push(`/journey?${params.toString()}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
        isCompact ? "p-5" : "p-5 sm:p-6"
      }`}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#003875]/10 text-[#003875] dark:bg-[#60A5FA]/15 dark:text-[#60A5FA]">
                <Route className="h-4 w-4" aria-hidden="true" />
              </span>
              <h2
                id={headingId}
                className="text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg"
              >
                {heading}
              </h2>
            </div>
            {subtitle ? (
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <form
          action="/journey"
          method="GET"
          aria-labelledby={headingId}
          noValidate
          onSubmit={handleSubmit}
          className="space-y-4"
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
                } w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:hover:border-[#60A5FA]/40 dark:focus-visible:outline-[#60A5FA]`}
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
              popularStations={popularStations}
              error={toError}
              enterKeyHint="go"
              inputRef={toRef}
              required
              compact={isCompact}
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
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
                    className="min-h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-9 pr-3 text-base sm:text-xs text-[var(--text-primary)] focus:border-[#003875] focus:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => setDate(getLondonDateString(0))}
                  className="min-h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:hover:border-[#60A5FA]/40 dark:focus-visible:outline-[#60A5FA]"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDate(getLondonDateString(-1))}
                  className="min-h-9 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:hover:border-[#60A5FA]/40 dark:focus-visible:outline-[#60A5FA]"
                >
                  Yesterday
                </button>
                {date ? (
                  <button
                    type="button"
                    onClick={() => setDate("")}
                    className="min-h-9 rounded-full px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
                  >
                    Any recent
                  </button>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2 pb-1.5">
              <input
                id={drId}
                type="checkbox"
                name="dr"
                value="1"
                checked={drOnly}
                onChange={(e) => setDrOnly(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[#003875] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:accent-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
              />
              <label
                htmlFor={drId}
                className="cursor-pointer text-xs font-medium text-[var(--text-primary)]"
              >
                Delay Repay eligible only
              </label>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#003875] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] disabled:opacity-60 dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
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
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] dark:hover:border-[#60A5FA]/40"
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
  heading = "Check a Station",
  subtitle = "Inspect daily calling trains, average delays, cancellations, and live departures at any GB station.",
  submitLabel = "View station performance",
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
        router.push(`/station/${encodeURIComponent(station.code)}`);
        return;
      }

      const resolved = await resolveFirstStationMatch(raw);
      if (resolved) {
        router.push(`/station/${encodeURIComponent(resolved.code)}`);
      } else {
        router.push(`/stations?q=${encodeURIComponent(raw)}`);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
        isCompact ? "p-5" : "p-5 sm:p-6"
      }`}
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#003875]/10 text-[#003875] dark:bg-[#60A5FA]/15 dark:text-[#60A5FA]">
              <MapPin className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id={headingId}
              className="text-base font-semibold tracking-tight text-[var(--text-primary)] sm:text-lg"
            >
              {heading}
            </h2>
          </div>
          {subtitle ? (
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {subtitle}
            </p>
          ) : null}
        </div>

        <form
          action="/stations"
          method="GET"
          aria-labelledby={headingId}
          noValidate
          onSubmit={handleSubmit}
          className={
            isCompact
              ? "flex flex-col gap-3 sm:flex-row sm:items-end"
              : "space-y-4"
          }
        >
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
            } items-center justify-center gap-2 rounded-xl border border-[#003875]/25 bg-[#003875]/8 px-5 text-sm font-semibold text-[#003875] transition-colors hover:bg-[#003875] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] disabled:opacity-60 dark:border-[#60A5FA]/30 dark:bg-[#60A5FA]/12 dark:text-[#60A5FA] dark:hover:bg-[#60A5FA] dark:hover:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]`}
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
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] transition-colors hover:border-[#003875]/40 hover:text-[var(--text-primary)] dark:hover:border-[#60A5FA]/40"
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

export function HomeFinderHero({
  popularJourneys,
  popularStations,
}: {
  popularJourneys: HomePopularJourney[];
  popularStations: StationOption[];
}) {
  return (
    <search
      aria-label="Find UK train journeys and stations"
      className="grid gap-5 lg:grid-cols-12"
    >
      <div className="lg:col-span-7">
        <JourneyFinderForm
          popularJourneys={popularJourneys}
          popularStations={popularStations}
        />
      </div>
      <div className="lg:col-span-5">
        <StationQuickJumpForm popularStations={popularStations} />
      </div>
    </search>
  );
}
