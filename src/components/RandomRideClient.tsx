"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type HTMLAttributes,
} from "react";
import Link from "next/link";
import {
  Compass,
  Copy,
  History,
  MapPin,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { RandomRideArena } from "@/components/RandomRideArena";
import { StationCombobox, type StationOption } from "@/components/StationCombobox";
import type { RandomRidePoolResponse } from "@/lib/queries/random-ride";
import { buildCorridorSlug } from "@/lib/saved-rail";
import { railAudio } from "@/lib/rail/rail-audio";
import { replaceUrlParams } from "@/lib/url-state";
import {
  computeStageDelays,
  DEFAULT_SPEED_ID,
  encodeRandomRideShareUrl,
  generateRailSeed,
  generateRideRollPlan,
  getSpeedOption,
  SPEED_OPTIONS,
  type ConnectionFilter,
  type DurationBucket,
  type RandomRideCandidate,
  type RandomRideMode,
  type RideRollPlan,
  type SectorFilter,
} from "@/lib/rail/random-ride-engine";

interface RideHistoryEntry {
  id: string;
  timestamp: number;
  seed: string;
  mode: RandomRideMode;
  originCode: string;
  originName: string;
  destCode: string;
  destName: string;
  operatorShortName: string;
  tocCode: string;
  avgDurationMin: number | null;
  changes?: number;
  viaName?: string | null;
}

const STORAGE_SPEED_KEY = "raily_random_ride_speed";
const STORAGE_MUTED_KEY = "raily_random_ride_muted";
const STORAGE_HISTORY_KEY = "raily_random_ride_history";
const STORAGE_EVENT = "raily-random-ride-storage";

const CONNECTION_OPTIONS: Array<{ id: ConnectionFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "direct", label: "Direct" },
  { id: "multi", label: "Multi-leg" },
];

const DURATION_OPTIONS: Array<{ id: DurationBucket; label: string }> = [
  { id: "all", label: "Any" },
  { id: "short", label: "<45m" },
  { id: "medium", label: "45m–2.5h" },
  { id: "long", label: "2.5h+" },
];

const SECTOR_OPTIONS: Array<{ id: SectorFilter; label: string }> = [
  { id: "all", label: "All UK" },
  { id: "long_distance", label: "InterCity" },
  { id: "regional", label: "Regional" },
  { id: "lse", label: "L&SE" },
  { id: "scotland", label: "Scotland" },
];

const QUICK_HUB_STATIONS: StationOption[] = [
  { code: "PAD", name: "London Paddington", crs: "PAD" },
  { code: "EUS", name: "London Euston", crs: "EUS" },
  { code: "KGX", name: "London King's Cross", crs: "KGX" },
  { code: "MAN", name: "Manchester Piccadilly", crs: "MAN" },
  { code: "BHM", name: "Birmingham New Street", crs: "BHM" },
  { code: "EDB", name: "Edinburgh Waverley", crs: "EDB" },
  { code: "YRK", name: "York", crs: "YRK" },
  { code: "BRI", name: "Bristol Temple Meads", crs: "BRI" },
];

function subscribeLocalPrefs(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(STORAGE_EVENT, callback);
  };
}

function notifyLocalPrefsChanged(): void {
  window.dispatchEvent(new Event(STORAGE_EVENT));
}

function readStoredString(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface RandomRideClientProps {
  initialPool: RandomRidePoolResponse;
  initialMode: RandomRideMode;
  initialDuration: DurationBucket;
  initialSector: SectorFilter;
  initialConnections: ConnectionFilter;
  initialLiveOnly: boolean;
  initialSeed: string;
  initialPick?: string | null;
  hasExplicitSeed?: boolean;
  initialSpeedId: string;
  popularStations: StationOption[];
}

export function RandomRideClient({
  initialPool,
  initialMode,
  initialDuration,
  initialSector,
  initialConnections,
  initialLiveOnly,
  initialSeed,
  initialPick = null,
  hasExplicitSeed = false,
  initialSpeedId,
  popularStations,
}: RandomRideClientProps) {
  const [mode, setMode] = useState<RandomRideMode>(initialMode);
  const [originStation, setOriginStation] = useState<StationOption | null>(
    initialPool.originStation,
  );
  const [originQuery, setOriginQuery] = useState<string>(
    initialPool.originStation?.name ?? "",
  );
  const [duration, setDuration] = useState<DurationBucket>(initialDuration);
  const [sector, setSector] = useState<SectorFilter>(initialSector);
  const [connections, setConnections] =
    useState<ConnectionFilter>(initialConnections);
  const [liveOnly, setLiveOnly] = useState<boolean>(initialLiveOnly);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(
    initialDuration !== "all" ||
      initialSector !== "all" ||
      initialConnections !== "all" ||
      initialLiveOnly,
  );

  const [pool, setPool] = useState<RandomRidePoolResponse>(initialPool);
  const [loadingPool, setLoadingPool] = useState(false);

  const [seed, setSeed] = useState<string>(initialSeed);
  const [speedOverride, setSpeedOverride] = useState<string | null>(
    initialSpeedId !== DEFAULT_SPEED_ID ? initialSpeedId : null,
  );

  const storedSpeed = useSyncExternalStore(
    subscribeLocalPrefs,
    () => readStoredString(STORAGE_SPEED_KEY),
    () => null,
  );
  const speedId = useMemo(() => {
    if (speedOverride && SPEED_OPTIONS.some((opt) => opt.id === speedOverride)) {
      return speedOverride;
    }
    if (storedSpeed && SPEED_OPTIONS.some((opt) => opt.id === storedSpeed)) {
      return storedSpeed;
    }
    return initialSpeedId || DEFAULT_SPEED_ID;
  }, [speedOverride, storedSpeed, initialSpeedId]);

  const isMuted = useSyncExternalStore(
    subscribeLocalPrefs,
    () => readStoredString(STORAGE_MUTED_KEY) === "true",
    () => false,
  );

  const rawHistoryJson = useSyncExternalStore(
    subscribeLocalPrefs,
    () => readStoredString(STORAGE_HISTORY_KEY),
    () => null,
  );

  const history = useMemo<RideHistoryEntry[]>(() => {
    if (!rawHistoryJson) return [];
    try {
      const parsed = JSON.parse(rawHistoryJson) as RideHistoryEntry[];
      return Array.isArray(parsed) ? parsed.slice(0, 15) : [];
    } catch {
      return [];
    }
  }, [rawHistoryJson]);

  const initialRevealedPlan = useMemo(() => {
    if (
      !hasExplicitSeed ||
      initialPool.candidates.length === 0
    ) {
      return null;
    }
    return generateRideRollPlan(
      initialPool.candidates,
      initialSeed,
      12,
      initialPick,
    );
  }, [hasExplicitSeed, initialPick, initialPool.candidates, initialSeed]);

  const [plan, setPlan] = useState<RideRollPlan | null>(initialRevealedPlan);
  const [isRolling, setIsRolling] = useState(false);
  const [currentStageIndex, setCurrentStageIndex] = useState(
    initialRevealedPlan ? initialRevealedPlan.stages.length - 1 : 0,
  );
  const [hasCompletedRoll, setHasCompletedRoll] = useState(
    Boolean(initialRevealedPlan),
  );

  const syncRideUrl = useCallback(
    (next: {
      mode: RandomRideMode;
      from: string | null;
      duration: DurationBucket;
      sector: SectorFilter;
      connections: ConnectionFilter;
      liveOnly: boolean;
      seed?: string | null;
      pick?: string | null;
      speed?: string | null;
    }) => {
      replaceUrlParams({
        mode: next.mode === "from" && next.from ? "from" : null,
        from: next.mode === "from" && next.from ? next.from : null,
        duration: next.duration !== "all" ? next.duration : null,
        sector: next.sector !== "all" ? next.sector : null,
        conn: next.connections !== "all" ? next.connections : null,
        live: next.liveOnly ? "1" : null,
        seed: next.pick && next.seed?.trim() ? next.seed.trim() : null,
        pick: next.pick?.trim() || null,
        speed:
          next.speed && next.speed !== DEFAULT_SPEED_ID ? next.speed : null,
      });
    },
    [],
  );

  const [statusMessage, setStatusMessage] = useState<string>("");
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poolAbortRef = useRef<AbortController | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  const clearRollTimers = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    railAudio.setMuted(isMuted);
  }, [isMuted]);

  useEffect(() => {
    return () => {
      clearRollTimers();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      poolAbortRef.current?.abort();
    };
  }, [clearRollTimers]);

  const notifyStatus = useCallback((msg: string, showToast = true) => {
    setStatusMessage(msg);
    if (showToast) {
      setToastMessage(msg);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
      }, 2800);
    }
  }, []);

  // Roving tabindex fallback for role="toolbar" when native focusgroup is unsupported
  useEffect(() => {
    const bar = toolbarRef.current;
    if (!bar || typeof HTMLElement === "undefined") return;
    if ("focusGroup" in HTMLElement.prototype) return;

    const getItems = () =>
      Array.from(
        bar.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      );

    const items = getItems();
    items.forEach((btn, idx) => {
      btn.tabIndex = idx === 0 ? 0 : -1;
    });

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLButtonElement)) return;
      const currentItems = getItems();
      if (!currentItems.includes(target)) return;
      currentItems.forEach((btn) => {
        btn.tabIndex = btn === target ? 0 : -1;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const currentItems = getItems();
      if (currentItems.length === 0) return;
      const activeIdx = currentItems.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      if (activeIdx === -1) return;

      const rtl = getComputedStyle(bar).direction === "rtl";
      const forward = rtl ? -1 : 1;
      let nextIdx: number | null = null;

      if (e.key === "ArrowRight") {
        nextIdx =
          (activeIdx + forward + currentItems.length) % currentItems.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx =
          (activeIdx - forward + currentItems.length) % currentItems.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else if (e.key === "End") {
        nextIdx = currentItems.length - 1;
      }

      if (nextIdx !== null) {
        e.preventDefault();
        currentItems.forEach((btn, idx) => {
          btn.tabIndex = idx === nextIdx ? 0 : -1;
        });
        currentItems[nextIdx]?.focus();
      }
    };

    bar.addEventListener("focusin", handleFocusIn);
    bar.addEventListener("keydown", handleKeyDown);
    return () => {
      bar.removeEventListener("focusin", handleFocusIn);
      bar.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const refreshPool = useCallback(
    (
      nextMode: RandomRideMode,
      nextOrigin: StationOption | null,
      nextDuration: DurationBucket,
      nextSector: SectorFilter,
      nextConnections: ConnectionFilter,
      nextLiveOnly: boolean,
    ) => {
      poolAbortRef.current?.abort();
      clearRollTimers();
      setIsRolling(false);
      setHasCompletedRoll(false);
      setPlan(null);
      setCurrentStageIndex(0);
      syncRideUrl({
        mode: nextMode,
        from: nextMode === "from" ? nextOrigin?.code ?? null : null,
        duration: nextDuration,
        sector: nextSector,
        connections: nextConnections,
        liveOnly: nextLiveOnly,
        seed: null,
        pick: null,
        speed: speedId,
      });

      if (nextMode === "from" && !nextOrigin) {
        setPool({
          mode: "from",
          originStation: null,
          source: "network",
          liveCount: 0,
          networkCount: 0,
          totalMatching: 0,
          candidates: [],
        });
        setLoadingPool(false);
        return;
      }

      const controller = new AbortController();
      poolAbortRef.current = controller;

      const params = new URLSearchParams();
      params.set("mode", nextMode);
      if (nextMode === "from" && nextOrigin) {
        params.set("from", nextOrigin.code);
      }
      if (nextDuration !== "all") params.set("duration", nextDuration);
      if (nextSector !== "all") params.set("sector", nextSector);
      if (nextConnections !== "all") params.set("conn", nextConnections);
      if (nextLiveOnly) params.set("live", "1");

      setLoadingPool(true);
      fetch(`/api/random-ride?${params.toString()}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error("Failed to fetch routes");
          return (await res.json()) as RandomRidePoolResponse;
        })
        .then((nextPool) => {
          setPool(nextPool);
        })
        .catch((err) => {
          if ((err as Error).name !== "AbortError") {
            notifyStatus("Could not refresh routes. Try again.", true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoadingPool(false);
          }
        });
    },
    [clearRollTimers, notifyStatus, speedId, syncRideUrl],
  );

  const speedOption = useMemo(() => getSpeedOption(speedId), [speedId]);
  const isManualMode = speedOption.totalMs === -1;

  const appendHistory = useCallback(
    (winner: RandomRideCandidate, usedSeed: string, usedMode: RandomRideMode) => {
      const entry: RideHistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        seed: usedSeed,
        mode: usedMode,
        originCode: winner.originCode,
        originName: winner.originName,
        destCode: winner.destCode,
        destName: winner.destName,
        operatorShortName: winner.operatorShortName,
        tocCode: winner.tocCode,
        avgDurationMin: winner.avgDurationMin,
        changes: winner.changes,
        viaName: winner.viaNames[0] ?? null,
      };
      const next = [entry, ...history].slice(0, 15);
      try {
        window.localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
        notifyLocalPrefsChanged();
      } catch {
        // Ignore storage errors
      }
    },
    [history],
  );

  const executeRollWithSeed = useCallback(
    (targetSeed: string, pinnedWinnerId?: string | null) => {
      if (pool.candidates.length === 0) {
        notifyStatus("No matching routes in pool to roll.", true);
        return;
      }

      clearRollTimers();
      railAudio.playClick();

      const nextPlan = generateRideRollPlan(
        pool.candidates,
        targetSeed,
        12,
        pinnedWinnerId,
      );
      if (!nextPlan) return;

      const commitCompletedUrl = () => {
        syncRideUrl({
          mode,
          from: mode === "from" ? originStation?.code ?? null : null,
          duration,
          sector,
          connections,
          liveOnly,
          seed: targetSeed,
          pick: nextPlan.winner.id,
          speed: speedId,
        });
      };

      setPlan(nextPlan);
      const totalMs = speedOption.totalMs;

      // Instant reveal
      if (totalMs === 0 || nextPlan.stages.length <= 1) {
        setCurrentStageIndex(nextPlan.stages.length - 1);
        setIsRolling(false);
        setHasCompletedRoll(true);
        commitCompletedUrl();
        railAudio.playStationChime();
        appendHistory(nextPlan.winner, targetSeed, mode);
        notifyStatus(
          `Selected ride: ${nextPlan.winner.originName} to ${nextPlan.winner.destName}`,
          false,
        );
        return;
      }

      // Manual stepping
      if (totalMs === -1) {
        setCurrentStageIndex(0);
        setIsRolling(true);
        setHasCompletedRoll(false);
        railAudio.playFlapTick(0.85);
        return;
      }

      // Timed departure board elimination
      setCurrentStageIndex(0);
      setIsRolling(true);
      setHasCompletedRoll(false);

      const delays = computeStageDelays(nextPlan.stages, totalMs, targetSeed);
      const regularCount = Math.max(1, nextPlan.stages.length - 2);

      nextPlan.stages.forEach((stage, idx) => {
        if (idx === 0) return;
        const delayMs = delays[idx] ?? idx * 500;

        const timer = setTimeout(() => {
          setCurrentStageIndex(idx);

          if (stage.isWinnerLocked || idx === nextPlan.stages.length - 1) {
            setIsRolling(false);
            setHasCompletedRoll(true);
            commitCompletedUrl();
            railAudio.playStationChime();
            appendHistory(nextPlan.winner, targetSeed, mode);
            notifyStatus(
              `Destination locked: ${nextPlan.winner.originName} to ${nextPlan.winner.destName}`,
              false,
            );
          } else if (stage.isFinalShowdown) {
            railAudio.playSignalPulse();
          } else {
            const pitch = 0.85 + (idx / regularCount) * 1.1;
            railAudio.playFlapTick(pitch);
          }
        }, delayMs);

        timersRef.current.push(timer);
      });
    },
    [
      pool.candidates,
      clearRollTimers,
      speedOption.totalMs,
      appendHistory,
      mode,
      originStation,
      duration,
      sector,
      connections,
      liveOnly,
      speedId,
      syncRideUrl,
      notifyStatus,
    ],
  );

  const handleStartRoll = useCallback(() => {
    let targetSeed = seed.trim() || generateRailSeed();
    if (hasCompletedRoll || !seed.trim()) {
      targetSeed = generateRailSeed();
      setSeed(targetSeed);
    }
    executeRollWithSeed(targetSeed);
  }, [seed, hasCompletedRoll, executeRollWithSeed]);

  const handleReplaySeed = useCallback(
    (overrideSeed?: string, pinnedWinnerId?: string | null) => {
      const targetSeed =
        overrideSeed?.trim() || seed.trim() || generateRailSeed();
      setSeed(targetSeed);
      const effectivePin =
        pinnedWinnerId !== undefined
          ? pinnedWinnerId
          : !overrideSeed && plan?.winner
            ? plan.winner.id
            : null;
      executeRollWithSeed(targetSeed, effectivePin);
    },
    [seed, plan, executeRollWithSeed],
  );

  const handleSkipToReveal = useCallback(() => {
    if (!plan) return;
    clearRollTimers();
    setCurrentStageIndex(plan.stages.length - 1);
    setIsRolling(false);
    setHasCompletedRoll(true);
    syncRideUrl({
      mode,
      from: mode === "from" ? originStation?.code ?? null : null,
      duration,
      sector,
      connections,
      liveOnly,
      seed,
      pick: plan.winner.id,
      speed: speedId,
    });
    railAudio.playStationChime();
    appendHistory(plan.winner, seed, mode);
    notifyStatus(
      `Destination locked: ${plan.winner.originName} to ${plan.winner.destName}`,
      false,
    );
  }, [
    plan,
    clearRollTimers,
    appendHistory,
    seed,
    mode,
    originStation,
    duration,
    sector,
    connections,
    liveOnly,
    speedId,
    syncRideUrl,
    notifyStatus,
  ]);

  const handleNextManualStep = useCallback(() => {
    if (!plan) return;
    const nextIdx = currentStageIndex + 1;
    if (nextIdx >= plan.stages.length) return;

    setCurrentStageIndex(nextIdx);
    const stage = plan.stages[nextIdx];
    const regularCount = Math.max(1, plan.stages.length - 2);

    if (stage.isWinnerLocked || nextIdx === plan.stages.length - 1) {
      setIsRolling(false);
      setHasCompletedRoll(true);
      syncRideUrl({
        mode,
        from: mode === "from" ? originStation?.code ?? null : null,
        duration,
        sector,
        connections,
        liveOnly,
        seed,
        pick: plan.winner.id,
        speed: speedId,
      });
      railAudio.playStationChime();
      appendHistory(plan.winner, seed, mode);
      notifyStatus(
        `Destination locked: ${plan.winner.originName} to ${plan.winner.destName}`,
        false,
      );
    } else if (stage.isFinalShowdown) {
      railAudio.playSignalPulse();
    } else {
      railAudio.playFlapTick(0.85 + (nextIdx / regularCount) * 1.1);
    }
  }, [
    plan,
    currentStageIndex,
    appendHistory,
    seed,
    mode,
    originStation,
    duration,
    sector,
    connections,
    liveOnly,
    speedId,
    syncRideUrl,
    notifyStatus,
  ]);

  const handlePrevManualStep = useCallback(() => {
    if (!plan || currentStageIndex <= 0) return;
    railAudio.playClick();
    setCurrentStageIndex((prev) => Math.max(0, prev - 1));
  }, [plan, currentStageIndex]);

  const handleSelectSpeed = useCallback(
    (nextId: string) => {
      railAudio.playClick();
      setSpeedOverride(nextId);
      try {
        window.localStorage.setItem(STORAGE_SPEED_KEY, nextId);
        notifyLocalPrefsChanged();
      } catch {
        // Ignore storage errors
      }
      syncRideUrl({
        mode,
        from: mode === "from" ? originStation?.code ?? null : null,
        duration,
        sector,
        connections,
        liveOnly,
        seed: hasCompletedRoll ? seed : null,
        pick: hasCompletedRoll && plan?.winner ? plan.winner.id : null,
        speed: nextId,
      });
    },
    [
      mode,
      originStation,
      duration,
      sector,
      connections,
      liveOnly,
      hasCompletedRoll,
      seed,
      plan,
      syncRideUrl,
    ],
  );

  const handleToggleMute = useCallback(() => {
    const next = !isMuted;
    railAudio.setMuted(next);
    if (!next) railAudio.playClick();
    try {
      window.localStorage.setItem(STORAGE_MUTED_KEY, String(next));
      notifyLocalPrefsChanged();
    } catch {
      // Ignore storage errors
    }
    notifyStatus(next ? "Sound effects muted" : "Sound effects enabled", false);
  }, [isMuted, notifyStatus]);

  const handleShareRide = useCallback(async () => {
    const shareUrl = encodeRandomRideShareUrl(
      typeof window !== "undefined"
        ? window.location.href
        : "https://raily.co.uk/random-ride",
      {
        mode,
        from: mode === "from" ? originStation?.code ?? null : null,
        duration,
        sector,
        connections,
        liveOnly,
        seed,
        pick: plan?.winner ? plan.winner.id : null,
        speed: speedId,
      },
    );

    try {
      if (navigator.share) {
        await navigator.share({
          title: "Random UK Rail Ride | raily.co.uk",
          text: plan?.winner
            ? `Random Ride picked ${plan.winner.originName} → ${plan.winner.destName} (${seed})`
            : `Try this Random UK Rail Ride seed: ${seed}`,
          url: shareUrl,
        });
        notifyStatus("Share dialog opened", false);
        return;
      }
    } catch {
      // Fall back to clipboard copy if navigator.share is dismissed or unsupported
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      notifyStatus("Shareable ride link copied to clipboard", true);
    } catch {
      notifyStatus("Could not copy link automatically", true);
    }
  }, [
    mode,
    originStation,
    duration,
    sector,
    connections,
    liveOnly,
    seed,
    speedId,
    plan,
    notifyStatus,
  ]);

  const handleCopySeed = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(seed);
      notifyStatus(`Copied seed ${seed}`, true);
    } catch {
      notifyStatus("Could not copy seed", true);
    }
  }, [seed, notifyStatus]);

  const handleResetFilters = useCallback(() => {
    railAudio.playClick();
    setDuration("all");
    setSector("all");
    setConnections("all");
    setLiveOnly(false);
    refreshPool(mode, originStation, "all", "all", "all", false);
  }, [mode, originStation, refreshPool]);

  const handleDisableLiveOnly = useCallback(() => {
    railAudio.playClick();
    setLiveOnly(false);
    refreshPool(mode, originStation, duration, sector, connections, false);
  }, [mode, originStation, duration, sector, connections, refreshPool]);

  const handleClearHistory = useCallback(() => {
    try {
      window.localStorage.removeItem(STORAGE_HISTORY_KEY);
      notifyLocalPrefsChanged();
    } catch {
      // Ignore storage errors
    }
    notifyStatus("Cleared recent rides", false);
  }, [notifyStatus]);

  // Global keyboard shortcuts (never hijack native interactive elements)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.tagName === "BUTTON" ||
          active.tagName === "A" ||
          active.getAttribute("role") === "combobox" ||
          active.closest("dialog[open]"))
      ) {
        return;
      }

      if (e.code === "Space" || e.key === " ") {
        if (pool.candidates.length === 0 && !isRolling) return;
        e.preventDefault();
        if (isRolling && !hasCompletedRoll) {
          if (isManualMode) {
            handleNextManualStep();
          } else {
            handleSkipToReveal();
          }
        } else {
          handleStartRoll();
        }
        return;
      }

      if (e.key === "ArrowRight") {
        if (isRolling && !hasCompletedRoll && isManualMode) {
          e.preventDefault();
          handleNextManualStep();
        }
        return;
      }

      if (e.key === "ArrowLeft") {
        if (isRolling && !hasCompletedRoll && isManualMode) {
          e.preventDefault();
          handlePrevManualStep();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    pool.candidates.length,
    isRolling,
    hasCompletedRoll,
    isManualMode,
    handleStartRoll,
    handleSkipToReveal,
    handleNextManualStep,
    handlePrevManualStep,
  ]);

  const hubChoices = useMemo(() => {
    if (popularStations.length >= 6) {
      return popularStations.slice(0, 8);
    }
    return QUICK_HUB_STATIONS;
  }, [popularStations]);

  const poolSummaryLabel = useMemo(() => {
    if (loadingPool) return "Loading routes...";
    if (liveOnly) {
      return `${pool.candidates.length} live ${
        pool.candidates.length === 1 ? "route" : "routes"
      } ready`;
    }
    if (pool.liveCount > 0 && pool.networkCount > 0) {
      return `${pool.candidates.length} routes ready · ${pool.liveCount} live, ${pool.networkCount} network`;
    }
    return `${pool.candidates.length} ${
      pool.candidates.length === 1 ? "route" : "routes"
    } ready`;
  }, [loadingPool, liveOnly, pool.candidates.length, pool.liveCount, pool.networkCount]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (connections !== "all") count += 1;
    if (duration !== "all") count += 1;
    if (sector !== "all") count += 1;
    if (liveOnly) count += 1;
    return count;
  }, [connections, duration, sector, liveOnly]);

  const activeFilterBadges = useMemo(() => {
    const badges: Array<{ key: string; label: string }> = [];
    if (connections !== "all") {
      badges.push({
        key: "conn",
        label: connections === "direct" ? "Direct only" : "Multi-leg only",
      });
    }
    if (duration !== "all") {
      const opt = DURATION_OPTIONS.find((o) => o.id === duration);
      if (opt) badges.push({ key: "dur", label: opt.label });
    }
    if (sector !== "all") {
      const opt = SECTOR_OPTIONS.find((o) => o.id === sector);
      if (opt) badges.push({ key: "sec", label: opt.label });
    }
    if (liveOnly) {
      badges.push({ key: "live", label: "Live routes only" });
    }
    return badges;
  }, [connections, duration, sector, liveOnly]);

  return (
    <div className="space-y-5">
      {/* Centralized accessible live status region */}
      <p role="status" className="sr-only-status">
        {statusMessage}
      </p>

      {/* Visual toast notification */}
      {toastMessage ? (
        <div
          aria-hidden="true"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom,0px))] left-4 right-4 z-40 rounded-[3px] border border-[var(--border-subtle)] bg-[#0B1320] px-4 py-2.5 text-center text-xs font-semibold text-white shadow-lg sm:bottom-5 sm:left-auto sm:right-5 sm:text-left"
        >
          {toastMessage}
        </div>
      ) : null}

      {/* Cohesive Control Panel */}
      <div className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5">
        {/* Top Bar: Mode Switcher + Speed/Audio/Filters Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Random ride mode"
            className="grid w-full grid-cols-2 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5 sm:inline-flex sm:w-auto"
          >
            <button
              type="button"
              aria-pressed={mode === "any"}
              onClick={() => {
                railAudio.playClick();
                setMode("any");
                refreshPool(
                  "any",
                  originStation,
                  duration,
                  sector,
                  connections,
                  liveOnly,
                );
              }}
              className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[2px] px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 sm:gap-2 sm:px-3.5 ${
                mode === "any"
                  ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Anywhere in Britain</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === "from"}
              onClick={() => {
                railAudio.playClick();
                setMode("from");
                refreshPool(
                  "from",
                  originStation,
                  duration,
                  sector,
                  connections,
                  liveOnly,
                );
              }}
              className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[2px] px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 sm:gap-2 sm:px-3.5 ${
                mode === "from"
                  ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">From a Station</span>
            </button>
          </div>

          <div
            ref={toolbarRef}
            role="toolbar"
            aria-label="Randomiser controls"
            {...({ focusgroup: "toolbar wrap" } as HTMLAttributes<HTMLDivElement>)}
            className="flex flex-wrap items-center gap-2"
          >
            <div
              role="group"
              aria-label="Elimination speed"
              className="inline-flex flex-wrap items-center gap-0.5 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5"
            >
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={speedId === opt.id}
                  title={`${opt.label} reveal speed`}
                  onClick={() => handleSelectSpeed(opt.id)}
                  className="rail-toolbar-btn min-h-8 min-w-8 rounded-[2px] px-2.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {opt.badge}
                </button>
              ))}
            </div>

            <span
              role="separator"
              aria-orientation="vertical"
              className="hidden h-5 w-px bg-[var(--border-subtle)] sm:inline-block"
            />

            <div role="group" aria-label="Audio and filters" className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Sound effects"
                aria-pressed={!isMuted}
                title={isMuted ? "Unmute sound effects" : "Mute sound effects"}
                onClick={handleToggleMute}
                className="rail-toolbar-btn inline-flex min-h-9 min-w-9 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                {isMuted ? (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="random-ride-filters"
                onClick={() => {
                  railAudio.playClick();
                  setFiltersOpen((prev) => !prev);
                }}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-[3px] border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                  filtersOpen || activeFilterCount > 0
                    ? "border-[var(--rail-blue)] bg-[var(--rail-blue-tint)] text-[var(--rail-blue)]"
                    : "border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Filters</span>
                {activeFilterCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-[2px] bg-[var(--rail-blue)] px-1 font-mono text-[10px] font-bold text-[var(--on-rail-blue)]">
                    {activeFilterCount}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
        </div>

        {/* Starting Station Row (only when mode === "from") */}
        {mode === "from" ? (
          <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full lg:max-w-sm">
              <StationCombobox
                name="from"
                label="Starting station"
                placeholder="Any UK station — e.g. Whitby, York, or PAD"
                value={originStation}
                query={originQuery}
                onQueryChange={(next) => setOriginQuery(next)}
                onSelect={(st) => {
                  setOriginStation(st);
                  if (st) setOriginQuery(st.name);
                  refreshPool(
                    "from",
                    st,
                    duration,
                    sector,
                    connections,
                    liveOnly,
                  );
                }}
                popularStations={hubChoices}
                compact
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                Quick hubs:
              </span>
              {hubChoices.map((st) => {
                const isSelected = originStation?.code === st.code;
                return (
                  <button
                    key={st.code}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      railAudio.playClick();
                      setOriginStation(st);
                      setOriginQuery(st.name);
                      refreshPool(
                        "from",
                        st,
                        duration,
                        sector,
                        connections,
                        liveOnly,
                      );
                    }}
                    className={`min-h-8 rounded-[2px] border px-2.5 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
                      isSelected
                        ? "border-[var(--rail-blue)] bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:border-[var(--rail-blue)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {st.crs ?? st.name}
                    {st.crs ? ` · ${st.name.replace(/^London\s+/, "")}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Active filter summary strip when collapsed */}
        {!filtersOpen && activeFilterBadges.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Active:
              </span>
              {activeFilterBadges.map((b) => (
                <span
                  key={b.key}
                  className="rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                >
                  {b.label}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--rail-blue)] hover:underline"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Clear filters</span>
            </button>
          </div>
        ) : null}

        {/* Collapsible Filters & Seed Panel */}
        {filtersOpen ? (
          <div
            id="random-ride-filters"
            className="space-y-4 border-t border-[var(--border-subtle)] pt-4"
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {/* 1. Connections */}
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Connections
                </p>
                <div className="inline-flex flex-wrap gap-1 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5">
                  {CONNECTION_OPTIONS.map((opt) => {
                    const active = connections === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          railAudio.playClick();
                          setConnections(opt.id);
                          refreshPool(
                            mode,
                            originStation,
                            duration,
                            sector,
                            opt.id,
                            liveOnly,
                          );
                        }}
                        className={`min-h-9 rounded-[2px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-7 ${
                          active
                            ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Journey Length */}
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Journey length
                </p>
                <div className="inline-flex flex-wrap gap-1 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5">
                  {DURATION_OPTIONS.map((opt) => {
                    const active = duration === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          railAudio.playClick();
                          setDuration(opt.id);
                          refreshPool(
                            mode,
                            originStation,
                            opt.id,
                            sector,
                            connections,
                            liveOnly,
                          );
                        }}
                        className={`min-h-9 rounded-[2px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-7 ${
                          active
                            ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Rail Sector */}
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Rail sector
                </p>
                <div className="inline-flex flex-wrap gap-1 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-page)] p-0.5">
                  {SECTOR_OPTIONS.map((opt) => {
                    const active = sector === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          railAudio.playClick();
                          setSector(opt.id);
                          refreshPool(
                            mode,
                            originStation,
                            duration,
                            opt.id,
                            connections,
                            liveOnly,
                          );
                        }}
                        className={`min-h-9 rounded-[2px] px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-7 ${
                          active
                            ? "bg-[var(--rail-blue)] text-[var(--on-rail-blue)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Source & Seed */}
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[var(--text-muted)]">
                  Source &amp; seed
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={liveOnly}
                    onClick={() => {
                      railAudio.playClick();
                      const nextLive = !liveOnly;
                      setLiveOnly(nextLive);
                      refreshPool(
                        mode,
                        originStation,
                        duration,
                        sector,
                        connections,
                        nextLive,
                      );
                    }}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-[3px] border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] sm:min-h-8 ${
                      liveOnly
                        ? "border-[var(--signal-green)] bg-[var(--signal-green)] text-[var(--on-rail-blue)]"
                        : "border-[var(--border-control)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Live routes only</span>
                  </button>

                  <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)]">
                    <label htmlFor="random-ride-seed" className="sr-only">
                      Randomiser seed
                    </label>
                    <input
                      id="random-ride-seed"
                      type="text"
                      value={seed}
                      onChange={(e) => setSeed(e.target.value)}
                      spellCheck={false}
                      autoCapitalize="none"
                      aria-label="Randomiser seed"
                      className="min-h-10 min-w-0 flex-1 bg-transparent px-2.5 font-mono text-base text-[var(--text-primary)] focus:outline-none sm:min-h-8 sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        railAudio.playClick();
                        setSeed(generateRailSeed());
                      }}
                      aria-label="Generate new seed"
                      title="New random seed"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleCopySeed}
                      aria-label="Copy seed"
                      title="Copy seed"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    pool.liveCount > 0
                      ? "bg-[var(--signal-green)]"
                      : "bg-[var(--rail-blue)]"
                  }`}
                />
                <span>{poolSummaryLabel}</span>
              </span>

              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="font-semibold text-[var(--rail-blue)] hover:underline"
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {/* Collapsing Departure Board Arena */}
      <RandomRideArena
        mode={mode}
        originName={originStation?.name ?? null}
        poolCount={pool.candidates.length}
        loadingPool={loadingPool}
        liveOnly={liveOnly}
        plan={plan}
        isRolling={isRolling}
        isManualMode={isManualMode}
        currentStageIndex={currentStageIndex}
        hasCompletedRoll={hasCompletedRoll}
        seed={seed}
        onStartRoll={handleStartRoll}
        onReplaySeed={() => handleReplaySeed()}
        onSkipToReveal={handleSkipToReveal}
        onNextManualStep={handleNextManualStep}
        onPrevManualStep={handlePrevManualStep}
        onShareRide={handleShareRide}
        onResetFilters={handleResetFilters}
        onDisableLiveOnly={handleDisableLiveOnly}
        onSwitchToAny={() => {
          railAudio.playClick();
          setMode("any");
          refreshPool(
            "any",
            originStation,
            duration,
            sector,
            connections,
            liveOnly,
          );
        }}
      />

      {/* Recent Rides History */}
      {history.length > 0 ? (
        <section
          aria-label="Recent random rides"
          className="rounded-[3px] border border-[var(--border-subtle)] border-t-2 border-t-[var(--border-strong)] bg-[var(--bg-surface)] p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Recent Random Rides
              </h2>
            </div>
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex min-h-8 items-center gap-1 rounded-[2px] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>

          <ul className="mt-3 divide-y divide-[var(--border-subtle)]">
            {history.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="font-medium text-[var(--text-primary)]">
                    {item.originName} ({item.originCode}) → {item.destName} (
                    {item.destCode})
                    {item.changes && item.changes > 0 && item.viaName
                      ? ` · via ${item.viaName}`
                      : ""}
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {item.operatorShortName} · Seed: {item.seed}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleReplaySeed(
                        item.seed,
                        `${item.originCode}:${item.destCode}`,
                      )
                    }
                    className="rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Replay
                  </button>
                  <Link
                    href={
                      item.changes && item.changes > 0
                        ? `/journey?from=${encodeURIComponent(item.originCode)}&to=${encodeURIComponent(item.destCode)}`
                        : `/crowding/${buildCorridorSlug(item.originName, item.destName)}`
                    }
                    className="rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 py-1 font-semibold text-[var(--text-primary)] hover:underline"
                  >
                    {item.changes && item.changes > 0 ? "Check trains" : "Live crowding"}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
