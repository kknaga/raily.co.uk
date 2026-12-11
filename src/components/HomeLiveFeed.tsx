"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatTimeHm, trainClassToSlug } from "@/lib/format";
import type { ShortFormedServiceRow } from "@/lib/queries/board";
import type { LatestDisruptionRow } from "@/lib/queries/leaderboards";
import { DelayRepayBadge, FormationBadge, StatusBadge } from "./Badges";
import { OperatorLogo } from "./OperatorLogo";

type FeedTab = "disruptions" | "short";

export function HomeLiveFeed({
  disruptions,
  shortFormed,
}: {
  disruptions: LatestDisruptionRow[];
  shortFormed: ShortFormedServiceRow[];
}) {
  const baseId = useId();
  const disruptionsTabId = `${baseId}-tab-disruptions`;
  const shortTabId = `${baseId}-tab-short`;
  const disruptionsBtnRef = useRef<HTMLButtonElement>(null);
  const shortBtnRef = useRef<HTMLButtonElement>(null);
  const [activeTab, setActiveTab] = useState<FeedTab>("disruptions");

  function handleTabKeyDown(e: KeyboardEvent<HTMLButtonElement>, current: FeedTab) {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const next: FeedTab = current === "disruptions" ? "short" : "disruptions";
      setActiveTab(next);
      if (next === "disruptions") {
        disruptionsBtnRef.current?.focus();
      } else {
        shortBtnRef.current?.focus();
      }
    }
  }

  return (
    <section aria-label="Recent service events" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)]">
        <div role="tablist" aria-label="Service feed" className="flex items-center gap-6">
          <button
            ref={disruptionsBtnRef}
            id={disruptionsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "disruptions"}
            tabIndex={activeTab === "disruptions" ? 0 : -1}
            onClick={() => setActiveTab("disruptions")}
            onKeyDown={(e) => handleTabKeyDown(e, "disruptions")}
            className={`relative -mb-px whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
              activeTab === "disruptions"
                ? "border-[var(--rail-blue)] font-semibold text-[var(--text-primary)]"
                : "border-transparent font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Delayed &amp; cancelled
          </button>
          <button
            ref={shortBtnRef}
            id={shortTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "short"}
            tabIndex={activeTab === "short" ? 0 : -1}
            onClick={() => setActiveTab("short")}
            onKeyDown={(e) => handleTabKeyDown(e, "short")}
            className={`relative -mb-px whitespace-nowrap border-b-2 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--rail-blue)] ${
              activeTab === "short"
                ? "border-[var(--rail-blue)] font-semibold text-[var(--text-primary)]"
                : "border-transparent font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            Short-formed ({shortFormed.length})
          </button>
        </div>

        <div className="flex items-center gap-4 pb-2 text-xs font-medium">
          <Link
            href="/delay-repay"
            className="text-[var(--rail-blue)] hover:underline"
          >
            Delay Repay checker
          </Link>
          <Link
            href="/reliability?tab=disruptions"
            className="inline-flex items-center gap-1 text-[var(--rail-blue)] hover:underline"
          >
            <span>All reliability</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={disruptionsTabId}
        hidden={activeTab !== "disruptions"}
      >
        <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {disruptions.length === 0 ? (
            <p className="px-5 py-8 text-sm text-[var(--text-muted)]">
              No recent 15+ minute delays or cancellations recorded.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {disruptions.map((d) => (
                <li
                  key={d.rid}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-subtle)]/40 sm:px-5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <OperatorLogo tocCode={d.tocCode} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Link
                          href={`/train/${encodeURIComponent(d.rid)}`}
                          className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline"
                        >
                          {formatTimeHm(d.scheduledDeparture)}
                        </Link>
                        {d.routeSlug ? (
                          <Link
                            href={`/route/${d.routeSlug}`}
                            className="truncate font-medium text-[var(--text-primary)] hover:underline"
                          >
                            {d.originName} → {d.destName}
                          </Link>
                        ) : (
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {d.originName} → {d.destName}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                        {d.serviceDate} · {d.operatorShortName}
                        {d.trainClass ? ` · ${d.trainClass}` : ""}
                        {d.reasonText ? ` · ${d.reasonText}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge
                      delayMin={d.delayMin}
                      isCancelled={d.isCancelled}
                      isPartCancelled={d.isPartCancelled}
                    />
                    <DelayRepayBadge
                      tier={d.delayRepayTier}
                      eligible={d.delayRepayEligible}
                      isCancelled={d.isCancelled || d.delayRepayTier === "cancelled"}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div
        role="tabpanel"
        aria-labelledby={shortTabId}
        hidden={activeTab !== "short"}
      >
        <div className="overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {shortFormed.length === 0 ? (
            <p className="px-5 py-8 text-sm text-[var(--text-muted)]">
              No short-formed services detected against 30-day UID medians.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {shortFormed.map((s) => (
                <li
                  key={s.rid}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-subtle)]/40 sm:px-5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <OperatorLogo tocCode={s.tocCode} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Link
                          href={`/train/${encodeURIComponent(s.rid)}`}
                          className="font-mono text-xs font-semibold text-[var(--rail-blue)] hover:underline"
                        >
                          {formatTimeHm(s.scheduledDeparture)}
                        </Link>
                        {s.routeSlug ? (
                          <Link
                            href={`/route/${s.routeSlug}`}
                            className="truncate font-medium text-[var(--text-primary)] hover:underline"
                          >
                            {s.originName} → {s.destName}
                          </Link>
                        ) : (
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            {s.originName} → {s.destName}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                        {s.serviceDate} · {s.operatorShortName}
                        {s.trainClass ? (
                          <>
                            {" · "}
                            <Link
                              href={`/train-class/${trainClassToSlug(s.trainClass)}`}
                              className="hover:text-[var(--text-primary)] hover:underline"
                            >
                              {s.trainClass}
                            </Link>
                          </>
                        ) : null}
                        {s.totalSeats ? ` · ${s.totalSeats} seats` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <FormationBadge
                      carriageCount={s.carriageCount}
                      usualCarriages={s.usualCarriages}
                      delta="short"
                    />
                    <StatusBadge
                      delayMin={s.delayMin}
                      isCancelled={s.isCancelled}
                      status={s.status}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
