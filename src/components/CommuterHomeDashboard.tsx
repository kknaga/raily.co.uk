"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import type { LiveTripSnapshot } from "@/lib/queries/live-trips";
import {
  buildCorridorSlug,
  readSavedRailItems,
  readSavedTrips,
  readVisitedRailItems,
  SAVED_CHANGE_EVENT,
  savedItemKey,
  savedTripKey,
  serializeTripsCookie,
  type SavedRailItem,
  type SavedTrip,
  type SavedTripSpec,
} from "@/lib/saved-rail";
import { resolveFirstStationMatch } from "./HomeFinderHero";
import { LiveTripCard } from "./LiveTrainView";
import { startNavigationProgress } from "./NavigationProgress";
import { RailyLogo } from "./RailyLogo";
import { StationCombobox, type StationOption } from "./StationCombobox";
import { useLiveStream } from "./useLiveStream";

const QUICK_CORRIDORS = [
  {
    slug: "southall-to-london-liverpool-street",
    label: "Southall → London Liverpool Street",
  },
  {
    slug: "london-bridge-to-london-charing-cross",
    label: "London Bridge → London Charing Cross",
  },
  {
    slug: "london-paddington-to-london-liverpool-street",
    label: "London Paddington → London Liverpool Street",
  },
  {
    slug: "east-croydon-to-london-bridge",
    label: "East Croydon → London Bridge",
  },
];

function deriveRecentStations(
  trips: SavedTrip[],
  legacy: SavedRailItem[],
): StationOption[] {
  const seen = new Set<string>();
  const out: StationOption[] = [];
  const push = (code: string, name: string) => {
    const key = code.trim().toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({
      code: key,
      name,
      crs: key.length === 3 ? key : null,
    });
  };
  for (const t of trips) {
    push(t.fromCode, t.fromName);
    push(t.toCode, t.toName);
  }
  for (const item of legacy) {
    if (item.kind === "journey") {
      push(item.fromCode, item.fromName);
      push(item.toCode, item.toName);
    } else {
      push(item.code, item.name);
    }
  }
  for (const v of readVisitedRailItems()) {
    if (v.item.kind === "journey") {
      push(v.item.fromCode, v.item.fromName);
      push(v.item.toCode, v.item.toName);
    } else {
      push(v.item.code, v.item.name);
    }
  }
  return out.slice(0, 6);
}

function shouldStreamLiveTrips(
  trips: ReadonlyArray<LiveTripSnapshot>,
  refMs: number,
): boolean {
  if (trips.length === 0) return false;
  for (const t of trips) {
    if (t.status === "live" || t.status === "running") return true;
    if (t.status === "scheduled") {
      const depIso = t.actualDeparture ?? t.scheduledDeparture;
      if (!depIso) return true;
      const depMs = Date.parse(depIso);
      if (Number.isFinite(depMs) && depMs - refMs <= 90 * 60_000) {
        return true;
      }
    }
  }
  return false;
}

function sortSavedTrips(
  trips: ReadonlyArray<LiveTripSnapshot>,
): LiveTripSnapshot[] {
  const rank = (s: LiveTripSnapshot["status"]) => {
    if (s === "live") return 0;
    if (s === "running") return 1;
    if (s === "scheduled") return 2;
    if (s === "cancelled") return 3;
    if (s === "completed") return 4;
    return 5;
  };
  return [...trips].sort((a, b) => {
    const ra = rank(a.status);
    const rb = rank(b.status);
    if (ra !== rb) return ra - rb;
    return a.depTimeHm.localeCompare(b.depTimeHm);
  });
}

function subscribeSavedStore(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SAVED_CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SAVED_CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

let cachedClientSnapshotRaw = "";
let cachedClientSnapshot: {
  mounted: boolean;
  trips: SavedTrip[];
  legacy: SavedRailItem[];
  recent: StationOption[];
} = {
  mounted: false,
  trips: [],
  legacy: [],
  recent: [],
};

const SERVER_SNAPSHOT = cachedClientSnapshot;

function getClientSavedSnapshot() {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  const trips = readSavedTrips();
  const legacy = readSavedRailItems();
  const rawKey = `${JSON.stringify(trips)}|${JSON.stringify(legacy)}`;
  if (rawKey !== cachedClientSnapshotRaw || !cachedClientSnapshot.mounted) {
    cachedClientSnapshotRaw = rawKey;
    cachedClientSnapshot = {
      mounted: true,
      trips,
      legacy,
      recent: deriveRecentStations(trips, legacy),
    };
  }
  return cachedClientSnapshot;
}

function getServerSavedSnapshot() {
  return SERVER_SNAPSHOT;
}

export function CommuterHomeDashboard({
  initialSpecs,
  initialTrips,
  initialHash,
}: {
  initialSpecs: SavedTripSpec[];
  initialTrips: LiveTripSnapshot[];
  initialHash: string;
}) {
  const router = useRouter();
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);

  const [fromStation, setFromStation] = useState<StationOption | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toStation, setToStation] = useState<StationOption | null>(null);
  const [toQuery, setToQuery] = useState("");
  const [fromError, setFromError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [mountTimeMs] = useState(() => Date.now());

  useEffect(() => {
    fromInputRef.current?.focus({ preventScroll: true });
  }, []);

  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedSnapshot,
    getServerSavedSnapshot,
  );
  const { mounted, trips: savedTrips, legacy: legacySaved, recent: recentStations } = store;

  const [fetchedBundle, setFetchedBundle] = useState<{
    key: string;
    trips: LiveTripSnapshot[];
    hash: string;
  } | null>(null);

  const activeSpecs: SavedTripSpec[] = useMemo(() => {
    if (!mounted) return initialSpecs;
    return savedTrips.map((t) => ({
      uid: t.uid,
      fromCode: t.fromCode,
      toCode: t.toCode,
      depTimeHm: t.depTimeHm,
    }));
  }, [initialSpecs, mounted, savedTrips]);

  const serializedTrips = useMemo(
    () => serializeTripsCookie(activeSpecs),
    [activeSpecs],
  );
  const initialSerialized = useMemo(
    () => serializeTripsCookie(initialSpecs),
    [initialSpecs],
  );

  // If client localStorage differs from SSR cookie, hydrate cleanly via async callback
  useEffect(() => {
    if (!mounted || !serializedTrips) return;
    if (serializedTrips === initialSerialized && initialTrips.length > 0) return;
    const ac = new AbortController();
    fetch(`/api/live/trips?trips=${encodeURIComponent(serializedTrips)}`, {
      signal: ac.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { trips?: LiveTripSnapshot[]; hash?: string } | null) => {
        if (!json || ac.signal.aborted) return;
        setFetchedBundle({
          key: serializedTrips,
          trips: json.trips ?? [],
          hash: json.hash ?? "empty",
        });
      })
      .catch(() => {
        // Keep current state on network hiccup
      });
    return () => ac.abort();
  }, [initialSerialized, initialTrips.length, mounted, serializedTrips]);

  const hydratedTrips = useMemo(() => {
    if (!serializedTrips) return [];
    if (fetchedBundle && fetchedBundle.key === serializedTrips) {
      return fetchedBundle.trips;
    }
    if (serializedTrips === initialSerialized) {
      return initialTrips;
    }
    return [];
  }, [fetchedBundle, initialSerialized, initialTrips, serializedTrips]);

  const hydratedHash = useMemo(() => {
    if (!serializedTrips) return "empty";
    if (fetchedBundle && fetchedBundle.key === serializedTrips) {
      return fetchedBundle.hash;
    }
    if (serializedTrips === initialSerialized) {
      return initialHash;
    }
    return "empty";
  }, [fetchedBundle, initialHash, initialSerialized, serializedTrips]);

  const streamInitialData = useMemo(
    () => ({ trips: hydratedTrips, hash: hydratedHash }),
    [hydratedHash, hydratedTrips],
  );
  const shouldStream = useMemo(
    () =>
      Boolean(serializedTrips) &&
      shouldStreamLiveTrips(hydratedTrips, mountTimeMs),
    [hydratedTrips, mountTimeMs, serializedTrips],
  );

  const {
    data: livePayload,
    connected,
    paused,
    nowMs,
  } = useLiveStream<{ trips: LiveTripSnapshot[]; hash: string }>({
    url: serializedTrips
      ? `/api/live/stream?trips=${encodeURIComponent(serializedTrips)}`
      : null,
    initialData: streamInitialData,
    initialHash: hydratedHash,
    enabled: shouldStream,
    containerRef: listRef,
  });

  const displayedTrips = useMemo(() => {
    const raw = livePayload.trips ?? hydratedTrips;
    if (mounted && savedTrips.length > 0) {
      const allowedKeys = new Set(savedTrips.map((t) => savedTripKey(t)));
      return sortSavedTrips(raw.filter((r) => allowedKeys.has(r.tripKey)));
    }
    return sortSavedTrips(raw);
  }, [hydratedTrips, livePayload.trips, mounted, savedTrips]);

  function handleSwapInputs() {
    const prevFrom = fromStation;
    const prevQuery = fromQuery;
    setFromStation(toStation);
    setFromQuery(toQuery);
    setToStation(prevFrom);
    setToQuery(prevQuery);
    setFromError(null);
  }

  async function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const rawFrom = fromQuery.trim();
    const rawTo = toQuery.trim();

    if (!rawFrom) {
      setFromError("Select a departure station");
      fromInputRef.current?.focus();
      return;
    }

    setFromError(null);
    setSearching(true);
    const resetTimer = window.setTimeout(() => setSearching(false), 6000);
    try {
      const rFrom =
        fromStation && fromStation.name === rawFrom
          ? fromStation
          : await resolveFirstStationMatch(rawFrom);
      const fromCode = rFrom?.code ?? rawFrom;
      const fromName = rFrom?.name ?? rawFrom;

      if (!rawTo) {
        const href = `/station/${encodeURIComponent(fromCode)}`;
        startNavigationProgress(href);
        router.push(href);
        return;
      }

      const rTo =
        toStation && toStation.name === rawTo
          ? toStation
          : await resolveFirstStationMatch(rawTo);
      const toCode = rTo?.code ?? rawTo;
      const toName = rTo?.name ?? rawTo;

      if (fromCode.toUpperCase() === toCode.toUpperCase()) {
        const href = `/station/${encodeURIComponent(fromCode)}`;
        startNavigationProgress(href);
        router.push(href);
        return;
      }

      const slug = buildCorridorSlug(fromName, toName);
      const href = `/crowding/${encodeURIComponent(slug)}`;
      startNavigationProgress(href);
      router.push(href);
    } catch {
      window.clearTimeout(resetTimer);
      setSearching(false);
    }
  }

  const hasTrips = displayedTrips.length > 0 || activeSpecs.length > 0;

  return (
    <div className="space-y-10">
      {/* Centered Logo + Search always on top */}
      <section
        aria-label="Find train crowding"
        className={hasTrips ? "space-y-6 pt-2 sm:pt-4" : "space-y-8 pt-10 sm:pt-16"}
      >
        <div className="flex flex-col items-center space-y-2 text-center">
          <RailyLogo variant="full" size="lg" />
          <h1 className="font-sans text-sm font-normal text-[var(--text-muted)] sm:text-base">
            Live UK train &amp; carriage crowding
          </h1>
        </div>

        <form onSubmit={handleSearchSubmit} noValidate className="space-y-2">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_48px_minmax(0,1fr)_auto] sm:items-end">
            <div className="sm:order-1">
              <StationCombobox
                name="from"
                label="From"
                placeholder="Departure station"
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
                popularStations={recentStations}
                recentLabel="Recent stations"
                error={fromError}
                hideErrorInline
                enterKeyHint="next"
                inputRef={fromInputRef}
                required
                autoFocus
                heightClass="h-12"
              />
            </div>

            <div className="hidden sm:order-2 sm:block">
              <button
                type="button"
                onClick={handleSwapInputs}
                aria-label="Swap stations"
                title="Swap"
                className="inline-flex h-12 w-12 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="sm:order-3">
              <StationCombobox
                name="to"
                label="To (optional)"
                placeholder="Destination station"
                value={toStation}
                query={toQuery}
                onQueryChange={setToQuery}
                onSelect={setToStation}
                popularStations={recentStations}
                recentLabel="Recent stations"
                enterKeyHint="go"
                inputRef={toInputRef}
                heightClass="h-12"
              />
            </div>

            <div className="flex items-center gap-2.5 sm:order-4">
              <button
                type="button"
                onClick={handleSwapInputs}
                aria-label="Swap stations"
                title="Swap"
                className="inline-flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:hidden"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="submit"
                disabled={searching}
                className="inline-flex h-12 flex-1 cursor-pointer items-center justify-center rounded-[3px] bg-[var(--train-ink)] px-6 text-sm font-medium text-[var(--bg-page)] transition-opacity hover:opacity-85 disabled:opacity-55 sm:flex-none"
              >
                {searching ? "Checking…" : "Check"}
              </button>
            </div>
          </div>

          {fromError ? (
            <p
              role="alert"
              className="text-xs font-medium text-[var(--signal-crimson)]"
            >
              {fromError}
            </p>
          ) : null}
        </form>
      </section>

      {/* Live Saved Trips Board (strictly live-only, exact departures) */}
      {displayedTrips.length > 0 ? (
        <section
          ref={listRef}
          aria-label="Your saved trips"
          className="space-y-1 border-t border-[var(--border-subtle)] pt-6"
        >
          <div className="flex items-center justify-between gap-3 pb-2">
            <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
              Your trips
            </h2>
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
              {connected ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--live-ink)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                    aria-hidden="true"
                  />
                  Live updates on
                </span>
              ) : paused ? (
                <span>Paused</span>
              ) : (
                <span>Live only when active</span>
              )}
            </div>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
            {displayedTrips.map((trip) => (
              <LiveTripCard key={trip.tripKey} trip={trip} nowMs={nowMs} />
            ))}
          </div>
        </section>
      ) : (
        <section
          aria-label="Get started"
          className="space-y-5 border-t border-[var(--border-subtle)] pt-6"
        >
          <p className="text-sm text-[var(--text-muted)]">
            Search a journey to save exact departures (such as your 08:15 and
            08:23) here for live carriage crowding and real-time train tracking.
          </p>

          {legacySaved.length > 0 ? (
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Your saved routes &amp; stations
              </p>
              <div className="flex flex-wrap gap-2">
                {legacySaved.map((item) => {
                  const href =
                    item.kind === "journey"
                      ? `/crowding/${buildCorridorSlug(item.fromName, item.toName)}`
                      : `/station/${encodeURIComponent(item.code)}`;
                  const label =
                    item.kind === "journey"
                      ? `${item.fromName} → ${item.toName}`
                      : item.name;
                  return (
                    <Link
                      key={savedItemKey(item)}
                      href={href}
                      className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                    >
                      {label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              Popular live corridors
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_CORRIDORS.map((c) => (
                <Link
                  key={c.slug}
                  href={`/crowding/${c.slug}`}
                  className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
