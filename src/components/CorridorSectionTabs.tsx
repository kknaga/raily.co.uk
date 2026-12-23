"use client";

import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";

const CorridorReliabilityPanel = dynamic(
  () => import("./CorridorReliabilityPanel"),
  {
    ssr: false,
    loading: () => (
      <div className="py-6 text-xs text-[var(--text-muted)]">
        Loading timetable &amp; reliability…
      </div>
    ),
  },
);

export function CorridorSectionTabs({
  corridorSlug,
  fromCode,
  toCode,
  initialDate = null,
  children,
}: {
  corridorSlug: string;
  fromCode: string;
  toCode: string;
  initialDate?: string | null;
  children: ReactNode;
}) {
  const [activeTab, setActiveTab] = useState<"live" | "reliability">("live");

  return (
    <div className="space-y-6">
      <nav
        aria-label="Route sections"
        className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-subtle)] text-sm"
      >
        <button
          type="button"
          onClick={() => setActiveTab("live")}
          aria-current={activeTab === "live" ? "true" : undefined}
          className={`shrink-0 cursor-pointer whitespace-nowrap border-b-2 pb-2.5 font-medium transition-colors ${
            activeTab === "live"
              ? "border-[var(--train-ink)] text-[var(--text-primary)]"
              : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          Live trains
        </button>
        <Link
          href={`/crowding/${corridorSlug}/history`}
          className="shrink-0 whitespace-nowrap border-b-2 border-transparent pb-2.5 font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
        >
          Route history
        </Link>
        <button
          type="button"
          onClick={() => setActiveTab("reliability")}
          aria-current={activeTab === "reliability" ? "true" : undefined}
          className={`shrink-0 cursor-pointer whitespace-nowrap border-b-2 pb-2.5 font-medium transition-colors ${
            activeTab === "reliability"
              ? "border-[var(--train-ink)] text-[var(--text-primary)]"
              : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          }`}
        >
          Timetable &amp; Reliability
        </button>
      </nav>

      {activeTab === "live" ? (
        children
      ) : (
        <CorridorReliabilityPanel
          fromCode={fromCode}
          toCode={toCode}
          initialDate={initialDate}
        />
      )}
    </div>
  );
}
