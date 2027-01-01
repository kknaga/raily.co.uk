"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams, useSelectedLayoutSegment } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { CrowdingLegendPopover } from "./CrowdingLegendPopover";
import { trackEvent } from "@/lib/analytics";
import { shouldSuggestEveningReturnOnCorridor } from "@/lib/commuter-cues";
import { markCorridorReturnHandoff } from "@/lib/corridor-view-state";
import type { TimeWindow } from "@/lib/queries/leaderboards";
import {
  getClientSavedStateSnapshot,
  getServerSavedStateSnapshot,
  subscribeSavedStore,
} from "@/lib/saved-rail";
import { buildPathWithParams, replaceUrlParams } from "@/lib/url-state";
import { CorridorReliabilityBodySkeleton } from "./PageSkeletons";
import { PinButton } from "./PinButton";
import { RecordVisit } from "./RecordVisit";

const CorridorReliabilityPanel = dynamic(
  () => import("./CorridorReliabilityPanel"),
  {
    ssr: false,
    loading: () => <CorridorReliabilityBodySkeleton />,
  },
);

interface CorridorQuerySyncState {
  tab: string | null;
  date: string | null;
  at: string | null;
  window: string | null;
  dow: string | null;
  timeBand: string | null;
  year: string | null;
  view: string | null;
  trips: string | null;
}

function CorridorTabParamSync({
  onSync,
}: {
  onSync: (state: CorridorQuerySyncState) => void;
}) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  const date = searchParams.get("date");
  const at = searchParams.get("at");
  const windowParam = searchParams.get("window");
  const dow = searchParams.get("dow");
  const timeBand = searchParams.get("timeBand");
  const year = searchParams.get("year");
  const view = searchParams.get("view");
  const trips = searchParams.get("trips");

  useEffect(() => {
    onSync({
      tab,
      date,
      at,
      window: windowParam,
      dow,
      timeBand,
      year,
      view,
      trips,
    });
  }, [tab, date, at, windowParam, dow, timeBand, year, view, trips, onSync]);

  return null;
}

export function CorridorShell({
  fromCode,
  fromName,
  toCode,
  toName,
  corridorSlug,
  reverseSlug,
  children,
}: {
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  corridorSlug: string;
  reverseSlug: string;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  const isHistory = segment === "history";

  const [localTab, setLocalTab] = useState<"live" | "reliability">("live");
  const [reliabilityMounted, setReliabilityMounted] = useState(false);
  const [mountNowMs] = useState<number>(() => Date.now());
  const savedStore = useSyncExternalStore(
    subscribeSavedStore,
    getClientSavedStateSnapshot,
    getServerSavedStateSnapshot,
  );
  const suggestReturn = useMemo(
    () =>
      !isHistory &&
      savedStore.mounted &&
      shouldSuggestEveningReturnOnCorridor(
        fromCode,
        toCode,
        savedStore.visited,
        mountNowMs,
      ),
    [fromCode, isHistory, mountNowMs, savedStore.mounted, savedStore.visited, toCode],
  );
  const savedLiveQueryRef = useRef<{
    date: string | null;
    at: string | null;
    sel: string | null;
  } | null>(null);
  const savedReliabilityQueryRef = useRef<{
    date: string | null;
    window: string | null;
  } | null>(null);
  const [urlState, setUrlState] = useState<CorridorQuerySyncState>({
    tab: null,
    date: null,
    at: null,
    window: null,
    dow: null,
    timeBand: null,
    year: null,
    view: null,
    trips: null,
  });

  const handleParamSync = useCallback((next: CorridorQuerySyncState) => {
    setUrlState(next);
    if (next.tab === "reliability") {
      setLocalTab("reliability");
      setReliabilityMounted(true);
    } else {
      setLocalTab("live");
    }
  }, []);

  const activeReliability = !isHistory && localTab === "reliability";
  const activeLive = !isHistory && localTab === "live";

  const parsedInitialWindow = useMemo<TimeWindow | null>(() => {
    if (
      urlState.window === "24h" ||
      urlState.window === "7d" ||
      urlState.window === "30d" ||
      urlState.window === "90d"
    ) {
      return urlState.window;
    }
    return null;
  }, [urlState.window]);

  const reverseHref = useMemo(() => {
    if (isHistory) {
      return buildPathWithParams(`/crowding/${reverseSlug}/history`, {
        dow: urlState.dow,
        timeBand: urlState.timeBand,
        year: urlState.year,
        view: urlState.view,
        trips: urlState.trips,
      });
    }
    if (activeReliability) {
      return buildPathWithParams(`/crowding/${reverseSlug}`, {
        tab: "reliability",
        date: urlState.date,
        window: urlState.window,
      });
    }
    return buildPathWithParams(`/crowding/${reverseSlug}`, {
      date: urlState.date,
      at: urlState.at,
    });
  }, [activeReliability, isHistory, reverseSlug, urlState]);

  const tabClass = (active: boolean) =>
    `shrink-0 whitespace-nowrap border-b-2 pb-2.5 font-medium transition-colors ${
      active
        ? "border-[var(--train-ink)] text-[var(--text-primary)]"
        : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
    }`;

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6 sm:py-10">
      <Suspense fallback={null}>
        <CorridorTabParamSync onSync={handleParamSync} />
      </Suspense>

      <RecordVisit
        item={{
          kind: "journey",
          fromCode,
          fromName,
          toCode,
          toName,
        }}
      />

      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            <Link
              href={`/station/${encodeURIComponent(fromCode)}`}
              className="hover:opacity-75"
            >
              {fromName}
            </Link>{" "}
            →{" "}
            <Link
              href={`/station/${encodeURIComponent(toCode)}`}
              className="hover:opacity-75"
            >
              {toName}
            </Link>
          </h1>

          <div className="flex shrink-0 items-center gap-1.5">
            <CrowdingLegendPopover />
            <Link
              href={reverseHref}
              aria-label={
                isHistory ? "Reverse direction history" : "Reverse direction"
              }
              title={
                isHistory ? "Reverse direction history" : "Reverse direction"
              }
              className="inline-flex h-10 w-10 items-center justify-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:h-8 sm:w-8"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <PinButton
              item={{
                kind: "journey",
                fromCode,
                fromName,
                toCode,
                toName,
              }}
            />
          </div>
        </div>

        {suggestReturn ? (
          <p className="text-xs text-[var(--text-muted)]">
            Heading back?{" "}
            <Link
              href={reverseHref}
              className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-80"
            >
              Switch to {toName} → {fromName}
            </Link>
          </p>
        ) : null}

        <nav
          aria-label="Route sections"
          className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-subtle)] text-sm"
        >
          {isHistory ? (
            <Link
              href={`/crowding/${corridorSlug}`}
              onClick={() => markCorridorReturnHandoff(`${fromCode}:${toCode}`)}
              className={tabClass(false)}
            >
              Live trains
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (activeReliability && typeof window !== "undefined") {
                  const sp = new URLSearchParams(window.location.search);
                  savedReliabilityQueryRef.current = {
                    date: sp.get("date"),
                    window: sp.get("window"),
                  };
                }
                setLocalTab("live");
                trackEvent("corridor_tab_switch", {
                  tab: "live",
                  corridor: corridorSlug,
                });
                replaceUrlParams({
                  tab: null,
                  window: null,
                  date: savedLiveQueryRef.current?.date ?? null,
                  at: savedLiveQueryRef.current?.at ?? null,
                  sel: savedLiveQueryRef.current?.sel ?? null,
                });
              }}
              aria-current={activeLive ? "true" : undefined}
              className={`cursor-pointer ${tabClass(activeLive)}`}
            >
              Live trains
            </button>
          )}

          {isHistory ? (
            <span aria-current="page" className={tabClass(true)}>
              Route history
            </span>
          ) : (
            <Link
              href={`/crowding/${corridorSlug}/history`}
              onClick={() =>
                trackEvent("corridor_tab_switch", {
                  tab: "history",
                  corridor: corridorSlug,
                })
              }
              className={tabClass(false)}
            >
              Route history
            </Link>
          )}

          {isHistory ? (
            <Link
              href={`/crowding/${corridorSlug}?tab=reliability`}
              className={tabClass(false)}
            >
              Timetable &amp; Reliability
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (activeLive && typeof window !== "undefined") {
                  const sp = new URLSearchParams(window.location.search);
                  savedLiveQueryRef.current = {
                    date: sp.get("date"),
                    at: sp.get("at"),
                    sel: sp.get("sel"),
                  };
                }
                setLocalTab("reliability");
                setReliabilityMounted(true);
                trackEvent("corridor_tab_switch", {
                  tab: "reliability",
                  corridor: corridorSlug,
                });
                replaceUrlParams({
                  tab: "reliability",
                  at: null,
                  sel: null,
                  date: savedReliabilityQueryRef.current?.date ?? null,
                  window: savedReliabilityQueryRef.current?.window ?? null,
                });
              }}
              aria-current={activeReliability ? "true" : undefined}
              className={`cursor-pointer ${tabClass(activeReliability)}`}
            >
              Timetable &amp; Reliability
            </button>
          )}
        </nav>

        {isHistory ? (
          children
        ) : (
          <>
            <div className={activeReliability ? "hidden" : undefined}>
              {children}
            </div>
            {reliabilityMounted || activeReliability ? (
              <div className={activeReliability ? undefined : "hidden"}>
                <CorridorReliabilityPanel
                  fromCode={fromCode}
                  toCode={toCode}
                  initialDate={urlState.date}
                  initialWindow={parsedInitialWindow}
                />
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
