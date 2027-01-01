"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { ChevronDown, Pin } from "lucide-react";
import { addCalendarDays, getTodayUkDateStr } from "@/lib/rail/operators";
import {
  computeCorridorComparisonCues,
  formatAdjacentServiceCue,
} from "@/lib/commuter-cues";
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
  isTimeWithinWindow,
  mergeCorridorTrips,
  mergeSelectedBarIfMissing,
  patchCorridorTripsInPlace,
  selectVisibleBlockTrips,
} from "@/lib/corridor-timeline";
import {
  CORRIDOR_HISTORY_KEY_FIELD,
  clearCorridorReturnHandoff,
  ensureCurrentHistoryCorridorKey,
  loadCorridorViewSnapshot,
  loadLatestCorridorViewSnapshot,
  peekCorridorReturnHandoff,
  readCurrentHistoryCorridorKey,
  readUrlDateAndAt,
  replaceHistoryStatePreservingCustom,
  saveCorridorViewSnapshot,
  type CorridorViewModel,
  type CorridorWindowCursor,
} from "@/lib/corridor-view-state";
import {
  computeScrollAnchorDelta,
  getTripAnchorId,
} from "@/lib/live-trip-display";
import { LiveStickyBar, useTripListScrollAnchor } from "./LiveStickyBar";
import { LiveTripCard } from "./LiveTrainView";
import {
  CorridorTimeBarChart,
  type CorridorBlockSelection,
} from "./CorridorTimeBarChart";
import { CorridorPeakSummary } from "./CorridorPeakSummary";
import { useLiveStream } from "./useLiveStream";

const subscribeHydrated = () => () => {};

const UK_HM_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function getUkNowTimeHm(now: Date = new Date()): string {
  return UK_HM_FMT.format(now).replace(/^24:/, "00:");
}

function computeInitialTargetMs(
  corridor: CorridorLiveTripsResult,
  isNowMode: boolean,
): number | null {
  if (isNowMode) {
    const serverNow = Date.parse(corridor.nowIso);
    return Number.isFinite(serverNow) ? serverNow : null;
  }
  if (corridor.targetIso) {
    const parsedTarget = Date.parse(corridor.targetIso);
    if (Number.isFinite(parsedTarget)) {
      return parsedTarget;
    }
  }
  if (corridor.windowStartIso && corridor.windowEndIso) {
    const ws = Date.parse(corridor.windowStartIso);
    const we = Date.parse(corridor.windowEndIso);
    if (Number.isFinite(ws) && Number.isFinite(we)) {
      return Math.round((ws + we) / 2);
    }
  }
  const serverNow = Date.parse(corridor.nowIso);
  return Number.isFinite(serverNow) ? serverNow : null;
}

function captureWindowScrollAnchor(
  listEl: HTMLElement | null,
  stickyEl: HTMLElement | null,
): {
  scrollY: number;
  anchorTripId: string | null;
  anchorTripTop: number | null;
} {
  if (typeof window === "undefined") {
    return { scrollY: 0, anchorTripId: null, anchorTripTop: null };
  }
  const scrollY = window.scrollY;
  if (!listEl || scrollY <= 40) {
    return { scrollY, anchorTripId: null, anchorTripTop: null };
  }
  const minTop = Math.max(0, stickyEl?.getBoundingClientRect().bottom ?? 0);
  const listTop = listEl.getBoundingClientRect().top;
  if (listTop >= minTop - 8) {
    return { scrollY, anchorTripId: null, anchorTripTop: null };
  }
  const cards = listEl.querySelectorAll<HTMLElement>("[data-trip-anchor]");
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    if (rect.bottom > minTop + 12) {
      const id = card.dataset.tripAnchor;
      if (id) {
        return { scrollY, anchorTripId: id, anchorTripTop: rect.top };
      }
    }
  }
  return { scrollY, anchorTripId: null, anchorTripTop: null };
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
  initialSelectAt,
  showHistoryLink = true,
}: {
  initialCorridor: CorridorLiveTripsResult;
  initialPinnedTrips?: LiveTripSnapshot[];
  initialDate?: string | null;
  initialAtTime?: string | null;
  initialSelectAt?: string | null;
  showHistoryLink?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const tripsListRef = useRef<HTMLDivElement>(null);
  const reqSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const earlierFetchAbortRef = useRef<AbortController | null>(null);
  const laterFetchAbortRef = useRef<AbortController | null>(null);
  const historyKeyRef = useRef<string | null>(null);
  const latestChartScrollTopRef = useRef<number | null>(null);
  const latestWindowScrollYRef = useRef(0);
  const latestAnchorTripRef = useRef<{
    id: string | null;
    top: number | null;
  }>({ id: null, top: null });
  const hasSeededRefsFromSnapshotRef = useRef(false);
  const hasRestoredWindowScrollRef = useRef(false);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const earlierListId = useId();

  const isClient = useSyncExternalStore(
    subscribeHydrated,
    () => true,
    () => false,
  );
  const corridorPair = `${initialCorridor.from.code}:${initialCorridor.to.code}`;

  const defaultView = useMemo<CorridorViewModel>(() => {
    const defaultIsNow = !initialDate && !initialAtTime;
    let initialSelectedBar = null;
    if (initialSelectAt) {
      const initialBars = buildCorridorTimeBars(initialCorridor.trips);
      initialSelectedBar =
        initialBars.find(
          (b) =>
            b.depTimeHm === initialSelectAt &&
            (!initialDate || b.depDate === initialDate),
        ) ??
        initialBars.find((b) => b.depTimeHm === initialSelectAt) ??
        null;
    }
    return {
      corridor: initialCorridor,
      isNowMode: defaultIsNow,
      anchorTargetMs: computeInitialTargetMs(initialCorridor, defaultIsNow),
      extraEarlierTrips: [],
      earlierCursor: null,
      extraLaterTrips: [],
      laterCursor: null,
      selectedBarKey: initialSelectedBar?.key ?? null,
      selectedFallbackBar: initialSelectedBar,
      visibleCount: 12,
      showEarlier: false,
    };
  }, [initialAtTime, initialCorridor, initialDate, initialSelectAt]);

  const restoredSnapshot = useMemo(() => {
    if (!isClient) return null;
    const key = readCurrentHistoryCorridorKey();
    const { urlDate, urlAt } = readUrlDateAndAt();
    if (key) {
      return loadCorridorViewSnapshot({
        key,
        corridorPair,
        urlDate,
        urlAt,
      });
    }
    if (peekCorridorReturnHandoff(corridorPair)) {
      return loadLatestCorridorViewSnapshot(
        urlDate === null && urlAt === null
          ? { corridorPair }
          : { corridorPair, urlDate, urlAt },
      );
    }
    return null;
  }, [isClient, corridorPair]);

  const [localView, setLocalView] = useState<CorridorViewModel | null>(null);
  const view = localView ?? restoredSnapshot?.view ?? defaultView;
  const latestViewRef = useRef<CorridorViewModel>(defaultView);

  const updateView = useCallback(
    (updater: (cur: CorridorViewModel) => CorridorViewModel) => {
      setLocalView((prev) =>
        updater(prev ?? restoredSnapshot?.view ?? defaultView),
      );
    },
    [defaultView, restoredSnapshot],
  );

  const corridor = view.corridor;
  const isNowMode = view.isNowMode;
  const visibleCount = view.visibleCount;
  const showEarlier = view.showEarlier;

  const [loading, setLoading] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<{
    message: string;
    retry: () => void;
  } | null>(null);
  const [manualFreshness, setManualFreshness] = useState<{
    scopeKey: string;
    checkedAtMs: number;
    updatedAtMs: number | null;
  } | null>(null);
  const [scrollResetSeq, setScrollResetSeq] = useState(0);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierEmptyNote, setEarlierEmptyNote] = useState<string | null>(null);
  const [earlierAutoPaused, setEarlierAutoPaused] = useState(false);
  const [loadingLater, setLoadingLater] = useState(false);
  const [laterEmptyNote, setLaterEmptyNote] = useState<string | null>(null);
  const [laterAutoPaused, setLaterAutoPaused] = useState(false);
  const initialCorridorNowMs = useMemo(() => {
    const parsed = Date.parse(initialCorridor.nowIso);
    return Number.isFinite(parsed) ? parsed : undefined;
  }, [initialCorridor.nowIso]);
  const [mountTimeMs] = useState(() => initialCorridorNowMs ?? Date.now());
  const [liveClockMs, setLiveClockMs] = useState(
    () => initialCorridorNowMs ?? Date.now(),
  );

  useEffect(() => {
    const updateClock = () => {
      if (document.visibilityState === "visible") {
        setLiveClockMs(Date.now());
      }
    };
    const timer = window.setInterval(updateClock, 60_000);
    document.addEventListener("visibilitychange", updateClock);
    window.addEventListener("pageshow", updateClock);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", updateClock);
      window.removeEventListener("pageshow", updateClock);
    };
  }, []);
  const [fetchedPinnedBundle, setFetchedPinnedBundle] = useState<{
    key: string;
    trips: LiveTripSnapshot[];
    hash: string;
  } | null>(null);
  const [knownPinnedByKey, setKnownPinnedByKey] = useState<
    Record<string, LiveTripSnapshot>
  >(() => {
    const init: Record<string, LiveTripSnapshot> = {};
    for (const t of initialPinnedTrips) {
      init[t.tripKey] = t;
    }
    return init;
  });

  const persistSnapshotNow = useCallback(() => {
    if (persistTimerRef.current != null) {
      clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (typeof window === "undefined") return;
    const key = historyKeyRef.current ?? ensureCurrentHistoryCorridorKey();
    historyKeyRef.current = key;
    const { urlDate, urlAt } = readUrlDateAndAt();
    const currentView = latestViewRef.current;
    saveCorridorViewSnapshot({
      key,
      corridorPair: `${currentView.corridor.from.code}:${currentView.corridor.to.code}`,
      urlDate,
      urlAt,
      savedAtMs: Date.now(),
      view: currentView,
      chartScrollTop: latestChartScrollTopRef.current,
      windowScrollY: latestWindowScrollYRef.current,
      anchorTripId: latestAnchorTripRef.current.id,
      anchorTripTop: latestAnchorTripRef.current.top,
    });
  }, []);

  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current != null) {
      clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistSnapshotNow();
    }, 150);
  }, [persistSnapshotNow]);

  const handleChartScrollTopChange = useCallback(
    (scrollTop: number) => {
      latestChartScrollTopRef.current = scrollTop;
      schedulePersist();
    },
    [schedulePersist],
  );

  // Seed history key & persisted scroll refs before the view-persist effect runs
  useEffect(() => {
    if (!isClient) return;
    clearCorridorReturnHandoff();
    if (restoredSnapshot) {
      historyKeyRef.current = restoredSnapshot.key;
      if (readCurrentHistoryCorridorKey() !== restoredSnapshot.key) {
        let nextUrl: string | undefined;
        if (
          typeof window !== "undefined" &&
          (restoredSnapshot.urlDate || restoredSnapshot.urlAt)
        ) {
          const url = new URL(window.location.href);
          if (restoredSnapshot.urlDate) {
            url.searchParams.set("date", restoredSnapshot.urlDate);
          }
          if (restoredSnapshot.urlAt) {
            url.searchParams.set("at", restoredSnapshot.urlAt);
          }
          if (restoredSnapshot.view.selectedBarKey) {
            url.searchParams.set("sel", "1");
          } else {
            url.searchParams.delete("sel");
          }
          nextUrl = url.pathname + url.search + url.hash;
        }
        replaceHistoryStatePreservingCustom(
          { [CORRIDOR_HISTORY_KEY_FIELD]: restoredSnapshot.key },
          nextUrl,
        );
      }
    } else {
      historyKeyRef.current = ensureCurrentHistoryCorridorKey();
    }
    if (restoredSnapshot && !hasSeededRefsFromSnapshotRef.current) {
      hasSeededRefsFromSnapshotRef.current = true;
      latestChartScrollTopRef.current = restoredSnapshot.chartScrollTop;
      latestWindowScrollYRef.current = restoredSnapshot.windowScrollY;
      latestAnchorTripRef.current = {
        id: restoredSnapshot.anchorTripId,
        top: restoredSnapshot.anchorTripTop,
      };
    }
  }, [isClient, restoredSnapshot]);

  useEffect(() => {
    latestViewRef.current = view;
    if (!isClient) return;
    persistSnapshotNow();
  }, [isClient, persistSnapshotNow, view]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        // Skip scroll capture when CorridorLivePicker is hidden behind a sibling tab
        if (!containerRef.current || containerRef.current.offsetParent === null) {
          return;
        }
        const snap = captureWindowScrollAnchor(
          tripsListRef.current,
          stickyBarRef.current,
        );
        latestWindowScrollYRef.current = snap.scrollY;
        latestAnchorTripRef.current = {
          id: snap.anchorTripId,
          top: snap.anchorTripTop,
        };
        schedulePersist();
      });
    };
    const onPageHide = () => {
      persistSnapshotNow();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        persistSnapshotNow();
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      persistSnapshotNow();
    };
  }, [persistSnapshotNow, schedulePersist]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      earlierFetchAbortRef.current?.abort();
      earlierFetchAbortRef.current = null;
      laterFetchAbortRef.current?.abort();
      laterFetchAbortRef.current = null;
    };
  }, []);

  const store = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );

  const useEarlierCursor = useMemo(() => {
    if (!view.earlierCursor) return false;
    if (!corridor.windowStartIso) return true;
    if (!view.earlierCursor.iso) return false;
    const baseStartMs = Date.parse(corridor.windowStartIso);
    const cursorStartMs = Date.parse(view.earlierCursor.iso);
    return (
      Number.isFinite(cursorStartMs) &&
      (!Number.isFinite(baseStartMs) || cursorStartMs < baseStartMs)
    );
  }, [corridor.windowStartIso, view.earlierCursor]);

  const effectiveWindowStartDate = useEarlierCursor
    ? view.earlierCursor!.date
    : corridor.windowStartDate;
  const effectiveWindowStartHm = useEarlierCursor
    ? view.earlierCursor!.hm
    : corridor.windowStartHm;
  const effectiveWindowStartIso = useEarlierCursor
    ? (view.earlierCursor!.iso ?? corridor.windowStartIso)
    : corridor.windowStartIso;
  const effectiveWindowStartMs = useMemo(() => {
    if (!effectiveWindowStartIso) return null;
    const parsed = Date.parse(effectiveWindowStartIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [effectiveWindowStartIso]);

  const useLaterCursor = useMemo(() => {
    if (!view.laterCursor) return false;
    if (!corridor.windowEndIso) return true;
    if (!view.laterCursor.iso) return false;
    const baseEndMs = Date.parse(corridor.windowEndIso);
    const cursorEndMs = Date.parse(view.laterCursor.iso);
    return (
      Number.isFinite(cursorEndMs) &&
      (!Number.isFinite(baseEndMs) || cursorEndMs > baseEndMs)
    );
  }, [corridor.windowEndIso, view.laterCursor]);

  const effectiveWindowEndDate = useLaterCursor
    ? view.laterCursor!.date
    : corridor.windowEndDate;
  const effectiveWindowEndHm = useLaterCursor
    ? view.laterCursor!.hm
    : corridor.windowEndHm;
  const effectiveWindowEndIso = useLaterCursor
    ? (view.laterCursor!.iso ?? corridor.windowEndIso)
    : corridor.windowEndIso;
  const effectiveWindowEndMs = useMemo(() => {
    if (!effectiveWindowEndIso) return null;
    const parsed = Date.parse(effectiveWindowEndIso);
    return Number.isFinite(parsed) ? parsed : null;
  }, [effectiveWindowEndIso]);

  const baseMergedTrips = useMemo(() => {
    const withEarlier = mergeCorridorTrips(
      corridor.trips,
      view.extraEarlierTrips,
    );
    return mergeCorridorTrips(withEarlier, view.extraLaterTrips);
  }, [corridor.trips, view.extraEarlierTrips, view.extraLaterTrips]);

  const shouldStream =
    isNowMode &&
    corridor.date === corridor.todayUk &&
    (effectiveWindowEndMs == null ||
      mountTimeMs <= effectiveWindowEndMs + 30 * 60_000) &&
    baseMergedTrips.some(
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

  const activeCorridor = corridor;
  const isViewingToday = activeCorridor.date === activeCorridor.todayUk;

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
      const hit = matchTripInList(spec, baseMergedTrips);
      if (hit) {
        matched.set(savedTripKey(spec), hit);
      }
    }
    return matched;
  }, [baseMergedTrips, routePinnedSpecs]);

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
        const nextTrips = json.trips ?? [];
        setFetchedPinnedBundle({
          key: serializedMissing,
          trips: nextTrips,
          hash: json.hash ?? "empty",
        });
        if (nextTrips.length > 0) {
          setKnownPinnedByKey((prev) => {
            const next = { ...prev };
            for (const t of nextTrips) {
              next[t.tripKey] = t;
            }
            return next;
          });
        }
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
    const byKey = new Map<string, LiveTripSnapshot>();
    for (const t of initialPinnedForMissing) byKey.set(t.tripKey, t);
    for (const t of Object.values(knownPinnedByKey)) byKey.set(t.tripKey, t);
    if (fetchedPinnedBundle) {
      for (const t of fetchedPinnedBundle.trips) byKey.set(t.tripKey, t);
    }
    const preserved: LiveTripSnapshot[] = [];
    for (const spec of missingSpecs) {
      const hit = byKey.get(savedTripKey(spec));
      if (hit) preserved.push(hit);
    }
    return preserved;
  }, [
    fetchedPinnedBundle,
    initialPinnedForMissing,
    knownPinnedByKey,
    missingSpecs,
    serializedMissing,
  ]);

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

  const anyStreamEnabled = shouldStream || shouldStreamPinned;
  const anyConnected = connected || pinnedConnected;
  const anyPolling = !anyConnected && (polling || pinnedPolling);
  const anyPaused = !anyConnected && !anyPolling && (paused || pinnedPaused);
  const anyRefreshing = refreshing || pinnedRefreshing || manualRefreshing;
  const nowMs = Math.max(corridorNowMs, pinnedNowMs, liveClockMs);

  const isNowWindowActive =
    isNowMode &&
    (effectiveWindowStartMs != null && effectiveWindowEndMs != null
      ? isTimeWithinWindow(nowMs, effectiveWindowStartMs, effectiveWindowEndMs)
      : activeCorridor.date === activeCorridor.todayUk);

  const isNowAgedOut =
    isNowMode &&
    (effectiveWindowEndMs != null
      ? nowMs > effectiveWindowEndMs
      : getTodayUkDateStr(new Date(nowMs)) !== activeCorridor.date);

  const isStreamInRange =
    isNowMode &&
    activeCorridor.date === activeCorridor.todayUk &&
    (effectiveWindowEndMs == null ||
      nowMs <= effectiveWindowEndMs + 30 * 60_000) &&
    baseMergedTrips.some(
      (t) =>
        t.status === "live" ||
        t.status === "running" ||
        t.status === "scheduled",
    );

  const mergedTrips = useMemo(() => {
    if (
      isStreamInRange &&
      livePayload.corridor &&
      livePayload.corridor.hash !== corridor.hash
    ) {
      return patchCorridorTripsInPlace(
        baseMergedTrips,
        livePayload.corridor.trips,
        effectiveWindowStartMs,
        effectiveWindowEndMs,
      );
    }
    return baseMergedTrips;
  }, [
    baseMergedTrips,
    corridor.hash,
    effectiveWindowEndMs,
    effectiveWindowStartMs,
    isStreamInRange,
    livePayload.corridor,
  ]);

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

    for (const spec of routePinnedSpecs) {
      const hit = matchTripInList(spec, mergedTrips);
      if (hit) pushTrip(hit);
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
    isViewingToday,
    livePinnedPayload.trips,
    mergedTrips,
    missingSpecs,
    routePinnedSpecs,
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

  const activeManualFreshness =
    manualFreshness && manualFreshness.scopeKey === freshnessScopeKey
      ? manualFreshness
      : null;
  const lastCheckedAtMs = isNowWindowActive
    ? [corridorCheckedAtMs, pinnedCheckedAtMs, activeManualFreshness?.checkedAtMs]
        .filter((v): v is number => v != null && Number.isFinite(v))
        .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null)
    : activeManualFreshness?.checkedAtMs ?? initialCorridorNowMs ?? null;
  const lastUpdatedAtMs = isNowWindowActive
    ? [corridorUpdatedAtMs, pinnedUpdatedAtMs]
        .filter((v): v is number => v != null && Number.isFinite(v))
        .reduce<number | null>((max, v) => (max == null || v > max ? v : max), null)
    : activeManualFreshness?.updatedAtMs ?? null;

  const rawBars = useMemo(
    () => buildCorridorTimeBars(mergedTrips),
    [mergedTrips],
  );
  const bars = useMemo(
    () => mergeSelectedBarIfMissing(rawBars, view.selectedFallbackBar),
    [rawBars, view.selectedFallbackBar],
  );
  const selectedBar = useMemo(
    () =>
      view.selectedBarKey
        ? bars.find((b) => b.key === view.selectedBarKey) ?? null
        : null,
    [bars, view.selectedBarKey],
  );

  const blockAnchor = activeCorridor.blockAnchor ?? "center";
  const targetMs = view.anchorTargetMs;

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
  const comparisonCues = useMemo(
    () =>
      computeCorridorComparisonCues(
        [...pinnedRouteTrips, ...visiblePrimaryTrips],
        liveClockMs,
      ),
    [liveClockMs, pinnedRouteTrips, visiblePrimaryTrips],
  );
  const hasMorePrimary = !isBarFiltered && primaryTrips.length > visibleCount;
  const canLoadLaterFromList =
    !isBarFiltered &&
    !hasMorePrimary &&
    (visiblePrimaryTrips.length > 0 || earlierTrips.length > 0) &&
    Boolean(effectiveWindowEndDate && effectiveWindowEndHm);
  const loadedSpanMs =
    effectiveWindowStartMs != null && effectiveWindowEndMs != null
      ? Math.max(0, effectiveWindowEndMs - effectiveWindowStartMs)
      : 0;
  const withinAutoScrollCap =
    loadedSpanMs < 12 * 60 * 60_000 && bars.length < 120;
  const canLoadEarlier = Boolean(
    effectiveWindowStartDate && effectiveWindowStartHm,
  );
  const canAutoLoadEarlier =
    canLoadEarlier && !earlierAutoPaused && withinAutoScrollCap;
  const canLoadLaterOnChart = Boolean(
    effectiveWindowEndDate && effectiveWindowEndHm,
  );
  const canAutoLoadLater =
    canLoadLaterOnChart && !laterAutoPaused && withinAutoScrollCap;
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

  // Restore exact window scroll position (and fine-tune to anchored card) on Back navigation
  useLayoutEffect(() => {
    if (!isClient || !restoredSnapshot || hasRestoredWindowScrollRef.current) {
      return;
    }
    hasRestoredWindowScrollRef.current = true;
    skipNextAdjustment();

    let cancelled = false;
    const cancel = () => {
      cancelled = true;
    };

    const applyWindowRestore = () => {
      if (cancelled || typeof window === "undefined") return;
      window.scrollTo({
        top: restoredSnapshot.windowScrollY,
        behavior: "instant",
      });
      if (
        restoredSnapshot.anchorTripId &&
        restoredSnapshot.anchorTripTop != null &&
        restoredSnapshot.windowScrollY > 40 &&
        tripsListRef.current
      ) {
        const cards =
          tripsListRef.current.querySelectorAll<HTMLElement>(
            "[data-trip-anchor]",
          );
        for (const card of cards) {
          if (card.dataset.tripAnchor === restoredSnapshot.anchorTripId) {
            const delta = computeScrollAnchorDelta(
              restoredSnapshot.anchorTripTop,
              card.getBoundingClientRect().top,
            );
            if (delta !== 0) {
              window.scrollBy(0, delta);
            }
            break;
          }
        }
      }
    };

    applyWindowRestore();

    const userEvents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const evt of userEvents) {
      window.addEventListener(evt, cancel, { passive: true, once: true });
    }

    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) {
        applyWindowRestore();
      }
      for (const evt of userEvents) {
        window.removeEventListener(evt, cancel);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      for (const evt of userEvents) {
        window.removeEventListener(evt, cancel);
      }
    };
  }, [isClient, restoredSnapshot, skipNextAdjustment]);

  const customWindowLabel = useMemo(() => {
    if (effectiveWindowStartHm && effectiveWindowEndHm) {
      const startPrefix =
        effectiveWindowStartDate &&
        effectiveWindowStartDate !== activeCorridor.todayUk
          ? formatCorridorDayPrefix(
              effectiveWindowStartDate,
              activeCorridor.todayUk,
            )
          : "";
      return `${startPrefix}${effectiveWindowStartHm}–${effectiveWindowEndHm}`;
    }
    return `${formatCorridorDayPrefix(activeCorridor.date, activeCorridor.todayUk)}${activeCorridor.atTime}`;
  }, [
    activeCorridor.atTime,
    activeCorridor.date,
    activeCorridor.todayUk,
    effectiveWindowEndHm,
    effectiveWindowStartDate,
    effectiveWindowStartHm,
  ]);

  async function handleBlockChange(next: CorridorBlockSelection) {
    skipNextAdjustment();
    const seq = ++reqSeqRef.current;
    fetchAbortRef.current?.abort();
    earlierFetchAbortRef.current?.abort();
    earlierFetchAbortRef.current = null;
    laterFetchAbortRef.current?.abort();
    laterFetchAbortRef.current = null;
    const ac = new AbortController();
    fetchAbortRef.current = ac;

    setLoadingEarlier(false);
    setEarlierEmptyNote(null);
    setEarlierAutoPaused(false);
    setLoadingLater(false);
    setLaterEmptyNote(null);
    setLaterAutoPaused(false);
    setFetchError(null);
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
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      if (res.ok) {
        const json = (await res.json()) as CorridorLiveTripsResult;
        const nextBars = buildCorridorTimeBars(json.trips);
        const autoSelected =
          next.autoSelectBar === "first" && nextBars.length > 0
            ? nextBars[0]
            : next.autoSelectBar === "last" && nextBars.length > 0
              ? nextBars[nextBars.length - 1]
              : null;
        const fetchedAt = Date.now();
        const nextIsNow = next.mode === "now";
        const nextScopeKey = `${json.from.code}:${json.to.code}:${json.date}:${json.atTime}:${nextIsNow ? "now" : "custom"}`;
        const nextView: CorridorViewModel = {
          corridor: json,
          isNowMode: nextIsNow,
          anchorTargetMs: computeInitialTargetMs(json, nextIsNow),
          extraEarlierTrips: [],
          earlierCursor: null,
          extraLaterTrips: [],
          laterCursor: null,
          selectedBarKey: autoSelected?.key ?? null,
          selectedFallbackBar: autoSelected,
          visibleCount: 12,
          showEarlier: false,
        };
        latestChartScrollTopRef.current = null;
        latestViewRef.current = nextView;
        setLocalView(nextView);
        setManualFreshness({
          scopeKey: nextScopeKey,
          checkedAtMs: fetchedAt,
          updatedAtMs: null,
        });
        setScrollResetSeq((n) => n + 1);

        if (typeof window !== "undefined") {
          const url = new URL(window.location.href);
          if (nextIsNow) {
            url.searchParams.delete("date");
            url.searchParams.delete("at");
            url.searchParams.delete("sel");
          } else {
            url.searchParams.set("date", autoSelected?.depDate ?? json.date);
            url.searchParams.set("at", autoSelected?.depTimeHm ?? json.atTime);
            if (autoSelected) {
              url.searchParams.set("sel", "1");
            } else {
              url.searchParams.delete("sel");
            }
          }
          const key = historyKeyRef.current ?? ensureCurrentHistoryCorridorKey();
          historyKeyRef.current = key;
          replaceHistoryStatePreservingCustom(
            { [CORRIDOR_HISTORY_KEY_FIELD]: key },
            url.pathname + url.search + url.hash,
          );
        }
      } else {
        setFetchError({
          message: "Couldn't load that time window.",
          retry: () => void handleBlockChange(next),
        });
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setFetchError({
          message: "Couldn't load that time window.",
          retry: () => void handleBlockChange(next),
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }

  async function handleRefresh() {
    captureScrollAnchor();
    const seq = ++reqSeqRef.current;
    fetchAbortRef.current?.abort();
    const ac = new AbortController();
    fetchAbortRef.current = ac;
    setFetchError(null);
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
        if (ac.signal.aborted || seq !== reqSeqRef.current) return;
        if (!res.ok) {
          setFetchError({
            message: "Couldn't refresh departures.",
            retry: () => void handleRefresh(),
          });
          return;
        }
        const json = (await res.json()) as CorridorLiveTripsResult;
        if (ac.signal.aborted || seq !== reqSeqRef.current) return;
        const refreshedAt = Date.now();
        const dataChanged = json.hash !== corridor.hash;
        updateView((cur) => {
          const curStartMs = cur.corridor.windowStartIso
            ? Date.parse(cur.corridor.windowStartIso)
            : null;
          const curEndMs = cur.corridor.windowEndIso
            ? Date.parse(cur.corridor.windowEndIso)
            : null;
          const patchedCorridorTrips = patchCorridorTripsInPlace(
            cur.corridor.trips,
            json.trips,
            curStartMs,
            curEndMs,
          );
          const patchedEarlier = patchCorridorTripsInPlace(
            cur.extraEarlierTrips,
            json.trips,
          );
          const patchedLater = patchCorridorTripsInPlace(
            cur.extraLaterTrips,
            json.trips,
          );
          const allRefreshedBars = buildCorridorTimeBars(
            mergeCorridorTrips(
              mergeCorridorTrips(patchedCorridorTrips, patchedEarlier),
              patchedLater,
            ),
          );
          const nextFallback = cur.selectedBarKey
            ? (allRefreshedBars.find((b) => b.key === cur.selectedBarKey) ??
              cur.selectedFallbackBar)
            : null;
          return {
            ...cur,
            corridor: {
              ...cur.corridor,
              trips: patchedCorridorTrips,
              hash: json.hash,
              nowIso: json.nowIso,
              dayPeakSummary: json.dayPeakSummary ?? cur.corridor.dayPeakSummary,
            },
            extraEarlierTrips: patchedEarlier,
            extraLaterTrips: patchedLater,
            selectedFallbackBar: nextFallback,
          };
        });
        setManualFreshness((prev) => ({
          scopeKey: freshnessScopeKey,
          checkedAtMs: refreshedAt,
          updatedAtMs: dataChanged
            ? refreshedAt
            : prev && prev.scopeKey === freshnessScopeKey
              ? prev.updatedAtMs
              : null,
        }));
      });
      await Promise.all(
        [
          corridorFetch,
          isViewingToday && serializedMissing ? refreshPinned() : null,
        ].filter((p): p is Promise<void> => p !== null),
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setFetchError({
          message: "Couldn't refresh departures.",
          retry: () => void handleRefresh(),
        });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setManualRefreshing(false);
      }
    }
  }

  function handleSelectBar(barKey: string | null) {
    skipNextAdjustment();
    if (!barKey) {
      updateView((cur) => ({
        ...cur,
        selectedBarKey: null,
        selectedFallbackBar: null,
      }));
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("sel");
        if (view.isNowMode) {
          url.searchParams.delete("date");
          url.searchParams.delete("at");
        } else {
          url.searchParams.set("date", view.corridor.date);
          url.searchParams.set("at", view.corridor.atTime);
        }
        const key = historyKeyRef.current ?? ensureCurrentHistoryCorridorKey();
        historyKeyRef.current = key;
        replaceHistoryStatePreservingCustom(
          { [CORRIDOR_HISTORY_KEY_FIELD]: key },
          url.pathname + url.search + url.hash,
        );
      }
      return;
    }
    const match = bars.find((b) => b.key === barKey) ?? null;
    updateView((cur) => ({
      ...cur,
      selectedBarKey: match?.key ?? null,
      selectedFallbackBar: match,
    }));
    if (match && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("date", match.depDate);
      url.searchParams.set("at", match.depTimeHm);
      url.searchParams.set("sel", "1");
      const key = historyKeyRef.current ?? ensureCurrentHistoryCorridorKey();
      historyKeyRef.current = key;
      replaceHistoryStatePreservingCustom(
        { [CORRIDOR_HISTORY_KEY_FIELD]: key },
        url.pathname + url.search + url.hash,
      );
    }
  }

  async function handleLoadEarlier() {
    if (
      loading ||
      loadingEarlier ||
      !effectiveWindowStartDate ||
      !effectiveWindowStartHm
    ) {
      return;
    }
    const baseSeq = reqSeqRef.current;
    earlierFetchAbortRef.current?.abort();
    const ac = new AbortController();
    earlierFetchAbortRef.current = ac;
    setLoadingEarlier(true);
    setEarlierEmptyNote(null);
    setFetchError(null);

    const fetchBefore = async (cursorDate: string, cursorHm: string) => {
      const sp = new URLSearchParams({
        from: corridor.from.code,
        to: corridor.to.code,
        date: cursorDate,
        at: cursorHm,
        mode: "block",
        anchor: "before",
      });
      const res = await fetch(`/api/live/corridor?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (!res.ok) return null;
      return (await res.json()) as CorridorLiveTripsResult;
    };

    try {
      const curMs = effectiveWindowStartIso
        ? Date.parse(effectiveWindowStartIso)
        : Number.NaN;
      let result = await fetchBefore(
        effectiveWindowStartDate,
        effectiveWindowStartHm,
      );
      if (ac.signal.aborted || baseSeq !== reqSeqRef.current) return;
      if (!result) {
        setEarlierAutoPaused(true);
        setFetchError({
          message: "Couldn't load earlier departures.",
          retry: () => void handleLoadEarlier(),
        });
        return;
      }

      if (
        result.trips.length === 0 &&
        result.windowStartDate &&
        result.windowStartHm
      ) {
        const nextStartMs = result.windowStartIso
          ? Date.parse(result.windowStartIso)
          : Number.NaN;
        if (
          Number.isFinite(nextStartMs) &&
          (!Number.isFinite(curMs) || nextStartMs < curMs)
        ) {
          const followUp = await fetchBefore(
            result.windowStartDate,
            result.windowStartHm,
          );
          if (followUp && !ac.signal.aborted && baseSeq === reqSeqRef.current) {
            result = followUp;
          }
        }
      }

      if (ac.signal.aborted || baseSeq !== reqSeqRef.current) return;

      const finalStartDate = result.windowStartDate;
      const finalStartHm = result.windowStartHm;
      const nextCursor: CorridorWindowCursor | null =
        finalStartDate && finalStartHm
          ? {
              date: finalStartDate,
              hm: finalStartHm,
              iso: result.windowStartIso,
            }
          : null;

      if (result.trips.length > 0) {
        updateView((cur) => {
          const prevMerged = mergeCorridorTrips(
            cur.corridor.trips,
            cur.extraEarlierTrips,
          );
          const nextExtra = mergeCorridorTrips(
            result.trips,
            cur.extraEarlierTrips,
          );
          const nextMerged = mergeCorridorTrips(cur.corridor.trips, nextExtra);
          const addedCount = Math.max(0, nextMerged.length - prevMerged.length);
          const isCenter = (cur.corridor.blockAnchor ?? "center") === "center";
          return {
            ...cur,
            earlierCursor: nextCursor ?? cur.earlierCursor,
            extraEarlierTrips: nextExtra,
            visibleCount: isCenter
              ? cur.visibleCount
              : cur.visibleCount + addedCount,
          };
        });
        setEarlierEmptyNote(null);
        setEarlierAutoPaused(false);
      } else {
        if (nextCursor) {
          updateView((cur) => ({ ...cur, earlierCursor: nextCursor }));
        }
        setEarlierEmptyNote(
          finalStartDate && finalStartHm
            ? `No earlier departures back to ${formatCorridorDayPrefix(finalStartDate, activeCorridor.todayUk)}${finalStartHm}.`
            : "No earlier departures found.",
        );
        setEarlierAutoPaused(true);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError" && baseSeq === reqSeqRef.current) {
        setEarlierAutoPaused(true);
        setFetchError({
          message: "Couldn't load earlier departures.",
          retry: () => void handleLoadEarlier(),
        });
      }
    } finally {
      if (earlierFetchAbortRef.current === ac) {
        earlierFetchAbortRef.current = null;
        setLoadingEarlier(false);
      }
    }
  }

  async function handleLoadLater(source: "scroll" | "button" = "button") {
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
    setFetchError(null);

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
      if (ac.signal.aborted || baseSeq !== reqSeqRef.current) return;
      if (!result) {
        setLaterAutoPaused(true);
        setFetchError({
          message: "Couldn't load later departures.",
          retry: () => void handleLoadLater(source),
        });
        return;
      }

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
      const nextCursor: CorridorWindowCursor | null =
        finalEndDate && finalEndHm
          ? {
              date: finalEndDate,
              hm: finalEndHm,
              iso: result.windowEndIso,
            }
          : null;

      if (result.trips.length > 0) {
        updateView((cur) => ({
          ...cur,
          laterCursor: nextCursor ?? cur.laterCursor,
          extraLaterTrips: mergeCorridorTrips(
            result.trips,
            cur.extraLaterTrips,
          ),
          visibleCount:
            source === "button"
              ? Math.max(cur.visibleCount, currentPrimaryCount + 12)
              : cur.visibleCount,
        }));
        setLaterEmptyNote(null);
        setLaterAutoPaused(false);
      } else {
        if (nextCursor) {
          updateView((cur) => ({ ...cur, laterCursor: nextCursor }));
        }
        setLaterEmptyNote(
          finalEndDate && finalEndHm
            ? `No departures found up to ${formatCorridorDayPrefix(finalEndDate, activeCorridor.todayUk)}${finalEndHm}.`
            : "No later departures found.",
        );
        setLaterAutoPaused(true);
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError" && baseSeq === reqSeqRef.current) {
        setLaterAutoPaused(true);
        setFetchError({
          message: "Couldn't load later departures.",
          retry: () => void handleLoadLater(source),
        });
      }
    } finally {
      if (laterFetchAbortRef.current === ac) {
        laterFetchAbortRef.current = null;
        setLoadingLater(false);
      }
    }
  }

  return (
    <div
      ref={containerRef}
      onClickCapture={(e) => {
        const target = e.target as Element | null;
        if (target?.closest("a")) {
          const snap = captureWindowScrollAnchor(
            tripsListRef.current,
            stickyBarRef.current,
          );
          latestWindowScrollYRef.current = snap.scrollY;
          latestAnchorTripRef.current = {
            id: snap.anchorTripId,
            top: snap.anchorTripTop,
          };
          persistSnapshotNow();
        }
      }}
      className="space-y-5"
    >
      <div className="space-y-2.5">
        <CorridorTimeBarChart
          todayUk={activeCorridor.todayUk}
          selectedDate={activeCorridor.date}
          selectedTime={activeCorridor.atTime}
          isNowMode={isNowWindowActive}
          windowStartDate={effectiveWindowStartDate}
          windowStartHm={effectiveWindowStartHm}
          windowEndDate={effectiveWindowEndDate}
          windowEndHm={effectiveWindowEndHm}
          windowStartIso={effectiveWindowStartIso}
          windowEndIso={effectiveWindowEndIso}
          bars={bars}
          selectedBarKey={selectedBar?.key ?? null}
          onSelectBar={handleSelectBar}
          onSelectBlock={(next) => void handleBlockChange(next)}
          scrollResetSeq={scrollResetSeq}
          nowMs={nowMs}
          referenceMs={targetMs}
          loading={loading}
          onLoadEarlier={() => void handleLoadEarlier()}
          onLoadLater={() => void handleLoadLater("scroll")}
          loadingEarlier={loadingEarlier}
          loadingLater={loadingLater}
          canLoadEarlier={canLoadEarlier}
          canLoadLater={canLoadLaterOnChart}
          canAutoLoadEarlier={canAutoLoadEarlier}
          canAutoLoadLater={canAutoLoadLater}
          earlierNote={earlierEmptyNote}
          laterNote={laterEmptyNote}
          initialScrollTop={restoredSnapshot?.chartScrollTop ?? null}
          onScrollTopChange={handleChartScrollTopChange}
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
          streaming={isStreamInRange && anyStreamEnabled}
          connected={anyConnected}
          polling={anyPolling}
          paused={anyPaused}
          refreshing={anyRefreshing}
          lastCheckedAtMs={lastCheckedAtMs}
          lastUpdatedAtMs={lastUpdatedAtMs}
          nowMs={nowMs}
          idleLabel={!isStreamInRange || !isNowWindowActive ? customWindowLabel : undefined}
          contextSlot={
            isBarFiltered && selectedBar ? (
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                · {selectedBar.depTimeHm}
              </span>
            ) : null
          }
          rightExtra={
            (isBarFiltered && selectedBar) || isNowAgedOut ? (
              <div className="flex items-center gap-3">
                {isNowAgedOut ? (
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      void handleBlockChange({
                        date: getTodayUkDateStr(now),
                        atTime: getUkNowTimeHm(now),
                        mode: "now",
                        anchor: "center",
                      });
                    }}
                    className="cursor-pointer text-xs font-medium text-[var(--text-primary)] underline-offset-2 hover:underline"
                  >
                    Jump to now
                  </button>
                ) : null}
                {isBarFiltered && selectedBar ? (
                  <button
                    type="button"
                    onClick={() => handleSelectBar(null)}
                    className="cursor-pointer text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] hover:underline"
                  >
                    Show all
                  </button>
                ) : null}
              </div>
            ) : null
          }
          onRefresh={handleRefresh}
          refreshLabel="Refresh live departures"
        />

        {fetchError ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]"
          >
            <span>{fetchError.message}</span>
            <button
              type="button"
              onClick={fetchError.retry}
              className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        ) : null}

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
                    cue={comparisonCues.get(getTripAnchorId(trip))}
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
                    cue={comparisonCues.get(getTripAnchorId(trip))}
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
                      updateView((cur) => ({
                        ...cur,
                        showEarlier: !cur.showEarlier,
                      }));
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
            (() => {
              const adjacent = activeCorridor.adjacentServices ?? null;
              const adjacentText = formatAdjacentServiceCue(
                adjacent,
                activeCorridor.todayUk,
                nowMs,
              );
              const nextDate = adjacent?.nextDepartureDate ?? tomorrowUk;
              const nextHm = adjacent?.nextDepartureHm ?? "08:00";
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-6 text-xs text-[var(--text-muted)]">
                  <span>
                    {adjacentText ??
                      (activeCorridor.windowStartHm && activeCorridor.windowEndHm
                        ? pinnedRouteTrips.length > 0
                          ? `No other departures between ${activeCorridor.windowStartHm} and ${activeCorridor.windowEndHm}.`
                          : `No departures between ${activeCorridor.windowStartHm} and ${activeCorridor.windowEndHm}.`
                        : `No departures around ${activeCorridor.atTime} on ${activeCorridor.date}.`)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleBlockChange({
                        date: nextDate,
                        atTime: nextHm,
                        mode: "custom",
                        anchor: "center",
                      })
                    }
                    className="inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--train-border)] sm:min-h-8"
                  >
                    {adjacent?.nextDepartureHm
                      ? `Next train ${adjacent.nextDepartureHm}`
                      : "Tomorrow 08:00"}
                  </button>
                </div>
              );
            })()
          )}

          {hasMorePrimary ? (
            <button
              type="button"
              onClick={() =>
                updateView((cur) => ({
                  ...cur,
                  visibleCount: cur.visibleCount + 12,
                }))
              }
              className="inline-flex min-h-9 cursor-pointer items-center text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
            >
              Show more ({primaryTrips.length - visibleCount})
            </button>
          ) : canLoadLaterFromList && effectiveWindowEndDate && effectiveWindowEndHm ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                disabled={loadingLater || loading}
                onClick={() => void handleLoadLater("button")}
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
