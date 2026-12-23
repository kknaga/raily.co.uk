"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { ChevronDown, Pin } from "lucide-react";
import { addCalendarDays } from "@/lib/rail/operators";
import type {
  CorridorLiveTripsResult,
  LiveTripSnapshot,
} from "@/lib/queries/live-trips";
import {
  buildCorridorSlug,
  filterTripsForCorridor,
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  savedTripKey,
  serializeTripsCookie,
  subscribeSavedStore,
  type SavedTripSpec,
} from "@/lib/saved-rail";
import {
  buildCorridorTimeBars,
  formatCorridorDayPrefix,
  mergeCorridorTrips,
  mergeSelectedBarIfMissing,
  selectVisibleBlockTrips,
  type CorridorTimeBar,
} from "@/lib/corridor-timeline";
import { getTripAnchorId } from "@/lib/live-trip-display";
import { LiveStickyBar, useTripListScrollAnchor } from "./LiveStickyBar";
import { LiveTripCard } from "./LiveTrainView";
import {
  CorridorTimeBarChart,
  type CorridorBlockSelection,
} from "./CorridorTimeBarChart";
import { CorridorPeakSummary } from "./CorridorPeakSummary";
import { useLiveStream } from "./useLiveStream";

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

function sortPinnedTrips(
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

function matchTripInList(
  spec: SavedTripSpec,
  candidates: ReadonlyArray<LiveTripSnapshot>,
): LiveTripSnapshot | null {
  const specKey = savedTripKey(spec);
  const specUid = spec.uid.trim().toUpperCase();
  const byKey = candidates.find((c) => c.tripKey === specKey);
  if (byKey) return byKey;
  const byUidAndHm = candidates.find(
    (c) =>
      c.uid.trim().toUpperCase() === specUid &&
      c.depTimeHm.trim() === spec.depTimeHm.trim(),
  );
  return byUidAndHm ?? null;
}

export function CorridorLivePicker({
  initialCorridor,
  initialPinnedTrips = [],
  initialDate,
  initialAtTime,
  showHistoryLink = true,
}: {
  initialCorridor: CorridorLiveTripsResult;
  initialPinnedTrips?: LiveTripSnapshot[];
  initialDate?: string | null;
  initialAtTime?: string | null;
  showHistoryLink?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const tripsListRef = useRef<HTMLDivElement>(null);
  const reqSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const laterFetchAbortRef = useRef<AbortController | null>(null);
  const earlierListId = useId();
  const [corridor, setCorridor] =
    useState<CorridorLiveTripsResult>(initialCorridor);
  const [loading, setLoading] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [manualFreshness, setManualFreshness] = useState<{
    scopeKey: string;
    checkedAtMs: number;
    updatedAtMs: number | null;
  } | null>(null);
  const [isNowMode, setIsNowMode] = useState(!initialDate && !initialAtTime);
  const [selectedBarState, setSelectedBarState] = useState<{
    key: string;
    fallbackBar: CorridorTimeBar;
  } | null>(null);
  const [scrollResetSeq, setScrollResetSeq] = useState(0);
  const [visibleCount, setVisibleCount] = useState(12);
  const [showEarlier, setShowEarlier] = useState(false);
  const [extraLaterTrips, setExtraLaterTrips] = useState<LiveTripSnapshot[]>(
    [],
  );
  const [laterCursor, setLaterCursor] = useState<{
    date: string;
    hm: string;
    iso?: string;
  } | null>(null);
  const [loadingLater, setLoadingLater] = useState(false);
  const [laterEmptyNote, setLaterEmptyNote] = useState<string | null>(null);
  const initialCorridorNowMs = useMemo(() => {
    const parsed = Date.parse(initialCorridor.nowIso);
    return Number.isFinite(parsed) ? parsed : undefined;
  }, [initialCorridor.nowIso]);
  const [mountTimeMs] = useState(() => initialCorridorNowMs ?? Date.now());
  const [fetchedPinnedBundle, setFetchedPinnedBundle] = useState<{
    key: string;
    trips: LiveTripSnapshot[];
    hash: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      laterFetchAbortRef.current?.abort();
      laterFetchAbortRef.current = null;
    };
  }, []);

  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );

  const shouldStream =
    isNowMode &&
    corridor.date === corridor.todayUk &&
    corridor.trips.some(
      (t) =>
        t.status === "live" ||
        t.status === "running" ||
        t.status === "scheduled",
    );

  const streamInitial = useMemo(
    () => ({ corridor, hash: corridor.hash }),
    [corridor],
  );

  const {
    data: livePayload,
    connected,
    polling,
    paused,
    refreshing,
    nowMs: corridorNowMs,
    lastCheckedAtMs: corridorCheckedAtMs,
    lastUpdatedAtMs: corridorUpdatedAtMs,
    refresh,
  } = useLiveStream<{ corridor: CorridorLiveTripsResult; hash: string }>({
    url: `/api/live/stream?corridor=${encodeURIComponent(
      `${corridor.from.code}:${corridor.to.code}`,
    )}&mode=block`,
    initialData: streamInitial,
    initialHash: corridor.hash,
    enabled: shouldStream,
    initialNowMs: initialCorridorNowMs,
    containerRef,
  });

  const activeCorridor = isNowMode
    ? livePayload.corridor ?? corridor
    : corridor;

  const isViewingToday = activeCorridor.date === activeCorridor.todayUk;

  const activeWindowStartMs = useMemo(() => {
    if (!activeCorridor.windowStartIso) return null;
    const parsed = Date.parse(activeCorridor.windowStartIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [activeCorridor.windowStartIso]);

  const mergedTrips = useMemo(
    () =>
      mergeCorridorTrips(
        activeCorridor.trips,
        extraLaterTrips,
        activeWindowStartMs,
      ),
    [activeCorridor.trips, activeWindowStartMs, extraLaterTrips],
  );

  const useLaterCursor = useMemo(() => {
    if (!laterCursor) return false;
    if (!activeCorridor.windowEndIso) return true;
    if (!laterCursor.iso) return false;
    const baseEndMs = Date.parse(activeCorridor.windowEndIso);
    const cursorEndMs = Date.parse(laterCursor.iso);
    return (
      Number.isFinite(cursorEndMs) &&
      (!Number.isFinite(baseEndMs) || cursorEndMs > baseEndMs)
    );
  }, [activeCorridor.windowEndIso, laterCursor]);

  const effectiveWindowEndDate = useLaterCursor
    ? laterCursor!.date
    : activeCorridor.windowEndDate;
  const effectiveWindowEndHm = useLaterCursor
    ? laterCursor!.hm
    : activeCorridor.windowEndHm;
  const effectiveWindowEndIso = useLaterCursor
    ? (laterCursor!.iso ?? activeCorridor.windowEndIso)
    : activeCorridor.windowEndIso;

  const routePinnedSpecs = useMemo<SavedTripSpec[]>(() => {
    if (store.mounted) {
      return filterTripsForCorridor(
        store.trips,
        activeCorridor.from.code,
        activeCorridor.to.code,
      ).map((t) => ({
        uid: t.uid,
        fromCode: t.fromCode,
        toCode: t.toCode,
        depTimeHm: t.depTimeHm,
      }));
    }
    return filterTripsForCorridor(
      initialPinnedTrips.map((t) => ({
        uid: t.uid,
        fromCode: t.from.code,
        toCode: t.to.code,
        depTimeHm: t.depTimeHm,
      })),
      activeCorridor.from.code,
      activeCorridor.to.code,
    );
  }, [
    activeCorridor.from.code,
    activeCorridor.to.code,
    initialPinnedTrips,
    store.mounted,
    store.trips,
  ]);

  const inWindowMatches = useMemo(() => {
    const matched = new Map<string, LiveTripSnapshot>();
    for (const spec of routePinnedSpecs) {
      const hit = matchTripInList(spec, mergedTrips);
      if (hit) {
        matched.set(savedTripKey(spec), hit);
      }
    }
    return matched;
  }, [mergedTrips, routePinnedSpecs]);

  const missingSpecs = useMemo(
    () =>
      isViewingToday
        ? routePinnedSpecs.filter(
            (spec) => !inWindowMatches.has(savedTripKey(spec)),
          )
        : [],
    [inWindowMatches, isViewingToday, routePinnedSpecs],
  );

  const serializedMissing = useMemo(
    () => serializeTripsCookie(missingSpecs),
    [missingSpecs],
  );

  const initialPinnedForMissing = useMemo(() => {
    if (missingSpecs.length === 0) return [];
    const byKey = new Map<string, LiveTripSnapshot>();
    for (const t of initialPinnedTrips) {
      byKey.set(t.tripKey, t);
    }
    const matched: LiveTripSnapshot[] = [];
    for (const spec of missingSpecs) {
      const hit = byKey.get(savedTripKey(spec));
      if (hit) matched.push(hit);
    }
    return matched;
  }, [initialPinnedTrips, missingSpecs]);

  const allMissingCoveredByInitial =
    missingSpecs.length > 0 &&
    initialPinnedForMissing.length === missingSpecs.length;

  useEffect(() => {
    if (!store.mounted || !isViewingToday || !serializedMissing) return;
    if (allMissingCoveredByInitial) return;
    if (fetchedPinnedBundle && fetchedPinnedBundle.key === serializedMissing) {
      return;
    }
    const ac = new AbortController();
    fetch(`/api/live/trips?trips=${encodeURIComponent(serializedMissing)}`, {
      signal: ac.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { trips?: LiveTripSnapshot[]; hash?: string } | null) => {
        if (!json || ac.signal.aborted) return;
        setFetchedPinnedBundle({
          key: serializedMissing,
          trips: json.trips ?? [],
          hash: json.hash ?? "empty",
        });
      })
      .catch(() => {
        // Ignore transient network errors for off-window pinned trips
      });
    return () => ac.abort();
  }, [
    allMissingCoveredByInitial,
    fetchedPinnedBundle,
    isViewingToday,
    serializedMissing,
    store.mounted,
  ]);

  const hydratedMissingTrips = useMemo(() => {
    if (!serializedMissing) return [];
    if (fetchedPinnedBundle && fetchedPinnedBundle.key === serializedMissing) {
      return fetchedPinnedBundle.trips;
    }
    if (initialPinnedForMissing.length > 0) {
      return initialPinnedForMissing;
    }
    return [];
  }, [fetchedPinnedBundle, initialPinnedForMissing, serializedMissing]);

  const hydratedMissingHash = useMemo(() => {
    if (!serializedMissing) return "empty";
    if (fetchedPinnedBundle && fetchedPinnedBundle.key === serializedMissing) {
      return fetchedPinnedBundle.hash;
    }
    return "empty";
  }, [fetchedPinnedBundle, serializedMissing]);

  const shouldStreamPinned = useMemo(
    () =>
      isNowMode &&
      isViewingToday &&
      Boolean(serializedMissing) &&
      shouldStreamLiveTrips(hydratedMissingTrips, mountTimeMs),
    [
      hydratedMissingTrips,
      isNowMode,
      isViewingToday,
      mountTimeMs,
      serializedMissing,
    ],
  );

  const pinnedStreamInitial = useMemo(
    () => ({ trips: hydratedMissingTrips, hash: hydratedMissingHash }),
    [hydratedMissingHash, hydratedMissingTrips],
  );

  const {
    data: livePinnedPayload,
    connected: pinnedConnected,
    polling: pinnedPolling,
    paused: pinnedPaused,
    refreshing: pinnedRefreshing,
    nowMs: pinnedNowMs,
    lastCheckedAtMs: pinnedCheckedAtMs,
    lastUpdatedAtMs: pinnedUpdatedAtMs,
    refresh: refreshPinned,
  } = useLiveStream<{ trips: LiveTripSnapshot[]; hash: string }>({
    url: serializedMissing
      ? `/api/live/stream?trips=${encodeURIComponent(serializedMissing)}`
      : null,
    initialData: pinnedStreamInitial,
    initialHash: hydratedMissingHash,
    enabled: shouldStreamPinned,
    initialNowMs: initialCorridorNowMs,
    containerRef,
  });

  const pinnedRouteTrips = useMemo(() => {
    if (routePinnedSpecs.length === 0) return [];
    const seen = new Set<string>();
    const combined: LiveTripSnapshot[] = [];
    const pushTrip = (trip: LiveTripSnapshot) => {
      const id = trip.rid ?? trip.tripKey;
      if (seen.has(trip.tripKey) || seen.has(id)) return;
      seen.add(trip.tripKey);
      seen.add(id);
      combined.push(trip);
    };

    for (const hit of inWindowMatches.values()) {
      pushTrip(hit);
    }
    if (isViewingToday && serializedMissing) {
      const offWindow = livePinnedPayload.trips ?? hydratedMissingTrips;
      const missingKeys = new Set(missingSpecs.map((s) => savedTripKey(s)));
      for (const t of offWindow) {
        if (missingKeys.has(t.tripKey)) {
          pushTrip(t);
        }
      }
    }
    return sortPinnedTrips(combined);
  }, [
    hydratedMissingTrips,
    inWindowMatches,
    isViewingToday,
    livePinnedPayload.trips,
    missingSpecs,
    routePinnedSpecs.length,
    serializedMissing,
  ]);

  const regularTrips = useMemo(() => {
    if (pinnedRouteTrips.length === 0) return mergedTrips;
    const pinnedKeys = new Set(
      pinnedRouteTrips.map((t) => `${t.serviceDate}|${t.tripKey}`),
    );
    const pinnedRids = new Set(
      pinnedRouteTrips
        .map((t) => t.rid)
        .filter((r): r is string => Boolean(r)),
    );
    const pinnedUidHm = new Set(
      pinnedRouteTrips.map(
        (t) =>
          `${t.serviceDate}|${t.uid.trim().toUpperCase()}|${t.depTimeHm.trim()}`,
      ),
    );
    return mergedTrips.filter(
      (t) =>
        !pinnedKeys.has(`${t.serviceDate}|${t.tripKey}`) &&
        !(t.rid && pinnedRids.has(t.rid)) &&
        !pinnedUidHm.has(
          `${t.serviceDate}|${t.uid.trim().toUpperCase()}|${t.depTimeHm.trim()}`,
        ),
    );
  }, [mergedTrips, pinnedRouteTrips]);

  const freshnessScopeKey = `${corridor.from.code}:${corridor.to.code}:${corridor.date}:${corridor.atTime}:${isNowMode ? "now" : "custom"}`;

  const anyStreamEnabled = shouldStream || shouldStreamPinned;
  const anyConnected = connected || pinnedConnected;
  const anyPolling = !anyConnected && (polling || pinnedPolling);
  const anyPaused = !anyConnected && !anyPolling && (paused || pinnedPaused);
  const anyRefreshing = refreshing || pinnedRefreshing || manualRefreshing;
  const nowMs = Math.max(corridorNowMs, pinnedNowMs);

  const activeManualFreshness =
    manualFreshness && manualFreshness.scopeKey === freshnessScopeKey
      ? manualFreshness
      : null;
  const lastCheckedAtMs = isNowMode
    ? [corridorCheckedAtMs, pinnedCheckedAtMs, activeManualFreshness?.checkedAtMs]
        .filter((v): v is number => v != null && Number.isFinite(v))
        .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null)
    : activeManualFreshness?.checkedAtMs ?? initialCorridorNowMs ?? null;
  const lastUpdatedAtMs = isNowMode
    ? [corridorUpdatedAtMs, pinnedUpdatedAtMs]
        .filter((v): v is number => v != null && Number.isFinite(v))
        .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null)
    : activeManualFreshness?.updatedAtMs ?? null;

  const rawBars = useMemo(
    () => buildCorridorTimeBars(mergedTrips),
    [mergedTrips],
  );
  const bars = useMemo(
    () =>
      mergeSelectedBarIfMissing(rawBars, selectedBarState?.fallbackBar ?? null),
    [rawBars, selectedBarState],
  );
  const selectedBar = useMemo(
    () =>
      selectedBarState
        ? bars.find((b) => b.key === selectedBarState.key) ?? null
        : null,
    [bars, selectedBarState],
  );

  const blockAnchor = activeCorridor.blockAnchor ?? "center";
  const targetMs = useMemo(() => {
    if (isNowMode) {
      const serverNow = Date.parse(activeCorridor.nowIso);
      return Number.isFinite(nowMs) && nowMs > 0
        ? nowMs
        : Number.isFinite(serverNow)
          ? serverNow
          : null;
    }
    if (activeCorridor.targetIso) {
      const parsedTarget = Date.parse(activeCorridor.targetIso);
      if (Number.isFinite(parsedTarget)) {
        return parsedTarget;
      }
    }
    if (activeCorridor.windowStartIso && activeCorridor.windowEndIso) {
      const ws = Date.parse(activeCorridor.windowStartIso);
      const we = Date.parse(activeCorridor.windowEndIso);
      if (Number.isFinite(ws) && Number.isFinite(we)) {
        return Math.round((ws + we) / 2);
      }
    }
    const serverNow = Date.parse(activeCorridor.nowIso);
    return Number.isFinite(serverNow) ? serverNow : null;
  }, [
    activeCorridor.nowIso,
    activeCorridor.targetIso,
    activeCorridor.windowEndIso,
    activeCorridor.windowStartIso,
    isNowMode,
    nowMs,
  ]);

  const { isBarFiltered, showPinnedSection, primaryTrips, earlierTrips } =
    useMemo(
      () =>
        selectVisibleBlockTrips({
          allTrips: mergedTrips,
          regularTrips,
          selectedBar,
          blockAnchor,
          targetMs,
        }),
      [mergedTrips, blockAnchor, regularTrips, selectedBar, targetMs],
    );

  const visiblePrimaryTrips = isBarFiltered
    ? primaryTrips
    : primaryTrips.slice(0, visibleCount);
  const hasMorePrimary = !isBarFiltered && primaryTrips.length > visibleCount;
  const canLoadLater =
    !isBarFiltered &&
    !hasMorePrimary &&
    (visiblePrimaryTrips.length > 0 || earlierTrips.length > 0) &&
    Boolean(effectiveWindowEndDate && effectiveWindowEndHm);
  const earlierLabel =
    earlierTrips.length === 0
      ? ""
      : showEarlier
        ? `Hide earlier (${earlierTrips.length})`
        : earlierTrips.length === 1
          ? `Earlier in this block (${earlierTrips[0].depTimeHm})`
          : `Earlier in this block (${earlierTrips.length} · ${earlierTrips[0].depTimeHm}–${earlierTrips[earlierTrips.length - 1].depTimeHm})`;
  const tomorrowUk = addCalendarDays(activeCorridor.todayUk, 1);
  const corridorSlug = buildCorridorSlug(
    activeCorridor.from.name,
    activeCorridor.to.name,
  );

  const listSignature = useMemo(
    () =>
      [
        isBarFiltered ? selectedBar?.key ?? "" : "all",
        showEarlier ? "1" : "0",
        earlierTrips.length,
        showPinnedSection
          ? pinnedRouteTrips.map((t) => getTripAnchorId(t)).join(",")
          : "",
        visiblePrimaryTrips.map((t) => getTripAnchorId(t)).join(","),
      ].join("|"),
    [
      earlierTrips.length,
      isBarFiltered,
      pinnedRouteTrips,
      selectedBar?.key,
      showEarlier,
      showPinnedSection,
      visiblePrimaryTrips,
    ],
  );

  const { captureNow: captureScrollAnchor, skipNextAdjustment } =
    useTripListScrollAnchor({
      listRef: tripsListRef,
      stickyBarRef,
      listSignature,
    });

  const customWindowLabel = useMemo(() => {
    if (activeCorridor.windowStartHm && effectiveWindowEndHm) {
      const startPrefix =
        activeCorridor.windowStartDate &&
        activeCorridor.windowStartDate !== activeCorridor.todayUk
          ? formatCorridorDayPrefix(
              activeCorridor.windowStartDate,
              activeCorridor.todayUk,
            )
          : "";
      return `${startPrefix}${activeCorridor.windowStartHm}–${effectiveWindowEndHm}`;
    }
    return `${formatCorridorDayPrefix(activeCorridor.date, activeCorridor.todayUk)}${activeCorridor.atTime}`;
  }, [
    activeCorridor.atTime,
    activeCorridor.date,
    activeCorridor.todayUk,
    activeCorridor.windowStartDate,
    activeCorridor.windowStartHm,
    effectiveWindowEndHm,
  ]);

  async function handleBlockChange(next: CorridorBlockSelection) {
    skipNextAdjustment();
    const seq = ++reqSeqRef.current;
    fetchAbortRef.current?.abort();
    laterFetchAbortRef.current?.abort();
    laterFetchAbortRef.current = null;
    const ac = new AbortController();
    fetchAbortRef.current = ac;

    setExtraLaterTrips([]);
    setLaterCursor(null);
    setLoadingLater(false);
    setLaterEmptyNote(null);
    setShowEarlier(false);
    setVisibleCount(12);
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        from: corridor.from.code,
        to: corridor.to.code,
        date: next.date,
        at: next.atTime,
        mode: "block",
        anchor: next.anchor,
      });
      const res = await fetch(`/api/live/corridor?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (res.ok && seq === reqSeqRef.current) {
        const json = (await res.json()) as CorridorLiveTripsResult;
        const nextBars = buildCorridorTimeBars(json.trips);
        const autoSelected =
          next.autoSelectBar === "first" && nextBars.length > 0
            ? nextBars[0]
            : next.autoSelectBar === "last" && nextBars.length > 0
              ? nextBars[nextBars.length - 1]
              : null;
        const fetchedAt = Date.now();
        const nextScopeKey = `${json.from.code}:${json.to.code}:${json.date}:${json.atTime}:${next.mode === "now" ? "now" : "custom"}`;
        setCorridor(json);
        setIsNowMode(next.mode === "now");
        setManualFreshness({
          scopeKey: nextScopeKey,
          checkedAtMs: fetchedAt,
          updatedAtMs: null,
        });
        setSelectedBarState(
          autoSelected
            ? { key: autoSelected.key, fallbackBar: autoSelected }
            : null,
        );
        setVisibleCount(12);
        setScrollResetSeq((n) => n + 1);

        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          if (next.mode === "now") {
            url.searchParams.delete("date");
            url.searchParams.delete("at");
          } else {
            url.searchParams.set("date", autoSelected?.depDate ?? json.date);
            url.searchParams.set("at", autoSelected?.depTimeHm ?? json.atTime);
          }
          window.history.replaceState(null, "", url.toString());
        }
      }
    } catch {
      // Ignore aborted/transient network errors
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

  async function handleRefresh() {
    captureScrollAnchor();
    if (isNowMode) {
      await Promise.all(
        [
          refresh(),
          isViewingToday && serializedMissing ? refreshPinned() : null,
        ].filter((p): p is Promise<void> => p !== null),
      );
      return;
    }

    const seq = ++reqSeqRef.current;
    fetchAbortRef.current?.abort();
    const ac = new AbortController();
    fetchAbortRef.current = ac;
    setManualRefreshing(true);
    try {
      const sp = new URLSearchParams({
        from: corridor.from.code,
        to: corridor.to.code,
        date: corridor.date,
        at: corridor.atTime,
        mode: "block",
        anchor: corridor.blockAnchor ?? "center",
        _: String(Date.now()),
      });
      const corridorFetch = fetch(`/api/live/corridor?${sp.toString()}`, {
        cache: "no-store",
        signal: ac.signal,
      }).then(async (res) => {
        if (res.ok && !ac.signal.aborted && seq === reqSeqRef.current) {
          const json = (await res.json()) as CorridorLiveTripsResult;
          if (ac.signal.aborted || seq !== reqSeqRef.current) return;
          const refreshedBars = buildCorridorTimeBars(json.trips);
          const refreshedAt = Date.now();
          const dataChanged = json.hash !== corridor.hash;
          setCorridor(json);
          setManualFreshness((prev) => ({
            scopeKey: freshnessScopeKey,
            checkedAtMs: refreshedAt,
            updatedAtMs: dataChanged
              ? refreshedAt
              : prev && prev.scopeKey === freshnessScopeKey
                ? prev.updatedAtMs
                : null,
          }));
          setSelectedBarState((prev) => {
            if (!prev) return null;
            const hit = refreshedBars.find((b) => b.key === prev.key);
            return hit ? { key: hit.key, fallbackBar: hit } : prev;
          });
        }
      });
      await Promise.all(
        [
          corridorFetch,
          isViewingToday && serializedMissing ? refreshPinned() : null,
        ].filter((p): p is Promise<void> => p !== null),
      );
    } catch {
      // Ignore aborted/transient network errors
    } finally {
      if (seq === reqSeqRef.current) {
        setManualRefreshing(false);
      }
    }
  }

  function handleSelectBar(barKey: string | null) {
    skipNextAdjustment();
    if (!barKey) {
      setSelectedBarState(null);
      return;
    }
    const match = bars.find((b) => b.key === barKey) ?? null;
    setSelectedBarState(match ? { key: match.key, fallbackBar: match } : null);
  }

  async function handleLoadLater() {
    if (
      loading ||
      loadingLater ||
      !effectiveWindowEndDate ||
      !effectiveWindowEndHm
    ) {
      return;
    }
    const baseSeq = reqSeqRef.current;
    const currentPrimaryCount = primaryTrips.length;
    laterFetchAbortRef.current?.abort();
    const ac = new AbortController();
    laterFetchAbortRef.current = ac;
    setLoadingLater(true);
    setLaterEmptyNote(null);

    const fetchAfter = async (cursorDate: string, cursorHm: string) => {
      const sp = new URLSearchParams({
        from: corridor.from.code,
        to: corridor.to.code,
        date: cursorDate,
        at: cursorHm,
        mode: "block",
        anchor: "after",
      });
      const res = await fetch(`/api/live/corridor?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as CorridorLiveTripsResult;
    };

    try {
      const curMs = effectiveWindowEndIso
        ? Date.parse(effectiveWindowEndIso)
        : Number.NaN;
      let result = await fetchAfter(
        effectiveWindowEndDate,
        effectiveWindowEndHm,
      );
      if (!result || ac.signal.aborted || baseSeq !== reqSeqRef.current) return;

      if (
        result.trips.length === 0 &&
        result.windowEndDate &&
        result.windowEndHm
      ) {
        const nextEndMs = result.windowEndIso
          ? Date.parse(result.windowEndIso)
          : Number.NaN;
        if (
          Number.isFinite(nextEndMs) &&
          (!Number.isFinite(curMs) || nextEndMs > curMs)
        ) {
          const followUp = await fetchAfter(
            result.windowEndDate,
            result.windowEndHm,
          );
          if (followUp && !ac.signal.aborted && baseSeq === reqSeqRef.current) {
            result = followUp;
          }
        }
      }

      if (ac.signal.aborted || baseSeq !== reqSeqRef.current) return;

      const finalEndDate = result.windowEndDate;
      const finalEndHm = result.windowEndHm;
      if (finalEndDate && finalEndHm) {
        setLaterCursor({
          date: finalEndDate,
          hm: finalEndHm,
          iso: result.windowEndIso,
        });
      }

      if (result.trips.length > 0) {
        setExtraLaterTrips((prev) =>
          mergeCorridorTrips(result.trips, prev, activeWindowStartMs),
        );
        setVisibleCount((c) => Math.max(c, currentPrimaryCount + 12));
        setLaterEmptyNote(null);
      } else if (finalEndDate && finalEndHm) {
        setLaterEmptyNote(
          `No departures found up to ${formatCorridorDayPrefix(finalEndDate, activeCorridor.todayUk)}${finalEndHm}.`,
        );
      } else {
        setLaterEmptyNote("No later departures found.");
      }
    } catch {
      // Ignore aborted/transient network errors
    } finally {
      if (laterFetchAbortRef.current === ac) {
        laterFetchAbortRef.current = null;
        setLoadingLater(false);
      }
    }
  }

  return (
    <div ref={containerRef} className="space-y-5">
      <div className="space-y-2.5">
        <CorridorTimeBarChart
          todayUk={activeCorridor.todayUk}
          selectedDate={activeCorridor.date}
          selectedTime={activeCorridor.atTime}
          isNowMode={isNowMode}
          windowStartDate={activeCorridor.windowStartDate}
          windowStartHm={activeCorridor.windowStartHm}
          windowEndDate={effectiveWindowEndDate}
          windowEndHm={effectiveWindowEndHm}
          windowStartIso={activeCorridor.windowStartIso}
          windowEndIso={effectiveWindowEndIso}
          bars={bars}
          selectedBarKey={selectedBar?.key ?? null}
          onSelectBar={handleSelectBar}
          onSelectBlock={(next) => void handleBlockChange(next)}
          scrollResetSeq={scrollResetSeq}
          nowMs={nowMs}
          referenceMs={targetMs}
          loading={loading}
        />

        {activeCorridor.dayPeakSummary ? (
          <CorridorPeakSummary
            summary={activeCorridor.dayPeakSummary}
            onJumpToTime={(focusHm) =>
              void handleBlockChange({
                date: activeCorridor.date,
                atTime: focusHm,
                mode: "custom",
                anchor: "center",
              })
            }
          />
        ) : null}
      </div>

      <div className="space-y-3">
        <LiveStickyBar
          barRef={stickyBarRef}
          streaming={isNowMode && anyStreamEnabled}
          connected={anyConnected}
          polling={anyPolling}
          paused={anyPaused}
          refreshing={anyRefreshing}
          lastCheckedAtMs={lastCheckedAtMs}
          lastUpdatedAtMs={lastUpdatedAtMs}
          nowMs={nowMs}
          idleLabel={!isNowMode ? customWindowLabel : undefined}
          contextSlot={
            isBarFiltered && selectedBar ? (
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                · {selectedBar.depTimeHm}
              </span>
            ) : null
          }
          rightExtra={
            isBarFiltered && selectedBar ? (
              <button
                type="button"
                onClick={() => handleSelectBar(null)}
                className="cursor-pointer text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
              >
                Show all
              </button>
            ) : null
          }
          onRefresh={handleRefresh}
          refreshLabel="Refresh live departures"
        />

        <div ref={tripsListRef} className="space-y-5">
          {showPinnedSection && pinnedRouteTrips.length > 0 ? (
            <div className="space-y-2 border-l-2 border-l-[var(--train-ink)] pl-3">
              <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Pinned on this route</span>
              </p>
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {pinnedRouteTrips.map((trip) => (
                  <LiveTripCard
                    key={getTripAnchorId(trip)}
                    trip={trip}
                    nowMs={nowMs}
                    showRouteTitle={false}
                    showSaveButton
                  />
                ))}
              </div>
            </div>
          ) : null}

          {isBarFiltered && selectedBar ? (
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {selectedBar.trips.length === 1
                  ? `${selectedBar.depTimeHm} departure`
                  : `${selectedBar.depTimeHm} departures (${selectedBar.trips.length})`}
              </p>
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {visiblePrimaryTrips.map((trip) => (
                  <LiveTripCard
                    key={getTripAnchorId(trip)}
                    trip={trip}
                    nowMs={nowMs}
                    showRouteTitle={false}
                    showSaveButton
                  />
                ))}
              </div>
            </div>
          ) : visiblePrimaryTrips.length > 0 ? (
            <div className="space-y-5">
              {earlierTrips.length > 0 ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    aria-expanded={showEarlier}
                    aria-controls={earlierListId}
                    onClick={() => {
                      skipNextAdjustment();
                      setShowEarlier((prev) => !prev);
                    }}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                        showEarlier ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                    <span>{earlierLabel}</span>
                  </button>
                  {showEarlier ? (
                    <div
                      id={earlierListId}
                      className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]"
                    >
                      {earlierTrips.map((trip) => (
                        <LiveTripCard
                          key={getTripAnchorId(trip)}
                          trip={trip}
                          nowMs={nowMs}
                          showRouteTitle={false}
                          showSaveButton
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="space-y-2">
                {pinnedRouteTrips.length > 0 ||
                (showEarlier && earlierTrips.length > 0) ? (
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    {blockAnchor === "before"
                      ? "Departures in block"
                      : !isNowMode && blockAnchor === "center"
                        ? `Departures from ${activeCorridor.atTime}`
                        : "Upcoming departures"}
                  </p>
                ) : null}
                <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                  {visiblePrimaryTrips.map((trip) => (
                    <LiveTripCard
                      key={getTripAnchorId(trip)}
                      trip={trip}
                      nowMs={nowMs}
                      showRouteTitle={false}
                      showSaveButton
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : earlierTrips.length > 0 ? (
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Earlier in this block
              </p>
              <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
                {earlierTrips.map((trip) => (
                  <LiveTripCard
                    key={getTripAnchorId(trip)}
                    trip={trip}
                    nowMs={nowMs}
                    showRouteTitle={false}
                    showSaveButton
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-6 text-xs text-[var(--text-muted)]">
              <span>
                {activeCorridor.windowStartHm && activeCorridor.windowEndHm
                  ? pinnedRouteTrips.length > 0
                    ? `No other departures between ${activeCorridor.windowStartHm} and ${activeCorridor.windowEndHm}.`
                    : `No departures between ${activeCorridor.windowStartHm} and ${activeCorridor.windowEndHm}.`
                  : `No departures around ${activeCorridor.atTime} on ${activeCorridor.date}.`}
              </span>
              <button
                type="button"
                onClick={() =>
                  void handleBlockChange({
                    date: tomorrowUk,
                    atTime: "08:00",
                    mode: "custom",
                    anchor: "center",
                  })
                }
                className="inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] sm:min-h-8"
              >
                Tomorrow 08:00
              </button>
            </div>
          )}

          {hasMorePrimary ? (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 12)}
              className="inline-flex min-h-9 cursor-pointer items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              Show more ({primaryTrips.length - visibleCount})
            </button>
          ) : canLoadLater && effectiveWindowEndDate && effectiveWindowEndHm ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                disabled={loadingLater || loading}
                onClick={() => void handleLoadLater()}
                className="inline-flex min-h-9 cursor-pointer items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] disabled:cursor-default disabled:opacity-55"
              >
                {loadingLater
                  ? "Loading later departures…"
                  : `Later departures (from ${formatCorridorDayPrefix(effectiveWindowEndDate, activeCorridor.todayUk)}${effectiveWindowEndHm})`}
              </button>
              {laterEmptyNote ? (
                <span className="text-xs text-[var(--text-muted)]">
                  {laterEmptyNote}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {showHistoryLink ? (
        <div className="border-t border-[var(--border-subtle)] pt-4 text-xs">
          <Link
            href={`/crowding/${corridorSlug}/history`}
            className="font-medium text-[var(--text-primary)] hover:underline"
          >
            Route crowding history &amp; busiest departures →
          </Link>
        </div>
      ) : null}
    </div>
  );
}
