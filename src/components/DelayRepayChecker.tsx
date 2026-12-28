"use client";

import {
  createContext,
  startTransition,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ArrowRight, Calendar, Check, Copy } from "lucide-react";
import { trackEvent } from "@/lib/analytics";
import { formatTimeHm } from "@/lib/format";
import type { JourneyLookupResult, JourneyServiceRow } from "@/lib/queries/journey";
import {
  buildClaimSummaryText,
  computeDelayRepayEstimate,
  type TicketType,
} from "@/lib/rail/intelligence";
import { offsetUkDateStr } from "@/lib/rail/operators";
import { replaceUrlParams } from "@/lib/url-state";
import { DelayRepayBadge, StatusBadge } from "./Badges";
import { startNavigationProgress } from "./NavigationProgress";
import { resolveFirstStationMatch } from "./HomeFinderHero";
import { OperatorLogo } from "./OperatorLogo";
import { SortableTable, type SortableColumn } from "./SortableTable";
import { StationCombobox, type StationOption } from "./StationCombobox";

interface DelayRepayEstimateContextValue {
  parsedFare: number | null;
  ticketType: TicketType;
}

const DelayRepayEstimateContext = createContext<DelayRepayEstimateContextValue>({
  parsedFare: null,
  ticketType: "single",
});

function formatTierLabel(row: JourneyServiceRow): string {
  if (row.isCancelled || row.delayRepayTier === "cancelled") return "Cancelled";
  if (row.delayRepayTier === "120") return "DR 120+";
  if (row.delayRepayTier === "60") return "DR 60+";
  if (row.delayRepayTier === "30") return "DR 30+";
  if (row.delayRepayTier === "15") return "DR 15+";
  return "No DR";
}

export function DelayRepayResults({
  lookup,
  parsedFare: parsedFareProp,
  ticketType: ticketTypeProp,
  initialView,
  onViewChange,
}: {
  lookup: JourneyLookupResult;
  parsedFare?: number | null;
  ticketType?: TicketType;
  initialView?: "claimable" | "all";
  onViewChange?: (next: "claimable" | "all") => void;
}) {
  const ctx = useContext(DelayRepayEstimateContext);
  const parsedFare = parsedFareProp !== undefined ? parsedFareProp : ctx.parsedFare;
  const ticketType = ticketTypeProp !== undefined ? ticketTypeProp : ctx.ticketType;
  const [copiedRid, setCopiedRid] = useState<string | null>(null);

  const claimableCount = useMemo(
    () =>
      lookup.services.filter((s) => !s.isFuture && s.delayRepayEligible).length,
    [lookup],
  );
  const [tab, setTab] = useState<"claimable" | "all">(() => {
    if (initialView === "claimable" || initialView === "all") return initialView;
    return claimableCount > 0 ? "claimable" : "all";
  });

  const visibleServices = useMemo(() => {
    if (tab === "claimable") {
      return lookup.services.filter((s) => !s.isFuture && s.delayRepayEligible);
    }
    return lookup.services;
  }, [lookup, tab]);

  async function handleCopy(row: JourneyServiceRow) {
    const text = buildClaimSummaryText({
      serviceDate: row.serviceDate,
      fromName: lookup.from.name,
      toName: lookup.to.name,
      operatorName: row.operatorName,
      headcode: row.headcode,
      uid: row.uid,
      scheduledDeparture: formatTimeHm(row.scheduledDeparture),
      scheduledArrival: formatTimeHm(row.scheduledArrival),
      actualArrival: formatTimeHm(row.actualArrival),
      delayMin: row.arrivalDelayMin,
      isCancelled: row.isCancelled,
      reasonText: row.reasonText,
      tierLabel: formatTierLabel(row),
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRid(row.rid);
      setTimeout(() => {
        setCopiedRid((prev) => (prev === row.rid ? null : prev));
      }, 2000);
    } catch {
      // Ignore clipboard permission denials
    }
  }

  const columns: SortableColumn<JourneyServiceRow>[] = [
    {
      key: "service",
      label: "Service",
      type: "text",
      sortable: true,
      mobileRole: "title",
      sortValue: (r) => r.scheduledDeparture ?? "",
      render: (r) => (
        <div>
          <Link
            href={`/train/${encodeURIComponent(r.rid)}`}
            className="font-mono text-xs font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline"
          >
            {formatTimeHm(r.scheduledDeparture)} → {formatTimeHm(r.scheduledArrival)}
          </Link>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {r.headcode ? `${r.headcode} · ` : ""}
            {!r.isCancelled && r.actualArrival
              ? `Arr ${formatTimeHm(r.actualArrival)}`
              : r.serviceDate}
          </p>
        </div>
      ),
    },
    {
      key: "operator",
      label: "Operator",
      type: "text",
      sortable: true,
      mobileRole: "detail",
      sortValue: (r) => r.operatorShortName,
      render: (r) => (
        <div className="flex items-center gap-2">
          <OperatorLogo tocCode={r.tocCode} size="xs" />
          <div>
            <Link
              href={`/operator/${r.tocCode}`}
              className="text-xs font-medium text-[var(--text-primary)] hover:underline"
            >
              {r.operatorShortName}
            </Link>
            <p className="text-[11px] text-[var(--text-muted)]">
              {r.delayRepayThresholdMin}m+ threshold
            </p>
          </div>
        </div>
      ),
    },
    {
      key: "delay",
      label: "Arrival delay",
      type: "number",
      align: "right",
      sortable: true,
      mobileRole: "badge",
      sortValue: (r) => (r.isCancelled ? 9999 : (r.arrivalDelayMin ?? -999)),
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <StatusBadge
            delayMin={r.arrivalDelayMin}
            isCancelled={r.isCancelled}
            isPartCancelled={r.isPartCancelled}
            status={r.status}
          />
          {r.reasonText ? (
            <span className="max-w-[200px] truncate text-[11px] text-[var(--text-muted)]">
              {r.reasonText}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "refund",
      label: "Refund",
      type: "text",
      align: "right",
      sortable: false,
      mobileRole: "summary",
      render: (r) => {
        if (r.isFuture) {
          return (
            <DelayRepayBadge
              tier={r.delayRepayTier}
              eligible={r.delayRepayEligible}
              thresholdMin={r.delayRepayThresholdMin}
              isCancelled={r.isCancelled}
              isFuture
            />
          );
        }
        const est = computeDelayRepayEstimate({
          delayMin: r.arrivalDelayMin,
          isCancelled: r.isCancelled || r.isPartCancelled,
          tocCode: r.tocCode,
          ticketPriceGbp: parsedFare,
          ticketType,
        });
        return (
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-1.5">
              {est.refundPct != null ? (
                <span className="font-mono text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  {est.refundPct}%
                  {est.estimatedGbp != null ? ` (£${est.estimatedGbp.toFixed(2)})` : ""}
                </span>
              ) : null}
              <DelayRepayBadge
                tier={r.delayRepayTier}
                eligible={r.delayRepayEligible}
                thresholdMin={r.delayRepayThresholdMin}
                isCancelled={r.isCancelled || r.isPartCancelled}
                isRunning={r.status === "running"}
                isUnconfirmed={r.status === "unconfirmed"}
              />
            </div>
            {est.note ? (
              <span className="max-w-[220px] text-right text-[11px] text-[var(--text-muted)]">
                {est.note}
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "action",
      label: "Claim",
      type: "text",
      align: "right",
      sortable: false,
      mobileRole: "summary",
      render: (r) =>
        !r.isFuture && r.delayRepayEligible ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleCopy(r)}
              className="inline-flex min-h-8 items-center gap-1 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-page)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--train-border)]"
            >
              {copiedRid === r.rid ? (
                <>
                  <Check className="h-3 w-3 text-[var(--signal-green)]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
            <a
              href={r.claimUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                trackEvent("delay_repay_claim_click", {
                  toc: r.tocCode,
                  tier: r.delayRepayTier ?? "none",
                })
              }
              className="inline-flex min-h-8 items-center rounded-[2px] bg-[var(--train-ink)] px-2.5 py-1 text-[11px] font-semibold text-[var(--bg-page)] hover:opacity-85"
            >
              Claim →
            </a>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">-</span>
        ),
    },
  ];

  function selectTab(next: "claimable" | "all") {
    startTransition(() => {
      setTab(next);
    });
    replaceUrlParams({ view: next });
    onViewChange?.(next);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold tracking-tight">
          {lookup.from.name} → {lookup.to.name} ({lookup.date})
        </h2>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={tab === "claimable"}
            onClick={() => selectTab("claimable")}
            className={
              tab === "claimable"
                ? "inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--train-ink)] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-8"
                : "inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-8"
            }
          >
            Claimable ({claimableCount})
          </button>
          <button
            type="button"
            aria-pressed={tab === "all"}
            onClick={() => selectTab("all")}
            className={
              tab === "all"
                ? "inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--train-ink)] bg-[var(--train-ink)] px-3 text-xs font-semibold text-[var(--bg-page)] sm:min-h-8"
                : "inline-flex min-h-9 cursor-pointer items-center rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] sm:min-h-8"
            }
          >
            All trains ({lookup.services.length})
          </button>
        </div>
      </div>

      <SortableTable
        caption={`Delay Repay eligibility from ${lookup.from.name} to ${lookup.to.name}`}
        rows={visibleServices}
        columns={columns}
        rowKey={(r) => r.rid}
        persistKey="delay-repay-results"
        emptyMessage={
          tab === "claimable"
            ? "No Delay Repay qualifying trains recorded on this date."
            : "No direct trains found for this date."
        }
      />
    </section>
  );
}

export function DelayRepayChecker({
  initialFrom = null,
  initialTo = null,
  initialDate = "",
  initialFare = "",
  initialTicketType = "single",
  hasActiveLookup = false,
  popularStations = [],
  lookup = null,
  children,
}: {
  initialFrom?: StationOption | null;
  initialTo?: StationOption | null;
  initialDate?: string;
  initialFare?: string;
  initialTicketType?: TicketType;
  hasActiveLookup?: boolean;
  popularStations?: StationOption[];
  lookup?: JourneyLookupResult | null;
  children?: ReactNode;
}) {
  const router = useRouter();
  const baseId = useId();
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const fareRef = useRef<HTMLInputElement>(null);
  const fareUrlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fareUrlTimerRef.current) clearTimeout(fareUrlTimerRef.current);
    };
  }, []);

  const isLookupActive = Boolean(lookup || hasActiveLookup);
  const routeUrlSig = `${initialFrom?.code ?? ""}|${initialTo?.code ?? ""}|${initialDate}`;
  const prevRouteUrlSigRef = useRef(routeUrlSig);
  const fareUrlSig = `${initialFare}|${initialTicketType}`;
  const prevFareUrlSigRef = useRef(fareUrlSig);

  const [fromStation, setFromStation] = useState<StationOption | null>(initialFrom);
  const [fromQuery, setFromQuery] = useState(initialFrom?.name ?? "");
  const [toStation, setToStation] = useState<StationOption | null>(initialTo);
  const [toQuery, setToQuery] = useState(initialTo?.name ?? "");
  const [date, setDate] = useState(initialDate || offsetUkDateStr(0));
  const [fareStr, setFareStr] = useState(initialFare);
  const [ticketType, setTicketType] = useState<TicketType>(initialTicketType);
  const [fromError, setFromError] = useState<string | null>(null);
  const [toError, setToError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync route/date fields only when route/date URL params actually change
  // (e.g. submit or Back/Forward), NEVER on CitySelector refresh or live fare edits.
  useEffect(() => {
    if (prevRouteUrlSigRef.current === routeUrlSig) return;
    prevRouteUrlSigRef.current = routeUrlSig;
    setFromStation(initialFrom);
    setFromQuery(initialFrom?.name ?? "");
    setToStation(initialTo);
    setToQuery(initialTo?.name ?? "");
    setDate(initialDate || offsetUkDateStr(0));
    setFromError(null);
    setToError(null);
  }, [initialDate, initialFrom, initialTo, routeUrlSig]);

  // Sync fare/ticket separately on URL navigation (without clobbering focused input)
  useEffect(() => {
    if (prevFareUrlSigRef.current === fareUrlSig) return;
    prevFareUrlSigRef.current = fareUrlSig;
    if (
      typeof document === "undefined" ||
      document.activeElement !== fareRef.current
    ) {
      setFareStr(initialFare);
    }
    setTicketType(initialTicketType);
  }, [fareUrlSig, initialFare, initialTicketType]);

  const parsedFare = useMemo(() => {
    const n = Number.parseFloat(fareStr);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [fareStr]);
  const deferredFare = useDeferredValue(parsedFare);
  const deferredTicketType = useDeferredValue(ticketType);

  const estimateValue = useMemo(
    () => ({ parsedFare: deferredFare, ticketType: deferredTicketType }),
    [deferredFare, deferredTicketType],
  );

  function handleSwap() {
    const prevFrom = fromStation;
    const prevFromQuery = fromQuery;
    setFromStation(toStation);
    setFromQuery(toQuery);
    setToStation(prevFrom);
    setToQuery(prevFromQuery);
    setFromError(null);
    setToError(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const rawFrom = fromQuery.trim();
    const rawTo = toQuery.trim();
    if (!rawFrom) {
      setFromError("Choose a departure station.");
      fromRef.current?.focus();
      return;
    }
    if (!rawTo) {
      setToError("Choose a destination station.");
      toRef.current?.focus();
      return;
    }
    setFromError(null);
    setToError(null);
    setSubmitting(true);
    try {
      const [resolvedFrom, resolvedTo] = await Promise.all([
        fromStation && fromStation.name === rawFrom
          ? Promise.resolve(fromStation)
          : resolveFirstStationMatch(rawFrom),
        toStation && toStation.name === rawTo
          ? Promise.resolve(toStation)
          : resolveFirstStationMatch(rawTo),
      ]);
      const fromParam = resolvedFrom?.code ?? rawFrom;
      const toParam = resolvedTo?.code ?? rawTo;
      if (fromParam.toUpperCase() === toParam.toUpperCase()) {
        setToError("Choose a different destination station.");
        setSubmitting(false);
        toRef.current?.focus();
        return;
      }
      const sp = new URLSearchParams();
      sp.set("from", fromParam);
      sp.set("to", toParam);
      if (date.trim()) sp.set("date", date.trim());
      if (fareStr.trim()) sp.set("fare", fareStr.trim());
      if (ticketType !== "single") sp.set("ticket", ticketType);
      const href = `/delay-repay?${sp.toString()}`;
      trackEvent("delay_repay_check", {
        from: fromParam,
        to: toParam,
        has_fare: Boolean(fareStr.trim()),
      });
      startNavigationProgress(href);
      router.push(href, { scroll: false });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DelayRepayEstimateContext.Provider value={estimateValue}>
      <div className="space-y-6">
        <form
          action="/delay-repay"
          method="GET"
          noValidate
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5"
        >
          <div className="grid gap-2.5 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
            <StationCombobox
              name="from"
              label="From"
              placeholder="Origin station or CRS"
              value={fromStation}
              query={fromQuery}
              onQueryChange={(next) => {
                setFromQuery(next);
                if (fromError) setFromError(null);
              }}
              onSelect={(st) => {
                setFromStation(st);
                setFromError(null);
              }}
              popularStations={popularStations}
              error={fromError}
              enterKeyHint="next"
              inputRef={fromRef}
              required
              compact
            />

            <div className="flex sm:pt-[22px]">
              <button
                type="button"
                onClick={handleSwap}
                aria-label="Swap stations"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-[var(--text-muted)] transition-colors hover:border-[var(--train-border)] hover:text-[var(--text-primary)] sm:w-11"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <StationCombobox
              name="to"
              label="To"
              placeholder="Destination station or CRS"
              value={toStation}
              query={toQuery}
              onQueryChange={(next) => {
                setToQuery(next);
                if (toError) setToError(null);
              }}
              onSelect={(st) => {
                setToStation(st);
                setToError(null);
              }}
              popularStations={popularStations}
              error={toError}
              enterKeyHint="go"
              inputRef={toRef}
              required
              compact
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${baseId}-date`}
                  className="text-xs font-medium text-[var(--text-muted)]"
                >
                  Travel date
                </label>
                <div className="relative flex items-center">
                  <Calendar
                    className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id={`${baseId}-date`}
                    type="date"
                    name="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="min-h-10 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] pl-9 pr-3 text-base text-[var(--text-primary)] focus:border-[var(--train-border)] focus:outline-none focus:ring-1 focus:ring-[var(--train-ink)] sm:min-h-9 sm:text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 pb-0.5">
                <button
                  type="button"
                  onClick={() => setDate(offsetUkDateStr(0))}
                  className="min-h-9 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setDate(offsetUkDateStr(-1))}
                  className="min-h-9 rounded-[2px] border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2.5 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--train-border)] hover:text-[var(--text-primary)]"
                >
                  Yesterday
                </button>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${baseId}-fare`}
                  className="text-xs font-medium text-[var(--text-muted)]"
                >
                  Fare (£, optional)
                </label>
                <input
                  ref={fareRef}
                  id={`${baseId}-fare`}
                  type="number"
                  name="fare"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={fareStr}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFareStr(next);
                    if (isLookupActive) {
                      if (fareUrlTimerRef.current) {
                        clearTimeout(fareUrlTimerRef.current);
                      }
                      fareUrlTimerRef.current = setTimeout(() => {
                        replaceUrlParams({ fare: next.trim() || null });
                      }, 250);
                    }
                  }}
                  placeholder="e.g. 24.50"
                  className="min-h-10 w-28 rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] px-3 text-base text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--train-border)] focus:outline-none focus:ring-1 focus:ring-[var(--train-ink)] sm:min-h-9 sm:text-xs"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--text-muted)]">
                  Ticket
                </span>
                <div
                  role="group"
                  aria-label="Ticket type"
                  className="inline-flex rounded-[3px] border border-[var(--border-control)] bg-[var(--bg-page)] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={ticketType === "single"}
                    onClick={() => {
                      setTicketType("single");
                      if (isLookupActive) {
                        replaceUrlParams({ ticket: null });
                      }
                    }}
                    className={`min-h-8 rounded-[2px] px-2.5 text-xs font-medium ${
                      ticketType === "single"
                        ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Single
                  </button>
                  <button
                    type="button"
                    aria-pressed={ticketType === "return"}
                    onClick={() => {
                      setTicketType("return");
                      if (isLookupActive) {
                        replaceUrlParams({ ticket: "return" });
                      }
                    }}
                    className={`min-h-8 rounded-[2px] px-2.5 text-xs font-medium ${
                      ticketType === "return"
                        ? "bg-[var(--train-ink)] text-[var(--bg-page)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Return
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[3px] bg-[var(--train-ink)] px-5 text-sm font-semibold text-[var(--bg-page)] transition-opacity hover:opacity-85 disabled:opacity-60"
            >
              <span>{submitting ? "Checking..." : "Check trains"}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </form>

        {lookup ? (
          <DelayRepayResults
            key={`${lookup.from.code}:${lookup.to.code}:${lookup.date}`}
            lookup={lookup}
          />
        ) : (
          children
        )}
      </div>
    </DelayRepayEstimateContext.Provider>
  );
}
