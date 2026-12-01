"use client";

import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Compass,
  Dices,
  ExternalLink,
  GitBranch,
  RotateCcw,
  Share2,
  SkipForward,
  Sparkles,
  TrainFront,
} from "lucide-react";
import { OperatorLogo } from "@/components/OperatorLogo";
import { formatDuration } from "@/lib/format";
import type {
  RandomRideCandidate,
  RandomRideMode,
  RideRollPlan,
} from "@/lib/rail/random-ride-engine";

export interface RandomRideArenaProps {
  mode: RandomRideMode;
  originName: string | null;
  poolCount: number;
  loadingPool: boolean;
  liveOnly: boolean;
  plan: RideRollPlan | null;
  isRolling: boolean;
  isManualMode: boolean;
  currentStageIndex: number;
  hasCompletedRoll: boolean;
  seed: string;
  onStartRoll: () => void;
  onReplaySeed: () => void;
  onSkipToReveal: () => void;
  onNextManualStep: () => void;
  onPrevManualStep: () => void;
  onShareRide: () => void;
  onResetFilters: () => void;
  onDisableLiveOnly: () => void;
  onSwitchToAny: () => void;
}

function buildNationalRailPlannerUrl(originCode: string, destCode: string): string {
  return `https://www.nationalrail.co.uk/journey-planner/?type=single&origin=${encodeURIComponent(originCode)}&destination=${encodeURIComponent(destCode)}`;
}

export function RandomRideArena({
  mode,
  originName,
  poolCount,
  loadingPool,
  liveOnly,
  plan,
  isRolling,
  isManualMode,
  currentStageIndex,
  hasCompletedRoll,
  seed,
  onStartRoll,
  onReplaySeed,
  onSkipToReveal,
  onNextManualStep,
  onPrevManualStep,
  onShareRide,
  onResetFilters,
  onDisableLiveOnly,
  onSwitchToAny,
}: RandomRideArenaProps) {
  const activeStage = plan?.stages[currentStageIndex];
  const contenders = plan?.initialContenders ?? [];
  const activeIds = new Set(activeStage?.activeIds ?? []);
  const currentChances = activeStage?.chances ?? {};

  const isFinalStage =
    Boolean(plan) &&
    (hasCompletedRoll ||
      currentStageIndex >= (plan?.stages.length ?? 1) - 1 ||
      Boolean(activeStage?.isWinnerLocked));

  const isShowdown = Boolean(activeStage?.isFinalShowdown && !isFinalStage);
  const winner = plan?.winner ?? null;
  const runnerUp = plan?.runnerUp ?? null;

  const statusText = (() => {
    if (loadingPool) return "UPDATING DEPARTURE BOARD...";
    if (isRolling && !isFinalStage) {
      if (isShowdown) {
        return `FINAL CALL · ${activeStage?.activeIds.length ?? 2} TRAINS LEFT`;
      }
      return `DISPATCHING · ${activeStage?.activeIds.length ?? contenders.length} REMAIN`;
    }
    if (isFinalStage && winner) {
      return `BOARDING NOW · ${winner.originCode} → ${winner.destCode}`;
    }
    if (mode === "from" && !originName) {
      return "SELECT A DEPARTURE STATION";
    }
    return `READY TO DEPART · ${poolCount} ${poolCount === 1 ? "ROUTE" : "ROUTES"} IN POOL`;
  })();

  const canRoll = !loadingPool && poolCount > 0;

  return (
    <section
      aria-label="Random Ride Departure Board"
      className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
    >
      {/* Departure Board Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0B1320] px-4 py-3 text-slate-100 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${
              isRolling && !isFinalStage
                ? "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
                : isFinalStage
                  ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                  : "bg-sky-400"
            }`}
          />
          <span className="font-mono text-xs font-semibold tracking-wider text-amber-300 sm:text-[13px]">
            {statusText}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
            SEED: <span className="text-slate-200">{seed}</span>
          </span>
          {isRolling && !isFinalStage && !isManualMode ? (
            <button
              type="button"
              onClick={onSkipToReveal}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 sm:hidden"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Skip</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Persistent Action Dock */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-4 py-3 sm:gap-3 sm:px-6">
        <div className="order-2 flex min-w-0 items-center gap-2 sm:order-1 sm:min-w-36">
          {isRolling && !isFinalStage && isManualMode && currentStageIndex > 0 ? (
            <button
              type="button"
              onClick={onPrevManualStep}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
            >
              <span>← Back</span>
            </button>
          ) : null}

          {isFinalStage ? (
            <button
              type="button"
              onClick={onReplaySeed}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Replay Seed</span>
            </button>
          ) : null}
        </div>

        <div className="order-1 flex w-full items-center justify-center sm:order-2 sm:w-auto sm:flex-1">
          {!isRolling && !isFinalStage ? (
            <button
              type="button"
              onClick={onStartRoll}
              disabled={!canRoll}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-[#003875] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
            >
              <Dices className="h-4 w-4" aria-hidden="true" />
              <span>Pick My Random Ride</span>
              <kbd className="hidden rounded border border-white/25 bg-black/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline-block dark:border-black/20 dark:bg-black/10">
                Space
              </kbd>
            </button>
          ) : null}

          {isRolling && !isFinalStage && isManualMode ? (
            <button
              type="button"
              onClick={onNextManualStep}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-[#003875] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:w-auto dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {isShowdown ? "Lock Final Train" : "Cancel Next Route"}
              </span>
              <kbd className="hidden rounded border border-white/25 bg-black/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline-block dark:border-black/20 dark:bg-black/10">
                Space
              </kbd>
            </button>
          ) : null}

          {isRolling && !isFinalStage && !isManualMode ? (
            <button
              type="button"
              onClick={onSkipToReveal}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-[#003875] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] sm:w-auto dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              <span>Skip to Destination</span>
              <kbd className="hidden rounded border border-white/25 bg-black/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline-block dark:border-black/20 dark:bg-black/10">
                Space
              </kbd>
            </button>
          ) : null}

          {isFinalStage ? (
            <button
              type="button"
              onClick={onStartRoll}
              disabled={!canRoll}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2.5 rounded-xl bg-[#003875] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
            >
              <Dices className="h-4 w-4" aria-hidden="true" />
              <span>Roll Another Ride</span>
              <kbd className="hidden rounded border border-white/25 bg-black/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline-block dark:border-black/20 dark:bg-black/10">
                Space
              </kbd>
            </button>
          ) : null}
        </div>

        <div className="order-3 flex min-w-0 items-center justify-end gap-2 sm:min-w-36">
          {isRolling && !isFinalStage && isManualMode ? (
            <button
              type="button"
              onClick={onSkipToReveal}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
            >
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Skip</span>
            </button>
          ) : null}

          {isFinalStage ? (
            <button
              type="button"
              onClick={onShareRide}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:focus-visible:outline-[#60A5FA]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Share Ride</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Main Arena Stage */}
      <div className="min-h-[420px] p-4 sm:p-6">
        {/* STAGE 1: STANDBY */}
        {!isRolling && !isFinalStage ? (
          poolCount === 0 ? (
            <div className="flex min-h-[360px] flex-col items-center justify-center gap-4 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                <Compass className="h-7 w-7" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                  {mode === "from" && !originName
                    ? "Choose a starting station above"
                    : liveOnly
                      ? "No live-feed routes matched right now"
                      : "No matching routes found"}
                </h2>
                <p className="text-sm text-[var(--text-muted)]">
                  {mode === "from" && !originName
                    ? "Pick any UK station or tap one of the quick hubs above to build an abundant pool of direct and multi-leg rides."
                    : liveOnly
                      ? "Turn off “Live routes only” to unlock direct and multi-line journeys across all 2,600+ UK National Rail stations."
                      : originName
                        ? `No routes from ${originName} matched your current filters.`
                        : "No routes matched your current length, connection, or rail sector filters."}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {liveOnly ? (
                  <button
                    type="button"
                    onClick={onDisableLiveOnly}
                    className="inline-flex min-h-10 items-center rounded-xl bg-[#003875] px-4 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                  >
                    Include all routes (turn off Live only)
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  Reset filters
                </button>
                {mode === "from" && !liveOnly ? (
                  <button
                    type="button"
                    onClick={onSwitchToAny}
                    className="inline-flex min-h-10 items-center rounded-xl bg-[#003875] px-4 text-xs font-semibold text-white hover:opacity-90 dark:bg-[#60A5FA] dark:text-[#0A0D12]"
                  >
                    Switch to Anywhere in Britain
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={onStartRoll}
              disabled={!canRoll}
              className="group flex min-h-[360px] w-full flex-col items-center justify-center gap-5 rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-page)]/60 p-6 text-center transition-colors hover:border-[#003875]/45 hover:bg-[var(--bg-subtle)]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:hover:border-[#60A5FA]/45 dark:focus-visible:outline-[#60A5FA]"
            >
              <div className="relative flex h-24 w-24 items-center justify-center">
                <span
                  aria-hidden="true"
                  className="rail-radar-ring-outer absolute inset-0 rounded-full border border-dashed border-[#003875]/45 dark:border-[#60A5FA]/45"
                />
                <span
                  aria-hidden="true"
                  className="rail-radar-ring-inner absolute inset-2.5 rounded-full border border-dotted border-amber-500/60"
                />
                <span className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[#003875] shadow-sm transition-transform group-hover:scale-105 dark:text-[#60A5FA]">
                  <TrainFront className="h-7 w-7" aria-hidden="true" />
                </span>
              </div>

              <div className="space-y-1.5">
                <p className="text-base font-semibold text-[var(--text-primary)] sm:text-lg">
                  {mode === "from" && originName
                    ? `Random rail ride from ${originName}`
                    : "Random rail ride across Great Britain"}
                </p>
                <p className="text-xs text-[var(--text-muted)] sm:text-sm">
                  {Math.min(12, poolCount)} contenders will board the screen
                  from {poolCount} matching{" "}
                  {poolCount === 1 ? "route" : "routes"}, then narrow down one
                  by one.
                </p>
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                <span className="sm:hidden">Tap anywhere here to dispatch</span>
                <span className="hidden sm:inline">
                  Press Space or click anywhere here to dispatch
                </span>
              </span>
            </button>
          )
        ) : null}

        {/* STAGE 2: COLLAPSING DEPARTURE BOARD OR 1V1 SHOWDOWN */}
        {isRolling && !isFinalStage && plan ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>{activeStage?.description}</span>
              <span className="font-mono tabular-nums">
                Step {Math.min(currentStageIndex + 1, plan.stages.length)} /{" "}
                {plan.stages.length}
              </span>
            </div>

            {isShowdown ? (
              (() => {
                const showdownIds = activeStage?.activeIds ?? [];
                const leftCandidate = contenders.find(
                  (c) => c.id === showdownIds[0],
                );
                const rightCandidate = contenders.find(
                  (c) => c.id === showdownIds[1],
                );
                return (
                  <div className="flex flex-col items-center gap-5 py-4">
                    <div className="text-center">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C8102E] px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-white dark:bg-[#F87171] dark:text-[#0A0D12]">
                        Final Call · Platform Showdown
                      </span>
                      <p className="mt-2 text-xs font-medium text-[var(--text-muted)]">
                        50.0% vs 50.0% — one route departs, one is cancelled
                      </p>
                    </div>

                    <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
                      {leftCandidate ? (
                        <ShowdownPlatformCard
                          key={leftCandidate.id}
                          candidate={leftCandidate}
                          platformNum={1}
                          mode={mode}
                        />
                      ) : null}

                      <div
                        aria-hidden="true"
                        className="flex items-center justify-center"
                      >
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] font-mono text-xs font-bold text-[var(--text-primary)]">
                          VS
                        </span>
                      </div>

                      {rightCandidate ? (
                        <ShowdownPlatformCard
                          key={rightCandidate.id}
                          candidate={rightCandidate}
                          platformNum={2}
                          mode={mode}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {contenders.map((candidate) => {
                  const isAlive = activeIds.has(candidate.id);
                  const isJustEliminated =
                    activeStage?.justEliminatedId === candidate.id;
                  const chance = currentChances[candidate.id] ?? 0;

                  return (
                    <ContenderTile
                      key={candidate.id}
                      candidate={candidate}
                      mode={mode}
                      isAlive={isAlive}
                      isJustEliminated={isJustEliminated}
                      chance={chance}
                    />
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* STAGE 3: BOARDING PASS REVEAL */}
        {isFinalStage && winner ? (
          <div className="rail-ticket-reveal mx-auto max-w-3xl space-y-5">
            <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-page)] shadow-sm">
              {/* Ticket Top Band */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#003875] px-5 py-3 text-white dark:bg-[#172C4B]">
                <div className="flex items-center gap-2">
                  <TrainFront className="h-4 w-4 text-amber-300" aria-hidden="true" />
                  <span className="font-mono text-xs font-bold uppercase tracking-wider">
                    National Rail · Random Ride Ticket
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                    {winner.changes > 0
                      ? `${winner.changes} change${winner.viaNames[0] ? ` via ${winner.viaNames[0]}` : ""}`
                      : "Direct"}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      winner.isLive
                        ? "bg-emerald-400/20 text-emerald-200"
                        : "bg-white/10 text-white/85"
                    }`}
                  >
                    {winner.isLive ? "Live Feed" : "Network"}
                  </span>
                </div>
              </div>

              {/* Ticket Route Body */}
              <div className="space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="grid flex-1 gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Departing
                      </p>
                      <p className="mt-0.5 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                        {winner.originName}
                      </p>
                      <span className="mt-1 inline-block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-bold text-[#003875] dark:text-[#60A5FA]">
                        {winner.originCode}
                      </span>
                    </div>

                    <div className="flex flex-col items-start gap-1 sm:items-center sm:px-3">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-xs font-semibold text-[var(--text-primary)]">
                        {winner.changes > 0 ? (
                          <GitBranch
                            className="h-3.5 w-3.5 text-[#003875] dark:text-[#60A5FA]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Clock
                            className="h-3.5 w-3.5 text-[#003875] dark:text-[#60A5FA]"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {winner.avgDurationMin != null
                            ? formatDuration(winner.avgDurationMin)
                            : winner.changes > 0
                              ? `${winner.changes} change`
                              : "National Rail"}
                        </span>
                      </span>
                      <div className="hidden items-center gap-1 text-[var(--text-muted)] sm:flex">
                        <span className="h-px w-8 bg-[var(--border-subtle)]" />
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="h-px w-8 bg-[var(--border-subtle)]" />
                      </div>
                    </div>

                    <div className="sm:text-right">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Destination
                      </p>
                      <p className="mt-0.5 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                        {winner.destName}
                      </p>
                      <span className="mt-1 inline-block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs font-bold text-[#003875] dark:text-[#60A5FA]">
                        {winner.destCode}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <OperatorLogo tocCode={winner.tocCode} size="md" />
                  </div>
                </div>

                {/* Multi-leg Journey Itinerary */}
                {winner.legs.length > 1 ? (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                    <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Multi-Leg Itinerary</span>
                    </div>
                    <ol className="space-y-2.5">
                      {winner.legs.map((leg, idx) => (
                        <li key={`${leg.originCode}-${leg.destCode}-${idx}`}>
                          {idx > 0 ? (
                            <div className="mb-2.5 flex items-center gap-2 pl-2 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              <span
                                aria-hidden="true"
                                className="h-2 w-2 rounded-full bg-amber-500"
                              />
                              <span>Change trains at {leg.originName}</span>
                            </div>
                          ) : null}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-page)] px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                                Leg {idx + 1}
                              </span>
                              <OperatorLogo tocCode={leg.tocCode} size="xs" />
                              <span className="font-semibold text-[var(--text-primary)]">
                                {leg.originName} ({leg.originCode}) →{" "}
                                {leg.destName} ({leg.destCode})
                              </span>
                              <span className="text-[var(--text-muted)]">
                                · {leg.operatorShortName}
                                {leg.avgDurationMin != null
                                  ? ` · ~${formatDuration(leg.avgDurationMin)}`
                                  : ""}
                              </span>
                            </div>
                            <Link
                              href={`/journey?from=${encodeURIComponent(leg.originCode)}&to=${encodeURIComponent(leg.destCode)}`}
                              className="font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
                            >
                              Check leg →
                            </Link>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}

                {/* Perforated Ticket Divider */}
                <div className="border-t border-dashed border-[var(--border-subtle)] pt-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        Operator
                      </p>
                      {winner.tocCode !== "NR" ? (
                        <Link
                          href={`/operator/${encodeURIComponent(winner.tocCode)}`}
                          className="mt-0.5 block truncate text-xs font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
                        >
                          {winner.operatorName}
                        </Link>
                      ) : (
                        <p className="mt-0.5 truncate text-xs font-semibold text-[var(--text-primary)]">
                          {winner.operatorName}
                        </p>
                      )}
                    </div>

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        Typical Duration
                      </p>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {winner.avgDurationMin != null
                          ? `~${formatDuration(winner.avgDurationMin)}`
                          : "Check timetable"}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {winner.ppmPct != null
                          ? "30d PPM Punctuality"
                          : "Journey Type"}
                      </p>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {winner.ppmPct != null
                          ? `${winner.ppmPct.toFixed(1)}%`
                          : winner.changes > 0
                            ? `${winner.changes} change`
                            : "Direct / Open"}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                      <p className="text-[11px] font-medium text-[var(--text-muted)]">
                        {winner.avgDelayMin != null
                          ? "Avg Delay"
                          : "Delay Repay"}
                      </p>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {winner.avgDelayMin != null
                          ? `+${winner.avgDelayMin.toFixed(1)}m · DR ${winner.delayRepayMin}m+`
                          : `From ${winner.delayRepayMin}m late`}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Action Links */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {winner.changes > 0 ? (
                    <>
                      <a
                        href={buildNationalRailPlannerUrl(
                          winner.originCode,
                          winner.destCode,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#003875] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
                      >
                        <span>Plan Full Journey on National Rail</span>
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                      {winner.legs[0] ? (
                        <Link
                          href={`/journey?from=${encodeURIComponent(winner.legs[0].originCode)}&to=${encodeURIComponent(winner.legs[0].destCode)}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          <span>Check Leg 1 on raily</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      ) : null}
                      <Link
                        href={`/journey?from=${encodeURIComponent(winner.originCode)}&to=${encodeURIComponent(winner.destCode)}`}
                        className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        Direct Services
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link
                        href={`/journey?from=${encodeURIComponent(winner.originCode)}&to=${encodeURIComponent(winner.destCode)}`}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#003875] px-5 text-sm font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#003875] dark:bg-[#60A5FA] dark:text-[#0A0D12] dark:focus-visible:outline-[#60A5FA]"
                      >
                        <span>Check Live Trains &amp; Delays</span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Link>
                      <a
                        href={buildNationalRailPlannerUrl(
                          winner.originCode,
                          winner.destCode,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <span>National Rail Planner</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </>
                  )}

                  {winner.routeSlug ? (
                    <Link
                      href={`/route/${encodeURIComponent(winner.routeSlug)}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <span>Route Stats</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : null}

                  <Link
                    href={`/station/${encodeURIComponent(winner.originCode)}`}
                    className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {winner.originCode} Departures
                  </Link>

                  <Link
                    href={`/station/${encodeURIComponent(winner.destCode)}`}
                    className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {winner.destCode} Arrivals
                  </Link>
                </div>
              </div>
            </div>

            {runnerUp ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Close runner-up:
                  </span>
                  <span>
                    {runnerUp.originName} ({runnerUp.originCode}) →{" "}
                    {runnerUp.destName} ({runnerUp.destCode})
                  </span>
                  {runnerUp.changes > 0 && runnerUp.viaNames[0] ? (
                    <span className="hidden sm:inline">
                      · via {runnerUp.viaNames[0]}
                    </span>
                  ) : (
                    <span className="hidden sm:inline">
                      · {runnerUp.operatorShortName}
                    </span>
                  )}
                </div>
                <Link
                  href={`/journey?from=${encodeURIComponent(runnerUp.originCode)}&to=${encodeURIComponent(runnerUp.destCode)}`}
                  className="font-semibold text-[#003875] hover:underline dark:text-[#60A5FA]"
                >
                  Check runner-up →
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ContenderTile({
  candidate,
  mode,
  isAlive,
  isJustEliminated,
  chance,
}: {
  candidate: RandomRideCandidate;
  mode: RandomRideMode;
  isAlive: boolean;
  isJustEliminated: boolean;
  chance: number;
}) {
  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden rounded-xl border p-3.5 transition-colors ${
        isAlive
          ? "border-[var(--border-subtle)] bg-[var(--bg-page)] shadow-xs"
          : isJustEliminated
            ? "rail-card-just-eliminated border-[#C8102E]/60 bg-[var(--bg-subtle)]/40 dark:border-[#F87171]/60"
            : "rail-card-eliminated border-[var(--border-subtle)] bg-[var(--bg-subtle)]/30"
      }`}
    >
      {/* Operator left rail accent stripe */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{
          backgroundColor: isAlive ? candidate.operatorAccentHex : "#94a3b8",
        }}
      />

      <div className="space-y-2 pl-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#003875] dark:text-[#60A5FA]">
              {candidate.originCode} → {candidate.destCode}
            </span>
            {candidate.isLive && isAlive ? (
              <span
                title="Observed in live rail feed"
                className="inline-flex h-2 w-2 rounded-full bg-emerald-500"
              />
            ) : null}
          </div>
          <OperatorLogo tocCode={candidate.tocCode} size="xs" />
        </div>

        <div className="min-w-0">
          {mode === "from" ? (
            <p
              className={`truncate text-sm font-semibold ${
                isAlive
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] line-through"
              }`}
            >
              {candidate.destName}
            </p>
          ) : (
            <div
              className={`space-y-0.5 ${
                isAlive
                  ? "text-[var(--text-primary)]"
                  : "text-[var(--text-muted)] line-through"
              }`}
            >
              <p className="truncate text-xs text-[var(--text-muted)]">
                {candidate.originName}
              </p>
              <p className="truncate text-sm font-semibold">
                → {candidate.destName}
              </p>
            </div>
          )}
          {candidate.changes > 0 ? (
            <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
              {candidate.viaNames[0]
                ? `1 chg · via ${candidate.viaNames[0]}`
                : `${candidate.changes} change`}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-1.5 pl-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-mono tabular-nums text-[var(--text-muted)]">
            {candidate.avgDurationMin != null
              ? formatDuration(candidate.avgDurationMin)
              : candidate.operatorShortName}
          </span>

          {isAlive ? (
            <span className="shrink-0 font-mono font-semibold tabular-nums text-[#003875] dark:text-[#60A5FA]">
              {chance.toFixed(1)}%
            </span>
          ) : (
            <span className="shrink-0 rounded bg-[#C8102E]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#C8102E] dark:bg-[#F87171]/15 dark:text-[#F87171]">
              Cancelled
            </span>
          )}
        </div>

        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{
              width: isAlive ? `${Math.min(100, Math.max(8, chance))}%` : "0%",
              backgroundColor: candidate.operatorAccentHex,
            }}
          />
        </div>
      </div>
    </div>
  );
}

function ShowdownPlatformCard({
  candidate,
  platformNum,
  mode,
}: {
  candidate: RandomRideCandidate;
  platformNum: number;
  mode: RandomRideMode;
}) {
  return (
    <div className="rail-showdown-card relative min-w-0 overflow-hidden rounded-2xl border-2 border-[#003875]/45 bg-[var(--bg-page)] p-5 dark:border-[#60A5FA]/50">
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1.5"
        style={{ backgroundColor: candidate.operatorAccentHex }}
      />
      <div className="space-y-3 pl-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Platform {platformNum}
          </span>
          <OperatorLogo tocCode={candidate.tocCode} size="sm" />
        </div>

        <div className="min-w-0">
          {mode === "any" ? (
            <p className="truncate text-xs text-[var(--text-muted)]">
              {candidate.originName} ({candidate.originCode})
            </p>
          ) : null}
          <h3 className="truncate text-lg font-bold tracking-tight text-[var(--text-primary)]">
            {mode === "any" ? `→ ${candidate.destName}` : candidate.destName}
          </h3>
          <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
            {candidate.originCode} → {candidate.destCode}
            {candidate.avgDurationMin != null
              ? ` · ${formatDuration(candidate.avgDurationMin)}`
              : ""}
            {candidate.changes > 0
              ? ` · ${candidate.viaNames[0] ? `via ${candidate.viaNames[0]}` : "1 change"}`
              : " · Direct"}
          </p>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs">
          <span className="truncate text-[var(--text-muted)]">
            {candidate.operatorShortName}
          </span>
          <span className="shrink-0 font-mono font-bold tabular-nums text-[#003875] dark:text-[#60A5FA]">
            50.0% chance
          </span>
        </div>
      </div>
    </div>
  );
}
