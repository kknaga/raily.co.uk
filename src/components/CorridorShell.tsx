"use client";

import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams, useSelectedLayoutSegment } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { CrowdingLegendPopover } from "./CrowdingLegendPopover";
import { replaceHistoryStatePreservingCustom } from "@/lib/corridor-view-state";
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

function CorridorTabParamSync({
  onSync,
}: {
  onSync: (tab: string | null, date: string | null) => void;
}) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  const date = searchParams.get("date");

  useEffect(() => {
    onSync(tab, date);
  }, [tab, date, onSync]);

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
  const [urlDate, setUrlDate] = useState<string | null>(null);

  const handleParamSync = useCallback((tab: string | null, date: string | null) => {
    setUrlDate(date);
    if (tab === "reliability") {
      setLocalTab("reliability");
    } else {
      setLocalTab("live");
    }
  }, []);

  const clearTabQueryParam = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("tab")) {
      url.searchParams.delete("tab");
      replaceHistoryStatePreservingCustom(
        undefined,
        url.pathname + url.search + url.hash,
      );
    }
  }, []);

  const setTabQueryParam = useCallback((nextTab: "reliability") => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") !== nextTab) {
      url.searchParams.set("tab", nextTab);
      replaceHistoryStatePreservingCustom(
        undefined,
        url.pathname + url.search + url.hash,
      );
    }
  }, []);

  const activeReliability = !isHistory && localTab === "reliability";
  const activeLive = !isHistory && localTab === "live";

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
              href={
                isHistory
                  ? `/crowding/${reverseSlug}/history`
                  : `/crowding/${reverseSlug}`
              }
              aria-label={isHistory ? "Reverse direction history" : "Reverse direction"}
              title={isHistory ? "Reverse direction history" : "Reverse direction"}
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

        <nav
          aria-label="Route sections"
          className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-subtle)] text-sm"
        >
          {isHistory ? (
            <Link href={`/crowding/${corridorSlug}`} className={tabClass(false)}>
              Live trains
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLocalTab("live");
                clearTabQueryParam();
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
                setLocalTab("reliability");
                setTabQueryParam("reliability");
              }}
              aria-current={activeReliability ? "true" : undefined}
              className={`cursor-pointer ${tabClass(activeReliability)}`}
            >
              Timetable &amp; Reliability
            </button>
          )}
        </nav>

        {activeReliability ? (
          <CorridorReliabilityPanel
            fromCode={fromCode}
            toCode={toCode}
            initialDate={urlDate}
          />
        ) : (
          children
        )}
      </div>
    </div>
  );
}
