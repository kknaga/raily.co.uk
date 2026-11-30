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
  RefreshCw,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { RandomRideArena } from "@/components/RandomRideArena";
import { StationCombobox, type StationOption } from "@/components/StationCombobox";
import type { RandomRidePoolResponse } from "@/lib/queries/random-ride";
import { railAudio } from "@/lib/rail/rail-audio";
import {
  computeStageDelays,
  DEFAULT_SPEED_ID,
  encodeRandomRideShareUrl,
  generateRailSeed,
  generateRideRollPlan,
  getSpeedOption,
  SPEED_OPTIONS,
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
}

const STORAGE_SPEED_KEY = "raily_random_ride_speed";
const STORAGE_MUTED_KEY = "raily_random_ride_muted";
const STORAGE_HISTORY_KEY = "raily_random_ride_history";
const STORAGE_EVENT = "raily-random-ride-storage";

const DURATION_OPTIONS: Array<{ id: DurationBucket; label: string }> = [
  { id: "all", label: "Any length" },
  { id: "short", label: "Quick Hop (<45m)" },
  { id: "medium", label: "Day Trip (45m–2.5h)" },
  { id: "long", label: "Epic (2.5h+)" },
];

const SECTOR_OPTIONS: Array<{ id: SectorFilter; label: string }> = [
  { id: "all", label: "All UK" },
  { id: "long_distance", label: "InterCity" },
  { id: "regional", label: "Regional" },
  { id: "lse", label: "London & SE" },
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
  initialSeed: string;
  initialSpeedId: string;
  popularStations: StationOption[];
}

export function RandomRideClient({
  initialPool,
  initialMode,
  initialDuration,
  initialSector,
  initialSeed,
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

  const [plan, setPlan] = useState<RideRollPlan | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const [currentStageIndex, setCurrentStageIndex] = useState(0);
  const [hasCompletedRoll, setHasCompletedRoll] = useState(false);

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
    ) => {
      poolAbortRef.current?.abort();
      clearRollTimers();
      setIsRolling(false);
      setHasCompletedRoll(false);
      setPlan(null);
      setCurrentStageIndex(0);

      if (nextMode === "from" && !nextOrigin) {
        setPool({
          mode: "from",
          originStation: null,
          source: "curated",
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
    [clearRollTimers, notifyStatus],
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
    (targetSeed: string) => {
      if (pool.candidates.length === 0) {
        notifyStatus("No matching routes in pool to roll.", true);
        return;
      }

      clearRollTimers();
      railAudio.playClick();

      const nextPlan = generateRideRollPlan(pool.candidates, targetSeed, 12);
      if (!nextPlan) return;

      setPlan(nextPlan);
      const totalMs = speedOption.totalMs;

      // Instant reveal
      if (totalMs === 0 || nextPlan.stages.length <= 1) {
        setCurrentStageIndex(nextPlan.stages.length - 1);
        setIsRolling(false);
        setHasCompletedRoll(true);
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
    (overrideSeed?: string) => {
      const targetSeed =
        overrideSeed?.trim() || seed.trim() || generateRailSeed();
      setSeed(targetSeed);
      executeRollWithSeed(targetSeed);
    },
    [seed, executeRollWithSeed],
  );

  const handleSkipToReveal = useCallback(() => {
    if (!plan) return;
    clearRollTimers();
    setCurrentStageIndex(plan.stages.length - 1);
    setIsRolling(false);
    setHasCompletedRoll(true);
    railAudio.playStationChime();
    appendHistory(plan.winner, seed, mode);
    notifyStatus(
      `Destination locked: ${plan.winner.originName} to ${plan.winner.destName}`,
      false,
    );
  }, [plan, clearRollTimers, appendHistory, seed, mode, notifyStatus]);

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
  }, [plan, currentStageIndex, appendHistory, seed, mode, notifyStatus]);

  const handlePrevManualStep = useCallback(() => {
    if (!plan || currentStageIndex <= 0) return;
    railAudio.playClick();
    setCurrentStageIndex((prev) => Math.max(0, prev - 1));
  }, [plan, currentStageIndex]);

  const handleSelectSpeed = useCallback((nextId: string) => {
    railAudio.playClick();
    setSpeedOverride(nextId);
    try {
      window.localStorage.setItem(STORAGE_SPEED_KEY, nextId);
      notifyLocalPrefsChanged();
    } catch {
      // Ignore storage errors
    }
  }, []);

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
        seed,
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
  }, [mode, originStation, duration, sector, seed, speedId, plan, notifyStatus]);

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
    refreshPool(mode, originStation, "all", "all");
  }, [mode, originStation, refreshPool]);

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

  return (
    <div className="space-y-6">
      {/* Centralized accessible live status region */}
      <p role="status" className="sr-only-status">
        {statusMessage}
      </p>

      {/* Visual toast notification */}
      {toastMessage ? (
        <div
          aria-hidden="true"
          className="fixed bottom-5 right-5 z-40 rounded-xl border border-[var(--border-subtle)] bg-[#0B1320] px-4 py-2.5 text-xs font-semibold text-white shadow-lg"
        >
          {toastMessage}
        </div>
      ) : null}

      {/* Setup & Mode Controls Card */}
      <div className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Mode Switcher */}
          <div
            role="group"
            aria-label="Random ride mode"
            className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-1"
          >
            <button
              type="button"
              aria-pressed={mode === "any"}
              onClick={() => {
                railAudio.playClick();
                setMode("any");
                refreshPool("any", originStation, duration, sector);
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA] ${
                mode === "any"
                  ? "bg-[#003875] text-white dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Anywhere in Britain</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === "from"}
              onClick={() => {
                railAudio.playClick();
                setMode("from");
                refreshPool("from", originStation, duration, sector);
              }}
              className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA] ${
                mode === "from"
                  ? "bg-[#003875] text-white dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Start From a Station</span>
            </button>
          </div>

          {/* Pool source pill */}
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-1 font-medium">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  pool.source === "live" ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              <span>
                {loadingPool
                  ? "Loading routes..."
                  : `${pool.totalMatching} matching ${
                      pool.totalMatching === 1 ? "route" : "routes"
                    } (${pool.source === "live" ? "live network" : "curated"})`}
              </span>
            </span>
          </div>
        </div>

        {/* Starting Station Picker (when mode === "from") */}
        {mode === "from" ? (
          <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)]/60 p-4">
            <div className="max-w-md">
              <StationCombobox
                name="from"
                label="Starting station"
                placeholder="e.g. London Paddington, York, or MAN"
                value={originStation}
                query={originQuery}
                onQueryChange={(next) => setOriginQuery(next)}
                onSelect={(st) => {
                  setOriginStation(st);
                  if (st) setOriginQuery(st.name);
                  refreshPool("from", st, duration, sector);
                }}
                popularStations={hubChoices}
                compact
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--text-muted)]">Quick hubs:</span>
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
                      refreshPool("from", st, duration, sector);
                    }}
                    className={`min-h-8 rounded-full border px-2.5 py-1 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA] ${
                      isSelected
                        ? "border-[#003875] bg-[#003875] text-white dark:border-[#60A5FA] dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {st.name}
                    {st.crs ? ` (${st.crs})` : ""}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Filters Row */}
        <div className="grid gap-3 border-t border-[var(--border-subtle)] pt-4 lg:grid-cols-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Length:
            </span>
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
                    refreshPool(mode, originStation, opt.id, sector);
                  }}
                  className={`min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA] ${
                    active
                      ? "border-[#003875] bg-[#003875] text-white dark:border-[#60A5FA] dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Sector:
            </span>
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
                    refreshPool(mode, originStation, duration, opt.id);
                  }}
                  className={`min-h-8 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA] ${
                    active
                      ? "border-[#003875] bg-[#003875] text-white dark:border-[#60A5FA] dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Speed & Audio Toolbar + Seed Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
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
              className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] p-1"
            >
              {SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={speedId === opt.id}
                  title={`${opt.label} reveal speed`}
                  onClick={() => handleSelectSpeed(opt.id)}
                  className="rail-toolbar-btn min-h-8 min-w-8 rounded-lg px-2.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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

            <div role="group" aria-label="Audio">
              <button
                type="button"
                aria-label="Sound effects"
                aria-pressed={!isMuted}
                title="Toggle sound effects"
                onClick={handleToggleMute}
                className="rail-toolbar-btn inline-flex min-h-9 min-w-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                {isMuted ? (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isMuted ? "Muted" : "Sound On"}</span>
              </button>
            </div>
          </div>

          {/* Seed Input & Actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            <label
              htmlFor="random-ride-seed"
              className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
            >
              Seed
            </label>
            <input
              id="random-ride-seed"
              type="text"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              spellCheck={false}
              autoCapitalize="none"
              className="min-h-9 w-44 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[#003875] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#003875] dark:focus:border-[#60A5FA] dark:focus-visible:outline-[#60A5FA]"
            />
            <button
              type="button"
              onClick={() => {
                railAudio.playClick();
                setSeed(generateRailSeed());
              }}
              aria-label="Generate new seed"
              title="New random seed"
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleCopySeed}
              aria-label="Copy seed"
              title="Copy seed"
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Collapsing Departure Board Arena */}
      <RandomRideArena
        mode={mode}
        originName={originStation?.name ?? null}
        poolCount={pool.candidates.length}
        loadingPool={loadingPool}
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
        onSwitchToAny={() => {
          railAudio.playClick();
          setMode("any");
          refreshPool("any", originStation, duration, sector);
        }}
      />

      {/* Recent Rides History */}
      {history.length > 0 ? (
        <section
          aria-label="Recent random rides"
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recent Random Rides
              </h2>
            </div>
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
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
                  </p>
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {item.operatorShortName} · Seed: {item.seed}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleReplaySeed(item.seed)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Replay
                  </button>
                  <Link
                    href={`/journey?from=${encodeURIComponent(item.originCode)}&to=${encodeURIComponent(item.destCode)}`}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 py-1 font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
                  >
                    Check trains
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
