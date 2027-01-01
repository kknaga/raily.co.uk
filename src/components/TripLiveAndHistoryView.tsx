"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import {
  buildLiveEtaShareText,
  buildLiveTrainTabTitle,
  computeDelayRepayDeadline,
  findQuietestStandardCoach,
  formatShortFormationCue,
  resolveOnBoardArrivalSummary,
} from "@/lib/commuter-cues";
import { formatTimeHm } from "@/lib/format";
import type { LiveTripSnapshot } from "@/lib/queries/live-trips";
import type { TripCrowdingHistoryResult } from "@/lib/queries/trip-history";
import type { SegmentStopCrowding } from "@/lib/queries/crowding";
import {
  CarriageMatrixView,
  type CarriageMatrixColumn,
} from "./CarriageMatrixView";
import { TrainGlyph } from "./CrowdingGlyphs";
import { LiveRefreshButton } from "./LiveRefreshButton";
import { LiveStatusReadout } from "./LiveStickyBar";
import { LiveTrainView } from "./LiveTrainView";
import { TripHistoryBodySkeleton } from "./PageSkeletons";
import { RouteStopSpine } from "./RouteStopSpine";
import { replaceUrlParams } from "@/lib/url-state";
import { useLiveStream } from "./useLiveStream";
import {
  formatMonthTickLabel,
  formatYearMonthLabel,
  INLINE_SELECT_CLASS,
} from "./crowdingChartHelpers";

type TripTab = "live" | "history";
type TripHistoryScale = "trip" | "week" | "year";

const WEEKDAY_PILLS = [
  { value: "all", label: "All days" },
  { value: "weekday", label: "Weekdays" },
  { value: "0", label: "Mon" },
  { value: "1", label: "Tue" },
  { value: "2", label: "Wed" },
  { value: "3", label: "Thu" },
  { value: "4", label: "Fri" },
  { value: "5", label: "Sat" },
  { value: "6", label: "Sun" },
];

export interface TripHistoryRequest {
  uid: string;
  fromCode: string;
  toCode: string;
  depTimeHm: string;
  dow?: string;
  year?: string;
}

export function TripLiveAndHistoryView({
  initialLive,
  initialHistory,
  historyRequest = null,
  initialTab = "live",
  initialDow = "all",
  isAutoDefaultDow = false,
  todayUk,
  initialYear = "all",
  initialScale = "trip",
  initialLayout = "matrix",
  isToday,
  isPastRun = false,
  delayRepayEligible,
  delayRepayUrl,
  operatorShortName,
  initialNowMs,
}: {
  initialLive: LiveTripSnapshot | null;
  initialHistory: TripCrowdingHistoryResult | null;
  historyRequest?: TripHistoryRequest | null;
  initialTab?: TripTab;
  initialDow?: string;
  isAutoDefaultDow?: boolean;
  todayUk?: string;
  initialYear?: string;
  initialScale?: TripHistoryScale;
  initialLayout?: "matrix" | "rows";
  isToday: boolean;
  isPastRun?: boolean;
  delayRepayEligible: boolean;
  delayRepayUrl: string;
  operatorShortName: string;
  initialNowMs?: number;
}) {
  const [activeTab, setActiveTab] = useState<TripTab>(
    initialLive ? initialTab : "history",
  );
  const liveContainerRef = useRef<HTMLDivElement>(null);

  const liveStreamInitial = useMemo(
    () => ({
      trip: initialLive,
      hash: initialLive?.versionHash ?? "missing",
    }),
    [initialLive],
  );

  const shouldStream = Boolean(
    activeTab === "live" &&
      isToday &&
      initialLive &&
      initialLive.status !== "completed" &&
      initialLive.status !== "cancelled" &&
      initialLive.status !== "not_running",
  );

  const streamUrl = initialLive
    ? `/api/live/stream?rid=${encodeURIComponent(
        initialLive.rid ?? initialLive.uid,
      )}&from=${encodeURIComponent(
        initialLive.from.code,
      )}&to=${encodeURIComponent(initialLive.to.code)}`
    : null;

  const {
    data: streamPayload,
    connected,
    polling,
    paused,
    refreshing,
    nowMs,
    lastCheckedAtMs,
    lastUpdatedAtMs,
    refresh,
  } = useLiveStream<{ trip: LiveTripSnapshot | null; hash: string }>({
    url: streamUrl,
    initialData: liveStreamInitial,
    initialHash: initialLive?.versionHash ?? "missing",
    enabled: shouldStream,
    initialNowMs,
    containerRef: liveContainerRef,
  });

  const liveTrip = streamPayload.trip ?? initialLive;
  const hasCallingPoints = Boolean(liveTrip?.stops && liveTrip.stops.length > 0);
  const stickyTrainRef = useRef<HTMLDivElement>(null);
  const originalTitleRef = useRef<string | null>(null);
  const prevPlatformRef = useRef<string | null>(initialLive?.depPlatform ?? null);
  const [platformDelta, setPlatformDelta] = useState<{
    kind: "announced" | "changed";
    prev: string | null;
    next: string;
  } | null>(null);
  const [copiedEta, setCopiedEta] = useState(false);
  const [showEarlierPassed, setShowEarlierPassed] = useState(false);

  // Dynamic live browser tab title
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!isToday || activeTab !== "live" || !liveTrip) return;
    if (originalTitleRef.current === null) {
      originalTitleRef.current = document.title;
    }
    document.title = buildLiveTrainTabTitle(liveTrip);
    return () => {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
    };
  }, [activeTab, isToday, liveTrip]);

  // Detect live platform announcement or swap pushed via SSE/polling
  const liveDepPlatform = liveTrip?.depPlatform ?? null;
  useEffect(() => {
    const prev = prevPlatformRef.current;
    if (liveDepPlatform && liveDepPlatform !== prev) {
      prevPlatformRef.current = liveDepPlatform;
      setPlatformDelta(
        prev
          ? { kind: "changed", prev, next: liveDepPlatform }
          : { kind: "announced", prev: null, next: liveDepPlatform },
      );
    } else if (!liveDepPlatform && prev) {
      prevPlatformRef.current = null;
    }
  }, [liveDepPlatform]);

  const onBoardSummary = useMemo(
    () => (liveTrip ? resolveOnBoardArrivalSummary(liveTrip, nowMs) : null),
    [liveTrip, nowMs],
  );
  const shortFormCue = liveTrip
    ? formatShortFormationCue(liveTrip.carriageCount, liveTrip.usualCarriages)
    : null;
  const canCopyEta = Boolean(
    isToday &&
      liveTrip &&
      (liveTrip.status === "live" ||
        liveTrip.status === "running" ||
        liveTrip.status === "cancelled" ||
        (liveTrip.depDelayMin ?? 0) > 1),
  );
  const drDeadline =
    liveTrip && todayUk
      ? computeDelayRepayDeadline(liveTrip.serviceDate, todayUk)
      : null;

  async function handleCopyEta() {
    if (!liveTrip) return;
    const url = typeof window !== "undefined" ? window.location.href : undefined;
    const text = buildLiveEtaShareText(liveTrip, url);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEta(true);
      window.setTimeout(() => setCopiedEta(false), 2000);
    } catch {
      // Ignore clipboard denials
    }
  }

  useEffect(() => {
    if (activeTab !== "live" || !hasCallingPoints) return;
    const el = stickyTrainRef.current;
    if (!el) return;
    if (
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("container-type: scroll-state")
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const stuck =
          entry.intersectionRatio < 1 && entry.boundingClientRect.top <= 2;
        el.classList.toggle("is-stuck", stuck);
      },
      { threshold: [0, 1], rootMargin: "-1px 0px 0px 0px" },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      el.classList.remove("is-stuck");
    };
  }, [activeTab, hasCallingPoints]);

  // Interactive stop preview (hover or click any stop to inspect its past/scheduled state)
  const [hoveredStopSeq, setHoveredStopSeq] = useState<number | null>(null);
  const [selectedStopSeq, setSelectedStopSeq] = useState<number | null>(null);
  const activePreviewSeq = hoveredStopSeq ?? selectedStopSeq;
  const previewStop =
    activePreviewSeq != null && liveTrip?.stops
      ? liveTrip.stops.find((s) => s.stopSeq === activePreviewSeq) ?? null
      : null;

  // History state & filtering
  const [history, setHistory] = useState<TripCrowdingHistoryResult | null>(
    initialHistory,
  );
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [dow, setDow] = useState(initialHistory?.filters.dow ?? initialDow);
  const [year, setYear] = useState(initialHistory?.filters.year ?? initialYear);
  const [scale, setScale] = useState<TripHistoryScale>(initialScale);
  const [layout, setLayout] = useState<"matrix" | "rows">(initialLayout);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [failedFilter, setFailedFilter] = useState<{
    dow: string;
    year: string;
  } | null>(null);
  const [selection, setSelection] = useState<{
    scale: TripHistoryScale;
    slot: number | null;
  }>({ scale: "trip", slot: null });
  const reqSeqRef = useRef(0);
  const filterAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      filterAbortRef.current?.abort();
      filterAbortRef.current = null;
    };
  }, []);

  async function loadInitialHistory() {
    if (!historyRequest || loadingHistory) return;
    const seq = ++reqSeqRef.current;
    setLoadingHistory(true);
    setHistoryError(null);
    try {
      const sp = new URLSearchParams({
        uid: historyRequest.uid,
        from: historyRequest.fromCode,
        to: historyRequest.toCode,
        dep: historyRequest.depTimeHm,
        dow: dow || historyRequest.dow || "all",
        year: year || historyRequest.year || "all",
      });
      const res = await fetch(`/api/commute/trip-history?${sp.toString()}`);
      if (seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setHistoryError(
          res.status === 404
            ? "No historical crowding data recorded for this trip."
            : "Could not load trip history.",
        );
        return;
      }
      const json = (await res.json()) as TripCrowdingHistoryResult;
      setHistory(json);
      setDow(json.filters.dow);
      setYear(json.filters.year);
    } catch {
      if (seq === reqSeqRef.current) {
        setHistoryError("Could not load trip history.");
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setLoadingHistory(false);
      }
    }
  }

  function syncHistoryParams(next: {
    dow: string;
    year: string;
    scale: TripHistoryScale;
    layout: "matrix" | "rows";
  }) {
    replaceUrlParams({
      tab: "history",
      dow: next.dow !== "all" ? next.dow : null,
      year: next.year !== "all" ? next.year : null,
      scale: next.scale !== "trip" ? next.scale : null,
      layout: next.layout !== "matrix" ? next.layout : null,
    });
  }

  function openLiveTab() {
    setActiveTab("live");
    replaceUrlParams({
      tab: isPastRun ? "live" : null,
      dow: null,
      year: null,
      scale: null,
      layout: null,
    });
  }

  function openHistoryTab() {
    setActiveTab("history");
    syncHistoryParams({ dow, year, scale, layout });
  }

  useEffect(() => {
    if (activeTab !== "history" || history || !historyRequest || historyError) {
      return;
    }
    let cancelled = false;
    const sp = new URLSearchParams({
      uid: historyRequest.uid,
      from: historyRequest.fromCode,
      to: historyRequest.toCode,
      dep: historyRequest.depTimeHm,
      dow: dow || historyRequest.dow || "all",
      year: year || historyRequest.year || "all",
    });
    fetch(`/api/commute/trip-history?${sp.toString()}`)
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setHistoryError(
            res.status === 404
              ? "No historical crowding data recorded for this trip."
              : "Could not load trip history.",
          );
          return;
        }
        const json = (await res.json()) as TripCrowdingHistoryResult;
        if (cancelled) return;
        if (json.totalSamples === 0 && isAutoDefaultDow && dow !== "all") {
          const fallbackSp = new URLSearchParams({
            uid: historyRequest.uid,
            from: historyRequest.fromCode,
            to: historyRequest.toCode,
            dep: historyRequest.depTimeHm,
            dow: "all",
            year: year || historyRequest.year || "all",
          });
          const fallbackRes = await fetch(
            `/api/commute/trip-history?${fallbackSp.toString()}`,
          );
          if (cancelled) return;
          if (fallbackRes.ok) {
            const fallbackJson =
              (await fallbackRes.json()) as TripCrowdingHistoryResult;
            if (fallbackJson.totalSamples > 0) {
              setHistory(fallbackJson);
              setDow("all");
              setYear(fallbackJson.filters.year);
              return;
            }
          }
        }
        setHistory(json);
        setDow(json.filters.dow);
        setYear(json.filters.year);
      })
      .catch(() => {
        if (!cancelled) {
          setHistoryError("Could not load trip history.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, history, historyRequest, historyError, dow, year, isAutoDefaultDow]);

  async function applyHistoryFilter(nextDow: string, nextYear: string) {
    if (!history) return;
    filterAbortRef.current?.abort();
    const ac = new AbortController();
    filterAbortRef.current = ac;
    const seq = ++reqSeqRef.current;
    setLoadingHistory(true);
    setFilterError(null);
    setFailedFilter(null);
    try {
      const sp = new URLSearchParams({
        uid: history.uid,
        from: history.from.code,
        to: history.to.code,
        dep: history.depTimeHm,
        dow: nextDow,
        year: nextYear,
      });
      const res = await fetch(`/api/commute/trip-history?${sp.toString()}`, {
        signal: ac.signal,
      });
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      if (!res.ok) {
        setFilterError("Could not update trip history.");
        setFailedFilter({ dow: nextDow, year: nextYear });
        return;
      }
      const json = (await res.json()) as TripCrowdingHistoryResult;
      if (ac.signal.aborted || seq !== reqSeqRef.current) return;
      setHistory(json);
      setDow(nextDow);
      setYear(nextYear);
      syncHistoryParams({ dow: nextDow, year: nextYear, scale, layout });
    } catch (err) {
      if ((err as Error).name !== "AbortError" && seq === reqSeqRef.current) {
        setFilterError("Could not update trip history.");
        setFailedFilter({ dow: nextDow, year: nextYear });
      }
    } finally {
      if (seq === reqSeqRef.current) {
        if (filterAbortRef.current === ac) filterAbortRef.current = null;
        setLoadingHistory(false);
      }
    }
  }

  const matrixItems: CarriageMatrixColumn[] = useMemo(() => {
    if (!history) return [];
    if (scale === "trip") {
      const withReadings = history.byStop.filter((s) => s.avgPct != null);
      const source = withReadings.length > 0 ? withReadings : [];
      return source.map((s, idx) => ({
        slot: s.stopSeq,
        minuteOfDay: idx * 60,
        label: s.crs ?? s.stationName.slice(0, 8),
        rangeLabel: `${s.stationName}${s.scheduledTime ? ` (${s.scheduledTime})` : ""}`,
        tickLabel:
          source.length <= 8 || idx === 0 || idx === source.length - 1 || idx % 2 === 0
            ? (s.crs ?? s.stationName.slice(0, 6))
            : "",
        avgPct: s.avgPct ?? 0,
        sampleCount: s.sampleCount,
        coaches: s.coaches,
      }));
    }
    if (scale === "week") {
      const hasSamples = history.byDayOfWeek.some((d) => d.sampleCount > 0);
      if (!hasSamples) return [];
      return history.byDayOfWeek.map((d) => ({
        slot: d.dow,
        minuteOfDay: d.dow * 60,
        label: d.label,
        rangeLabel: d.label,
        tickLabel: d.label,
        avgPct: d.avgPct,
        sampleCount: d.sampleCount,
        coaches: d.coaches,
      }));
    }
    const months = history.byMonth;
    if (months.length === 0) return [];
    const distinctYears = new Set(months.map((m) => m.yearMonth.slice(0, 4)));
    const singleYear = distinctYears.size <= 1;
    return months.map((m, idx) => ({
      slot: idx,
      minuteOfDay: idx * 60,
      label: formatYearMonthLabel(m.yearMonth, false),
      rangeLabel: formatYearMonthLabel(m.yearMonth, false),
      tickLabel: formatMonthTickLabel(m.yearMonth, idx, months.length, singleYear),
      avgPct: m.avgPct,
      sampleCount: m.sampleCount,
      coaches: m.coaches,
    }));
  }, [history, scale]);

  const activeMatrixItem = useMemo(() => {
    if (matrixItems.length === 0) return null;
    if (selection.scale === scale && selection.slot != null) {
      const hit = matrixItems.find((i) => i.slot === selection.slot);
      if (hit) return hit;
    }
    return matrixItems.reduce(
      (best, cur) => (cur.avgPct > best.avgPct ? cur : best),
      matrixItems[0],
    );
  }, [matrixItems, scale, selection]);

  const hasPerCarriageInScale = useMemo(
    () => matrixItems.some((i) => i.coaches.length > 0),
    [matrixItems],
  );

  const historicalStops: SegmentStopCrowding[] = useMemo(() => {
    if (!history) return [];
    const stopsWithLoad = history.byStop.filter(
      (s) => s.avgPct != null || s.coaches.length > 0,
    );
    if (stopsWithLoad.length <= 1) return [];
    return history.byStop.map((s, idx) => ({
      stopSeq: s.stopSeq,
      tiploc: s.tiploc,
      crs: s.crs,
      stationName: s.stationName,
      scheduledTime: null,
      actualTime: null,
      isCancelled: false,
      loadingPct: null,
      typicalPct: s.avgPct,
      coaches: [],
      typicalCoaches: s.coaches.map((c) => ({
        coachNumber: c.coachNumber,
        loadingPct: c.avgPct,
      })),
      isTrainOrigin: idx === 0,
      isTrainDest: idx === history.byStop.length - 1,
      isOrigin: s.isOrigin,
      isDest: s.isDest,
      isLatestLive: false,
      inUserSegment: s.inUserSegment,
    }));
  }, [history]);

  return (
    <div className="space-y-6">
      {/* Accessible Tab Switcher */}
      <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)]">
        <div
          role="tablist"
          aria-label="Trip view"
          className="flex items-center gap-6 text-sm"
        >
          {liveTrip ? (
            <button
              type="button"
              role="tab"
              id="tab-live"
              aria-selected={activeTab === "live"}
              tabIndex={activeTab === "live" ? 0 : -1}
              onClick={openLiveTab}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" && (history || historyRequest)) {
                  e.preventDefault();
                  openHistoryTab();
                }
              }}
              className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 font-medium transition-colors ${
                activeTab === "live"
                  ? "border-[var(--train-ink)] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {liveTrip.status === "live" || liveTrip.status === "running" ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--live-ink)]"
                  aria-hidden="true"
                />
              ) : null}
              {liveTrip.status === "live" || liveTrip.status === "running"
                ? "Live status"
                : liveTrip.status === "completed"
                  ? "This run"
                  : "Status"}
            </button>
          ) : null}

          {history || historyRequest ? (
            <button
              type="button"
              role="tab"
              id="tab-history"
              aria-selected={activeTab === "history"}
              tabIndex={activeTab === "history" ? 0 : -1}
              onClick={openHistoryTab}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" && liveTrip) {
                  e.preventDefault();
                  openLiveTab();
                }
              }}
              className={`cursor-pointer border-b-2 pb-2.5 font-medium transition-colors ${
                activeTab === "history"
                  ? "border-[var(--train-ink)] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              History &amp; carriages
            </button>
          ) : null}
        </div>
      </div>

      {/* LIVE TAB (strictly live-only view) */}
      {activeTab === "live" && liveTrip ? (
        <div
          ref={liveContainerRef}
          role="tabpanel"
          aria-labelledby="tab-live"
          className={
            hasCallingPoints
              ? "raily-sticky-train-scope -mt-3 space-y-5"
              : "space-y-8"
          }
        >
          {hasCallingPoints ? (
            <div
              ref={stickyTrainRef}
              className="raily-sticky-train -mx-4 sm:-mx-6"
            >
              <div className="raily-sticky-train-inner space-y-2.5 px-4 pb-3 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] sm:px-6">
                {isToday ? (
                  <div className="flex items-center justify-between gap-2">
                    <LiveStatusReadout
                      streaming={shouldStream}
                      connected={connected}
                      polling={polling}
                      paused={paused}
                      refreshing={refreshing}
                      lastCheckedAtMs={lastCheckedAtMs}
                      lastUpdatedAtMs={lastUpdatedAtMs}
                      nowMs={nowMs}
                      activeLabel={
                        liveTrip.status === "live"
                          ? "Live"
                          : liveTrip.status === "running"
                            ? "Running"
                            : null
                      }
                      activeTone={
                        liveTrip.status === "live" ||
                        liveTrip.status === "running"
                          ? "live"
                          : "muted"
                      }
                      idleLabel={
                        liveTrip.status === "completed"
                          ? "Completed"
                          : liveTrip.status === "cancelled"
                            ? "Cancelled"
                            : undefined
                      }
                    />
                    <div className="flex items-center gap-2">
                      {canCopyEta ? (
                        <button
                          type="button"
                          onClick={() => void handleCopyEta()}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                        >
                          {copiedEta ? (
                            <>
                              <Check className="h-3 w-3 text-[var(--live-ink)]" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span>Copy ETA</span>
                            </>
                          )}
                        </button>
                      ) : null}
                      <LiveRefreshButton
                        refreshing={refreshing}
                        onRefresh={refresh}
                        label="Refresh train status"
                      />
                    </div>
                  </div>
                ) : null}
                <LiveTrainView
                  trip={liveTrip}
                  nowMs={nowMs}
                  previewStop={previewStop}
                />
                {(() => {
                  const quietestCue =
                    !previewStop &&
                    liveTrip.status === "live" &&
                    liveTrip.liveCoaches.length > 0
                      ? findQuietestStandardCoach(liveTrip.liveCoaches)
                      : null;
                  const cueParts: Array<{ key: string; text: string; tone: string }> = [];
                  if (platformDelta) {
                    cueParts.push({
                      key: "plat",
                      text:
                        platformDelta.kind === "changed"
                          ? `Plat ${platformDelta.next} (was ${platformDelta.prev})`
                          : `Plat ${platformDelta.next} announced`,
                      tone:
                        platformDelta.kind === "changed"
                          ? "font-medium text-[var(--signal-amber)]"
                          : "font-medium text-[var(--live-ink)]",
                    });
                  }
                  if (onBoardSummary) {
                    cueParts.push({
                      key: "onboard",
                      text: `On board · Arriving ${onBoardSummary.stationName} ${onBoardSummary.expectedHm}${
                        onBoardSummary.countdownLabel
                          ? ` (${onBoardSummary.countdownLabel})`
                          : ""
                      }`,
                      tone: "font-medium text-[var(--text-primary)]",
                    });
                  }
                  if (shortFormCue) {
                    cueParts.push({
                      key: "short",
                      text: shortFormCue,
                      tone: "font-mono text-[var(--signal-amber)]",
                    });
                  }
                  if (quietestCue) {
                    cueParts.push({
                      key: "quiet",
                      text: quietestCue.label,
                      tone: "text-[var(--text-muted)]",
                    });
                  }
                  if (cueParts.length === 0) return null;
                  return (
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                      {cueParts.map((part, idx) => (
                        <Fragment key={part.key}>
                          {idx > 0 ? <span aria-hidden="true">·</span> : null}
                          <span className={part.tone}>{part.text}</span>
                        </Fragment>
                      ))}
                    </p>
                  );
                })()}
              </div>
            </div>
          ) : (
            <section className="space-y-3">
              {isToday ? (
                <div className="flex items-center justify-between gap-2">
                  <LiveStatusReadout
                    streaming={shouldStream}
                    connected={connected}
                    polling={polling}
                    paused={paused}
                    refreshing={refreshing}
                    lastCheckedAtMs={lastCheckedAtMs}
                    lastUpdatedAtMs={lastUpdatedAtMs}
                    nowMs={nowMs}
                    activeLabel={
                      liveTrip.status === "live"
                        ? "Live"
                        : liveTrip.status === "running"
                          ? "Running"
                          : null
                    }
                    activeTone={
                      liveTrip.status === "live" ||
                      liveTrip.status === "running"
                        ? "live"
                        : "muted"
                    }
                    idleLabel={
                      liveTrip.status === "completed"
                        ? "Completed"
                        : liveTrip.status === "cancelled"
                          ? "Cancelled"
                          : undefined
                    }
                  />
                  <LiveRefreshButton
                    refreshing={refreshing}
                    onRefresh={refresh}
                    label="Refresh train status"
                  />
                </div>
              ) : null}
              <LiveTrainView
                trip={liveTrip}
                nowMs={nowMs}
                previewStop={previewStop}
              />
            </section>
          )}

          {delayRepayEligible ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] border-l-4 border-l-[var(--rail-blue)] bg-[var(--bg-surface)] px-4 py-3 text-xs">
              <span className="font-medium text-[var(--text-primary)]">
                This run qualifies for Delay Repay compensation
                {drDeadline ? ` · ${drDeadline.summary}` : ""}.
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={`/delay-repay?from=${encodeURIComponent(liveTrip.from.code)}&to=${encodeURIComponent(liveTrip.to.code)}&date=${encodeURIComponent(liveTrip.serviceDate)}`}
                  className="font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
                >
                  Estimate refund
                </Link>
                <a
                  href={delayRepayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center rounded-[3px] bg-[var(--rail-blue)] px-3 py-1.5 font-semibold text-[var(--on-rail-blue)] transition-opacity hover:opacity-90"
                >
                  Claim with {operatorShortName} →
                </a>
              </div>
            </div>
          ) : null}

          {/* Live Calling Points Timeline */}
          {liveTrip.stops && liveTrip.stops.length > 0 ? (() => {
            const stops = liveTrip.stops;
            const currentStopIdx = stops.findIndex((s) => s.isCurrent);
            const isCompleted = liveTrip.status === "completed";
            const isActiveRun =
              liveTrip.status === "live" || liveTrip.status === "running";
            const isAtStation =
              isActiveRun &&
              currentStopIdx >= 0 &&
              liveTrip.currentLocation?.state === "at";
            const isBetweenStations =
              isActiveRun &&
              currentStopIdx >= 0 &&
              currentStopIdx < stops.length - 1 &&
              liveTrip.currentLocation?.state === "departed";
            const hasAnyHistoricalUpcoming = stops.some(
              (s) =>
                !s.isCancelled &&
                !s.isPassed &&
                s.liveLoadingPct == null &&
                s.historicalLoadingPct != null,
            );
            const hasLiveProjectedUpcoming = stops.some(
              (s) =>
                !s.isCancelled &&
                !s.isPassed &&
                s.liveLoadingPct == null &&
                s.historicalLoadingPct != null &&
                s.historicalEstimateSource === "live_projected",
            );

            const originIdx = stops.findIndex((s) => s.isOrigin);
            const collapseAnchorIdx =
              originIdx > 0 ? originIdx : currentStopIdx > 0 ? currentStopIdx : 0;
            const earlierPassedCount =
              isActiveRun && collapseAnchorIdx >= 4
                ? stops
                    .slice(0, collapseAnchorIdx)
                    .filter((s) => s.isPassed && !s.isCurrent).length
                : 0;
            const shouldCollapseEarlier =
              earlierPassedCount >= 4 && !showEarlierPassed;
            const visibleStartIdx = shouldCollapseEarlier ? collapseAnchorIdx : 0;

            return (
              <section
                aria-label={isActiveRun ? "Live calling points" : "Calling points"}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-serif text-lg font-semibold text-[var(--text-primary)]">
                    Calling points ({liveTrip.serviceDate})
                  </h2>
                  {hasAnyHistoricalUpcoming ? (
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {hasLiveProjectedUpcoming
                        ? "~% est. (live + past)"
                        : "~% est. (past avg)"}
                    </span>
                  ) : null}
                </div>
                {earlierPassedCount >= 4 ? (
                  <button
                    type="button"
                    onClick={() => setShowEarlierPassed((prev) => !prev)}
                    className="cursor-pointer text-xs font-medium text-[var(--text-muted)] underline underline-offset-2 transition-colors hover:text-[var(--text-primary)]"
                  >
                    {showEarlierPassed
                      ? `Hide ${earlierPassedCount} earlier stops`
                      : `Show ${earlierPassedCount} earlier stops`}
                  </button>
                ) : null}
                <ol
                  onPointerLeave={(e) => {
                    if (e.pointerType === "mouse") setHoveredStopSeq(null);
                  }}
                  className="-mx-2"
                >
                  {stops.map((st, idx) => {
                    if (idx < visibleStartIdx) return null;
                    const schedHm = formatTimeHm(st.scheduledTime);
                    const actHm = formatTimeHm(st.actualTime);
                    const isDelayed =
                      !st.isCancelled && st.delayMin != null && st.delayMin > 1;
                    const isPreviewing =
                      previewStop?.stopSeq === st.stopSeq &&
                      (!st.isCurrent || isCompleted);
                    const isStopCompleted = isCompleted
                      ? !st.isCancelled
                      : st.isPassed || (st.isCurrent && !isAtStation);
                    const isTopSolid =
                      isCompleted ||
                      (currentStopIdx >= 0 && idx <= currentStopIdx);
                    const isBottomSolid =
                      isCompleted ||
                      (currentStopIdx >= 0 &&
                        (idx < currentStopIdx ||
                          (idx === currentStopIdx && isBetweenStations)));
                    const showBetweenAfter =
                      isBetweenStations && idx === currentStopIdx;
                    const nextStop = showBetweenAfter ? stops[idx + 1] : null;

                    return (
                      <Fragment key={`${st.stopSeq}-${st.tiploc}`}>
                        <li
                          onPointerEnter={(e) => {
                            if (e.pointerType === "mouse") {
                              setHoveredStopSeq(st.stopSeq);
                            }
                          }}
                          className={`group relative flex scroll-mt-[calc(13.25rem+env(safe-area-inset-top,0px))] items-stretch gap-3 rounded-md px-2 text-xs transition-colors ${
                            isPreviewing
                              ? "bg-[var(--border-subtle)]/50"
                              : st.isCurrent && isAtStation
                                ? "bg-[var(--signal-green-tint)]"
                                : "hover:bg-[var(--bg-surface)]"
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={isPreviewing}
                            aria-label={`Preview crowding at ${st.stationName}${schedHm !== "-" ? ` (${schedHm})` : ""}${
                              st.liveLoadingPct == null &&
                              !st.isCancelled &&
                              !st.isPassed &&
                              st.historicalLoadingPct != null
                                ? `, estimated ~${st.historicalLoadingPct}%${
                                    st.historicalEstimateSource ===
                                    "live_projected"
                                      ? " from live crowding and past runs"
                                      : " from past runs"
                                  }`
                                : ""
                            }`}
                            onClick={() =>
                              setSelectedStopSeq((prev) =>
                                prev === st.stopSeq || (st.isCurrent && !isCompleted)
                                  ? null
                                  : st.stopSeq,
                              )
                            }
                            className="absolute inset-0 z-0 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--train-ink)]"
                          />
                          {/* Left column: Time */}
                          <div className="flex w-[4.5rem] shrink-0 flex-col items-end justify-center py-2.5 text-right font-mono tabular-nums sm:w-[5.25rem]">
                            {st.isCancelled ? (
                              <span className="text-[var(--text-muted)] line-through">
                                {schedHm}
                              </span>
                            ) : actHm !== "-" && actHm !== schedHm ? (
                              <>
                                <span
                                  className={`font-semibold leading-tight ${
                                    isDelayed
                                      ? "text-[var(--signal-amber)]"
                                      : "text-[var(--live-ink)]"
                                  }`}
                                >
                                  {actHm}
                                </span>
                                <span className="text-[10px] leading-tight text-[var(--text-muted)] line-through">
                                  {schedHm}
                                </span>
                              </>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  isStopCompleted && !st.isCurrent
                                    ? "text-[var(--text-muted)]"
                                    : "text-[var(--text-primary)]"
                                }`}
                              >
                                {schedHm}
                              </span>
                            )}
                          </div>

                          {/* Middle column: Dot + connecting line */}
                          <div
                            className="relative flex w-5 shrink-0 flex-col items-center"
                            aria-hidden="true"
                          >
                            {idx > 0 ? (
                              <span
                                className={
                                  isTopSolid
                                    ? "w-[2px] flex-1 bg-[var(--train-ink)]"
                                    : "w-0 flex-1 border-l-2 border-dotted border-[var(--border-control)]"
                                }
                              />
                            ) : (
                              <span className="flex-1" />
                            )}

                            <span
                              className={`z-10 shrink-0 rounded-full ${
                                st.isCancelled
                                  ? "h-2.5 w-2.5 bg-[var(--signal-crimson)]"
                                  : st.isCurrent && isAtStation
                                    ? "h-3 w-3 bg-[var(--live-ink)] ring-4 ring-[var(--live-ink)]/20"
                                    : isStopCompleted
                                      ? "h-2.5 w-2.5 bg-[var(--train-ink)]"
                                      : "h-2.5 w-2.5 border-2 border-[var(--border-control)] bg-[var(--bg-page)]"
                              }`}
                            />

                            {idx < stops.length - 1 ? (
                              <span
                                className={
                                  isBottomSolid
                                    ? "w-[2px] flex-1 bg-[var(--train-ink)]"
                                    : "w-0 flex-1 border-l-2 border-dotted border-[var(--border-control)]"
                                }
                              />
                            ) : (
                              <span className="flex-1" />
                            )}
                          </div>

                          {/* Right column: Station + platform + status + crowding % */}
                          <div className="flex min-w-0 flex-1 items-center justify-between gap-2 py-2.5">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <Link
                                href={`/station/${encodeURIComponent(st.crs ?? st.tiploc)}`}
                                className={`relative z-10 truncate hover:underline ${
                                  st.isOrigin || st.isDest || st.isCurrent
                                    ? "font-semibold text-[var(--text-primary)]"
                                    : isStopCompleted
                                      ? "text-[var(--text-muted)]"
                                      : "text-[var(--text-primary)]"
                                }`}
                              >
                                {st.stationName}
                              </Link>
                              {st.platform ? (
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                  Pl {st.platform}
                                  {st.isOrigin &&
                                  platformDelta?.kind === "changed" &&
                                  platformDelta.prev ? (
                                    <span className="ml-1 text-[var(--signal-amber)]">
                                      (was {platformDelta.prev})
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                              {st.isCurrent && isAtStation ? (
                                <span className="rounded-[2px] bg-[var(--signal-green-tint)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--live-ink)]">
                                  At station
                                </span>
                              ) : null}
                              {st.isCancelled ? (
                                <span className="text-[11px] font-medium text-[var(--signal-crimson)]">
                                  Cancelled
                                </span>
                              ) : null}
                            </div>

                            {st.liveLoadingPct != null && !st.isCancelled ? (
                              <span
                                className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                                  st.isCurrent && isActiveRun
                                    ? "text-[var(--live-ink)]"
                                    : "text-[var(--text-muted)]"
                                }`}
                              >
                                {st.liveLoadingPct}%
                              </span>
                            ) : !st.isCancelled &&
                              !st.isPassed &&
                              st.historicalLoadingPct != null ? (
                              <span
                                className="shrink-0 font-mono text-[11px] font-normal tabular-nums text-[var(--text-muted)]/85"
                                title={
                                  st.historicalEstimateSource ===
                                  "live_projected"
                                    ? `Estimated ~${st.historicalLoadingPct}% from live crowding and past runs${
                                        st.historicalBaselinePct != null &&
                                        st.historicalBaselinePct !==
                                          st.historicalLoadingPct
                                          ? ` (past avg ${st.historicalBaselinePct}%)`
                                          : ""
                                      }`
                                    : `Estimated ~${st.historicalLoadingPct}% based on past runs`
                                }
                                aria-label={
                                  st.historicalEstimateSource ===
                                  "live_projected"
                                    ? `Estimated ${st.historicalLoadingPct}% from live crowding and past runs`
                                    : `Estimated ${st.historicalLoadingPct}% based on past runs`
                                }
                              >
                                ~{st.historicalLoadingPct}%
                              </span>
                            ) : null}
                          </div>
                        </li>

                        {showBetweenAfter && nextStop ? (
                          <li
                            className="pointer-events-none flex items-stretch gap-3 px-2"
                            aria-label={`Train is between ${st.stationName} and ${nextStop.stationName}`}
                          >
                            <div className="w-[4.5rem] shrink-0 sm:w-[5.25rem]" />
                            <div
                              className="relative flex w-5 shrink-0 flex-col items-center"
                              aria-hidden="true"
                            >
                              <span className="w-[2px] flex-1 bg-[var(--train-ink)]" />
                              <span className="z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--live-ink)] text-white">
                                <svg
                                  viewBox="0 0 16 16"
                                  fill="currentColor"
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                >
                                  <path d="M4 2.5A1.5 1.5 0 0 1 5.5 1h5A1.5 1.5 0 0 1 12 2.5v7A1.5 1.5 0 0 1 10.5 11h-.6l1.35 2.02a.5.5 0 0 1-.83.56L8.7 11H7.3l-1.72 2.58a.5.5 0 0 1-.83-.56L6.1 11h-.6A1.5 1.5 0 0 1 4 9.5v-7ZM5.5 3v3h5V3h-5Zm1 6a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm3 0a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Z" />
                                </svg>
                              </span>
                              <span className="w-0 flex-1 border-l-2 border-dotted border-[var(--border-control)]" />
                            </div>
                            <div className="flex items-center py-1.5 text-[11px] font-medium text-[var(--live-ink)]">
                              Between stations · Next: {nextStop.stationName}
                            </div>
                          </li>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </ol>
              </section>
            );
          })() : null}
        </div>
      ) : null}

      {/* HISTORY & CARRIAGES TAB (complete per-trip analytics) */}
      {activeTab === "history" && !history ? (
        <div role="tabpanel" aria-labelledby="tab-history" className="space-y-4">
          {historyError ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 text-xs text-[var(--text-muted)]">
              <span>{historyError}</span>
              {historyRequest ? (
                <button
                  type="button"
                  onClick={() => void loadInitialHistory()}
                  className="cursor-pointer rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 py-1 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  Retry
                </button>
              ) : null}
            </div>
          ) : (
            <TripHistoryBodySkeleton />
          )}
        </div>
      ) : null}

      {activeTab === "history" && history ? (
        <div
          role="tabpanel"
          aria-labelledby="tab-history"
          className="space-y-8"
        >
          {/* 4 Answer-First Trip KPIs */}
          <div
            className={`grid grid-cols-2 gap-2.5 sm:grid-cols-4 transition-opacity ${
              loadingHistory ? "opacity-55" : "opacity-100"
            }`}
          >
            {history.summary.quietestCoach ? (
              <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Quietest coach
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--crowd-quiet)]">
                  Coach {history.summary.quietestCoach.coachNumber}{" "}
                  <span className="text-[11px] font-normal text-[var(--text-muted)]">
                    ({history.summary.quietestCoach.avgPct}%)
                  </span>
                </p>
                {history.summary.busiestCoach ? (
                  <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                    Busiest: C{history.summary.busiestCoach.coachNumber} (
                    {history.summary.busiestCoach.avgPct}%)
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Typical load
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {history.summary.boardingAvgPct != null
                    ? `${history.summary.boardingAvgPct}%`
                    : "-"}
                </p>
              </div>
            )}

            {history.summary.busiestDay && history.summary.quietestDay ? (
              <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Busiest vs quietest day
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {history.summary.busiestDay.label} {history.summary.busiestDay.avgPct}%
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Quietest: {history.summary.quietestDay.label}{" "}
                  {history.summary.quietestDay.avgPct}%
                </p>
              </div>
            ) : null}

            {history.summary.peakStop ? (
              <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Busiest stop
                </p>
                <p className="mt-0.5 truncate font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {history.summary.peakStop.stationName}
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  {history.summary.peakStop.avgPct}% average
                </p>
              </div>
            ) : null}

            <div className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                On time (≤3m)
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {history.summary.onTime3mPct.toFixed(0)}%
                <span className="ml-1.5 text-[11px] font-normal text-[var(--text-muted)]">
                  · {history.summary.cancelRatePct.toFixed(1)}% canc
                </span>
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {history.summary.typicalCarriages
                  ? `${history.summary.typicalCarriages} coaches${
                      history.summary.shortFormRatePct != null &&
                      history.summary.shortFormRatePct > 0
                        ? ` · ${history.summary.shortFormRatePct}% short`
                        : ""
                    }`
                  : `${history.summary.evaluatedRuns} concluded runs`}
              </p>
            </div>
          </div>

          {/* 1-click Weekday Pills + Year Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[var(--border-subtle)] py-3">
            <div
              role="group"
              aria-label="Filter trip history by day of week"
              className="flex flex-wrap items-center gap-1"
            >
              {WEEKDAY_PILLS.map((p) => {
                const active = dow === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => void applyHistoryFilter(p.value, year)}
                    aria-pressed={active}
                    className={`cursor-pointer rounded-[2px] border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                      active
                        ? "border-[var(--train-ink)] bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {history.availableYears.length > 0 ? (
              <select
                aria-label="Filter trip history by year"
                value={year}
                onChange={(e) => void applyHistoryFilter(dow, e.target.value)}
                className={INLINE_SELECT_CLASS}
              >
                <option value="all">All years</option>
                {history.availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Carriage Crowding Over Time */}
          {filterError ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]"
            >
              <span>{filterError}</span>
              {failedFilter ? (
                <button
                  type="button"
                  onClick={() =>
                    void applyHistoryFilter(failedFilter.dow, failedFilter.year)
                  }
                  className="cursor-pointer font-medium text-[var(--text-primary)] underline underline-offset-2"
                >
                  Retry
                </button>
              ) : null}
            </div>
          ) : null}

          <section aria-label="Carriage crowding over time" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrainGlyph className="h-3.5 w-6 shrink-0 text-[var(--text-primary)]" />
                <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                  Carriage crowding over time
                </h2>
                {history.totalSamples > 0 ? (
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    · {history.totalSamples.toLocaleString("en-GB")} readings
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {hasPerCarriageInScale ? (
                  <div
                    role="group"
                    aria-label="Chart layout"
                    className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
                  >
                    {(
                      [
                        { id: "matrix", label: "Matrix" },
                        { id: "rows", label: "Rows" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setLayout(m.id);
                          syncHistoryParams({ dow, year, scale, layout: m.id });
                        }}
                        aria-pressed={layout === m.id}
                        className={`cursor-pointer rounded-[2px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          layout === m.id
                            ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div
                  role="group"
                  aria-label="Timescale"
                  className="inline-flex shrink-0 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5"
                >
                  {(
                    [
                      { id: "trip", label: "Along trip" },
                      { id: "week", label: "By day" },
                      { id: "year", label: "By month" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setScale(opt.id);
                        syncHistoryParams({ dow, year, scale: opt.id, layout });
                      }}
                      aria-pressed={scale === opt.id}
                      className={`cursor-pointer rounded-[2px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        scale === opt.id
                          ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <CarriageMatrixView
              items={matrixItems}
              selectedSlot={activeMatrixItem?.slot ?? null}
              onSelectSlot={(slot) => setSelection({ scale, slot })}
              layout={layout}
              ariaLabel={`Trip carriage crowding (${scale})`}
            />
          </section>

          {/* Route Stop Spine with Carriages */}
          {historicalStops.length > 1 ? (
            <section
              aria-label="Crowding along the line"
              className="space-y-3 border-t border-[var(--border-subtle)] pt-6"
            >
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Crowding along the route
              </h2>
              <RouteStopSpine
                stops={historicalStops}
                defaultScope="segment"
                showCarriages
              />
            </section>
          ) : null}

          {/* Recent Runs of this Daily Service */}
          {history.recentRuns.length > 0 ? (
            <section
              aria-label="Recent runs of this trip"
              className="space-y-3 border-t border-[var(--border-subtle)] pt-6"
            >
              <h2 className="font-serif text-base font-semibold text-[var(--text-primary)]">
                Recent runs ({history.depTimeHm})
              </h2>
              <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <ul className="divide-y divide-[var(--border-subtle)] text-xs">
                  {history.recentRuns.map((r) => (
                    <li
                      key={r.rid}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Link
                          href={`/train/${encodeURIComponent(r.rid)}?from=${encodeURIComponent(
                            history.from.code,
                          )}&to=${encodeURIComponent(history.to.code)}`}
                          className="font-mono font-semibold text-[var(--rail-blue)] hover:underline"
                        >
                          {r.serviceDate}
                        </Link>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {r.dowLabel}
                        </span>
                        {r.carriageCount ? (
                          <span className="text-[var(--text-muted)]">
                            {r.carriageCount} coaches
                            {r.isShortFormed ? (
                              <span className="ml-1 font-medium text-[var(--signal-amber)]">
                                (short)
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-3 font-mono tabular-nums">
                        {r.avgLoadingPct != null && !r.isCancelled ? (
                          <span className="font-semibold text-[var(--text-primary)]">
                            {r.avgLoadingPct}% load
                          </span>
                        ) : null}
                        {r.isCancelled || r.isPartCancelled ? (
                          <span className="text-[var(--signal-crimson)]">
                            {r.isPartCancelled ? "Part-cancelled" : "Cancelled"}
                          </span>
                        ) : r.delayMin != null ? (
                          <span
                            className={
                              r.delayMin > 2
                                ? "text-[var(--signal-amber)]"
                                : "text-[var(--text-muted)]"
                            }
                          >
                            {r.delayMin <= 0 ? "On time" : `+${r.delayMin}m`}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            {r.status}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
