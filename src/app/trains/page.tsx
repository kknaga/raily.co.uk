import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { TableBodySkeleton } from "@/components/PageSkeletons";
import { TrainsExplorer } from "@/components/SectionExplorers";
import { formatArchiveCoverageNote, WindowTabs } from "@/components/WindowTabs";
import {
  getArchiveCoverage,
  getFleetReliabilityLeaderboard,
  getTrainSizeLeaderboard,
  parseTimeWindow,
  type TimeWindow,
} from "@/lib/queries/leaderboards";
import { getSiteCityById } from "@/lib/rail/cities";
import { getServerSiteCityId } from "@/lib/rail/city-cookie";
import { buildSocialMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

const TRAINS_TITLE = "Train Size, Seating Capacity & Rolling Stock Reliability";
const TRAINS_DESCRIPTION =
  "Biggest and smallest UK passenger trains by carriage count and seating capacity, plus rolling stock class reliability and defect telemetry from Network Rail Consist.";

export const metadata: Metadata = {
  title: TRAINS_TITLE,
  description: TRAINS_DESCRIPTION,
  alternates: { canonical: "/trains" },
  ...buildSocialMetadata({
    title: TRAINS_TITLE,
    description: TRAINS_DESCRIPTION,
    url: "/trains",
  }),
};

async function TrainsBodySection({
  window,
  cityId,
}: {
  window: TimeWindow;
  cityId: string;
}) {
  const [biggest, smallest, fleet, archiveCoverage] = await Promise.all([
    getTrainSizeLeaderboard(window, "biggest", 20, cityId),
    getTrainSizeLeaderboard(window, "smallest", 20, cityId),
    getFleetReliabilityLeaderboard(window, cityId),
    getArchiveCoverage(),
  ]);
  const coverageNote = formatArchiveCoverageNote(window, archiveCoverage);

  return (
    <div className="space-y-4">
      {coverageNote ? (
        <p className="-mt-4 text-right font-mono text-[11px] text-[var(--text-muted)]">
          {coverageNote}
        </p>
      ) : null}
      <TrainsExplorer fleet={fleet} biggest={biggest} smallest={smallest} />
    </div>
  );
}

export default async function TrainsPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string }>;
}) {
  const [{ window: rawWindow }, cityId] = await Promise.all([
    searchParams,
    getServerSiteCityId(),
  ]);
  const window = parseTimeWindow(rawWindow);
  const activeCity = getSiteCityById(cityId);

  return (
    <div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div className="space-y-1.5">
          <h1 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
            {activeCity
              ? `${activeCity.label} Rolling Stock & Formations`
              : "Rolling Stock & Formations"}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            Carriage counts, seating capacity, logged faults, and class reliability.
          </p>
        </div>
        <WindowTabs basePath="/trains" current={window} />
      </div>

      {window === "24h" ? (
        <p className="border-b border-[var(--border-subtle)] pb-4 text-xs text-[var(--text-muted)]">
          24h snapshot uses small single-day samples; compare against{" "}
          <Link
            href="/trains?window=7d"
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            7d
          </Link>{" "}
          or{" "}
          <Link
            href="/trains?window=30d"
            className="font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-75"
          >
            30d
          </Link>{" "}
          for fleet trends.
        </p>
      ) : null}

      <Suspense key={`${cityId}:${window}`} fallback={<TableBodySkeleton />}>
        <TrainsBodySection window={window} cityId={cityId} />
      </Suspense>
    </div>
  );
}
