"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Star,
  X,
} from "lucide-react";
import { formatTimeHm } from "@/lib/format";
import { startNavigationProgress } from "./NavigationProgress";
import {
  buildCorridorSlug,
  getHomeLines,
  readSavedRailItems,
  readVisitedRailItems,
  removeVisitedRailItem,
  SAVED_CHANGE_EVENT,
  savedItemKey,
  toggleSavedRailItem,
  type HomeLineEntry,
} from "@/lib/saved-rail";
import type {
  CorridorLiveCrowdingResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import { resolveFirstStationMatch } from "./HomeFinderHero";
import { RailyLogo } from "./RailyLogo";
import { StationCombobox, type StationOption } from "./StationCombobox";
import { TrainSilhouette } from "./CarriageStrip";

type LinePayload =
  | { kind: "corridor"; data: CorridorLiveCrowdingResult }
  | { kind: "station"; data: StationLiveCrowdingResult };

function matchesInitialPayload(
  entry: HomeLineEntry,
  payload: LinePayload | null,
): payload is LinePayload {
  if (!payload) return false;
  if (entry.item.kind === "journey" && payload.kind === "corridor") {
    return (
      payload.data.from.code.toUpperCase() ===
        entry.item.fromCode.toUpperCase() &&
      payload.data.to.code.toUpperCase() === entry.item.toCode.toUpperCase()
    );
  }
  if (entry.item.kind === "station" && payload.kind === "station") {
    return (
      payload.data.station.code.toUpperCase() === entry.item.code.toUpperCase()
    );
  }
  return false;
}

function deriveRecentStations(entries: HomeLineEntry[]): StationOption[] {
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
  for (const e of entries) {
    if (e.item.kind === "journey") {
      push(e.item.fromCode, e.item.fromName);
      push(e.item.toCode, e.item.toName);
    } else {
      push(e.item.code, e.item.name);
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

function HomeLineRow({
  entry,
  initialPayload,
  savedKeys,
}: {
  entry: HomeLineEntry;
  initialPayload: LinePayload | null;
  savedKeys: Set<string>;
}) {
  const [reversed, setReversed] = useState(false);
  const [payload, setPayload] = useState<LinePayload | null>(() =>
    matchesInitialPayload(entry, initialPayload) ? initialPayload : null,
  );
  const [loading, setLoading] = useState(
    () => !matchesInitialPayload(entry, initialPayload),
  );
  const [trainIdx, setTrainIdx] = useState(0);

  const entryKey = savedItemKey(entry.item);

  const item = entry.item;
  const isCorridor = item.kind === "journey";
  const fromCode =
    item.kind === "journey"
      ? reversed
        ? item.toCode
        : item.fromCode
      : item.code;
  const toCode =
    item.kind === "journey"
      ? reversed
        ? item.fromCode
        : item.toCode
      : null;
  const fromName =
    item.kind === "journey"
      ? reversed
        ? item.toName
        : item.fromName
      : item.name;
  const toName =
    item.kind === "journey"
      ? reversed
        ? item.fromName
        : item.toName
      : null;
  const displayedItem =
    item.kind === "journey" && reversed
      ? {
          kind: "journey" as const,
          fromCode: item.toCode,
          fromName: item.toName,
          toCode: item.fromCode,
          toName: item.fromName,
        }
      : item;
  const pinned = savedKeys.has(savedItemKey(displayedItem));

  useEffect(() => {
    if (!reversed && matchesInitialPayload(entry, initialPayload)) {
      return;
    }
    const ac = new AbortController();
    const sp = new URLSearchParams({ from: fromCode, limit: "8" });
    if (toCode) sp.set("to", toCode);

    fetch(`/api/commute/crowding?${sp.toString()}`, { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!json || ac.signal.aborted) return;
        setPayload(
          toCode
            ? { kind: "corridor", data: json as CorridorLiveCrowdingResult }
            : { kind: "station", data: json as StationLiveCrowdingResult },
        );
        setTrainIdx(0);
        setLoading(false);
      })
      .catch(() => {
        if (!ac.signal.aborted) setLoading(false);
      });

    return () => ac.abort();
  }, [entry, entryKey, fromCode, toCode, reversed, initialPayload]);

  const services = payload?.data.services ?? [];
  const safeIdx =
    services.length > 0 ? Math.min(trainIdx, services.length - 1) : 0;
  const activeService = services[safeIdx] ?? null;

  const titleHref = isCorridor
    ? `/crowding/${
        payload?.kind === "corridor"
          ? payload.data.corridorSlug
          : buildCorridorSlug(fromName, toName ?? "")
      }`
    : `/station/${encodeURIComponent(fromCode)}`;

  const depLabel = activeService
    ? formatTimeHm(
        activeService.actualDeparture ?? activeService.scheduledDeparture,
      )
    : null;
  const arrLabel = activeService
    ? formatTimeHm(
        activeService.actualArrival ?? activeService.scheduledArrival,
      )
    : null;
  const isDelayed =
    activeService != null &&
    activeService.depDelayMin != null &&
    activeService.depDelayMin > 1 &&
    !activeService.isCancelled;
  const isLive =
    activeService != null &&
    (activeService.crowdingTier === "live_coaches" ||
      activeService.crowdingTier === "live_train");
  const isTypical =
    activeService != null &&
    (activeService.crowdingTier === "typical_coaches" ||
      activeService.crowdingTier === "typical_train");

  const isUpstreamLive = Boolean(
    activeService &&
      !activeService.isCancelled &&
      activeService.liveNow &&
      !activeService.liveNow.isAtOrigin &&
      activeService.expectedAtBoard,
  );
  const shownCoaches =
    isUpstreamLive && activeService?.expectedAtBoard?.coaches.length
      ? activeService.expectedAtBoard.coaches
      : activeService?.coaches ?? [];
  const shownPct =
    isUpstreamLive && activeService?.expectedAtBoard
      ? activeService.expectedAtBoard.pct
      : activeService?.overallPct ?? null;
  const shownTypical = isUpstreamLive
    ? null
    : activeService?.typicalOverallPct ?? null;
  const shownIsTypical = isUpstreamLive ? true : isTypical;

  const liveStationText =
    activeService?.liveNow != null
      ? `Live ${activeService.liveNow.pct}% at ${activeService.liveNow.stationName}${
          activeService.liveNow.agoMin != null
            ? activeService.liveNow.agoMin === 0
              ? " now"
              : ` (${activeService.liveNow.agoMin}m)`
            : ""
        }`
      : isLive && activeService?.weighedAtName
        ? `Live · weighed at ${activeService.weighedAtName}${
            activeService.weighedAtAgoMin != null
              ? activeService.weighedAtAgoMin === 0
                ? " just now"
                : ` ${activeService.weighedAtAgoMin}m ago`
              : ""
          }`
        : null;

  return (
    <article className="space-y-3 py-5 first:pt-0">
      <div className="flex items-center justify-between gap-2">
        <Link
          href={titleHref}
          className="min-w-0 truncate font-serif text-lg font-semibold text-[var(--text-primary)] transition-opacity hover:opacity-75 sm:text-xl"
        >
          {isCorridor ? `${fromName} → ${toName}` : fromName}
        </Link>

        <div className="flex shrink-0 items-center gap-0.5">
          {isCorridor ? (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setReversed((r) => !r);
              }}
              aria-label="Reverse direction"
              title="Reverse direction"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => toggleSavedRailItem(displayedItem)}
            aria-label={pinned ? "Remove from saved lines" : "Save line"}
            aria-pressed={pinned}
            title={pinned ? "Saved" : "Save line"}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Star
              className={`h-4 w-4 ${pinned ? "fill-current text-[var(--text-primary)]" : ""}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => removeVisitedRailItem(entry.item)}
            aria-label="Dismiss line from home"
            title="Dismiss"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {activeService ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {depLabel}
              </span>
              {isDelayed ? (
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  +{activeService.depDelayMin}m
                </span>
              ) : null}
              {!isCorridor ? (
                <span className="truncate font-medium text-[var(--text-primary)]">
                  → {activeService.trainDestName}
                </span>
              ) : arrLabel && arrLabel !== "-" ? (
                <span className="font-mono tabular-nums text-[var(--text-muted)]">
                  → {arrLabel}
                </span>
              ) : null}
              {activeService.depPlatform ? (
                <span className="font-mono text-[var(--text-muted)]">
                  Plat {activeService.depPlatform}
                </span>
              ) : null}
              <span className="truncate text-[var(--text-muted)]">
                {activeService.operatorShortName}
              </span>
            </div>

            {services.length > 1 ? (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTrainIdx((i) => Math.max(0, i - 1))}
                  disabled={safeIdx === 0}
                  aria-label="Earlier train"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-30 sm:h-8 sm:w-8"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {safeIdx + 1}/{services.length}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTrainIdx((i) => Math.min(services.length - 1, i + 1))
                  }
                  disabled={safeIdx >= services.length - 1}
                  aria-label="Next train"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-[2px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-30 sm:h-8 sm:w-8"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <Link href={titleHref} className="block transition-opacity hover:opacity-90">
            <TrainSilhouette
              coaches={shownCoaches}
              overallPct={shownPct}
              typicalOverallPct={shownTypical}
              carriageCount={activeService.carriageCount}
              isTypical={shownIsTypical}
              isCancelled={activeService.isCancelled}
            />
          </Link>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              {activeService.isCancelled ? (
                <span>Cancelled</span>
              ) : liveStationText ? (
                <>
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--live-ink)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                      aria-hidden="true"
                    />
                    {liveStationText}
                  </span>
                  {isUpstreamLive && activeService.expectedAtBoard ? (
                    <span>
                      · Est. {activeService.expectedAtBoard.pct}% at {fromName}
                    </span>
                  ) : null}
                </>
              ) : loading ? (
                <span>Loading…</span>
              ) : null}
            </span>
            <Link
              href={titleHref}
              className="font-medium text-[var(--text-primary)] hover:underline"
            >
              Full page →
            </Link>
          </div>
        </>
      ) : loading ? (
        <div
          className="raily-skeleton space-y-2.5 py-2"
          aria-busy="true"
          aria-hidden="true"
          inert
        >
          <div className="flex items-center justify-between gap-3">
            <div className="raily-skeleton-bar h-4 w-36" />
            <div className="raily-skeleton-bar h-4 w-12" />
          </div>
          <div className="raily-skeleton-block h-7 w-full" />
          <div className="flex items-center justify-between gap-3">
            <div className="raily-skeleton-bar h-3 w-40" />
            <div className="raily-skeleton-bar h-3 w-16" />
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between py-2 text-xs text-[var(--text-muted)]">
          <span>No upcoming departures</span>
          <Link
            href={titleHref}
            className="font-medium text-[var(--text-primary)] hover:underline"
          >
            Full page →
          </Link>
        </div>
      )}
    </article>
  );
}

export function CommuterHomeDashboard({
  initialSeedEntry,
  initialPayload,
}: {
  initialSeedEntry: HomeLineEntry | null;
  initialPayload: LinePayload | null;
}) {
  const router = useRouter();
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);

  const [fromStation, setFromStation] = useState<StationOption | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toStation, setToStation] = useState<StationOption | null>(null);
  const [toQuery, setToQuery] = useState("");
  const [fromError, setFromError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const [homeLines, setHomeLines] = useState<HomeLineEntry[]>(() =>
    initialSeedEntry ? [initialSeedEntry] : [],
  );
  const [savedKeys, setSavedKeys] = useState<Set<string>>(() => new Set());
  const [recentStations, setRecentStations] = useState<StationOption[]>([]);

  useEffect(() => {
    const sync = () => {
      const nextLines = getHomeLines(4);
      setHomeLines(nextLines);
      setSavedKeys(new Set(readSavedRailItems().map(savedItemKey)));
      setRecentStations(deriveRecentStations(nextLines));
    };
    sync();
    window.addEventListener(SAVED_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SAVED_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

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

  const hasLines = homeLines.length > 0;

  return (
    <div className="space-y-12">
      {/* Centered Logo + Concise Hero + Wide Aligned Search always on top */}
      <section
        aria-label="Find train crowding"
        className={hasLines ? "space-y-6 pt-2 sm:pt-4" : "space-y-8 pt-10 sm:pt-16"}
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
                heightClass="h-12"
              />
            </div>

            <div className="hidden sm:order-2 sm:block">
              <button
                type="button"
                onClick={handleSwapInputs}
                aria-label="Swap stations"
                title="Swap"
                className="inline-flex h-12 w-12 items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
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
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:hidden"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="submit"
                disabled={searching}
                className="inline-flex h-12 flex-1 items-center justify-center rounded-[3px] bg-[var(--train-ink)] px-6 text-sm font-medium text-[var(--bg-page)] transition-opacity hover:opacity-85 disabled:opacity-55 sm:flex-none"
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

      {/* Saved / Recently Visited Lines appear cleanly below search */}
      {hasLines ? (
        <section
          aria-label="Your lines"
          className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-4"
        >
          {homeLines.map((entry) => (
            <HomeLineRow
              key={savedItemKey(entry.item)}
              entry={entry}
              initialPayload={initialPayload}
              savedKeys={savedKeys}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}
