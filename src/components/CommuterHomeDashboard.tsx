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
import type {
  CorridorLiveCrowdingResult,
  StationLiveCrowdingResult,
} from "@/lib/queries/crowding";
import {
  buildCorridorSlug,
  getHomeLines,
  readSavedRailItems,
  removeVisitedRailItem,
  SAVED_CHANGE_EVENT,
  savedItemKey,
  toggleSavedRailItem,
  type HomeLineEntry,
} from "@/lib/saved-rail";
import { resolveFirstStationMatch } from "./HomeFinderHero";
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
      payload.data.from.code.toUpperCase() === entry.item.fromCode.toUpperCase() &&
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
  const [loading, setLoading] = useState(false);
  const [trainIdx, setTrainIdx] = useState(0);

  const entryKey = savedItemKey(entry.item);

  // Target codes (handling reversed corridor toggle)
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

  const statusNote = !activeService
    ? loading
      ? "Loading…"
      : "No upcoming departures"
    : activeService.isCancelled
      ? "Cancelled"
      : isLive && activeService.weighedAtName
        ? `Live · ${activeService.weighedAtName}${
            activeService.weighedAtAgoMin != null
              ? activeService.weighedAtAgoMin === 0
                ? " now"
                : ` ${activeService.weighedAtAgoMin}m ago`
              : ""
          }`
        : isTypical
          ? "Typical"
          : null;

  return (
    <article className="space-y-3 py-5 first:pt-0">
      {/* Line title & quiet controls */}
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
              className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              toggleSavedRailItem(displayedItem);
            }}
            aria-label={pinned ? "Remove from saved lines" : "Save line"}
            aria-pressed={pinned}
            title={pinned ? "Saved" : "Save line"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
          >
            <Star
              className={`h-3.5 w-3.5 ${pinned ? "fill-current text-[var(--text-primary)]" : ""}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => removeVisitedRailItem(entry.item)}
            aria-label="Dismiss line from home"
            title="Dismiss"
            className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Active train line + prev/next cycler */}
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
                  className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-30 sm:h-7 sm:w-7"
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
                  className="inline-flex h-10 w-10 items-center justify-center rounded-[2px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-30 sm:h-7 sm:w-7"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <Link href={titleHref} className="block transition-opacity hover:opacity-90">
            <TrainSilhouette
              coaches={activeService.coaches}
              overallPct={activeService.overallPct}
              carriageCount={activeService.carriageCount}
              isTypical={isTypical}
              isCancelled={activeService.isCancelled}
            />
          </Link>

          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>{statusNote ?? ""}</span>
            <Link
              href={titleHref}
              className="font-medium text-[var(--text-primary)] hover:underline"
            >
              Full page →
            </Link>
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between py-2 text-xs text-[var(--text-muted)]">
          <span>{statusNote}</span>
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

  useEffect(() => {
    const sync = () => {
      setHomeLines(getHomeLines(4));
      setSavedKeys(new Set(readSavedRailItems().map(savedItemKey)));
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
      setFromError("Select a station");
      fromInputRef.current?.focus();
      return;
    }

    setFromError(null);
    setSearching(true);
    try {
      const rFrom =
        fromStation && fromStation.name === rawFrom
          ? fromStation
          : await resolveFirstStationMatch(rawFrom);
      const fromCode = rFrom?.code ?? rawFrom;
      const fromName = rFrom?.name ?? rawFrom;

      if (!rawTo) {
        router.push(`/station/${encodeURIComponent(fromCode)}`);
        return;
      }

      const rTo =
        toStation && toStation.name === rawTo
          ? toStation
          : await resolveFirstStationMatch(rawTo);
      const toCode = rTo?.code ?? rawTo;
      const toName = rTo?.name ?? rawTo;

      if (fromCode.toUpperCase() === toCode.toUpperCase()) {
        router.push(`/station/${encodeURIComponent(fromCode)}`);
        return;
      }

      const slug = buildCorridorSlug(fromName, toName);
      router.push(`/crowding/${encodeURIComponent(slug)}`);
    } finally {
      setSearching(false);
    }
  }

  const hasLines = homeLines.length > 0;

  return (
    <div className={hasLines ? "space-y-10" : "pt-6 sm:pt-12"}>
      {hasLines ? (
        <section
          aria-label="Your lines"
          className="divide-y divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] pb-2"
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

      <section aria-label="Search station or route" className="space-y-4">
        {!hasLines ? (
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Train crowding
          </h1>
        ) : null}

        <form
          onSubmit={handleSearchSubmit}
          noValidate
          className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-end"
        >
          <StationCombobox
            name="from"
            label="From"
            placeholder="Station"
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
            error={fromError}
            enterKeyHint="next"
            inputRef={fromInputRef}
            required
            compact
          />

          <div className="flex sm:pb-0.5">
            <button
              type="button"
              onClick={handleSwapInputs}
              aria-label="Swap stations"
              title="Swap"
              className="inline-flex min-h-10 w-full items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:min-h-11 sm:w-10"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <StationCombobox
            name="to"
            label="To (optional)"
            placeholder="Destination"
            value={toStation}
            query={toQuery}
            onQueryChange={setToQuery}
            onSelect={setToStation}
            enterKeyHint="go"
            inputRef={toInputRef}
            compact
          />

          <button
            type="submit"
            disabled={searching}
            className="inline-flex min-h-11 items-center justify-center rounded-[3px] bg-[var(--train-ink)] px-5 text-sm font-medium text-[var(--bg-page)] transition-opacity hover:opacity-85 disabled:opacity-55"
          >
            {searching ? "…" : "Check"}
          </button>
        </form>
      </section>
    </div>
  );
}
