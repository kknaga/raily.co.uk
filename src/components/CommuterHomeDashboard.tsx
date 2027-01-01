"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Pin, Plus, Star, X } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import {
  computeCorridorComparisonCues,
  formatAdjacentServiceCue,
  getPairedDestinationStations,
  inferEveningReturnPref,
  parseCorridorQueryPair,
} from "@/lib/commuter-cues";
import type { HomeLivePreviewTrain } from "@/lib/queries/crowding";
import type {
  CorridorLiveTripsResult,
  LiveTripSnapshot,
} from "@/lib/queries/live-trips";
import {
  ALL_UK_CITY_ID,
  getSiteCityById,
  readSiteCityId,
  subscribeSiteCity,
} from "@/lib/rail/city-catalog";
import { getTodayUkDateStr } from "@/lib/rail/operators";
import {
  buildCorridorSlug,
  filterTripsForCorridor,
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  rankHomeCorridors,
  rankHomeLines,
  removeVisitedRailItem,
  resolveSelectedCorridorPrefForSlot,
  resolveSelectedHomeCorridor,
  saveAndSetDefaultJourney,
  savedItemKey,
  savedTripKey,
  serializeTripsCookie,
  subscribeSavedStore,
  syncHomeCookies,
  writeSelectedHomeCorridorForSlot,
  type HomeCorridorEntry,
  type SavedRailItem,
  type SavedTrip,
  type SavedTripSpec,
  type VisitedRailEntry,
} from "@/lib/saved-rail";
import { getTripAnchorId } from "@/lib/live-trip-display";
import { TrainSilhouette } from "./CarriageStrip";
import { resolveFirstStationMatch } from "./HomeFinderHero";
import { LiveStickyBar, useTripListScrollAnchor } from "./LiveStickyBar";
import { LiveTripCard } from "./LiveTrainView";
import { startNavigationProgress } from "./NavigationProgress";
import { OperatorLogo } from "./OperatorLogo";
import { TripListSkeleton } from "./PageSkeletons";
import { PinButton } from "./PinButton";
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
    slug: "london-paddington-to-reading",
    label: "London Paddington → Reading",
  },
  {
    slug: "east-croydon-to-london-bridge",
    label: "East Croydon → London Bridge",
  },
  {
    slug: "london-euston-to-manchester-piccadilly",
    label: "London Euston → Manchester Piccadilly",
  },
  {
    slug: "london-waterloo-to-clapham-junction",
    label: "London Waterloo → Clapham Junction",
  },
];

function deriveRecentStations(
  trips: SavedTrip[],
  legacy: SavedRailItem[],
  visited: VisitedRailEntry[],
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
  for (const v of visited) {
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

const HOME_SHOW_ALL_STORAGE_KEY = "raily:home:show-all-corridor:v1";
const HOME_SHOW_ALL_EVENT = "raily:home-show-all-change";
const IDLE_RESUME_REFRESH_MS = 15 * 60_000;
const IDLE_RESUME_COOLDOWN_MS = 30_000;

function readExpandedCorridorKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(HOME_SHOW_ALL_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeExpandedCorridorKey(corridorKey: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (corridorKey) {
      window.sessionStorage.setItem(HOME_SHOW_ALL_STORAGE_KEY, corridorKey);
    } else {
      window.sessionStorage.removeItem(HOME_SHOW_ALL_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(HOME_SHOW_ALL_EVENT));
  } catch {
    // Ignore restricted sessionStorage
  }
}

function subscribeExpandedCorridor(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(HOME_SHOW_ALL_EVENT, cb);
  return () => window.removeEventListener(HOME_SHOW_ALL_EVENT, cb);
}

interface HomeCorridorOption {
  key: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
}

export function CommuterHomeDashboard({
  initialSpecs,
  initialTrips,
  initialHash,
  initialCorridor,
  initialCorridors = [],
  initialSelectedCorridorKey = null,
  initialSelectedCorridorReversed = false,
  initialAutoReversed = false,
  initialNowMs,
  initialCityId = ALL_UK_CITY_ID,
  initialPreviewTrains = [],
}: {
  initialSpecs: SavedTripSpec[];
  initialTrips: LiveTripSnapshot[];
  initialHash: string;
  initialCorridor: CorridorLiveTripsResult | null;
  initialCorridors?: HomeCorridorEntry[];
  initialSelectedCorridorKey?: string | null;
  initialSelectedCorridorReversed?: boolean;
  initialAutoReversed?: boolean;
  initialNowMs?: number;
  initialCityId?: string;
  initialPreviewTrains?: HomeLivePreviewTrain[];
}) {
  const router = useRouter();
  const activeCityId = useSyncExternalStore(
    subscribeSiteCity,
    readSiteCityId,
    () => initialCityId,
  );
  const activeCity = getSiteCityById(activeCityId);
  const emptyHeadingId = useId();
  const addRoutePanelId = useId();
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const addRouteTriggerRef = useRef<HTMLButtonElement>(null);
  const addFromInputRef = useRef<HTMLInputElement>(null);
  const addToInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const boardTripsRef = useRef<HTMLDivElement>(null);

  const [fromStation, setFromStation] = useState<StationOption | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toStation, setToStation] = useState<StationOption | null>(null);
  const [toQuery, setToQuery] = useState("");
  const [fromError, setFromError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [showAddRoute, setShowAddRoute] = useState(false);
  const [addFromStation, setAddFromStation] = useState<StationOption | null>(
    null,
  );
  const [addFromQuery, setAddFromQuery] = useState("");
  const [addToStation, setAddToStation] = useState<StationOption | null>(null);
  const [addToQuery, setAddToQuery] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [addFieldError, setAddFieldError] = useState<"from" | "to" | null>(
    null,
  );
  const [addingRoute, setAddingRoute] = useState(false);
  const [mountTimeMs] = useState(() => initialNowMs ?? Date.now());
  const [clockNowMs, setClockNowMs] = useState(() => initialNowMs ?? Date.now());
  const [corridorFetchRetryTick, setCorridorFetchRetryTick] = useState(0);
  const [localExpandedKey, setLocalExpandedKey] = useState<string | null>(null);
  const lastIdleResumeAtRef = useRef(0);

  const storedExpandedKey = useSyncExternalStore(
    subscribeExpandedCorridor,
    readExpandedCorridorKey,
    () => null,
  );

  useEffect(() => {
    // Backfill raily_frecency / raily_corridor_slots cookies for returning visitors
    syncHomeCookies();
  }, []);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") {
        setClockNowMs(Date.now());
      }
    };
    const timer = window.setInterval(tick, 60_000);
    const onResumeClock = () => {
      if (document.visibilityState === "visible") {
        setClockNowMs(Date.now());
      }
    };
    document.addEventListener("visibilitychange", onResumeClock);
    window.addEventListener("pageshow", onResumeClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onResumeClock);
      window.removeEventListener("pageshow", onResumeClock);
    };
  }, []);

  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const {
    mounted,
    trips: savedTrips,
    saved: savedItems,
    visited: visitedItems,
    selectedCorridorKey: storedSelectedCorridorKey,
    selectedCorridorSlots: storedSelectedCorridorSlots,
  } = store;
  const effectiveSelectedPref = useMemo(() => {
    if (!mounted) {
      return initialSelectedCorridorKey
        ? {
            key: initialSelectedCorridorKey,
            reversed: initialSelectedCorridorReversed,
          }
        : null;
    }
    return resolveSelectedCorridorPrefForSlot(
      storedSelectedCorridorSlots,
      storedSelectedCorridorKey,
      mountTimeMs,
    );
  }, [
    initialSelectedCorridorKey,
    initialSelectedCorridorReversed,
    mountTimeMs,
    mounted,
    storedSelectedCorridorKey,
    storedSelectedCorridorSlots,
  ]);
  const effectiveSelectedCorridorKey = effectiveSelectedPref?.key ?? null;

  const recentStations = useMemo(
    () => deriveRecentStations(savedTrips, savedItems, visitedItems),
    [savedItems, savedTrips, visitedItems],
  );

  const recentStationsEmptyState = useMemo(
    () =>
      rankHomeLines(savedItems, visitedItems, 6, mountTimeMs).filter(
        (entry) => entry.item.kind === "station",
      ),
    [mountTimeMs, savedItems, visitedItems],
  );

  const comboboxStations = useMemo<StationOption[]>(() => {
    if (!activeCity) return recentStations;
    const cityOpts: StationOption[] = activeCity.primaryStations.map((s) => ({
      code: s.code,
      name: s.name,
      crs: s.code.length === 3 ? s.code : null,
    }));
    const seen = new Set(recentStations.map((s) => s.code.toUpperCase()));
    const merged = [...recentStations];
    for (const st of cityOpts) {
      if (!seen.has(st.code.toUpperCase())) {
        seen.add(st.code.toUpperCase());
        merged.push(st);
      }
    }
    return merged.slice(0, 6);
  }, [activeCity, recentStations]);

  const comboboxLabel =
    recentStations.length > 0
      ? "Recent stations"
      : activeCity
        ? `${activeCity.label} stations`
        : "Recent stations";

  const pairedTo = useMemo(
    () =>
      getPairedDestinationStations({
        fromCode: fromStation?.code ?? null,
        fromName: fromStation?.name ?? null,
        savedTrips,
        savedItems,
        visited: visitedItems,
        fallbackStations: comboboxStations,
        defaultLabel: comboboxLabel,
      }),
    [comboboxLabel, comboboxStations, fromStation, savedItems, savedTrips, visitedItems],
  );

  const addPairedTo = useMemo(
    () =>
      getPairedDestinationStations({
        fromCode: addFromStation?.code ?? null,
        fromName: addFromStation?.name ?? null,
        savedTrips,
        savedItems,
        visited: visitedItems,
        fallbackStations: comboboxStations,
        defaultLabel: comboboxLabel,
      }),
    [addFromStation, comboboxLabel, comboboxStations, savedItems, savedTrips, visitedItems],
  );

  const [fetchedBundle, setFetchedBundle] = useState<{
    key: string;
    trips: LiveTripSnapshot[];
    hash: string;
  } | null>(null);
  const [knownTripsByKey, setKnownTripsByKey] = useState<
    Record<string, LiveTripSnapshot>
  >(() => {
    const init: Record<string, LiveTripSnapshot> = {};
    for (const t of initialTrips) {
      init[t.tripKey] = t;
    }
    return init;
  });
  const [fetchedCorridor, setFetchedCorridor] = useState<{
    key: string;
    data: CorridorLiveTripsResult;
  } | null>(null);
  const [failedCorridorKey, setFailedCorridorKey] = useState<string | null>(
    null,
  );

  const homeCorridors = useMemo<HomeCorridorEntry[]>(() => {
    if (mounted) {
      return rankHomeCorridors({
        saved: savedItems,
        savedTrips,
        visited: visitedItems,
        maxCorridors: 6,
        nowMs: mountTimeMs,
      });
    }
    if (initialCorridors.length > 0) {
      return initialCorridors;
    }
    if (initialCorridor) {
      const fc = initialCorridor.from.code.trim().toUpperCase();
      const tc = initialCorridor.to.code.trim().toUpperCase();
      return [
        {
          key: `${fc}:${tc}`,
          fromCode: fc,
          fromName: initialCorridor.from.name,
          toCode: tc,
          toName: initialCorridor.to.name,
          source: "frecency",
          isSaved: false,
          isDefault: false,
          pinnedServiceCount: 0,
          visits: 1,
          frecencyScore: 1,
          lastVisitedAt: mountTimeMs,
        },
      ];
    }
    return [];
  }, [
    initialCorridor,
    initialCorridors,
    mountTimeMs,
    mounted,
    savedItems,
    savedTrips,
    visitedItems,
  ]);

  const baseCorridor = useMemo(
    () =>
      resolveSelectedHomeCorridor(homeCorridors, effectiveSelectedCorridorKey),
    [effectiveSelectedCorridorKey, homeCorridors],
  );

  const explicitReversed = Boolean(
    effectiveSelectedPref?.reversed &&
      baseCorridor &&
      baseCorridor.key.toUpperCase() ===
        effectiveSelectedPref.key.toUpperCase(),
  );
  const autoReversed = useMemo(() => {
    if (explicitReversed) return false;
    if (!mounted) return initialAutoReversed;
    return inferEveningReturnPref({
      slots: storedSelectedCorridorSlots,
      baseCorridor,
      visited: visitedItems,
      nowMs: mountTimeMs,
    }).autoReversed;
  }, [
    baseCorridor,
    explicitReversed,
    initialAutoReversed,
    mountTimeMs,
    mounted,
    storedSelectedCorridorSlots,
    visitedItems,
  ]);
  const reversed = explicitReversed || autoReversed;

  const activeCorridorTarget = useMemo<HomeCorridorOption | null>(() => {
    if (!baseCorridor) return null;
    if (!reversed) return baseCorridor;
    return {
      key: `${baseCorridor.toCode}:${baseCorridor.fromCode}`,
      fromCode: baseCorridor.toCode,
      fromName: baseCorridor.toName,
      toCode: baseCorridor.fromCode,
      toName: baseCorridor.fromName,
    };
  }, [baseCorridor, reversed]);

  const activeCorridorKey = activeCorridorTarget?.key ?? null;
  const showAllCorridor = Boolean(
    activeCorridorKey &&
      (storedExpandedKey === activeCorridorKey ||
        localExpandedKey === activeCorridorKey),
  );
  const setShowAllForActive = useCallback(
    (expanded: boolean) => {
      const next = expanded ? activeCorridorKey : null;
      setLocalExpandedKey(next);
      writeExpandedCorridorKey(next);
    },
    [activeCorridorKey],
  );
  const initialCorridorKey = initialCorridor
    ? `${initialCorridor.from.code.toUpperCase()}:${initialCorridor.to.code.toUpperCase()}`
    : null;

  const hydratedCorridor = useMemo(() => {
    if (!activeCorridorKey) return null;
    if (fetchedCorridor && fetchedCorridor.key === activeCorridorKey) {
      return fetchedCorridor.data;
    }
    if (initialCorridor && initialCorridorKey === activeCorridorKey) {
      return initialCorridor;
    }
    return null;
  }, [activeCorridorKey, fetchedCorridor, initialCorridor, initialCorridorKey]);

  useEffect(() => {
    if (!mounted || !activeCorridorTarget || !activeCorridorKey) return;
    if (hydratedCorridor) return;
    const ac = new AbortController();
    const sp = new URLSearchParams({
      from: activeCorridorTarget.fromCode,
      to: activeCorridorTarget.toCode,
      limit: "6",
    });
    fetch(`/api/live/corridor?${sp.toString()}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: CorridorLiveTripsResult | null) => {
        if (ac.signal.aborted) return;
        if (json) {
          setFailedCorridorKey((prev) =>
            prev === activeCorridorKey ? null : prev,
          );
          setFetchedCorridor({ key: activeCorridorKey, data: json });
        } else {
          setFailedCorridorKey(activeCorridorKey);
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          setFailedCorridorKey(activeCorridorKey);
        }
      });
    return () => ac.abort();
  }, [
    activeCorridorKey,
    activeCorridorTarget,
    corridorFetchRetryTick,
    hydratedCorridor,
    mounted,
  ]);

  const corridorLoading = Boolean(
    activeCorridorKey &&
      !hydratedCorridor &&
      failedCorridorKey !== activeCorridorKey,
  );

  const corridorStreamEnabled = Boolean(
    activeCorridorKey &&
      hydratedCorridor &&
      hydratedCorridor.date === hydratedCorridor.todayUk &&
      hydratedCorridor.trips.some(
        (t) =>
          t.status === "live" ||
          t.status === "running" ||
          t.status === "scheduled",
      ),
  );

  const corridorStreamInitial = useMemo(
    () => ({
      corridor: hydratedCorridor,
      hash: hydratedCorridor?.hash ?? "empty",
    }),
    [hydratedCorridor],
  );

  const {
    data: liveCorridorPayload,
    connected: corridorConnected,
    polling: corridorPolling,
    paused: corridorPaused,
    refreshing: corridorRefreshing,
    nowMs: corridorNowMs,
    lastCheckedAtMs: corridorCheckedAtMs,
    lastUpdatedAtMs: corridorUpdatedAtMs,
    refresh: refreshCorridor,
  } = useLiveStream<{
    corridor: CorridorLiveTripsResult | null;
    hash: string;
  }>({
    url: activeCorridorKey
      ? `/api/live/stream?corridor=${encodeURIComponent(activeCorridorKey)}`
      : null,
    initialData: corridorStreamInitial,
    initialHash: hydratedCorridor?.hash ?? "empty",
    enabled: corridorStreamEnabled,
    initialNowMs: mountTimeMs,
    containerRef: listRef,
  });

  const activeCorridor = useMemo(() => {
    const streamed = liveCorridorPayload.corridor;
    if (
      streamed &&
      `${streamed.from.code.toUpperCase()}:${streamed.to.code.toUpperCase()}` ===
        activeCorridorKey
    ) {
      return streamed;
    }
    return hydratedCorridor;
  }, [activeCorridorKey, hydratedCorridor, liveCorridorPayload.corridor]);

  const corridorTrips = useMemo(
    () => activeCorridor?.trips ?? [],
    [activeCorridor],
  );
  const allCorridorTripKeys = useMemo(
    () => new Set(corridorTrips.map((t) => t.tripKey)),
    [corridorTrips],
  );
  const allCorridorRids = useMemo(
    () =>
      new Set(
        corridorTrips.map((t) => t.rid).filter((r): r is string => Boolean(r)),
      ),
    [corridorTrips],
  );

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
        const nextTrips = json.trips ?? [];
        setFetchedBundle({
          key: serializedTrips,
          trips: nextTrips,
          hash: json.hash ?? "empty",
        });
        if (nextTrips.length > 0) {
          setKnownTripsByKey((prev) => {
            const next = { ...prev };
            for (const t of nextTrips) {
              next[t.tripKey] = t;
            }
            return next;
          });
        }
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
    // Preserve already-known snapshots across pin/unpin transitions while the
    // updated trip bundle fetches in the background so other pinned trips never blank out.
    const byKey = new Map<string, LiveTripSnapshot>();
    const byUidHm = new Map<string, LiveTripSnapshot>();
    const addCandidate = (t: LiveTripSnapshot) => {
      byKey.set(t.tripKey, t);
      const uidHm = `${t.from.code.toUpperCase()}|${t.to.code.toUpperCase()}|${t.uid.trim().toUpperCase()}|${t.depTimeHm.trim()}`;
      if (!byUidHm.has(uidHm)) byUidHm.set(uidHm, t);
    };
    for (const t of initialTrips) addCandidate(t);
    for (const t of Object.values(knownTripsByKey)) addCandidate(t);
    if (fetchedBundle) {
      for (const t of fetchedBundle.trips) addCandidate(t);
    }
    for (const t of corridorTrips) addCandidate(t);

    const preserved: LiveTripSnapshot[] = [];
    for (const spec of activeSpecs) {
      const key = savedTripKey(spec);
      const direct = byKey.get(key);
      if (direct) {
        preserved.push(direct);
        continue;
      }
      const uidHm = `${spec.fromCode.toUpperCase()}|${spec.toCode.toUpperCase()}|${spec.uid.trim().toUpperCase()}|${spec.depTimeHm.trim()}`;
      const match = byUidHm.get(uidHm);
      if (match) {
        preserved.push(
          match.tripKey === key ? match : { ...match, tripKey: key },
        );
      }
    }
    return preserved;
  }, [
    activeSpecs,
    corridorTrips,
    fetchedBundle,
    initialSerialized,
    initialTrips,
    knownTripsByKey,
    serializedTrips,
  ]);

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

  const remainingHydratedTrips = useMemo(
    () =>
      hydratedTrips.filter(
        (t) =>
          !allCorridorTripKeys.has(t.tripKey) &&
          !(t.rid && allCorridorRids.has(t.rid)),
      ),
    [allCorridorRids, allCorridorTripKeys, hydratedTrips],
  );

  const streamInitialData = useMemo(
    () => ({ trips: hydratedTrips, hash: hydratedHash }),
    [hydratedHash, hydratedTrips],
  );
  const shouldStream = useMemo(
    () =>
      Boolean(serializedTrips) &&
      shouldStreamLiveTrips(remainingHydratedTrips, clockNowMs),
    [clockNowMs, remainingHydratedTrips, serializedTrips],
  );

  const {
    data: livePayload,
    connected: tripsConnected,
    polling: tripsPolling,
    paused: tripsPaused,
    refreshing: tripsRefreshing,
    nowMs: tripsNowMs,
    lastCheckedAtMs: tripsCheckedAtMs,
    lastUpdatedAtMs: tripsUpdatedAtMs,
    refresh: refreshTrips,
  } = useLiveStream<{ trips: LiveTripSnapshot[]; hash: string }>({
    url: serializedTrips
      ? `/api/live/stream?trips=${encodeURIComponent(serializedTrips)}`
      : null,
    initialData: streamInitialData,
    initialHash: hydratedHash,
    enabled: shouldStream,
    initialNowMs: mountTimeMs,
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

  const activeRoutePinnedTrips = useMemo(() => {
    if (!activeCorridorTarget) return [];
    const matching = filterTripsForCorridor(
      displayedTrips.map((t) => ({
        trip: t,
        fromCode: t.from.code,
        toCode: t.to.code,
      })),
      activeCorridorTarget.fromCode,
      activeCorridorTarget.toCode,
    ).map((entry) => entry.trip);

    return sortSavedTrips(
      matching.map((t) => {
        const liveHit =
          corridorTrips.find((c) => c.tripKey === t.tripKey) ??
          (t.rid ? corridorTrips.find((c) => c.rid === t.rid) : undefined) ??
          corridorTrips.find(
            (c) =>
              c.uid.trim().toUpperCase() === t.uid.trim().toUpperCase() &&
              c.depTimeHm.trim() === t.depTimeHm.trim(),
          );
        if (!liveHit) return t;
        return liveHit.tripKey === t.tripKey
          ? liveHit
          : { ...liveHit, tripKey: t.tripKey };
      }),
    );
  }, [activeCorridorTarget, corridorTrips, displayedTrips]);

  const activeRoutePinnedKeys = useMemo(
    () => new Set(activeRoutePinnedTrips.map((t) => t.tripKey)),
    [activeRoutePinnedTrips],
  );
  const activeRoutePinnedRids = useMemo(
    () =>
      new Set(
        activeRoutePinnedTrips
          .map((t) => t.rid)
          .filter((r): r is string => Boolean(r)),
      ),
    [activeRoutePinnedTrips],
  );
  const activeRoutePinnedUidHm = useMemo(
    () =>
      new Set(
        activeRoutePinnedTrips.map(
          (t) => `${t.uid.trim().toUpperCase()}|${t.depTimeHm.trim()}`,
        ),
      ),
    [activeRoutePinnedTrips],
  );

  const regularCorridorTrips = useMemo(() => {
    if (activeRoutePinnedTrips.length === 0) return corridorTrips;
    return corridorTrips.filter(
      (t) =>
        !activeRoutePinnedKeys.has(t.tripKey) &&
        !(t.rid && activeRoutePinnedRids.has(t.rid)) &&
        !activeRoutePinnedUidHm.has(
          `${t.uid.trim().toUpperCase()}|${t.depTimeHm.trim()}`,
        ),
    );
  }, [
    activeRoutePinnedKeys,
    activeRoutePinnedRids,
    activeRoutePinnedTrips.length,
    activeRoutePinnedUidHm,
    corridorTrips,
  ]);

  const visibleCorridorTrips = useMemo(
    () => regularCorridorTrips.slice(0, showAllCorridor ? 6 : 3),
    [regularCorridorTrips, showAllCorridor],
  );

  const corridorCues = useMemo(
    () =>
      computeCorridorComparisonCues(
        [...activeRoutePinnedTrips, ...visibleCorridorTrips],
        clockNowMs,
      ),
    [activeRoutePinnedTrips, clockNowMs, visibleCorridorTrips],
  );

  const otherRoutePinnedTrips = useMemo(
    () =>
      displayedTrips.filter(
        (t) =>
          !activeRoutePinnedKeys.has(t.tripKey) &&
          !(t.rid && activeRoutePinnedRids.has(t.rid)),
      ),
    [activeRoutePinnedKeys, activeRoutePinnedRids, displayedTrips],
  );

  const nowMs = Math.max(corridorNowMs, tripsNowMs);
  const connected = corridorConnected || tripsConnected;
  const polling = !connected && (corridorPolling || tripsPolling);
  const paused = !connected && !polling && (corridorPaused || tripsPaused);
  const anyStreamEnabled = corridorStreamEnabled || shouldStream;
  const refreshing = corridorRefreshing || tripsRefreshing;
  const canRefreshBoard = Boolean(activeCorridorKey || serializedTrips);

  const lastCheckedAtMs = [corridorCheckedAtMs, tripsCheckedAtMs]
    .filter((v): v is number => v != null && Number.isFinite(v))
    .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null);
  const lastUpdatedAtMs = [corridorUpdatedAtMs, tripsUpdatedAtMs]
    .filter((v): v is number => v != null && Number.isFinite(v))
    .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null);

  const boardListSignature = useMemo(
    () =>
      [
        activeCorridorKey ?? "",
        activeRoutePinnedTrips.map((t) => getTripAnchorId(t)).join(","),
        visibleCorridorTrips.map((t) => getTripAnchorId(t)).join(","),
        otherRoutePinnedTrips.map((t) => getTripAnchorId(t)).join(","),
      ].join("|"),
    [
      activeCorridorKey,
      activeRoutePinnedTrips,
      otherRoutePinnedTrips,
      visibleCorridorTrips,
    ],
  );

  const { captureNow: captureScrollAnchor, skipNextAdjustment } =
    useTripListScrollAnchor({
      listRef: boardTripsRef,
      stickyBarRef,
      listSignature: boardListSignature,
    });

  const handleRefreshBoard = useCallback(async () => {
    captureScrollAnchor();
    const now = Date.now();
    const currentUkDay = getTodayUkDateStr(new Date(now));
    const dayRolledOver = Boolean(
      activeCorridor && activeCorridor.todayUk !== currentUkDay,
    );

    const tasks: Array<Promise<unknown>> = [];
    if (activeCorridorKey && activeCorridorTarget && dayRolledOver) {
      const sp = new URLSearchParams({
        from: activeCorridorTarget.fromCode,
        to: activeCorridorTarget.toCode,
        limit: "6",
        _: String(now),
      });
      tasks.push(
        fetch(`/api/live/corridor?${sp.toString()}`, { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((json: CorridorLiveTripsResult | null) => {
            if (json) {
              setFailedCorridorKey((prev) =>
                prev === activeCorridorKey ? null : prev,
              );
              setFetchedCorridor({ key: activeCorridorKey, data: json });
            }
          })
          .catch(() => {}),
      );
    } else if (activeCorridorKey) {
      tasks.push(refreshCorridor());
    }
    if (serializedTrips) {
      tasks.push(refreshTrips());
    }
    await Promise.all(tasks);
  }, [
    activeCorridor,
    activeCorridorKey,
    activeCorridorTarget,
    captureScrollAnchor,
    refreshCorridor,
    refreshTrips,
    serializedTrips,
  ]);

  // Quietly wake up idle boards when returning after >15m or after midnight UK rollover
  useEffect(() => {
    if (!canRefreshBoard) return;
    const maybeResumeRefresh = () => {
      if (document.visibilityState !== "visible") return;
      if (anyStreamEnabled) return;
      const now = Date.now();
      if (now - lastIdleResumeAtRef.current < IDLE_RESUME_COOLDOWN_MS) return;
      const lastCheck = lastCheckedAtMs ?? mountTimeMs;
      const ageMs = now - lastCheck;
      const dayRolledOver = Boolean(
        activeCorridor &&
          activeCorridor.todayUk !== getTodayUkDateStr(new Date(now)),
      );
      if (dayRolledOver || ageMs >= IDLE_RESUME_REFRESH_MS) {
        lastIdleResumeAtRef.current = now;
        void handleRefreshBoard();
      }
    };
    document.addEventListener("visibilitychange", maybeResumeRefresh);
    window.addEventListener("pageshow", maybeResumeRefresh);
    return () => {
      document.removeEventListener("visibilitychange", maybeResumeRefresh);
      window.removeEventListener("pageshow", maybeResumeRefresh);
    };
  }, [
    activeCorridor,
    anyStreamEnabled,
    canRefreshBoard,
    handleRefreshBoard,
    lastCheckedAtMs,
    mountTimeMs,
  ]);

  function handleSwapInputs() {
    const prevFrom = fromStation;
    const prevQuery = fromQuery;
    setFromStation(toStation);
    setFromQuery(toQuery);
    setToStation(prevFrom);
    setToQuery(prevQuery);
    setFromError(null);
  }

  function handleOpenAddRoute() {
    setAddError(null);
    setAddFieldError(null);
    if (!addFromQuery.trim() && fromQuery.trim()) {
      setAddFromStation(fromStation);
      setAddFromQuery(fromQuery);
    }
    if (!addToQuery.trim() && toQuery.trim()) {
      setAddToStation(toStation);
      setAddToQuery(toQuery);
    }
    setShowAddRoute(true);
    requestAnimationFrame(() => {
      addFromInputRef.current?.focus();
    });
  }

  function handleCloseAddRoute() {
    setShowAddRoute(false);
    setAddError(null);
    setAddFieldError(null);
    requestAnimationFrame(() => {
      addRouteTriggerRef.current?.focus();
    });
  }

  function handleAddSwapInputs() {
    const prevFrom = addFromStation;
    const prevQuery = addFromQuery;
    setAddFromStation(addToStation);
    setAddFromQuery(addToQuery);
    setAddToStation(prevFrom);
    setAddToQuery(prevQuery);
    setAddError(null);
    setAddFieldError(null);
  }

  async function handleAddRouteSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    let rawFrom = addFromQuery.trim();
    let rawTo = addToQuery.trim();

    if (!rawTo && rawFrom) {
      const pair = parseCorridorQueryPair(rawFrom);
      if (pair) {
        rawFrom = pair.fromRaw;
        rawTo = pair.toRaw;
      }
    }

    if (!rawFrom) {
      setAddError("Select a departure station");
      setAddFieldError("from");
      addFromInputRef.current?.focus();
      return;
    }
    if (!rawTo) {
      setAddError("Select a destination station");
      setAddFieldError("to");
      addToInputRef.current?.focus();
      return;
    }

    setAddError(null);
    setAddFieldError(null);
    setAddingRoute(true);

    try {
      const [rFrom, rTo] = await Promise.all([
        addFromStation && addFromStation.name === rawFrom
          ? Promise.resolve(addFromStation)
          : resolveFirstStationMatch(rawFrom),
        addToStation && addToStation.name === rawTo
          ? Promise.resolve(addToStation)
          : resolveFirstStationMatch(rawTo),
      ]);

      if (!rFrom) {
        setAddError(
          "Couldn't match that departure station. Pick one from the list.",
        );
        setAddFieldError("from");
        addFromInputRef.current?.focus();
        return;
      }
      if (!rTo) {
        setAddError(
          "Couldn't match that destination station. Pick one from the list.",
        );
        setAddFieldError("to");
        addToInputRef.current?.focus();
        return;
      }
      if (rFrom.code.toUpperCase() === rTo.code.toUpperCase()) {
        setAddError("Choose two different stations for your route.");
        setAddFieldError("to");
        addToInputRef.current?.focus();
        return;
      }

      saveAndSetDefaultJourney({
        fromCode: rFrom.code,
        fromName: rFrom.name,
        toCode: rTo.code,
        toName: rTo.name,
      });
      setAddFromStation(null);
      setAddFromQuery("");
      setAddToStation(null);
      setAddToQuery("");
      setAddError(null);
      setAddFieldError(null);
      setShowAddRoute(false);
    } finally {
      setAddingRoute(false);
    }
  }

  async function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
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
      setFromError("Select a departure station");
      fromInputRef.current?.focus();
      return;
    }

    setFromError(null);
    setSearching(true);
    trackEvent("search_submit", { has_destination: Boolean(rawTo), source: "home" });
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

  const hasBoard =
    Boolean(activeCorridorTarget) ||
    displayedTrips.length > 0 ||
    activeSpecs.length > 0;

  const activeDisplayFromName =
    activeCorridor?.from.name ?? activeCorridorTarget?.fromName ?? "";
  const activeDisplayToName =
    activeCorridor?.to.name ?? activeCorridorTarget?.toName ?? "";
  const activeCorridorSlug = activeCorridorTarget
    ? buildCorridorSlug(activeDisplayFromName, activeDisplayToName)
    : null;
  const activeCorridorTitle = activeCorridorTarget
    ? `${activeDisplayFromName} → ${activeDisplayToName}`
    : null;
  const totalCorridorTrips = regularCorridorTrips.length;
  const expandedCorridorCount = Math.min(6, totalCorridorTrips);

  const activeIsSaved = activeCorridorTarget
    ? mounted
      ? savedItems.some(
          (i) =>
            i.kind === "journey" &&
            i.fromCode.trim().toUpperCase() ===
              activeCorridorTarget.fromCode.toUpperCase() &&
            i.toCode.trim().toUpperCase() ===
              activeCorridorTarget.toCode.toUpperCase(),
        )
      : Boolean(!reversed && baseCorridor?.isSaved)
    : false;
  const activePinnedCount = activeCorridorTarget
    ? mounted
      ? filterTripsForCorridor(
          savedTrips,
          activeCorridorTarget.fromCode,
          activeCorridorTarget.toCode,
        ).length
      : !reversed
        ? (baseCorridor?.pinnedServiceCount ?? 0)
        : 0
    : 0;
  const activeVisits =
    !reversed && baseCorridor ? baseCorridor.visits : 0;
  const activeIsFrecencyOnly =
    Boolean(activeCorridorTarget) &&
    !reversed &&
    !activeIsSaved &&
    activePinnedCount === 0;

  return (
    <div className="space-y-10">
      {/* Centered Logo + Search always on top */}
      <section
        aria-label="Find train crowding"
        className={hasBoard ? "space-y-6 pt-2 sm:pt-4" : "space-y-8 pt-6 sm:pt-10"}
      >
        <div className="flex flex-col items-center space-y-2 text-center">
          <RailyLogo variant="full" size="lg" />
          <h1 className="font-sans text-sm font-normal text-[var(--text-muted)] sm:text-base">
            Live UK train &amp; carriage crowding
          </h1>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          noValidate
          className="space-y-2"
          {...({
            toolname: "check_uk_train_crowding",
            tooldescription:
              "Check live UK train and per-carriage crowding for a departure station or corridor between two stations.",
          } as Record<string, string>)}
        >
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
                  if (st && !toStation && !toQuery.trim()) {
                    requestAnimationFrame(() => toInputRef.current?.focus());
                  }
                }}
                onPasteCorridorPair={async (pair) => {
                  setFromQuery(pair.fromRaw);
                  setToQuery(pair.toRaw);
                  setFromStation(null);
                  setToStation(null);
                  setFromError(null);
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
                popularStations={comboboxStations}
                recentLabel={comboboxLabel}
                error={fromError}
                hideErrorInline
                enterKeyHint="next"
                inputRef={fromInputRef}
                required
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
                popularStations={pairedTo.options}
                recentLabel={pairedTo.label}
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

      {/* Live Corridor Around Now + Saved Departures Board */}
      {hasBoard ? (
        <section
          ref={listRef}
          aria-label="Live trains and saved departures"
          className="space-y-6 border-t border-[var(--border-subtle)] pt-6"
        >
          {activeCorridorTarget && activeCorridorSlug && activeCorridorTitle ? (
            <div className="space-y-3">
              {homeCorridors.length > 1 ? (
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Your routes"
                >
                  {homeCorridors.map((c) => {
                    const isSelected = baseCorridor?.key === c.key;
                    const canDismiss = c.source === "frecency";
                    return (
                      <div
                        key={c.key}
                        className={`inline-flex items-center overflow-hidden rounded-[3px] border transition-colors ${
                          isSelected
                            ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            skipNextAdjustment();
                            writeSelectedHomeCorridorForSlot(c.key, {
                              reversed: false,
                            });
                            setShowAllForActive(false);
                          }}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                        >
                          {c.isSaved ? (
                            <Star
                              className="h-3 w-3 shrink-0 fill-current"
                              aria-hidden="true"
                            />
                          ) : c.pinnedServiceCount > 0 ? (
                            <Pin
                              className="h-3 w-3 shrink-0 fill-current"
                              aria-hidden="true"
                            />
                          ) : null}
                          <span>
                            {c.fromName} → {c.toName}
                          </span>
                        </button>
                        {canDismiss ? (
                          <button
                            type="button"
                            onClick={() => {
                              removeVisitedRailItem({
                                kind: "journey",
                                fromCode: c.fromCode,
                                fromName: c.fromName,
                                toCode: c.toCode,
                                toName: c.toName,
                              });
                              if (isSelected) {
                                setShowAllForActive(false);
                              }
                            }}
                            aria-label={`Remove ${c.fromName} to ${c.toName} from recent routes`}
                            title="Remove from home"
                            className={`inline-flex h-8 w-7 cursor-pointer items-center justify-center border-l transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
                              isSelected
                                ? "border-[var(--bg-page)]/25 hover:bg-[var(--bg-page)]/15"
                                : "border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="truncate font-serif text-lg font-semibold text-[var(--text-primary)]">
                    <Link
                      href={`/crowding/${encodeURIComponent(activeCorridorSlug)}`}
                      className="hover:underline"
                    >
                      {activeCorridorTitle}
                    </Link>
                  </h2>
                  {activeIsFrecencyOnly ? (
                    <span className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      {activeVisits >= 2 ? "Frequent" : "Recent"}
                    </span>
                  ) : null}
                  {autoReversed ? (
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      Evening return ·
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      if (!baseCorridor) return;
                      skipNextAdjustment();
                      writeSelectedHomeCorridorForSlot(baseCorridor.key, {
                        reversed: autoReversed ? false : !reversed,
                      });
                      setShowAllForActive(false);
                    }}
                    aria-pressed={reversed && !autoReversed}
                    aria-label={autoReversed ? "Flip back to morning direction" : "Reverse direction"}
                    title={autoReversed ? "Flip back to morning direction" : "Reverse direction"}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[3px] border px-2 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] ${
                      explicitReversed
                        ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                    <span>{autoReversed ? "Flip back" : "Reverse"}</span>
                  </button>
                  <PinButton
                    size="sm"
                    showLabel
                    item={{
                      kind: "journey",
                      fromCode: activeCorridorTarget.fromCode,
                      fromName: activeDisplayFromName,
                      toCode: activeCorridorTarget.toCode,
                      toName: activeDisplayToName,
                    }}
                    onToggle={(nowSaved) => {
                      if (nowSaved && reversed && activeCorridorTarget) {
                        writeSelectedHomeCorridorForSlot(
                          activeCorridorTarget.key,
                          { reversed: false },
                        );
                        setShowAllForActive(false);
                      }
                    }}
                  />
                  {activeIsFrecencyOnly && homeCorridors.length === 1 ? (
                    <button
                      type="button"
                      onClick={() => {
                        removeVisitedRailItem({
                          kind: "journey",
                          fromCode: activeCorridorTarget.fromCode,
                          fromName: activeDisplayFromName,
                          toCode: activeCorridorTarget.toCode,
                          toName: activeDisplayToName,
                        });
                        setShowAllForActive(false);
                      }}
                      aria-label={`Remove ${activeDisplayFromName} to ${activeDisplayToName} from recent routes`}
                      title="Remove from home"
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-muted)]">
                  <Link
                    href={`/crowding/${encodeURIComponent(activeCorridorSlug)}`}
                    className="font-sans font-medium text-[var(--text-primary)] hover:underline"
                  >
                    Full timetable →
                  </Link>
                </div>
              </div>
            </div>
          ) : null}

          <div className="space-y-4">
            {canRefreshBoard ? (
              <LiveStickyBar
                barRef={stickyBarRef}
                streaming={anyStreamEnabled}
                connected={connected}
                polling={polling}
                paused={paused}
                refreshing={refreshing}
                lastCheckedAtMs={lastCheckedAtMs}
                lastUpdatedAtMs={lastUpdatedAtMs}
                nowMs={nowMs}
                idleLabel="Live only when active"
                onRefresh={handleRefreshBoard}
                refreshLabel="Refresh live trains"
              />
            ) : null}

            <div ref={boardTripsRef} className="space-y-6">
              {activeCorridorTarget && activeCorridorSlug ? (
                <div className="space-y-3">
                  {activeRoutePinnedTrips.length > 0 ? (
                    <div className="space-y-1.5 border-l-2 border-l-[var(--train-ink)] pl-3">
                      <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {activeRoutePinnedTrips.length === 1
                            ? "Pinned service"
                            : "Pinned services"}
                        </span>
                      </p>
                      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                        {activeRoutePinnedTrips.map((trip) => (
                          <LiveTripCard
                            key={getTripAnchorId(trip)}
                            trip={trip}
                            nowMs={nowMs}
                            cue={corridorCues.get(getTripAnchorId(trip))}
                            showRouteTitle={false}
                            compact
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {corridorLoading && visibleCorridorTrips.length === 0 ? (
                    <TripListSkeleton rows={3} compact />
                  ) : visibleCorridorTrips.length > 0 ? (
                    <div className="space-y-1.5">
                      {activeRoutePinnedTrips.length > 0 ? (
                        <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                          Upcoming
                        </p>
                      ) : null}
                      <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                        {visibleCorridorTrips.map((trip) => (
                          <LiveTripCard
                            key={getTripAnchorId(trip)}
                            trip={trip}
                            nowMs={nowMs}
                            cue={corridorCues.get(getTripAnchorId(trip))}
                            showRouteTitle={false}
                            compact
                          />
                        ))}
                      </div>
                      {totalCorridorTrips > 3 ? (
                        <div className="border-t border-[var(--border-subtle)] pt-2">
                          <button
                            type="button"
                            onClick={() =>
                              setShowAllForActive(!showAllCorridor)
                            }
                            className="cursor-pointer text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
                          >
                            {showAllCorridor
                              ? "Show fewer"
                              : `Show ${expandedCorridorCount - 3} more`}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : failedCorridorKey === activeCorridorKey ? (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] py-4 text-sm text-[var(--text-muted)]"
                    >
                      <span>Couldn&apos;t load departures right now.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setFailedCorridorKey(null);
                          setCorridorFetchRetryTick((n) => n + 1);
                        }}
                        className="cursor-pointer text-xs font-medium text-[var(--text-primary)] underline underline-offset-2"
                      >
                        Retry
                      </button>
                    </div>
                  ) : (
                    (() => {
                      const adjacent = activeCorridor?.adjacentServices ?? null;
                      const adjacentText = formatAdjacentServiceCue(
                        adjacent,
                        activeCorridor?.todayUk ?? getTodayUkDateStr(new Date(nowMs)),
                        nowMs,
                      );
                      const nextHref =
                        adjacent?.nextDepartureDate && adjacent?.nextDepartureHm
                          ? `/crowding/${encodeURIComponent(activeCorridorSlug)}?date=${encodeURIComponent(adjacent.nextDepartureDate)}&at=${encodeURIComponent(adjacent.nextDepartureHm)}`
                          : `/crowding/${encodeURIComponent(activeCorridorSlug)}`;
                      return (
                        <p className="border-t border-[var(--border-subtle)] py-4 text-sm text-[var(--text-muted)]">
                          {adjacentText
                            ? `${adjacentText} · `
                            : activeRoutePinnedTrips.length > 0
                              ? "No other departures found in the next few hours. "
                              : "No departures found in the next few hours. "}
                          <Link
                            href={nextHref}
                            className="font-medium text-[var(--text-primary)] underline"
                          >
                            {adjacent?.nextDepartureHm
                              ? `View ${adjacent.nextDepartureHm}`
                              : "View full timetable"}
                          </Link>
                        </p>
                      );
                    })()
                  )}
                </div>
              ) : null}

              {otherRoutePinnedTrips.length > 0 ? (
                <div
                  className={
                    activeCorridorTarget
                      ? "space-y-2 border-t border-[var(--border-subtle)] pt-5"
                      : "space-y-2"
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                      {activeCorridorTarget
                        ? "Pinned on other routes"
                        : "Your pinned services"}
                    </h3>
                  </div>
                  <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                    {otherRoutePinnedTrips.map((trip) => (
                      <LiveTripCard
                        key={getTripAnchorId(trip)}
                        trip={trip}
                        nowMs={nowMs}
                        showRouteTitle
                        compact
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-labelledby={
            initialPreviewTrains.length > 0 ? emptyHeadingId : undefined
          }
          className="space-y-8 border-t border-[var(--border-subtle)] pt-6"
        >
          {initialPreviewTrains.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="space-y-0.5">
                  <h2
                    id={emptyHeadingId}
                    className="font-serif text-base font-semibold text-[var(--text-primary)] sm:text-lg"
                  >
                    Live carriage crowding right now
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Live carriage sensors on trains running now · tap any train or search your route above.
                  </p>
                </div>
                <Link
                  href="/crowding"
                  className="shrink-0 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
                >
                  All operators →
                </Link>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {initialPreviewTrains.map((t) => (
                  <Link
                    key={t.rid}
                    href={`/train/${encodeURIComponent(t.rid)}`}
                    onClick={() =>
                      trackEvent("home_preview_click", {
                        corridor: t.corridorSlug,
                        toc: t.tocCode,
                      })
                    }
                    className="block space-y-2.5 py-4 transition-opacity hover:opacity-85"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <OperatorLogo tocCode={t.tocCode} size="xs" />
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {t.originName} → {t.destName}
                        </span>
                        {t.depTimeHm !== "-" ? (
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                            {t.depTimeHm}
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {t.liveLoadingPct}%
                      </span>
                    </div>

                    <TrainSilhouette
                      coaches={t.coaches}
                      overallPct={t.liveLoadingPct}
                      carriageCount={t.coachCount}
                      size="sm"
                    />

                    {(t.weighedAtName || t.quietestCoach) ? (
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        {t.weighedAtName ? (
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--live-ink)]">
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                              aria-hidden="true"
                            />
                            Live · {t.weighedAtName}
                          </span>
                        ) : null}
                        {t.quietestCoach ? (
                          <span>
                            {t.weighedAtName ? "· " : ""}
                            Quietest: Coach {t.quietestCoach.coachNumber} ({t.quietestCoach.loadingPct}%)
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {recentStationsEmptyState.length > 0 ? (
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Recent stations
              </p>
              <div className="flex flex-wrap gap-2">
                {recentStationsEmptyState.map(({ item }) => {
                  if (item.kind !== "station") return null;
                  return (
                    <Link
                      key={savedItemKey(item)}
                      href={`/station/${encodeURIComponent(item.code)}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                    >
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {item.code}
                      </span>
                      <span>{item.name}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              {activeCity ? `${activeCity.label} corridors` : "Popular live corridors"}
            </p>
            <div className="flex flex-wrap gap-2">
              {activeCity?.quickCorridors?.length
                ? activeCity.quickCorridors.map((c) => (
                    <Link
                      key={c.slug}
                      href={`/crowding/${c.slug}`}
                      onClick={() =>
                        trackEvent("home_corridor_click", {
                          corridor: c.slug,
                        })
                      }
                      className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                    >
                      {c.label}
                    </Link>
                  ))
                : activeCity
                  ? activeCity.primaryStations.map((st) => (
                      <Link
                        key={st.code}
                        href={`/station/${encodeURIComponent(st.code)}`}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                      >
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {st.code}
                        </span>
                        <span>{st.name}</span>
                      </Link>
                    ))
                  : QUICK_CORRIDORS.map((c) => (
                      <Link
                        key={c.slug}
                        href={`/crowding/${c.slug}`}
                        onClick={() =>
                          trackEvent("home_corridor_click", {
                            corridor: c.slug,
                          })
                        }
                        className="inline-flex min-h-9 items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)]"
                      >
                        {c.label}
                      </Link>
                    ))}
            </div>
          </div>

          <div className="space-y-4 border-t border-[var(--border-subtle)] pt-5">
            {!showAddRoute ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  ref={addRouteTriggerRef}
                  type="button"
                  aria-expanded={showAddRoute}
                  aria-controls={addRoutePanelId}
                  onClick={handleOpenAddRoute}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] underline underline-offset-4 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pin a regular route to your homepage</span>
                </button>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Saved in this browser · no account
                </span>
              </div>
            ) : (
              <form
                id={addRoutePanelId}
                onSubmit={handleAddRouteSubmit}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Escape" && !e.defaultPrevented) {
                    handleCloseAddRoute();
                  }
                }}
                noValidate
                className="space-y-3"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_44px_minmax(0,1fr)] sm:items-end">
                  <StationCombobox
                    name="add-from"
                    label="From station"
                    placeholder="Departure station"
                    value={addFromStation}
                    query={addFromQuery}
                    onQueryChange={(v) => {
                      setAddFromQuery(v);
                      if (addFieldError === "from") {
                        setAddError(null);
                        setAddFieldError(null);
                      }
                    }}
                    onSelect={(st) => {
                      setAddFromStation(st);
                      if (addFieldError === "from") {
                        setAddError(null);
                        setAddFieldError(null);
                      }
                      if (st && !addToStation && !addToQuery.trim()) {
                        requestAnimationFrame(() => addToInputRef.current?.focus());
                      }
                    }}
                    onPasteCorridorPair={async (pair) => {
                      setAddFromQuery(pair.fromRaw);
                      setAddToQuery(pair.toRaw);
                      setAddFromStation(null);
                      setAddToStation(null);
                      setAddError(null);
                      setAddFieldError(null);
                      const [rFrom, rTo] = await Promise.all([
                        resolveFirstStationMatch(pair.fromRaw),
                        resolveFirstStationMatch(pair.toRaw),
                      ]);
                      if (rFrom) {
                        setAddFromStation(rFrom);
                        setAddFromQuery(rFrom.name);
                      }
                      if (rTo) {
                        setAddToStation(rTo);
                        setAddToQuery(rTo.name);
                      }
                    }}
                    popularStations={comboboxStations}
                    recentLabel={comboboxLabel}
                    error={addFieldError === "from" ? addError : null}
                    hideErrorInline
                    enterKeyHint="next"
                    inputRef={addFromInputRef}
                    required
                    heightClass="h-11"
                  />

                  <div className="hidden sm:block">
                    <button
                      type="button"
                      onClick={handleAddSwapInputs}
                      aria-label="Swap stations"
                      title="Swap"
                      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                    >
                      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <StationCombobox
                    name="add-to"
                    label="To station"
                    placeholder="Destination station"
                    value={addToStation}
                    query={addToQuery}
                    onQueryChange={(v) => {
                      setAddToQuery(v);
                      if (addFieldError === "to") {
                        setAddError(null);
                        setAddFieldError(null);
                      }
                    }}
                    onSelect={(st) => {
                      setAddToStation(st);
                      if (addFieldError === "to") {
                        setAddError(null);
                        setAddFieldError(null);
                      }
                    }}
                    popularStations={addPairedTo.options}
                    recentLabel={addPairedTo.label}
                    error={addFieldError === "to" ? addError : null}
                    hideErrorInline
                    enterKeyHint="done"
                    inputRef={addToInputRef}
                    required
                    heightClass="h-11"
                  />
                </div>

                {addError ? (
                  <p
                    role="alert"
                    className="text-xs font-medium text-[var(--signal-crimson)]"
                  >
                    {addError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleAddSwapInputs}
                    aria-label="Swap stations"
                    title="Swap"
                    className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] sm:hidden"
                  >
                    <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="submit"
                    disabled={addingRoute}
                    className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[3px] bg-[var(--train-ink)] px-4 text-sm font-medium text-[var(--bg-page)] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)] disabled:opacity-55"
                  >
                    {addingRoute ? "Adding…" : "Add to homepage"}
                  </button>

                  <button
                    type="button"
                    onClick={handleCloseAddRoute}
                    className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--train-ink)]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
